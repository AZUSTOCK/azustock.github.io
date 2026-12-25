## refactor
1. Unified all 5 local web tools (`seo_studio`, `ui_studio`, `site_config_editor`, `tracker`, and `content_studio`) onto `base_ui.css` (`include_base_css = True`) and synced `base_ui.css`, `shared_ui.js`, and `shared_ui_widgets.js` under `tools/common/assets/` with `AzuWorkflows`.
2. Deep-cleaned `tools/content_studio/assets/studio.css` by removing 159 generic hardcoded hex colors and redundant light-theme overrides (`235 -> 76`, retaining only `--cs-syn-*` syntax tokens, block category stripes, and external social preview canvases), bringing the other 4 tools to `0` hardcoded hexes.

## fix
1. Fixed the `return b` typo and raw backspace regex escape in `tools/common/web_server.py` and verified all 183 unit tests pass.
