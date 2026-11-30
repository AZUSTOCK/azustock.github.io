"""Azustock UI Live Studio：本機即時預覽、主題變數調參、元件點選微調、Diff 預覽與安全寫回。"""
import argparse
from datetime import datetime, timezone
import difflib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
from pathlib import Path
import re
import secrets
import sys
import threading
from urllib.parse import unquote, urlsplit
import webbrowser

HERE = Path(__file__).resolve().parent
if not __package__:
    sys.path.insert(0, str(HERE.parents[1]))

from tools.common.build_cache import atomic_write, file_lock
from tools.common.paths import ROOT_DIR
from tools.config import site_config as sc

ENGINE_LOCK = threading.RLock()
MAX_BODY_BYTES = 4 * 1024 * 1024
MAX_BACKUPS = 30

OVERRIDE_BEGIN = '/* BEGIN UI STUDIO OVERRIDES */'
OVERRIDE_END = '/* END UI STUDIO OVERRIDES */'

RE_OVERRIDE_BLOCK = re.compile(
    re.escape(OVERRIDE_BEGIN) + r'(.*?)' + re.escape(OVERRIDE_END),
    re.DOTALL,
)
RE_CSS_RULE = re.compile(r'([^{}]+?)\s*\{([^{}]*)\}', re.DOTALL)
RE_ROOT_BLOCK = re.compile(r'(?m)^:root\s*\{([^}]*)\}')
RE_CSS_VAR = re.compile(r'(--[\w-]+)\s*:\s*([^;]+);')


def _format_json(data: dict) -> str:
    return json.dumps(data, ensure_ascii=False, indent=2) + '\n'


def _build_diff(old_text: str, new_text: str, label: str) -> str:
    return ''.join(difflib.unified_diff(
        old_text.splitlines(keepends=True),
        new_text.splitlines(keepends=True),
        fromfile=f'a/{label}',
        tofile=f'b/{label}',
        n=3,
    ))


def _check_balanced_braces(css_text: str):
    if css_text.count('{') != css_text.count('}'):
        raise ValueError(f"CSS 大括號數量不平衡（{{={css_text.count('{')}, }}={css_text.count('}')}），已取消寫入。")


def parse_root_vars(css_text: str) -> list:
    """解析 style.css 中 :root 區塊的自訂變數（略過 data-URI SVG）。"""
    seen = {}
    ordered = []
    for block in RE_ROOT_BLOCK.finditer(css_text):
        for name, val in RE_CSS_VAR.findall(block.group(1)):
            clean_val = val.strip()
            if clean_val.startswith('url("data:') or clean_val.startswith("url('data:"):
                continue
            if name not in seen:
                item = {'name': name, 'value': clean_val}
                seen[name] = item
                ordered.append(item)
            else:
                seen[name]['value'] = clean_val
    return ordered


def parse_override_rules(css_text: str) -> list:
    """從 style.css 的 UI STUDIO OVERRIDES 區塊解析既有覆寫規則。"""
    m = RE_OVERRIDE_BLOCK.search(css_text)
    if not m:
        return []
    rules = []
    for rm in RE_CSS_RULE.finditer(m.group(1)):
        selector = rm.group(1).strip()
        if not selector or selector.startswith('/*'):
            continue
        decls = {}
        for line in rm.group(2).splitlines():
            line = line.strip().rstrip(';')
            if not line or line.startswith('/*') or ':' not in line:
                continue
            prop, val = line.split(':', 1)
            prop = prop.strip()
            val = val.strip()
            if prop and val:
                decls[prop] = val
        if decls:
            rules.append({'selector': selector, 'declarations': decls})
    return rules


def render_override_block(rules: list) -> str:
    """將覆寫規則清單轉成乾淨的 CSS 標記區塊。"""
    cleaned = []
    for rule in (rules or []):
        sel = str(rule.get('selector') or '').strip()
        decls = rule.get('declarations') or {}
        if not sel or not isinstance(decls, dict):
            continue
        if any(ch in sel for ch in '{}'):
            raise ValueError(f'CSS 選擇器包含不合法字元：{sel}')
        lines = []
        for prop, val in decls.items():
            p = str(prop).strip()
            v = str(val).strip().rstrip(';')
            if not p or not v:
                continue
            if any(ch in p for ch in '{};:') or any(ch in v for ch in '{}'):
                raise ValueError(f'CSS 屬性或數值包含不合法字元：{p}: {v}')
            lines.append(f'    {p}: {v};')
        if lines:
            cleaned.append(f'{sel} {{\n' + '\n'.join(lines) + '\n}')
    if not cleaned:
        return ''
    return f'{OVERRIDE_BEGIN}\n' + '\n\n'.join(cleaned) + f'\n{OVERRIDE_END}\n'


def apply_style_updates(css_text: str, *, root_vars: dict = None, override_rules: list = None) -> str:
    """將 :root 變數修改與 UI STUDIO OVERRIDES 區塊套用至 style.css 內容。"""
    out = css_text
    if root_vars:
        def _replace_root(match):
            body = match.group(1)
            for name, new_val in root_vars.items():
                if not re.fullmatch(r'--[\w-]+', str(name)):
                    continue
                val_str = str(new_val).strip().rstrip(';')
                if any(ch in val_str for ch in '{};'):
                    raise ValueError(f'變數 {name} 數值包含不合法字元：{val_str}')
                body = re.sub(
                    rf'({re.escape(name)}\s*:\s*)([^;]+)(;)',
                    lambda m, v=val_str: m.group(1) + v + m.group(3),
                    body,
                    count=1,
                )
            return ':root {' + body + '}'
        out = RE_ROOT_BLOCK.sub(_replace_root, out)

    if override_rules is not None:
        block = render_override_block(override_rules)
        if RE_OVERRIDE_BLOCK.search(out):
            if block:
                out = RE_OVERRIDE_BLOCK.sub(lambda _: block.rstrip('\n'), out, count=1)
            else:
                out = re.sub(r'\n*' + re.escape(OVERRIDE_BEGIN) + r'.*?' + re.escape(OVERRIDE_END) + r'\n*', '\n', out, count=1, flags=re.DOTALL)
        elif block:
            out = out.rstrip() + '\n\n' + block

    _check_balanced_braces(out)
    return out


class UIStudioEngine:
    def __init__(self, root: Path = ROOT_DIR):
        self.root = Path(root).expanduser().resolve()
        self.config_path = self.root / 'tools' / 'config' / 'site_config.json'
        self.style_path = self.root / 'style.css'
        self.backup_dir = HERE / 'backups'
        self.lock_path = self.root / 'tools' / '.cache' / 'site_build.lock'
        self.token = secrets.token_hex(24)

    def _read_style(self) -> str:
        return self.style_path.read_text(encoding='utf-8')

    def _read_config(self) -> dict:
        return sc.load_config(self.config_path)

    def list_backups(self) -> list:
        if not self.backup_dir.is_dir():
            return []
        items = []
        for path in sorted(self.backup_dir.glob('snapshot_*.json'), reverse=True)[:MAX_BACKUPS]:
            stat = path.stat()
            items.append({
                'name': path.name,
                'size': stat.st_size,
                'modified_at': datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
            })
        return items

    def get_state(self) -> dict:
        with ENGINE_LOCK:
            cfg = self._read_config()
            css = self._read_style()
            return {
                'token': self.token,
                'root': str(self.root),
                'themes': cfg.get('themes', {}),
                'default_theme': cfg.get('site', {}).get('default_theme', 'dark'),
                'root_vars': parse_root_vars(css),
                'override_rules': parse_override_rules(css),
                'backups': self.list_backups(),
            }

    def get_mtimes(self) -> dict:
        result = {}
        for name in ('style.css', 'main.js', 'index_local.html'):
            p = self.root / name
            result[name] = p.stat().st_mtime_ns if p.is_file() else 0
        return result

    def _compute_proposed(self, payload: dict):
        old_cfg = self._read_config()
        old_cfg_raw = self.config_path.read_text(encoding='utf-8-sig')
        old_css = self._read_style()

        new_cfg = json.loads(json.dumps(old_cfg, ensure_ascii=False))
        theme_updates = payload.get('themes') or {}
        for mode in ('dark', 'light'):
            if isinstance(theme_updates.get(mode), dict) and mode in new_cfg.get('themes', {}):
                for key, val in theme_updates[mode].items():
                    if key in new_cfg['themes'][mode]:
                        new_cfg['themes'][mode][key] = str(val).strip()

        sc.validate_config(new_cfg)
        new_cfg_raw = _format_json(new_cfg)
        cfg_changed = (new_cfg_raw != old_cfg_raw)

        # Simulate site_config theme injection into style.css in-memory
        working_css = old_css
        if cfg_changed:
            working_css = sc.replace_region(working_css, 'DARK THEME', sc.render_theme(new_cfg, 'dark'), True)
            working_css = sc.replace_region(working_css, 'LIGHT THEME', sc.render_theme(new_cfg, 'light'), True)

        new_css = apply_style_updates(
            working_css,
            root_vars=payload.get('root_vars') or {},
            override_rules=payload.get('override_rules'),
        )
        css_changed = (new_css != old_css)
        return {
            'old_cfg_raw': old_cfg_raw,
            'new_cfg': new_cfg,
            'new_cfg_raw': new_cfg_raw,
            'cfg_changed': cfg_changed,
            'old_css': old_css,
            'new_css': new_css,
            'css_changed': css_changed,
        }

    def preview_diff(self, payload: dict) -> dict:
        with ENGINE_LOCK:
            res = self._compute_proposed(payload)
            return {
                'cfg_changed': res['cfg_changed'],
                'css_changed': res['css_changed'],
                'cfg_diff': _build_diff(res['old_cfg_raw'], res['new_cfg_raw'], 'tools/config/site_config.json') if res['cfg_changed'] else '',
                'css_diff': _build_diff(res['old_css'], res['new_css'], 'style.css') if res['css_changed'] else '',
            }

    def _write_backup(self, cfg_raw: str, css_raw: str) -> str:
        self.backup_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime('%Y%m%d_%H%M%S_%f')[:-3]
        path = self.backup_dir / f'snapshot_{stamp}.json'
        payload = json.dumps({'site_config': cfg_raw, 'style_css': css_raw}, ensure_ascii=False)
        atomic_write(path, payload)
        for old in sorted(self.backup_dir.glob('snapshot_*.json'), reverse=True)[MAX_BACKUPS:]:
            try:
                old.unlink()
            except OSError:
                pass
        return path.name

    def save(self, payload: dict) -> dict:
        with ENGINE_LOCK:
            res = self._compute_proposed(payload)
            if not res['cfg_changed'] and not res['css_changed']:
                return {
                    'saved': False,
                    'backup': None,
                    'minified': False,
                    'minify_note': '',
                    'state': self.get_state(),
                }

            minified = False
            minify_note = ''
            with file_lock(self.lock_path):
                backup_name = self._write_backup(res['old_cfg_raw'], res['old_css'])
                if res['cfg_changed']:
                    atomic_write(self.config_path, res['new_cfg_raw'])
                if res['css_changed']:
                    atomic_write(self.style_path, res['new_css'])
                if bool(payload.get('minify')):
                    try:
                        import rcssmin  # type: ignore
                        atomic_write(self.root / 'style.min.css', rcssmin.cssmin(res['new_css']))
                        minified = True
                    except Exception as exc:
                        minify_note = f'未更新 style.min.css（{exc}）'

            return {
                'saved': True,
                'backup': backup_name,
                'minified': minified,
                'minify_note': minify_note,
                'state': self.get_state(),
            }

    def restore(self, name: str, *, minify: bool = False) -> dict:
        with ENGINE_LOCK:
            target = (self.backup_dir / Path(name).name).resolve()
            if target.parent != self.backup_dir.resolve() or not target.is_file():
                raise ValueError('找不到指定的備份快照。')
            snap = json.loads(target.read_text(encoding='utf-8'))
            cfg_raw = snap['site_config']
            css_raw = snap['style_css']
            _check_balanced_braces(css_raw)
            sc.validate_config(json.loads(cfg_raw))

            old_cfg_raw = self.config_path.read_text(encoding='utf-8-sig')
            old_css = self._read_style()
            minified = False
            minify_note = ''
            with file_lock(self.lock_path):
                backup_name = self._write_backup(old_cfg_raw, old_css)
                atomic_write(self.config_path, cfg_raw)
                atomic_write(self.style_path, css_raw)
                if minify:
                    try:
                        import rcssmin  # type: ignore
                        atomic_write(self.root / 'style.min.css', rcssmin.cssmin(css_raw))
                        minified = True
                    except Exception as exc:
                        minify_note = f'未更新 style.min.css（{exc}）'
            return {
                'restored': target.name,
                'backup': backup_name,
                'minified': minified,
                'minify_note': minify_note,
                'state': self.get_state(),
            }


def create_handler(engine: UIStudioEngine, html_path: Path):
    class UIStudioHandler(BaseHTTPRequestHandler):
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

        def _read_json_body(self):
            token = self.headers.get('X-Studio-Token', '')
            if not secrets.compare_digest(token, engine.token):
                raise PermissionError('無效的安全性驗證權杖，請重新整理頁面。')
            length = int(self.headers.get('Content-Length') or '0')
            if length > MAX_BODY_BYTES:
                raise ValueError('請求內容超過大小上限。')
            raw = self.rfile.read(length).decode('utf-8') if length else '{}'
            return json.loads(raw)

        def _serve_preview(self, rel_path: str):
            clean = unquote(rel_path).lstrip('/')
            if not clean:
                clean = 'index_local.html'
            target = (engine.root / clean).resolve()
            try:
                target.relative_to(engine.root)
            except ValueError:
                self._send_json(403, {'error': 'Forbidden'})
                return
            if target.is_dir():
                target = target / 'index.html'
            if not target.is_file():
                self._send_json(404, {'error': f'Not Found: {clean}'})
                return
            ctype, _ = mimetypes.guess_type(str(target))
            if not ctype:
                ctype = 'application/octet-stream'
            if ctype.startswith('text/') or ctype in ('application/javascript', 'application/json', 'image/svg+xml'):
                ctype = f'{ctype}; charset=utf-8'
            self._send_bytes(200, ctype, target.read_bytes())

        def do_GET(self):
            path = urlsplit(self.path).path
            try:
                if path in ('/', '/index.html'):
                    self._send_bytes(200, 'text/html; charset=utf-8', html_path.read_bytes())
                elif path == '/api/state':
                    self._send_json(200, engine.get_state())
                elif path == '/api/mtime':
                    self._send_json(200, engine.get_mtimes())
                elif path == '/preview' or path.startswith('/preview/'):
                    self._serve_preview(path[len('/preview'):])
                else:
                    self._send_json(404, {'error': 'Not Found'})
            except Exception as exc:
                self._send_json(500, {'error': str(exc)})

        def do_POST(self):
            path = urlsplit(self.path).path
            try:
                body = self._read_json_body()
                if path == '/api/preview-diff':
                    self._send_json(200, engine.preview_diff(body))
                elif path == '/api/save':
                    self._send_json(200, engine.save(body))
                elif path == '/api/restore':
                    self._send_json(200, engine.restore(str(body.get('name') or ''), minify=bool(body.get('minify'))))
                else:
                    self._send_json(404, {'error': 'Not Found'})
            except PermissionError as exc:
                self._send_json(403, {'error': str(exc)})
            except ValueError as exc:
                self._send_json(400, {'error': str(exc)})
            except Exception as exc:
                self._send_json(500, {'error': str(exc)})

    return UIStudioHandler


def serve(root: Path = ROOT_DIR, *, port: int = 0, open_browser: bool = True):
    engine = UIStudioEngine(root=root)
    html_path = HERE / 'ui_studio.html'
    if not html_path.is_file():
        raise FileNotFoundError(f'找不到前端介面：{html_path}')
    server = ThreadingHTTPServer(('127.0.0.1', port), create_handler(engine, html_path))
    actual_port = server.server_address[1]
    url = f'http://127.0.0.1:{actual_port}/'
    print(f'[UI Live Studio] 本機服務已啟動：{url}')
    print(f'  專案目錄：{engine.root}')
    print('  按 Ctrl+C 停止服務。')
    if open_browser:
        threading.Timer(0.3, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\n[UI Live Studio] 已停止服務。')
    finally:
        server.server_close()


def main(argv=None):
    parser = argparse.ArgumentParser(description='Azustock UI Live Studio 本機即時預覽與微調工具')
    parser.add_argument('--port', type=int, default=0, help='監聽埠號（預設 0 自動選擇空埠）')
    parser.add_argument('--no-open', action='store_true', help='啟動後不自動開啟瀏覽器')
    args = parser.parse_args(argv)
    serve(port=args.port, open_browser=not args.no_open)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
