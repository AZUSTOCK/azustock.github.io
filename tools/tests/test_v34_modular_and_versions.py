import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import urlopen

from tools.common.web_server import _build_shared_md_script_bytes
from tools.launcher import LauncherManager
from tools.ui_studio.ui_studio import UIStudioEngine, create_handler

REPO_ROOT = Path(__file__).resolve().parents[2]


class TestV34ModularAndVersions(unittest.TestCase):
    def test_shared_markdown_script_builds(self):
        data = _build_shared_md_script_bytes()
        self.assertIn(b'azuRenderMarkdown', data)
        self.assertTrue(data.startswith(b'<script data-azu-shared="markdown">') and data.endswith(b'</script>'))

    def test_launcher_guides_include_version_info(self):
        mgr = LauncherManager(REPO_ROOT)
        guides = mgr.list_guides()
        self.assertTrue(len(guides) > 0)
        for g in guides:
            self.assertIn('version_info', g)
            self.assertIn('version', g['version_info'])
        detail = mgr.get_guide(guides[0]['file'])
        self.assertIn('version_info', detail)
        self.assertTrue(detail['version_info']['version'])

    def test_ui_studio_serves_modular_assets_and_blocks_traversal(self):
        engine = UIStudioEngine(REPO_ROOT)
        handler_cls = create_handler(engine, REPO_ROOT / 'tools' / 'ui_studio' / 'ui_studio.html')
        srv = ThreadingHTTPServer(('127.0.0.1', 0), handler_cls)
        srv._azu_tool_id = 'ui_studio'
        srv._azu_root_dir = REPO_ROOT
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            with urlopen(f'http://127.0.0.1:{port}/') as r:
                html = r.read().decode('utf-8')
            self.assertIn('/assets/studio.css', html)
            self.assertIn('/assets/state_tokens.js', html)
            self.assertIn('/assets/inspector_svg.js', html)
            self.assertIn('/assets/editors_app.js', html)
            self.assertIn('azuRenderMarkdown', html)

            for asset in ('studio.css', 'state_tokens.js', 'inspector_svg.js', 'editors_app.js'):
                with urlopen(f'http://127.0.0.1:{port}/assets/{asset}') as r:
                    self.assertEqual(r.status, 200)
                    self.assertTrue(len(r.read()) > 100)

            with self.assertRaises(HTTPError) as ctx:
                urlopen(f'http://127.0.0.1:{port}/assets/../ui_studio.py')
            self.assertIn(ctx.exception.code, (403, 404))
        finally:
            srv.shutdown()
            srv.server_close()


if __name__ == '__main__':
    unittest.main()
