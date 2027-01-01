"""Unit tests for SEO files (sitemap.xml, robots.txt, 404.html) and Atom feed.xml."""
from __future__ import annotations

import hashlib
import json
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

from tools.build import seo_feeds
from tools.config.site_config import BANNER_PATH, SITE_URL
from tools.deployment import prepare_public_site as site
from tools.deployment import release_validation as release

SITEMAP_TAG = f"{{{seo_feeds.SITEMAP_NS}}}"
ATOM_TAG = f"{{{seo_feeds.ATOM_NS}}}"
REPO_ROOT = Path(__file__).resolve().parents[2]


class SeoFeedsUnitTests(unittest.TestCase):
    def test_visibility_rules_cover_bool_and_string_flags(self):
        pub = {"id": "pub", "title": "Public"}
        self.assertTrue(seo_feeds.is_public_indexable(pub))
        self.assertTrue(seo_feeds.is_public_indexable(pub, {"id": "a1"}))

        for bad in (
            {"id": "h", "is_hidden": True},
            {"id": "lh", "lock_mode": "hidden"},
            {"id": "lh2", "lock_mode": " HIDDEN "},
            {"id": "rk", "required_key": "kimeta"},
            {"id": "sb", "is_sensitive": True},
            {"id": "ss", "is_sensitive": "INSIDE"},
            {"id": "se", "is_sensitive": "MAIN | StoryOFDiary|1 || sara"},
        ):
            with self.subTest(bad=bad):
                self.assertFalse(seo_feeds.is_public_indexable(bad))
                self.assertFalse(seo_feeds.is_public_indexable(bad, {"id": "child"}))
                self.assertFalse(seo_feeds.is_public_indexable(pub, bad))

        # Blank string or lock_mode='visible' without required_key remain public
        self.assertTrue(seo_feeds.is_public_indexable({"id": "ok", "is_sensitive": "   ", "lock_mode": "visible"}))

        # WIP included in sitemap (include_wip=True), excluded from feed (include_wip=False)
        wip_proj = {"id": "wp", "is_wip": True}
        self.assertTrue(seo_feeds.is_public_indexable(wip_proj, include_wip=True))
        self.assertFalse(seo_feeds.is_public_indexable(wip_proj, include_wip=False))
        self.assertFalse(seo_feeds.is_public_indexable(pub, {"id": "wa", "is_wip": True}, include_wip=False))

    def test_parse_iso_date_strict(self):
        self.assertEqual(seo_feeds.parse_iso_date("2026-12-07"), "2026-12-07")
        self.assertEqual(seo_feeds.parse_iso_date("  2026-01-05 "), "2026-01-05")
        for raw in (None, "", "2025-11-20 ~", "2025-04-25 ~ ", "2026-02-30", "2026/12/07", "2026-12-7", 20261207):
            with self.subTest(raw=raw):
                self.assertIsNone(seo_feeds.parse_iso_date(raw))

    def test_render_robots_txt(self):
        txt = seo_feeds.render_robots_txt("https://azustock.com/")
        for agent in ("GPTBot", "ClaudeBot", "Google-Extended", "CCBot", "Bytespider", "Meta-ExternalAgent"):
            self.assertIn(f"User-agent: {agent}\n", txt)
        self.assertIn("Disallow: /\n\n# Allow standard search engines\nUser-agent: *\nAllow: /\n", txt)
        self.assertIn("Sitemap: https://azustock.com/sitemap.xml\n", txt)
        open_txt = seo_feeds.render_robots_txt("https://azustock.com/", block_ai_crawlers=False)
        self.assertNotIn("GPTBot", open_txt)
        self.assertIn("User-agent: *\nAllow: /\n\nSitemap: https://azustock.com/sitemap.xml\n", open_txt)

    def test_render_sitemap_xml_filters_and_escapes(self):
        projects_doc = {
            "projects": [
                {
                    "id": "proj A&B",
                    "date": "2026-10-01",
                    "articles": [
                        {"id": "art 1", "date": "2026-11-15"},
                        {"id": "bad_date", "date": "2025-11-20 ~"},
                        {"id": "secret_art", "is_hidden": True, "date": "2026-12-01"},
                        {"id": "sens_art", "is_sensitive": "MAIN | X", "date": "2026-12-02"},
                    ],
                },
                {"id": "wip_proj", "is_wip": True, "date": "2026-09-01", "articles": [{"id": "w1", "is_wip": True}]},
                {"id": "hidden_proj", "is_hidden": True, "articles": [{"id": "h1"}]},
                {"id": "locked_proj", "required_key": "K1", "articles": [{"id": "l1"}]},
                {"id": "lock_hidden", "lock_mode": "hidden", "articles": [{"id": "lh1"}]},
                {"id": "sens_proj", "is_sensitive": True, "articles": [{"id": "s1"}]},
            ]
        }
        logs_doc = {"logs": [{"version": "U1.7.6", "date": "2026-12-03"}]}
        xml_text, count = seo_feeds.render_sitemap_xml(projects_doc, "https://azustock.com", logs_doc=logs_doc)
        root = ET.fromstring(xml_text)
        self.assertEqual(root.tag, f"{SITEMAP_TAG}urlset")

        locs = {}
        for url_el in root.findall(f"{SITEMAP_TAG}url"):
            loc = url_el.findtext(f"{SITEMAP_TAG}loc")
            lastmod = url_el.findtext(f"{SITEMAP_TAG}lastmod")
            locs[loc] = lastmod

        self.assertEqual(count, len(locs))
        self.assertEqual(locs["https://azustock.com/"], "2026-12-03")
        self.assertEqual(locs["https://azustock.com/?p=proj%20A%26B"], "2026-10-01")
        self.assertEqual(locs["https://azustock.com/?p=proj%20A%26B&a=art%201"], "2026-11-15")
        self.assertIn("https://azustock.com/?p=proj%20A%26B&a=bad_date", locs)
        self.assertIsNone(locs["https://azustock.com/?p=proj%20A%26B&a=bad_date"])
        # WIP is excluded by default; enabling include_wip includes it
        self.assertNotIn("https://azustock.com/?p=wip_proj", locs)
        wip_xml, _ = seo_feeds.render_sitemap_xml(
            projects_doc, "https://azustock.com", logs_doc=logs_doc,
            seo_config={"sitemap": {"include_wip": True}},
        )
        self.assertIn("https://azustock.com/?p=wip_proj", wip_xml)
        self.assertIn("https://azustock.com/?p=wip_proj&amp;a=w1", wip_xml)

        for leaked in ("secret_art", "sens_art", "hidden_proj", "locked_proj", "lock_hidden", "sens_proj"):
            self.assertNotIn(leaked, xml_text)

    def test_render_atom_feed_xml_merges_sorts_caps_and_escapes(self):
        articles = [
            {"id": f"a{i:02d}", "title": f"Art <{i}> & Co", "date": f"2026-01-{(i % 28) + 1:02d}", "description": f"Desc {i}\x07", "tags": ["Tag1", "tag1", "Note"]}
            for i in range(25)
        ]
        articles.append({"id": "undated", "title": "No Date"})
        articles.append({"id": "wip_art", "title": "WIP", "is_wip": True, "date": "2026-12-30"})
        articles.append({"id": "sens_art", "title": "Sens", "is_sensitive": "INSIDE", "date": "2026-12-31"})
        projects_doc = {
            "projects": [
                {"id": "books", "title": "書架", "articles": articles},
                {"id": "wip_p", "title": "WIP Proj", "is_wip": True, "articles": [{"id": "x", "title": "X", "date": "2026-12-29"}]},
                {"id": "hid_p", "title": "Hidden", "is_hidden": True, "articles": [{"id": "y", "title": "Y", "date": "2026-12-28"}]},
            ]
        }
        logs_doc = {
            "logs": [
                {"version": f"U1.7.{i}", "date": f"2026-02-{i + 1:02d}", "status": "FEATURE", "description": f"Release {i}"}
                for i in range(10)
            ]
        }
        xml_text, count = seo_feeds.render_atom_feed_xml(projects_doc, logs_doc, "https://azustock.com", max_entries=30)
        self.assertEqual(count, 30)
        root = ET.fromstring(xml_text)
        self.assertEqual(root.tag, f"{ATOM_TAG}feed")
        entries = root.findall(f"{ATOM_TAG}entry")
        self.assertEqual(len(entries), 30)
        self.assertEqual(entries[0].findtext(f"{ATOM_TAG}title"), "[FEATURE] U1.7.9")
        first_link = entries[0].find(f"{ATOM_TAG}link").attrib["href"]
        self.assertEqual(first_link, "https://azustock.com/?sys=changelog&v=U1.7.9")
        self.assertEqual(root.findtext(f"{ATOM_TAG}updated"), "2026-02-10T00:00:00+08:00")

        for leaked in ("undated", "wip_art", "sens_art", "wip_p", "hid_p"):
            self.assertNotIn(leaked, xml_text)

        # Deduplicated categories on article entries
        art_entry = next(e for e in entries if "Art <" in (e.findtext(f"{ATOM_TAG}title") or ""))
        cats = [c.attrib["term"] for c in art_entry.findall(f"{ATOM_TAG}category")]
        self.assertEqual(cats, ["Tag1", "Note"])

    def test_render_atom_feed_empty_fallback(self):
        xml_text, count = seo_feeds.render_atom_feed_xml({"projects": []}, {"logs": []}, "https://azustock.com")
        self.assertEqual(count, 0)
        root = ET.fromstring(xml_text)
        self.assertEqual(root.findtext(f"{ATOM_TAG}updated"), seo_feeds.FALLBACK_ATOM_UPDATED)

    def test_atom_feed_reserves_article_slots_against_frequent_changelogs(self):
        projects_doc = {
            "projects": [{
                "id": "p", "title": "P",
                "articles": [{"id": f"a{i}", "title": f"Art {i}", "date": f"2025-01-{i+1:02d}"} for i in range(7)],
            }]
        }
        logs_doc = {
            "logs": [{"version": f"U2.0.{i}", "date": f"2026-12-{(i%28)+1:02d}", "status": "FIX"} for i in range(40)]
        }
        xml_text, count = seo_feeds.render_atom_feed_xml(projects_doc, logs_doc, "https://azustock.com", max_entries=30, reserved_articles=15)
        self.assertEqual(count, 30)
        root = ET.fromstring(xml_text)
        links = [e.find(f"{ATOM_TAG}link").attrib["href"] for e in root.findall(f"{ATOM_TAG}entry")]
        art_links = [u for u in links if "/api/p/" in u]
        self.assertEqual(len(art_links), 7)

    def test_share_html_task_adds_noindex_only_when_requested(self):
        import generate_projects
        pub_html = generate_projects.ShareHtmlTask(
            html_path="api/p/index.html", title="Pub", description="D", target_url="/?p=p", share_url=f"{SITE_URL}/api/p/index.html", noindex=False
        ).render()
        hid_html = generate_projects.ShareHtmlTask(
            html_path="api/h/index.html", title="Hid", description="D", target_url="/?p=h", share_url=f"{SITE_URL}/api/h/index.html", noindex=True
        ).render()
        self.assertIn('<meta name="robots" content="noindex, follow">', pub_html)
        self.assertIn('<link rel="canonical" href="https://azustock.com/?p=p">', pub_html)
        self.assertIn('<meta name="robots" content="noindex, nofollow">', hid_html)
        self.assertNotIn('rel="canonical"', hid_html)
        # Redirect script and OG tags remain intact on non-public share pages
        self.assertIn("window.location.replace", hid_html)
        self.assertIn('property="og:title"', hid_html)

    def test_live_snapshot_excludes_hidden_locked_and_sensitive(self):
        ap_path = REPO_ROOT / "all_projects.json"
        cl_path = REPO_ROOT / "changelogs.json"
        if not (ap_path.is_file() and cl_path.is_file()):
            self.skipTest("Snapshot JSON files missing")
        ap = json.loads(ap_path.read_text(encoding="utf-8"))
        cl = json.loads(cl_path.read_text(encoding="utf-8"))

        sitemap_xml, url_count = seo_feeds.render_sitemap_xml(ap, SITE_URL, logs_doc=cl)
        feed_xml, entry_count = seo_feeds.render_atom_feed_xml(ap, cl, SITE_URL)
        self.assertGreater(url_count, 10)
        self.assertGreater(entry_count, 0)
        self.assertLessEqual(entry_count, seo_feeds.DEFAULT_MAX_FEED_ENTRIES)

        for secret in ("?p=mind", "?p=experiment", "a=mdtest", "a=visit"):
            self.assertNotIn(secret, sitemap_xml)
        for secret in ("/api/mind/", "/api/experiment/", "/api/azusa/mdtest/", "/api/storyOFdiary/visit/"):
            self.assertNotIn(secret, feed_xml)
        # Default SPA sitemap includes public articles and excludes WIP until include_wip=True
        self.assertIn("https://azustock.com/?p=note&amp;a=changer", sitemap_xml)
        self.assertNotIn("?p=storyOFdiary", sitemap_xml)
        wip_sitemap, _ = seo_feeds.render_sitemap_xml(
            ap, SITE_URL, logs_doc=cl, seo_config={"sitemap": {"include_wip": True}}
        )
        self.assertIn("https://azustock.com/?p=storyOFdiary", wip_sitemap)
        self.assertNotIn("/api/storyOFdiary/", feed_xml)

    def test_site_config_syncs_404_theme_prepaint(self):
        from tools.config import site_config as sc
        import shutil
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "tools/config").mkdir(parents=True)
            for rel in ("tools/config/site_config.json", "tools/config/svgs.json", "main.js", "style.css", "index_local.html", "404.html"):
                shutil.copy2(REPO_ROOT / rel, root / rel)
            # Stale 404.html is detected by check=True and synced by inject()
            p404 = root / "404.html"
            p404.write_bytes(p404.read_text(encoding="utf-8").replace('data-theme="dark"', 'data-theme="stale"', 1).encode("utf-8"))
            with self.assertRaisesRegex(ValueError, "404.html"):
                sc.inject(root=root, check=True, minify=False)
            changed = sc.inject(root=root, check=False, minify=False)
            self.assertIn("404.html", changed)
            self.assertEqual(sc.inject(root=root, check=True, minify=False), [])


class SeoValidationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.version = "U1.7.0"
        self.put("main.min.js", f'const CONFIG={{VERSION:"{self.version}",DEBUG_FETCH_DELAY:0}};')
        self.put("style.min.css", "body{color:#fff}")
        self.put(
            "index.html",
            '<link rel="manifest" href="/assets/site.webmanifest">'
            '<link rel="icon" href="assets/favicon.svg?v=1">'
            '<link rel="alternate" type="application/atom+xml" title="Feed" href="./feed.xml">'
            '<link rel="stylesheet" href="style.min.css"><script src="main.min.js"></script>'
            f'<span id="sys-version">{self.version}</span>',
        )
        self.put("404.html", '<!DOCTYPE html><html><head><meta name="robots" content="noindex"></head><body>404</body></html>')
        self.put("assets/favicon.svg", "<svg/>")
        self.put("assets/icon.png", "icon")
        self.put(BANNER_PATH, "og")
        self.put("assets/site.webmanifest", json.dumps({"icons": [{"src": "./icon.png"}], "start_url": "/", "scope": "/", "id": "/"}))
        for page in (
            "api/pub/index.html",
            "api/pub/a1/index.html",
            "api/pub/wip/index.html",
            "api/secret/index.html",
            "api/secret/s1/index.html",
        ):
            robots = '<meta name="robots" content="noindex, nofollow">' if "/secret/" in page else ""
            self.put(page, f'{robots}<meta property="og:url" content="{SITE_URL}/{page}"><meta property="og:image" content="{SITE_URL}/{BANNER_PATH}">')
        for content in ("api/pub/a1/contents.json", "api/pub/wip/contents.json", "api/secret/s1/contents.json"):
            self.put(content, json.dumps({"content": "Hello"}))
        self.projects_doc = {
            "categories": [{"id": "c"}],
            "projects": [
                {
                    "id": "pub",
                    "category": "c",
                    "title": "Public",
                    "date": "2026-12-01",
                    "articles": [
                        {"id": "a1", "title": "A1", "date": "2026-12-02", "content_path": "./api/pub/a1/contents.json"},
                        {"id": "wip", "title": "WIP", "is_wip": True, "date": "2026-12-03", "content_path": "./api/pub/wip/contents.json"},
                    ],
                },
                {
                    "id": "secret",
                    "category": "c",
                    "title": "Secret",
                    "is_hidden": True,
                    "articles": [
                        {"id": "s1", "title": "S1", "date": "2026-12-04", "content_path": "./api/secret/s1/contents.json"},
                    ],
                },
            ],
        }
        self.put("all_projects.json", json.dumps(self.projects_doc))
        self.put("logs/U1.7.0/detail.json", json.dumps({"version": self.version, "status": "MAJOR", "date": "2026-12-05"}))
        self.put("logs/U1.7.0/update.md", "# [MAJOR] Public release")
        self.put("logs/U1.6.9/detail.json", json.dumps({"version": "U1.6.9", "status": "FIX", "date": "2026-12-01", "hidden": True}))
        self.put("logs/U1.6.9/update.md", "# [FIX] Hidden internal")
        self.put("version.json", json.dumps({"version": self.version}))
        entries, _ = release.collect_log_entries(self.root / "logs")
        logs_index = []
        for folder, ver, detail in entries:
            rec = release.public_log_record(folder, ver, detail)
            if rec is None:
                continue
            chunk_rel = f"api/_changelogs/{rec['id']}.json"
            chunk = self.put(chunk_rel, json.dumps({"content": rec["content"]}, ensure_ascii=False))
            chunk_hash = hashlib.sha256(chunk.read_bytes()).hexdigest()[:16]
            logs_index.append({
                "id": rec["id"], "version": rec["version"], "date": rec["date"],
                "status": rec["status"], "description": rec["description"], "group": rec["group"],
                "content_path": f"./{chunk_rel}?v={chunk_hash}",
            })
        self.logs_doc = {"groups": release.load_log_groups(self.root / "logs"), "logs": logs_index}
        self.put("changelogs.json", json.dumps(self.logs_doc))
        for name in release.OPTIONAL_FILES:
            self.put(name, "feature")
        seo_feeds.generate_seo_files(self.root, self.projects_doc, self.logs_doc, SITE_URL)
        self.put("data_version.json", json.dumps({
            key: hashlib.sha256((self.root / path).read_bytes()).hexdigest()[:16]
            for key, path in release.DATA_VERSION_FILES.items()
        }))

    def put(self, rel, text):
        dest = self.root / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(text.encode("utf-8"))
        return dest

    def test_valid_seo_files_pass(self):
        stage = site.prepare_public_site(self.root)
        site.verify_public_site(stage, self.root)

    def test_missing_core_seo_files_rejected(self):
        for fname in ("404.html", "robots.txt", "sitemap.xml", "feed.xml"):
            with self.subTest(fname=fname):
                stage = site.prepare_public_site(self.root)
                (stage / fname).unlink()
                with self.assertRaisesRegex(ValueError, f"Missing or empty {fname}"):
                    site.verify_public_site(stage, self.root)

    def test_sitemap_rejects_leaked_hidden_url(self):
        leaked = (
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            f'<urlset xmlns="{seo_feeds.SITEMAP_NS}">\n'
            f'  <url><loc>{SITE_URL}/</loc></url>\n'
            f'  <url><loc>{SITE_URL}/api/secret/s1/index.html</loc></url>\n'
            '</urlset>\n'
        )
        self.put("sitemap.xml", leaked)
        with self.assertRaisesRegex(ValueError, "non-public"):
            site.verify_public_site(site.prepare_public_site(self.root), self.root)

    def test_sitemap_rejects_malformed_xml_and_duplicates(self):
        self.put("sitemap.xml", "<urlset><broken>")
        with self.assertRaisesRegex(ValueError, "Invalid XML in sitemap.xml"):
            site.verify_public_site(site.prepare_public_site(self.root), self.root)

        dup = (
            f'<urlset xmlns="{seo_feeds.SITEMAP_NS}">'
            f'<url><loc>{SITE_URL}/</loc></url>'
            f'<url><loc>{SITE_URL}/</loc></url></urlset>'
        )
        self.put("sitemap.xml", dup)
        with self.assertRaisesRegex(ValueError, "Duplicate <loc>"):
            site.verify_public_site(site.prepare_public_site(self.root), self.root)

    def test_feed_rejects_wip_and_hidden_changelog(self):
        wip_feed = (
            f'<feed xmlns="{seo_feeds.ATOM_NS}">'
            f'<title>T</title><id>{SITE_URL}/feed.xml</id><updated>2026-12-05T00:00:00Z</updated>'
            f'<entry><title>WIP</title><id>{SITE_URL}/api/pub/wip/index.html</id>'
            f'<link href="{SITE_URL}/api/pub/wip/index.html"/>'
            '<updated>2026-12-03T00:00:00Z</updated></entry></feed>'
        )
        self.put("feed.xml", wip_feed)
        with self.assertRaisesRegex(ValueError, "non-public"):
            site.verify_public_site(site.prepare_public_site(self.root), self.root)

        hidden_log_feed = (
            f'<feed xmlns="{seo_feeds.ATOM_NS}">'
            f'<title>T</title><id>{SITE_URL}/feed.xml</id><updated>2026-12-05T00:00:00Z</updated>'
            f'<entry><title>Hidden</title><id>{SITE_URL}/?sys=changelog&amp;v=U1.6.9</id>'
            f'<link href="{SITE_URL}/?sys=changelog&amp;v=U1.6.9"/>'
            '<updated>2026-12-01T00:00:00Z</updated></entry></feed>'
        )
        self.put("feed.xml", hidden_log_feed)
        with self.assertRaisesRegex(ValueError, "non-public changelog"):
            site.verify_public_site(site.prepare_public_site(self.root), self.root)

    def test_robots_and_404_directives_enforced(self):
        self.put("robots.txt", "User-agent: *\nAllow: /\n")
        with self.assertRaisesRegex(ValueError, "Sitemap"):
            site.verify_public_site(site.prepare_public_site(self.root), self.root)

        seo_feeds.generate_seo_files(self.root, self.projects_doc, self.logs_doc, SITE_URL)
        self.put("404.html", "<!DOCTYPE html><html><head><title>404</title></head><body>404</body></html>")
        with self.assertRaisesRegex(ValueError, "noindex"):
            site.verify_public_site(site.prepare_public_site(self.root), self.root)

    def test_non_public_share_page_missing_noindex_rejected(self):
        self.put("api/secret/s1/index.html", f'<meta property="og:url" content="{SITE_URL}/api/secret/s1/index.html"><meta property="og:image" content="{SITE_URL}/{BANNER_PATH}">')
        with self.assertRaisesRegex(ValueError, "noindex"):
            site.verify_public_site(site.prepare_public_site(self.root), self.root)


    def test_render_notifications_json_filters_sorts_and_caps(self):
        projects_doc = {
            "categories": [{"id": "prog", "title": "Programming"}],
            "projects": [
                {
                    "id": "pub",
                    "title": "Public",
                    "articles": [
                        {"id": "a1", "title": "A1", "date": "2026-12-25", "description": "desc1"},
                        {"id": "wip", "title": "WIP", "date": "2026-12-29", "is_wip": True},
                        {"id": "hid", "title": "Hidden", "date": "2026-12-29", "is_hidden": True},
                        {"id": "key", "title": "Locked", "date": "2026-12-29", "required_key": "K"},
                        {"id": "sen", "title": "Sensitive", "date": "2026-12-29", "is_sensitive": True},
                        {"id": "nodate", "title": "NoDate"},
                    ],
                },
                {
                    "id": "standalone",
                    "title": "Standalone",
                    "category": "prog",
                    "date": "2026-12-30",
                    "description": "tool",
                    "articles": [],
                },
                {
                    "id": "secret_proj",
                    "title": "Secret",
                    "date": "2026-12-31",
                    "required_key": "K",
                    "articles": [],
                },
            ],
        }
        logs_doc = {
            "logs": [
                {"id": "U1.8.2", "version": "U1.8.2", "date": "2026-12-26", "description": "v2"},
                {"id": "U1.8.2.1", "version": "U1.8.2.1", "date": "2026-12-28", "description": "internal"},
                {"id": "U1.8.1", "version": "U1.8.1", "date": "2026-12-21", "description": "v1"},
                {"id": "U1.8.0", "version": "U1.8.0", "date": "2026-12-16", "description": "v0"},
                {"id": "U1.7.9", "version": "U1.7.9", "date": "2026-12-10", "description": "cap-out"},
                {"id": "U1.9.0", "version": "U1.9.0", "date": "2026-12-31", "hidden": True},
            ]
        }
        raw_json, count = seo_feeds.render_notifications_json(projects_doc, logs_doc, expire_days=14)
        doc = json.loads(raw_json)
        self.assertEqual(doc["generated_at"], "2026-12-30")
        self.assertEqual(doc["expire_days"], 14)
        self.assertEqual(count, 2)
        ids = [it["id"] for it in doc["items"]]
        self.assertEqual(ids, ["proj:standalone", "art:pub/a1"])

    def test_notifications_rejects_non_public_and_invalid(self):
        bad_wip = json.dumps({
            "generated_at": "2026-12-05",
            "expire_days": 14,
            "items": [{
                "id": "art:pub/wip",
                "kind": "article",
                "title": "WIP",
                "subtitle": "Public",
                "desc": "",
                "date": "2026-12-03",
                "url": "?p=pub&a=wip",
            }],
        })
        self.put("notifications.json", bad_wip)
        self.put("data_version.json", json.dumps({
            k: hashlib.sha256((self.root / path).read_bytes()).hexdigest()[:16]
            if (self.root / path).is_file() else ""
            for k, path in release.DATA_VERSION_FILES.items()
        }))
        with self.assertRaisesRegex(ValueError, "non-public target"):
            site.verify_public_site(site.prepare_public_site(self.root), self.root)

        bad_log = json.dumps({
            "generated_at": "2026-12-05",
            "expire_days": 14,
            "items": [{
                "id": "log:U1.6.9",
                "kind": "changelog",
                "title": "U1.6.9",
                "subtitle": "版本更新",
                "desc": "",
                "date": "2026-12-01",
                "url": "?sys=changelog&v=U1.6.9",
            }],
        })
        self.put("notifications.json", bad_log)
        self.put("data_version.json", json.dumps({
            k: hashlib.sha256((self.root / path).read_bytes()).hexdigest()[:16]
            if (self.root / path).is_file() else ""
            for k, path in release.DATA_VERSION_FILES.items()
        }))
        with self.assertRaisesRegex(ValueError, "Invalid kind"):
            site.verify_public_site(site.prepare_public_site(self.root), self.root)


if __name__ == "__main__":
    unittest.main()
