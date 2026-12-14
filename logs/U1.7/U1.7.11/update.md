## refactor
1. Consolidated AzuWorkflows-managed files (`hub_config.json`, `.azu_versions.json`, `.azu_lib_manifest.json`, `site_preview.py`, `site_preview_shell.html`, and `TOOL_SETUP_GUIDE.md`) from `tools/` into `.azuworkflows/`, updating path resolution in `tools/launcher.py`, `tools/common/web_server.py`, `.gitignore`, and `.gitattributes`.
2. Flattened `.article-header-wrapper` direct children (`src/js/08_routing_modals.js`, `style.css`, `main.js`), removed dead `.header-left` CSS rules and JS fallback selectors, and wrapped article body siblings into `.article-body-stage` for independent header/body transitions.

## add
1. Added dedicated user guides (`guide/site_config_editor_guide.md` and `guide/tracker_guide.md`) and wired `/api/guide` plus in-tool Guide modals (`#btn-guide` / `#guide-modal`) into `Site Config Editor` and `Tracker Manager` so all 5 site-local tools provide built-in documentation.
2. Added Traditional Chinese titles/summaries paired with `i18n.en` translations for all 11 guides in `.azuworkflows/hub_config.json`, and registered the two new guides in `.azuworkflows/.azu_versions.json` and `guide/README.md`.
3. Added `<meta name="description">`, `og:site_name`, and `WebSite` JSON-LD structured data to `index.html`, plus `<meta name="description">` to `SHARE_HTML_TEMPLATE` in `generate_projects.py` for search engine snippets and site name recognition.

## change / update
1. Synced `.azuworkflows/site_preview.py` and `.azuworkflows/site_preview_shell.html` with AzuWorkflows and registered `site_preview` in `.azuworkflows/.azu_lib_manifest.json` (`path_map` + hashes) for automated Shared Library version tracking.
2. Aligned `.github/workflows/release-from-logs.yml` with AzuWorkflows Setup Wizard's manual-dispatch mode so all 3 site workflows (`deploy.yml`, `discord-release.yml`, `release-from-logs.yml`) support 100% round-trip visual editing and drift detection.
3. Standardized tool/platform brand display names to **AzuWorkflows** across `.azuworkflows/hub_config.json`, `tools/launcher.html`, `.azuworkflows/TOOL_SETUP_GUIDE.md`, `guide/bat_launchers_guide.md`, and `content/credits.md` while preserving Git repository slugs and filesystem paths.
4. Added automatic history pruning (`MAX_HISTORY_BACKUPS = 5`, `_prune_history()`) in `tools/tracker/tracker_web.py` so `tools/tracker/backups/web/` keeps only the latest 5 operation snapshots.

## adjust
1. Updated `window.syncArticleHeaderLayout()` and `.article-header-wrapper` wrapping rules (`src/js/08_routing_modals.js`, `style.css`, `main.js`) so the reading-length flag and copy-link button stay on the same row when long article titles wrap on narrow screens, automatically compacting the button to icon-only if row 2 overflows.
2. Added `.pdf-action-btn` press feedback (`scale(0.975)`), desktop hover highlights across primary, secondary, danger, and cancel buttons, and responsive `.pdf-action-btn.cancel` sizing (full-width on touch devices, centered pill under `@media (hover: hover) and (pointer: fine)`).
3. Unified .resume-toast-btn.is-primary:hover / :focus-visible styling in style.css with .share-link-btn:hover (accent-2 fill, card text, and glow-1 shadow).
4. Added `azu_log_manager.bat` to `.gitignore` and `/azu_log_manager.bat export-ignore` to `.gitattributes`, and pruned migrated tool keys (`text_inspector`, `image_tool`, `webp_converter`) from `tools/tool_versions.json`.

## fix
1. Routed `TrackerHandler.reply(..., html=True)` through `self._send_html(...)` in `tools/tracker/tracker_web.py` so `Tracker Manager` receives shared `window.azuRenderMarkdown`, theme sync, version, and heartbeat scripts for formatted in-tool guide rendering.
2. Updated `.azuworkflows/site_preview.py` (and `.azuworkflows/.azu_lib_manifest.json` hash) with the `tools.build.bundle_frontend` fallback so standalone local preview auto-bundles `main.js` cleanly.
3. Eliminated `.header-right` layout and subpixel jitter during article switching (`src/js/08_routing_modals.js`, `style.css`, `main.js`): switched `syncArticleHeaderLayout()` from `getBoundingClientRect().width` to unscaled `offsetWidth`, added a `lastBodyWidth` guard in `modalBodyObserver` and `.share-link-btn.copied` skip guard, set `.article-header-wrapper` to `justify-content: flex-start`, decoupled `.article-header-wrapper` to pure slide (`--modal-header-out-transform`) while keeping `.article-body-stage` scale transitions, removed nested `translateZ(0)` / `will-change: background-position` / `geometricPrecision` re-rasterization triggers, and locked integer badge/button metrics.
4. Switched `.toc-dropdown` open/close transitions in `style.css` to pure `translate3d(0, -8px, 0)` without `scale(0.95)` and removed permanent `translate3d(0, 0, 0)` layers on `.toc-dropdown a` to eliminate subpixel jitter on TOC text and dividers.

## remove
1. Removed the redundant root `azu_log_manager.bat` launcher and unreferenced legacy `azu-workflows` bridge/HTML leftovers (`tools/media/image_tool.html`, `tools/media/image_tool.py`, `tools/media/webp_converter.py`, `tools/text_inspector.py`).