## refactor
1. Image Tool: Refactored image_tool utilities.
2. Modular Build Engine: Split generate_projects.py into tools/build/ modules and shared debug_overrides.py with site_config_editor.py.
3. Global SVG Library: Extracted GLOBAL_SVGS into tools/config/svgs.json with site_config.py injection, icon key validation, and CI cache tracking.

## add
1. Azustock Tools Hub: Added unified local web launcher (azustock_tools.bat, tools/launcher.\*) integrating all web tools and build/test tasks with in-page switching, live streaming logs, and per-task output retention.
2. Site Config & Debug Console: Added local web editor for site_config.json with validation, diff preview, backups, debug presets, and an SVG icon dropdown picker.
3. Multi-Theme System: Added extensible multi-theme support across site_config.py, style.css, index_local.html, main.js, and unit tests.
4. UI Live Studio: Added local visual studio with live preview, multi-theme editing, WCAG contrast checks, Motion curve/sliders, SVG library tab, static HTML slots, undo/redo, and in-app guides.
5. Developer Guides: Centralized docs under guide/, linked them in UI Live Studio, and excluded guide/ from public builds.
6. EXIF Inspector Dark Mode: Added dark/light theme toggle with system fallback and dark checkerboard/preview styling.
7. Local Debug Flags: Added 7 local-only main.js debug flags with CLI/menu toggles and automatic CI reset.
8. End Markers: Added alternating triangle end markers (.sys-end-marker) across Homepage, Menu, Project Index, Changelog Index, Article, License, Credits, and Changelog detail pages.
9. Load-Error Retry: Added error details and retry buttons to Changelog Index and License/Credits failure screens.
10. CI & Dependencies: Pinned Python deps in tools/requirements.txt and upgraded deploy.yml (Python 3.12, Node.js 22, cache test, PR dry-runs, and hash caching).

## change / update
1. Auto Minification & Build Stats: Unified main.min.js / style.min.css auto-minification across config/studio tools, avoided duplicate minification in generate_projects.py, and fixed share-HTML update counts.
2. Video Fullscreen: Routed non-PWA touch browsers to native fullscreen while keeping is-web-fullscreen on PWA and desktop.
3. Menu Footer Controls: Upgraded .menu-sys-btn with a live text-scale chip (100% / 110% / 125%) and equal-width mobile layout.
4. Status & Error Copy: Included the rolled-back version in revert toasts and unified load-error titles to Loading failed.
5. WebP Path Scan: Skipped full-site WebP extension scans when no images were converted or targeted.

## fix
1. Mobile Modal Layout: Cleaned up redundant mobile modal overrides, widened <= 700px padding, and aligned scroll-hint offsets.
2. Mobile Gesture Glitches: Prevented accidental browser toolbar toggling in Lightbox and web-fullscreen video.
3. Loading Dot Animation: Replaced .loading-text::after content keyframes with clip-path steps and .is-done stop state.
4. Loader Cancel Button: Aligned .sys-loader-cancel hover styling with .modal-close-btn and fixed #sys-loader SVG centering.
5. Tooltips: Removed redundant modal tooltips, suppressed empty/duplicate back-button bubbles, fixed share copy feedback, and added gallery zoom tooltips.