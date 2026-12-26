"""Site Config 本機網頁編輯器：視覺化檢視、驗證、Diff 預覽、備份還原並一鍵注入 main.js / style.css。"""
import argparse
from datetime import datetime
import hashlib
from http.server import ThreadingHTTPServer
import json
import mimetypes
from pathlib import Path
import secrets
import subprocess
import sys
import threading
from urllib.parse import parse_qs, urlsplit

HERE = Path(__file__).resolve().parent
if not __package__:
    sys.path.insert(0, str(HERE.parents[1]))

from tools.build.debug_overrides import (
    apply_and_maybe_minify,
    read_local_debug_state,
    reset_local_debug_overrides,
)
from tools.common.backup_store import BackupStore, MAX_BACKUPS, build_unified_diff
from tools.common.build_cache import atomic_write, file_lock
from tools.common.json_utils import format_json_pretty, strict_json
from tools.common.web_server import LocalToolHandler, read_guide_doc, serve_local_http
from tools.common.cout import cout
from tools.common.paths import BUILD_LOCK_REL, ROOT_DIR
from tools.config import site_config as sc

ENGINE_LOCK = threading.RLock()
MAX_BODY_BYTES = 2 * 1024 * 1024
ASSET_EXTS = {'.png', '.jpg', '.jpeg', '.webp', '.svg', '.ico', '.gif', '.avif'}
RESOURCE_EXTS = {'.md', '.txt'}
REBUILD_TIMEOUT_SEC = 90
_EXTRA_MIME = {
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon',
    '.avif': 'image/avif',
}


def _digest(text: str) -> str:
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def _strict_json(text: str):
    return strict_json(text, object_pairs_hook=sc.unique_object)


_format_config = format_json_pretty
_build_diff = build_unified_diff


class ConfigEditorEngine:
    def __init__(self, root: Path = ROOT_DIR, config_path: Path = None):
        self.root = Path(root).expanduser().resolve()
        self.config_path = Path(config_path).expanduser().resolve() if config_path else (self.root / 'tools' / 'config' / 'site_config.json')
        self.backup_dir = self.config_path.parent / 'backups'
        self.lock_path = self.root / BUILD_LOCK_REL
        self.token = secrets.token_hex(24)

    def _read_raw(self) -> str:
        return self.config_path.read_text(encoding='utf-8-sig')

    @property
    def _backups(self) -> BackupStore:
        return BackupStore(self.backup_dir, max_backups=MAX_BACKUPS)

    def list_backups(self):
        return self._backups.list_backups()

    def _resolve_repo_path(self, rel_path: str):
        raw = str(rel_path or '').strip().replace('\\', '/')
        if not raw or '\x00' in raw:
            raise ValueError('檔案路徑不可為空。')
        while raw.startswith('./'):
            raw = raw[2:]
        if raw.startswith('/') or (len(raw) >= 2 and raw[1] == ':'):
            raise ValueError('僅接受相對於專案根目錄的檔案路徑。')
        parts = [p for p in raw.split('/') if p]
        if not parts or any(p in ('.', '..') for p in parts):
            raise ValueError('不合法的相對路徑。')
        norm = '/'.join(parts)
        target = (self.root / norm).resolve()
        if not target.is_relative_to(self.root):
            raise ValueError('路徑不可超出專案根目錄。')
        return norm, target

    def _validate_resource_path(self, rel_path: str):
        norm, target = self._resolve_repo_path(rel_path)
        if target.suffix.lower() not in RESOURCE_EXTS:
            raise ValueError('僅支援檢視或編輯 .md / .txt 資源檔案。')
        in_allowed_dir = ('/' not in norm) or norm.startswith('content/') or norm.startswith('config/')
        if not in_allowed_dir:
            raise ValueError('僅允許存取專案根目錄、content/ 或 config/ 下的資源檔案。')
        return norm, target

    def list_assets_and_resources(self):
        with ENGINE_LOCK:
            assets = []
            assets_dir = self.root / 'assets'
            if assets_dir.is_dir():
                for p in sorted(assets_dir.rglob('*')):
                    if p.is_file() and p.suffix.lower() in ASSET_EXTS:
                        rel = p.relative_to(self.root).as_posix()
                        assets.append({'path': rel, 'size': p.stat().st_size})

            resources_seen = set()
            resources = []
            def _add_res(p: Path):
                if not p.is_file() or p.suffix.lower() not in RESOURCE_EXTS:
                    return
                if any(part.startswith('.') for part in p.relative_to(self.root).parts):
                    return
                rel = p.relative_to(self.root).as_posix()
                if rel not in resources_seen:
                    resources_seen.add(rel)
                    resources.append({'path': rel, 'size': p.stat().st_size})

            for sub in ('content', 'config'):
                d = self.root / sub
                if d.is_dir():
                    for p in sorted(d.rglob('*')):
                        _add_res(p)
            for p in sorted(self.root.iterdir()):
                if p.is_file():
                    _add_res(p)

            resources.sort(key=lambda item: item['path'])
            return {'assets': assets, 'resources': resources}

    def read_asset_bytes(self, rel_path: str):
        norm, target = self._resolve_repo_path(rel_path)
        if not norm.startswith('assets/') or target.suffix.lower() not in ASSET_EXTS:
            raise ValueError('僅允許預覽 assets/ 內的圖片檔案。')
        if not target.is_file():
            raise FileNotFoundError(f'找不到圖片檔案：{norm}')
        ctype = _EXTRA_MIME.get(target.suffix.lower()) or mimetypes.guess_type(target.name)[0] or 'application/octet-stream'
        return target.read_bytes(), ctype

    def read_resource(self, rel_path: str):
        with ENGINE_LOCK:
            norm, target = self._validate_resource_path(rel_path)
            if target.is_file():
                text = target.read_text(encoding='utf-8-sig')
                size = target.stat().st_size
                exists = True
            else:
                text = ''
                size = 0
                exists = False
            return {
                'path': norm,
                'exists': exists,
                'content': text,
                'digest': _digest(text),
                'size': size,
                'readonly_default': norm.upper() == 'LICENSE.MD',
            }

    def save_resource(self, rel_path: str, content, *, expected_digest: str = ''):
        if not isinstance(content, str):
            raise ValueError('資源檔案內容必須為文字字串。')
        with ENGINE_LOCK:
            norm, target = self._validate_resource_path(rel_path)
            with file_lock(self.lock_path):
                existed = target.is_file()
                old_text = target.read_text(encoding='utf-8-sig') if existed else ''
                current_digest = _digest(old_text)
                if expected_digest and expected_digest != current_digest:
                    raise RuntimeError('檔案在開啟後已被外部修改，請先重新讀取再儲存。')
                changed = (content != old_text) or (not existed)
                backup_name = None
                if changed:
                    if existed:
                        res_bak_dir = self.backup_dir / 'resources'
                        res_bak_dir.mkdir(parents=True, exist_ok=True)
                        ts = datetime.now().strftime('%Y%m%d_%H%M%S')
                        safe_name = norm.replace('/', '__')
                        bak_path = res_bak_dir / f'{ts}_{safe_name}.bak'
                        atomic_write(bak_path, old_text)
                        backup_name = f'resources/{bak_path.name}'
                    target.parent.mkdir(parents=True, exist_ok=True)
                    atomic_write(target, content)
                return {
                    'saved': changed,
                    'path': norm,
                    'backup': backup_name,
                    'digest': _digest(content),
                    'size': len(content.encode('utf-8')),
                }

    def run_rebuild(self):
        script = self.root / 'tools' / 'build' / 'generate_projects.py'
        if not script.is_file():
            raise FileNotFoundError(f'找不到建置腳本：{script}')
        with ENGINE_LOCK:
            with file_lock(self.lock_path):
                proc = subprocess.run(
                    [sys.executable, str(script), '--skip-github'],
                    cwd=str(self.root),
                    capture_output=True,
                    text=True,
                    encoding='utf-8',
                    errors='replace',
                    timeout=REBUILD_TIMEOUT_SEC,
                )
            combined = '\n'.join(s.strip() for s in (proc.stdout, proc.stderr) if s and s.strip())
            if len(combined) > 16000:
                combined = combined[-16000:]
            return {
                'ok': proc.returncode == 0,
                'returncode': proc.returncode,
                'output': combined,
            }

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

    def _write_backup(self) -> str:
        return self._backups.capture_workspace(
            self.root,
            source='site_config_editor',
            config_path=self.config_path,
        )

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
                    backup_name = self._write_backup()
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
            target, snap = self._backups.load_snapshot(backup_name)
            backup_raw = snap['site_config']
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
    class ConfigEditorHandler(LocalToolHandler):
        def _read_json_body(self):
            return super()._read_json_body(
                max_bytes=MAX_BODY_BYTES,
                token_header='X-Config-Token',
                expected_token=engine.token,
            )

        def do_GET(self):
            parsed = urlsplit(self.path)
            path = parsed.path
            qs = parse_qs(parsed.query)
            try:
                if path in ('/', '/index.html'):
                    self._send_html(html_path.read_bytes())
                elif path == '/api/config':
                    self._send_json(200, engine.get_state())
                elif path == '/api/assets':
                    self._send_json(200, engine.list_assets_and_resources())
                elif path == '/api/asset':
                    rel = (qs.get('path') or [''])[0]
                    data, ctype = engine.read_asset_bytes(rel)
                    self._send_bytes(200, ctype, data)
                elif path == '/api/resource':
                    rel = (qs.get('path') or [''])[0]
                    self._send_json(200, engine.read_resource(rel))
                elif path == '/api/debug':
                    self._send_json(200, engine.get_debug_state())
                elif path == '/api/guide':
                    self._send_json(200, read_guide_doc(engine.root, 'site_config_editor_guide.md'))
                else:
                    self._send_json(404, {'error': 'Not Found'})
            except FileNotFoundError as exc:
                self._send_json(404, {'error': str(exc)})
            except ValueError as exc:
                self._send_json(400, {'error': str(exc)})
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
                elif path == '/api/rebuild':
                    self._send_json(200, engine.run_rebuild())
                elif path == '/api/resource/save':
                    result = engine.save_resource(
                        str(body.get('path') or ''),
                        body.get('content'),
                        expected_digest=str(body.get('digest') or ''),
                    )
                    self._send_json(200, result)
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
            except FileNotFoundError as exc:
                self._send_json(404, {'error': str(exc)})
            except subprocess.TimeoutExpired:
                self._send_json(504, {'error': f'重建逾時（超過 {REBUILD_TIMEOUT_SEC} 秒）。'})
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
    serve_local_http(
        lambda p: ThreadingHTTPServer(('127.0.0.1', p), create_handler(engine, html_path)),
        port=port,
        fallback_random_port=False,
        open_browser=open_browser,
        tool_id='config_editor',
        root_dir=root,
        banner_fn=lambda srv, url: (cout.stage('Site Config Editor', f'本機服務已啟動：{url}', icon_key='config'), cout.info(f'設定檔：{engine.config_path}', icon_key='folder'), cout.info('按 Ctrl+C 停止服務。')),
        stop_message='\n[Site Config Editor] 已停止服務。',
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description='Azustock site_config.json 本機網頁編輯器')
    parser.add_argument('--port', type=int, default=0, help='監聽埠號（預設 0 自動選擇空埠）')
    parser.add_argument('--no-open', action='store_true', help='啟動後不自動開啟瀏覽器')
    args = parser.parse_args(argv)
    serve(port=args.port, open_browser=not args.no_open)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
