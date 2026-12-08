## Frontend (Site & UX)

### refactor
1. Split `src/js/08_routing_modals.js` by extracting `src/js/08b_system_modals.js` (10 modules) and updated `guide/js_architecture_guide.md`.
2. Unified media rendering/retry via `window.buildMediaElementHtml()` and batched `syncSpoilerLayout()` into write-read-write phases.
3. Extracted shared Mermaid, marquee, motion-preference, fetch-timeout, and kotoba helpers; consolidated `#portfolio-sections .grid` scroll-mask CSS rules.

### add
1. Added 5-click homepage title kotoba unlock with deduplicated `(unlocked/total · NEW)` progress.
2. Added `prefers-reduced-motion` and background-tab (`body.is-page-hidden`) animation pausing.
3. Added automatic scoped changelog tabs (`enhanceChangelogScopeTabs()`) and a shared scrollable tab bar with edge fades, jump picker (`.tab-picker-btn`), and `Escape` close chaining.
4. Added a standalone `404.html` (`noindex`, bilingual prompt, `THEME_MAP` pre-paint theme sync, safe path display, and conditional back button).
5. Added Atom 1.0 feed autodiscovery (`./feed.xml`), build-time reading stats (`.article-reading-stats`), and LRU resume-reading progress toasts (`azu_reading_progress_v1`).
6. Added conditional `<meta name="robots" content="noindex, nofollow">` on non-public share pages (`is_hidden`, `required_key`, `lock_mode: "hidden"`, `is_sensitive`).

### change / update
1. Redesigned fullscreen-menu footer buttons with a 3-dot text-scale indicator and trimmed outer glow on `.tag.status-tag`.
2. Tuned modal page-switch transitions (`scale(0.92)`, resting GPU layers) and upgraded large-article loading with lazy PDFs and serialized `IntersectionObserver` Mermaid rendering.
3. Refined homepage horizontal card-edge fades, mobile card pins, width-proportional marquee speed (`syncMarqueeDuration()`), and modal navigation scroll-progress cleanup.

### fix
1. Eliminated topbar/modal subpixel jitter, restored tooltip `z-index`, and fixed the `applyTheme()` `color-scheme` loop.
2. Fixed long-article/sticky-tab TOC jump offsets, lazy Mermaid height compensation, `initJumpToast()`, and marquee teleport/NaN/hover edge cases.
3. Fixed media retry null errors, `?retry=` hash placement, `response.ok` guards, link escaping, Mermaid cleanup leaks, and tab-bar overflow width calculation.

### remove
1. Removed unused CSS/JS tokens, dead selectors, redundant modal calls, unused `--card` in `404.html`, and legacy `i18n.js` / `locales/`.

## Tooling & Build Pipeline

### refactor
1. Adopted shared `atomic_write()`, delegated `markdown_code`, `paths`, WebP/bundle, and Recycle Bin helpers to `azu-workflows` with offline fallbacks, and migrated `launcher.py` to `serve_local_http()`.
2. Expanded `tool_core.js` / `tool_theme.js` shared utilities, refactored high-complexity build/config/sync helpers, deduplicated `track_keys` DNF extraction, and shared date/visibility/diff/KPI helpers across tools.

### add
1. Added `atomic_io.py`, schema v2 `tools/.azu_lib_manifest.json` (`hybrid` sync), `.gitattributes` slim release rules, and `repo_guard --forbid-ori` in `deploy.yml`.
2. Added `tools/build/seo_feeds.py` generating `robots.txt` (blocking 20 AI crawlers), `sitemap.xml`, and Atom 1.0 `feed.xml` (reserving 15 public article slots) with zero-leak release validation.
3. Added `tools/build/reading_stats.py` (`380 cpm` CJK / `200 wpm` Latin) to compute `word_count` and `read_minutes` during builds.
4. Added key dependency graph & Tarjan SCC deadlock diagnostics (`track_keys.py` + `tracker.html`) and quarantine-backed orphan media cleaner (`track_media.py`).
5. Added Content Studio batch tools (`studio_tools.py`): tag autocomplete & batch rename, cross-article search/replace with diff preview and backup restore, internal anchor picker, content health audit, and batch `detail.json` normalization.
6. Added `tools/site_preview.py` (no-cache local static site live preview with `404.html` fallback), `tools/deployment/pre_release_check.py` (one-click pre-release chain), `svg_auditor` / `link_checker` / `site_health_check` tasks, and full `i18n.en` translations in local-first `tools/hub_config.json`.
7. Added `Ctrl/Cmd+S` & `beforeunload` guards, unified `Esc` modal closing in `tool_core.js`, drag-and-drop list reordering in `Site Config Editor` and `UI Live Studio`, synced tool themes, compact Hub iframe close button, and 38 new regression tests (`171/171` passing).

### change / update
1. Compacted staged `all_projects.json` / `changelogs.json` in `prepare_public_site.py` while keeping local files formatted, and synced `build_cache.py`, `markdown_code.py`, `json_utils.py`, `diff_ui.js`, and `markdown.js` via Shared Library.
2. Accelerated builds via pruned single-pass walks, `detail.json` memoization, and persistent SHA-256 disk cache; updated `.gitignore` / `.gitattributes` to exclude generated SEO files and backups.
3. Upgraded `tool_theme.js` to sync Hub custom palettes, grouped Content Studio batch actions into a `Batch Tools` dropdown, polished light-theme contrast/scrollbars across Content Studio (`preview_frame.html` theme sync), Tracker, and Site Config Editor, and updated `tools/tests/run_tests.py` to emoji-free subcategory table output (defaulting to built-in `table`).

### fix
1. Fixed Hub/Content Studio theme and sidebar state bugs, `markdown.js` URL double-escaping, `json_utils.py` compatibility, `UIStudioEngine.save()` modular sync, and `version_bridge` loader isolation.
2. Fixed Content Studio/Tracker audit bugs (`read_guide_doc` import, `build_key_graph` globals, CRLF/BOM double batch restore, `blocks.js` `extLinkSm` icon ref, `preview_frame.html` theme tokens).
3. Fixed Windows `WinError 10053` on early 403/400 POST responses by draining small request bodies in `LocalToolHandler._read_json_body()`.

### remove
1. Retired duplicate local bridge wrappers (`text_inspector.py`, `image_tool.py`, `webp_converter.py`, and legacy `tools/check_exif/`) in favor of native `azu-workflows` Hub tools, and removed dead code/configs/empty backup folders.
