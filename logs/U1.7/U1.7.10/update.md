## add
1. Added a global Frosted Glass + smart Keycap (`<kbd>`) tooltip controller to `tools/common/assets/tool_core.js` (auto-injected across all local web tools via `tools/common/web_server.py`) with button-center-clamped arrow alignment, viewport-edge flipping, and automatic shortcut keycap badges.
2. Added safe module-level parallel execution (`-j`/`--jobs`, auto-scaling up to 6 workers with `-j 1` / `AZU_TEST_JOBS=1` sequential fallback) to `tools/tests/run_tests.py`.
3. Added a Pointer Events drag-and-drop engine (`azuBindPointerDrag` and upgraded `azuBindDragReorder`) in `tools/common/assets/tool_core.js` with live mouse-wheel scrolling during drag, smooth `requestAnimationFrame` edge auto-scroll, floating ghost pills, and `Escape` cancellation across Content Studio (blocks, gallery items, project groups, sidebar tree), Site Config Editor, and UI Live Studio.
4. Added dedicated user guides (`guide/site_config_editor_guide.md` and `guide/tracker_guide.md`) and wired `/api/guide` plus in-tool Guide modals (`#btn-guide` / `#guide-modal`) into `Site Config Editor` and `Tracker Manager` so all 5 site-local tools provide built-in documentation.
5. Added Traditional Chinese titles/summaries paired with `i18n.en` translations for all 11 guides in `tools/hub_config.json`, and registered the two new guides in `tools/.azu_versions.json` and `guide/README.md`.

## change / update
1. Added an optional `poll_interval` parameter (default `0.5s`) to `attach_auto_close()` in `tools/common/web_server.py` and switched local HTTP test servers (`test_content_studio.py`, `test_content_studio_phase4.py`, `test_tools_suite.py`, `test_tracker_phase3.py`) to `poll_interval=0.02`, cutting full local unit-test runtime by ~75% without altering production behavior or assertions.
2. Accelerated `tools/tests/run_tests.py` with module-level parallel execution (`-j`/`--jobs` via `ProcessPoolExecutor`) and added optional `poll_interval` tuning (`0.02s`) to `attach_auto_close()` in `tools/common/web_server.py` for HTTP test suites.
3. Synced `tools/site_preview.py` and `tools/site_preview_shell.html` with AzuWorkflows and registered `site_preview` in `tools/.azu_lib_manifest.json` (`path_map` + hashes) for automated Shared Library version tracking.
4. Aligned `.github/workflows/release-from-logs.yml` with AzuWorkflows Setup Wizard's manual-dispatch mode so all 3 site workflows (`deploy.yml`, `discord-release.yml`, `release-from-logs.yml`) support 100% round-trip visual editing and drift detection.
5. Standardized tool/platform brand display names to **AzuWorkflows** across `tools/hub_config.json`, `tools/launcher.html`, `tools/TOOL_SETUP_GUIDE.md`, `guide/bat_launchers_guide.md`, and `content/credits.md` while preserving Git repository slugs and filesystem paths.
6. Added automatic history pruning (`MAX_HISTORY_BACKUPS = 5`, `_prune_history()`) in `tools/tracker/tracker_web.py` so `tools/tracker/backups/web/` keeps only the latest 5 operation snapshots.

## fix
1. Preserved `track_keys.py` module globals (`results`, `scan_info`, `scanned`) in a `finally` block inside `build_key_graph()`.
2. Allowed `restore_batch_backup()` in `tools/content_studio/studio_tools.py` to accept the LF-normalized `restored_sha` hash so CRLF/BOM files can be restored repeatedly without false conflict errors.
3. Restored `cursor: grab` / `grabbing` on `.row-card .row-head` in `tools/config/site_config_editor.html` after Pointer Events migration and removed unreachable legacy HTML5 internal-reorder branches in `tools/content_studio/assets/blocks.js`.
4. Fixed module global restoration in `build_key_graph()` (`tools/tracker/track_keys.py`) and hash verification in `restore_batch_backup()` (`tools/content_studio/studio_tools.py`).
5. Routed `TrackerHandler.reply(..., html=True)` through `self._send_html(...)` in `tools/tracker/tracker_web.py` so `Tracker Manager` receives shared `window.azuRenderMarkdown`, theme sync, version, and heartbeat scripts for formatted in-tool guide rendering.
6. Updated `tools/site_preview.py` (and `tools/.azu_lib_manifest.json` hash) with the `tools.build.bundle_frontend` fallback so standalone local preview auto-bundles `main.js` cleanly.