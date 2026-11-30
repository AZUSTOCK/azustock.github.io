"""Site Config 本機網頁編輯器：視覺化檢視、驗證、Diff 預覽、備份還原並一鍵注入 main.js / style.css。"""
import argparse
from datetime import datetime, timezone
import difflib
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import secrets
import sys
import threading
from urllib.parse import urlsplit
import webbrowser

HERE = Path(__file__).resolve().parent
if not __package__:
    sys.path.insert(0, str(HERE.parents[1]))

from tools.build.debug_overrides import (
    apply_and_maybe_minify,
    read_local_debug_state,
    reset_local_debug_overrides,
)
from tools.common.build_cache import atomic_write, file_lock
from tools.common.paths import ROOT_DIR
from tools.config import site_config as sc

ENGINE_LOCK = threading.RLock()
MAX_BODY_BYTES = 2 * 1024 * 1024
MAX_BACKUPS = 30


def _digest(text: str) -> str:
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def _strict_json(text: str):
    def reject(value):
        raise ValueError(f'JSON 不接受常數：{value}')
    return json.loads(text, object_pairs_hook=sc.unique_object, parse_constant=reject)


def _format_config(data: dict) -> str:
    return json.dumps(data, ensure_ascii=False, indent=2) + '\n'


def _build_diff(old_text: str, new_text: str, label: str = 'tools/config/site_config.json') -> str:
    lines = list(difflib.unified_diff(
        old_text.splitlines(keepends=True),
        new_text.splitlines(keepends=True),
        fromfile=f'a/{label}',
        tofile=f'b/{label}',
        n=3,
    ))
    return ''.join(lines)


class ConfigEditorEngine:
    def __init__(self, root: Path = ROOT_DIR, config_path: Path = None):
        self.root = Path(root).expanduser().resolve()
        self.config_path = Path(config_path).expanduser().resolve() if config_path else (self.root / 'tools' / 'config' / 'site_config.json')
        self.backup_dir = self.config_path.parent / 'backups'
        self.lock_path = self.root / 'tools' / '.cache' / 'site_build.lock'
        self.token = secrets.token_hex(24)

    def _read_raw(self) -> str:
        return self.config_path.read_text(encoding='utf-8-sig')

    def list_backups(self):
        if not self.backup_dir.is_dir():
            return []
        items = []
        for path in sorted(self.backup_dir.glob('site_config_*.json'), reverse=True)[:MAX_BACKUPS]:
            stat = path.stat()
            items.append({
                'name': path.name,
                'size': stat.st_size,
                'modified_at': datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
            })
        return items

    def get_state(self):
        with ENGINE_LOCK:
            raw = self._read_raw()
            data = _strict_json(raw)
            valid = True
            validation_error = ''
            try:
                sc.validate_config(data)
            except Exception as exc:
                valid = False
                validation_error = str(exc)
            return {
                'token': self.token,
                'root': str(self.root),
                'config_path': str(self.config_path),
                'digest': _digest(raw),
                'valid': valid,
                'validation_error': validation_error,
                'config': data,
                'svgs': sc.load_svgs() or {},
                'backups': self.list_backups(),
            }

    def validate_and_diff(self, payload_config):
        with ENGINE_LOCK:
            if isinstance(payload_config, str):
                data = _strict_json(payload_config)
            elif isinstance(payload_config, dict):
                data = _strict_json(json.dumps(payload_config, ensure_ascii=False))
            else:
                raise ValueError('設定內容必須是 JSON 物件或 JSON 字串。')
            sc.validate_config(data)
            old_raw = self._read_raw()
            new_raw = _format_config(data)
            diff = _build_diff(old_raw, new_raw)
            return {
                'valid': True,
                'changed': old_raw != new_raw,
                'diff': diff,
                'formatted': new_raw,
                'digest': _digest(old_raw),
            }

    def _write_backup(self, raw_text: str) -> str:
        self.backup_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime('%Y%m%d_%H%M%S_%f')[:-3]
        backup_path = self.backup_dir / f'site_config_{stamp}.json'
        atomic_write(backup_path, raw_text)
        old_files = sorted(self.backup_dir.glob('site_config_*.json'), reverse=True)[MAX_BACKUPS:]
        for old in old_files:
            try:
                old.unlink()
            except OSError:
                pass
        return backup_path.name

    def save(self, payload_config, *, expected_digest: str = '', run_inject: bool = False):
        with ENGINE_LOCK:
            old_raw = self._read_raw()
            current_digest = _digest(old_raw)
            if expected_digest and expected_digest != current_digest:
                raise RuntimeError('檔案在開啟後已被外部修改，請先點「重新讀取」再儲存。')

            if isinstance(payload_config, str):
                data = _strict_json(payload_config)
            elif isinstance(payload_config, dict):
                data = _strict_json(json.dumps(payload_config, ensure_ascii=False))
            else:
                raise ValueError('設定內容必須是 JSON 物件。')

            sc.validate_config(data)
            new_raw = _format_config(data)
            changed = (new_raw != old_raw)
            backup_name = None

            with file_lock(self.lock_path):
                if changed:
                    backup_name = self._write_backup(old_raw)
                    atomic_write(self.config_path, new_raw)
                injected_files = []
                if run_inject:
                    injected_files = sc.inject(self.root, config=data)

            return {
                'saved': changed,
                'backup': backup_name,
                'injected': injected_files,
                'digest': _digest(new_raw),
                'config': data,
                'backups': self.list_backups(),
            }

    def run_inject_only(self):
        with ENGINE_LOCK:
            data = sc.load_config(self.config_path)
            with file_lock(self.lock_path):
                injected_files = sc.inject(self.root, config=data)
            return {'injected': injected_files}

    def preview_restore(self, backup_name: str):
        with ENGINE_LOCK:
            target = (self.backup_dir / Path(backup_name).name).resolve()
            if target.parent != self.backup_dir.resolve() or not target.is_file():
                raise ValueError('找不到指定的備份檔案。')
            backup_raw = target.read_text(encoding='utf-8-sig')
            data = _strict_json(backup_raw)
            sc.validate_config(data)
            old_raw = self._read_raw()
            new_raw = _format_config(data)
            return {
                'name': target.name,
                'changed': old_raw != new_raw,
                'diff': _build_diff(old_raw, new_raw),
                'config': data,
            }

    def restore(self, backup_name: str, *, run_inject: bool = False):
        preview = self.preview_restore(backup_name)
        return self.save(preview['config'], run_inject=run_inject)

    # ==========================================
    # 🧪 本地測試控制台（委派至共用模組 tools.build.debug_overrides）
    # ==========================================
    def get_debug_state(self):
        with ENGINE_LOCK:
            return read_local_debug_state(self.root, config_path=self.config_path)

    def apply_debug_state(self, body: dict):
        with ENGINE_LOCK:
            opts = {'minify': True, **(body or {})}
            return apply_and_maybe_minify(
                self.root,
                opts,
                lock_path=self.lock_path,
                config_path=self.config_path,
            )

    def reset_debug_state(self, *, minify: bool = True):
        with ENGINE_LOCK:
            return reset_local_debug_overrides(
                self.root,
                minify=minify,
                lock_path=self.lock_path,
                config_path=self.config_path,
            )


def create_handler(engine: ConfigEditorEngine, html_path: Path):
    class ConfigEditorHandler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            pass

        def _send_json(self, code: int, payload: dict):
            body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
            self.send_response(code)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _send_html(self, html_bytes: bytes):
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(html_bytes)))
            self.end_headers()
            self.wfile.write(html_bytes)

        def _read_json_body(self):
            token = self.headers.get('X-Config-Token', '')
            if not secrets.compare_digest(token, engine.token):
                raise PermissionError('無效的安全性驗證權杖，請重新整理頁面。')
            length = int(self.headers.get('Content-Length') or '0')
            if length > MAX_BODY_BYTES:
                raise ValueError('請求內容超過大小上限。')
            raw = self.rfile.read(length).decode('utf-8') if length else '{}'
            return json.loads(raw)

        def do_GET(self):
            path = urlsplit(self.path).path
            try:
                if path in ('/', '/index.html'):
                    self._send_html(html_path.read_bytes())
                elif path == '/api/config':
                    self._send_json(200, engine.get_state())
                elif path == '/api/debug':
                    self._send_json(200, engine.get_debug_state())
                else:
                    self._send_json(404, {'error': 'Not Found'})
            except Exception as exc:
                self._send_json(500, {'error': str(exc)})

        def do_POST(self):
            path = urlsplit(self.path).path
            try:
                body = self._read_json_body()
                if path == '/api/validate':
                    self._send_json(200, engine.validate_and_diff(body.get('config')))
                elif path == '/api/save':
                    result = engine.save(
                        body.get('config'),
                        expected_digest=str(body.get('digest') or ''),
                        run_inject=bool(body.get('inject')),
                    )
                    self._send_json(200, result)
                elif path == '/api/inject':
                    self._send_json(200, engine.run_inject_only())
                elif path == '/api/restore/preview':
                    self._send_json(200, engine.preview_restore(str(body.get('name') or '')))
                elif path == '/api/restore':
                    result = engine.restore(str(body.get('name') or ''), run_inject=bool(body.get('inject')))
                    self._send_json(200, result)
                elif path == '/api/debug/apply':
                    self._send_json(200, engine.apply_debug_state(body))
                elif path == '/api/debug/reset':
                    self._send_json(200, engine.reset_debug_state(minify=bool(body.get('minify', True))))
                else:
                    self._send_json(404, {'error': 'Not Found'})
            except PermissionError as exc:
                self._send_json(403, {'error': str(exc)})
            except RuntimeError as exc:
                self._send_json(409, {'error': str(exc)})
            except ValueError as exc:
                self._send_json(400, {'error': str(exc)})
            except Exception as exc:
                self._send_json(500, {'error': str(exc)})

    return ConfigEditorHandler


def serve(root: Path = ROOT_DIR, *, port: int = 0, open_browser: bool = True):
    engine = ConfigEditorEngine(root=root)
    html_path = HERE / 'site_config_editor.html'
    if not html_path.is_file():
        raise FileNotFoundError(f'找不到前端介面檔案：{html_path}')
    server = ThreadingHTTPServer(('127.0.0.1', port), create_handler(engine, html_path))
    actual_port = server.server_address[1]
    url = f'http://127.0.0.1:{actual_port}/'
    print(f'[Site Config Editor] 本機服務已啟動：{url}')
    print(f'  設定檔：{engine.config_path}')
    print('  按 Ctrl+C 停止服務。')
    if open_browser:
        threading.Timer(0.3, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\n[Site Config Editor] 已停止服務。')
    finally:
        server.server_close()


def main(argv=None):
    parser = argparse.ArgumentParser(description='Azustock site_config.json 本機網頁編輯器')
    parser.add_argument('--port', type=int, default=0, help='監聽埠號（預設 0 自動選擇空埠）')
    parser.add_argument('--no-open', action='store_true', help='啟動後不自動開啟瀏覽器')
    args = parser.parse_args(argv)
    serve(port=args.port, open_browser=not args.no_open)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
