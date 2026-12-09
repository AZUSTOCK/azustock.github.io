import contextlib
import io
"""Regression tests for Phase 1 & Phase 2 refactoring."""
from copy import deepcopy
from datetime import datetime, timedelta
from pathlib import Path
import tempfile
import unittest

from tools.build import expiration_check as ec
from tools.common.cout import Cout
from tools.common.json_utils import strict_json, read_strict_json
from tools.common.web_server import build_local_csp
from tools.config import site_config as cfg
from tools import launcher
from tools.tracker import track_tags


class Phase12RefactorTests(unittest.TestCase):
    def test_strict_json_rejects_nan_and_infinity(self):
        self.assertEqual(strict_json('{"ok": 1}'), {'ok': 1})
        for bad in ('{"x": NaN}', '{"x": Infinity}', '{"x": -Infinity}'):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                strict_json(bad)

    def test_read_strict_json_validates_type(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'sample.json'
            p.write_text('[1, 2, 3]', encoding='utf-8')
            self.assertEqual(read_strict_json(p, list), [1, 2, 3])
            with self.assertRaises(ValueError):
                read_strict_json(p, dict)

    def test_highlight_parser_unified_between_build_and_tracker(self):
        old_date = (datetime.now() - timedelta(days=cfg.TAG_EXPIRE_DAYS + 5)).strftime('%Y-%m-%d')
        sample_md = (
            f"> ```md\n> ++[NEW: {old_date}]inside quote fence++\n> ```\n"
            f"++[NEW: {old_date}|EXPIRE]real highlight++\n"
        )
        masked_ec = ec.mask_markdown_code(sample_md)
        masked_tt = track_tags.mask_fenced_code(sample_md)
        self.assertEqual(masked_ec, masked_tt)
        self.assertNotIn('inside quote fence', masked_tt)
        self.assertIn('real highlight', masked_tt)

        tag_key, expire_date, is_exp, hide_on_exp = track_tags.parse_highlight_badge(f'NEW: {old_date}|EXPIRE')
        self.assertEqual(tag_key, 'NEW')
        self.assertEqual(expire_date, old_date)
        self.assertTrue(is_exp)
        self.assertTrue(hide_on_exp)

    def test_launcher_uses_native_cli_without_monkeypatch(self):
        for tool in launcher.WEB_TOOLS:
            self.assertTrue(tool['supports_port_and_no_open'])
        src = Path(launcher.__file__).read_text(encoding='utf-8')
        self.assertNotIn('_hub_sh', src)
        self.assertIn('http://127.0.0.1:*', build_local_csp(allow_local_frame=True))

    def test_extensible_resources_and_sensitive_templates(self):
        config = deepcopy(cfg.CONFIG)
        config['resources']['glossary'] = 'content/glossary.md'
        config['sensitive_templates']['CUSTOM_STORY'] = {
            'title': '自訂警告',
            'desc': '測試自訂模板',
            'btn_text': '繼續',
            'color': '#38bdf8',
            'project_scope': True,
            'show_jump_card': False,
        }
        cfg.validate_config(config)

        bad_flag = deepcopy(config)
        bad_flag['sensitive_templates']['CUSTOM_STORY']['project_scope'] = 'yes'
        with self.assertRaises(ValueError):
            cfg.validate_config(bad_flag)

    def test_inject_syncs_index_local_default_theme(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ('main.js', 'style.css', 'index_local.html'):
                (root / name).write_text((cfg.ROOT_DIR / name).read_text(encoding='utf-8'), encoding='utf-8')
            config = deepcopy(cfg.CONFIG)
            config['site']['default_theme'] = 'light'
            cfg.inject(root, config=config, minify=False)
            html = (root / 'index_local.html').read_text(encoding='utf-8')
            self.assertIn('<html lang="zh-TW" data-theme="light">', html)



    def test_cout_timer_formatting_and_context_manager(self):
        self.assertEqual(Cout.format_duration(0.42), '0.42s')
        self.assertEqual(Cout.format_duration(72.3), '1m 12.3s')
        self.assertEqual(Cout.format_duration(3665.5), '1h 01m 05.5s')
        c = Cout(mode='text')
        c.start_timer('unit')
        self.assertGreaterEqual(c.elapsed('unit'), 0.0)
        secs = c.end_timer('unit', log=False)
        self.assertGreaterEqual(secs, 0.0)
        self.assertEqual(c.elapsed('unit'), 0.0)
        with c.timer('測試階段', '驗證上下文計時'):
            pass



    def test_all_web_tool_modules_import_cleanly(self):
        import importlib
        for mod in (
            'tools.common.cout',
            'tools.common.json_utils',
            'tools.common.web_server',
            'tools.launcher',
            'tools.config.site_config_editor',
            'tools.ui_studio.ui_studio',
            'tools.tracker.tracker_web',
        ):
            with self.subTest(mod=mod):
                self.assertIsNotNone(importlib.import_module(mod))



    def test_frontend_js_modules_assemble_identically_and_excluded_from_public(self):
        from tools.build.bundle_frontend import assemble_js, bundle_js, has_js_modules, list_js_modules
        from tools.deployment.prepare_public_site import should_exclude
        self.assertTrue(has_js_modules(cfg.ROOT_DIR))
        self.assertEqual(len(list_js_modules(cfg.ROOT_DIR)), 10)
        if not (cfg.ROOT_DIR / 'main.js').is_file():
            bundle_js(cfg.ROOT_DIR)
        self.assertEqual(assemble_js(cfg.ROOT_DIR), (cfg.ROOT_DIR / 'main.js').read_text(encoding='utf-8'))
        self.assertTrue(should_exclude('src/js/01_config.js'))

    def test_inject_syncs_modular_src_js_and_main_js(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'src' / 'js').mkdir(parents=True)
            for p in (cfg.ROOT_DIR / 'src' / 'js').glob('*.js'):
                (root / 'src' / 'js' / p.name).write_text(p.read_text(encoding='utf-8'), encoding='utf-8')
            for name in ('main.js', 'style.css', 'index_local.html'):
                (root / name).write_text((cfg.ROOT_DIR / name).read_text(encoding='utf-8'), encoding='utf-8')
            config = deepcopy(cfg.CONFIG)
            config['frontend']['DEBUG_FETCH_DELAY'] = 77
            changed = cfg.inject(root, config=config, minify=False)
            self.assertIn('01_config.js', changed)
            self.assertIn('main.js', changed)
            self.assertIn('DEBUG_FETCH_DELAY: 77', (root / 'src' / 'js' / '01_config.js').read_text(encoding='utf-8'))
            self.assertIn('DEBUG_FETCH_DELAY: 77', (root / 'main.js').read_text(encoding='utf-8'))
            mod2 = root / 'src' / 'js' / '02_core_utils.js'
            mod2.write_text(mod2.read_text(encoding='utf-8') + '\n// modular test edit\n', encoding='utf-8')
            with self.assertRaises(ValueError):
                cfg.inject(root, config=config, check=True, minify=False)
            cfg.inject(root, config=config, minify=False)
            self.assertIn('// modular test edit', (root / 'main.js').read_text(encoding='utf-8'))



    def test_prepare_public_site_no_stage_leaves_no_gh_pages_temp(self):
        from tools.deployment import prepare_public_site as pps
        from tools.tests.test_public_site import PublicSiteTests
        case = PublicSiteTests()
        case.setUp()
        try:
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                rc = pps.main(['--root', str(case.root), '--no-stage'])
            self.assertEqual(rc, 0)
            self.assertFalse((case.root / '.gh-pages-temp').exists())
            self.assertTrue((case.root / 'tools' / 'public-site-inventory' / 'summary.md').is_file())
        finally:
            case.doCleanups()



    def test_launcher_guides_listing_and_safe_reading(self):
        mgr = launcher.LauncherManager(cfg.ROOT_DIR)
        guides = mgr.list_guides()
        names = [g['file'] for g in guides]
        self.assertIn('js_architecture_guide.md', names)
        doc = mgr.get_guide('js_architecture_guide.md')
        self.assertIn('01_config.js', doc['markdown'])
        with self.assertRaises(ValueError):
            mgr.get_guide('../README.md')



    def test_unified_backup_store_shared_between_config_editor_and_ui_studio(self):
        from tools.config.site_config_editor import ConfigEditorEngine
        from tools.ui_studio.ui_studio import UIStudioEngine
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'tools' / 'config').mkdir(parents=True)
            for rel in ('tools/config/site_config.json', 'tools/config/svgs.json', 'main.js', 'style.css', 'index_local.html'):
                (root / rel).write_text((cfg.ROOT_DIR / rel).read_text(encoding='utf-8'), encoding='utf-8')
            ce = ConfigEditorEngine(root=root)
            ui = UIStudioEngine(root=root)
            self.assertEqual(ce.backup_dir, ui.backup_dir)

            modified = deepcopy(cfg.CONFIG)
            modified['frontend']['MARQUEE_SPEED'] = 99
            res = ce.save(modified, run_inject=False)
            self.assertTrue(res['saved'])
            bname = res['backup']
            ui_list = [b['name'] for b in ui.list_backups()]
            self.assertIn(bname, ui_list)
            ui.restore(bname, minify=False)
            self.assertEqual(cfg.load_config(root / 'tools/config/site_config.json')['frontend']['MARQUEE_SPEED'],
                             cfg.CONFIG['frontend']['MARQUEE_SPEED'])



    def test_root_license_md_resource_and_legacy_locations(self):
        self.assertEqual(cfg.RESOURCE_PATHS['copyright'], 'LICENSE.md')
        self.assertTrue((cfg.ROOT_DIR / 'LICENSE.md').is_file())
        self.assertIn('content/COPYRIGHT.md', cfg.legacy_resource_locations('copyright'))
        self.assertIn('COPYRIGHT.md', cfg.legacy_resource_locations('copyright'))


if __name__ == '__main__':
    unittest.main()
