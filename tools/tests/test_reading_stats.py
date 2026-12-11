"""Unit tests for build-time reading stats and frontend ReadingProgress helpers."""
from __future__ import annotations

import contextlib
import io
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from tools.build.reading_stats import estimate_reading_stats, extract_readable_text

REPO_ROOT = Path(__file__).resolve().parents[2]


class ReadingStatsTests(unittest.TestCase):
    def test_empty_and_pure_image_gallery_return_zero(self):
        self.assertEqual(estimate_reading_stats(""), (0, 0))
        self.assertEqual(estimate_reading_stats(None), (0, 0))
        gallery = (
            "![立繪一](./char1.webp?h=800)\n"
            "![立繪二](./char2.webp \"說明\")\n"
            "++[KEY:SECRET_KEY]++\n"
            "<!-- 註解不應計入字數 -->\n"
            "```mermaid\ngraph TD\n  A --> B\n```\n"
            "https://azustock.com/some/long/path\n"
        )
        self.assertEqual(estimate_reading_stats(gallery), (0, 0))

    def test_strips_code_directives_html_tags_and_urls_keeps_link_labels(self):
        md = (
            ":::tabs\n"
            ":::tab 介紹\n"
            "# 標題\n"
            "這是 [站內連結](https://azustock.com/test/path) 與 `inline_code_here`。\n"
            "<span class=\"note\">補充</span> ++[NEW]++\n"
            "```python\n"
            "def hidden_code():\n"
            "    return 'should not count'\n"
            "```\n"
            ":::\n"
        )
        plain = extract_readable_text(md)
        self.assertNotIn("inline_code_here", plain)
        self.assertNotIn("hidden_code", plain)
        self.assertNotIn("https://azustock.com", plain)
        self.assertNotIn("NEW", plain)
        self.assertIn("站內連結", plain)
        self.assertIn("補充", plain)

        wc, mins = estimate_reading_stats(md)
        # 標題(2) + 這是(2) + 站內連結(4) + 與(1) + 補充(2) = 11 CJK chars
        self.assertEqual(wc, 11)
        self.assertEqual(mins, 1)

    def test_mixed_cjk_and_latin_rounding(self):
        cjk = "字" * 760  # 2.0 min at 380 cpm
        latin = " ".join(["word"] * 200)  # 1.0 min at 200 wpm
        wc, mins = estimate_reading_stats(f"{cjk}\n{latin}")
        self.assertEqual(wc, 960)
        self.assertEqual(mins, 3)

        # Half-up check: 570 CJK = 1.5 min -> 2 min
        self.assertEqual(estimate_reading_stats("文" * 570), (570, 2))
        # Hyphenated / version token counts as 1 word
        self.assertEqual(estimate_reading_stats("U1.7.7 site-config don't"), (3, 1))

    def test_highlight_body_html_entities_and_spaced_image_paths(self):
        # ++[TAG]body++ keeps body text without counting TAG/date
        self.assertEqual(estimate_reading_stats("++[NEW:2026-12-01]重要更新++"), (4, 1))
        # HTML entities unescaped before counting (amp / nbsp not counted)
        self.assertEqual(estimate_reading_stats("A &amp; B &nbsp; C"), (3, 1))
        # Unbracketed image URL with spaces and balanced parens
        self.assertEqual(estimate_reading_stats("![alt](./img (1).webp?h=300)"), (0, 0))
        # Inline secret/stealth drop key names while preserving prompt & body
        self.assertEqual(estimate_reading_stats('!![KEY_A] "提示" 隱藏內容!!'), (6, 1))
        self.assertEqual(estimate_reading_stats("??[KEY_B] 偽裝內容??"), (4, 1))
        # Reference-style Markdown link keeps label and drops [ref-id]
        self.assertEqual(estimate_reading_stats("參考 [說明文件][doc-1]\n\n[doc-1]: https://example.com"), (6, 1))

    def test_generate_projects_writes_reading_stats_and_omits_pure_image(self):
        import generate_projects

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cat_dir = root / "projects" / "01_note"
            proj_dir = cat_dir / "01_book"
            art_text_dir = proj_dir / "articles" / "01_essay"
            art_img_dir = proj_dir / "articles" / "02_gallery"
            art_text_dir.mkdir(parents=True)
            art_img_dir.mkdir(parents=True)

            (cat_dir / "detail.json").write_bytes(json.dumps({"id": "note", "title": "Note"}).encode("utf-8"))
            (proj_dir / "detail.json").write_bytes(json.dumps({"id": "book", "title": "Book"}).encode("utf-8"))
            (art_text_dir / "detail.json").write_bytes(json.dumps({"id": "essay", "title": "Essay"}).encode("utf-8"))
            (art_text_dir / "index.md").write_bytes(("# 隨筆\n\n" + "風" * 800 + "\n").encode("utf-8"))
            (art_img_dir / "detail.json").write_bytes(json.dumps({"id": "gallery", "title": "Gallery"}).encode("utf-8"))
            (art_img_dir / "index.md").write_bytes("![圖](./pic.webp)\n".encode("utf-8"))

            prev_cwd = os.getcwd()
            try:
                os.chdir(root)
                with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                    generate_projects.generate_projects_json(
                        overwrite_json=True,
                        overwrite_og=False,
                        overwrite_thumb=False,
                        overwrite_pdf_thumb=False,
                    )
            finally:
                os.chdir(prev_cwd)

            catalog = json.loads((root / "all_projects.json").read_text(encoding="utf-8"))
            arts = {a["id"]: a for a in catalog["projects"][0]["articles"]}
            self.assertEqual(arts["essay"]["word_count"], 802)
            self.assertEqual(arts["essay"]["read_minutes"], 2)
            self.assertNotIn("word_count", arts["gallery"])
            self.assertNotIn("read_minutes", arts["gallery"])

    def test_generate_changelogs_writes_reading_stats_and_omits_empty(self):
        import generate_projects

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            log_text_dir = root / "logs" / "U1.0.1"
            log_img_dir = root / "logs" / "U1.0.0"
            log_text_dir.mkdir(parents=True)
            log_img_dir.mkdir(parents=True)

            (log_text_dir / "detail.json").write_bytes(json.dumps({
                "version": "U1.0.1", "date": "2026-12-10", "status": "已發布",
                "description": "文字日誌", "group": "dev", "public": True,
            }).encode("utf-8"))
            (log_text_dir / "update.md").write_bytes(("# 更新說明\n\n" + "誌" * 420 + "\n").encode("utf-8"))

            (log_img_dir / "detail.json").write_bytes(json.dumps({
                "version": "U1.0.0", "date": "2026-12-09", "status": "已發布",
                "description": "純圖日誌", "group": "dev", "public": True,
            }).encode("utf-8"))
            (log_img_dir / "update.md").write_bytes("![預覽](./preview.webp)\n".encode("utf-8"))

            prev_cwd = os.getcwd()
            try:
                os.chdir(root)
                with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                    generate_projects.generate_changelogs_json(overwrite_json=True)
            finally:
                os.chdir(prev_cwd)

            catalog = json.loads((root / "changelogs.json").read_text(encoding="utf-8"))
            logs = {l["id"]: l for l in catalog["logs"]}
            self.assertEqual(logs["U1.0.1"]["word_count"], 424)
            self.assertEqual(logs["U1.0.1"]["read_minutes"], 1)
            self.assertNotIn("word_count", logs["U1.0.0"])
            self.assertNotIn("read_minutes", logs["U1.0.0"])

    def test_frontend_reading_progress_node(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node executable not available")
        script = REPO_ROOT / "tools" / "tests" / "test_reading_progress.cjs"
        proc = subprocess.run([node, str(script)], cwd=str(REPO_ROOT), capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, msg=proc.stdout + proc.stderr)


if __name__ == "__main__":
    unittest.main()
