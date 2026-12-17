## add
1. Added local build writeback (`writeback_github_sync_detail`) to persist changed GitHub-synced fields back to `detail.json` in non-CI environments, tracked under `GitHub 回寫 (detail)` in the build summary table.
2. Added project-level `skip_expiration_reminders: true` support to opt out of project expiration reminders without affecting child articles.

## change / update
1. Expanded `GITHUB_DEFAULT_SYNC_FIELDS` to `("version", "date", "updated")` so GitHub-synced projects automatically refresh `updated` and calculate 14-day tag expiration from the latest release date.
2. Aligned `new` dates with GitHub sync dates: local `new` dates later than the synced GitHub date are clamped to expire accurately, while newer releases refresh `updated` without extending `new`.

## adjust
1. Suppressed false-positive expiration reminders for GitHub-synced `updated` fields via `check_expiration_reminders(..., ignore_keys=...)`.

## refactor
1. Extracted `_sync_and_writeback_github_detail()` in `generate_projects.py` to unify GitHub sync, local writeback, and stats counting across projects and articles.
2. Consolidated `GITHUB_DATE_SYNC_FIELDS`, slash-date normalization, and uppercase flag cleanup in `tools/build/github_sync.py`.