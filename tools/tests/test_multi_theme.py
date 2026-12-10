"""Multi-theme configuration and UI Live Studio regression tests (stdlib only)."""
from copy import deepcopy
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
            changed_set = set(changed)
            self.assertTrue({'main.js', 'style.css', 'index_local.html'}.issubset(changed_set))
            self.assertTrue(changed_set.issubset({'main.js', 'style.css', 'index_local.html', 'main.min.js', 'style.min.css'}))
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

    def test_static_html_slots_parse_save_sanitize_and_restore(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self._make_temp_repo(tmp)
            engine = UIStudioEngine(root=root)
            engine.backup_dir = root / 'backups'

            state = engine.get_state()
            self.assertIn('header-extra', state['html_slots'])
            self.assertIn('profile-extra', state['html_slots'])
            self.assertIn('footer-extra', state['html_slots'])

            snippet = '<div class="sys-quote-box"><div class="quote-text">測試公告</div></div>'
            slots = dict(state['html_slots'])
            slots['profile-extra'] = snippet
            res = engine.save({'html_slots': slots, 'minify': False})
            self.assertTrue(res['saved'])
            self.assertIn('測試公告', (root / 'index_local.html').read_text(encoding='utf-8'))
            self.assertEqual(res['state']['html_slots']['profile-extra'], snippet)

            # Dangerous script / inline handler must be rejected
            bad_slots = dict(slots)
            bad_slots['header-extra'] = '<button onclick="alert(1)">bad</button>'
            with self.assertRaises(ValueError):
                engine.preview_diff({'html_slots': bad_slots})

            # Restore brings slot back to empty
            restored = engine.restore(res['backup'], minify=False)
            self.assertEqual(restored['state']['html_slots']['profile-extra'], '')

    def test_user_guide_api_returns_markdown(self):
        engine = UIStudioEngine(root=sc.ROOT_DIR)
        guide = engine.get_guide()
        self.assertEqual(guide['filename'], 'guide/ui_studio_guide.md')
        self.assertIn('Ctrl + Z', guide['markdown'])
        names = [g['name'] for g in guide['guides']]
        self.assertIn('theme_and_color_guide.md', names)
        self.assertIn('debug_testing_guide.md', names)
        self.assertIn('build_verification_checklist.md', names)

        g2 = engine.get_guide('debug_testing_guide.md')
        self.assertEqual(g2['filename'], 'guide/debug_testing_guide.md')
        with self.assertRaises(ValueError):
            engine.get_guide('../README.md')


class GlobalSvgsTests(unittest.TestCase):
    def test_svgs_json_loads_and_contains_niconico(self):
        svgs = sc.load_svgs()
        self.assertIsInstance(svgs, dict)
        self.assertIn('socialNiconico', svgs)
        self.assertIn('polygon', svgs['socialNiconico'])
        self.assertIn('circle', svgs['socialNiconico'])

    def test_social_link_icon_validation_catches_typos_and_accepts_niconico(self):
        cfg = deepcopy(sc.CONFIG)
        cfg['social_links'].append({'name': 'Niconico', 'url': 'https://www.nicovideo.jp/', 'icon': 'socialNiconico'})
        sc.validate_config(cfg)

        bad_cfg = deepcopy(sc.CONFIG)
        bad_cfg['social_links'].append({'name': 'Typo', 'url': 'https://example.com', 'icon': 'socialNicoTypo'})
        with self.assertRaisesRegex(ValueError, 'Unknown social icon key'):
            sc.validate_config(bad_cfg)

    def test_ui_studio_saves_and_restores_svgs_json_and_main_js(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'tools' / 'config').mkdir(parents=True)
            (root / 'tools' / '.cache').mkdir(parents=True)
            shutil.copyfile(sc.CONFIG_PATH, root / 'tools' / 'config' / 'site_config.json')
            shutil.copyfile(sc.SVGS_PATH, root / 'tools' / 'config' / 'svgs.json')
            for name in ('main.js', 'style.css', 'index_local.html'):
                shutil.copyfile(sc.ROOT_DIR / name, root / name)

            engine = UIStudioEngine(root=root)
            engine.backup_dir = root / 'backups'
            state = engine.get_state()
            self.assertIn('socialNiconico', state['svgs'])

            new_svgs = deepcopy(state['svgs'])
            new_svgs['customTestIcon'] = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5"/></svg>'
            res = engine.save({'svgs': new_svgs, 'minify': False})
            self.assertTrue(res['saved'])
            self.assertIn('customTestIcon', (root / 'tools' / 'config' / 'svgs.json').read_text(encoding='utf-8'))
            self.assertIn('customTestIcon', (root / 'main.js').read_text(encoding='utf-8'))

            restored = engine.restore(res['backup'], minify=False)
            self.assertNotIn('customTestIcon', restored['state']['svgs'])
            self.assertNotIn('customTestIcon', (root / 'main.js').read_text(encoding='utf-8'))


    def test_ui_studio_save_syncs_modular_src_js_and_bundle(self):
        from tools.build.bundle_frontend import bundle_js
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'tools' / 'config').mkdir(parents=True)
            (root / 'tools' / '.cache').mkdir(parents=True)
            shutil.copytree(sc.ROOT_DIR / 'src', root / 'src')
            shutil.copyfile(sc.CONFIG_PATH, root / 'tools' / 'config' / 'site_config.json')
            shutil.copyfile(sc.SVGS_PATH, root / 'tools' / 'config' / 'svgs.json')
            for name in ('main.js', 'style.css', 'index_local.html'):
                shutil.copyfile(sc.ROOT_DIR / name, root / name)

            engine = UIStudioEngine(root=root)
            engine.backup_dir = root / 'backups'
            new_svgs = deepcopy(engine.get_state()['svgs'])
            new_svgs['syncCheckIcon'] = '<svg viewBox="0 0 16 16"><rect width="10" height="10"/></svg>'
            res = engine.save({'svgs': new_svgs, 'minify': False})
            self.assertTrue(res['saved'])
            self.assertIn('syncCheckIcon', (root / 'src' / 'js' / '01_config.js').read_text(encoding='utf-8'))
            self.assertIn('syncCheckIcon', (root / 'main.js').read_text(encoding='utf-8'))
            # Must remain byte-identical with assembled src/js/*.js
            self.assertFalse(bundle_js(root, check=True))


class ToolsHubLauncherTests(unittest.TestCase):
    def test_launcher_status_lists_all_tools_and_tasks(self):
        from tools.launcher import LauncherManager
        mgr = LauncherManager(root=sc.ROOT_DIR)
        st = mgr.get_status()
        tool_ids = [t['id'] for t in st['tools']]
        self.assertEqual(tool_ids, ['content_studio', 'ui_studio', 'tracker', 'config_editor', 'site_preview'])
        self.assertIsInstance(st.get('azu_workflows_available'), bool)
        bridge_ids = set()
        for t in st['tools']:
            expected_req = t['id'] in bridge_ids
            self.assertEqual(t.get('requires_workflows'), expected_req)
            self.assertEqual(t.get('workflows_missing'), expected_req and not st['azu_workflows_available'])
        task_ids = [t['id'] for t in st['tasks']]
        self.assertIn('site_config', task_ids)
        self.assertIn('build', task_ids)


    def test_shared_lookup_terms_and_markdown_url_escaping(self):
        import subprocess, shutil
        from tools.common.paths import folder_lookup_terms, normalize_lookup_text
        from tools.tracker import tracker_web
        self.assertEqual(normalize_lookup_text('  ＡＢＣ '), 'abc')
        sample = '[01_demo] My Project'
        expected = folder_lookup_terms(sample)
        self.assertEqual(tracker_web.aliases(sample), expected)
        self.assertIn('1', expected)
        self.assertIn('demo', expected)
        node_bin = shutil.which('node')
        if node_bin:
            md_src = (sc.ROOT_DIR / 'tools' / 'common' / 'assets' / 'markdown.js').read_text(encoding='utf-8')
            script = (
                'global.window = global; ' + md_src +
                "\nconsole.log(global.azuRenderMarkdown('[q](https://example.com/?a=1&b=2)').html);" +
                "\nconsole.log(global.azuRenderMarkdown('[x](https://example.com/\"on=1)').html);"
            )
            out = subprocess.check_output([node_bin, '-e', script], text=True).strip().splitlines()
            self.assertIn('href="https://example.com/?a=1&amp;b=2"', out[0])
            self.assertNotIn('&amp;amp;', out[0])
            self.assertIn('&quot;', out[1])

    def test_render_release_homepage_scopes_comment_stripping(self):
        import os
        import generate_projects as gp
        sample_html = (
            '<html><head><style>/* css cmt */ body{color:red}</style>'
            '<script>\n// js cmt\n/* block */\nconst x = 1;\n</script></head>'
            '<body><!-- html cmt --><span id="sys-version">old</span>'
            '<p>keep /* literal */ text</p>\n// keep body line</body></html>'
        )
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / 'index_local.html').write_text(sample_html, encoding='utf-8')
            prev = os.getcwd()
            try:
                os.chdir(tmp)
                out = gp.render_release_homepage('U9.9.9')
            finally:
                os.chdir(prev)
        self.assertIn('<span id="sys-version">U9.9.9</span>', out)
        self.assertNotIn('css cmt', out)
        self.assertNotIn('js cmt', out)
        self.assertNotIn('/* block */', out)
        self.assertNotIn('html cmt', out)
        self.assertIn('keep /* literal */ text', out)
        self.assertIn('// keep body line', out)


    def test_frontend_url_retry_safety_and_media_builder(self):
        import shutil, subprocess
        node_bin = shutil.which('node')
        if not node_bin:
            self.skipTest('node not available')
        node_script = r'''
const fs = require('fs');
global.window = global;
const cu = fs.readFileSync('src/js/02_core_utils.js', 'utf8');
const mEsc = cu.match(/window\.escapeHtml = function[\s\S]*?^\};/m);
const mRetry = cu.match(/window\.withRetryParam = function[\s\S]*?^\};/m);
const mSafe = cu.match(/window\.isSafeHref = function[\s\S]*?^\};/m);
eval([mEsc[0], mRetry[0], mSafe[0]].join('\n'));

const u1 = global.withRetryParam('demo.mp4?retry=1&foo=bar#t=10');
if (!u1.startsWith('demo.mp4?foo=bar&retry=') || !u1.endsWith('#t=10')) {
  throw new Error('bad hash retry: ' + u1);
}
const u2 = global.withRetryParam('a.pdf#page=2', 'r.v');
if (!u2.includes('?r.v=') || !u2.endsWith('#page=2')) {
  throw new Error('bad meta param: ' + u2);
}
if (global.isSafeHref('javascript:alert(1)')) throw new Error('js scheme allowed');
if (global.isSafeHref('  JaVa\nScRiPt:alert(1)')) throw new Error('obfuscated js allowed');
if (global.isSafeHref('vbscript:msgbox(1)')) throw new Error('vbs scheme allowed');
if (global.isSafeHref('data:text/html,hi')) throw new Error('data scheme allowed');
if (!global.isSafeHref('https://example.com/?a=1') || !global.isSafeHref('?p=demo') || !global.isSafeHref('#sec') || !global.isSafeHref('./a/b.pdf')) {
  throw new Error('safe url rejected');
}

const me = fs.readFileSync('src/js/05_media_engines.js', 'utf8');
const mBuild = me.match(/window\.buildMediaElementHtml = function[\s\S]*?^\};/m);
const mReload = me.match(/window\.reloadMediaContainer = function[\s\S]*?^\};/m);
eval([mBuild[0], mReload[0]].join('\n'));

const tag = global.buildMediaElementHtml({
  src: 'a\'b".mp4',
  ext: 'mp4"',
  isVideo: true,
  poster: 'p.webp',
  aspectStyle: 'aspect-ratio: 16/9;',
});
if (!tag.includes('&#39;') || !tag.includes('&quot;') || !tag.includes('type="video/mp4"') || !tag.includes('poster="p.webp"')) {
  throw new Error('bad media tag: ' + tag);
}
let retried = false;
global.retryMedia = () => { retried = true; };
const fakeBtn = { closest: () => ({ querySelector: s => s === '.media-error-fallback' ? { dataset: {} } : null }) };
global.reloadMediaContainer(fakeBtn);
if (!retried) throw new Error('reloadMediaContainer did not fall back to retryMedia');

const mt = fs.readFileSync('src/js/06_markdown_tabs.js', 'utf8');
const mLink = mt.match(/renderer\.link = function[\s\S]*?^\};/m);
const renderer = {};
const GLOBAL_SVGS = { extLinkSm: '<svg/>' };
eval(mLink[0]);
const badLink = renderer.link({ href: 'javascript:alert(1)', title: '', text: 'click' });
if (badLink.includes('href=')) throw new Error('unsafe scheme kept href: ' + badLink);
const spaLink = renderer.link({ href: '?p=a\'b\\c', title: 't"1', text: 'go' });
if (!spaLink.includes("this.getAttribute('href')") || !spaLink.includes('&quot;')) {
  throw new Error('bad spa link: ' + spaLink);
}
'''
        subprocess.run([node_bin, '-e', node_script], cwd=str(sc.ROOT_DIR), check=True)


    def test_build_flow_ci_webp_report_and_mode_merging(self):
        import json, os
        from unittest import mock
        import generate_projects as gp
        from tools.build import media_pipeline as mp
        from tools.media import convert_webp as cw

        with tempfile.TemporaryDirectory() as tmp:
            empty_dir = Path(tmp) / 'empty_projects'
            empty_dir.mkdir()
            rep = cw.convert_to_webp_with_protection(directory=str(empty_dir), auto_mode=False)
            self.assertEqual(rep, {'converted': 0, 'updated': 0, 'skipped': 0, 'ignored': 0, 'errors': 0})
            self.assertFalse(mp.has_webp_changes(rep))
            self.assertTrue(mp.has_webp_changes({'converted': 1, 'updated': 0, 'errors': 0}))
            with mock.patch.object(mp, 'convert_to_webp_with_protection', return_value={'converted': 0, 'updated': 0, 'errors': 2}):
                with self.assertRaises(RuntimeError):
                    mp.convert_project_images(True)

            # Bridge error without counts must surface errors=1 instead of silent 0
            fake_wf = mock.MagicMock()
            fake_wf.convert_directory.return_value = {'ok': False, 'error': 'missing folder'}
            with mock.patch.object(cw, '_wf_webp', return_value=fake_wf):
                err_rep = cw.convert_to_webp_with_protection(directory=str(empty_dir), auto_mode=False)
                self.assertEqual(err_rep['errors'], 1)

            # Offline fallback must apply EXIF orientation transpose just like azu-workflows
            if cw.HAS_PIL and cw.Image is not None:
                rot_jpg = empty_dir / 'rot.jpg'
                im = cw.Image.new('RGB', (40, 20), (10, 20, 30))
                ex = im.getexif()
                ex[274] = 6
                im.save(rot_jpg, 'JPEG', exif=ex.tobytes())
                with mock.patch.object(cw, '_wf_webp', return_value=None):
                    st, _, wp, err = cw._convert_single_worker(str(rot_jpg), True, 85, (1920, 1920), 1.0)
                    self.assertEqual(st, 'CONVERTED', err)
                    with cw.Image.open(wp) as out_im:
                        self.assertEqual(out_im.size, (20, 40))
                    th = empty_dir / 'rot_thumb.webp'
                    self.assertTrue(cw.generate_cover_thumbnail(str(rot_jpg), str(th), max_width=20))
                    with cw.Image.open(th) as th_im:
                        self.assertEqual(th_im.size, (20, 40))

                # Offline fallback & webp_manifest must both protect sub_ori/ dirs and skip .azu-backups/
                from tools.media import webp_manifest as wm
                sub_ori = empty_dir / 'sub_ori'
                sub_ori.mkdir()
                (empty_dir / '.azu-backups').mkdir()
                cw.Image.new('RGB', (16, 16), (1, 2, 3)).save(sub_ori / 'protected.png', 'PNG')
                cw.Image.new('RGB', (16, 16), (4, 5, 6)).save(empty_dir / '.azu-backups' / 'bk.png', 'PNG')
                with mock.patch.object(cw, '_wf_webp', return_value=None):
                    fb_rep = cw.convert_to_webp_with_protection(directory=str(empty_dir), auto_mode=False)
                    self.assertGreaterEqual(fb_rep['ignored'], 1)
                    self.assertFalse((sub_ori / 'protected.webp').exists())
                    self.assertFalse((empty_dir / '.azu-backups' / 'bk.webp').exists())
                wm_rep = wm.convert_local_webp(
                    directory=str(empty_dir),
                    manifest_path=str(empty_dir / 'manifest.json'),
                )
                self.assertEqual(wm_rep['ignored'], 1)
                self.assertFalse((sub_ori / 'protected.webp').exists())
                self.assertFalse((empty_dir / '.azu-backups' / 'bk.webp').exists())

        force_all, merged = gp.resolve_build_mode_flags('force', {'skip_github': True, 'skip_minify': False})
        self.assertTrue(force_all)
        self.assertTrue(merged['skip_github'])
        self.assertFalse(merged['skip_minify'])
        force_fast, merged_fast = gp.resolve_build_mode_flags('fast', {'skip_github': False, 'skip_minify': False})
        self.assertFalse(force_fast)
        self.assertTrue(merged_fast['skip_github'] and merged_fast['skip_minify'])

        with tempfile.TemporaryDirectory() as tmp:
            prev = os.getcwd()
            try:
                os.chdir(tmp)
                gp.generate_projects_json()
                out = json.loads((Path(tmp) / 'all_projects.json').read_text(encoding='utf-8'))
                self.assertEqual(out, {'categories': [], 'projects': []})
            finally:
                os.chdir(prev)


    def test_pruned_walk_skips_backup_dirs_and_bridge_isolation(self):
        import os, sys
        from unittest import mock
        from tools.build import bundle_frontend as bf, update_paths as up
        from tools.common import version_bridge as vb

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bk = root / 'backups'
            bk.mkdir()
            bk_md = bk / 'note.md'
            bk_md.write_text('![img](./a.png)', encoding='utf-8')
            live_md = root / 'index.md'
            live_md.write_text('![img](./a.png)', encoding='utf-8')
            (root / 'a.webp').write_bytes(b'RIFF')
            up.update_extensions_to_webp(str(root))
            self.assertEqual(bk_md.read_text(encoding='utf-8'), '![img](./a.png)')
            self.assertEqual(live_md.read_text(encoding='utf-8'), '![img](./a.webp)')

            # Isolated bridge loading must not leave wf_tools in sys.path
            wf = root / 'wf'
            (wf / 'scripts' / 'version_log_studio').mkdir(parents=True)
            (wf / 'scripts' / 'version_log_studio' / 'version_engine.py').write_text('X = 1\n', encoding='utf-8')
            (wf / 'tools').mkdir(parents=True)
            (wf / 'tools' / 'demo_bridge_mod.py').write_text('VALUE = 42\n', encoding='utf-8')
            prev_env = os.environ.get('AZU_WORKFLOWS_DIR')
            os.environ['AZU_WORKFLOWS_DIR'] = str(wf)
            try:
                vb.clear_bridge_cache()
                mod = vb.load_azu_workflows_tool(sc.ROOT_DIR, 'demo_bridge_mod')
                self.assertIsNotNone(mod)
                self.assertEqual(mod.VALUE, 42)
                self.assertNotIn(str(wf / 'tools'), sys.path)
                vb.clear_bridge_cache()
                self.assertFalse(vb._ENGINE_PROBED)
            finally:
                if prev_env is None:
                    os.environ.pop('AZU_WORKFLOWS_DIR', None)
                else:
                    os.environ['AZU_WORKFLOWS_DIR'] = prev_env
                vb.clear_bridge_cache()

            # bundle_frontend.assemble_js checks hasattr(wf, 'assemble_js') safely
            stub_wf = type('_Stub', (), {'has_js_modules': staticmethod(lambda *a, **kw: True)})()
            with mock.patch.object(bf, '_wf_bf', return_value=stub_wf):
                assembled = bf.assemble_js(sc.ROOT_DIR)
                self.assertIn('const CONFIG', assembled)

    def test_persistent_file_hash_and_detail_memo_invalidation(self):
        import json
        import generate_projects as gp
        from tools.common.build_cache import atomic_write

        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'detail.json'
            atomic_write(p, json.dumps({'title': 'v1', 'tags': ['A']}), gp._FILE_HASH_MEMO)
            d1 = gp.load_detail_json(str(p))
            d1['tags'].append('MUTATED')
            d2 = gp.load_detail_json(str(p))
            self.assertEqual(d2['tags'], ['A'])
            h1 = gp.get_file_hash(str(p))
            h1_v = gp.get_file_hash(str(p), 'v2')
            self.assertEqual(len(h1), 16)
            self.assertNotEqual(h1, h1_v)
            atomic_write(p, json.dumps({'title': 'v2', 'tags': ['B']}), gp._FILE_HASH_MEMO)
            h2 = gp.get_file_hash(str(p))
            self.assertNotEqual(h1, h2)


    def test_thread_safe_hash_cache_engine_isolation_and_pruned_walk(self):
        import json, os, sys
        from concurrent.futures import ThreadPoolExecutor
        import generate_projects as gp
        from tools.common import build_cache as bc, version_bridge as vb

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            files = []
            for i in range(12):
                f = root / f'f{i}.bin'
                f.write_bytes(f'payload-{i}'.encode())
                files.append(f)
            with ThreadPoolExecutor(max_workers=8) as pool:
                res1 = list(pool.map(bc.file_hash, files))
                res2 = list(pool.map(bc.file_hash, files))
            self.assertEqual(res1, res2)

            # load_cache_json must not populate _DETAIL_JSON_MEMO
            gp._DETAIL_JSON_MEMO.clear()
            cj = root / 'meta.json'
            cj.write_text('{"k": 1}', encoding='utf-8')
            self.assertEqual(gp.load_cache_json(str(cj)), {'k': 1})
            self.assertEqual(len(gp._DETAIL_JSON_MEMO), 0)

            # Main-loop walk skips backups/ inside categories & articles
            proj = root / 'projects' / '01_cat' / '01_p'
            (proj / 'articles' / '01_a').mkdir(parents=True)
            (proj / 'articles' / 'backups' / '99_old').mkdir(parents=True)
            (root / 'projects' / '01_cat' / 'backups' / '99_old_p').mkdir(parents=True)
            (root / 'projects' / '01_cat' / 'detail.json').write_text('{"title":"Cat"}', encoding='utf-8')
            (proj / 'detail.json').write_text('{"title":"P1"}', encoding='utf-8')
            (proj / 'articles' / '01_a' / 'detail.json').write_text('{"title":"A1"}', encoding='utf-8')
            (proj / 'articles' / '01_a' / 'index.md').write_text('# hi', encoding='utf-8')
            (proj / 'articles' / 'backups' / '99_old' / 'detail.json').write_text('{"title":"BAD_A"}', encoding='utf-8')
            (root / 'projects' / '01_cat' / 'backups' / '99_old_p' / 'detail.json').write_text('{"title":"BAD_P"}', encoding='utf-8')
            prev = os.getcwd()
            try:
                os.chdir(root)
                gp.generate_projects_json()
                data = json.loads((root / 'all_projects.json').read_text(encoding='utf-8'))
            finally:
                os.chdir(prev)
            self.assertEqual([p['title'] for p in data['projects']], ['P1'])
            self.assertEqual([a['title'] for a in data['projects'][0].get('articles', [])], ['A1'])

            # _get_engine_module must not leave wf root in sys.path
            wf = root / 'wf_eng'
            (wf / 'scripts' / 'version_log_studio').mkdir(parents=True)
            (wf / 'scripts' / 'version_log_studio' / 'version_engine.py').write_text('ENG = 7\n', encoding='utf-8')
            prev_env = os.environ.get('AZU_WORKFLOWS_DIR')
            os.environ['AZU_WORKFLOWS_DIR'] = str(wf)
            try:
                vb.clear_bridge_cache()
                eng = vb._get_engine_module(sc.ROOT_DIR)
                self.assertIsNotNone(eng)
                self.assertEqual(eng.ENG, 7)
                self.assertNotIn(str(wf), sys.path)
            finally:
                if prev_env is None:
                    os.environ.pop('AZU_WORKFLOWS_DIR', None)
                else:
                    os.environ['AZU_WORKFLOWS_DIR'] = prev_env
                vb.clear_bridge_cache()


if __name__ == '__main__':
    unittest.main()
