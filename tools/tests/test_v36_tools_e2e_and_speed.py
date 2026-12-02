import json
import re
import subprocess
import threading
import time
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.request import urlopen

from tools.check_exif import check_exif_web
from tools.config import site_config_editor
from tools.content_studio import content_studio
from tools.launcher import LauncherManager, create_handler as create_launcher_handler
from tools.tracker import tracker_web
from tools.ui_studio.ui_studio import UIStudioEngine, create_handler as create_ui_handler

REPO_ROOT = Path(__file__).resolve().parents[2]


class TestV36ToolsE2EAndSpeed(unittest.TestCase):
    def _fetch_from_server(self, srv, tool_id: str) -> str:
        srv._azu_tool_id = tool_id
        srv._azu_root_dir = REPO_ROOT
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            with urlopen(f'http://127.0.0.1:{port}/') as r:
                self.assertEqual(r.status, 200)
                return r.read().decode('utf-8')
        finally:
            srv.shutdown()
            srv.server_close()

    def _fetch_html(self, handler_cls, tool_id: str) -> str:
        return self._fetch_from_server(ThreadingHTTPServer(('127.0.0.1', 0), handler_cls), tool_id)

    def test_launcher_injects_working_azuRenderMarkdown_and_fast_status(self):
        mgr = LauncherManager(REPO_ROOT)
        handler_cls = create_launcher_handler(mgr, REPO_ROOT / 'tools' / 'launcher.html')
        srv = ThreadingHTTPServer(('127.0.0.1', 0), handler_cls)
        srv._azu_tool_id = 'hub'
        srv._azu_root_dir = REPO_ROOT
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            with urlopen(f'http://127.0.0.1:{port}/') as r:
                html = r.read().decode('utf-8')
            self.assertIn('data-azu-shared="core"', html)
            self.assertIn('data-azu-shared="markdown"', html)
            self.assertIn('data-azu-shared="theme"', html)

            # Execute actual injected shared scripts in Node vm to prove runtime availability
            shared_blocks = re.findall(r'<script data-azu-shared="(?:core|markdown)">([\s\S]*?)</script>', html)
            self.assertEqual(len(shared_blocks), 2, 'Both core and markdown shared scripts must be injected')
            node_code = (
                "const vm = require('vm');\n"
                "const ctx = { window: {} };\n"
                "vm.createContext(ctx);\n"
                + "".join(f"vm.runInContext({json.dumps(blk)}, ctx);\n" for blk in shared_blocks)
                + "if (typeof ctx.window.azuEscapeHtml !== 'function') throw new Error('azuEscapeHtml missing');\n"
                + "if (typeof ctx.window.azuRenderMarkdown !== 'function') throw new Error('azuRenderMarkdown missing');\n"
                + "const out = ctx.window.azuRenderMarkdown('# Title\\n\\n## Sec\\n\\n- **bold** [doc](README.md)', { enableGuideLinks: true });\n"
                + "if (!out.html.includes('<h1') || !out.html.includes('data-guide-link=\"README.md\"') || out.toc.length !== 1) throw new Error('bad render: ' + JSON.stringify(out));\n"
                + "console.log('SHARED_MD_RUNTIME_OK');\n"
            )
            res = subprocess.run(['node', '-e', node_code], capture_output=True, text=True)
            self.assertEqual(res.returncode, 0, msg=res.stderr)
            self.assertIn('SHARED_MD_RUNTIME_OK', res.stdout)

            # Fast /api/status (should not block waiting on git)
            t0 = time.perf_counter()
            with urlopen(f'http://127.0.0.1:{port}/api/status') as r:
                st = json.loads(r.read().decode('utf-8'))
            elapsed = time.perf_counter() - t0
            self.assertLess(elapsed, 1.5, f'/api/status took too long: {elapsed:.2f}s')
            self.assertIn('tools', st)
            self.assertIn('tasks', st)
            self.assertIn('guides', st)

            # Async /api/versions returns complete versions for hub, tools, tasks, guides
            with urlopen(f'http://127.0.0.1:{port}/api/versions') as r:
                vdata = json.loads(r.read().decode('utf-8'))
            self.assertIn('hub_version', vdata)
            self.assertTrue(vdata['hub_version']['version'])
            self.assertTrue(len(vdata['tools']) >= 5)
            self.assertTrue(len(vdata['tasks']) >= 4)
            self.assertTrue(len(vdata['guides']) >= 1)
        finally:
            srv.shutdown()
            srv.server_close()

    def test_all_web_tools_receive_shared_scripts_and_version(self):
        # 1. UI Live Studio
        ui_html = self._fetch_html(
            create_ui_handler(UIStudioEngine(REPO_ROOT), REPO_ROOT / 'tools' / 'ui_studio' / 'ui_studio.html'),
            'ui_studio',
        )
        # 2. Content Studio
        cs_html = self._fetch_html(content_studio.create_handler(), 'content_studio')
        # 3. Site Config Editor
        sc_engine = site_config_editor.ConfigEditorEngine(REPO_ROOT)
        sc_html = self._fetch_html(
            site_config_editor.create_handler(sc_engine, REPO_ROOT / 'tools' / 'config' / 'site_config_editor.html'),
            'site_config',
        )
        # 4. Tracker Web
        tr_srv = tracker_web.TrackerServer(REPO_ROOT, port=0)
        tr_html = self._fetch_from_server(tr_srv, 'tracker')
        # 5. EXIF Inspector
        ex_srv = check_exif_web.CatalogServer(REPO_ROOT, port=0)
        ex_html = self._fetch_from_server(ex_srv, 'check_exif')

        for name, html in [
            ('ui_studio', ui_html),
            ('content_studio', cs_html),
            ('site_config', sc_html),
            ('tracker', tr_html),
            ('check_exif', ex_html),
        ]:
            with self.subTest(tool=name):
                self.assertIn('data-azu-shared="core"', html)
                self.assertIn('data-azu-shared="markdown"', html)
                self.assertIn('data-azu-shared="theme"', html)
                self.assertIn('window.AZU_VERSION=', html)


if __name__ == '__main__':
    unittest.main()
