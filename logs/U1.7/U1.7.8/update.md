## refactor
1. Replaced the hand-rolled temporary-file write in `tools/media/webp_manifest.py` (`write_manifest()`) with shared `atomic_write()` from `tools/common/build_cache.py`.
2. Delegated all 6 public helpers in `tools/common/markdown_code.py`, pure filename/date/folder helpers in `tools/common/paths.py`, and Windows Recycle Bin deletion in `tools/content_studio/studio_ops.py` to `azu-workflows` with identical offline fallbacks.

## add
1. Added `tools/common/atomic_io.py` (zero-dependency atomic byte/text/JSON writes) and `tools/.azu_lib_manifest.json` (schema v2 `hybrid` manifest with `path_map`) so `azu-workflows` Shared Library tracks existing `tools/common/` files without renaming to `tools/_azu_base/`.
2. Added Section 5 to `tools/TOOL_SETUP_GUIDE.md` documenting Shared Library hybrid sync, `path_map`, and sparse-checkout bridge discovery.

## change / update
1. Synced 5 byte-identical shared files from `azu-workflows` (`atomic_io.py`, `json_utils.py`, `version_bridge.py`, `diff_ui.js`, and `assets/markdown.js`) and aligned `tools/common/build_cache.py` (parameterized disk hash cache defaulting to `CACHE_REL / "asset_hash_cache.json"`).
2. Upgraded `tools/common/version_bridge.py` to read `~/.azu_workflows_path`, cache `find_azu_workflows_root()` lookups (avoiding repeated disk reads in scan loops), recognize `tools/tool_runtime.py` alone (supporting CI `sparse-checkout: tools`), and expose unified `load_azu_module` / `load_azu_tool` / `run_azu_tool` alongside backward-compatible aliases.
3. Kept `.azu-shared-workflows` checked out across test, build, and staging steps in `.github/workflows/deploy.yml` with `AZU_WORKFLOWS_DIR` set, cleaning it up via an `if: always()` step afterward.
4. Added `window.azuEsc` alias in `tools/common/assets/tool_core.js` so shared `markdown.js` and `diff_ui.js` reuse the site's HTML escaper directly while keeping `window.azuEscapeHtml`.

## fix
1. Fixed missing URL attribute escaping (`href` / `data-guide-link`) in `tools/common/assets/markdown.js` without double-escaping query parameters (`&amp;amp;`).
2. Restored `object_pairs_hook`, `encoding`, and `OSError -> ValueError` compatibility in `tools/common/json_utils.py` with clean English error messages.
