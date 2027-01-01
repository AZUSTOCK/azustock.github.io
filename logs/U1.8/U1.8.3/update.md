## refactor
1. Shared public content/log iterators in `tools/build/seo_feeds.py` (`feed.xml` & `notifications.json`).
2. Unified clipboard helper (`window.copyTextToClipboard`) with fallback across `04_ui_controls.js` & `06_markdown_tabs.js`.
3. Extracted shared plain-title helper (`window.getPlainDisplayText`) and system button icon helper (`renderSysBtnIcon` / `.sys-btn-icon`).

## add
1. Content update red-dot indicator (Tab Favicon Canvas + PWA Badging API) via `notifications.json` & `src/js/08c_notifications.js` (public articles & standalone projects; auto-clears on article open or project card visibility).
2. `notifications.json` build generation, compact staging, release validation & unit tests (`test_notifications.cjs`).
3. `shareSm` (`14x14`, `stroke-width="2.5"`), `compassLg`, `databaseLg`, `upload`, `keySm`, `kotobaSm` in `tools/config/svgs.json` & `GLOBAL_SVGS`.
4. Exploration Log panel (`EXPLORATION_LOG`) in `08b_system_modals.js`: merged clickable KPI-tab cards (Reading Progress with direct jump, sectioned Keys/Fragments, ordered `kotoba.md` Compendium with locked slots).
5. `READ:` virtual key engine in `03_keys_sensitive.js` (`READ:<proj>:<art>`, `READ:<proj>|<N>`, `READ:<proj>:*`, `|SILENT`, retroactive unlock, live UI refresh & Toast) + `tools/tracker/track_keys.py` auto-source & deadlock support.

## change / update
1. Upgraded share/copy buttons (`04_ui_controls.js`, `07_homepage.js`, `08_routing_modals.js`): touch devices invoke Web Share API (`分享網頁` + `shareSm`); desktop & desktop PWA copy to clipboard directly (`複製連結` + `link`).
2. Streamlined `>_ 系統維護控制台` to 4 actions by grouping `EXPORT_MEMORY` / `IMPORT_MEMORY` / `FORMAT_MEMORY` into `>_ 系統記憶管理 (MEMORY_MANAGER)` submenu.

## adjust
1. Polish `EXPLORATION_LOG` & Action Sheet transitions: independent per-tab scroll position, persistent backdrop overlay across submenu switches, and inline expandable fragment chips with public `X / N` progress totals (replacing native `title` tooltips).
2. Highlight unlocked/hidden projects (`required_key` or `is_hidden`) in `EXPLORATION_LOG` Reading Progress with `--accent-2` left accent stripe, `keySm` icon, and matching progress bar/counter.

## fix
1. Fix `robots.txt` media rules being bypassed by `?v=` cache-busting queries (add `*.ext?` rules and case-insensitive matching), and delegate `.pdf` de-indexing to Cloudflare `X-Robots-Tag: noindex, nofollow`.
2. Fix `#menu-toggle` (`.menu-btn`) vertical offset by anchoring `.bar` via absolute geometric center (`top/left: 50%`) and scoping hover rules to `@media (hover: hover)`.
3. Fix `main section::before` / `::after` watermark layering above non-positioned `<p>` text by adding `isolation: isolate` on `main section` and `z-index: -1` on the pseudo-elements.

## remove
1. 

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

> Red dot tracks public articles (`art:*`) & standalone projects (`proj:*`) within `expire_days` (excludes system changelogs).

> Use System Maintenance Console (`FORMAT_MEMORY`) to reset.

2. For Share / Copy Routing (Console)

| action | command |
| :--- | :--- |
| Check active share mode | `window.getShareButtonConfig()` |
| Simulate touch share on desktop | `window.DEBUG_FORCE_TOUCH = true` (reopen modal) |

3. For `READ:` Virtual Keys & Exploration Log (Console / `detail.json`)

| syntax / action | usage |
| :--- | :--- |
| Single article read | `"required_key": "READ:<proj>:<art>"` (append `\|SILENT` to suppress Toast) |
| Project count (serial-safe) | `"required_key": "READ:<proj>\|<N>"` |
| Project all completed | `"required_key": "READ:<proj>:*"` |
| Open Exploration Log | `window.showExplorationModal()` |
| Run Stage 2 tests (CLI) | `node tools/tests/test_stage2_explore_read_keys.cjs` & `python -m unittest tools.tests.test_tracker_read_keys` |
