## refactor
1. Modular Frontend JS: Split `main.js` into ordered source modules (`src/js/01_config.js`–`09_bootstrap.js`) bundled automatically via `tools/build/bundle_frontend.py`.
2. Shared Backend Utilities: Unified `strict_json`, `atomic_write`, `minify_assets`, `web_server.py`, `backup_store.py`, and `expiration_check.py` across local tools and build pipelines.
3. Tools Hub Launcher: Removed runtime monkey-patching in `tools/launcher.py` by routing local web tools through the shared `web_server.py` helper.
4. Shared CI/CD Migration: Migrated GitHub Pages deployment and Discord release notifications to reusable workflows in `AZUSTOCK/azu-workflows`.
5. Externalized Console Output (`azucout`): Replaced the local `tools/common/cout.py` implementation with the PyPI `azucout` package (`tools/requirements.txt`), keeping `tools/common/cout.py` as a lightweight compatibility re-export.

## add
1. JS Architecture Guide & Hub TOC: Added `guide/js_architecture_guide.md` and an in-app table-of-contents guide modal in Azustock Tools Hub.
2. GitHub Sync Token Guide: Added `guide/github_sync_token_guide.md` (indexed in `guide/README.md` and Tools Hub) and clickable guide links in `tools/build/github_sync.py` 401/403/404 warnings.
3. Build Timing Integration: Integrated `azucout` timer helpers (`start_timer`, `end_timer`, `timer`) into `generate_projects.py` for step-by-step build timing.
4. Staging Dry-Run Flag: Added `--no-stage` option to `tools/deployment/prepare_public_site.py`.
5. Auto-Close Local Servers: Added browser heartbeat detection in `tools/common/web_server.py` and `tools/launcher.py` so closing the browser tab automatically stops local `.bat` servers and running child tools.

## change / update
1. License & Docs: Migrated root `LICENSE.md` and updated `guide/` verification checklists and color guides to reference `AZUSTOCK/azu-workflows`.
2. Config Flexibility: Relaxed `site_config.py` resource and sensitive-template constraints for easier maintenance.
3. Hub Scrollbars: Styled dark and light scrollbars consistently inside Azustock Tools Hub.

## fix
1. PWA PDF Return Reload: Prevented unexpected page reloads when returning from external PDF views in PWA mode.
2. Launcher `finally` Control Flow: Removed `return` inside the `finally` block of `LauncherManager.start_cli_task` in `tools/launcher.py` to resolve Pylance / PEP 765 warnings.

## remove
1. Legacy Files & Unused i18n: Removed unused `i18n.js`, `locales/`, legacy media HTML tools, and `clean_contents.py`.
2. Migrated Notification Scripts: Removed local `tools/notifications/`, `tools/tests/test_discord_release.py`, and the obsolete Discord color test in `test_site_config.py` after migrating to `AZUSTOCK/azu-workflows`.
