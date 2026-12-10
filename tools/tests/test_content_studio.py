"""Content Studio 自動化回歸測試：DOM 完整性、排序對齊、新增精靈、預覽隔離與擴充介面。"""
import json
import re
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tools.content_studio import content_studio as cs


class ContentStudioTests(unittest.TestCase):
    def test_all_static_dom_ids_exist_in_html(self):
        html = cs.HTML_PATH.read_text(encoding='utf-8')
        script_start = html.index('<script>')
        markup = html[:script_start]
        scripts = [html[script_start:]]
        for js_file in sorted(cs.ASSETS_DIR.glob('*.js')):
            scripts.append(js_file.read_text(encoding='utf-8'))
        all_js = '\n'.join(scripts)

        defined_ids = set(re.findall(r'id=["\']([^"\']+)["\']', markup))
        used_ids = set(re.findall(r'\$\(["\']([^"\']+)["\']\)', all_js))
        missing = sorted(used_ids - defined_ids)
        self.assertEqual(missing, [], f'HTML 缺少腳本參照的 DOM ID：{missing}')
        self.assertTrue((cs.ASSETS_DIR / 'studio.css').is_file())
        self.assertTrue(cs.PREVIEW_HTML_PATH.is_file())

    def test_preview_frame_reuses_site_modules_hides_lightbox_and_fixes_toc_scroll(self):
        pv = cs.PREVIEW_FRAME_HTML
        for mod in cs.SITE_JS_MODULES:
            self.assertIn(f'/site-assets/js/{mod}', pv)
        self.assertIn('id="toc-mount-point"', pv)
        self.assertIn('#lightbox-modal:not(.active):not(.show)', pv)
        self.assertIn('window.executeAnchorScroll =', pv)
        outer = cs.HTML_PATH.read_text(encoding='utf-8')
        self.assertNotIn('/site-assets/style.css', outer)

    def test_order_sort_handles_float_negative_and_desc(self):
        items = [
            {'order': 10, 'folder': '10_b', 'pinned': False},
            {'order': 1.5, 'folder': '02_a', 'pinned': False},
            {'order': -2, 'folder': '00_neg', 'pinned': False},
            {'order': 2, 'folder': '03_c', 'pinned': False},
        ]
        asc = sorted(items, key=lambda x: cs._item_sort_key(x, desc=False))
        self.assertEqual([x['order'] for x in asc], [-2, 1.5, 2, 10])
        desc = sorted(items, key=lambda x: cs._item_sort_key(x, desc=True))
        self.assertEqual([x['order'] for x in desc], [10, 2, 1.5, -2])

    def test_create_category_project_article_end_to_end(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            proj_dir = tmp_root / 'projects'
            proj_dir.mkdir()
            (tmp_root / 'version.json').write_text('{"version": "U1.8.0"}\n', encoding='utf-8')
            with mock.patch.object(cs, 'ROOT_DIR', tmp_root), mock.patch.object(cs, 'PROJECTS_DIR', proj_dir):
                c_res = cs.create_content_item('category', '', 'works', '作品集', order=1)
                self.assertEqual(c_res['rel_path'], 'projects/01_works')
                p_res = cs.create_content_item('project', c_res['rel_path'], 'demo', '測試專案', order=2)
                self.assertEqual(p_res['rel_path'], 'projects/01_works/02_demo')
                self.assertTrue((tmp_root / 'projects/01_works/02_demo/articles').is_dir())
                a_res = cs.create_content_item('article', p_res['rel_path'], 'intro', '序章', order=None, group='main')
                self.assertEqual(a_res['rel_path'], 'projects/01_works/02_demo/articles/01_intro')
                self.assertEqual(a_res['item']['detail']['group'], 'main')
                a2_res = cs.create_content_item('article', p_res['rel_path'], 'ch2', '第二章', order=None)
                self.assertEqual(a2_res['rel_path'], 'projects/01_works/02_demo/articles/02_ch2')
                self.assertTrue((tmp_root / 'projects/01_works/02_demo/articles/01_intro/index.md').is_file())
                self.assertEqual(a_res['tree']['site_version'], 'U1.8.0')

    def test_blocks_schema_loads_cleanly(self):
        schema = cs.load_blocks_schema()
        self.assertIn('custom_blocks', schema)
        self.assertIn('custom_inline', schema)



    def test_preview_frame_allows_tools_hub_and_key_unlock_override(self):
        src = (Path(cs.__file__)).read_text(encoding='utf-8')
        self.assertIn("frame-ancestors 'self' http://127.0.0.1:* http://localhost:*;", src)
        self.assertIn('window.getSecretRenderState =', cs.PREVIEW_FRAME_HTML)
        self.assertIn('window.revealUnlockedSecretNodes', cs.PREVIEW_FRAME_HTML)

    def test_scan_applies_default_group_and_group_order_sorting(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            proj_dir = tmp_root / 'projects'
            p1 = proj_dir / '01_cat' / '01_proj'
            (proj_dir / '01_cat').mkdir(parents=True)
            (proj_dir / '01_cat' / 'detail.json').write_text('{"title":"Cat"}', encoding='utf-8')
            (p1 / 'articles' / '01_b').mkdir(parents=True)
            (p1 / 'articles' / '02_a').mkdir(parents=True)
            (p1 / 'detail.json').write_text(json.dumps({
                'title': 'Proj',
                'groups': {
                    'first': {'title': '第一組', 'default': True},
                    'second': {'title': '第二組'},
                },
            }), encoding='utf-8')
            (p1 / 'articles' / '01_b' / 'detail.json').write_text('{"title":"B","order":1,"group":"second"}', encoding='utf-8')
            (p1 / 'articles' / '02_a' / 'detail.json').write_text('{"title":"A","order":9}', encoding='utf-8')
            with mock.patch.object(cs, 'ROOT_DIR', tmp_root), mock.patch.object(cs, 'PROJECTS_DIR', proj_dir):
                tree = cs.scan_content_tree()
                arts = tree['categories'][0]['projects'][0]['articles']
                # A inherits default group 'first', so A must appear before B ('second')!
                self.assertEqual([a['title'] for a in arts], ['A', 'B'])
                self.assertEqual(arts[0]['group'], 'first')
                self.assertTrue(arts[0]['group_is_default'])
                self.assertIn('expirable_tags', tree)



    def test_auto_close_shuts_down_after_bye_even_with_background_api_poll(self):
        from http.server import ThreadingHTTPServer
        import threading, time, urllib.request
        from tools.common.web_server import LocalToolHandler, attach_auto_close

        class MiniHandler(LocalToolHandler):
            def do_GET(self):
                if self.path == '/api/status':
                    self._send_json(200, {'ok': True})
                else:
                    self._send_html(b'<html><body>ok</body></html>')

        srv = ThreadingHTTPServer(('127.0.0.1', 0), MiniHandler)
        port = srv.server_port
        attach_auto_close(srv, startup_grace=10.0, bye_grace=0.12, idle_timeout=600.0, poll_interval=0.04)
        t = threading.Thread(target=srv.serve_forever, kwargs={'poll_interval': 0.02}, daemon=True)
        t.start()
        try:
            urllib.request.urlopen(f'http://127.0.0.1:{port}/', timeout=3).read()
            req = urllib.request.Request(f'http://127.0.0.1:{port}/__azu_bye', data=b'{}', method='POST')
            urllib.request.urlopen(req, timeout=3).read()
            # Simulate a stale in-flight /api/status poll arriving right after pagehide!
            urllib.request.urlopen(f'http://127.0.0.1:{port}/api/status', timeout=3).read()
            t.join(timeout=3.0)
            self.assertFalse(t.is_alive(), '伺服器在收到 /__azu_bye 後未能自動關閉！')
        finally:
            if t.is_alive():
                srv.shutdown()
            srv.server_close()



    def test_launcher_injects_auto_close_and_shuts_down_on_bye(self):
        import threading, urllib.request
        from http.server import ThreadingHTTPServer
        from tools.launcher import LauncherManager, create_handler, HERE as LAUNCHER_HERE
        from tools.common.web_server import attach_auto_close

        mgr = LauncherManager(root=LAUNCHER_HERE.parent)
        srv = ThreadingHTTPServer(('127.0.0.1', 0), create_handler(mgr, LAUNCHER_HERE / 'launcher.html'))
        port = srv.server_address[1]
        attach_auto_close(srv, startup_grace=10.0, bye_grace=0.12, idle_timeout=600.0, poll_interval=0.04)
        th = threading.Thread(target=srv.serve_forever, kwargs={'poll_interval': 0.02}, daemon=True)
        th.start()
        try:
            html = urllib.request.urlopen(f'http://127.0.0.1:{port}/', timeout=3).read().decode('utf-8')
            self.assertIn('/__azu_heartbeat', html)
            self.assertIn('/__azu_bye', html)
            req = urllib.request.Request(f'http://127.0.0.1:{port}/__azu_bye', data=b'{}', method='POST')
            urllib.request.urlopen(req, timeout=3).read()
            th.join(timeout=3.0)
            self.assertFalse(th.is_alive(), 'Launcher server should shut down after /__azu_bye')
        finally:
            try:
                srv.shutdown()
                srv.server_close()
            except Exception:
                pass



    def test_split_assets_and_preview_frame_served_over_http(self):
        import threading, urllib.request
        from http.server import ThreadingHTTPServer

        srv = ThreadingHTTPServer(('127.0.0.1', 0), cs.create_handler())
        port = srv.server_address[1]
        th = threading.Thread(target=srv.serve_forever, kwargs={'poll_interval': 0.02}, daemon=True)
        th.start()
        try:
            for ep in ('/', '/preview-frame', '/assets/studio.css', '/assets/app.js', '/assets/parser.js', '/assets/blocks.js', '/assets/media_crop.js'):
                with urllib.request.urlopen(f'http://127.0.0.1:{port}{ep}', timeout=3) as resp:
                    self.assertEqual(resp.status, 200, f'Failed to fetch {ep}')
                    self.assertTrue(len(resp.read()) > 100)
        finally:
            srv.shutdown()
            srv.server_close()



    def test_dynamic_tool_version_option_b_lifecycle(self):
        import subprocess
        from tools.common.web_server import clear_version_cache, resolve_tool_version

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            def git(*args):
                subprocess.run(['git', *args], cwd=tmp, check=True, capture_output=True, text=True)

            git('init')
            git('config', 'user.email', 'test@example.com')
            git('config', 'user.name', 'Tester')

            (root / 'tools' / 'tracker').mkdir(parents=True)
            (root / 'tools' / 'ui_studio').mkdir(parents=True)
            (root / 'logs' / 'U1.7' / 'U1.7.4').mkdir(parents=True)
            (root / 'tools' / 'tracker' / 'a.py').write_text('v1', encoding='utf-8')
            (root / 'tools' / 'ui_studio' / 'b.py').write_text('v1', encoding='utf-8')
            git('add', '.')
            git('commit', '-m', 'init U1.7.4')
            git('tag', 'U1.7.4')

            self.assertEqual(resolve_tool_version('tracker', root)['version'], 'U1.7.4')
            self.assertEqual(resolve_tool_version('tracker', root)['status'], 'released')

            (root / 'tools' / 'tracker' / 'a.py').write_text('v2', encoding='utf-8')
            clear_version_cache()
            self.assertEqual(resolve_tool_version('tracker', root)['version'], 'U1.7.4+dev')
            self.assertEqual(resolve_tool_version('tracker', root)['status'], 'dev')
            self.assertEqual(resolve_tool_version('ui_studio', root)['version'], 'U1.7.4')

            (root / 'logs' / 'U1.8' / 'U1.8.0').mkdir(parents=True)
            clear_version_cache()
            self.assertEqual(resolve_tool_version('tracker', root)['version'], 'U1.8.0-dev')
            self.assertEqual(resolve_tool_version('tracker', root)['status'], 'pending_release')

            git('add', '.')
            git('commit', '-m', 'release U1.8.0')
            git('tag', 'U1.8.0')
            clear_version_cache()
            self.assertEqual(resolve_tool_version('tracker', root)['version'], 'U1.8.0')
            self.assertEqual(resolve_tool_version('tracker', root)['status'], 'released')
            self.assertEqual(resolve_tool_version('ui_studio', root)['version'], 'U1.7.4')



    def test_content_studio_server_starts_cleanly_without_name_errors(self):
        from http.server import ThreadingHTTPServer

        srv = ThreadingHTTPServer(('127.0.0.1', 0), cs.create_handler())
        try:
            self.assertGreater(srv.server_port, 0)
        finally:
            srv.server_close()


    def test_scan_content_tree_with_cover_image_and_api_tree_200(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            proj_dir = tmp_root / 'projects'
            p1 = proj_dir / '01_cat' / '01_proj'
            (p1 / 'articles' / '01_art').mkdir(parents=True)
            (proj_dir / '01_cat' / 'detail.json').write_text('{"title":"Cat"}', encoding='utf-8')
            (p1 / 'detail.json').write_text('{"title":"Proj","cover":"cover.png"}', encoding='utf-8')
            (p1 / 'cover.png').write_bytes(b'\x89PNG\r\n\x1a\n')
            (p1 / 'articles' / '01_art' / 'detail.json').write_text('{"title":"Art"}', encoding='utf-8')
            with mock.patch.object(cs, 'ROOT_DIR', tmp_root), mock.patch.object(cs, 'PROJECTS_DIR', proj_dir):
                tree = cs.scan_content_tree()
            self.assertEqual(len(tree['categories']), 1)
            proj = tree['categories'][0]['projects'][0]
            self.assertIn('cover.png', json.dumps(proj, ensure_ascii=False))

    def test_duplicate_appends_next_order_and_respects_overrides(self):
        from tools.content_studio import studio_ops as ops
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            proj_dir = tmp_root / 'projects'
            bak_dir = tmp_root / '.backups'
            p1 = proj_dir / '01_cat' / '01_proj'
            (p1 / 'articles' / '01_art').mkdir(parents=True)
            (proj_dir / '01_cat' / 'detail.json').write_text('{"title":"Cat","order":1}', encoding='utf-8')
            (p1 / 'detail.json').write_text('{"title":"Proj","order":1}', encoding='utf-8')
            (p1 / 'articles' / '01_art' / 'detail.json').write_text('{"title":"Art 1","order":1}', encoding='utf-8')
            (p1 / 'articles' / '01_art' / 'index.md').write_text('# Art 1\n', encoding='utf-8')
            (p1 / 'articles' / '08_late').mkdir(parents=True)
            (p1 / 'articles' / '08_late' / 'detail.json').write_text('{"title":"Late","order":8}', encoding='utf-8')
            with mock.patch.object(cs, 'ROOT_DIR', tmp_root),                  mock.patch.object(cs, 'PROJECTS_DIR', proj_dir),                  mock.patch.object(cs, 'BACKUP_DIR', bak_dir):
                res = ops.duplicate_content_item('projects/01_cat/01_proj/articles/01_art')
                # Default duplicate omits detail.json 'order' so it cleanly follows 09_ folder prefix
                self.assertNotIn('order', res['item']['detail'])
                self.assertTrue(Path(res['rel_path']).name.startswith('09_'))
                # Rename supports both prefixed and unprefixed folder names
                ren = ops.rename_content_item(res['rel_path'], 'custom_unprefixed')
                self.assertTrue(ren['rel_path'].endswith('/custom_unprefixed'))
                ren2 = ops.rename_content_item(ren['rel_path'], '09_custom_prefixed')
                self.assertTrue(ren2['rel_path'].endswith('/09_custom_prefixed'))
                res2 = ops.duplicate_content_item(
                    'projects/01_cat/01_proj/articles/01_art',
                    order=15,
                    detail_override={'title': 'Custom Dup', 'order': 15},
                    md_text_override='# Custom Body\n',
                )
                self.assertEqual(res2['item']['detail']['order'], 15)
                self.assertEqual(res2['item']['detail']['title'], 'Custom Dup')
                self.assertEqual(res2['item']['md_text'], '# Custom Body\n')

    def test_batch_normalize_all_details_preview_backup_and_apply(self):
        import json
        from tools.content_studio import content_studio as cs, studio_ops as ops
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            proj_dir = root / 'projects'
            bk_dir = root / 'backups'
            cat = proj_dir / '01_cat'
            p_dirty = cat / '01_dirty'
            p_clean = cat / '02_clean'
            p_bad = cat / '03_bad'
            for d in (cat, p_dirty, p_clean, p_bad):
                d.mkdir(parents=True, exist_ok=True)
            # 使用 write_bytes 固定寫入 LF（相容 Python 3.9+），避免 Windows 預設 CRLF 觸發 line_endings
            (cat / 'detail.json').write_bytes(ops._dump_detail_json({'title': 'Cat'}).encode('utf-8'))
            dirty_raw = json.dumps({
                'tags': ['python', 'new', 'WIP', 'tool'],
                'new': '2026-12-01',
                'title': 'Dirty Item',
                'date': '2026-12-01',
            }, ensure_ascii=False, indent=2) + '\n'
            (p_dirty / 'detail.json').write_bytes(dirty_raw.encode('utf-8'))
            clean_raw = ops._dump_detail_json({'title': 'Clean Item', 'tags': ['design']})
            (p_clean / 'detail.json').write_bytes(clean_raw.encode('utf-8'))
            (p_bad / 'detail.json').write_bytes(b'{invalid json')

            with mock.patch.object(cs, 'ROOT_DIR', root), \
                 mock.patch.object(cs, 'PROJECTS_DIR', proj_dir), \
                 mock.patch.object(cs, 'BACKUP_DIR', bk_dir):
                prev = ops.preview_normalize_all_details()
                self.assertTrue(prev['ok'])
                self.assertEqual(prev['scanned'], 4)
                self.assertEqual(prev['changed_count'], 1)
                self.assertEqual(prev['items'][0]['rel_path'], 'projects/01_cat/01_dirty')
                self.assertEqual(len(prev['errors']), 1)
                # Preview must not write to disk
                self.assertEqual((p_dirty / 'detail.json').read_text(encoding='utf-8'), dirty_raw)

                applied = ops.apply_normalize_all_details()
                self.assertTrue(applied['ok'])
                self.assertEqual(applied['updated_count'], 1)
                self.assertTrue(applied['updated'][0]['backup'])
                self.assertEqual(len(applied['errors']), 1)

                fixed_obj = json.loads((p_dirty / 'detail.json').read_text(encoding='utf-8'))
                self.assertEqual(list(fixed_obj.keys()), ['title', 'date', 'tags', 'new', 'wip'])
                self.assertEqual(fixed_obj['tags'], ['python', 'tool'])
                self.assertEqual(fixed_obj['new'], '2026-12-01')
                self.assertIs(fixed_obj['wip'], True)
                # Backup created before writing
                self.assertTrue(any(bk_dir.rglob('*')))
                # Re-running preview shows 0 changes remaining
                prev2 = ops.preview_normalize_all_details()
                self.assertEqual(prev2['changed_count'], 0)
                # Pure CRLF line endings must be flagged as line_endings and normalized back to LF
                (p_clean / 'detail.json').write_bytes(clean_raw.replace('\n', '\r\n').encode('utf-8'))
                prev_crlf = ops.preview_normalize_all_details()
                self.assertEqual(prev_crlf['changed_count'], 1)
                self.assertEqual(prev_crlf['items'][0]['reasons'], ['line_endings'])
                applied_crlf = ops.apply_normalize_all_details()
                self.assertEqual(applied_crlf['updated_count'], 1)
                self.assertNotIn(b'\r', (p_clean / 'detail.json').read_bytes())
                # Moving a flag when original keys are already canonical must not falsely report key_order
                _, reasons_only_flag = ops.normalize_detail_data({'title': 'T', 'tags': ['wip', 'web']})
                self.assertEqual(reasons_only_flag, ['moved_flags:wip'])
                # save_item enforces the same single-source flag rule
                ops.save_item('projects/01_cat/02_clean', {'title': 'Clean Item', 'tags': ['design', 'new']}, None)
                saved_clean = json.loads((p_clean / 'detail.json').read_text(encoding='utf-8'))
                self.assertEqual(saved_clean['tags'], ['design'])
                self.assertIs(saved_clean['new'], True)
