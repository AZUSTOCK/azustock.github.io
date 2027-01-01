## refactor
1. Shared public content/log iterators in `tools/build/seo_feeds.py` (`feed.xml` & `notifications.json`).
2. Unified clipboard helper (`window.copyTextToClipboard`), plain-title helper (`window.getPlainDisplayText`), and system icon helper (`renderSysBtnIcon` / `.sys-btn-icon`).
3. Extracted shared key helpers in `03_keys_sensitive.js` (`parseFragmentThreshold`, `expandDetailKeyEntries`, `getDefaultProjectGroupId`) and cleared `_activeExplorationRefresh` on modal close (`08b_system_modals.js`).

## add
1. Content update red-dot indicator (Tab Favicon Canvas + PWA Badging API) via `notifications.json` & `src/js/08c_notifications.js` (public articles & standalone projects; auto-clears on open or card visibility), with build generation, validation & unit tests (`test_notifications.py`).
2. Added `shareSm`, `compassLg`, `databaseLg`, `upload`, `keySm`, `kotobaSm` icons in `tools/config/svgs.json` & `GLOBAL_SVGS`.
3. Exploration Log panel (`EXPLORATION_LOG`) in `08b_system_modals.js`: clickable KPI tabs for Reading Progress (with direct jump), sectioned Keys/Fragments, and ordered `kotoba.md` Compendium.
4. `READ:` virtual key engine in `03_keys_sensitive.js` (`READ:<proj>:<art>`, `READ:<proj>[@<group>]|<N>`, `READ:<proj>[@<group>]:*`, `|SILENT`, retroactive unlock, live refresh & Toast) + `tools/tracker/track_keys.py` auto-source & deadlock detection.
5. Content Studio `READ:` integration (`app.js`, `studio_ux.js`, `studio_intellisense.js`): two-tier Project → Article/Group search for `required_key`, `sensitive` bypass, and Markdown secret blocks (excluding grant fields), plus strict case-sensitive pre-save validation and grant-field guardrail.
6. Three-tier PWA offline caching in `sw.js` (Network-Only dynamic endpoints, Network-First App Shell + `marked.min.js`, Cache-First `?v=` assets with 150-entry FIFO cap & offline `ignoreSearch` fallback), offline/online Toasts (`09_bootstrap.js`), and `CLEAR_OFFLINE_CACHE` / auto-cleanup on `FORMAT_MEMORY` (`08b_system_modals.js`).

## change / update
1. Upgraded share/copy buttons (`04_ui_controls.js`, `07_homepage.js`, `08_routing_modals.js`): touch uses Web Share API (`分享網頁`); desktop copies URL directly (`複製連結`).
2. Streamlined `>_ 系統維護控制台` to 4 actions by grouping memory actions into `>_ 系統記憶管理 (MEMORY_MANAGER)`.
3. Upgraded Content Studio sidebar search (`app.js`, `studio_ops.py`, `content_studio.html`, `studio.css`): folder/path/ID/key/group/rename lookup, space-AND terms, `dir:`/`key:`/`tag:`/`group:`/`-exclude` prefixes, auto-expand matches, and one-click clear (`×` / `Esc`).
4. Unified physical fragment threshold `KEY|N` (`03_keys_sensitive.js`) to match any `N` distinct fragments (consistent with `READ:<proj>|N`).
5. Non-blocking Content Studio save (`app.js`, `studio.css`): mutes `儲存` / `放棄暫存` with live progress (`儲存中 (done/total)…`) while allowing continued editing, then silently updates disk references (`treeData`, `savedSnapshot`, `origDetail`, `origMd`) without overwriting concurrent edits.

## adjust
1. Polished `EXPLORATION_LOG` & Action Sheet transitions: per-tab scroll memory, persistent backdrop across submenus, expandable fragment chips with `X / N` totals, and `--accent-2` highlight for unlocked/hidden projects.
2. Removed redundant `title-badge` margin inside `.changelog-meta` (`08b_system_modals.js`) so log detail header badges match article headers.
3. Visually separated the required danger confirmation (`必填`, red-accented card) from the optional backup checkbox (`選填`) in `CONFIRM_FORMAT_MEMORY` (`08b_system_modals.js`, `style.css`).

## fix
1. Fixed `robots.txt` media rules bypassed by `?v=` queries (`*.ext?` + case-insensitive) and delegated `.pdf` de-indexing to Cloudflare `X-Robots-Tag: noindex, nofollow`.
2. Fixed `#menu-toggle` (`.menu-btn`) vertical centering and scoped hover styles to `@media (hover: hover)`.
3. Fixed `main section::before` / `::after` watermark overlapping `<p>` text (`isolation: isolate` + `z-index: -1`).
4. Fixed `.status-badge` vertical alignment jitter and font-scale responsiveness (`rem`-based sizing + `height: auto`).
5. Fixed `site_root_path` `NameError` in `tools/content_studio/studio_tools.py` (`audit_content_health`).
6. Fixed Content Studio sidebar badge overlap, sticky `.cs-editor-tabs`, `.vblock-wrap-head` offset, and self-contained two-tier `READ:` combobox (keeping `shared_ui_widgets.js` unforked).
7. Fixed `ReferenceError: canonicalJson is not defined` on draft recovery, false-positive unknown-key warnings, inline grant completion syntax (`++[KEY:...]text++`), and excluded `READ:` from preview checkboxes (`app.js`, `studio_ops.py`, `studio_ux.js`, `studio_intellisense.js`).
8. Fixed `grantDetailKeys` comma-separated string splitting and `findFirstUnreadArticleForMain` resolving `READ:` (`@<group>` / cross-project) and non-consecutive fragments (`03_keys_sensitive.js`).
9. Prevented Next-Episode incrementer from bumping `READ:` inside `sensitive` (`studio_ux.js`) and added folder-slug rename `READ:` breakage warnings (`app.js`).
10. Fixed mouse-clicking Tier 1 `READ:<proj>:` closing the menu before Tier 2 opens, prevented duplicate `READ:<proj>:` prefix chips on select/blur, made `補末位前綴` idempotent by excluding self in `getNextSiblingOrder`, and cleaned up dead `renderColorDiff()` (`app.js`, `studio_intellisense.js`).
11. Updated `FORMAT_MEMORY` (`08b_system_modals.js`) to iterate `SysMemory.SET_KEYS` and also clear `azu_reading_progress_v1`; added `sys_read_articles` to cross-tab `storage` sync (`09_bootstrap.js`).

## notice
1. For `azu_notif_seen_v1` (Notification Debug / Console)

| action | command |
| :--- | :--- |
| Check unread IDs | `AzuNotifications.getUnreadIds()` |
| Check seen IDs | `AzuNotifications.readSeenIds()` |
| Reset unread state | `localStorage.removeItem('azu_notif_seen_v1'); location.reload()` |
| Refresh indicators | `AzuNotifications.updateIndicators()` |
| Inject fake unread (test) | `AzuNotifications._setItemsForTest([{ id: 'art:test/1', kind: 'article', date: new Date().toISOString().slice(0,10) }]); AzuNotifications.updateIndicators()` |
| Run unit tests (CLI) | `python -m unittest tools.tests.test_notifications tools.tests.test_seo_feeds` |

> Tracks public articles (`art:*`) & standalone projects (`proj:*`) within `expire_days` (excludes changelogs). Reset via `FORMAT_MEMORY`.

2. For Share / Copy Routing (Console)

| action | command |
| :--- | :--- |
| Check active share mode | `window.getShareButtonConfig()` |
| Simulate touch share on desktop | `window.DEBUG_FORCE_TOUCH = true` (reopen modal) |

3. For `READ:` Virtual Keys & Exploration Log (Console / `detail.json` / Markdown)

| syntax / action | usage |
| :--- | :--- |
| Single article read | `"required_key": "READ:<proj>:<art>"` (append `\|SILENT` to suppress unlock Toast) |
| Project / group count (serial-safe) | `"required_key": "READ:<proj>[@<group>]\|<N>"` (append `\|SILENT` to suppress unlock Toast) |
| Project / group all completed | `"required_key": "READ:<proj>[@<group>]:*"` (append `\|SILENT` to suppress unlock Toast) |
| Sensitive bypass | `"sensitive": { "MAIN": "READ:<proj>:<art>" }` or `READ:<proj>\|<N>` (always silent; no Toast) |
| Inline / block Markdown | `!![READ:<proj>:<art>] ...!!`, `??[READ:<proj>\|<N>] ...??`, `:::secret[READ:...]`, `:::stealth[READ:...]` (supports `&&` / `\|\|`; silent) |
| Open Exploration Log | `window.showExplorationModal()` |
| Run Stage 2 & Studio tests (CLI) | `node tools/tests/test_stage2_explore_read_keys.cjs`, `node tools/tests/test_content_studio_read_keys.cjs`, `python -m unittest tools.tests.test_tracker_read_keys` |

> Toast & Grant rules: `READ:` on `required_key` fires an unlock Toast on the triggering article unless `|SILENT` is appended; `sensitive` bypass and Markdown secret blocks are always silent. `READ:` is condition-only (never place in `detail.key` or `++KEY:`).

> Case & Slug rules: Physical keys and `READ:` IDs are strictly case-sensitive (`studio_ux.js` warns on mismatches). `KEY|N` and `READ:<proj>|N` accept any `N` distinct items. For published articles referenced by `READ:`, only change the numeric prefix (`01_slug` -> `05_slug`), never rename the slug.

4. For PWA Offline Cache (`sw.js` & Console)

| action | command |
| :--- | :--- |
| Clear offline caches (keep memory) | `await window.clearOfflineCaches()` |
| List active Cache Storage buckets | `await caches.keys()` |
| Run SW offline unit tests (CLI) | `node tools/tests/test_sw_offline.cjs` |
