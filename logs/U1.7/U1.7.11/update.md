## add
1. Added dedicated user guides (`guide/site_config_editor_guide.md` and `guide/tracker_guide.md`) and wired `/api/guide` plus in-tool Guide modals (`#btn-guide` / `#guide-modal`) into `Site Config Editor` and `Tracker Manager` so all 5 site-local tools provide built-in documentation.
2. Added Traditional Chinese titles/summaries paired with `i18n.en` translations for all 11 guides in `tools/hub_config.json`, and registered the two new guides in `tools/.azu_versions.json` and `guide/README.md`.

## change / update
1. Synced `tools/site_preview.py` and `tools/site_preview_shell.html` with AzuWorkflows and registered `site_preview` in `tools/.azu_lib_manifest.json` (`path_map` + hashes) for automated Shared Library version tracking.
2. Aligned `.github/workflows/release-from-logs.yml` with AzuWorkflows Setup Wizard's manual-dispatch mode so all 3 site workflows (`deploy.yml`, `discord-release.yml`, `release-from-logs.yml`) support 100% round-trip visual editing and drift detection.
3. Standardized tool/platform brand display names to **AzuWorkflows** across `tools/hub_config.json`, `tools/launcher.html`, `tools/TOOL_SETUP_GUIDE.md`, `guide/bat_launchers_guide.md`, and `content/credits.md` while preserving Git repository slugs and filesystem paths.
4. Added automatic history pruning (`MAX_HISTORY_BACKUPS = 5`, `_prune_history()`) in `tools/tracker/tracker_web.py` so `tools/tracker/backups/web/` keeps only the latest 5 operation snapshots.

## fix
1. Routed `TrackerHandler.reply(..., html=True)` through `self._send_html(...)` in `tools/tracker/tracker_web.py` so `Tracker Manager` receives shared `window.azuRenderMarkdown`, theme sync, version, and heartbeat scripts for formatted in-tool guide rendering.
2. Updated `tools/site_preview.py` (and `tools/.azu_lib_manifest.json` hash) with the `tools.build.bundle_frontend` fallback so standalone local preview auto-bundles `main.js` cleanly.
