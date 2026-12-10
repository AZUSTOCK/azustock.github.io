"""Unit and HTTP integration tests for Phase 3 (Key Dependency Graph & Orphan Media Cleaner)."""
from __future__ import annotations

import contextlib
import io
import json
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import zipfile

from tools.tracker import track_keys, track_media, tracker_web


def _write_json(path: Path, data: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8"))


def _write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.encode("utf-8"))


class KeyDependencyGraphTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.projects = Path(self.tmp.name) / "projects"
        self.projects.mkdir()

    def test_reachable_chain_and_or_bypass(self):
        _write_json(self.projects / "01_cat/01_entry/detail.json", {"id": "entry", "title": "Entry", "key": "OPEN_KEY"})
        _write_json(
            self.projects / "01_cat/02_or_gate/detail.json",
            {"id": "gate", "title": "OR Gate", "required_key": "DEAD_KEY || OPEN_KEY", "key": "NEXT_KEY|SILENT"},
        )
        _write_json(
            self.projects / "01_cat/03_end/detail.json",
            {"id": "end", "title": "End", "required_key": "NEXT_KEY"},
        )
        # DEAD_KEY has no grant, yet OR Gate is still reachable via OPEN_KEY!
        graph = track_keys.build_key_graph(self.projects)
        s = graph["summary"]
        self.assertEqual(s["cycles"], 0)
        self.assertEqual(s["unreachable_grants"], 0)
        self.assertEqual(s["missing_sources"], 1)
        self.assertEqual(graph["diagnostics"]["missing_sources"][0]["key"], "DEAD_KEY")
        self.assertEqual(s["silent_only_keys"], 1)
        self.assertEqual(graph["diagnostics"]["silent_only_keys"][0]["key"], "NEXT_KEY")

    def test_mutual_deadlock_self_loop_and_inherited_parent_lock(self):
        # Mutual deadlock: A requires KB & grants KA; B requires KA & grants KB
        _write_json(self.projects / "01_cat/01_a/detail.json", {"id": "a", "title": "Room A", "required_key": "KB", "key": "KA"})
        _write_json(self.projects / "01_cat/02_b/detail.json", {"id": "b", "title": "Room B", "required_key": "KA", "key": "KB"})
        # Self-loop deadlock
        _write_json(self.projects / "01_cat/03_self/detail.json", {"id": "self", "title": "Self", "required_key": "KS"})
        _write_text(self.projects / "01_cat/03_self/index.md", "拿到 ++[KEY:KS]++ 鑰匙。\n")
        # Inherited parent lock blocking child article grant
        _write_json(self.projects / "01_cat/04_locked/detail.json", {"id": "locked", "title": "Vault", "required_key": "NO_SRC"})
        _write_json(
            self.projects / "01_cat/04_locked/articles/01_inner/detail.json",
            {"id": "inner", "title": "Inner", "key": "ORPHAN_IN_VAULT"},
        )
        # Reachable orphan key
        _write_json(self.projects / "01_cat/05_free/detail.json", {"id": "free", "title": "Free", "key": "EASTER_EGG"})

        graph = track_keys.build_key_graph(self.projects)
        s = graph["summary"]
        self.assertEqual(s["cycles"], 2)
        cycle_key_sets = [set(c["keys"]) for c in graph["diagnostics"]["cycles"]]
        self.assertIn({"KA", "KB"}, cycle_key_sets)
        self.assertIn({"KS"}, cycle_key_sets)
        self.assertEqual({m["key"] for m in graph["diagnostics"]["missing_sources"]}, {"NO_SRC"})
        self.assertEqual({o["key"] for o in graph["diagnostics"]["orphan_keys"]}, {"EASTER_EGG", "ORPHAN_IN_VAULT"})

        unreach_map = {g["key"]: g for g in graph["diagnostics"]["unreachable_grants"]}
        self.assertIn("ORPHAN_IN_VAULT", unreach_map)
        self.assertIn("NO_SRC（父專案）", unreach_map["ORPHAN_IN_VAULT"]["blocked_by"])

    def test_and_condition_blocks_when_one_key_missing(self):
        _write_json(self.projects / "01_cat/01_start/detail.json", {"id": "s", "title": "S", "key": "K1"})
        _write_json(self.projects / "01_cat/02_both/detail.json", {"id": "b", "title": "B", "required_key": "K1 && K2", "key": "FINAL"})
        graph = track_keys.build_key_graph(self.projects)
        unreach_keys = {g["key"] for g in graph["diagnostics"]["unreachable_grants"]}
        self.assertIn("FINAL", unreach_keys)

    def test_cli_graph_json_flag(self):
        _write_json(self.projects / "01_cat/01_p/detail.json", {"id": "p", "title": "P", "key": "SOLO"})
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = track_keys.main(["--projects", str(self.projects), "--graph", "--json", "--no-html"])
        self.assertEqual(rc, 0)
        parsed = json.loads(buf.getvalue())
        self.assertEqual(parsed["summary"]["orphan_keys"], 1)

    def test_extract_condition_dnf_array_atoms_and_format_bytes(self):
        self.assertEqual(track_keys.extract_condition_dnf(["K1", "K2|3"]), [["K1"], ["K2"]])
        self.assertEqual(track_keys.extract_condition_dnf([["K1", "K2"], "K3"]), [["K1", "K2"], ["K3"]])
        self.assertEqual(track_keys.extract_bases("(A && B) || C || A"), ["A", "B", "C"])
        self.assertEqual(track_media.format_bytes(512), "512 B")
        self.assertEqual(track_media.format_bytes(2048), "2.0 KB")

    def test_build_key_graph_preserves_module_globals(self):
        sentinel_results = {"KEEP": {"getters": [], "locks": []}}
        sentinel_info = {"files": 99}
        prev_r, prev_i, prev_s = track_keys.results, track_keys.scan_info, track_keys.scanned
        try:
            track_keys.results, track_keys.scan_info, track_keys.scanned = sentinel_results, sentinel_info, True
            _write_json(self.projects / "01_cat/01_x/detail.json", {"id": "x", "key": "TEMP"})
            g = track_keys.build_key_graph(self.projects)
            self.assertEqual(g["summary"]["total_keys"], 1)
            self.assertIs(track_keys.results, sentinel_results)
            self.assertIs(track_keys.scan_info, sentinel_info)
            self.assertTrue(track_keys.scanned)
        finally:
            track_keys.results, track_keys.scan_info, track_keys.scanned = prev_r, prev_i, prev_s


class OrphanMediaCleanerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.projects = self.root / "projects"
        pdir = self.projects / "01_art/01_demo"
        adir = pdir / "articles/01_ch1"
        adir.mkdir(parents=True)

        _write_json(
            pdir / "detail.json",
            {
                "id": "demo",
                "title": "Demo",
                "cover_image": "./cover.webp",
                "groups": {"g1": {"cover": "grp.webp"}},
            },
        )
        (pdir / "cover.webp").write_bytes(b"RIFFcover")
        (pdir / "cover.png").write_bytes(b"PNGsource")          # related_source
        (pdir / "cover_ori.png").write_bytes(b"ORIcover")        # related_original
        (pdir / "_ori_cover.webp").write_bytes(b"ORIcover2")     # related_original
        (pdir / "grp.webp").write_bytes(b"RIFFgrp")
        (pdir / "keep_manual.webp").write_bytes(b"RIFFkeep")     # ignored via .orphan_ignore
        (pdir / "orphan_old.webp").write_bytes(b"RIFForphan123") # orphan

        _write_json(adir / "detail.json", {"id": "ch1", "title": "Ch1"})
        _write_text(
            adir / "index.md",
            "# Chapter 1\n"
            "![pic](./%E5%9C%96.webp?h=400#full=./full.webp)\n"
            "<video poster=\"./poster.webp\"><source src=\"./clip.mp4\"></video>\n"
            "`![fake](./code_only.webp)`\n"
            "```md\n![fake2](./code_only.webp)\n```\n",
        )
        (adir / "圖.webp").write_bytes(b"RIFFcjk")
        (adir / "full.webp").write_bytes(b"RIFFfull")
        (adir / "poster.webp").write_bytes(b"RIFFposter")
        (adir / "clip.mp4").write_bytes(b"MP4data")
        (adir / "code_only.webp").write_bytes(b"RIFFghost")      # orphan (only in code block)

        _write_text(self.root / ".orphan_ignore", "# comment\nkeep_*.webp\n")

    def test_scan_classifies_referenced_related_ignored_and_orphans(self):
        report = track_media.scan_media(self.root)
        by_path = {it["path"]: it["status"] for it in report["items"]}
        self.assertEqual(by_path["01_art/01_demo/cover.webp"], "referenced")
        self.assertEqual(by_path["01_art/01_demo/grp.webp"], "referenced")
        self.assertEqual(by_path["01_art/01_demo/articles/01_ch1/圖.webp"], "referenced")
        self.assertEqual(by_path["01_art/01_demo/articles/01_ch1/full.webp"], "referenced")
        self.assertEqual(by_path["01_art/01_demo/articles/01_ch1/poster.webp"], "referenced")
        self.assertEqual(by_path["01_art/01_demo/articles/01_ch1/clip.mp4"], "referenced")
        self.assertEqual(by_path["01_art/01_demo/cover.png"], "related_source")
        self.assertEqual(by_path["01_art/01_demo/cover_ori.png"], "related_original")
        self.assertEqual(by_path["01_art/01_demo/_ori_cover.webp"], "related_original")
        self.assertEqual(by_path["01_art/01_demo/keep_manual.webp"], "ignored")
        self.assertEqual(by_path["01_art/01_demo/orphan_old.webp"], "orphan")
        self.assertEqual(by_path["01_art/01_demo/articles/01_ch1/code_only.webp"], "orphan")
        self.assertEqual(report["summary"]["orphan"], 2)
        self.assertEqual(report["summary"]["orphan_bytes"], len(b"RIFForphan123") + len(b"RIFFghost"))

    def test_quarantine_and_restore_roundtrip_and_cli_dry_run(self):
        # Default CLI is --dry-run (never removes files)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = track_media.main(["--root", str(self.root), "--json"])
        self.assertEqual(rc, 0)
        self.assertTrue((self.projects / "01_art/01_demo/orphan_old.webp").is_file())

        # --apply quarantines into verified timestamp .zip
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = track_media.main(["--root", str(self.root), "--apply", "--json"])
        self.assertEqual(rc, 0)
        applied = json.loads(buf.getvalue())
        self.assertTrue(applied["applied"])
        self.assertEqual(applied["count"], 2)
        self.assertFalse((self.projects / "01_art/01_demo/orphan_old.webp").exists())

        archive_path = self.root / track_media.BACKUP_SUBDIR / applied["archive"]
        self.assertTrue(archive_path.is_file())
        with zipfile.ZipFile(archive_path, "r") as zf:
            self.assertIsNone(zf.testzip())
            self.assertIn("projects/01_art/01_demo/orphan_old.webp", zf.namelist())

        # Restore roundtrip
        archives = track_media.list_quarantine_archives(self.root)
        self.assertEqual(len(archives), 1)
        restored = track_media.restore_quarantine_archive(self.root, applied["archive"])
        self.assertEqual(restored["count"], 2)
        self.assertEqual((self.projects / "01_art/01_demo/orphan_old.webp").read_bytes(), b"RIFForphan123")

        # Refuses overwrite by default
        with self.assertRaises(FileExistsError):
            track_media.restore_quarantine_archive(self.root, applied["archive"], overwrite=False)

    def test_symlink_and_path_traversal_rejected(self):
        with self.assertRaises(ValueError):
            track_media.safe_media_path(self.root, "../outside.webp")
        link = self.projects / "01_art/01_demo/sym.webp"
        try:
            link.symlink_to(self.projects / "01_art/01_demo/cover.webp")
        except (OSError, NotImplementedError):
            self.skipTest("Symlinks unavailable")
        with self.assertRaises(ValueError):
            track_media.safe_media_path(self.root, "01_art/01_demo/sym.webp")


class TrackerWebPhase3ApiTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        pdir = self.root / "projects/01_cat/01_p"
        _write_json(pdir / "detail.json", {"id": "p", "title": "P", "key": "K1", "required_key": "MISSING"})
        (pdir / "unused.webp").write_bytes(b"RIFFunused")

        self.server = tracker_web.TrackerServer(self.root, port=0)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        self.thread.start()
        self.addCleanup(self._stop_server)

    def _stop_server(self):
        self.server.shutdown()
        self.server.server_close()

    def _get(self, path: str):
        with urlopen(f"http://127.0.0.1:{self.port}{path}", timeout=10) as resp:
            return resp.status, resp.headers.get("Content-Type", ""), resp.read()

    def _post(self, path: str, payload: dict, token: str | None = None):
        headers = {"Content-Type": "application/json"}
        if token is not None:
            headers["X-Tracker-Token"] = token
        req = Request(
            f"http://127.0.0.1:{self.port}{path}",
            data=json.dumps(payload).encode("utf-8"),
            headers=headers,
            method="POST",
        )
        with urlopen(req, timeout=10) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))

    def test_graph_and_media_http_lifecycle(self):
        _, _, status_raw = self._get("/api/status")
        token = json.loads(status_raw.decode("utf-8"))["token"]

        # 1. Key dependency graph endpoint
        code, _, g_raw = self._get("/api/keys/graph")
        self.assertEqual(code, 200)
        graph = json.loads(g_raw.decode("utf-8"))
        self.assertEqual(graph["summary"]["missing_sources"], 1)
        self.assertEqual(graph["summary"]["unreachable_grants"], 1)

        # 2. Media scan & thumbnail preview
        _, _, m_raw = self._get("/api/media/scan")
        scan = json.loads(m_raw.decode("utf-8"))
        self.assertEqual(scan["summary"]["orphan"], 1)

        _, mime, thumb_bytes = self._get("/api/media/thumb?path=01_cat/01_p/unused.webp")
        self.assertEqual(mime, "image/webp")
        self.assertEqual(thumb_bytes, b"RIFFunused")

        with self.assertRaises(HTTPError) as ctx_trav:
            self._get("/api/media/thumb?path=../secret.webp")
        self.assertEqual(ctx_trav.exception.code, 400)

        # 3. CSRF required on write
        with self.assertRaises(HTTPError) as ctx_csrf:
            self._post("/api/media/preview", {"paths": ["01_cat/01_p/unused.webp"]})
        self.assertEqual(ctx_csrf.exception.code, 403)

        # 4. Preview -> Apply -> Backups -> Restore -> Conflict check
        _, preview = self._post("/api/media/preview", {"paths": ["01_cat/01_p/unused.webp"]}, token=token)
        self.assertEqual(preview["count"], 1)
        _, done = self._post("/api/media/apply", {"token": preview["token"]}, token=token)
        self.assertEqual(done["count"], 1)
        self.assertFalse((self.root / "projects/01_cat/01_p/unused.webp").exists())

        _, _, b_raw = self._get("/api/media/backups")
        self.assertEqual(len(json.loads(b_raw.decode("utf-8"))["items"]), 1)

        _, restored = self._post("/api/media/restore", {"archive": done["archive"], "overwrite": False}, token=token)
        self.assertEqual(restored["count"], 1)
        self.assertEqual((self.root / "projects/01_cat/01_p/unused.webp").read_bytes(), b"RIFFunused")

        with self.assertRaises(HTTPError) as ctx_conf:
            self._post("/api/media/restore", {"archive": done["archive"], "overwrite": False}, token=token)
        self.assertEqual(ctx_conf.exception.code, 409)


if __name__ == "__main__":
    unittest.main()
