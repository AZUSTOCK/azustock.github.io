"""Unit and HTTP integration tests for Content Studio Phase 4 editing efficiency tools."""
from __future__ import annotations

import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from tools.content_studio import content_studio, studio_tools


def _wjson(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes((json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))


def _wtext(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.encode("utf-8"))


class ContentStudioPhase4Tests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.projects = self.root / "projects"
        self.backups = self.root / "backups"
        self.backups.mkdir()

        pdir = self.projects / "01_code/01_alpha"
        a1 = pdir / "articles/01_intro"
        a2 = pdir / "articles/02_broken"
        a1.mkdir(parents=True)
        a2.mkdir(parents=True)

        _wjson(self.projects / "01_code/detail.json", {"id": "code", "title": "Code"})
        _wjson(
            pdir / "detail.json",
            {
                "id": "alpha",
                "title": "Alpha Project",
                "description": "Demo desc",
                "cover": "cover.webp",
                "date": "2026-12-01",
                "tags": ["Python", "OldTag", "NEW:2020-01-01"],
            },
        )
        (pdir / "cover.webp").write_bytes(b"RIFFcover")

        _wjson(
            a1 / "detail.json",
            {
                "id": "intro",
                "title": "Intro Guide",
                "description": "Intro text",
                "cover": "thumb.webp",
                "date": "2026-12-02",
                "tags": ["OldTag"],
            },
        )
        (a1 / "thumb.webp").write_bytes(b"RIFFthumb")
        _wtext(
            a1 / "index.md",
            "# Intro & Setup\n\n"
            "Hello foo world. ++[OldTag]highlight++\n\n"
            "## Quick Start\n\n"
            "`foo` in inline code stays safe.\n\n"
            "```python\n"
            "# Not a heading\n"
            "foo = 'keep_inside_fence'\n"
            "```\n\n"
            "### Custom Anchor {#my-anchor}\n"
            "Second FOO mention.\n",
        )

        # Intentionally incomplete article for audit test (missing cover, desc, tags, bad date, missing .md)
        _wjson(
            a2 / "detail.json",
            {
                "id": "broken",
                "title": "Incomplete",
                "date": "2026-02-31",
                "tags": [],
            },
        )

        self.patchers = [
            patch.object(content_studio, "ROOT_DIR", self.root),
            patch.object(content_studio, "PROJECTS_DIR", self.projects),
            patch.object(content_studio, "BACKUP_DIR", self.backups),
        ]
        for pt in self.patchers:
            pt.start()
            self.addCleanup(pt.stop)

    def test_tags_catalog_and_batch_rename_with_restore(self):
        cat = studio_tools.list_tags_catalog()
        self.assertTrue(cat["ok"])
        names = [t["name"] for t in cat["tags"]]
        self.assertIn("OldTag", names)
        self.assertIn("Python", names)
        old_entry = next(t for t in cat["tags"] if t["name"] == "OldTag")
        self.assertGreaterEqual(old_entry["count"], 2)

        prev = studio_tools.preview_tag_rename("OldTag", "NewTag")
        self.assertGreaterEqual(prev["count"], 2)
        self.assertTrue(any("diff" in it and "- " in it["diff"] or "-    " in it["diff"] or "-  " in it["diff"] or "OldTag" in it["diff"] for it in prev["items"]))

        applied = studio_tools.apply_tag_rename("OldTag", "NewTag")
        self.assertEqual(applied["updated_count"], prev["count"])
        self.assertTrue(applied["batch_backup"].startswith("batch_"))
        self.assertIn("NewTag", (self.projects / "01_code/01_alpha/detail.json").read_text(encoding="utf-8"))
        self.assertIn("NewTag", (self.projects / "01_code/01_alpha/articles/01_intro/index.md").read_text(encoding="utf-8"))
        # Ensure LF line endings
        self.assertNotIn(b"\r", (self.projects / "01_code/01_alpha/detail.json").read_bytes())

        # Whole-batch restore returns original tags
        backups = studio_tools.list_batch_backups()
        self.assertEqual(len(backups), 1)
        restored = studio_tools.restore_batch_backup(applied["batch_backup"])
        self.assertEqual(restored["restored_count"], prev["count"])
        self.assertIn("OldTag", (self.projects / "01_code/01_alpha/detail.json").read_text(encoding="utf-8"))
        self.assertIn("OldTag", (self.projects / "01_code/01_alpha/articles/01_intro/index.md").read_text(encoding="utf-8"))

        # CRLF/BOM file can be batch-restored twice without false conflict error
        crlf_md = self.projects / "01_code/01_alpha/articles/01_intro/index.md"
        crlf_md.write_bytes(b"\xef\xbb\xbfHello CRLF foo\r\n")
        rep_done = studio_tools.apply_search_replace("foo", "bar", scope="md")
        studio_tools.restore_batch_backup(rep_done["batch_backup"])
        second = studio_tools.restore_batch_backup(rep_done["batch_backup"])
        self.assertEqual(second["restored_count"], 1)

    def test_search_replace_excludes_code_blocks_and_guards_regex(self):
        with self.assertRaisesRegex(ValueError, "正規表達式"):
            studio_tools.search_content("[unclosed", use_regex=True)

        # Case-insensitive excluding code: matches 'foo' on line 3 and 'FOO' on line 14 (NOT inline/fenced code!)
        sr = studio_tools.search_content("foo", exclude_code=True, case_sensitive=False, scope="md")
        self.assertEqual(sr["total_matches"], 2)

        prev = studio_tools.preview_search_replace("foo", "bar", exclude_code=True, case_sensitive=False, scope="md")
        self.assertEqual(prev["matched_files"], 1)
        self.assertIn("-Hello foo world.", prev["items"][0]["diff"])
        self.assertIn("+Hello bar world.", prev["items"][0]["diff"])

        done = studio_tools.apply_search_replace("foo", "bar", exclude_code=True, case_sensitive=False, scope="md")
        self.assertEqual(done["total_replacements"], 2)
        updated_md = (self.projects / "01_code/01_alpha/articles/01_intro/index.md").read_text(encoding="utf-8")
        self.assertIn("Hello bar world.", updated_md)
        self.assertIn("Second bar mention.", updated_md)
        self.assertIn("`foo` in inline code stays safe.", updated_md)
        self.assertIn("foo = 'keep_inside_fence'", updated_md)

        # Invalid JSON on a later detail.json aborts entire batch without touching earlier files
        before_intro = (self.projects / "01_code/01_alpha/articles/01_intro/detail.json").read_bytes()
        before_batches = len(studio_tools.list_batch_backups())
        with self.assertRaisesRegex(ValueError, "不是合法 JSON"):
            studio_tools.apply_search_replace('"title":', '{broken', scope="detail")
        self.assertEqual((self.projects / "01_code/01_alpha/articles/01_intro/detail.json").read_bytes(), before_intro)
        self.assertEqual(len(studio_tools.list_batch_backups()), before_batches)

    def test_anchors_align_with_frontend_toc_rules(self):
        catalog = studio_tools.list_article_anchors()
        self.assertTrue(any(it["kind"] == "article" and it["article_id"] == "intro" for it in catalog["items"]))

        res = studio_tools.list_article_anchors("projects/01_code/01_alpha/articles/01_intro")
        self.assertEqual(res["base_link"], "/?p=alpha&a=intro")
        ids = [h["id"] for h in res["headings"]]
        # Fenced `# Not a heading` must be excluded
        self.assertEqual(ids, ["intro-&-setup", "quick-start", "my-anchor"])
        self.assertEqual(res["headings"][2]["markdown"], "[Custom Anchor](/?p=alpha&a=intro#my-anchor)")

    def test_audit_detects_all_health_issues(self):
        audit = studio_tools.audit_content_health()
        s = audit["summary"]
        self.assertEqual(s["scanned_items"], 3)
        self.assertGreaterEqual(s["missing_cover"], 1)
        self.assertGreaterEqual(s["missing_description"], 1)
        self.assertGreaterEqual(s["empty_tags"], 1)
        self.assertGreaterEqual(s["invalid_date"], 1)
        self.assertGreaterEqual(s["missing_markdown"], 1)
        self.assertEqual(s["expired_tag"], 1)
        # Parent-relative cover (../cover.webp) resolves properly; non-expirable custom tag ignored
        a1_detail = self.projects / "01_code/01_alpha/articles/01_intro/detail.json"
        d1 = json.loads(a1_detail.read_text(encoding="utf-8"))
        d1["cover"] = "../../cover.webp"
        d1["tags"] = ["CUSTOM:2020-01-01", "UPDATED:2020/1/5"]
        _wjson(a1_detail, d1)
        audit2 = studio_tools.audit_content_health()
        intro_row = next(it for it in audit2["items"] if it["rel_path"].endswith("01_intro"))
        codes = [x["code"] for x in intro_row["issues"]]
        self.assertNotIn("missing_cover", codes)
        self.assertEqual(codes.count("expired_tag"), 1)

    def test_http_endpoints_and_csrf(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), content_studio.create_handler())
        port = server.server_address[1]
        t = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        t.start()
        self.addCleanup(lambda: (server.shutdown(), server.server_close()))

        def get_json(url: str):
            with urlopen(f"http://127.0.0.1:{port}{url}", timeout=10) as r:
                return r.status, json.loads(r.read().decode("utf-8"))

        def post_json(url: str, payload: dict, tok: str | None = None):
            headers = {"Content-Type": "application/json"}
            if tok is not None:
                headers["X-Content-Studio-Token"] = tok
            req = Request(f"http://127.0.0.1:{port}{url}", data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
            with urlopen(req, timeout=10) as r:
                return r.status, json.loads(r.read().decode("utf-8"))

        code_g, guide = get_json("/api/guide")
        self.assertEqual(code_g, 200)
        self.assertTrue(guide["ok"])

        _, sess = get_json("/api/session")
        token = sess["csrf_token"]

        code, tags = get_json("/api/tags")
        self.assertEqual(code, 200)
        self.assertGreater(tags["total_unique"], 0)

        code, anc = get_json("/api/anchors?path=projects/01_code/01_alpha/articles/01_intro")
        self.assertEqual(code, 200)
        self.assertEqual(len(anc["headings"]), 3)

        code, aud = get_json("/api/audit")
        self.assertEqual(code, 200)
        self.assertGreaterEqual(aud["summary"]["items_with_issues"], 2)

        # Missing CSRF rejected with 403
        with self.assertRaises(HTTPError) as ctx_403:
            post_json("/api/search", {"query": "foo"})
        self.assertEqual(ctx_403.exception.code, 403)

        # Invalid regex returns 400
        with self.assertRaises(HTTPError) as ctx_400:
            post_json("/api/search", {"query": "(bad", "use_regex": True}, tok=token)
        self.assertEqual(ctx_400.exception.code, 400)

        # Full replace preview -> apply -> batch-backups -> batch-restore
        _, prev = post_json("/api/search/replace-preview", {"query": "foo", "replacement": "baz", "scope": "md"}, tok=token)
        self.assertEqual(prev["total_matches"], 2)
        _, done = post_json("/api/search/replace-apply", {"query": "foo", "replacement": "baz", "scope": "md"}, tok=token)
        self.assertEqual(done["updated_count"], 1)
        _, bks = get_json("/api/batch-backups")
        self.assertEqual(len(bks["items"]), 1)
        _, rst = post_json("/api/batch-restore", {"name": done["batch_backup"]}, tok=token)
        self.assertEqual(rst["restored_count"], 1)


if __name__ == "__main__":
    unittest.main()
