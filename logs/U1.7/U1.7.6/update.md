## add
1. **Dynamic Per-Tool Versioning & Snapshot**: Added Git-Tag + `logs/` dynamic versioning (supporting 4-segment semver and single-pass batched `git log`) across all 6 web tools, 4 CLI tasks, and `guide/*.md`, plus automatic `tools/tool_versions.json` snapshot sync in `generate_projects.py` for non-Git (`Download ZIP`) environments.
2. **Tools Hub Version Overview & Keyboard Navigation**: Added clickable Hub version overview modal (with Markdown copy), `1`–`9` card selection with `Enter` launch/run and `Shift+Enter` stop, full 2D `↑↓←→` grid & `#hub-tabs` navigation, `Shift+Esc` return from tool iframes, and `×` quick-stop buttons in `#quick-switch-bar`.
3. **Multi-Theme `theme_icons` & Diff Comparison**: Added extensible `theme_icons` (image URL or `svg:<key>`) support across `site_config.py`, `src/js/09_bootstrap.js`/`main.js`, and `site_config_editor.html`, along with primary-vs-compare theme diff view and add/delete theme controls.
4. **Content Studio Editing Upgrades**: Added tolerant vertical-wrapper repair banner with diff confirmation, `展開輸入 / 收小輸入` on all textareas, live group color swatch/picker, color-coded inline syntax toolbar, sticky text-block toolbar, and individually collapsible Key/Track sub-cards.
5. **EXIF Inspector Bulk Action**: Added `一鍵確認全部` button in `check_exif.html`.
6. **Build, Deploy & Test Speedups**: Added multi-threaded GitHub API repo prefetching (`github_sync.prefetch_github_repos`), parallel SHA-256 inventory hashing & staging copy in `prepare_public_site.py`, split media/API caches in `deploy.yml`, and `azucout` bridge (`tools/common/cout.py`, `tools/tests/run_tests.py`).
7. **Expanded Unit Test Suite**: Added and consolidated domain test suites (`test_tools_suite.py`, `test_build_pipeline.py`) covering all 6 web tools end-to-end, `parser.js` via Node, Tracker core, version snapshot/rename lifecycle, and parallel pipeline verification (129 tests).

## change / update
1. **Modular UI Live Studio & Shared Core**: Split `tools/ui_studio/ui_studio.html` into `tools/ui_studio/assets/` (`studio.css`, `state_tokens.js`, `inspector_svg.js`, `editors_app.js`), unified duplicated Markdown renderers into `tools/common/assets/markdown.js` + `tool_core.js`, and centralized `/assets/` & `/api/guide` serving in `web_server.py`.
2. **Shared Tool Theme & Header Version Pills**: Unified dark/light theme synchronization (`window.azuToolsTheme`, `azu_tools_ui_theme`) and header version pills (`#azu-hdr-ver-pill`) across all 6 local tools.
3. **Non-Blocking Hub Startup & Compact UI**: Made `/api/status` return immediately with background `/api/versions` hydration, added animated loading dots, compacted Content Studio topbar to icon-only with tooltips, and shortened `activePathPill`.
4. **Global SVGs & Launchers**: Added `palette`, `puzzle`, and `sparkle` to `tools/config/svgs.json`, replaced remaining tool emojis with SVGs, upgraded `.bat` launchers with UTF-8 + `py -3` fallback, and updated `guide/bat_launchers_guide.md`.

## fix
1. **Shared Script Injection Guard**: Replaced substring detection in `web_server.py` with `data-azu-shared="..."` sentinels so `window.azuRenderMarkdown` and `window.azuEscapeHtml` are never skipped when referenced by page scripts.
2. **UI Live Studio & Site Config Styling**: Fixed `#theme-seg` theme dropdown switching and Windows `<select><option>` contrast in `ui_studio.html`, and fixed `.nav-btn.active:hover:enabled` contrast in `site_config_editor.html`.
3. **Tools Hub Numbering & Tab State**: Fixed duplicate `#5` shortcut collision (`CLI_TASKS` renumbered to `6`–`9`), aligned `_TASK_WATCH_PATHS` keys, fixed tab-switching state (`hub.activeHubTab`), and removed card hover jitter.
4. **Content Studio & Preview**: Fixed missing imports in `content_studio.py`, tolerant bare `<div>` closing in `findBalancedDivEnd()`, and `preview_frame.html` TOC anchor scroll offset under `#pv-top-strip`.
5. **Build Script & Windows Test Compatibility**: Fixed undefined `PROJECTS_DIR` in `generate_projects.py` (`base_dir`) and guarded Node-based tests with `shutil.which('node')` for Windows machines without Node.js.

## remove
1. **Duplicated Parsers & Unused Imports**: Removed duplicated Markdown renderers across `launcher.html`, `content_studio`, and `ui_studio`, replaced fragmented version-numbered test files with domain modules, and cleaned unused imports in `generate_projects.py` and `tools/`.
