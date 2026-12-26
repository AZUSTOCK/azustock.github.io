"""Unit tests for SPA canonical sitemap rules, media/PDF robots rules, and site_config SEO validation.

Note: SEO & Sitemap Studio UI/HTTP server has migrated to AzuWorkflows (/seo-studio);
this module retains main_page's build-time seo_feeds & site_config rule tests.
"""
from __future__ import annotations

import unittest

from tools.build import seo_feeds
from tools.config import site_config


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


    def test_include_articles_whitelist_and_block_source_files(self):
        projects_doc = {
            "projects": [
                {
                    "id": "demo",
                    "title": "Demo",
                    "date": "2026-10-01",
                    "articles": [
                        {"id": "a1", "title": "A1", "date": "2026-10-02"},
                        {"id": "a2", "title": "A2", "date": "2026-10-03"},
                    ],
                }
            ]
        }
        cfg = {
            "sitemap": {
                "include_projects": True,
                "include_articles": False,
                "overrides": {"demo/a2": {"include": True}},
            },
            "robots": {
                "block_source_files": True,
            },
        }
        seo_feeds.validate_seo_config(cfg)
        site_config._validate_seo(cfg)
        xml_text, count = seo_feeds.render_sitemap_xml(projects_doc, "https://azustock.com", seo_config=cfg)
        self.assertEqual(count, 3)  # home, demo, demo/a2
        self.assertIn("?p=demo&amp;a=a2", xml_text)
        self.assertNotIn("?p=demo&amp;a=a1", xml_text)
        robots = seo_feeds.render_robots_txt("https://azustock.com", seo_config=cfg)
        self.assertIn("Disallow: /*.md$\n", robots)
        self.assertIn("Disallow: /tools/\n", robots)
        self.assertNotIn("all_projects.json", robots)


if __name__ == "__main__":
    unittest.main()
