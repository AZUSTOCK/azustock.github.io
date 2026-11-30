## refactor
1. Image Tool: Refactored image_tool utilities.
2. Modular Build Engine: Split generate_projects.py into tools/build/ modules (github_sync.py, expiration_check.py, media_pipeline.py, debug_overrides.py), deduplicated scheduling/write loops, removed redundant assignments, and shared debug_overrides.py with site_config_editor.py.
3. Global SVG Library: Extracted GLOBAL_SVGS from main.js into tools/config/svgs.json with site_config.py injection (// BEGIN GENERATED GLOBAL SVGS) and social_links[].icon key validation.

## add
1. Site Config & Debug Console: Added local web editor (tools/config/site_config_editor.*, start_config_editor.bat) with validation, diff preview, backups, one-click inject, and 6 debug presets.
2. Multi-Theme System: Added extensible multi-theme support across site_config.py, style.css (unified THEMES region and data-theme-scheme), index_local.html (generated THEME_MAP pre-paint), main.js (CONFIG.THEMES cycling, Mermaid scheme sync, and SysMemory validation), site_config_editor.html, and tools/tests/test_multi_theme.py.
3. UI Live Studio: Added local visual studio (tools/ui_studio/ui_studio.*, start_ui_studio.bat, USER_GUIDE.md) with live preview, multi-theme add/delete/import/export, WCAG contrast badges, single-token reset, interactive cubic-bezier Motion curve & visual sliders, global SVG library tab (svgs.json), static HTML slot blocks (header-extra, profile-extra, footer-extra), SVG replacement, Ctrl+Z / Ctrl+Shift+Z undo/redo, in-app guide modal, diff preview, and snapshot backups.
4. Niconico Social Icon: Added monochrome socialNiconico SVG icon to tools/config/svgs.json and site_config_editor.html.
5. Local Debug Flags: Added 7 local-only main.js debug flags (fetch fail/timeout, PWA, touch, override, revert, cooldown) with CLI/menu toggles and automatic CI reset.
6. End Markers: Added bottom-aligned alternating triangle markers (.sys-end-marker) across Homepage footer, Fullscreen Menu, Project Index, and Changelog Index (excluding articles).
7. Load-Error Retry: Added error reasons and retry buttons to Changelog Index and License/Credits modal failure screens.
8. CI & Dependencies: Pinned Python deps in tools/requirements.txt and upgraded deploy.yml (Python 3.12, Node.js 22, test_resource_cache.cjs, PR dry-runs, hash caching, skip_github, and timeouts).

## change / update
1. Video Fullscreen: Routed non-PWA touch browsers to native fullscreen while keeping is-web-fullscreen on PWA and desktop.
2. Menu Footer Controls: Upgraded .menu-sys-btn with a live text-scale chip (100% / 110% / 125%), unified styling, and equal-width mobile layout.
3. Status & Error Copy: Included the rolled-back version in the revert toast and unified load-error titles to Loading failed.
4. WebP Path Scan: Skipped full-site update_extensions_to_webp scan when no images were converted or targeted.

## fix
1. Mobile Modal Layout: Removed redundant .modal-content / .modal-top-bar mobile overrides, widened <= 700px horizontal padding (1.5rem → 1.15rem), and aligned scroll-hint offsets (-1rem).
2. Mobile Gesture Glitches: Prevented accidental browser toolbar toggling in Lightbox and web-fullscreen video via touchmove interception and overscroll-behavior: none.
3. Loading Dot Animation: Replaced .loading-text::after content keyframes with clip-path steps and stopped animation via .is-done on completion.
4. Loader Cancel Button: Aligned .sys-loader-cancel with .modal-close-btn (--error-color hover) and scoped #sys-loader > svg to fix hover jitter and icon centering.
5. Tooltips: Removed redundant License/Credits/Logs tooltips, suppressed empty and duplicate .capsule-btn.main-back bubbles, fixed .is-icon-only share copy feedback, and added zoom tooltips to gallery figcaption buttons.
