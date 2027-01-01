import json
import tempfile
import unittest
from pathlib import Path

from tools.tracker import track_keys


def _write_json(path: Path, data: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


class TestTrackerReadKeys(unittest.TestCase):
    def test_parse_read_key_spec_and_extract_single_condition(self):
        self.assertEqual(
            track_keys.extract_single_condition("READ:story_a:ep01"),
            "READ:story_a:ep01",
        )
        self.assertEqual(
            track_keys.extract_single_condition("READ:story_a:ep01|SILENT"),
            "READ:story_a:ep01",
        )
        self.assertEqual(
            track_keys.extract_single_condition("READ:serial_a|5"),
            "READ:serial_a|5",
        )
        self.assertEqual(
            track_keys.extract_single_condition("READ:serial_a|5|SILENT"),
            "READ:serial_a|5",
        )
        self.assertEqual(
            track_keys.extract_single_condition("READ:done_a:*"),
            "READ:done_a:*",
        )
        self.assertEqual(
            track_keys.extract_single_condition("NORMAL_KEY|3"),
            "NORMAL_KEY",
        )

    def test_valid_read_keys_have_auto_sources_and_no_missing(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write_json(root / "01_cat/01_story/detail.json", {"id": "story", "title": "Story"})
            _write_json(root / "01_cat/01_story/articles/01_ep1/detail.json", {"id": "ep1", "title": "EP1"})
            _write_json(
                root / "01_cat/01_story/articles/02_ep2/detail.json",
                {"id": "ep2", "title": "EP2", "required_key": "READ:story:ep1"},
            )
            _write_json(
                root / "01_cat/02_bonus/detail.json",
                {"id": "bonus", "title": "Bonus", "required_key": "READ:story|2"},
            )
            _write_json(
                root / "01_cat/03_final/detail.json",
                {"id": "final", "title": "Final", "required_key": "READ:story:*|SILENT"},
            )

            graph = track_keys.build_key_graph(str(root))
            missing = [m["key"] for m in graph["diagnostics"]["missing_sources"]]
            self.assertEqual(missing, [])

    def test_missing_target_or_insufficient_count_is_flagged(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write_json(root / "01_cat/01_story/detail.json", {"id": "story", "title": "Story"})
            _write_json(root / "01_cat/01_story/articles/01_ep1/detail.json", {"id": "ep1", "title": "EP1"})
            _write_json(
                root / "01_cat/02_bad1/detail.json",
                {"id": "bad1", "title": "Bad1", "required_key": "READ:story:missing_ep"},
            )
            _write_json(
                root / "01_cat/03_bad2/detail.json",
                {"id": "bad2", "title": "Bad2", "required_key": "READ:story|5"},
            )

            graph = track_keys.build_key_graph(str(root))
            missing = {m["key"] for m in graph["diagnostics"]["missing_sources"]}
            self.assertIn("READ:story:missing_ep", missing)
            self.assertIn("READ:story|5", missing)

    def test_circular_read_key_deadlock_detected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write_json(root / "01_cat/01_story/detail.json", {"id": "story", "title": "Story"})
            _write_json(
                root / "01_cat/01_story/articles/01_a/detail.json",
                {"id": "a", "title": "A", "required_key": "READ:story:b"},
            )
            _write_json(
                root / "01_cat/01_story/articles/02_b/detail.json",
                {"id": "b", "title": "B", "required_key": "READ:story:a"},
            )

            graph = track_keys.build_key_graph(str(root))
            self.assertTrue(len(graph["diagnostics"]["unreachable_grants"]) >= 2)


    def test_group_scoped_read_keys_count_only_matching_group(self):
        self.assertEqual(track_keys.extract_single_condition("READ:diary@main|2|SILENT"), "READ:diary@main|2")
        self.assertEqual(track_keys.extract_single_condition("READ:diary@main:*"), "READ:diary@main:*")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            _write_json(root / "01_cat/01_diary/detail.json", {
                "id": "diary",
                "title": "Diary",
                "groups": {"main": {"title": "主線", "default": True}, "extra": {"title": "設定集"}},
            })
            _write_json(root / "01_cat/01_diary/articles/01_intro/detail.json", {"id": "intro", "title": "Intro", "group": "extra"})
            _write_json(root / "01_cat/01_diary/articles/02_ep1/detail.json", {"id": "ep1", "title": "EP1", "group": "main"})
            _write_json(root / "01_cat/02_ok/detail.json", {"id": "ok", "title": "OK", "required_key": "READ:diary@main|1"})
            _write_json(root / "01_cat/03_too_many/detail.json", {"id": "too_many", "title": "TooMany", "required_key": "READ:diary@main|2"})
            graph = track_keys.build_key_graph(str(root))
            missing = {m["key"] for m in graph["diagnostics"]["missing_sources"]}
            self.assertNotIn("READ:diary@main|1", missing)
            self.assertIn("READ:diary@main|2", missing)


if __name__ == "__main__":
    unittest.main()
