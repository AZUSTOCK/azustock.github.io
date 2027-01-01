/* ========================================================================== */
/* 8c. 軟體與瀏覽器頁簽更新紅點引擎 (PWA App Badge & Tab Favicon Dot)          */
/* ========================================================================== */

(function () {
    const STORAGE_KEY = 'azu_notif_seen_v1';
    const MAX_SEEN_IDS = 30;
    const FALLBACK_FAVICON_URL = './assets/favicon-96x96.png';
    const getDefaultExpireDays = () => (
        typeof CONFIG !== 'undefined' && typeof CONFIG?.TAG_EXPIRE_DAYS === 'number' && CONFIG.TAG_EXPIRE_DAYS >= 1
            ? CONFIG.TAG_EXPIRE_DAYS
            : 14
    );

    const state = {
        loaded: false,
        expireDays: getDefaultExpireDays(),
        items: [],
        seenIds: [],
        cardObserver: null,
        badgeDataUrl: null,
        badgeRendering: false,
        iconSnapshots: null,
    };

    function parseIsoLocalDate(raw) {
        if (typeof raw !== 'string') return null;
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
        if (!m) return null;
        const y = Number(m[1]);
        const mo = Number(m[2]);
        const d = Number(m[3]);
        const dt = new Date(y, mo - 1, d);
        if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
        dt.setHours(0, 0, 0, 0);
        return dt;
    }

    function isRecentDate(dateStr, expireDays, nowDate = new Date()) {
        const itemDate = parseIsoLocalDate(dateStr);
        if (!itemDate) return false;
        const today = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
        const diffDays = Math.floor((today.getTime() - itemDate.getTime()) / 86400000);
        const cap = (typeof expireDays === 'number' && expireDays >= 1) ? expireDays : getDefaultExpireDays();
        // 保留 -1 天作為跨時區容錯，避免未來排程或異常日期長期誤判為未讀
        return diffDays >= -1 && diffDays <= cap;
    }

    function readSeenIds() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            const list = Array.isArray(parsed?.seenIds) ? parsed.seenIds : (Array.isArray(parsed) ? parsed : []);
            return list.filter(id => typeof id === 'string' && id.trim()).slice(-MAX_SEEN_IDS);
        } catch (_) {
            return [];
        }
    }

    function writeSeenIds(ids) {
        const deduped = [];
        const set = new Set();
        for (const id of ids) {
            if (typeof id !== 'string') continue;
            const clean = id.trim();
            if (!clean || set.has(clean)) continue;
            set.add(clean);
            deduped.push(clean);
        }
        const trimmed = deduped.slice(-MAX_SEEN_IDS);
        state.seenIds = trimmed;
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ seenIds: trimmed }));
        } catch (_) {
            /* 忽略無痕模式或儲存配額例外 */
        }
        return trimmed;
    }

    function computeUnreadItems(items, seenIds, expireDays, nowDate = new Date()) {
        const seenSet = new Set(Array.isArray(seenIds) ? seenIds : []);
        return (Array.isArray(items) ? items : []).filter(item => {
            if (!item || typeof item.id !== 'string' || !item.id.trim()) return false;
            return !seenSet.has(item.id) && isRecentDate(item.date, expireDays, nowDate);
        });
    }

    function getUnreadItems() {
        return computeUnreadItems(state.items, state.seenIds, state.expireDays);
    }

    function markIdsSeen(ids) {
        if (!Array.isArray(ids) || !ids.length) return false;
        const current = readSeenIds();
        const existing = new Set(current);
        const toAdd = ids
            .map(id => (typeof id === 'string' ? id.trim() : ''))
            .filter(id => id && !existing.has(id));
        if (!toAdd.length) return false;
        writeSeenIds(current.concat(toAdd));
        return true;
    }

    function syncPwaAppBadge(unreadCount) {
        try {
            if (typeof navigator === 'undefined') return;
            if (unreadCount > 0 && typeof navigator.setAppBadge === 'function') {
                Promise.resolve(navigator.setAppBadge(unreadCount)).catch(() => {});
            } else if (unreadCount === 0 && typeof navigator.clearAppBadge === 'function') {
                Promise.resolve(navigator.clearAppBadge()).catch(() => {});
            }
        } catch (_) {
            /* 不支援 Badging API 或權限未啟用時靜默降級 */
        }
    }

    function captureIconSnapshots() {
        if (state.iconSnapshots !== null) return state.iconSnapshots;
        if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') {
            state.iconSnapshots = [];
            return state.iconSnapshots;
        }
        const links = Array.from(document.querySelectorAll('link[rel*="icon"]:not([rel="apple-touch-icon"])'));
        state.iconSnapshots = links.map(el => ({
            el,
            href: el.getAttribute('href') || '',
            type: el.getAttribute('type') || '',
        }));
        return state.iconSnapshots;
    }

    function resolveBaseFaviconUrl() {
        const snapshots = captureIconSnapshots();
        const preferred = snapshots.find(s => s.href && (/png/i.test(s.type) || /\.png(\?|$)/i.test(s.href)))
            || snapshots.find(s => s.href);
        return preferred ? preferred.href : FALLBACK_FAVICON_URL;
    }

    function applyFaviconDataUrl(dataUrl) {
        const snapshots = captureIconSnapshots();
        for (const snap of snapshots) {
            if (dataUrl) {
                snap.el.setAttribute('href', dataUrl);
                snap.el.setAttribute('type', 'image/png');
            } else {
                snap.el.setAttribute('href', snap.href);
                if (snap.type) snap.el.setAttribute('type', snap.type);
                else snap.el.removeAttribute('type');
            }
        }
    }

    function renderBadgedFavicon(callback) {
        if (state.badgeDataUrl) {
            callback(state.badgeDataUrl);
            return;
        }
        if (typeof document === 'undefined' || typeof document.createElement !== 'function' || typeof Image === 'undefined') {
            return;
        }
        if (state.badgeRendering) return;
        state.badgeRendering = true;

        const drawDot = (img) => {
            try {
                const size = 64;
                const canvas = document.createElement('canvas');
                canvas.width = size;
                canvas.height = size;
                const ctx = canvas.getContext && canvas.getContext('2d');
                if (!ctx) return;

                if (img) {
                    ctx.drawImage(img, 0, 0, size, size);
                } else {
                    ctx.fillStyle = '#0f172a';
                    ctx.beginPath();
                    ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
                    ctx.fill();
                }

                // 右上角紅點與對比外框
                const r = 9;
                const border = 2;
                const cx = size - r - border - 1;
                const cy = r + border + 1;
                ctx.beginPath();
                ctx.arc(cx, cy, r + border, 0, Math.PI * 2);
                ctx.fillStyle = '#020617';
                ctx.fill();

                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, Math.PI * 2);
                ctx.fillStyle = '#ef4444';
                ctx.fill();

                state.badgeDataUrl = canvas.toDataURL('image/png');
                callback(state.badgeDataUrl);
            } catch (_) {
                /* Canvas 受限時靜默降級 */
            } finally {
                state.badgeRendering = false;
            }
        };

        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => drawDot(img);
        img.onerror = () => drawDot(null);
        img.src = resolveBaseFaviconUrl();
    }

    function syncTabFaviconBadge(hasUnread) {
        if (!hasUnread) {
            applyFaviconDataUrl(null);
            return;
        }
        renderBadgedFavicon((dataUrl) => {
            if (getUnreadItems().length > 0) applyFaviconDataUrl(dataUrl);
        });
    }

    function updateIndicators() {
        const unreadCount = getUnreadItems().length;
        syncPwaAppBadge(unreadCount);
        syncTabFaviconBadge(unreadCount > 0);
        return unreadCount;
    }

    function observeProjectCards() {
        if (!state.loaded || typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
        if (state.cardObserver) {
            state.cardObserver.disconnect();
            state.cardObserver = null;
        }
        const unreadProjIds = new Set(
            getUnreadItems()
                .filter(it => it.id.startsWith('proj:'))
                .map(it => it.id.slice(5))
        );
        if (!unreadProjIds.size) return;

        const targets = Array.from(document.querySelectorAll('.card[data-project-id]'))
            .filter(el => unreadProjIds.has(el.getAttribute('data-project-id') || ''));
        if (!targets.length) return;

        if (typeof IntersectionObserver !== 'function') {
            window.markNotificationRead?.(targets.map(el => `proj:${el.getAttribute('data-project-id')}`));
            return;
        }

        state.cardObserver = new IntersectionObserver((entries, observer) => {
            const visibleIds = [];
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                const pid = entry.target.getAttribute('data-project-id');
                if (pid) visibleIds.push(`proj:${pid}`);
                observer.unobserve(entry.target);
            }
            if (visibleIds.length) window.markNotificationRead?.(visibleIds);
        }, { root: null, threshold: 0.35 });

        targets.forEach(card => state.cardObserver.observe(card));
    }

    window.observeNotificationCards = observeProjectCards;

    window.markNotificationRead = function (target) {
        const ids = Array.isArray(target) ? target : (typeof target === 'string' ? [target] : []);
        const changed = markIdsSeen(ids);
        if (changed && state.loaded) {
            updateIndicators();
        }
        return changed;
    };

    window.syncNotificationsFromStorage = function () {
        state.seenIds = readSeenIds();
        if (state.loaded) {
            updateIndicators();
            observeProjectCards();
        }
    };

    window.initNotifications = async function () {
        state.seenIds = readSeenIds();
        try {
            const ver = typeof window.getResVersion === 'function' ? window.getResVersion('notifications') : '';
            const url = ver ? `./notifications.json?v=${encodeURIComponent(ver)}` : './notifications.json';
            const res = await fetch(url);
            if (!res.ok) return;
            const data = await res.json();
            if (!data || !Array.isArray(data.items)) return;
            state.expireDays = (typeof data.expire_days === 'number' && data.expire_days >= 1)
                ? data.expire_days
                : getDefaultExpireDays();
            state.items = data.items.filter(it => it && typeof it.id === 'string' && it.id.trim());
            state.loaded = true;
            updateIndicators();
            observeProjectCards();
        } catch (_) {
            /* 靜默降級：通知載入失敗不影響主站互動 */
        }
    };

    window.AzuNotifications = {
        STORAGE_KEY,
        MAX_SEEN_IDS,
        parseIsoLocalDate,
        isRecentDate,
        readSeenIds,
        writeSeenIds,
        computeUnreadItems,
        markIdsSeen,
        syncPwaAppBadge,
        syncTabFaviconBadge,
        updateIndicators,
        observeProjectCards,
        getUnreadIds() {
            return getUnreadItems().map(it => it.id);
        },
        _setItemsForTest(items, expireDays = getDefaultExpireDays()) {
            state.items = Array.isArray(items) ? items : [];
            state.expireDays = expireDays;
            state.loaded = true;
        },
    };
})();
