## Main Site UI & Navigation

### adjust
1. Replaced `.modal-top-bar` title/TOC fade-out `scale(0.92)` with an `8px` vertical float transition, skipped top-bar animation when returning from an article to project index, locked `.modal-content` scrollbar gutter (`overflow-y: scroll`) and integer top-bar padding (`1.25rem`) to prevent SVG shift across different-length articles, and deduplicated top-bar `.content-fade-out` CSS rules (`style.css`, `08_routing_modals.js`, `main.js`).
2. Kept the article end-marker (`▲`) pinned cleanly to the bottom of the page alongside prev/next navigation (`08_routing_modals.js`, `main.js`).
3. Simplified project and article browser tab titles by omitting the repeated site-name suffix (`08_routing_modals.js`, `main.js`).

### fix
1. Added defensive `.tab-panel` guards and fixed vertical jitter on tabbed article pages by measuring unscaled `offsetHeight` and deferring post-transition height sync (`06_markdown_tabs.js`, `08_routing_modals.js`, `main.js`).
2. Switched `.sys-progress-bar` progress rendering from `scaleX(...)` to `clip-path: inset(...)` to eliminate horizontal glow-shadow distortion at low scroll progress (`04_ui_controls.js`, `style.css`, `main.js`).

## SEO & Build Pipeline

### add
1. Added `sitemap.include_articles` whitelist toggle, configurable `sitemap.lock_rules` evaluation, and `robots.block_source_files` to `tools/build/seo_feeds.py` and `tools/tests/test_seo_studio.py`.

### change / update
1. Applied Option A SEO strategy and explicit `seo.sitemap.lock_rules` in `tools/config/site_config.json`, regenerating `sitemap.xml` and `robots.txt`.
2. Batched `git log` tool-version snapshot scanning in `tools/common/web_server.py`, cutting `generate_projects.py` snapshot scan time from >10s to sub-second.
3. Wired `configure_hash_cache()` / `flush_hash_cache()` in `generate_projects.py` and `tools/common/build_cache.py` so `tools/.cache/asset_hash_cache.json` is actively reused across local builds.

### remove
1. Migrated legacy SEO & Sitemap Studio UI/server to AzuWorkflows (`/seo-studio`), removing the `seo_studio` watch entry from `tools/common/web_server.py`.

## Local Web Tools & Content Studio

### refactor
1. Refactored Content Studio Tab blocks into composable wrapper blocks (`tabs_start` / `tab_panel_head` / `tabs_end`) supporting arbitrary nested blocks, auto-incremented `data-group` IDs, and sticky independently collapsible inner tab panels (`parser.js`, `blocks.js`, `studio.css`).
2. Consolidated Content Studio's sticky toolbar into 3 compact drawers and unified all `<textarea>` expand toggles into `.vblock-actions` with single-line auto-fit height and re-render state preservation (`blocks.js`, `studio.css`).

### add
1. Added legacy `<div id="lang-zh|en|ja">` parsing into `lang` / `lang_start`+`lang_end` blocks and clearer `頁籤名稱` hints on `tab_panel_head` (`parser.js`, `blocks.js`).
2. Added bi-directional Tab-aware preview sync in `preview_frame.html`: left-side edits/selection auto-switch the target `.tab-panel`, and inspect-mode clicks on `.tab-btn` or inner elements switch the preview tab and jump directly to the matching block.
3. Enhanced Site Config Editor with browsable path controls and custom sensitive-template deletion.
