"""Content Studio 自動化回歸測試：DOM 參照完整性、預覽隔離與擴充設定檔。"""
import re
import unittest
from pathlib import Path

from tools.content_studio import content_studio as cs


class ContentStudioTests(unittest.TestCase):
    def test_all_static_dom_ids_exist_in_html(self):
        html = cs.HTML_PATH.read_text(encoding='utf-8')
        script_start = html.index('<script>')
        markup = html[:script_start]
        script = html[script_start:]

        defined_ids = set(re.findall(r'id=["\']([^"\']+)["\']', markup))
        used_ids = set(re.findall(r'\$\(["\']([^"\']+)["\']\)', script))
        missing = sorted(used_ids - defined_ids)
        self.assertEqual(missing, [], f'HTML 缺少腳本參照的 DOM ID：{missing}')

    def test_preview_frame_reuses_site_modules_and_hides_lightbox(self):
        pv = cs.PREVIEW_FRAME_HTML
        for mod in cs.SITE_JS_MODULES:
            self.assertIn(f'/site-assets/js/{mod}', pv)
        self.assertIn('id="toc-mount-point"', pv)
        self.assertIn('#lightbox-modal:not(.active):not(.show)', pv)
        outer = cs.HTML_PATH.read_text(encoding='utf-8')
        self.assertNotIn('/site-assets/style.css', outer)

    def test_blocks_schema_loads_cleanly(self):
        schema = cs.load_blocks_schema()
        self.assertIn('custom_blocks', schema)
        self.assertIn('custom_inline', schema)
        self.assertIsInstance(schema['custom_blocks'], list)
        self.assertIsInstance(schema['custom_inline'], list)


if __name__ == '__main__':
    unittest.main()
