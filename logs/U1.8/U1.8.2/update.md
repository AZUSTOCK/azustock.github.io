## SEO & Build Pipeline

### add
1. Added `sitemap.include_articles` whitelist toggle and `robots.block_source_files` (`/*.md$`, `/tools/`, `/src/`, `/locales/`, `/logs/`) to `tools/build/seo_feeds.py` and `tools/tests/test_seo_studio.py`.

### change / update
1. Applied Option A SEO strategy in `tools/config/site_config.json` and regenerated `sitemap.xml` (12 SPA URLs: home + 11 public projects) and `robots.txt` (blocking AI crawlers, source/dev dirs, non-image media, and `/projects/` while keeping `/api/` and images accessible for search thumbnails & OG cards).

### remove
1. Migrated SEO & Sitemap Studio UI/server to AzuWorkflows (`/seo-studio`), removing the legacy `seo_studio` watch entry from `tools/common/web_server.py` and decoupling `tools/tests/test_seo_studio.py` from `tools.seo_studio`.

## Local Web Tools

### change / update
1. Refactored Content Studio's sticky toolbar into 3 compact drawers with layout/typography polish and dead-code cleanup.
2. Enhanced Site Config Editor with browsable path controls, custom sensitive-template deletion, and footer cleanup.
