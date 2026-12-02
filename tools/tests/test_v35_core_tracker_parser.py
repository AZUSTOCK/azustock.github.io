import json
import subprocess
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import urlopen

from tools.build.debug_overrides import read_local_debug_state
from tools.common.web_server import (
    LocalToolHandler,
    list_guide_docs,
    read_guide_doc,
)
from tools.media.webp_manifest import read_manifest, write_manifest
from tools.tracker import track_keys, tracker_common

REPO_ROOT = Path(__file__).resolve().parents[2]


class TestV35CoreTrackerParser(unittest.TestCase):
    def test_web_server_decoupled_shared_injection_and_static_dir(self):
        with tempfile.TemporaryDirectory() as td:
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
            t = threading.Thread(target=srv.serve_forever, daemon=True)
            t.start()
            try:
                with urlopen(f'http://127.0.0.1:{port}/') as r:
                    html = r.read().decode('utf-8')
                self.assertIn('window.azuToolsTheme=', html)
                self.assertIn('azuEscapeHtml', html)
                self.assertIn('azuRenderMarkdown', html)
                self.assertNotIn('window.AZU_VERSION=', html)

                with urlopen(f'http://127.0.0.1:{port}/assets/hello.js') as r:
                    self.assertEqual(r.status, 200)
                    self.assertIn('application/javascript', r.headers.get('Content-Type', ''))

                with self.assertRaises(HTTPError) as ctx:
                    urlopen(f'http://127.0.0.1:{port}/assets/../secret.txt')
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

        bases = track_keys.extract_bases('KEY_A+KEY_B')
        self.assertTrue(len(bases) >= 1)
        self.assertEqual(track_keys.extract_bases('KEY_A|顯示名稱'), ['KEY_A'])

    def test_content_studio_parser_js_via_node(self):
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

// 1. Version comparison
if (!ctx.isVersionAtLeast('U1.7.5', 'U1.7.0')) throw new Error('version >= failed');
if (ctx.isVersionAtLeast('U1.6.9', 'U1.7.0')) throw new Error('version < failed');

// 2. Balanced vertical wrapper round-trip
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

// 3. Tolerant bare <div> closing typo detection via findBalancedDivEnd
const mdTypo = '<div class="vertical-wrapper">\\n直書容錯\\n<div>';
const openEnd = mdTypo.indexOf('>') + 1;
const bal = ctx.findBalancedDivEnd(mdTypo, openEnd);
if (!bal || bal.endIdx < 0) {{
  throw new Error('expected tolerant match for bare <div> typo');
}}
console.log('PARSER_JS_OK');
"""
        res = subprocess.run(['node', '-e', node_script], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, msg=f'node parser.js test failed:\n{res.stderr}\n{res.stdout}')
        self.assertIn('PARSER_JS_OK', res.stdout)

    def test_debug_overrides_and_webp_manifest(self):
        st = read_local_debug_state(REPO_ROOT)
        self.assertIn('current_version', st)
        self.assertIn('expire_days', st)

        with tempfile.TemporaryDirectory() as td:
            mp = Path(td) / 'manifest.json'
            empty = read_manifest(mp)
            self.assertEqual(empty['files'], {})
            valid = {
                'schema': 1,
                'files': {
                    'a.png': {
                        'source_sha256': 'a' * 64,
                        'settings': {'quality': 80},
                        'webp': 'a.webp',
                    }
                },
            }
            write_manifest(mp, valid)
            loaded = read_manifest(mp)
            self.assertEqual(loaded['files']['a.png']['webp'], 'a.webp')

            mp.write_text('{"schema": 999, "files": {}}', encoding='utf-8')
            with self.assertRaises(ValueError):
                read_manifest(mp)


if __name__ == '__main__':
    unittest.main()
