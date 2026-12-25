"""Unit & HTTP API tests for SEO Studio, SPA canonical sitemap rules, and PDF robots rules."""
from __future__ import annotations

from http.server import ThreadingHTTPServer
import json
import shutil
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from tools.build import seo_feeds
from tools.config import site_config
from tools.seo_studio import seo_studio

REPO_ROOT = Path(__file__).resolve().parents[2]


class SeoRulesAndConfigTests(unittest.TestCase):
    def test_seo_overrides_respect_hard_security_floor(self):
        projects_doc = {
            "projects": [
                {
                    "id": "pub",
                    "title": "Public",
                    "date": "2026-10-01",
                    "articles": [
                        {"id": "a1", "title": "A1", "date": "2026-10-02"},
                        {"id": "w1", "title": "W1", "is_wip": True, "date": "2026-10-03"},
                        {"id": "sec", "title": "Sec", "is_sensitive": "INSIDE"},
                        {"id": "hid", "title": "Hid", "is_hidden": True},
                        {"id": "keyed", "title": "Keyed", "required_key": "K1"},
                    ],
                },
                {"id": "hid_proj", "title": "Hidden Project", "is_hidden": True, "articles": [{"id": "x"}]},
            ]
        }
        seo_cfg = {
            "sitemap": {
                "url_mode": "spa",
                "include_wip": False,
                "include_projects": True,
                "overrides": {
                    "pub/a1": {"include": False},
                    "pub/w1": {"include": True, "lastmod": "2026-12-20"},
                    "pub/sec": {"include": True},
                    "pub/hid": {"include": True},
                    "pub/keyed": {"include": True},
                    "hid_proj": {"include": True},
                    "hid_proj/x": {"include": True},
                },
            }
        }
        xml_text, count = seo_feeds.render_sitemap_xml(projects_doc, "https://azustock.com", seo_config=seo_cfg)
        self.assertEqual(count, 3)  # home, pub, pub/w1
        self.assertIn("https://azustock.com/?p=pub", xml_text)
        self.assertIn("https://azustock.com/?p=pub&amp;a=w1", xml_text)
        self.assertIn("<lastmod>2026-12-20</lastmod>", xml_text)
        for excluded in ("a1", "sec", "hid", "keyed", "hid_proj"):
            self.assertNotIn(excluded, xml_text)

    def test_robots_pdf_policies_and_matching(self):
        cfg_all = {"robots": {"block_ai_crawlers": True, "pdf_policy": "block_all"}}
        txt_all = seo_feeds.render_robots_txt("https://azustock.com", seo_config=cfg_all)
        self.assertIn("Disallow: /*.pdf$\n", txt_all)
        rules_all = seo_feeds.compute_robots_disallow_rules(cfg_all)
        self.assertEqual(seo_feeds.matches_robots_disallow("projects/archive/a.pdf", rules_all), "/*.pdf$")
        self.assertIsNone(seo_feeds.matches_robots_disallow("projects/archive/a.webp", rules_all))

        cfg_paths = {
            "robots": {
                "block_ai_crawlers": False,
                "pdf_policy": "block_paths",
                "blocked_pdf_paths": ["projects/archive"],
                "custom_disallow": ["/tmp_draft/"],
            }
        }
        txt_paths = seo_feeds.render_robots_txt("https://azustock.com", seo_config=cfg_paths)
        self.assertIn("Disallow: /projects/archive/*.pdf$\n", txt_paths)
        self.assertIn("Disallow: /tmp_draft/\n", txt_paths)
        rules_paths = seo_feeds.compute_robots_disallow_rules(cfg_paths)
        self.assertEqual(
            seo_feeds.matches_robots_disallow("projects/archive/01_data/doc.pdf", rules_paths),
            "/projects/archive/*.pdf$",
        )
        self.assertIsNone(seo_feeds.matches_robots_disallow("projects/writing/doc.pdf", rules_paths))

    def test_site_config_validates_seo_section(self):
        with self.assertRaises(ValueError):
            site_config._validate_seo({"sitemap": {"url_mode": "invalid"}})
        with self.assertRaises(ValueError):
            site_config._validate_seo({"robots": {"pdf_policy": "nope"}})
        with self.assertRaises(ValueError):
            site_config._validate_seo({"robots": {"custom_disallow": ["/bad\nrule"]}})
        with self.assertRaises(ValueError):
            site_config._validate_seo({"sitemap": {"overrides": {"p/a": {"lastmod": "2026-02-30"}}}})
        site_config._validate_seo(seo_feeds.DEFAULT_SEO_CONFIG)


    def test_media_policies_allow_precedence_extensions_and_category_exclusion(self):
        cfg = {
            "sitemap": {
                "url_mode": "spa",
                "include_wip": False,
                "include_projects": True,
                "exclude_categories": ["archive"],
                "overrides": {},
            },
            "robots": {
                "block_ai_crawlers": True,
                "block_api_share_pages": False,
                "media_policies": {
                    "pdf": "block_all",
                    "video": "block_all",
                    "audio": "block_paths",
                    "archive": "block_all",
                    "image": "allow",
                },
                "blocked_media_paths": ["/projects/audio_box/"],
                "blocked_extensions": [".psd", "blend"],
                "custom_allow": ["/projects/public/demo.pdf"],
                "custom_disallow": ["/projects/drafts/"],
            },
        }
        seo_feeds.validate_seo_config(cfg)
        allow_r = seo_feeds.compute_robots_allow_rules(cfg)
        disallow_r = seo_feeds.compute_robots_disallow_rules(cfg)
        self.assertIn("/*.pdf$", disallow_r)
        self.assertIn("/*.mp4$", disallow_r)
        self.assertIn("/projects/audio_box/*.wav$", disallow_r)
        self.assertIn("/*.psd$", disallow_r)
        self.assertIn("/*.blend$", disallow_r)
        self.assertNotIn("/*.webp$", disallow_r)

        # Longest-match Allow overrides shorter Disallow
        ev_allow = seo_feeds.evaluate_robots_path("projects/public/demo.pdf", disallow_r, allow_r)
        self.assertTrue(ev_allow["allowed"])
        self.assertEqual(ev_allow["matched_type"], "allow")

        ev_block = seo_feeds.evaluate_robots_path("projects/archive/file.pdf", disallow_r, allow_r)
        self.assertFalse(ev_block["allowed"])
        self.assertEqual(ev_block["matched_rule"], "/*.pdf$")

        # Category exclusion in sitemap
        proj_arch = {"id": "p_arch", "category": "archive", "title": "Arch", "date": "2026-01-01"}
        ev_cat = seo_feeds.evaluate_sitemap_entry(proj_arch, None, site_url="https://azustock.com", seo_config=cfg)
        self.assertFalse(ev_cat["included"])
        self.assertIn("category_excluded", ev_cat["reasons"])

    def test_media_policies_pdf_precedence_and_legacy_fallback(self):
        # media_policies.pdf takes precedence over legacy pdf_policy
        norm_new = seo_feeds.normalize_seo_config({
            "robots": {
                "pdf_policy": "block_all",
                "media_policies": {"pdf": "allow"},
            }
        })
        self.assertEqual(norm_new["robots"]["media_policies"]["pdf"], "allow")
        self.assertEqual(norm_new["robots"]["pdf_policy"], "allow")

        # Legacy-only pdf_policy still works when media_policies omits pdf
        norm_legacy = seo_feeds.normalize_seo_config({
            "robots": {
                "pdf_policy": "block_paths",
            }
        })
        self.assertEqual(norm_legacy["robots"]["media_policies"]["pdf"], "block_paths")
        self.assertEqual(norm_legacy["robots"]["pdf_policy"], "block_paths")

    def test_scan_site_media_skips_ori_files_and_clean_seo_text(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            pdir = root / "projects" / "art"
            pdir.mkdir(parents=True)
            (pdir / "cover.webp").write_bytes(b"RIFF")
            (pdir / "cover_ori.png").write_bytes(b"PNG")
            (pdir / "banner_ori_2.jpg").write_bytes(b"JPG")
            (pdir / "origami.webp").write_bytes(b"RIFF")
            items, _ = seo_studio.scan_site_media(root)
            rels = [it["rel"] for it in items]
            self.assertEqual(rels, ["projects/art/cover.webp", "projects/art/origami.webp"])

        cleaned = seo_studio._clean_seo_text("  ??[badge]<b>Hello</b>   World  ")
        self.assertEqual(cleaned, "Hello World")

class SeoStudioHttpTests(unittest.TestCase):
    def _make_workspace(self, tmp: str) -> Path:
        root = Path(tmp)
        (root / "tools" / "config").mkdir(parents=True)
        shutil.copy2(REPO_ROOT / "tools/config/site_config.json", root / "tools/config/site_config.json")
        shutil.copy2(REPO_ROOT / "tools/config/svgs.json", root / "tools/config/svgs.json")
        (root / "all_projects.json").write_text(
            json.dumps({
                "categories": {"note": {"title": "筆記"}},
                "projects": [
                    {
                        "id": "demo",
                        "title": "Demo Proj",
                        "category": "note",
                        "date": "2026-12-01",
                        "articles": [
                            {"id": "art1", "title": "Art 1", "date": "2026-12-02"},
                            {"id": "wip1", "title": "WIP 1", "is_wip": True},
                            {"id": "hid1", "title": "Hidden 1", "is_hidden": True},
                        ],
                    }
                ],
            }, ensure_ascii=False),
            encoding="utf-8",
        )
        (root / "changelogs.json").write_text(json.dumps({"logs": []}), encoding="utf-8")
        pdf_dir = root / "projects" / "archive" / "01_data"
        pdf_dir.mkdir(parents=True)
        (pdf_dir / "sample.pdf").write_bytes(b"%PDF-1.4\n")
        return root

    def test_http_lifecycle_preview_save_csrf_and_restore(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self._make_workspace(tmp)
            engine = seo_studio.SeoStudioEngine(root=root)
            html_path = REPO_ROOT / "tools" / "seo_studio" / "seo_studio.html"
            server = ThreadingHTTPServer(("127.0.0.1", 0), seo_studio.create_handler(engine, html_path))
            port = server.server_address[1]
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            base = f"http://127.0.0.1:{port}"
            try:
                # 1. HTML + static assets + traversal guard
                with urllib.request.urlopen(f"{base}/") as r:
                    html = r.read().decode("utf-8")
                    self.assertEqual(r.status, 200)
                    self.assertIn("SEO &amp; Sitemap Studio", html)
                    self.assertIn('data-azu-shared="base-ui"', html)
                with urllib.request.urlopen(f"{base}/assets/app.js") as r:
                    self.assertEqual(r.status, 200)
                with self.assertRaises(urllib.error.HTTPError) as ctx:
                    urllib.request.urlopen(f"{base}/assets/../seo_studio.py")
                self.assertIn(ctx.exception.code, (400, 403, 404))

                # 2. GET /api/state
                with urllib.request.urlopen(f"{base}/api/state") as r:
                    st = json.loads(r.read().decode("utf-8"))
                token = st["token"]
                digest = st["digest"]
                self.assertEqual(st["preview"]["stats"]["pdf_total"], 1)
                self.assertEqual(st["preview"]["stats"]["pdf_blocked"], 1)

                # 3. Missing CSRF token rejected (403)
                req_no_tok = urllib.request.Request(
                    f"{base}/api/preview",
                    data=json.dumps({"seo": st["seo"]}).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with self.assertRaises(urllib.error.HTTPError) as ctx:
                    urllib.request.urlopen(req_no_tok)
                self.assertEqual(ctx.exception.code, 403)

                # 4. POST /api/preview with include_wip=True and pdf_policy=block_paths
                new_seo = json.loads(json.dumps(st["seo"]))
                new_seo["sitemap"]["include_wip"] = True
                new_seo["robots"]["media_policies"]["pdf"] = "block_paths"
                new_seo["robots"]["blocked_media_paths"] = ["/projects/archive/"]
                req_prev = urllib.request.Request(
                    f"{base}/api/preview",
                    data=json.dumps({"seo": new_seo}).encode("utf-8"),
                    headers={"Content-Type": "application/json", "X-Seo-Token": token},
                    method="POST",
                )
                with urllib.request.urlopen(req_prev) as r:
                    prev = json.loads(r.read().decode("utf-8"))
                self.assertIn("?p=demo&amp;a=wip1", prev["preview"]["sitemap_xml"])
                self.assertIn("Disallow: /projects/archive/*.pdf$", prev["preview"]["robots_txt"])
                self.assertEqual(prev["preview"]["stats"]["pdf_blocked"], 1)

                # 4b. POST /api/test-path evaluates robots rules
                req_tp = urllib.request.Request(
                    f"{base}/api/test-path",
                    data=json.dumps({"path": "/projects/archive/doc.pdf", "seo": new_seo}).encode("utf-8"),
                    headers={"Content-Type": "application/json", "X-Seo-Token": token},
                    method="POST",
                )
                with urllib.request.urlopen(req_tp) as r:
                    tp = json.loads(r.read().decode("utf-8"))
                self.assertFalse(tp["allowed"])
                self.assertEqual(tp["matched_rule"], "/projects/archive/*.pdf$")
                self.assertIn("seo_audit", prev)
                self.assertIn("media_files", prev)

                # 5. POST /api/save generates sitemap.xml & robots.txt
                req_save = urllib.request.Request(
                    f"{base}/api/save",
                    data=json.dumps({"seo": new_seo, "digest": digest, "generate": True}).encode("utf-8"),
                    headers={"Content-Type": "application/json", "X-Seo-Token": token},
                    method="POST",
                )
                with urllib.request.urlopen(req_save) as r:
                    saved = json.loads(r.read().decode("utf-8"))
                self.assertTrue(saved["ok"])
                self.assertTrue((root / "sitemap.xml").is_file())
                self.assertIn("?p=demo&amp;a=wip1", (root / "sitemap.xml").read_text(encoding="utf-8"))
                self.assertIn("Disallow: /projects/archive/*.pdf$", (root / "robots.txt").read_text(encoding="utf-8"))

                # 6. Stale digest rejected (409)
                req_stale = urllib.request.Request(
                    f"{base}/api/save",
                    data=json.dumps({"seo": new_seo, "digest": digest, "generate": False}).encode("utf-8"),
                    headers={"Content-Type": "application/json", "X-Seo-Token": token},
                    method="POST",
                )
                with self.assertRaises(urllib.error.HTTPError) as ctx:
                    urllib.request.urlopen(req_stale)
                self.assertEqual(ctx.exception.code, 409)

                # 7. Restore backup
                req_rest = urllib.request.Request(
                    f"{base}/api/restore",
                    data=json.dumps({"name": saved["backup"], "generate": True}).encode("utf-8"),
                    headers={"Content-Type": "application/json", "X-Seo-Token": token},
                    method="POST",
                )
                with urllib.request.urlopen(req_rest) as r:
                    restored = json.loads(r.read().decode("utf-8"))
                self.assertTrue(restored["ok"])
                self.assertNotIn("wip1", (root / "sitemap.xml").read_text(encoding="utf-8"))
            finally:
                server.shutdown()
                server.server_close()


if __name__ == "__main__":
    unittest.main()
