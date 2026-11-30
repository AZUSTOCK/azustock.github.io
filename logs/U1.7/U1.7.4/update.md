## refactor
1. image_tool
2. Split `generate_projects.py` into modular build engines under `tools/build/` (`github_sync.py`, `expiration_check.py`, `media_pipeline.py`, `debug_overrides.py`) while preserving all `stats` counts, `cout` tables, and unit-test compatibility
3. Deduplicated cover-pair/share-HTML scheduling, target-folder matching, and deferred content-write loops in `generate_projects.py`, and shared `tools/build/debug_overrides.py` with `site_config_editor.py`

## add
1. Added local web-based Site Config & Debug Console editor (`tools/config/site_config_editor.py`, `site_config_editor.html`, `start_config_editor.bat`) with schema validation, diff preview, backups/restore, one-click inject, and 6 debug presets
2. Added 7 local-only `main.js` debug flags (`DEBUG_FORCE_FETCH_FAIL`, `DEBUG_FORCE_PWA`, `DEBUG_FETCH_TIMEOUT`, `DEBUG_BG_COOLDOWN_MS`, `DEBUG_FORCE_OVERRIDE`, `DEBUG_FORCE_TOUCH`, `DEBUG_FORCE_REVERT`) with CLI/menu options and automatic CI safe-default reset
3. Added alternating upward-triangle end markers (`.sys-end-marker`) across Homepage footer, Fullscreen Menu, Project Index, and Changelog Index (excluding article view)
4. Added retry buttons and error reasons to Changelog Index and system Markdown modal (License/Credits) load-failure screens
5. Added `tools/requirements.txt` for pinned Python dependencies and upgraded `deploy.yml` (Python 3.12 + pip cache, Node.js 22, `test_resource_cache.cjs`, PR dry-run checks, `workflow_dispatch` `skip_github` input, hash-based build cache, and job timeouts)

## change / update
1. Routed video fullscreen to native fullscreen (`requestFullscreen` / `webkitEnterFullscreen`) on non-PWA touch browsers while keeping custom `is-web-fullscreen` for PWA and desktop
2. Upgraded Fullscreen Menu footer controls (`.menu-sys-btn`) with live text-scale chip (`100%` / `110%` / `125%`), unified system-control styling, and equal-width mobile layout
3. Updated reboot-revert toast message to include the rolled-back version (`已還原為落後版本 {version}`) and unified system modal/changelog load-error titles to `Loading failed`
4. Skipped full-site WebP extension path scan (`update_extensions_to_webp`) when no images were converted or targeted

## adjust
1. Widened mobile (<= 700px) modal content and top-bar horizontal layout (1.5rem → 1.15rem padding) and aligned modal scroll-hint offsets (-1rem)
2. Positioned `.sys-end-marker` flush at container bottom via absolute positioning while preserving original bottom padding

## fix
1. Removed redundant mobile .modal-content / .modal-top-bar breakpoint overrides that caused doubled horizontal padding on narrow screens
2. Prevented accidental mobile browser toolbar toggling during Lightbox and web-fullscreen video gestures via `touchmove` interception and `overscroll-behavior: none`
3. Replaced non-standard `content` keyframe animation in `.loading-text::after` with cross-browser `clip-path` steps and stopped dot animation via `.is-done` on reboot completion
4. Fixed `.sys-loader-cancel` hover jitter and X SVG centering by aligning with `.modal-close-btn` geometry (`--error-color` hover) and scoping `#sys-loader > svg`
5. Removed redundant tooltips on special-page entry buttons (License, Credits, Logs) and suppressed empty `[data-tooltip=""]` bubbles and duplicate tooltips on expanded `.capsule-btn.main-back` buttons
6. Fixed responsive icon-only share buttons (`.is-icon-only`) not updating tooltip to `已複製！` on copy, and added missing `放大檢視` tooltip to gallery `figcaption` zoom buttons
7. Removed duplicate `DEBUG_FETCH_DELAY` reset in `generate_version_json` and redundant `proj_data['cover_image']` pre-assignment

## deprecate
1. 

## remove
1. 

## pending
1. 

## notice
1. 