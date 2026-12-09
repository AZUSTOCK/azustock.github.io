"""Public resource paths, stable IDs, and frontend cache regression checks."""
from copy import deepcopy
import shutil
import subprocess
import unittest

from tools.config import site_config as cfg
from tools.deployment.release_validation import DATA_VERSION_FILES


class PublicResourceTests(unittest.TestCase):
    def test_stable_ids_and_paths(self):
        self.assertEqual(DATA_VERSION_FILES['changelogs'], 'changelogs.json')
        for key, path in cfg.RESOURCE_PATHS.items():
            self.assertEqual(DATA_VERSION_FILES[key], path)
            self.assertNotIn(cfg.LEGACY_RESOURCE_PATHS[key], DATA_VERSION_FILES)
        config = deepcopy(cfg.CONFIG)
        config['resources']['kotoba'] = 'content/words.md'
        cfg.validate_config(config)
        self.assertIn('"kotoba": "content/words.md"', cfg.render_js_config(config, 'U1'))
        self.assertIn('"kotoba": "kotoba.md"', cfg.render_js_config(config, 'U1'))

    def test_invalid_paths(self):
        for path in ('/content/kotoba.md', 'content/../kotoba.md', 'content/.hidden.md', 'https://x/kotoba.md', 'content/a.md?x', 'tools/kotoba.md', 'content/private/kotoba.md', 'content/quotes.md'):
            config = deepcopy(cfg.CONFIG)
            config['resources']['kotoba'] = path
            with self.subTest(path=path), self.assertRaises(ValueError):
                cfg.validate_config(config)

    def test_mermaid_runtime_config_path(self):
        self.assertEqual(cfg.RESOURCE_PATHS['mermaid_styles'], 'config/mermaid_styles.txt')
        self.assertEqual(cfg.LEGACY_HASH_KEYS['mermaid_styles'], 'mermaid_styles.txt')
        self.assertIn('"mermaid_styles": "config/mermaid_styles.txt"',
                      cfg.render_js_config(cfg.CONFIG, 'U1'))
        for path in ('assets/styles/mermaid_styles.txt', 'tools/config/mermaid_styles.txt',
                     'config/../mermaid_styles.txt', 'config/private/mermaid_styles.txt'):
            config = deepcopy(cfg.CONFIG)
            config['resources']['mermaid_styles'] = path
            with self.subTest(path=path), self.assertRaises(ValueError):
                cfg.validate_config(config)

    @unittest.skipUnless(shutil.which('node'), 'Node.js required for frontend cache test')
    def test_frontend_resource_cache(self):
        subprocess.run(['node', str(cfg.ROOT_DIR / 'tools/tests/test_resource_cache.cjs')], cwd=cfg.ROOT_DIR, check=True, timeout=20)

    def test_pwa_manifest_and_service_worker(self):
        import json
        sw_path = cfg.ROOT_DIR / 'sw.js'
        self.assertTrue(sw_path.is_file(), 'Missing root sw.js for PWA installability')
        sw_text = sw_path.read_text(encoding='utf-8')
        self.assertIn("addEventListener('install'", sw_text)
        self.assertIn("addEventListener('activate'", sw_text)

        manifest_path = cfg.ROOT_DIR / 'assets' / 'site.webmanifest'
        if not manifest_path.is_file():
            return
        manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
        self.assertEqual(manifest.get('display'), 'standalone')
        self.assertEqual(manifest.get('start_url'), '/')
        self.assertEqual(manifest.get('scope'), '/')
        icons = manifest.get('icons') or []
        purposes = {str(i.get('purpose', '')) for i in icons}
        self.assertIn('any', purposes)
        self.assertIn('maskable', purposes)
        try:
            from PIL import Image
        except Exception:
            Image = None
        for icon in icons:
            src = str(icon.get('src', '')).lstrip('./')
            icon_path = manifest_path.parent / src
            if icon_path.is_file() and Image is not None and 'x' in str(icon.get('sizes', '')):
                w_decl, h_decl = (int(x) for x in str(icon['sizes']).lower().split('x', 1))
                with Image.open(icon_path) as im:
                    self.assertEqual(im.size, (w_decl, h_decl), f'Icon size mismatch for {src}')

    def test_debug_force_pwa_prompt_override_and_ci_reset(self):
        import tempfile
        from pathlib import Path
        from tools.build.debug_overrides import apply_local_debug_overrides, read_local_debug_state
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'tools' / 'config').mkdir(parents=True)
            (root / 'tools' / 'config' / 'site_config.json').write_text(
                (cfg.ROOT_DIR / 'tools' / 'config' / 'site_config.json').read_text(encoding='utf-8'),
                encoding='utf-8',
            )
            js_path = root / 'main.js'
            js_path.write_text((cfg.ROOT_DIR / 'main.js').read_text(encoding='utf-8'), encoding='utf-8')
            applied, _ = apply_local_debug_overrides(js_path, force_pwa_prompt='ios')
            self.assertIn('DEBUG_FORCE_PWA_PROMPT=ios', applied)
            self.assertEqual(read_local_debug_state(root)['force_pwa_prompt'], 'ios')
            apply_local_debug_overrides(js_path, force_pwa_prompt='native', ci=True)
            self.assertEqual(read_local_debug_state(root)['force_pwa_prompt'], '')
