import json
import re
import shutil
import subprocess
import tempfile
import os
import sys
import stat as _stat


def _rmtree_readonly(target) -> None:
    """Remove directory trees containing Windows read-only .git objects safely."""
    def _handle(func, path, _exc_info):
        try:
            os.chmod(path, _stat.S_IWRITE)
            func(path)
        except OSError:
            pass
    if sys.version_info >= (3, 12):
        shutil.rmtree(target, onexc=_handle)
    else:
        shutil.rmtree(target, onerror=_handle)

import threading
import time
import unittest
import unittest.mock
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import urlopen

from tools.common import web_server
from tools.common.web_server import (
    LocalToolHandler,
    _build_shared_md_script_bytes,
    list_guide_docs,
    read_guide_doc,
)
from tools.config import site_config_editor
from tools.content_studio import content_studio
from tools.tracker import track_keys, tracker_common, tracker_web
from tools.ui_studio.ui_studio import UIStudioEngine, create_handler as create_ui_handler

REPO_ROOT = Path(__file__).resolve().parents[2]


class SharedWebServerAndGuideTests(unittest.TestCase):
    def test_shared_markdown_script_builds(self):
        data = _build_shared_md_script_bytes()
        self.assertIn(b'azuRenderMarkdown', data)
        self.assertTrue(data.startswith(b'<script data-azu-shared="markdown">') and data.endswith(b'</script>'))

    def test_web_server_decoupled_shared_injection_and_static_dir(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as td:
            assets_dir = Path(td) / 'assets'
            assets_dir.mkdir()
            (assets_dir / 'hello.js').write_text('console.log("hi");', encoding='utf-8')
            (Path(td) / 'secret.txt').write_text('nope', encoding='utf-8')

            class DummyHandler(LocalToolHandler):
                def do_GET(self):
                    if self.path == '/':
                        self._send_bytes(200, 'text/html; charset=utf-8', b'<!doctype html><html><head></head><body>ok</body></html>')
                    elif self.path.startswith('/assets/'):
                        self._serve_static_dir(assets_dir, self.path[len('/assets/'):])
                    else:
                        self._send_json(404, {'error': 'Not Found'})

            srv = ThreadingHTTPServer(('127.0.0.1', 0), DummyHandler)
            port = srv.server_address[1]
            t = threading.Thread(target=srv.serve_forever, kwargs={'poll_interval': 0.02}, daemon=True)
            t.start()
            try:
                with urlopen(f'http://127.0.0.1:{port}/', timeout=15) as r:
                    html = r.read().decode('utf-8')
                self.assertIn('data-azu-shared="theme"', html)
                self.assertIn('data-azu-shared="core"', html)
                self.assertIn('data-azu-shared="markdown"', html)
                self.assertNotIn('window.AZU_VERSION=', html)

                with urlopen(f'http://127.0.0.1:{port}/assets/hello.js', timeout=15) as r:
                    self.assertEqual(r.status, 200)
                    self.assertIn('application/javascript', r.headers.get('Content-Type', ''))

                with self.assertRaises(HTTPError) as ctx:
                    urlopen(f'http://127.0.0.1:{port}/assets/../secret.txt', timeout=15)
                self.assertIn(ctx.exception.code, (403, 404))
            finally:
                srv.shutdown()
                srv.server_close()

    def test_shared_guide_helpers(self):
        docs = list_guide_docs(REPO_ROOT)
        self.assertTrue(len(docs) >= 1)
        first = docs[0]
        self.assertIn('version_info', first)
        detail = read_guide_doc(REPO_ROOT, first['file'])
        self.assertEqual(detail['file'], first['file'])
        self.assertTrue(len(detail['markdown']) > 10)
        with self.assertRaises(ValueError):
            read_guide_doc(REPO_ROOT, '../README.md')

    def test_batched_git_log_commit_map_resolves_multiple_paths(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as td:
            r = Path(td)
            def git(*args):
                subprocess.run(['git', *args], cwd=r, check=True, capture_output=True, timeout=20)

            git('init')
            git('config', 'user.email', 'test@example.com')
            git('config', 'user.name', 'Tester')
            (r / 'guide').mkdir()
            (r / 'guide' / 'a.md').write_text('# A\n', encoding='utf-8')
            (r / 'guide' / 'b.md').write_text('# B\n', encoding='utf-8')
            (r / 'version.json').write_text('{"version": "U1.0.0"}', encoding='utf-8')
            git('add', '.')
            git('commit', '-m', 'init')
            git('tag', 'U1.0.0')

            (r / 'guide' / 'b.md').write_text('# B v2\n', encoding='utf-8')
            git('add', 'guide/b.md')
            git('commit', '-m', 'update b')

            web_server._REPO_META_CACHE.clear()
            web_server._TOOL_VER_CACHE.clear()
            va = web_server.resolve_tool_version('guide:a.md', r, watch_paths=('guide/a.md',))
            vb = web_server.resolve_tool_version('guide:b.md', r, watch_paths=('guide/b.md',))
            self.assertEqual(va['status'], 'released')
            self.assertEqual(va['version'], 'U1.0.0')
            self.assertEqual(vb['status'], 'dev')
            self.assertEqual(vb['version'], 'U1.0.0+dev')


    def test_tool_core_pointer_drag_and_content_studio_hooks(self):
        web_server._SHARED_SCRIPT_CACHE.clear()
        with unittest.mock.patch('tools.common.version_bridge.find_azu_workflows_root', return_value=None):
            shared_ui = web_server._build_shared_ui_script_bytes().decode('utf-8')
        core = (REPO_ROOT / 'tools' / 'common' / 'assets' / 'tool_core.js').read_text(encoding='utf-8')
        blocks = (REPO_ROOT / 'tools' / 'content_studio' / 'assets' / 'blocks.js').read_text(encoding='utf-8')
        app = (REPO_ROOT / 'tools' / 'content_studio' / 'assets' / 'app.js').read_text(encoding='utf-8')
        self.assertIn('AZU_SHARED_UI_OPTS', shared_ui)
        self.assertIn('function azuBindPointerDrag(', shared_ui)
        self.assertIn('function onDocWheel(', shared_ui)
        self.assertIn('function stepEdgeScroll(', shared_ui)
        self.assertNotIn('function azuBindPointerDrag(', core)
        self.assertIn('window.azuBindPointerDrag(vbMount', blocks)
        self.assertIn('window.azuBindPointerDrag(pgMount', blocks)
        self.assertIn('window.azuBindPointerDrag(tc', app)
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as td:
            fake_azu = Path(td)
            (fake_azu / 'tools').mkdir()
            (fake_azu / 'tools' / 'shared_ui.js').write_text('/* live-bridged-marker */', encoding='utf-8')
            web_server._SHARED_SCRIPT_CACHE.clear()
            with unittest.mock.patch('tools.common.version_bridge.find_azu_workflows_root', return_value=fake_azu):
                bridged = web_server._build_shared_ui_script_bytes().decode('utf-8')
            self.assertIn('/* live-bridged-marker */', bridged)
        web_server._SHARED_SCRIPT_CACHE.clear()

    def test_cout_azucout_bridge_and_runner_module(self):
        from tools.common import cout as cout_mod
        from tools.tests import run_tests as runner_mod
        self.assertIn(cout_mod.COUT_BACKEND, ('azucout', 'builtin'))
        self.assertIsInstance(cout_mod.AZUCOUT_AVAILABLE, bool)
        self.assertTrue(callable(runner_mod.main))


    def test_version_snapshot_write_and_fallback_without_git(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as td:
            r = Path(td)
            def git(*args):
                subprocess.run(['git', *args], cwd=r, check=True, capture_output=True, timeout=20)

            git('init')
            git('config', 'user.email', 'test@example.com')
            git('config', 'user.name', 'Tester')
            (r / 'guide').mkdir()
            (r / 'guide' / 'old.md').write_text('# Old\n', encoding='utf-8')
            (r / 'guide' / 'new.md').write_text('# New\n', encoding='utf-8')
            (r / 'version.json').write_text('{"version": "U1.0.0"}', encoding='utf-8')
            git('add', '.')
            git('commit', '-m', 'v1')
            git('tag', 'U1.0.0')

            (r / 'guide' / 'new.md').write_text('# New v2\n', encoding='utf-8')
            git('add', 'guide/new.md')
            git('commit', '-m', 'update new')

            snap_path = web_server.write_version_snapshot(r, release_tag='U1.1.0')
            self.assertTrue(snap_path.is_file())

            # Simulate GitHub Download ZIP by removing .git completely
            _rmtree_readonly(r / '.git')
            web_server._REPO_META_CACHE.clear()
            web_server._TOOL_VER_CACHE.clear()

            v_old = web_server.resolve_tool_version('guide:old.md', r, watch_paths=('guide/old.md',))
            v_new = web_server.resolve_tool_version('guide:new.md', r, watch_paths=('guide/new.md',))
            self.assertEqual(v_old['status'], 'snapshot')
            self.assertEqual(v_old['version'], 'U1.0.0')
            self.assertEqual(v_new['status'], 'snapshot')
            self.assertEqual(v_new['version'], 'U1.1.0')


    def test_sync_snapshot_handles_log_folder_rename_and_four_part_semver(self):
        self.assertLess(web_server._semver_tuple('U1.7.5'), web_server._semver_tuple('U1.7.5.1'))
        self.assertLess(web_server._semver_tuple('U1.7.5.1'), web_server._semver_tuple('U1.7.6'))
        with unittest.mock.patch('tools.common.version_bridge.sync_snapshot_via_azu_workflows', return_value=None), \
             tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as td:
            r = Path(td)
            def git(*args):
                subprocess.run(['git', *args], cwd=r, check=True, capture_output=True, timeout=20)

            git('init')
            git('config', 'user.email', 'test@example.com')
            git('config', 'user.name', 'Tester')
            (r / 'guide').mkdir()
            (r / 'guide' / 'old.md').write_text('# Old\n', encoding='utf-8')
            (r / 'guide' / 'new.md').write_text('# New\n', encoding='utf-8')
            (r / 'version.json').write_text('{"version": "U1.7.5"}', encoding='utf-8')
            git('add', '.')
            git('commit', '-m', 'release 1.7.5')
            git('tag', 'U1.7.5')

            # Before creating a newer log folder, sync should NOT stamp dev changes as U1.7.5
            (r / 'guide' / 'new.md').write_text('# New dev\n', encoding='utf-8')
            changed0, path0 = web_server.sync_version_snapshot_for_build(r, target_version='U1.7.5')
            self.assertFalse(changed0)
            self.assertIsNone(path0)

            # Step 2: create logs/U1.7.6 -> snapshot stamps modified item as U1.7.6
            (r / 'logs' / 'U1.7.6').mkdir(parents=True)
            changed1, path1 = web_server.sync_version_snapshot_for_build(r, target_version='U1.7.6')
            self.assertTrue(changed1)
            snap1 = json.loads(path1.read_text(encoding='utf-8'))
            self.assertEqual(snap1['versions']['guide:old.md'], 'U1.7.5')
            self.assertEqual(snap1['versions']['guide:new.md'], 'U1.7.6')

            # Step 3: rename logs/U1.7.6 -> logs/U1.8.0 and re-run build -> updates cleanly to U1.8.0
            (r / 'logs' / 'U1.7.6').rename(r / 'logs' / 'U1.8.0')
            changed2, path2 = web_server.sync_version_snapshot_for_build(r, target_version='U1.8.0')
            self.assertTrue(changed2)
            snap2 = json.loads(path2.read_text(encoding='utf-8'))
            self.assertEqual(snap2['versions']['guide:old.md'], 'U1.7.5')
            self.assertEqual(snap2['versions']['guide:new.md'], 'U1.8.0')


class AllToolsE2ETests(unittest.TestCase):
    def _fetch_from_server(self, srv, tool_id: str) -> str:
        srv._azu_tool_id = tool_id
        srv._azu_root_dir = REPO_ROOT
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, kwargs={'poll_interval': 0.02}, daemon=True)
        t.start()
        try:
            with urlopen(f'http://127.0.0.1:{port}/', timeout=15) as r:
                self.assertEqual(r.status, 200)
                return r.read().decode('utf-8')
        finally:
            srv.shutdown()
            srv.server_close()

    def _fetch_html(self, handler_cls, tool_id: str) -> str:
        return self._fetch_from_server(ThreadingHTTPServer(('127.0.0.1', 0), handler_cls), tool_id)

    def test_shared_guides_include_version_info(self):
        guides = web_server.list_guide_docs(REPO_ROOT)
        self.assertTrue(len(guides) > 0)
        for g in guides:
            self.assertIn('version_info', g)
            self.assertIn('version', g['version_info'])
        detail = web_server.read_guide_doc(REPO_ROOT, guides[0]['file'])
        self.assertIn('version_info', detail)
        self.assertTrue(detail['version_info']['version'])

    def test_web_tool_injects_working_azuRenderMarkdown_and_core(self):
        html = self._fetch_html(content_studio.create_handler(), 'content_studio')
        self.assertIn('data-azu-shared="base-ui"', html)
        self.assertIn('.azu-unified-topbar', html)
        self.assertLess(html.index('data-azu-shared="base-ui"'), html.index('/assets/studio.css'))
        self.assertIn('data-azu-shared="shared-ui"', html)
        self.assertIn('data-azu-shared="core"', html)
        self.assertIn('data-azu-shared="markdown"', html)
        self.assertIn('data-azu-shared="theme"', html)

        shared_blocks = re.findall(r'<script data-azu-shared="(?:core|markdown)">([\s\S]*?)</script>', html)
        self.assertEqual(len(shared_blocks), 2)
        node_bin = shutil.which('node')
        if node_bin:
            node_code = (
                "const vm = require('vm');\n"
                "const ctx = { window: {} };\n"
                "vm.createContext(ctx);\n"
                + "".join(f"vm.runInContext({json.dumps(blk)}, ctx);\n" for blk in shared_blocks)
                + "if (typeof ctx.window.azuEscapeHtml !== 'function') throw new Error('azuEscapeHtml missing');\n"
                + "if (ctx.window.azuEscapeHtml(\"'\") !== '&#39;') throw new Error('single quote not escaped');\n"
                + "if (typeof ctx.window.azuFetchJson !== 'function' || typeof ctx.window.azuPostJson !== 'function') throw new Error('azuFetchJson/azuPostJson missing');\n"
                + "if (typeof ctx.window.azuRenderMarkdown !== 'function') throw new Error('azuRenderMarkdown missing');\n"
                + "const out = ctx.window.azuRenderMarkdown('# Title\\n\\n## Sec\\n\\n- **bold** [doc](README.md)', { enableGuideLinks: true });\n"
                + "if (!out.html.includes('<h1') || !out.html.includes('data-guide-link=\"README.md\"') || out.toc.length !== 1) throw new Error('bad render');\n"
                + "console.log('SHARED_MD_RUNTIME_OK');\n"
            )
            res = subprocess.run([node_bin, '-e', node_code], capture_output=True, text=True, timeout=20)
            self.assertEqual(res.returncode, 0, msg=res.stderr)
            self.assertIn('SHARED_MD_RUNTIME_OK', res.stdout)

    def test_ui_studio_serves_modular_assets_and_blocks_traversal(self):
        engine = UIStudioEngine(REPO_ROOT)
        handler_cls = create_ui_handler(engine, REPO_ROOT / 'tools' / 'ui_studio' / 'ui_studio.html')
        srv = ThreadingHTTPServer(('127.0.0.1', 0), handler_cls)
        srv._azu_tool_id = 'ui_studio'
        srv._azu_root_dir = REPO_ROOT
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, kwargs={'poll_interval': 0.02}, daemon=True)
        t.start()
        try:
            with urlopen(f'http://127.0.0.1:{port}/', timeout=15) as r:
                html = r.read().decode('utf-8')
            for asset in ('studio.css', 'state_tokens.js', 'inspector_svg.js', 'editors_app.js'):
                self.assertIn(f'/assets/{asset}', html)
                with urlopen(f'http://127.0.0.1:{port}/assets/{asset}', timeout=15) as r:
                    self.assertEqual(r.status, 200)
                    self.assertTrue(len(r.read()) > 100)

            with self.assertRaises(HTTPError) as ctx:
                urlopen(f'http://127.0.0.1:{port}/assets/../ui_studio.py', timeout=15)
            self.assertIn(ctx.exception.code, (403, 404))
        finally:
            srv.shutdown()
            srv.server_close()

    def test_all_web_tools_receive_shared_scripts_and_version(self):
        ui_html = self._fetch_html(
            create_ui_handler(UIStudioEngine(REPO_ROOT), REPO_ROOT / 'tools' / 'ui_studio' / 'ui_studio.html'),
            'ui_studio',
        )
        cs_html = self._fetch_html(content_studio.create_handler(), 'content_studio')
        sc_engine = site_config_editor.ConfigEditorEngine(REPO_ROOT)
        sc_html = self._fetch_html(
            site_config_editor.create_handler(sc_engine, REPO_ROOT / 'tools' / 'config' / 'site_config_editor.html'),
            'site_config',
        )
        with tempfile.TemporaryDirectory() as light_td:
            light_root = Path(light_td)
            (light_root / 'projects').mkdir()
            tr_html = self._fetch_from_server(tracker_web.TrackerServer(light_root, port=0), 'tracker')

        for name, html in [
            ('ui_studio', ui_html),
            ('content_studio', cs_html),
            ('site_config', sc_html),
            ('tracker', tr_html),
        ]:
            with self.subTest(tool=name):
                self.assertIn('data-azu-shared="core"', html)
                self.assertIn('data-azu-shared="markdown"', html)
                self.assertIn('data-azu-shared="theme"', html)
                self.assertIn('window.AZU_VERSION=', html)




class TrackerAndParserCoreTests(unittest.TestCase):
    def test_tracker_common_and_keys_core(self):
        self.assertEqual(tracker_common.parse_folder_id('01_demo'), 'demo')
        self.assertEqual(tracker_common.parse_folder_id('plain_name'), 'plain_name')

        rec = tracker_common.build_location_record(
            'projects/catA/proj1/art1/detail.json',
            12,
            4,
            '++KEY_A++',
            'ctx line',
            'md',
            rel_path='projects/catA/proj1/art1/detail.json',
        )
        self.assertEqual(rec['line'], 12)
        self.assertEqual(rec['kind'], 'md')

        grouped = {'KEY_A': {'md': [rec]}}
        filtered = tracker_common.filter_grouped_records(grouped, record_types=('md',), query='KEY_A')
        self.assertEqual(len(filtered.get('KEY_A', {}).get('md', [])), 1)
        empty = tracker_common.filter_grouped_records(grouped, record_types=('md',), query='NO_SUCH_KEY')
        self.assertEqual(len(empty), 0)

        self.assertEqual(track_keys.extract_bases('KEY_A||KEY_B&&KEY_C|顯示文字'), ['KEY_A', 'KEY_B', 'KEY_C'])
        self.assertEqual(track_keys.extract_bases('KEY_A|顯示名稱'), ['KEY_A'])

    def test_content_studio_parser_js_via_node(self):
        node_bin = shutil.which('node')
        if not node_bin:
            self.skipTest('Node.js required for parser.js test')
        parser_path = REPO_ROOT / 'tools' / 'content_studio' / 'assets' / 'parser.js'
        node_script = f"""
const fs = require('fs');
const vm = require('vm');
const src = fs.readFileSync({json.dumps(str(parser_path))}, 'utf8');
const noopEl = {{ style: {{}}, addEventListener: () => {{}}, textContent: '' }};
const ctx = {{
  console,
  $: () => noopEl,
  draftMd: '',
  treeData: {{ site_version: 'U1.7.5' }},
  visualBlocks: [],
  renderBlocks: () => {{}},
  syncMdFromBlocks: () => {{}},
  markDirty: () => {{}},
  showToast: () => {{}},
  window: {{}},
}};
vm.createContext(ctx);
vm.runInContext(src, ctx);

if (!ctx.isVersionAtLeast('U1.7.5', 'U1.7.0')) throw new Error('version >= failed');
if (ctx.isVersionAtLeast('U1.6.9', 'U1.7.0')) throw new Error('version < failed');

const md1 = '第一段\\n\\n<div class="vertical-wrapper">\\n直書內容\\n</div>\\n\\n尾段';
const blocks1 = ctx.parseMdToBlocks(md1);
const types1 = blocks1.map(b => b.type);
if (!types1.includes('vertical_start') || !types1.includes('vertical_end')) {{
  throw new Error('vertical wrapper not parsed: ' + JSON.stringify(types1));
}}
const rt1 = ctx.serializeBlocksToMd(blocks1);
if (!rt1.includes('<div class="vertical-wrapper">') || !rt1.includes('</div>')) {{
  throw new Error('vertical wrapper roundtrip broken: ' + rt1);
}}

const mdTypo = '<div class="vertical-wrapper">\\n直書容錯\\n<div>';
const openEnd = mdTypo.indexOf('>') + 1;
const bal = ctx.findBalancedDivEnd(mdTypo, openEnd);
if (!bal || bal.endIdx < 0) {{
  throw new Error('expected tolerant match for bare <div> typo');
}}
const mdTabs = [
  '<div class="tab-buttons">',
  '  <button type="button" class="tab-btn active" onclick="window.switchTabPanel(\\'g1-1\\', this, \\'g1\\')">分頁甲</button>',
  '  <button type="button" class="tab-btn" onclick="window.switchTabPanel(\\'g1-2\\', this, \\'g1\\')">分頁乙</button>',
  '</div>',
  '',
  '<div id="g1-1" class="tab-panel" data-group="g1" data-sync="false" style="display:block;">',
  '',
  '段落一',
  '',
  '<div class="gallery" style="--g-width: 200px; --g-rows: 1; --g-ratio: 1/1;">',
  '<figure><img src="./a.webp" alt="a" loading="lazy" decoding="async"></figure>',
  '</div>',
  '',
  '</div>',
  '',
  '<div id="g1-2" class="tab-panel" data-group="g1" data-sync="false" style="display:none;">',
  '',
  ':::highlight[NEW:2026-12-31]',
  '高光內文',
  ':::',
  '',
  '</div>',
  '',
  '<div class="md-tab-end"></div>',
].join('\\n');
const tabBlocks = ctx.parseMdToBlocks(mdTabs);
const tabTypes = tabBlocks.map(b => b.type);
const expectedTabTypes = ['tabs_start', 'tab_panel_head', 'text', 'gallery', 'tab_panel_head', 'highlight_start', 'text', 'highlight_end', 'tabs_end'];
if (JSON.stringify(tabTypes) !== JSON.stringify(expectedTabTypes)) {{
  throw new Error('tab wrapper parse mismatch: ' + JSON.stringify(tabTypes));
}}
const tabRt = ctx.serializeBlocksToMd(tabBlocks);
if (!tabRt.includes('data-sync="false"') || !tabRt.includes('分頁甲') || !tabRt.includes('分頁乙') || !tabRt.includes('<div class="gallery"') || !tabRt.includes(':::highlight[NEW:2026-12-31]') || !tabRt.includes('<div class="md-tab-end"></div>')) {{
  throw new Error('tab wrapper roundtrip broken: ' + tabRt);
}}
const tabBlocks2 = ctx.parseMdToBlocks(tabRt);
if (JSON.stringify(tabBlocks2.map(b => b.type)) !== JSON.stringify(expectedTabTypes)) {{
  throw new Error('tab wrapper second roundtrip mismatch: ' + JSON.stringify(tabBlocks2.map(b => b.type)));
}}
const wrappedTab = ctx.createWrappedBlocksAroundBlocks('tabs', [{{ type: 'text', text: '被包覆內容' }}]);
if (wrappedTab[0].type !== 'tabs_start' || wrappedTab[1].type !== 'tab_panel_head' || wrappedTab[2].text !== '被包覆內容' || wrappedTab[wrappedTab.length - 1].type !== 'tabs_end') {{
  throw new Error('createWrappedBlocksAroundBlocks tabs failed: ' + JSON.stringify(wrappedTab));
}}
// Auto-increment tab-group-N & scanTabGroupRange & onclick group sanitization
ctx.currentItem = null;
ctx.parsedBlocks = [{{ type: 'tabs_start', group: 'tab-group-1' }}, {{ type: 'tab_panel_head', title: 'A' }}, {{ type: 'tabs_end' }}];
const nextTab = ctx.createDefaultBlocksForType('tabs');
if (nextTab[0].group !== 'tab-group-2') {{
  throw new Error('tab group auto-increment failed: ' + nextTab[0].group);
}}
const scanRes = ctx.scanTabGroupRange(tabBlocks, 0);
if (scanRes.endIdx !== tabBlocks.length - 1 || scanRes.panelCount !== 2 || scanRes.titles[0] !== '分頁甲') {{
  throw new Error('scanTabGroupRange failed: ' + JSON.stringify(scanRes));
}}
const dirtyGrpMd = ctx.serializeBlocksToMd([
  {{ type: 'tabs_start', group: "bad 'grp' \\"x\\"" }},
  {{ type: 'tab_panel_head', title: 'T1' }},
  {{ type: 'text', text: 'ok' }},
  {{ type: 'tabs_end' }},
]);
if (!dirtyGrpMd.includes("window.switchTabPanel('bad-grp-x-1', this, 'bad-grp-x')")) {{
  throw new Error('tab group sanitize failed: ' + dirtyGrpMd);
}}
// Legacy <div id="lang-en"> parsing + preview anchors inside .tab-panel
const langDivMd = ['<div id="lang-en">', '', '"Hello"', '', '</div>'].join('\\n');
const langDivBlocks = ctx.parseMdToBlocks(langDivMd);
if (langDivBlocks.length !== 1 || langDivBlocks[0].type !== 'lang' || langDivBlocks[0].spec !== 'en') {{
  throw new Error('lang_div parse failed: ' + JSON.stringify(langDivBlocks));
}}
const tabWithAnchors = ctx.serializeBlocksToMd(tabBlocks, true);
if (!tabWithAnchors.includes('data-block-idx="1" data-tab-group="g1" data-tab-panel="g1-1"')
    || !tabWithAnchors.includes('data-block-idx="4" data-tab-group="g1" data-tab-panel="g1-2"')
    || !tabWithAnchors.includes('data-block-idx="5" data-tab-group="g1" data-tab-panel="g1-2"')) {{
  throw new Error('tab preview anchors missing: ' + tabWithAnchors);
}}
console.log('PARSER_JS_OK');
"""
        res = subprocess.run([node_bin, '-e', node_script], capture_output=True, text=True, timeout=20)
        self.assertEqual(res.returncode, 0, msg=f'node parser.js test failed:\n{res.stderr}\n{res.stdout}')
        self.assertIn('PARSER_JS_OK', res.stdout)


if __name__ == '__main__':
    unittest.main()
