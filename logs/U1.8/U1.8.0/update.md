## Local Web Tools & UI

### change / update
1. Synced `tools/common/assets/shared_ui.js` with `AzuWorkflows` (splitters, block drag-sort, `azuApiJson`, `azuDownloadFile`, custom date/color pickers, and dynamic `azuGetLang()` policy).
2. Applied themed date pickers (`azuEnhanceDateInput`) and color-swatch selects (`azuEnhanceColorSelect`) across `Content Studio`, `Site Config Editor`, and `Tracker Manager`, plus `100ms` debounce on theme table search.

### adjust
1. Hardened bare `1fr` CSS Grids to `minmax(0, 1fr)` and replaced hardcoded dark hex values with semantic theme tokens across all 4 local web tools.
2. Refined panel proportions, editor/diff heights, and `<details>` indicators (`展開 ▾` / `收合 ▴`) across `Site Config Editor`, `Content Studio`, `UI Studio`, and `Tracker Manager`.

### fix
1. Fixed `.azu-ta-toggle-btn` overlapping sticky section headers by lowering its `z-index` to `2`, raising sticky headers (`10`–`12`), and configuring `--azu-ta-sticky-top` offsets.

## Architecture, Build & Deployment

### refactor
1. Decoupled site build and local tools from `AzuWorkflows` via `tools/common/version_bridge.py` and offline `tools/common/_fallback/` modules, delegating `json_utils.py` atomic writes to `atomic_io`.
2. Consolidated hub config, version tracking, and launcher discovery under `.azuworkflows/` and `azu_project_hub.bat`, and slimmed `web_server.py` / `tool_core.js`.
3. Renamed the key-masking helper in `tools/tracker/track_keys.py` to `_mask_markdown_for_keys()` (keeping a compatibility alias).

### change / update
1. Updated `PATCH` status tag color to fixed `#64748B` in `site_config.json` and synced generated assets.
2. Hardened `prepare_public_site.py` and `.gitattributes` to exclude `azuworkflows/` and Windows metadata files (`desktop.ini`, `Thumbs.db`) from staging and release archives.
3. Aligned GitHub Actions workflows (`deploy.yml`, `discord-release.yml`, `release-from-logs.yml`) and project guides with `.azuworkflows/`.
4. Optimized Tracker scans with per-scan `scan_read_cache()` (eliminating 6x redundant disk reads) and hoisted regexes in `track_keys.py`.
5. Upgraded `tools/tests/run_tests.py` with preflight integrity/re-export/cross-repo `shared_ui.js` sync checks, root-cause failure grouping + hints, `--lf` / `-k` filtering, and categorized `SKIP` breakdowns.

### fix
1. Fixed `test_theme_changes_propagate` in `test_site_config.py` to validate `UPDATED` accent propagation and fixed `PATCH` isolation (174/174 tests passing).
2. Hardened `tools/content_studio/content_studio.py` re-exports (`PROJECTS_DIR`, `BACKUP_DIR`, `_item_sort_key` with `as` aliases and `__all__`) so linters cannot strip test-patched attributes.

### remove
1. Removed obsolete root `i18n.js` and redundant local `azuworkflows/` preview copies.
