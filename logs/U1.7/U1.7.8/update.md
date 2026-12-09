## Frontend (Site & UX)

### add
1. Added PWA installation support (`sw.js`, slim `#pwa-install-banner`, `#menu-pwa-install-btn`, 3-step iOS install guide sheet, and local debug overrides).
2. Added elapsed-time marquee fast-forward so the ticker pauses during modals and resumes proportionally on return.

### change / update
1. Updated `assets/site.webmanifest` icons (`any` + `maskable`, `402x402`) and `#020617` dark theme colors.
2. Refined `.fullscreen-nav-footer` into a single-row 3-button bar, anchored `toggleTextScale()` scroll position in the menu, and refined mobile `#pwa-install-banner` layout and iOS copy.
3. Refined Reading Progress (`15%`–`90%` window, `5.5s` auto-hide with hover/focus pause, and `.vertical-wrapper` tracking with auto-tab reveal).
4. Tightened modal transitions and upgraded `.sys-progress-bar` from `width` reflows to compositor-only `transform: scaleX(...)`.

### fix
1. Fixed iOS Safari / `SFSafariViewController` modal hit-test freeze after browser chrome collapse, plus `#pwa-install-banner` focus/inert warnings and hover jitter.
2. Fixed `#resume-reading-toast` re-appearing after dismiss, added `touchend`/`scrollend` progress flush on iOS, and prevented `.vertical-wrapper` resume jumps from shifting or clipping the outer page when already visible.
3. Fixed `.reading-meter-svg`, `.modal-top-bar`, and toolbar SVG hover/subpixel jitter by removing nested `translateZ(0)` / `backdrop-filter` and non-integer SVG hover scales.
4. Fixed `.tab-bar-shell` left fade-mask clearance on tab jumps and guarded optional `.cancel` lookup in action sheets.

## Tooling & Build Pipeline

### add
1. Added `<textarea>` expand/collapse toggles with hover tooltips across local web tools and shared `azuBindSplitResizer()` in `tool_core.js`.
2. Added OG Share Page Preview in `Content Studio` (Discord / X / LINE cards, `<meta>` inspector, and `og_base.png` fallback).
3. Added responsive `Site Preview` shell (`tools/site_preview_shell.html`) with device/orientation/safe-area/PWA/theme controls and auto-bundling of `main.js`.
4. Added PWA manifest/SW and debug-override regression tests (`173/173` passing).

### change / update
1. Untracked generated `main.js` (`.gitignore`) with automatic bundling in preview, test, and deploy pipelines.
2. Overhauled `Site Config Editor` Local Debug Console, enabled auto-unfold block-pick in `Content Studio`, and bound `azuBindSaveGuard` in `Tracker`.

### fix
1. Removed obsolete `check_exif` entry from `tools/.azu_versions.json` after EXIF Inspector migrated to `azu-workflows`.
