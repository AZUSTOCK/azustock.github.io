## Frontend (Site & UX)

### add
1. Added minimal root `sw.js`, `window.initPWAInstallPrompt()`, and PWA install debug overrides (`previewPWAInstallPrompt`, `DEBUG_FORCE_PWA_PROMPT`).
2. Added slim `#pwa-install-banner`, `#menu-pwa-install-btn`, and the 3-step iOS install guide action sheet (`showIOSPWAInstallGuide()`).
3. Added elapsed-time marquee fast-forward (`advanceMarqueeByElapsed()`) so the marquee pauses during modals/articles and resumes proportionally on return.

### change / update
1. Updated `assets/site.webmanifest` icons (`any` + `maskable`, `402x402`) and dark `#020617` theme colors.
2. Refined `.fullscreen-nav-footer` into a compact single-row 3-button layout with stacked text-scale indicator.
3. Anchored `#pwa-install-banner` to the bottom on `<= 768px` (max `390px` centered, with `.btt-btn` / `.filter-toast` avoidance) and refined iOS banner copy.
4. Anchored the `#fullscreen-menu` text-scale (`T`) button's scroll position in `toggleTextScale()` for repeated clicks.
5. Refined Reading Progress thresholds (`15%`–`90%` save/prompt window, `600px` / `0.8×` viewport floor), added `5.5s` auto-hide with hover/focus pause, and added `.vertical-wrapper` tracking with auto-tab reveal on resume.
6. Tightened VisionOS modal transition timing (`--modal-transition`: `0.12s` opacity / `0.2s` transform) and upgraded `.sys-progress-bar` (`initProgressBar()`) from `width` reflows to compositor-only `transform: scaleX(...)`.

### fix
1. Fixed reading-meter SVG layer z-order (`.rs-seg`) and `#pwa-install-banner` focus/inert accessibility warnings.
2. Fixed iOS Safari / `SFSafariViewController` modal button hit-test freeze after browser chrome collapse (`lockScroll`, `touchmove` passthrough guard, and modal transform/inset styles).
3. Fixed `.pwa-banner-cta` hover jitter (`color-mix` instead of `filter: brightness`) and desktop banner width stability.
4. Fixed `scrollTabButtonToStart()` clearance (`32px`) inside `.tab-bar-shell` so tab TOC jumps avoid the left fade mask.
5. Guarded optional `.cancel` button lookup in `openActionSheet()`.
6. Fixed `#resume-reading-toast` re-appearing after dismiss (clears saved entry), tightened mobile bottom offset (`18px`), and added `touchend`/`scrollend` flush for reliable iOS progress saves.
7. Fixed `.reading-meter-svg` subpixel jitter by aligning to native `18×18` (`0.75` scale), isolating `.status-badge` paint, and making `.sys-progress-bar.is-start` breathe via compositor-only `opacity`.
8. Fixed `.modal-top-bar` and toolbar SVG hover jitter by removing nested `translateZ(0)` inside sticky `backdrop-filter` headers, removing non-integer `scale(1.08)`/`scale(0.85)` SVG hovers (`.modal-tool-btn`, `.footer-btn`, `.code-copy-btn`, `.mermaid-btn`, `.toolbar-btn`), snapping `.toc-toggle-btn.open .bar:nth-child(2)` to `scaleX(1.25)` (`20px`), removing nested `.mermaid-btn` `backdrop-filter`, and narrowing `transition: all` on `.menu-btn .bar` and `.ticker-name`.

## Tooling & Build Pipeline

### refactor
1. Deduplicated `Site Config Editor` debug state helpers and narrowed `tool_core.js`'s `MutationObserver` scope.
2. Added shared `azuBindSplitResizer()` (double-click reset + `localStorage` width persistence) in `tool_core.js` to replace duplicated resizer handlers in `Content Studio` and `UI Studio`.

### add
1. Added `<textarea>` expand/collapse SVG toggles with hover tooltips across local web tools (`tool_core.js`, `blocks.js`).
2. Added OG Share Page Preview in `Content Studio` (Discord Embed, X/LINE `1200×630` card, redirect page preview, `<meta>` inspector, built `og.jpg` loading, and live `og_base.png` composite fallback).
3. Added responsive `Site Preview` shell (`tools/site_preview_shell.html`) with PC/Tablet/Mobile presets, portrait/landscape toggle, safe-area simulation, PWA state switcher, theme toggle, raw-page launch, and auto-bundling of `main.js`.
4. Added PWA manifest/SW and debug-override regression tests (`173/173` passing).

### change / update
1. Untracked generated `main.js` (`.gitignore`) and auto-bundled it in test/deploy pipelines.
2. Overhauled `Site Config Editor` Local Debug Console with collapsible mutex preset groups and inline minify sync.
3. Updated `Content Studio` preview block-pick to auto-unfold collapsed blocks and scroll the target card to the top.
4. Bound `azuBindSaveGuard` in `Tracker` for edit-dialog unsaved warnings and `Ctrl+S` submit/apply.
