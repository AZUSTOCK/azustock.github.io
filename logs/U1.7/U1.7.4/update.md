## refactor
1. Image Tool: Refactored image_tool.
2. Modular Build Engine: Split generate_projects.py into tools/build/ (github_sync.py, expiration_check.py, media_pipeline.py, debug_overrides.py) while preserving stats, cout tables, and test compatibility.
3. Build Deduplication: Deduplicated cover/share-HTML scheduling, folder matching, and deferred writes in generate_projects.py, sharing debug_overrides.py with site_config_editor.py.

## add
1. Site Config & Debug Console: Added local web editor (tools/config/site_config_editor.*, start_config_editor.bat) with validation, diff preview, backups, one-click inject, and 6 debug presets.
2. Local Debug Flags: Added 7 local-only main.js debug flags (DEBUG_FORCE_FETCH_FAIL, DEBUG_FORCE_PWA, DEBUG_FETCH_TIMEOUT, DEBUG_BG_COOLDOWN_MS, DEBUG_FORCE_OVERRIDE, DEBUG_FORCE_TOUCH, DEBUG_FORCE_REVERT) with CLI/menu toggles and automatic CI reset.
3. End Markers: Added alternating upward-triangle markers (.sys-end-marker) to Homepage footer, Fullscreen Menu, Project Index, and Changelog Index (excluding articles).
4. Load-Error Retry: Added error reasons and retry buttons to Changelog Index and License/Credits modal failure screens.
5. CI & Dependencies: Added pinned tools/requirements.txt and upgraded deploy.yml (Python 3.12 + pip cache, Node.js 22, test_resource_cache.cjs, PR dry-run, skip_github input, hash build cache, and timeouts).

## change / update
1. Video Fullscreen: Routed non-PWA touch browsers to native fullscreen while keeping is-web-fullscreen on PWA and desktop.
2. Menu Footer Controls: Upgraded .menu-sys-btn with a live text-scale chip (100% / 110% / 125%), unified styling, and equal-width mobile layout.
3. Status & Error Copy: Added rolled-back version to revert toast text and unified load-error titles to Loading failed.
4. WebP Path Scan: Skipped full-site update_extensions_to_webp scan when no images were converted or targeted.

## adjust
1. Mobile Modal Spacing: Widened mobile (<= 700px) modal/top-bar horizontal padding (1.5rem → 1.15rem) and aligned scroll-hint offsets (-1rem).
2. End Marker Position: Positioned .sys-end-marker flush at container bottom via absolute positioning while preserving bottom padding.

## fix
1. Doubled Mobile Padding: Removed redundant .modal-content / .modal-top-bar mobile breakpoint overrides.
2. Mobile Gesture Glitches: Prevented accidental browser toolbar toggling in Lightbox and web-fullscreen video via touchmove interception and overscroll-behavior: none.
3. Loading Dot Animation: Replaced .loading-text::after content keyframes with clip-path steps and stopped animation via .is-done on completion.
4. Loader Cancel Button: Aligned .sys-loader-cancel with .modal-close-btn (--error-color hover) and scoped #sys-loader > svg to fix jitter and icon offset.
5. Redundant Tooltips: Removed extra tooltips on License/Credits/Logs buttons and suppressed empty [data-tooltip=""] and expanded .capsule-btn.main-back duplicates.
6. Share & Gallery Tooltips: Fixed .is-icon-only share buttons not updating, add tooltip to gallery figcaption zoom buttons.
7. Duplicate Build Assignments: Removed duplicate DEBUG_FETCH_DELAY reset in generate_version_json and redundant proj_data['cover_image'] pre-assignment.

## deprecate
1. 

## remove
1. 

## pending
1. 

## notice
1. 