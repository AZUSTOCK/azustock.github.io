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


if __name__ == '__main__':
    unittest.main()
