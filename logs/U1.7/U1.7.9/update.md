## add
1. Added a media action sheet in Content Studio (set cover, crop/resize, one-click WebP conversion, copy path, delete) and upgraded the cropper with existing-image editing, center-anchored coordinates (`W / H / ΔX / ΔY`), 9-grid alignment, arrow-key nudging, and locked-ratio output resizing.
2. Added visual text splitting/merging (with local split-point memory), cursor-based image insertion, two-step block wrapping, smart drag-and-drop insertion, and live preview scroll-sync with inline syntax highlighting in Content Studio.
3. Added the `wrench` SVG icon, `site_preview` version tracking, `repository_dispatch` trigger support in `deploy.yml`, and automatic root `/favicon.ico` and `/apple-touch-icon.png` mirroring during public staging.

## change / update
1. Upgraded Content Studio's section header and inline toolbar to dynamic sticky docking, moved text-block expand/collapse toggles into a flush top-right sticky corner slot, and standardized tool/block icons (`wrench` / `puzzle`) across Content Studio and Launcher.

## fix
1. Switched Content Studio's batch tools dropdown to dynamic `position: fixed` placement so it is no longer clipped by `.topbar`.
2. Fixed favicon and PWA icon links in `index_local.html` (synced to `index.html` and `404.html`) to root-relative `/assets/...` paths with PNG/ICO prioritized ahead of SVG and an unsized `apple-touch-icon` fallback.
3. Fixed cropper output aspect-ratio desync, stale pointer tracking during wrap-pick hover-expand, and silenced expected missing-cover warnings in `test_build_pipeline.py`.
