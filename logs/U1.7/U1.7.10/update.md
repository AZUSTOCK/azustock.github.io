## add
1. Added a global Frosted Glass + smart Keycap (`<kbd>`) tooltip controller to `tools/common/assets/tool_core.js` (auto-injected across all local web tools via `tools/common/web_server.py`) with button-center-clamped arrow alignment, viewport-edge flipping, and automatic shortcut keycap badges.
2. Added safe module-level parallel execution (`-j`/`--jobs`, auto-scaling up to 6 workers with `-j 1` / `AZU_TEST_JOBS=1` sequential fallback) to `tools/tests/run_tests.py`.

## change / update
1. Added an optional `poll_interval` parameter (default `0.5s`) to `attach_auto_close()` in `tools/common/web_server.py` and switched local HTTP test servers (`test_content_studio.py`, `test_content_studio_phase4.py`, `test_tools_suite.py`, `test_tracker_phase3.py`) to `poll_interval=0.02`, cutting full local unit-test runtime by ~75% without altering production behavior or assertions.

## fix
1. Preserved `track_keys.py` module globals (`results`, `scan_info`, `scanned`) in a `finally` block inside `build_key_graph()`.
2. Allowed `restore_batch_backup()` in `tools/content_studio/studio_tools.py` to accept the LF-normalized `restored_sha` hash so CRLF/BOM files can be restored repeatedly without false conflict errors.