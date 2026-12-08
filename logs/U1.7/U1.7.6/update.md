## add
1. Added dynamic version tracking for 6 web tools, 4 CLI tasks, and their guides using Git tags and `logs/`. ZIP downloads use the generated `tools/tool_versions.json` snapshot.
2. Added a version overview, keyboard navigation, and quick-stop controls to Tools Hub. Integrated Version & Release Log Studio, Discord Embed Studio, build mode selection, and Python interpreter switching.
3. Added shared staging with Git-style diffs, visual previews, per-item review, undo/redo, and backup restoration across Content Studio, Site Config Editor, and UI Live Studio.
4. Added project and article duplication, staged deletion with ZIP backups, markup repair previews, and improved text editing in Content Studio.
5. Added configurable theme icons, side-by-side theme comparison, and bulk confirmation in EXIF Inspector.

## change / update
1. Modularized UI Live Studio and shared Markdown rendering, theme handling, and version badges across all 6 web tools.
2. Made Hub startup non-blocking and sped up version snapshots with a single Git history scan and a precomputed tag map.
3. Accelerated builds and deployment with parallel repository fetching, hashing, and file copying, plus persistent build caches and separate media and API caches.
4. Added non-interactive build and test options, integrated `azucout`, and consolidated 129 tests into suites covering tools and the build pipeline.

## fix
1. Fixed shared script loading, Hub shortcut conflicts, tab state, theme switching, and control contrast.
2. Fixed Content Studio markup parsing, preview anchor offsets, and a build path error. Added stale build lock recovery and resolved Windows test issues and Python escape warnings.

## remove
1. Removed duplicate Markdown renderers, superseded test files, and unused imports.
