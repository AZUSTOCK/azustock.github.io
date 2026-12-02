"""Azustock Content Studio — 文章與專案視覺化管理、縮圖挑選、Key/Tag 整合與真實樣式預覽。"""
from __future__ import annotations

import argparse
import json
import mimetypes
import os
import re
import secrets
import subprocess
import sys
from datetime import datetime, timezone
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlsplit

from tools.common.backup_store import build_unified_diff
from tools.common.build_cache import atomic_write
from tools.common.cout import cout
from tools.common.paths import PROJECTS_DIR, ROOT_DIR
from tools.common.web_server import LocalToolHandler, build_local_csp, serve_local_http
from tools.config import site_config as site_cfg

HERE = Path(__file__).resolve().parent
HTML_PATH = HERE / 'content_studio.html'
BACKUP_DIR = HERE / 'backups'
MAX_BACKUPS = 30

IMAGE_EXTS = {'.webp', '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.svg'}
FALLBACK_RASTER_EXTS = ('.png', '.jpg', '.jpeg', '.gif', '.bmp')
RE_FOLDER_META = re.compile(r'^(-?\d+)_+(.*)$')


def parse_folder_meta(name: str) -> tuple[int, str]:
    m = RE_FOLDER_META.match(name)
    return (int(m.group(1)), m.group(2)) if m else (999, name)


def _safe_rel_path(raw_rel: str) -> Path:
    clean = str(raw_rel or '').replace('\\', '/').strip().strip('/')
    if not clean or '..' in Path(clean).parts:
        raise ValueError('無效的專案路徑。')
    target = (ROOT_DIR / clean).resolve()
    proj_root = PROJECTS_DIR.resolve()
    if target != proj_root and not target.is_relative_to(proj_root):
        raise ValueError('只能存取 projects/ 目錄內的內容。')
    return target


def _resolve_cover_media(folder: Path, cover_name: str, api_thumb_rel: str = '') -> dict:
    """解析封面縮圖路徑，支援 XXX.webp → XXX.png 自動 fallback 與待轉檔狀態標記。"""
    if not cover_name:
        return {'cover_url': '', 'pending_webp': False, 'missing': False, 'has_api_thumb': False}

    raw_cover = str(cover_name).strip()
    if raw_cover.startswith(('http://', 'https://')):
        return {'cover_url': raw_cover, 'pending_webp': False, 'missing': False, 'has_api_thumb': False}

    has_api_thumb = bool(api_thumb_rel and (ROOT_DIR / api_thumb_rel).is_file())
    if raw_cover.startswith(('projects/', './projects/', 'assets/', './assets/')):
        candidate = (ROOT_DIR / raw_cover.lstrip('./')).resolve()
    else:
        candidate = (folder / raw_cover).resolve()

    if candidate.is_file() and candidate.is_relative_to(ROOT_DIR.resolve()):
        rel = candidate.relative_to(ROOT_DIR.resolve()).as_posix()
        return {
            'cover_url': f'/media/{quote(rel, safe="/")}',
            'pending_webp': False,
            'missing': False,
            'has_api_thumb': has_api_thumb,
        }

    # 若指定為 XXX.webp 但尚未打包轉檔，自動尋找同名 .png/.jpg 預覽
    if candidate.suffix.lower() == '.webp':
        for ext in FALLBACK_RASTER_EXTS:
            alt = candidate.with_suffix(ext)
            if alt.is_file() and alt.is_relative_to(ROOT_DIR.resolve()):
                rel = alt.relative_to(ROOT_DIR.resolve()).as_posix()
                return {
                    'cover_url': f'/media/{quote(rel, safe="/")}',
                    'pending_webp': True,
                    'missing': False,
                    'has_api_thumb': has_api_thumb,
                }

    return {'cover_url': '', 'pending_webp': False, 'missing': True, 'has_api_thumb': has_api_thumb}


def _find_md_file(folder: Path) -> Path | None:
    if not folder.is_dir():
        return None
    for p in sorted(folder.iterdir()):
        if p.is_file() and p.suffix.lower() == '.md':
            return p
    return None


def _list_folder_media(folder: Path) -> list[dict]:
    if not folder.is_dir():
        return []
    root_res = ROOT_DIR.resolve()
    items = []
    all_names = {p.name.lower() for p in folder.iterdir() if p.is_file()}
    for p in sorted(folder.iterdir()):
        if not p.is_file() or p.suffix.lower() not in IMAGE_EXTS:
            continue
        stem = p.stem
        ext = p.suffix.lower()
        is_ori = '_ori' in stem.lower()
        webp_exists = (stem + '.webp').lower() in all_names
        pending_webp = (not is_ori) and (ext in FALLBACK_RASTER_EXTS) and (not webp_exists)
        rel = p.resolve().relative_to(root_res).as_posix()
        items.append({
            'name': p.name,
            'stem': stem,
            'ext': ext,
            'size': p.stat().st_size,
            'url': f'/media/{quote(rel, safe="/")}',
            'is_ori': is_ori,
            'webp_name': p.name if (is_ori or ext == '.svg') else f'{stem}.webp',
            'webp_exists': webp_exists or ext == '.webp',
            'pending_webp': pending_webp,
        })
    return items


def _read_detail(path: Path) -> dict:
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding='utf-8-sig'))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def scan_content_tree() -> dict:
    """掃描 projects/ 目錄樹並整合 site_config 狀態標籤與全站金鑰清單。"""
    cfg = site_cfg.load_config()
    status_tags = cfg.get('status', {}).get('tags', {})
    themes = cfg.get('themes', {})
    sensitive_templates = list((cfg.get('sensitive_templates') or {}).keys())

    known_keys: set[str] = set()
    categories = []

    if PROJECTS_DIR.is_dir():
        for cat_dir in sorted(PROJECTS_DIR.iterdir()):
            if not cat_dir.is_dir() or cat_dir.name.startswith('.'):
                continue
            cat_order, cat_clean = parse_folder_meta(cat_dir.name)
            cat_detail = _read_detail(cat_dir / 'detail.json')
            cat_rel = cat_dir.relative_to(ROOT_DIR).as_posix()
            cat_cover = _resolve_cover_media(cat_dir, str(cat_detail.get('cover') or ''))

            projects = []
            proj_dirs = []
            for root_s, dirs, files in os.walk(cat_dir):
                dirs.sort()
                if 'articles' in dirs:
                    dirs.remove('articles')
                cur = Path(root_s)
                if cur != cat_dir and 'detail.json' in files:
                    proj_dirs.append(cur)

            for proj_dir in sorted(proj_dirs):
                p_order, p_clean = parse_folder_meta(proj_dir.name)
                p_detail = _read_detail(proj_dir / 'detail.json')
                p_rel = proj_dir.relative_to(ROOT_DIR).as_posix()
                for kfield in ('required_key', 'key'):
                    kv = p_detail.get(kfield)
                    if isinstance(kv, str) and kv.strip():
                        known_keys.add(kv.strip())
                p_cover = _resolve_cover_media(
                    proj_dir,
                    str(p_detail.get('cover') or ''),
                    f'api/{p_clean}/cover_thumb.webp',
                )

                articles = []
                art_root = proj_dir / 'articles'
                if art_root.is_dir():
                    art_dirs = []
                    for a_root_s, a_dirs, a_files in os.walk(art_root):
                        a_dirs.sort()
                        if 'detail.json' in a_files:
                            art_dirs.append(Path(a_root_s))
                    for art_dir in sorted(art_dirs):
                        a_order, a_clean = parse_folder_meta(art_dir.name)
                        a_detail = _read_detail(art_dir / 'detail.json')
                        a_rel = art_dir.relative_to(ROOT_DIR).as_posix()
                        for kfield in ('required_key', 'key'):
                            kv = a_detail.get(kfield)
                            if isinstance(kv, str) and kv.strip():
                                known_keys.add(kv.strip())
                        a_cover = _resolve_cover_media(
                            art_dir,
                            str(a_detail.get('cover') or ''),
                            f'api/{p_clean}/{a_clean}/cover_thumb.webp',
                        )
                        articles.append({
                            'kind': 'article',
                            'id': a_clean,
                            'folder': art_dir.name,
                            'rel_path': a_rel,
                            'title': str(a_detail.get('title') or a_clean),
                            'description': str(a_detail.get('description') or ''),
                            'order': a_detail.get('order', a_order),
                            'pinned': bool(a_detail.get('pinned')),
                            'hidden': bool(a_detail.get('hidden')),
                            'sensitive': bool(a_detail.get('sensitive')),
                            'required_key': str(a_detail.get('required_key') or a_detail.get('key') or ''),
                            'tags': list(a_detail.get('tags') or []),
                            'has_md': _find_md_file(art_dir) is not None,
                            **a_cover,
                        })
                    articles.sort(key=lambda x: (-1 if x['pinned'] else 0, int(x['order']) if str(x['order']).lstrip('-').isdigit() else 999, x['folder']))

                projects.append({
                    'kind': 'project',
                    'id': p_clean,
                    'folder': proj_dir.name,
                    'rel_path': p_rel,
                    'title': str(p_detail.get('title') or p_clean),
                    'description': str(p_detail.get('description') or ''),
                    'order': p_detail.get('order', p_order),
                    'pinned': bool(p_detail.get('pinned')),
                    'hidden': bool(p_detail.get('hidden')),
                    'sensitive': bool(p_detail.get('sensitive')),
                    'required_key': str(p_detail.get('required_key') or p_detail.get('key') or ''),
                    'tags': list(p_detail.get('tags') or []),
                    'articles': articles,
                    **p_cover,
                })
            projects.sort(key=lambda x: (-1 if x['pinned'] else 0, int(x['order']) if str(x['order']).lstrip('-').isdigit() else 999, x['folder']))

            categories.append({
                'kind': 'category',
                'id': cat_clean,
                'folder': cat_dir.name,
                'rel_path': cat_rel,
                'title': str(cat_detail.get('title') or cat_clean),
                'description': str(cat_detail.get('description') or ''),
                'order': cat_detail.get('order', cat_order),
                'projects': projects,
                **cat_cover,
            })
        categories.sort(key=lambda x: (int(x['order']) if str(x['order']).lstrip('-').isdigit() else 999, x['folder']))

    return {
        'categories': categories,
        'status_tags': status_tags,
        'known_keys': sorted(known_keys),
        'sensitive_templates': sensitive_templates,
        'tag_expire_days': site_cfg.TAG_EXPIRE_DAYS,
        'themes': list(themes.keys()),
    }


def _backup_slug(rel_path: str) -> str:
    return re.sub(r'[^A-Za-z0-9_-]+', '_', rel_path.strip('/'))[:80]


def list_item_backups(rel_path: str) -> list[dict]:
    if not BACKUP_DIR.is_dir():
        return []
    prefix = _backup_slug(rel_path) + '__'
    files = sorted(BACKUP_DIR.glob(f'{prefix}*.json'), key=lambda p: p.stat().st_mtime, reverse=True)
    out = []
    for p in files[:MAX_BACKUPS]:
        out.append({
            'name': p.name,
            'size': p.stat().st_size,
            'modified': datetime.fromtimestamp(p.stat().st_mtime).strftime('%Y-%m-%d %H:%M:%S'),
        })
    return out


def write_item_backup(rel_path: str, detail_text: str, md_name: str, md_text: str | None) -> str:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime('%Y%m%d_%H%M%S_%f')[:-3]
    prefix = _backup_slug(rel_path) + '__'
    path = BACKUP_DIR / f'{prefix}{stamp}.json'
    payload = {
        'rel_path': rel_path,
        'created_at': datetime.now(timezone.utc).isoformat(),
        'detail_text': detail_text,
        'md_name': md_name,
        'md_text': md_text,
    }
    atomic_write(path, json.dumps(payload, ensure_ascii=False, indent=2) + '\n')
    stale = sorted(BACKUP_DIR.glob(f'{prefix}*.json'), key=lambda p: p.stat().st_mtime, reverse=True)[MAX_BACKUPS:]
    for old in stale:
        old.unlink(missing_ok=True)
    return path.name


def load_item(rel_path: str) -> dict:
    folder = _safe_rel_path(rel_path)
    if not folder.is_dir():
        raise FileNotFoundError(f'找不到目錄：{rel_path}')
    rel_norm = folder.relative_to(ROOT_DIR.resolve()).as_posix()
    detail_path = folder / 'detail.json'
    detail = _read_detail(detail_path)
    md_path = _find_md_file(folder)
    md_text = md_path.read_text(encoding='utf-8-sig') if md_path else None

    parts = Path(rel_norm).parts
    if len(parts) == 2:
        kind = 'category'
    elif 'articles' in parts:
        kind = 'article'
    else:
        kind = 'project'

    cover_info = _resolve_cover_media(folder, str(detail.get('cover') or ''))
    return {
        'kind': kind,
        'rel_path': rel_norm,
        'folder': folder.name,
        'detail': detail,
        'detail_exists': detail_path.is_file(),
        'md_name': md_path.name if md_path else '',
        'md_text': md_text,
        'media': _list_folder_media(folder),
        'backups': list_item_backups(rel_norm),
        **cover_info,
    }


def compute_item_diff(rel_path: str, new_detail: dict, new_md: str | None) -> dict:
    folder = _safe_rel_path(rel_path)
    rel_norm = folder.relative_to(ROOT_DIR.resolve()).as_posix()
    detail_path = folder / 'detail.json'
    old_detail = _read_detail(detail_path)
    old_detail_text = detail_path.read_text(encoding='utf-8-sig') if detail_path.is_file() else '{}\n'
    new_detail_text = json.dumps(new_detail, ensure_ascii=False, indent=2) + '\n'

    field_changes = []
    all_keys = sorted(set(old_detail.keys()) | set(new_detail.keys()))
    for k in all_keys:
        b = old_detail.get(k)
        a = new_detail.get(k)
        if b != a:
            field_changes.append({'field': k, 'before': b, 'after': a})

    detail_diff = build_unified_diff(old_detail_text, new_detail_text, f'{rel_norm}/detail.json')

    md_path = _find_md_file(folder)
    md_diff = ''
    md_changed = False
    md_added = 0
    md_removed = 0
    if new_md is not None and md_path is not None:
        old_md = md_path.read_text(encoding='utf-8-sig').replace('\r\n', '\n')
        norm_new_md = str(new_md).replace('\r\n', '\n')
        if old_md != norm_new_md:
            md_changed = True
            md_diff = build_unified_diff(old_md, norm_new_md, f'{rel_norm}/{md_path.name}')
            for line in md_diff.splitlines():
                if line.startswith('+') and not line.startswith('+++'):
                    md_added += 1
                elif line.startswith('-') and not line.startswith('---'):
                    md_removed += 1

    changed_files = []
    if bool(field_changes) or (old_detail_text.strip() != new_detail_text.strip()):
        changed_files.append(f'{rel_norm}/detail.json')
    if md_changed and md_path is not None:
        changed_files.append(f'{rel_norm}/{md_path.name}')

    return {
        'has_changes': len(changed_files) > 0,
        'changed_files': changed_files,
        'field_changes': field_changes,
        'detail_diff': detail_diff,
        'md_diff': md_diff,
        'md_added': md_added,
        'md_removed': md_removed,
    }


def save_item(rel_path: str, new_detail: dict, new_md: str | None) -> dict:
    if not isinstance(new_detail, dict):
        raise ValueError('detail.json 內容必須為 JSON 物件。')
    folder = _safe_rel_path(rel_path)
    if not folder.is_dir():
        raise FileNotFoundError(f'找不到目錄：{rel_path}')
    rel_norm = folder.relative_to(ROOT_DIR.resolve()).as_posix()
    detail_path = folder / 'detail.json'
    md_path = _find_md_file(folder)

    old_detail_text = detail_path.read_text(encoding='utf-8-sig') if detail_path.is_file() else '{}\n'
    old_md_text = md_path.read_text(encoding='utf-8-sig') if md_path else None
    backup_name = write_item_backup(rel_norm, old_detail_text, md_path.name if md_path else '', old_md_text)

    new_detail_text = json.dumps(new_detail, ensure_ascii=False, indent=2) + '\n'
    atomic_write(detail_path, new_detail_text)
    if new_md is not None and md_path is not None:
        atomic_write(md_path, str(new_md).replace('\r\n', '\n'))

    return {
        'ok': True,
        'backup_name': backup_name,
        'item': load_item(rel_norm),
        'tree': scan_content_tree(),
    }


def restore_item_backup(rel_path: str, backup_name: str) -> dict:
    folder = _safe_rel_path(rel_path)
    rel_norm = folder.relative_to(ROOT_DIR.resolve()).as_posix()
    clean = Path(str(backup_name or '')).name
    target = (BACKUP_DIR / clean).resolve()
    if not clean or target.parent != BACKUP_DIR.resolve() or not target.is_file():
        raise FileNotFoundError('找不到指定的備份檔案。')
    snap = json.loads(target.read_text(encoding='utf-8'))
    if snap.get('rel_path') != rel_norm:
        raise ValueError('此備份不屬於目前的專案／文章。')

    # Save current state before restoring so restore itself can be undone
    detail_path = folder / 'detail.json'
    md_path = _find_md_file(folder)
    cur_detail = detail_path.read_text(encoding='utf-8-sig') if detail_path.is_file() else '{}\n'
    cur_md = md_path.read_text(encoding='utf-8-sig') if md_path else None
    write_item_backup(rel_norm, cur_detail, md_path.name if md_path else '', cur_md)

    atomic_write(detail_path, snap.get('detail_text') or '{}\n')
    if snap.get('md_name') and snap.get('md_text') is not None:
        atomic_write(folder / snap['md_name'], snap['md_text'])

    return {
        'ok': True,
        'item': load_item(rel_norm),
        'tree': scan_content_tree(),
    }


def create_handler():
    csrf_token = secrets.token_urlsafe(24)
    csp_header = build_local_csp(allow_local_frame=True)

    class ContentStudioHandler(LocalToolHandler):
        def _common_headers(self):
            return {'Content-Security-Policy': csp_header}

        def do_GET(self):
            parsed = urlsplit(self.path)
            path = parsed.path
            qs = parse_qs(parsed.query)

            if path in ('/', '/index.html'):
                html = HTML_PATH.read_text(encoding='utf-8').replace('__CSRF_TOKEN__', csrf_token)
                self._send_html(html.encode('utf-8'), extra_headers=self._common_headers())
                return

            if path == '/site-assets/style.css':
                css_file = ROOT_DIR / 'style.css'
                data = css_file.read_bytes() if css_file.is_file() else b''
                self._send_bytes(200, 'text/css; charset=utf-8', data, extra_headers=self._common_headers())
                return

            if path.startswith('/media/'):
                rel = unquote(path[len('/media/'):]).lstrip('/')
                target = (ROOT_DIR / rel).resolve()
                root_res = ROOT_DIR.resolve()
                if not target.is_relative_to(root_res):
                    self.send_error(403)
                    return
                if not target.is_file() and target.suffix.lower() == '.webp':
                    for ext in FALLBACK_RASTER_EXTS:
                        alt = target.with_suffix(ext)
                        if alt.is_file() and alt.is_relative_to(root_res):
                            target = alt
                            break
                if not target.is_file():
                    self.send_error(404)
                    return
                ctype = mimetypes.guess_type(target.name)[0] or 'application/octet-stream'
                self._send_bytes(200, ctype, target.read_bytes(), extra_headers=self._common_headers())
                return

            if path == '/api/tree':
                self._send_json(200, scan_content_tree(), extra_headers=self._common_headers())
                return

            if path == '/api/item':
                rel = (qs.get('path') or [''])[0]
                try:
                    self._send_json(200, load_item(rel), extra_headers=self._common_headers())
                except Exception as exc:
                    self._send_json(400, {'error': str(exc)}, extra_headers=self._common_headers())
                return

            self._send_json(404, {'error': 'Not Found'}, extra_headers=self._common_headers())

        def do_POST(self):
            if not self._is_local_request():
                self._send_json(403, {'error': 'Forbidden origin'})
                return
            parsed = urlsplit(self.path)
            try:
                body = self._read_json_body(
                    token_header='X-Content-Studio-Token',
                    expected_token=csrf_token,
                    require_content_type=True,
                )
            except PermissionError as exc:
                self._send_json(403, {'error': str(exc)})
                return
            except ValueError as exc:
                self._send_json(400, {'error': str(exc)})
                return

            try:
                if parsed.path == '/api/diff':
                    res = compute_item_diff(body.get('rel_path', ''), body.get('detail') or {}, body.get('md_text'))
                    self._send_json(200, res)
                    return
                if parsed.path == '/api/save':
                    res = save_item(body.get('rel_path', ''), body.get('detail') or {}, body.get('md_text'))
                    self._send_json(200, res)
                    return
                if parsed.path == '/api/restore':
                    res = restore_item_backup(body.get('rel_path', ''), body.get('backup_name', ''))
                    self._send_json(200, res)
                    return
                if parsed.path == '/api/rebuild':
                    proc = subprocess.run(
                        [sys.executable, '-u', 'generate_projects.py', '--skip-github'],
                        cwd=str(ROOT_DIR),
                        capture_output=True,
                        text=True,
                        encoding='utf-8',
                        errors='replace',
                        timeout=120,
                    )
                    self._send_json(200, {
                        'ok': proc.returncode == 0,
                        'returncode': proc.returncode,
                        'output': (proc.stdout or '') + (('\n' + proc.stderr) if proc.stderr else ''),
                        'tree': scan_content_tree(),
                    })
                    return
                self._send_json(404, {'error': 'Not Found'})
            except Exception as exc:
                self._send_json(400, {'error': str(exc)})

    return ContentStudioHandler


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description='Azustock Content Studio（文章與專案管理工具）')
    parser.add_argument('--port', type=int, default=8769, help='監聽埠號（預設 8769）')
    parser.add_argument('--no-open', action='store_true', help='啟動後不自動開啟瀏覽器')
    args = parser.parse_args(argv)
    return serve_local_http(
        lambda p: ThreadingHTTPServer(('127.0.0.1', p), create_handler()),
        port=args.port,
        open_browser=not args.no_open,
        banner_fn=lambda srv, url: cout.stage('Content Studio', f'文章與專案管理工具已啟動：{url}', icon_key='rocket'),
        stop_message='Content Studio 已停止。',
    )


if __name__ == '__main__':
    raise SystemExit(main())
