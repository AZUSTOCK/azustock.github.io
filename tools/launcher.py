"""Azustock Tools Hub：統一本機網頁控制台，整合所有網頁工具與建置／測試指令（stdlib only）。"""
import argparse
import atexit
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
from urllib.parse import urlsplit
import webbrowser

HERE = Path(__file__).resolve().parent
if not __package__:
    sys.path.insert(0, str(HERE.parent))

from tools.common.paths import ROOT_DIR

URL_RE = re.compile(r'https?://(?:127\.0\.0\.1|localhost):\d+/?')

WEB_TOOLS = [
    {
        'id': 'ui_studio',
        'num': '1',
        'name': 'UI Live Studio',
        'desc': '多主題調色、Motion 貝茲曲線、視覺滑桿、圖示庫（svgs.json）、靜態 UI 積木與 Ctrl+Z 復原',
        'module': 'tools.ui_studio.ui_studio',
        'base_args': [],
        'supports_port_and_no_open': True,
        'tag': '視覺調校',
    },
    {
        'id': 'config_editor',
        'num': '2',
        'name': 'Site Config & Debug Console',
        'desc': '編輯 site_config.json、社群連結、狀態色票、敏感模板，以及 7 項本機除錯開關',
        'module': 'tools.config.site_config_editor',
        'base_args': [],
        'supports_port_and_no_open': True,
        'tag': '核心設定',
    },
    {
        'id': 'tracker',
        'num': '3',
        'name': 'Tracker 管理系統',
        'desc': '管理金鑰、版號、敏感標記、狀態標籤、隱藏與置頂狀態',
        'module': 'tools.tracker.tracker',
        'base_args': ['--web'],
        'supports_port_and_no_open': False,
        'fallback_port': 8766,
        'tag': '內容追蹤',
    },
    {
        'id': 'check_exif',
        'num': '4',
        'name': 'EXIF Inspector',
        'desc': '檢查與驗證專案圖片的 EXIF 與版權保護資訊',
        'module': 'tools.check_exif.check_exif',
        'base_args': ['--web'],
        'supports_port_and_no_open': False,
        'tag': '媒體檢查',
    },
]

CLI_TASKS = {
    'site_config': {
        'num': '5',
        'name': '同步設定與圖示注入',
        'desc': '驗證 site_config.json / svgs.json 並同步注入 main.js、style.css、index_local.html 與 .min',
        'cmd': [sys.executable, '-m', 'tools.config.site_config'],
    },
    'build': {
        'num': '6',
        'name': '執行全站建置（略過 GitHub API）',
        'desc': '執行 generate_projects.py --skip-github（離線快速建置與壓縮）',
        'cmd': [sys.executable, '-u', 'generate_projects.py', '--skip-github'],
    },
    'test': {
        'num': '7',
        'name': '執行 Python 單元測試',
        'desc': '執行 python -m unittest discover -s tools/tests -v',
        'cmd': [sys.executable, '-m', 'unittest', 'discover', '-s', 'tools/tests', '-v'],
    },
    'prepare': {
        'num': '8',
        'name': '打包公開站點驗證',
        'desc': '執行 tools.deployment.prepare_public_site 檢查 .gh-pages-temp 與排除規則',
        'cmd': [sys.executable, '-u', '-m', 'tools.deployment.prepare_public_site'],
    },
}

CLI_SHORTCUTS = {
    'ui': 'ui_studio',
    'studio': 'ui_studio',
    'config': 'config_editor',
    'tracker': 'tracker',
    'exif': 'check_exif',
}


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(('127.0.0.1', 0))
        return int(s.getsockname()[1])


def _probe_help_flags(module: str, root: Path) -> set:
    try:
        out = subprocess.check_output(
            [sys.executable, '-m', module, '--help'],
            cwd=str(root),
            stderr=subprocess.STDOUT,
            text=True,
            timeout=6,
        )
        flags = set()
        if '--no-open' in out:
            flags.add('--no-open')
        if '--port' in out:
            flags.add('--port')
        return flags
    except Exception:
        return set()


class LauncherManager:
    def __init__(self, root: Path = ROOT_DIR):
        self.root = Path(root).resolve()
        self.token = secrets.token_hex(24)
        self.lock = threading.RLock()
        self.procs = {}  # tool_id -> {'proc': Popen, 'url': str, 'logs': list[str]}
        self._tool_map = {t['id']: t for t in WEB_TOOLS}
        self._help_cache = {}
        atexit.register(self.stop_all)

    def _module_exists(self, module: str) -> bool:
        rel = Path(*module.split('.'))
        return (self.root / rel.with_suffix('.py')).is_file() or (self.root / rel / '__init__.py').is_file()

    def _is_alive(self, tool_id: str) -> bool:
        entry = self.procs.get(tool_id)
        return bool(entry and entry['proc'].poll() is None)

    def get_status(self) -> dict:
        with self.lock:
            tools_out = []
            for t in WEB_TOOLS:
                tid = t['id']
                running = self._is_alive(tid)
                url = self.procs[tid]['url'] if running else ''
                tools_out.append({
                    'id': tid,
                    'num': t['num'],
                    'name': t['name'],
                    'desc': t['desc'],
                    'tag': t['tag'],
                    'available': self._module_exists(t['module']),
                    'running': running,
                    'url': url,
                })
            tasks_out = [
                {'id': k, 'num': v['num'], 'name': v['name'], 'desc': v['desc']}
                for k, v in CLI_TASKS.items()
            ]
            return {
                'token': self.token,
                'root': str(self.root),
                'tools': tools_out,
                'tasks': tasks_out,
            }

    def start_tool(self, tool_id: str) -> dict:
        if tool_id not in self._tool_map:
            raise ValueError(f'未知的工具：{tool_id}')
        tool = self._tool_map[tool_id]
        if not self._module_exists(tool['module']):
            raise FileNotFoundError(f"找不到工具模組：{tool['module']}")

        with self.lock:
            if self._is_alive(tool_id) and self.procs[tool_id].get('url'):
                return {'id': tool_id, 'running': True, 'url': self.procs[tool_id]['url']}

            chosen_port = None
            mod_args = list(tool['base_args'])
            if tool.get('supports_port_and_no_open'):
                chosen_port = _find_free_port()
                mod_args.extend(['--port', str(chosen_port), '--no-open'])
            else:
                flags = self._help_cache.get(tool_id)
                if flags is None:
                    flags = _probe_help_flags(tool['module'], self.root)
                    self._help_cache[tool_id] = flags
                if '--port' in flags:
                    chosen_port = _find_free_port()
                    mod_args.extend(['--port', str(chosen_port)])
                if '--no-open' in flags:
                    mod_args.append('--no-open')

            # Suppress webbrowser.open() and strip iframe-blocking headers inside Hub-managed child tools.
            bootstrap = (
                "import http.server as _hs, re as _re, runpy, sys, webbrowser\n"
                "webbrowser.open = webbrowser.open_new = webbrowser.open_new_tab = (lambda *a, **kw: False)\n"
                "_orig_sh = _hs.BaseHTTPRequestHandler.send_header\n"
                "def _hub_sh(self, k, v):\n"
                "    kl = str(k).lower()\n"
                "    if kl == 'x-frame-options': return\n"
                "    if kl == 'content-security-policy':\n"
                "        v = _re.sub(r'frame-ancestors[^;]*;?', '', str(v), flags=_re.I).strip()\n"
                "        if not v: return\n"
                "    return _orig_sh(self, k, v)\n"
                "_hs.BaseHTTPRequestHandler.send_header = _hub_sh\n"
                "mod = sys.argv[1]; sys.argv = [mod, *sys.argv[2:]]\n"
                "runpy.run_module(mod, run_name='__main__')"
            )
            cmd = [sys.executable, '-u', '-c', bootstrap, tool['module'], *mod_args]

            proc = subprocess.Popen(
                cmd,
                cwd=str(self.root),
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding='utf-8',
                errors='replace',
                bufsize=1,
            )
            entry = {'proc': proc, 'url': f'http://127.0.0.1:{chosen_port}/' if chosen_port else '', 'logs': []}
            self.procs[tool_id] = entry

            url_event = threading.Event()

            def _reader():
                assert proc.stdout is not None
                for line in proc.stdout:
                    clean = line.rstrip('\r\n')
                    entry['logs'].append(clean)
                    if len(entry['logs']) > 200:
                        entry['logs'] = entry['logs'][-200:]
                    if not url_event.is_set():
                        m = URL_RE.search(clean)
                        if m:
                            found_url = m.group(0)
                            if not found_url.endswith('/'):
                                found_url += '/'
                            entry['url'] = found_url
                            url_event.set()
                url_event.set()

            threading.Thread(target=_reader, daemon=True).start()

        # Wait briefly for the subprocess to print its listening URL or bind its port
        deadline = time.monotonic() + 8.0
        while time.monotonic() < deadline:
            if proc.poll() is not None:
                err_tail = '\n'.join(entry['logs'][-10:])
                raise RuntimeError(f"{tool['name']} 啟動失敗（結束碼 {proc.returncode}）：\n{err_tail}")
            if entry['url']:
                # Verify port is accepting connections
                parsed = urlsplit(entry['url'])
                try:
                    with socket.create_connection((parsed.hostname or '127.0.0.1', parsed.port or 80), timeout=0.3):
                        return {'id': tool_id, 'running': True, 'url': entry['url']}
                except OSError:
                    pass
            elif tool.get('fallback_port'):
                try:
                    with socket.create_connection(('127.0.0.1', tool['fallback_port']), timeout=0.25):
                        entry['url'] = f"http://127.0.0.1:{tool['fallback_port']}/"
                        return {'id': tool_id, 'running': True, 'url': entry['url']}
                except OSError:
                    pass
            time.sleep(0.15)

        if entry['url']:
            return {'id': tool_id, 'running': True, 'url': entry['url']}
        raise RuntimeError(f"{tool['name']} 啟動逾時，未偵測到本機監聽網址。")

    def stop_tool(self, tool_id: str) -> dict:
        with self.lock:
            entry = self.procs.pop(tool_id, None)
            if entry and entry['proc'].poll() is None:
                entry['proc'].terminate()
                try:
                    entry['proc'].wait(timeout=3)
                except subprocess.TimeoutExpired:
                    entry['proc'].kill()
            return {'id': tool_id, 'running': False}

    def stop_all(self):
        with self.lock:
            for tid in list(self.procs.keys()):
                self.stop_tool(tid)

    def run_cli_task(self, task_id: str) -> dict:
        if task_id not in CLI_TASKS:
            raise ValueError(f'未知的指令任務：{task_id}')
        spec = CLI_TASKS[task_id]
        started = time.perf_counter()
        proc = subprocess.run(
            spec['cmd'],
            cwd=str(self.root),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding='utf-8',
            errors='replace',
            timeout=300,
        )
        elapsed = round(time.perf_counter() - started, 2)
        return {
            'id': task_id,
            'name': spec['name'],
            'returncode': proc.returncode,
            'ok': proc.returncode == 0,
            'elapsed': elapsed,
            'output': proc.stdout,
        }


def create_handler(manager: LauncherManager, html_path: Path):
    class LauncherHandler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            pass

        def _send_bytes(self, code: int, content_type: str, data: bytes):
            self.send_response(code)
            self.send_header('Content-Type', content_type)
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _send_json(self, code: int, payload: dict):
            self._send_bytes(code, 'application/json; charset=utf-8', json.dumps(payload, ensure_ascii=False).encode('utf-8'))

        def _read_json(self) -> dict:
            tok = self.headers.get('X-Hub-Token', '')
            if not secrets.compare_digest(tok, manager.token):
                raise PermissionError('無效的安全性權杖，請重新整理頁面。')
            length = int(self.headers.get('Content-Length') or '0')
            raw = self.rfile.read(length).decode('utf-8') if length else '{}'
            return json.loads(raw)

        def do_GET(self):
            path = urlsplit(self.path).path
            try:
                if path in ('/', '/index.html'):
                    self._send_bytes(200, 'text/html; charset=utf-8', html_path.read_bytes())
                elif path == '/api/status':
                    self._send_json(200, manager.get_status())
                elif path == '/favicon.ico':
                    self.send_response(204)
                    self.end_headers()
                else:
                    self._send_json(404, {'error': 'Not Found'})
            except Exception as exc:
                self._send_json(500, {'error': str(exc)})

        def do_POST(self):
            path = urlsplit(self.path).path
            try:
                body = self._read_json()
                if path == '/api/start':
                    self._send_json(200, manager.start_tool(str(body.get('id') or '')))
                elif path == '/api/stop':
                    self._send_json(200, manager.stop_tool(str(body.get('id') or '')))
                elif path == '/api/run-task':
                    self._send_json(200, manager.run_cli_task(str(body.get('id') or '')))
                else:
                    self._send_json(404, {'error': 'Not Found'})
            except PermissionError as exc:
                self._send_json(403, {'error': str(exc)})
            except FileNotFoundError as exc:
                self._send_json(404, {'error': str(exc)})
            except ValueError as exc:
                self._send_json(400, {'error': str(exc)})
            except Exception as exc:
                self._send_json(500, {'error': str(exc)})

    return LauncherHandler


def serve(root: Path = ROOT_DIR, *, port: int = 0, open_browser: bool = True, initial_tool: str = ''):
    manager = LauncherManager(root=root)
    html_path = HERE / 'launcher.html'
    if not html_path.is_file():
        raise FileNotFoundError(f'找不到啟動頁介面：{html_path}')
    server = ThreadingHTTPServer(('127.0.0.1', port), create_handler(manager, html_path))
    actual_port = server.server_address[1]
    query = f'?tool={initial_tool}' if initial_tool else ''
    url = f'http://127.0.0.1:{actual_port}/{query}'
    print(f'[Azustock Tools Hub] 本機工具中心已啟動：{url}')
    print(f'  專案目錄：{manager.root}')
    print('  關閉此視窗或按 Ctrl+C 將自動停止所有已啟動的子工具服務。')
    if open_browser:
        threading.Timer(0.3, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\n[Azustock Tools Hub] 正在停止所有子工具並結束服務...')
    finally:
        manager.stop_all()
        server.server_close()


def main(argv=None):
    parser = argparse.ArgumentParser(description='Azustock 統一本機工具中心（網頁選單入口）')
    parser.add_argument('shortcut', nargs='?', default='', help='可選捷徑：ui / config / tracker / exif')
    parser.add_argument('--port', type=int, default=0, help='監聽埠號（預設 0 自動選擇空埠）')
    parser.add_argument('--no-open', action='store_true', help='啟動後不自動開啟瀏覽器')
    args = parser.parse_args(argv)
    initial = CLI_SHORTCUTS.get(args.shortcut.lower(), '') if args.shortcut else ''
    serve(port=args.port, open_browser=not args.no_open, initial_tool=initial)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
