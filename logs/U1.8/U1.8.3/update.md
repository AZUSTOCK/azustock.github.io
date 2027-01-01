## refactor
1. Shared public content/log iterators in `tools/build/seo_feeds.py` (`feed.xml` & `notifications.json`).

## add
1. Content update red-dot indicator (Tab Favicon Canvas + PWA Badging API) via `notifications.json` & `src/js/08c_notifications.js` (public articles & standalone projects; auto-clears on article open or project card visibility).
2. `notifications.json` build generation, compact staging, release validation & unit tests (`test_notifications.cjs`).

## change / update
1. 

## adjust
1. 

## fix
1. Fix `robots.txt` media rules being bypassed by `?v=` cache-busting queries (add `*.ext?` rules and case-insensitive matching), and delegate `.pdf` de-indexing to Cloudflare `X-Robots-Tag: noindex, nofollow`.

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
