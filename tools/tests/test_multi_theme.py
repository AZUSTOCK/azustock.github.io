"""Multi-theme configuration and UI Live Studio regression tests (stdlib only)."""
from copy import deepcopy
import json
from pathlib import Path
import shutil
import tempfile
import unittest

from tools.config import site_config as sc
from tools.ui_studio.ui_studio import UIStudioEngine


class MultiThemeConfigTests(unittest.TestCase):
    def setUp(self):
        self.config = deepcopy(sc.CONFIG)

    def test_accepts_custom_theme_and_renders_all_targets(self):
        sepia = deepcopy(self.config['themes']['light'])
        sepia['color-scheme'] = 'light'
        sepia['--bg'] = '#f5efe6'
        self.config['themes']['sepia'] = sepia
        self.config['site']['default_theme'] = 'sepia'

        sc.validate_config(self.config)
        css = sc.render_themes(self.config)
        self.assertIn('[data-theme="dark"]', css)
        self.assertIn('[data-theme="light"]', css)
        self.assertIn('[data-theme="sepia"]', css)
        self.assertIn('--bg: #f5efe6;', css)

        prepaint = sc.render_prepaint_map(self.config)
        self.assertIn('"sepia"', prepaint)
        self.assertIn('#f5efe6', prepaint)

        js_cfg = sc.render_js_config(self.config, 'U9.9.9')
        self.assertIn('"sepia"', js_cfg)
        self.assertIn('THEMES:', js_cfg)
        self.assertIn('THEME_META:', js_cfg)

    def test_rejects_missing_core_themes(self):
        for core in ('dark', 'light'):
            cfg = deepcopy(self.config)
            del cfg['themes'][core]
            with self.subTest(core=core), self.assertRaises(ValueError):
                sc.validate_config(cfg)

    def test_rejects_invalid_theme_id_or_color_scheme(self):
        cfg = deepcopy(self.config)
        cfg['themes']['Bad Theme!'] = deepcopy(cfg['themes']['dark'])
        with self.assertRaises(ValueError):
            sc.validate_config(cfg)

        cfg2 = deepcopy(self.config)
        custom = deepcopy(cfg2['themes']['dark'])
        custom['color-scheme'] = 'sepia'
        cfg2['themes']['sepia'] = custom
        with self.assertRaises(ValueError):
            sc.validate_config(cfg2)

    def test_rejects_key_mismatch_in_custom_theme(self):
        cfg = deepcopy(self.config)
        custom = deepcopy(cfg['themes']['dark'])
        custom.pop('--bg')
        cfg['themes']['forest'] = custom
        with self.assertRaises(ValueError):
            sc.validate_config(cfg)

    def test_inject_syncs_js_css_and_html_idempotently(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ('main.js', 'style.css', 'index_local.html'):
                shutil.copyfile(sc.ROOT_DIR / name, root / name)

            forest = deepcopy(self.config['themes']['dark'])
            forest['--bg'] = '#071a12'
            self.config['themes']['forest'] = forest

            changed = sc.inject(root, version='U9.0.0', config=self.config)
            self.assertEqual(set(changed), {'main.js', 'style.css', 'index_local.html'})
            self.assertEqual(sc.inject(root, version='U9.0.0', config=self.config, check=True), [])

            self.assertIn('[data-theme="forest"]', (root / 'style.css').read_text(encoding='utf-8'))
            self.assertIn('"forest"', (root / 'main.js').read_text(encoding='utf-8'))
            self.assertIn('#071a12', (root / 'index_local.html').read_text(encoding='utf-8'))


class UIStudioMultiThemeTests(unittest.TestCase):
    def _make_temp_repo(self, tmp_dir: str) -> Path:
        root = Path(tmp_dir)
        (root / 'tools' / 'config').mkdir(parents=True)
        (root / 'tools' / '.cache').mkdir(parents=True)
        shutil.copyfile(sc.CONFIG_PATH, root / 'tools' / 'config' / 'site_config.json')
        for name in ('main.js', 'style.css', 'index_local.html'):
            shutil.copyfile(sc.ROOT_DIR / name, root / name)
        return root

    def test_add_save_delete_and_protect_core_themes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self._make_temp_repo(tmp)
            engine = UIStudioEngine(root=root)
            engine.backup_dir = root / 'backups'

            state = engine.get_state()
            themes = deepcopy(state['themes'])
            sepia = deepcopy(themes['light'])
            sepia['--bg'] = '#f5efe6'
            themes['sepia'] = sepia

            res = engine.save({'themes': themes, 'minify': False})
            self.assertTrue(res['saved'])
            self.assertIn('sepia', res['state']['themes'])
            self.assertIn('[data-theme="sepia"]', (root / 'style.css').read_text(encoding='utf-8'))
            self.assertIn('"sepia"', (root / 'main.js').read_text(encoding='utf-8'))
            self.assertIn('#f5efe6', (root / 'index_local.html').read_text(encoding='utf-8'))

            # Deleting a custom theme removes it across all files
            themes_after = deepcopy(res['state']['themes'])
            del themes_after['sepia']
            res2 = engine.save({'themes': themes_after, 'minify': False})
            self.assertTrue(res2['saved'])
            self.assertNotIn('sepia', res2['state']['themes'])
            self.assertNotIn('[data-theme="sepia"]', (root / 'style.css').read_text(encoding='utf-8'))

            # Deleting a core theme must be rejected
            bad_themes = deepcopy(res2['state']['themes'])
            del bad_themes['light']
            with self.assertRaises(ValueError):
                engine.preview_diff({'themes': bad_themes})


if __name__ == '__main__':
    unittest.main()
