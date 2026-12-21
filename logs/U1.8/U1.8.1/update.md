## Site Content, Typography & SEO

### add
1. Added inline Markdown SVG syntax `:svg[name|color|size]:` (`06_markdown_tabs.js`, `main.js`, `style.css`, `reading_stats.py`) with semantic color aliases, native `CSS.supports('color', ...)` validation (supporting `var()`, `color-mix()`, `light-dark()`, and injection filtering), relative `--sys-base-font-size` scaling, and word-count exclusion.

### adjust
1. Refined `.vertical-wrapper` ordered list numbering with an orthogonal `writing-mode: horizontal-tb` inline-block box (fixing iOS Safari 90° rotation and supporting `data-indent="false"`) and aligned `.md-inline-svg` to the vertical text centerline (`text-orientation: upright; vertical-align: baseline`).
2. Lowered the reading progress **LV5** threshold from `2,000` to `1,500` words (`02_core_utils.js`, `main.js`, `studio_ux.js`, `test_reading_progress.cjs`).
3. Split `index.html` metadata roles: expanded `<meta name="description">` with author and core category keywords for search snippets while keeping concise taglines for `og:description` and `twitter:description`.

## Local Web Tools & Content Studio

### add
1. Added `AZU_SVGS` icon pickers across the article toolbar, visual block toolbar, `title`, and `description` fields, plus `:svg[...]:` source highlighting (`studio_tools.js`, `parser.js`, `blocks.js`, `app.js`).
2. Added caret-following typing IntelliSense and line-start `/` slash commands (`studio_intellisense.js`, `studio_tools.js`) covering `:svg[name|color|size]:` (thumbnails, color swatches, sizes), main-site interactive/block syntaxes (`++`, `!!`, `??`, `^^`, `||`, `:::`) with live `known_keys`, local media/button parameters, custom Snippets, IME composition protection, and a topbar toggle.
3. Added writing and productivity upgrades (`studio_ux.js`, `studio_ops.py`, `content_studio.html`): `Ctrl+S` save, `Ctrl+H` find/replace, `Ctrl+K` quick jump, `Alt+←/→` sibling navigation, live word/LV/reading-time stats, TOC jump, `Ctrl+V` clipboard image paste, one-click "Next Episode" creation, batch metadata modal (with Select All), pre-save sanity checks, `localStorage` draft recovery, `lock_prompt` support, Snippets modal, preview collapse, and Focus mode.
4. Added `--json-report` and `--json-progress` NDJSON streaming support (with balanced work-chunk parallelism and per-test case reporting) to `tools/tests/run_tests.py` for Hub Visual Test Runner integration.

### change / update
1. Split the Content Studio editor into dual tabs (`detail.json` / `index.md` & `groups`) linked one-way with the left block palette.
2. Extracted a shared `azuInitTopbarMoreMenu()` drawer and adaptive dark/light styles into `tools/common/assets/tool_core.js`, unifying non-scrolling topbars with grouped `topbarMoreBtn` drawers across `Content Studio`, `UI Live Studio`, `Site Config Editor`, and `Tracker`.
3. Migrated Content Studio's staged-change review modal to `AzuDiffUI.openReviewModal()` (`tools/common/diff_ui.js`, `studio_ops.py`, `app.js`), enabling Unified/Split diff toggle, per-hunk block revert, per-item Accept/Keep Original, Before/After iframe previews, and pre-save warning banners.

### adjust
1. Preserved `scrollY` and horizontal `.vertical-wrapper` scroll positions on same-article preview reloads (`preview_frame.html`), sorted key suggestions naturally newest-first, stopped auto-filling today's date on new/cloned items, and polished tag inputs and light-theme contrast across new controls.

### fix
1. Fixed duplicate staged-item entries on `Ctrl+S` caused by a redundant `Ctrl+S` keydown listener racing with `azuBindSaveGuard`, and added a re-entrancy lock to the diff loader (`app.js`).
2. Fixed legacy `"TYPE | BYPASS"` sensitive-rule parsing, auto-flushing custom keys on rule add, `backupSelect` search enhancement initialization, and icon-picker double-click insertion; extracted shared `uploadMediaFiles()`, `assignSensitiveMap()`, `mutateSensitiveMap()`, and `csLoadSnippets()` helpers.
3. Fixed visual/raw syntax-highlight caret alignment, `ResizeObserver` / trailing-newline sync, and scroll jumps via shared `azuSpliceTextareaKeepScroll()`, throttled typing redraws, fixed search-jump tab switching, category-only dirty filtering, snippet selection capture, `Alt+←/→` input guards, and removed dead batch-menu code and duplicate CSS.
