"""本機管理工具共用的 HTTP Server、安全標頭與 JSON 讀寫基礎設施。"""
from http.server import BaseHTTPRequestHandler
import json
import os
import secrets
import threading
import time
import webbrowser

from tools.common.cout import cout
from tools.common.json_utils import strict_json


def build_local_csp(*, allow_local_frame: bool = True, svg_sandbox: bool = False) -> str:
    """建構本機管理工具專用的 Content-Security-Policy。"""
    if svg_sandbox:
        return "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'"
    frame_ancestors = (
        "frame-ancestors 'self' http://127.0.0.1:* http://localhost:*"
        if allow_local_frame
        else "frame-ancestors 'none'"
    )
    return (
        "default-src 'self'; script-src 'self' 'unsafe-inline'; "
        "style-src 'self' 'unsafe-inline'; connect-src 'self'; "
        f"img-src 'self' data:; object-src 'none'; {frame_ancestors}; base-uri 'none'"
    )


class LocalToolHandler(BaseHTTPRequestHandler):
    """本機 Web 工具共用的 RequestHandler 基底類別。"""

    def log_message(self, format, *args):
        pass

    def _send_bytes(
        self,
        code: int,
        content_type: str,
        data: bytes,
        *,
        extra_headers: dict | None = None,
    ):
        self.send_response(code)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        if extra_headers:
            for key, value in extra_headers.items():
                self.send_header(key, value)
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _send_json(self, code: int, payload, *, extra_headers: dict | None = None):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self._send_bytes(
            code,
            'application/json; charset=utf-8',
            body,
            extra_headers=extra_headers,
        )

    def _send_html(self, html_bytes: bytes, *, code: int = 200, extra_headers: dict | None = None):
        if getattr(self.server, '_auto_close_enabled', False) and b'/__azu_heartbeat' not in html_bytes:
            if b'</body>' in html_bytes:
                html_bytes = html_bytes.replace(b'</body>', _HEARTBEAT_SNIPPET + b'</body>', 1)
            else:
                html_bytes = html_bytes + _HEARTBEAT_SNIPPET
        self._send_bytes(
            code,
            'text/html; charset=utf-8',
            html_bytes,
            extra_headers=extra_headers,
        )

    def _is_local_request(self) -> bool:
        port = self.server.server_port
        allowed_hosts = (f'127.0.0.1:{port}', f'localhost:{port}')
        host = self.headers.get('Host', '')
        origin = self.headers.get('Origin')
        if host not in allowed_hosts:
            return False
        if origin and origin not in tuple('http://' + h for h in allowed_hosts):
            return False
        return True

    def _read_json_body(
        self,
        *,
        max_bytes: int = 2 * 1024 * 1024,
        token_header: str | None = None,
        expected_token: str | None = None,
        require_content_type: bool = False,
        require_non_empty: bool = False,
        strict: bool = False,
    ):
        if token_header and expected_token is not None:
            token = self.headers.get(token_header, '')
            if not secrets.compare_digest(token, expected_token):
                raise PermissionError('無效的安全性驗證權杖，請重新整理頁面。')
        length = int(self.headers.get('Content-Length') or '0')
        if require_non_empty and length <= 0:
            raise ValueError('請求內容不可為空。')
        if length < 0 or length > max_bytes:
            raise ValueError('請求內容超過大小上限。')
        if require_content_type:
            ctype = self.headers.get('Content-Type', '').split(';')[0].strip()
            if ctype != 'application/json':
                raise ValueError('請使用 application/json 請求。')
        raw = self.rfile.read(length).decode('utf-8') if length else '{}'
        return strict_json(raw) if strict else json.loads(raw)



_HEARTBEAT_SNIPPET = (
    b'<script>(function(){if(window.top!==window)return;'
    b'var p=function(){fetch("/__azu_heartbeat",{method:"POST",keepalive:true}).catch(function(){});};'
    b'p();setInterval(p,2000);'
    b'window.addEventListener("pagehide",function(){try{navigator.sendBeacon("/__azu_bye","{}");}catch(e){}});'
    b'})();</script>'
)


def attach_auto_close(server, *, startup_grace: float = 30.0, bye_grace: float = 2.2, idle_timeout: float = 5.5) -> None:
    """附加瀏覽器心跳偵測：當獨立分頁關閉後自動優雅結束本機伺服器與 .bat 視窗。"""
    state = {
        'started_at': time.monotonic(),
        'last_seen': time.monotonic(),
        'connected': False,
        'bye_at': 0.0,
    }
    server._auto_close_enabled = True
    server._auto_close_state = state

    base_cls = server.RequestHandlerClass

    class _AutoCloseHandler(base_cls):
        def _touch_auto_close(self):
            state['last_seen'] = time.monotonic()
            state['connected'] = True

        def do_GET(self):
            self._touch_auto_close()
            return super().do_GET()

        def do_POST(self):
            if self.path == '/__azu_heartbeat':
                self._touch_auto_close()
                self._send_json(200, {'ok': True})
                return
            if self.path == '/__azu_bye':
                state['bye_at'] = time.monotonic()
                self._send_json(200, {'ok': True})
                return
            self._touch_auto_close()
            return super().do_POST()

    server.RequestHandlerClass = _AutoCloseHandler

    def _watchdog():
        while True:
            time.sleep(0.5)
            now = time.monotonic()
            if not state['connected']:
                if now - state['started_at'] > startup_grace:
                    server.shutdown()
                    return
                continue
            idle = now - state['last_seen']
            bye_at = state['bye_at']
            if (bye_at > state['last_seen'] and now - bye_at > bye_grace) or idle > idle_timeout:
                cout.info('偵測到瀏覽器分頁已關閉，自動結束本機服務...', icon_key='clean')
                server.shutdown()
                return

    threading.Thread(target=_watchdog, daemon=True).start()


def serve_local_http(
    server_factory,
    *,
    port: int = 0,
    fallback_random_port: bool = True,
    open_browser: bool = True,
    banner_fn=None,
    stop_message: str = '',
) -> int:
    """啟動本機 HTTP 服務、處理埠號回退、瀏覽器開啟與優雅結束。"""
    try:
        server = server_factory(port)
    except OSError:
        if not port or not fallback_random_port:
            raise
        cout.warn(f'連接埠 {port} 無法使用，改用可用連接埠。')
        server = server_factory(0)

    url = f'http://127.0.0.1:{server.server_port}/'
    if banner_fn:
        banner_fn(server, url)
    else:
        cout.success(f'本機服務已啟動：{url}', icon_key='rocket')

    if open_browser and os.environ.get('AZUSTOCK_NO_BROWSER') != '1':
        attach_auto_close(server)
        timer = threading.Timer(0.3, lambda: webbrowser.open(url))
        timer.daemon = True
        timer.start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        if stop_message:
            cout.info(stop_message.strip(), icon_key='clean')
    finally:
        server.server_close()
    return 0
