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
        script = html[script_start:]

        defined_ids = set(re.findall(r'id=["\']([^"\']+)["\']', markup))
        used_ids = set(re.findall(r'\$\(["\']([^"\']+)["\']\)', script))
        missing = sorted(used_ids - defined_ids)
        self.assertEqual(missing, [], f'HTML 缺少腳本參照的 DOM ID：{missing}')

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


if __name__ == '__main__':
    unittest.main()
