## add
1. Added a media action sheet (`#mediaActionModal`) in Content Studio for folder images (set cover, edit crop/resize, one-click convert to WebP via `/api/media/convert_webp`, copy path, and delete), and upgraded `media_crop.js` with existing-image loading, center-anchored numeric crop controls (`W / H / ΔX / ΔY`), 9-grid quick alignment, drag-move, `Arrow` (`1px`) / `Shift+Arrow` (`10px`) nudging, and exact output resizing (`Out W × Out H`) with aspect-ratio lock.
2. Added visual text block splitting/merging, cursor-based image insertion, two-step block wrapping with hover-expand and "to end" selection, smart drag-and-drop nesting/reordering, and live preview scroll-sync with inline highlight in Content Studio.
3. Added the `wrench` icon to `tools/config/svgs.json` (synced to `src/js/01_config.js`) and wired `repository_dispatch` trigger support in `.github/workflows/deploy.yml` for automated log-release deployments.

## change / update
1. Upgraded Content Studio's `.zone-head` and `.inline-bar-grouped` to dynamic sticky docking (`ResizeObserver` `--zone-head-h`), and moved text block expand/collapse buttons into a flush top-right single-cell CSS Grid sticky slot that clamps strictly at the textarea bottom and slides cleanly underneath the sticky toolbar.
2. Standardized tool icons across Content Studio and Launcher (`#rebuildBtn` and Launcher `網頁互動工具` now use `wrench`; `積木面板` and `視覺積木` now use `puzzle`), and extracted shared helpers `_resolve_existing_media_path` and `syncOutputResizeDim`.

## fix
1. Switched `.cs-batch-dropdown` in Content Studio to dynamic `position: fixed` placement so it is no longer clipped by `.topbar { overflow-x: auto }`.
2. Fixed aspect-ratio desync when resizing crop boxes with locked output dimensions in `media_crop.js`, fixed stale pointer tracking during wrap-pick hover-expand, and captured expected missing-cover warnings in `test_build_pipeline.py` so unit test output stays clean.
