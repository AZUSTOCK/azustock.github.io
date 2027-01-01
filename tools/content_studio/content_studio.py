"""Azustock Content Studio 本機視覺化內容管理與即時預覽伺服器入口。"""
import argparse
import mimetypes
import re
import secrets
import subprocess
import sys
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

HERE = Path(__file__).resolve().parent
ROOT_DIR = HERE.parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from tools.common.cout import cout
from tools.common.web_server import LocalToolHandler, build_local_csp, read_guide_doc, read_site_version as _read_site_version, serve_local_http
from tools.content_studio.studio_ops import (
    ASSETS_DIR,
    BACKUP_DIR as BACKUP_DIR,  # noqa: F401 - re-exported for studio_ops._ctx() & test patching
    HTML_PATH,
    PREVIEW_HTML_PATH,
    PROJECTS_DIR as PROJECTS_DIR,  # noqa: F401 - re-exported for studio_ops._ctx() & test patching
    SITE_JS_MODULES,
    _extract_site_lightbox_html,
    _item_sort_key as _item_sort_key,  # noqa: F401 - re-exported for unit tests
    _resolve_media_with_fallback,
    compute_item_diff,
    create_content_item,
    duplicate_content_item,
    rename_content_item,
    delete_content_item,
    delete_media_file,
    load_blocks_schema,
    load_item,
    convert_media_to_webp,
    process_media_file,
    apply_normalize_all_details,
    delete_item_backup,
    preview_normalize_all_details,
    restore_item_backup,
    save_item,
    scan_content_tree,
    upload_media_file,
)
from tools.content_studio.studio_tools import (
    apply_search_replace,
    apply_tag_rename,
    audit_content_health,
    list_article_anchors,
    list_batch_backups,
    list_tags_catalog,
    preview_search_replace,
    preview_tag_rename,
    restore_batch_backup,
    search_content,
)

PREVIEW_FRAME_HTML = PREVIEW_HTML_PATH.read_text(encoding='utf-8')

__all__ = [
    'ROOT_DIR',
    'PROJECTS_DIR',
    'BACKUP_DIR',
    'ASSETS_DIR',
    'HTML_PATH',
    'PREVIEW_HTML_PATH',
    'SITE_JS_MODULES',
    '_item_sort_key',
    'PREVIEW_FRAME_HTML',
    'create_handler',
    'main',
]


_RE_ASSET_URL = re.compile(r'((?:src|href)=["\'])(/assets/([^"?\'#]+))(["\'])')


def _inject_asset_versions(html_text: str) -> str:
    def _repl(m):
        prefix, url_path, rel_name, suffix = m.group(1), m.group(2), m.group(3), m.group(4)
        fp = ASSETS_DIR / rel_name
        try:
            ver = fp.stat().st_mtime_ns // 1_000_000
            return f"{prefix}{url_path}?v={ver}{suffix}"
        except OSError:
            return m.group(0)
    return _RE_ASSET_URL.sub(_repl, html_text)


def create_handler():
    csrf_token = secrets.token_urlsafe(24)
    csp_header = build_local_csp(allow_local_frame=True)
    pv_csp = (
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: https:; "
        "frame-ancestors 'self' http://127.0.0.1:* http://localhost:*;"
    )

    class ContentStudioHandler(LocalToolHandler):
        include_base_css = True
        def _common_headers(self):
            return {'Content-Security-Policy': csp_header}

        def do_GET(self):
            parsed = urlsplit(self.path)
            path = parsed.path
            qs = parse_qs(parsed.query)

            if path in ('/', '/index.html'):
                html = _inject_asset_versions(HTML_PATH.read_text(encoding='utf-8').replace('__CSRF_TOKEN__', csrf_token))
                hdrs = {**self._common_headers(), 'Cache-Control': 'no-cache, must-revalidate'}
                self._send_html(html.encode('utf-8'), extra_headers=hdrs)
                return
            if path.startswith('/assets/'):
                hdrs = {**self._common_headers(), 'Cache-Control': 'no-cache, must-revalidate'}
                self._serve_static_dir(ASSETS_DIR, unquote(path[len('/assets/'):]), extra_headers=hdrs)
                return

            if path == '/preview-frame':
                rendered_pv = PREVIEW_FRAME_HTML.replace('__SITE_LIGHTBOX_HTML__', _extract_site_lightbox_html())
                self._send_bytes(200, 'text/html; charset=utf-8', rendered_pv.encode('utf-8'), extra_headers={'Content-Security-Policy': pv_csp})
                return

            if path.startswith('/site-assets/js/') and Path(path).name in SITE_JS_MODULES:
                js_file = ROOT_DIR / 'src' / 'js' / Path(path).name
                self._send_bytes(200, 'application/javascript; charset=utf-8', js_file.read_bytes() if js_file.is_file() else b'', extra_headers=self._common_headers())
                return

            if path == '/site-assets/style.css':
                css_file = ROOT_DIR / 'style.css'
                self._send_bytes(200, 'text/css; charset=utf-8', css_file.read_bytes() if css_file.is_file() else b'', extra_headers=self._common_headers())
                return

            if path == '/site-assets/mermaid_styles.txt':
                mf = ROOT_DIR / 'config' / 'mermaid_styles.txt'
                self._send_bytes(200, 'text/plain; charset=utf-8', mf.read_bytes() if mf.is_file() else b'', extra_headers=self._common_headers())
                return

            if path.startswith('/media/'):
                rel = unquote(path[len('/media/'):]).lstrip('/')
                target, _ = _resolve_media_with_fallback(ROOT_DIR / rel)
                _allowed_roots = (PROJECTS_DIR.resolve(), (ROOT_DIR / 'assets').resolve())
                _allowed_exts = {
                    '.webp', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.avif', '.ico',
                    '.mp4', '.webm', '.mov', '.mp3', '.wav', '.ogg', '.flac', '.m4a', '.pdf',
                }
                if (
                    target is None
                    or not any(target.is_relative_to(r) for r in _allowed_roots)
                    or target.suffix.lower() not in _allowed_exts
                ):
                    self.send_error(404)
                    return
                ctype = mimetypes.guess_type(target.name)[0] or 'application/octet-stream'
                self._send_bytes(200, ctype, target.read_bytes(), extra_headers=self._common_headers())
                return

            if path == '/api/session':
                if not self._is_local_request():
                    self._send_json(403, {'error': 'Forbidden origin'})
                    return
                self._send_json(200, {'ok': True, 'csrf_token': csrf_token}, extra_headers=self._common_headers())
                return

            if path == '/api/guide':
                try:
                    gdoc = read_guide_doc(ROOT_DIR, 'content_studio_guide.md')
                    md_txt = gdoc['markdown']
                    vinfo = gdoc.get('version_info')
                except FileNotFoundError:
                    md_txt = '# 使用說明\n\n尚未建立指南檔案。'
                    vinfo = None
                self._send_json(200, {
                    'ok': True,
                    'version': _read_site_version(),
                    'version_info': vinfo,
                    'markdown': md_txt,
                }, extra_headers=self._common_headers())
                return

            if path == '/api/blocks-schema':
                self._send_json(200, load_blocks_schema(), extra_headers=self._common_headers())
                return

            if path == '/api/tree':
                try:
                    self._send_json(200, scan_content_tree(), extra_headers=self._common_headers())
                except Exception as exc:
                    self._send_json(500, {'error': f'{type(exc).__name__}: {exc}'}, extra_headers=self._common_headers())
                return

            if path == '/api/item':
                try:
                    self._send_json(200, load_item((qs.get('path') or [''])[0]), extra_headers=self._common_headers())
                except Exception as exc:
                    self._send_json(400, {'error': str(exc)}, extra_headers=self._common_headers())
                return
            if path == '/api/tags':
                try:
                    self._send_json(200, list_tags_catalog(), extra_headers=self._common_headers())
                except Exception as exc:
                    self._send_json(400, {'error': str(exc)}, extra_headers=self._common_headers())
                return
            if path == '/api/anchors':
                try:
                    self._send_json(200, list_article_anchors((qs.get('path') or [''])[0]), extra_headers=self._common_headers())
                except Exception as exc:
                    self._send_json(400, {'error': str(exc)}, extra_headers=self._common_headers())
                return
            if path == '/api/audit':
                try:
                    self._send_json(200, audit_content_health(), extra_headers=self._common_headers())
                except Exception as exc:
                    self._send_json(400, {'error': str(exc)}, extra_headers=self._common_headers())
                return
            if path == '/api/batch-backups':
                try:
                    self._send_json(200, {'ok': True, 'items': list_batch_backups()}, extra_headers=self._common_headers())
                except Exception as exc:
                    self._send_json(400, {'error': str(exc)}, extra_headers=self._common_headers())
                return

            self._send_json(404, {'error': 'Not Found'}, extra_headers=self._common_headers())

        def do_POST(self):
            if not self._is_local_request():
                self._drain_request_body()
                self._send_json(403, {'error': 'Forbidden origin'})
                return
            parsed = urlsplit(self.path)
            try:
                body = self._read_json_body(
                    token_header='X-Content-Studio-Token',
                    expected_token=csrf_token,
                    max_bytes=22 * 1024 * 1024,
                    require_content_type=True,
                )
            except PermissionError as exc:
                self._send_json(403, {'error': str(exc)})
                return
            except ValueError as exc:
                self._send_json(400, {'error': str(exc)})
                return

            try:
                if parsed.path == '/api/create':
                    raw_ord = body.get('order')
                    ord_val = None if raw_ord in (None, '') else float(raw_ord)
                    self._send_json(200, create_content_item(
                        body.get('kind', ''),
                        body.get('parent_rel', ''),
                        body.get('folder_slug', ''),
                        body.get('title', ''),
                        order=ord_val,
                        description=str(body.get('description', '')),
                        group=str(body.get('group', '')),
                        exact_folder_name=bool(body.get('exact_folder_name', False)),
                    ))
                elif parsed.path == '/api/duplicate':
                    raw_dup_ord = body.get('order')
                    dup_ord = None if raw_dup_ord in (None, '') else float(raw_dup_ord)
                    self._send_json(200, duplicate_content_item(
                        body.get('rel_path', ''),
                        order=dup_ord,
                        detail_override=body.get('detail_override') if isinstance(body.get('detail_override'), dict) else None,
                        md_text_override=body.get('md_text_override') if isinstance(body.get('md_text_override'), str) else None,
                        folder_name_override=str(body.get('folder_name_override') or '').strip() or None,
                    ))
                elif parsed.path == '/api/rename':
                    self._send_json(200, rename_content_item(
                        body.get('rel_path', ''),
                        body.get('new_folder_name', ''),
                    ))
                elif parsed.path == '/api/delete':
                    self._send_json(200, delete_content_item(body.get('rel_path', '')))
                elif parsed.path == '/api/diff':
                    self._send_json(200, compute_item_diff(body.get('rel_path', ''), body.get('detail') or {}, body.get('md_text')))
                elif parsed.path == '/api/save':
                    self._send_json(200, save_item(body.get('rel_path', ''), body.get('detail') or {}, body.get('md_text')))
                elif parsed.path == '/api/restore':
                    self._send_json(200, restore_item_backup(body.get('rel_path', ''), body.get('backup_name', '')))
                elif parsed.path == '/api/delete-backup':
                    self._send_json(200, delete_item_backup(body.get('rel_path', ''), body.get('backup_name', ''), use_trash=bool(body.get('use_trash', True))))
                elif parsed.path == '/api/normalize-all/preview':
                    self._send_json(200, preview_normalize_all_details())
                elif parsed.path == '/api/normalize-all/apply':
                    self._send_json(200, apply_normalize_all_details())
                elif parsed.path == '/api/tags/rename-preview':
                    self._send_json(200, preview_tag_rename(
                        body.get('old_tag', ''), body.get('new_tag', ''),
                        file_filter=str(body.get('file_filter') or ''),
                        kind=str(body.get('kind') or 'all'),
                    ))
                elif parsed.path == '/api/tags/rename-apply':
                    self._send_json(200, apply_tag_rename(
                        body.get('old_tag', ''), body.get('new_tag', ''),
                        file_filter=str(body.get('file_filter') or ''),
                        kind=str(body.get('kind') or 'all'),
                        selected_paths=body.get('selected_paths') if isinstance(body.get('selected_paths'), list) else None,
                    ))
                elif parsed.path == '/api/search':
                    self._send_json(200, search_content(
                        body.get('query', ''),
                        use_regex=bool(body.get('use_regex', False)),
                        case_sensitive=bool(body.get('case_sensitive', False)),
                        exclude_code=bool(body.get('exclude_code', True)),
                        scope=str(body.get('scope') or 'all'),
                        project_filter=str(body.get('project_filter') or ''),
                    ))
                elif parsed.path == '/api/search/replace-preview':
                    self._send_json(200, preview_search_replace(
                        body.get('query', ''), body.get('replacement', ''),
                        use_regex=bool(body.get('use_regex', False)),
                        case_sensitive=bool(body.get('case_sensitive', False)),
                        exclude_code=bool(body.get('exclude_code', True)),
                        scope=str(body.get('scope') or 'all'),
                        project_filter=str(body.get('project_filter') or ''),
                    ))
                elif parsed.path == '/api/search/replace-apply':
                    self._send_json(200, apply_search_replace(
                        body.get('query', ''), body.get('replacement', ''),
                        use_regex=bool(body.get('use_regex', False)),
                        case_sensitive=bool(body.get('case_sensitive', False)),
                        exclude_code=bool(body.get('exclude_code', True)),
                        scope=str(body.get('scope') or 'all'),
                        project_filter=str(body.get('project_filter') or ''),
                        selected_paths=body.get('selected_paths') if isinstance(body.get('selected_paths'), list) else None,
                    ))
                elif parsed.path == '/api/batch-restore':
                    self._send_json(200, restore_batch_backup(
                        body.get('name', ''), force=bool(body.get('force', False))
                    ))
                elif parsed.path == '/api/media/upload':
                    self._send_json(200, upload_media_file(
                        body.get('rel_path', ''), body.get('filename', ''), body.get('data_b64', ''),
                        as_ori=bool(body.get('as_ori', False)),
                        subfolder=str(body.get('subfolder', '')),
                    ))
                elif parsed.path == '/api/media/process':
                    self._send_json(200, process_media_file(
                        body.get('rel_path', ''),
                        str(body.get('subfolder', '')),
                        str(body.get('stem', '')),
                        str(body.get('data_b64', '')),
                        as_ori=bool(body.get('as_ori', False)),
                        convert_webp=bool(body.get('convert_webp', True)),
                    ))
                elif parsed.path == '/api/media/convert_webp':
                    self._send_json(200, convert_media_to_webp(body.get('rel_path', ''), body.get('filename', '')))
                elif parsed.path == '/api/media/delete':
                    self._send_json(200, delete_media_file(body.get('rel_path', ''), body.get('filename', '')))
                elif parsed.path == '/api/rebuild':
                    proc = subprocess.run(
                        [sys.executable, '-u', 'generate_projects.py', '--skip-github'],
                        cwd=str(ROOT_DIR), capture_output=True, text=True,
                        encoding='utf-8', errors='replace', timeout=120,
                    )
                    self._send_json(200, {
                        'ok': proc.returncode == 0,
                        'returncode': proc.returncode,
                        'output': (proc.stdout or '') + (('\n' + proc.stderr) if proc.stderr else ''),
                        'tree': scan_content_tree(),
                    })
                else:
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
        tool_id='content_studio',
        root_dir=ROOT_DIR,
        banner_fn=lambda srv, url: cout.stage('Content Studio', f'文章與專案管理工具已啟動：{url}', icon_key='rocket'),
        stop_message='Content Studio 已停止。',
    )


if __name__ == '__main__':
    raise SystemExit(main())
