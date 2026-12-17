import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tools.build import github_sync
from tools.build.debug_overrides import read_local_debug_state
from tools.deployment import prepare_public_site as pps
from tools.media.webp_manifest import read_manifest, write_manifest

REPO_ROOT = Path(__file__).resolve().parents[2]


class BuildAndMediaPipelineTests(unittest.TestCase):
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

    def test_parallel_stage_and_inventory_preserve_isolation_and_order(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td) / 'src_site'
            root.mkdir()
            for i in range(24):
                sub = root / 'api' / f'item_{i:02d}.json'
                sub.parent.mkdir(parents=True, exist_ok=True)
                sub.write_text(f'{{"id": {i}}}', encoding='utf-8')
            stage = root / '.gh-pages-temp'
            pps.prepare_public_site(root, stage_dir=stage)

            (stage / 'api' / 'item_00.json').write_text('{"mutated": true}', encoding='utf-8')
            self.assertEqual((root / 'api' / 'item_00.json').read_text(encoding='utf-8'), '{"id": 0}')

            inv = pps.generate_inventory(stage)
            self.assertEqual(inv['total_files'], 24)
            paths = [f['path'] for f in inv['files']]
            self.assertEqual(paths, sorted(paths))
            self.assertTrue(all(len(f['sha256']) == 64 for f in inv['files']))

    def test_prefetch_github_repos_dedupes_and_respects_skip(self):
        github_sync.clear_github_cache()
        calls = []

        def fake_get(endpoint, *, raw=False, allow_404=False, cout_obj=None):
            calls.append(endpoint)
            return {'ok': True}

        items = [
            {'github': {'repo': 'AZUSTOCK/repo-a'}},
            {'link': 'https://github.com/AZUSTOCK/repo-b'},
            {'link': 'https://github.com/AZUSTOCK/repo-a'},
        ]
        try:
            github_sync.set_skip_github_sync(True)
            with mock.patch.object(github_sync, '_github_api_get', side_effect=fake_get):
                self.assertEqual(github_sync.prefetch_github_repos(items), 0)
                self.assertEqual(calls, [])

            github_sync.set_skip_github_sync(False)
            with mock.patch.object(github_sync, '_github_api_get', side_effect=fake_get):
                count = github_sync.prefetch_github_repos(items)
                self.assertEqual(count, 2)
                self.assertEqual(len(calls), 4)
                self.assertIn('/repos/AZUSTOCK/repo-a', calls)
                self.assertIn('/repos/AZUSTOCK/repo-b/releases/latest', calls)
        finally:
            github_sync.set_skip_github_sync(False)
            github_sync.clear_github_cache()


    def test_is_ori_stem_consistency(self):
        from tools.common.paths import is_ori_stem
        for positive in ('photo_ori', '_ori_photo', '_ori', 'photo_ori_2', 'photo_ori2', 'photo_ori-v1', 'PHOTO_ORI'):
            self.assertTrue(is_ori_stem(positive), msg=positive)
        for negative in ('photo_origin', 'photo_original', 'origin', 'ori_photo', 'cover'):
            self.assertFalse(is_ori_stem(negative), msg=negative)

    def test_update_paths_skips_code_external_assets_and_ori(self):
        from tools.build.update_paths import rewrite_json_image_paths, rewrite_markdown_image_paths

        md_in = (
            "![local](./pic.png)\n"
            "![upper](sub/IMG.JPG \"cap\")\n"
            "![video](clip.mp4#poster=frame.jpeg)\n"
            "![full](a.png#full=b.jpg&w=10&h=20)\n"
            "![ext](https://example.com/keep.png)\n"
            "![asset](/assets/og.png)\n"
            "![ori](_ori_secret.png)\n"
            "![ori2](photo_ori.jpg)\n"
            "![origin](photo_origin.png)\n"
            '<img src="./h.png" data-full="d.jpeg">\n'
            "`inline.png`\n"
            "```md\n![code](inside.png)\n```\n"
            "純文字提到 .png 不應被改寫。\n"
        )
        md_out = rewrite_markdown_image_paths(md_in)
        self.assertIn("![local](./pic.webp)", md_out)
        self.assertIn('![upper](sub/IMG.webp "cap")', md_out)
        self.assertIn("![video](clip.mp4#poster=frame.webp)", md_out)
        self.assertIn("![full](a.webp#full=b.webp&w=10&h=20)", md_out)
        self.assertIn("![ext](https://example.com/keep.png)", md_out)
        self.assertIn("![asset](/assets/og.png)", md_out)
        self.assertIn("![ori](_ori_secret.png)", md_out)
        self.assertIn("![ori2](photo_ori.jpg)", md_out)
        self.assertIn("![origin](photo_origin.webp)", md_out)
        self.assertIn('<img src="./h.webp" data-full="d.webp">', md_out)
        self.assertIn("`inline.png`", md_out)
        self.assertIn("![code](inside.png)", md_out)
        self.assertIn("純文字提到 .png 不應被改寫。", md_out)

        js_in = (
            '{\n'
            '  "cover": "cover.png",\n'
            '  "sub": "./dir/my photo.JPG?v=1",\n'
            '  "link": "https://example.com/banner.png",\n'
            '  "asset": "assets/og.png",\n'
            '  "raw": "_ori_master.png",\n'
            '  "origin": "photo_origin.jpeg",\n'
            '  "description": "支援 .png 格式",\n'
            '  "key.png": "keep_key"\n'
            '}\n'
        )
        js_out = rewrite_json_image_paths(js_in)
        self.assertIn('"cover": "cover.webp"', js_out)
        self.assertIn('"sub": "./dir/my photo.webp?v=1"', js_out)
        self.assertIn('"link": "https://example.com/banner.png"', js_out)
        self.assertIn('"asset": "assets/og.png"', js_out)
        self.assertIn('"raw": "_ori_master.png"', js_out)
        self.assertIn('"origin": "photo_origin.webp"', js_out)
        self.assertIn('"description": "支援 .png 格式"', js_out)
        self.assertIn('"key.png": "keep_key"', js_out)


    def test_track_keys_mask_allows_single_line_triple_backticks(self):
        from tools.tracker.track_keys import mask_markdown_code
        md = "```inline code```\n++[KEY:demo#1]++\n```md\n++[KEY:ignored#2]++\n```\n++[KEY:after#3]++\n"
        masked = mask_markdown_code(md)
        self.assertIn("++[KEY:demo#1]++", masked)
        self.assertNotIn("++[KEY:ignored#2]++", masked)
        self.assertIn("++[KEY:after#3]++", masked)

    def test_generate_projects_missing_cover_warns_without_crashing(self):
        import generate_projects as gp
        import json as _json
        with tempfile.TemporaryDirectory() as tmp:
            troot = Path(tmp)
            art = troot / 'projects' / '01_cat' / '01_proj' / 'articles' / '01_art'
            art.mkdir(parents=True)
            (troot / 'projects' / '01_cat' / 'detail.json').write_text('{"title":"Cat"}', encoding='utf-8')
            (troot / 'projects' / '01_cat' / '01_proj' / 'detail.json').write_text(
                _json.dumps({"title": "Proj", "cover": "missing_proj.webp"}), encoding='utf-8'
            )
            (art / 'detail.json').write_text(
                _json.dumps({"title": "Art", "cover": "missing_art.webp"}), encoding='utf-8'
            )
            (art / 'index.md').write_text("# Hello\n", encoding='utf-8')
            old_cwd = Path.cwd()
            try:
                import os as _os
                from unittest.mock import patch as _patch
                _os.chdir(troot)
                gp.set_skip_github_sync(True)
                with _patch.object(gp.cout, 'warn') as mock_warn:
                    gp.generate_projects_json()
                warn_msgs = [str(call.args[0]) for call in mock_warn.call_args_list if call.args]
                self.assertTrue(any('missing_proj.webp' in m for m in warn_msgs))
                self.assertTrue(any('missing_art.webp' in m for m in warn_msgs))
                db = _json.loads((troot / 'all_projects.json').read_text(encoding='utf-8'))
                proj = db['projects'][0]
                self.assertNotIn('cover_image', proj)
                self.assertNotIn('cover_image', proj['articles'][0])
            finally:
                _os.chdir(old_cwd)
                gp.set_skip_github_sync(False)


    def test_shared_markdown_code_and_folder_helpers(self):
        from tools.common.markdown_code import mask_markdown_code, strip_markdown_code
        from tools.common.paths import parse_folder_id, parse_folder_meta
        from tools.tracker import tracker_common as tc

        sample = "```inline```\nreal\n<!-- hidden -->\n```py\nx = 1\n```\n`span` end\n"
        masked = mask_markdown_code(sample)
        self.assertEqual(len(masked), len(sample))
        self.assertIn("real", masked)
        self.assertNotIn("x = 1", masked)
        self.assertNotIn("span", masked)

        stripped = strip_markdown_code(sample)
        self.assertIn("real", stripped)
        self.assertNotIn("hidden", stripped)
        self.assertNotIn("x = 1", stripped)
        self.assertNotIn("span", stripped)

        self.assertEqual(parse_folder_meta("02_mind"), (2, "mind"))
        self.assertEqual(parse_folder_meta("-1_pin"), (-1, "pin"))
        self.assertEqual(parse_folder_meta("plain"), (999, "plain"))
        self.assertEqual(parse_folder_id("02_mind"), "mind")

        prev_color = tc.USE_COLOR
        try:
            tc.USE_COLOR = False
            self.assertEqual(tc.styled("hi\x07", "green"), "hi")
            tc.USE_COLOR = True
            self.assertEqual(tc.styled("hi\x07", "green"), "\033[32mhi\033[0m")
        finally:
            tc.USE_COLOR = prev_color


    def test_stage3_merge_tags_escaped_backticks_and_css_braces(self):
        from tools.common.markdown_code import mask_markdown_code, strip_markdown_code
        from tools.ui_studio.ui_studio import _check_balanced_braces

        # _merge_tags deduplicates date-suffixed remote status tags against local prefix
        merged = github_sync._merge_tags(["NEW:2026-11-01", "OC"], ["NEW:2026-12-01", "DEV"])
        self.assertEqual(merged, ["NEW:2026-11-01", "OC", "DEV"])

        # Escaped backticks are not treated as inline code spans
        text = r"keep \`not code\` and `real code` end"
        masked = mask_markdown_code(text)
        self.assertIn("not code", masked)
        self.assertNotIn("real code", masked)
        self.assertEqual(len(masked), len(text))
        stripped = strip_markdown_code(text)
        self.assertIn("not code", stripped)
        self.assertNotIn("real code", stripped)

        # CSS brace checker ignores comments and quoted strings
        _check_balanced_braces('/* { unclosed in comment */ .a::before { content: "{"; }')
        with self.assertRaises(ValueError):
            _check_balanced_braces('.a { color: red;')



    def test_github_sync_auto_updates_updated_and_clamps_new_date(self):
        from tools.build.expiration_check import check_expiration_reminders
        from unittest import mock as _mock

        def make_fake_get(release_date, tag_name="v1.2.3"):
            def _fake(endpoint, *, raw=False, allow_404=False, cout_obj=None):
                if endpoint.endswith("/releases/latest"):
                    return {"tag_name": tag_name, "published_at": f"{release_date}T08:00:00Z"}
                return {}
            return _fake

        github_sync.clear_github_cache()
        github_sync.set_skip_github_sync(False)
        try:
            # 1. Default sync refreshes version, date, updated, and clamps later local `new` down to GitHub date
            with _mock.patch.object(github_sync, '_github_api_get', side_effect=make_fake_get("2026-12-01", "V0.0.1")):
                merged, synced = github_sync.sync_github_metadata(
                    {"title": "azucout", "github": "AZUSTOCK/azucout", "new": "2026-12-04", "updated": "2026-12-04"},
                    "專案 05_azucout",
                )
            self.assertEqual(merged["version"], "V0.0.1")
            self.assertEqual(merged["date"], "2026-12-01")
            self.assertEqual(merged["updated"], "2026-12-01")
            self.assertEqual(merged["new"], "2026-12-01")
            self.assertEqual(synced.get("updated"), "2026-12-01")
            self.assertEqual(synced.get("new"), "2026-12-01")

            # 2. Newer GitHub release refreshes `updated` without extending earlier local `new`
            github_sync.clear_github_cache()
            with _mock.patch.object(github_sync, '_github_api_get', side_effect=make_fake_get("2026-12-11", "U0.0.5")):
                merged2, synced2 = github_sync.sync_github_metadata(
                    {"title": "azu-workflows", "github": "AZUSTOCK/azu-workflows", "new": "2026-12-04", "updated": "2026-12-04"},
                    "專案 06_azu-workflows",
                )
            self.assertEqual(merged2["date"], "2026-12-11")
            self.assertEqual(merged2["updated"], "2026-12-11")
            self.assertEqual(merged2["new"], "2026-12-04")
            self.assertNotIn("new", synced2)

            # 3. Project without `new` gets `updated` automatically, never invents `new`
            github_sync.clear_github_cache()
            with _mock.patch.object(github_sync, '_github_api_get', side_effect=make_fake_get("2026-06-08", "v0.0.4.1")):
                merged3, synced3 = github_sync.sync_github_metadata(
                    {"title": "azubar", "github": "AZUSTOCK/azubar"},
                    "專案 01_azubar",
                )
            self.assertEqual(merged3["updated"], "2026-06-08")
            self.assertNotIn("new", merged3)

            # 4. Expiration reminders ignore GitHub-synced `updated` while still reporting expired `new`
            collected = []
            fake_cout = _mock.Mock()
            fake_cout.collect_reminder.side_effect = lambda cat, msg, **kw: collected.append((cat, msg))
            check_expiration_reminders(
                "azucout", "專案", merged, "projects/code/05_azucout/detail.json",
                days=14, cout_obj=fake_cout, ignore_keys=("updated",),
            )
            self.assertTrue(any("'new: 2026-12-01'" in msg for _, msg in collected))
            self.assertFalse(any("'updated:" in msg for _, msg in collected))
        finally:
            github_sync.clear_github_cache()



    def test_github_sync_writeback_local_only_and_idempotent(self):
        import json as _json
        import os as _os
        import tempfile as _tempfile
        from pathlib import Path as _Path
        from unittest import mock as _mock

        with _tempfile.TemporaryDirectory() as tmp:
            detail_path = _Path(tmp) / "detail.json"
            orig = {
                "title": "azucout",
                "github": "AZUSTOCK/azucout",
                "new": "2026-12-04",
                "updated": "2026-12-04",
            }
            detail_path.write_text(_json.dumps(orig, ensure_ascii=False, indent=2), encoding="utf-8")
            synced = {"version": "V0.0.1", "date": "2026-12-01", "updated": "2026-12-01", "new": "2026-12-01"}

            # Skipped in CI environment
            with _mock.patch.dict(_os.environ, {"GITHUB_ACTIONS": "true"}, clear=False):
                self.assertFalse(github_sync.writeback_github_sync_detail(str(detail_path), orig, synced))
            self.assertEqual(_json.loads(detail_path.read_text(encoding="utf-8")), orig)

            # Written locally when changed
            clean_env = {k: v for k, v in _os.environ.items() if k not in ("GITHUB_ACTIONS", "CI")}
            with _mock.patch.dict(_os.environ, clean_env, clear=True):
                self.assertTrue(github_sync.writeback_github_sync_detail(str(detail_path), orig, synced))
                saved = _json.loads(detail_path.read_text(encoding="utf-8"))
                self.assertEqual(saved["version"], "V0.0.1")
                self.assertEqual(saved["date"], "2026-12-01")
                self.assertEqual(saved["updated"], "2026-12-01")
                self.assertEqual(saved["new"], "2026-12-01")
                # Idempotent on second call with identical values
                self.assertFalse(github_sync.writeback_github_sync_detail(str(detail_path), saved, synced))

            # Verify generate_projects._sync_and_writeback_github_detail updates stats counters
            import generate_projects as gp
            gp.stats.clear()
            detail_path.write_text(_json.dumps(orig, ensure_ascii=False, indent=2), encoding="utf-8")
            with _mock.patch.dict(_os.environ, clean_env, clear=True), \
                 _mock.patch.object(gp, "sync_github_metadata", return_value=({**orig, **synced}, synced)):
                gp._sync_and_writeback_github_detail(str(detail_path), orig, "專案 05_azucout")
                gp._sync_and_writeback_github_detail(str(detail_path), {**orig, **synced}, "專案 05_azucout")
            self.assertEqual(gp.stats["gh_writeback_total"], 2)
            self.assertEqual(gp.stats["gh_writeback_updated"], 1)
            self.assertEqual(gp.stats["gh_writeback_skipped"], 1)


if __name__ == '__main__':
    unittest.main()
