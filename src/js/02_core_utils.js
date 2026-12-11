/* ========================================================================== */
/* 2. 基礎工具、快取與儲存 (Core Utilities, Storage & Fetch)                          */
/* ========================================================================== */

// ==========================================
// ✨ 全域觸覺回饋引擎 (Haptic Feedback Engine) [研議中]
// ==========================================
window.triggerHaptic = function(type = 'light') {
    if (!navigator.vibrate) return;
    try {
        if (type === 'light' || type === 'selection') navigator.vibrate(40);
        else if (type === 'success') navigator.vibrate([30, 60, 40]);
        else if (type === 'warning') navigator.vibrate([40, 50, 40]);
        else if (type === 'error') navigator.vibrate([50, 50, 50, 50]);
    } catch (e) { /* 忽略不支援的裝置 */ }
};

// 共用函數：自動判斷物件屬性並回傳對應的 HTML 徽章 (✨ 支援互斥與優先級)
window.getStatusBadgeHtml = function(item, isTitle = false) {
    const titleClass = isTitle ? ' title-badge' : '';
    let badges = '';

    window.STATUS_LIST.forEach(group => {
        // 在每個互斥群組中，找到「第一個」符合條件的狀態 (即最高優先級)
        const winningStatus = group.find(status => {
            const boolKey = `is_${status.toLowerCase()}`;
            return item[boolKey] === true || (item.tags && item.tags.includes(status));
        });

        if (winningStatus) {
            badges += `<span class="status-badge${titleClass}" data-status="${winningStatus}">${winningStatus}</span>`;
        }
    });
    
    return badges;
};

// 自動將版本號注入到 Footer
const sysVersionEl = document.getElementById('sys-version');
if (sysVersionEl) sysVersionEl.innerText = CONFIG.VERSION;

// ✨ 自動將跑馬燈速度變成 CSS 變數，供畫面排版使用
document.documentElement.style.setProperty('--marquee-speed', `${CONFIG.MARQUEE_SPEED}s`);

// === 全域變數 (系統內部使用) ===
window.siteProjects = [];

// ✨ 取得細項檔案的專屬 Cache Hash
window._dataVersions = null;
window.readDataVersions = function() {
    if (window._dataVersions && typeof window._dataVersions === 'object' && !Array.isArray(window._dataVersions)) {
        return window._dataVersions;
    }
    try {
        const data = JSON.parse(localStorage.getItem('sys_data_versions') || '{}');
        return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch (_) {
        return {};
    }
};
window.getResVersion = function(key) {
    const versions = window.readDataVersions();
    // New IDs take priority, including an explicit empty value for a removed resource.
    const stable = Object.keys(CONFIG.LEGACY_HASH_KEYS).find(id => CONFIG.LEGACY_HASH_KEYS[id] === key) || key;
    const legacy = CONFIG.LEGACY_HASH_KEYS[stable];
    const value = Object.prototype.hasOwnProperty.call(versions, stable)
        ? versions[stable] : (legacy ? versions[legacy] : undefined);
    return (typeof value === 'string' && value) || CONFIG.VERSION;
};

// ✨ 共用輔助函式（由重複邏輯提取）
window.withRetryParam = function(url, param = 'retry') {
    const raw = String(url || '');
    const hashIdx = raw.indexOf('#');
    const base = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
    const hash = hashIdx >= 0 ? raw.slice(hashIdx) : '';
    const key = String(param || 'retry');
    const safeParam = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const clean = base
        .replace(new RegExp(`([?&])${safeParam}=[^&]*(&?)`, 'g'), (_, sep, trailing) => (sep === '?' && trailing ? '?' : trailing ? sep : ''))
        .replace(/[?&]$/, '');
    const sep = clean.includes('?') ? '&' : '?';
    return `${clean}${sep}${encodeURIComponent(key)}=${Date.now()}${hash}`;
};

window.isPlainLeftClick = function(e) {
    return Boolean(e) && !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
};

window.isSafeHref = function(url) {
    const raw = String(url || '').replace(/[\u0000-\u001f\u007f\s]+/g, '');
    if (!raw) return false;
    if (/^[/?#]/.test(raw) || raw.startsWith('./') || raw.startsWith('../')) return true;
    const schemeMatch = raw.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
    if (!schemeMatch) return true;
    const scheme = schemeMatch[1].toLowerCase();
    return scheme === 'http' || scheme === 'https' || scheme === 'mailto' || scheme === 'tel';
};

window.reloadWithCacheBust = function(delayMs = 1200) {
    setTimeout(() => {
        const newUrl = new URL(window.location.href);
        newUrl.searchParams.set('v', Date.now());
        window.location.replace(newUrl.toString());
    }, delayMs);
};

window.clearRebootState = function(includeIntent = false) {
    sessionStorage.removeItem('sys_reboot_count');
    sessionStorage.removeItem('sys_is_rebooting');
    sessionStorage.removeItem('sys_expected_version');
    if (includeIntent) sessionStorage.removeItem('sys_intent');
};

window.isSystemOverrideActive = function() {
    return document.body?.classList?.contains('system-override-active') || false;
};

window.isItemLocked = function(item) {
    return !!(item && item.required_key && !window.isSecretUnlocked(item.required_key));
};

window.showAccessDeniedToast = function(item, suffix = '才能解鎖') {
    if (!window.showSystemToast) return;
    const lockPrompt = window.getLockPromptText(item);
    window.showSystemToast('>_ ACCESS_DENIED', '存取被拒', `${lockPrompt} ${suffix}`, 4000, 'error');
};

window.ensureMinSysVersion = function(project, article = null) {
    let targetVersion = project?.min_sys_version || null;
    if (article?.min_sys_version) {
        if (!targetVersion || window.compareVersions(targetVersion, article.min_sys_version) < 0) {
            targetVersion = article.min_sys_version;
        }
    }
    if (targetVersion && window.compareVersions(CONFIG.VERSION, targetVersion) < 0) {
        window.triggerSystemUpdate(targetVersion);
        return false;
    }
    return true;
};


// ==========================================
// ✨ 核心通用工具庫 (Core Utilities & Memory Cache)
// ==========================================

// 1. 記憶體快取版 Storage 管理器 (消滅重複的 JSON.parse 與同步 I/O 阻塞)
window.SysStorage = {
    _cache: new Map(),
    _prefix: 'sys_set_member:',
    _cacheKey(key, storage) {
        return (storage === localStorage ? 'L:' : 'S:') + key;
    },
    _members(key, storage, markers = null) {
        let list;
        try { list = JSON.parse(storage.getItem(key) || '[]'); } catch (_) {}
        const members = new Set(Array.isArray(list) ? list.filter(v => typeof v === 'string') : []);
        if (storage === localStorage) {
            const prefix = this._prefix + key + ':';
            for (let i = 0; i < storage.length; i++) {
                const name = storage.key(i);
                if (name && name.startsWith(prefix)) {
                    members.add(name.slice(prefix.length));
                    if (markers) markers.push(name);
                }
            }
        }
        return members;
    },
    getSet(key, storage = localStorage) {
        const ck = this._cacheKey(key, storage);
        if (!this._cache.has(ck)) {
            let set;
            try { set = this._members(key, storage); } catch (_) { set = new Set(); }
            this._cache.set(ck, set);
        }
        return this._cache.get(ck);
    },
    has(key, val, storage = localStorage) {
        return this.getSet(key, storage).has(val);
    },
    add(key, val, storage = localStorage) {
        const set = this.getSet(key, storage);
        if (set.has(val)) return false;
        try {
            // 即使另一個分頁的 storage 事件還沒送達，新增前也會看到它的金鑰／碎片。
            const latest = this._members(key, storage);
            latest.forEach(member => set.add(member));
            if (latest.has(val)) return false;
            if (storage !== localStorage) {
                latest.add(val);
                storage.setItem(key, JSON.stringify([...latest]));
            } else {
                // 各成員先各存一筆；兩個分頁即使同時寫，或在等鎖時關頁也不會互蓋。
                const marker = this._prefix + key + ':' + val;
                storage.setItem(marker, '1');
                const merge = compact => {
                    if (storage.getItem(marker) === null) return; // 已合併或使用者已重設
                    const markers = compact ? [] : null;
                    storage.setItem(key, JSON.stringify([...this._members(key, storage, markers)]));
                    // 同時收攏上次關頁留下的紀錄；只清除本次已寫入陣列的成員。
                    if (markers) markers.forEach(name => storage.removeItem(name));
                };
                if (window.navigator?.locks?.request) {
                    // 所有正常寫入在同一把鎖內合併回原本的陣列。若鎖被拒，獨立紀錄仍有效。
                    window.navigator.locks.request(this._prefix + key, () => merge(true))
                        .catch(err => console.warn('[SysStorage] 保留未合併的成員:', err));
                } else {
                    // 沒有 Web Locks 時保留成員紀錄，下一次讀取會與相容用陣列取聯集。
                    merge(false);
                }
            }
        } catch (err) {
            console.warn('[SysStorage] 寫入失敗:', err);
        }
        set.add(val);
        return true;
    },
    invalidate(key, storage) {
        if (key === null) {
            const scope = this._cacheKey('', storage);
            for (const name of this._cache.keys()) if (name.startsWith(scope)) this._cache.delete(name);
        } else {
            this._cache.delete(this._cacheKey(key, storage));
        }
    },
    removeLocalSet(key) {
        const prefix = this._prefix + key + ':';
        for (let i = localStorage.length - 1; i >= 0; i--) {
            const name = localStorage.key(i);
            if (name && name.startsWith(prefix)) localStorage.removeItem(name);
        }
        localStorage.removeItem(key);
        this.invalidate(key, localStorage);
    },
    clearCache() { this._cache.clear(); }
};

// ==========================================
// ✨ 系統記憶備份與還原 (System Memory Transfer)
// ==========================================
window.SysMemory = {
    FORMAT: 'azustock-memory',
    VERSION: 1,
    MAX_BYTES: 2 * 1024 * 1024,
    SET_KEYS: ['sys_unlocked_secrets', 'sys_read_articles', 'sys_animated_secrets', 'sys_agreed_sensitive', 'sys_clicked_kotoba'],

    // 直接讀取持久化集合（含尚未合併的成員），不使用可能尚未同步的快取。
    snapshot(includeAgreements = false) {
        const data = {};
        for (const key of this.SET_KEYS) {
            if (key === 'sys_agreed_sensitive' && !includeAgreements) continue;
            data[key] = [...window.SysStorage._members(key, localStorage)].sort();
        }
        const theme = localStorage.getItem('theme');
        const scale = localStorage.getItem('sys_text_scale');
        const validThemes = Array.isArray(CONFIG.THEMES) && CONFIG.THEMES.length ? CONFIG.THEMES : ['dark', 'light'];
        if (theme && validThemes.includes(theme)) data.theme = theme;
        if (['0', '1', '2'].includes(scale)) data.sys_text_scale = Number(scale);
        return {
            format: this.FORMAT, version: this.VERSION,
            siteVersion: CONFIG.VERSION, sourceOrigin: window.location.origin,
            exportedAt: new Date().toISOString(), data
        };
    },

    // 完整驗證後才允許任何寫入；未列入白名單的欄位不會被還原。
    validate(payload) {
        const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
        if (!isObject(payload) || payload.format !== this.FORMAT || payload.version !== this.VERSION || !isObject(payload.data)) {
            throw new Error('不支援的記憶備份格式或版本。');
        }
        const data = {};
        const has = key => Object.prototype.hasOwnProperty.call(payload.data, key);
        for (const key of this.SET_KEYS) {
            if (!has(key)) continue;
            const values = payload.data[key];
            if (!Array.isArray(values) || values.some(value => typeof value !== 'string' || !value.trim())) {
                throw new Error('記憶集合包含無效資料。');
            }
            data[key] = [...new Set(values)];
        }
        if (has('theme')) {
            const validThemes = Array.isArray(CONFIG.THEMES) && CONFIG.THEMES.length ? CONFIG.THEMES : ['dark', 'light'];
            if (typeof payload.data.theme !== 'string' || !validThemes.includes(payload.data.theme)) throw new Error('備份的主題設定無效。');
            data.theme = payload.data.theme;
        }
        if (has('sys_text_scale')) {
            const value = payload.data.sys_text_scale;
            if (![0, 1, 2].includes(value)) throw new Error('備份的字體大小設定無效。');
            data.sys_text_scale = value;
        }
        if (!Object.keys(data).length) throw new Error('備份沒有可辨識的系統記憶。');
        return data;
    },

    describe(payload) {
        const parts = [];
        if (typeof payload.siteVersion === 'string' && payload.siteVersion.length <= 80) parts.push('系統版本：' + payload.siteVersion);
        if (typeof payload.exportedAt === 'string' && payload.exportedAt.length <= 80) {
            const date = new Date(payload.exportedAt);
            if (!Number.isNaN(date.getTime())) parts.push('備份時間：' + date.toLocaleString());
        }
        return parts.join('｜');
    },

    // 沿用原有 SysStorage 的獨立成員寫入與 Web Locks 合併機制。
    // add() 會攔截儲存錯誤，因此額外檢查實際持久化的結果，而非只信任回傳值。
    merge(payload, { includeAgreements = false, restorePreferences = false } = {}) {
        const data = this.validate(payload);
        const result = { added: {}, preferences: 0, failed: 0 };
        const storage = window.SysStorage;
        for (const key of this.SET_KEYS) {
            if (!data[key] || (key === 'sys_agreed_sensitive' && !includeAgreements)) continue;
            const before = storage._members(key, localStorage);
            storage.invalidate(key, localStorage);
            for (const value of data[key]) {
                if (!before.has(value)) storage.add(key, value, localStorage);
            }
            storage.invalidate(key, localStorage);
            const after = storage._members(key, localStorage);
            result.added[key] = data[key].filter(value => !before.has(value) && after.has(value)).length;
            result.failed += data[key].filter(value => !after.has(value)).length;
        }
        if (restorePreferences) {
            for (const key of ['theme', 'sys_text_scale']) {
                if (!Object.prototype.hasOwnProperty.call(data, key)) continue;
                try {
                    const value = String(data[key]);
                    if (localStorage.getItem(key) !== value) {
                        localStorage.setItem(key, value);
                        result.preferences++;
                    }
                } catch (_) { result.failed++; }
            }
        }
        return result;
    },

    download(includeAgreements = false, reason = '') {
        const payload = this.snapshot(includeAgreements);
        // 在使用者點擊事件內直接建立本機檔案，不經過 fetch 或外部服務。
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        if (blob.size > this.MAX_BYTES) throw new Error('備份超過 2 MiB，無法以目前格式安全匯出。');
        const filename = `azustock-memory${reason === 'before-import' || reason === 'before-reset' ? '-' + reason : ''}-${payload.exportedAt.replace(/[:.]/g, '-')}.json`;
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        try { link.click(); }
        finally {
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 30000);
        }
        return filename;
    }
};

// 2. HTML 字串安全跳脫與標籤剝除工具
window.escapeHtml = function(str) {
    return String(str ?? '').replace(/[&<>"']/g, ch => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch]);
};

window.stripHtml = function(str) {
    return String(str ?? '').replace(/<[^>]+>/g, '');
};

window.escapeJsSingleQuote = function(str) {
    return String(str ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
};

window.escapeCssAttrValue = function(str) {
    const raw = String(str ?? '');
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
        return CSS.escape(raw);
    }
    return raw.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, ' ');
};

// ==========================================
// ✨ 系統版本比對引擎 (SemVer)
// ==========================================
window.compareVersions = function(v1, v2) {
    // 拔除 "U" 等英文字母，純粹比較數字陣列
    const p1 = String(v1).replace(/[^0-9.]/g, '').split('.').map(Number);
    const p2 = String(v2).replace(/[^0-9.]/g, '').split('.').map(Number);
    for (let i = 0; i < Math.max(p1.length, p2.length); i++) {
        const num1 = p1[i] || 0, num2 = p2[i] || 0;
        if (num1 > num2) return 1;
        if (num1 < num2) return -1;
    }
    return 0;
};

// ==========================================
// ✨ 獨立檔案快取系統 (Singleton Pattern + Hash)
// ==========================================
// Cache successful responses by resource ID and current Hash; deduplicate concurrent requests.
const resourceCache = new Map();
window.getFetchTimeoutMs = function(defaultMs = 8000) {
    return (typeof window.DEBUG_FETCH_TIMEOUT === 'number' && window.DEBUG_FETCH_TIMEOUT > 0)
        ? window.DEBUG_FETCH_TIMEOUT
        : defaultMs;
};

window.loadSharedResource = async function(id, cacheKey, transform, fallback) {
    const version = window.getResVersion(id);
    const existing = resourceCache.get(id);
    if (existing?.version === version) return existing.promise;
    const entry = { version, promise: null };
    entry.promise = Promise.resolve().then(async () => {
        let result = fallback;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), window.getFetchTimeoutMs());
        try {
            const res = await fetch(`./${CONFIG.RESOURCES[id]}?v=${encodeURIComponent(version)}`, { signal: controller.signal });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            result = transform(await res.text());
        } catch (error) {
            // Failed reads are retryable on the next call.
            if (resourceCache.get(id) === entry) resourceCache.delete(id);
        } finally {
            clearTimeout(timeout);
        }
        // A late response must not overwrite a newer resource version.
        if (window.getResVersion(id) !== version) {
            return window.loadSharedResource(id, cacheKey, transform, fallback);
        }
        window[cacheKey] = result;
        return result;
    });
    resourceCache.set(id, entry);
    return entry.promise;
};

window.loadDelimitedMarkdown = function(id, cacheKey) {
    return window.loadSharedResource(id, cacheKey,
        text => text.split(/^\s*---\s*$/m).map(n => n.trim()).filter(n => n.length > 0), []);
};

window.cachedKotobaList = null;
window.getKotobaList = () => window.loadDelimitedMarkdown('kotoba', 'cachedKotobaList');
window.getKotobaProgress = function(notes) {
    const unique = new Set(Array.isArray(notes) ? notes : []);
    const clicked = window.SysStorage?.getSet('sys_clicked_kotoba');
    let unlocked = 0;
    if (clicked) {
        for (const note of unique) {
            if (clicked.has(note)) unlocked++;
        }
    }
    return { unlocked, total: unique.size };
};
window.pickKotoba = function(notes, { exclude = null, preferNewChance = 0.75 } = {}) {
    const unique = Array.from(new Set(
        (Array.isArray(notes) ? notes : []).filter(n => typeof n === 'string' && n.trim().length > 0)
    ));
    if (!unique.length) return null;
    if (unique.length === 1) return unique[0];
    const pool = exclude ? unique.filter(n => n !== exclude) : unique;
    const clicked = window.SysStorage?.getSet('sys_clicked_kotoba');
    const uncollected = clicked ? pool.filter(n => !clicked.has(n)) : pool;
    const collected = clicked ? pool.filter(n => clicked.has(n)) : [];
    const candidates = (uncollected.length && collected.length)
        ? (Math.random() < preferNewChance ? uncollected : collected)
        : pool;
    return candidates[Math.floor(Math.random() * candidates.length)];
};

window.cachedMermaidStyles = null;
window.getMermaidStyles = () => window.loadSharedResource('mermaid_styles', 'cachedMermaidStyles', text => text, '');

window.cachedQuotesList = null;
window.getQuotesList = () => window.loadDelimitedMarkdown('quotes', 'cachedQuotesList');

// ==========================================
// ✨ 全域共用輔助函式 (Global Helpers)
// ==========================================

// 1. 判斷是否為 PWA (Standalone) 模式
window.isPWAEnvironment = function() {
    if (window.DEBUG_FORCE_PWA) return true;
    return Boolean((typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone);
};

// 2. 突破 PWA 限制的 Blob 下載/開新分頁引擎
window.downloadViaBlob = async function(url, filename, isNewTab = false) {
    try {
        const response = await fetch(url);
        if (!response.ok) throw new Error("Network response was not ok");
        const blob = await response.blob();
        
        const blobUrl = window.URL.createObjectURL(blob);
        // ✨ 記憶體防護鎖：暫存目前開啟的 Blob，返回前景後再延遲釋放，避免大 PDF 撐爆 iOS PWA 記憶體導致系統殺程序重載
        if (isNewTab) {
            if (window.__pwa_blob_url && window.__pwa_blob_url !== blobUrl) {
                try { window.URL.revokeObjectURL(window.__pwa_blob_url); } catch (_) {}
            }
            window.__pwa_blob_cache = blob;
            window.__pwa_blob_url = blobUrl;
            if (!window._pwaBlobCleanupBound) {
                window._pwaBlobCleanupBound = true;
                document.addEventListener('visibilitychange', () => {
                    if (document.visibilityState === 'visible' && window.__pwa_blob_url) {
                        const urlToRevoke = window.__pwa_blob_url;
                        setTimeout(() => {
                            if (window.__pwa_blob_url === urlToRevoke) {
                                try { window.URL.revokeObjectURL(urlToRevoke); } catch (_) {}
                                window.__pwa_blob_url = null;
                                window.__pwa_blob_cache = null;
                            }
                        }, 2000);
                    }
                });
            }
        }
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = blobUrl;
        
        if (isNewTab) a.target = '_blank';
        else a.download = filename || 'download';
        
        document.body.appendChild(a);
        a.click();
        
        setTimeout(() => {
            document.body.removeChild(a);
            if (!isNewTab) {
                window.URL.revokeObjectURL(blobUrl);
            }
        }, 500);
        return true;
    } catch (error) {
        console.error("Blob Fetch Error:", error);
        return false;
    }
};

// 3. 整合震動與 Toast 的通用安全下載器 / 開新分頁引擎
window.triggerSecureDownload = async function(url, filename, isNewTab = false) {
    window.triggerHaptic('light');
    
    // 🔥 1. 啟用全域轉圈圈膠囊！在背景拉取檔案時鎖定狀態，防止使用者以為當機
    const actionText = isNewTab ? 'OPENING_FILE...' : 'DOWNLOADING...';
    window.toggleLoading(true, actionText); 
    
    const success = await window.downloadViaBlob(url, filename, isNewTab);
    
    // 🔥 2. 拉取完成後，立刻關閉轉圈圈膠囊
    window.toggleLoading(false); 
    
    if (success) {
        window.triggerHaptic('success');
        // 🔥 3. 補上成功提示，明確告知下載已完成
        const iconSvg = isNewTab ? GLOBAL_SVGS.newTab : GLOBAL_SVGS.jumpDown;
        const toastTitle = `<span style="display: inline-flex; align-items: center; gap: 6px;">${iconSvg} 處理完成</span>`;
        if (window.showSystemToast) {
            window.showSystemToast(toastTitle, isNewTab ? '檔案已準備就緒' : '下載成功', filename, 4000, 'success');
        }
    } else {
        // 🔥 4. 下載失敗時，給予明確的錯誤提示並退回原生瀏覽器開啟
        if (window.showSystemToast) {
            window.showSystemToast('ERROR', '處理失敗', '將嘗試使用瀏覽器原生開啟...', 4000, 'error');
        }
        window.open(url, '_blank'); 
    }
};

window.getRelativeOffsetTop = function(element, container) {
    let itemTop = element.offsetTop;
    let currentEl = element.offsetParent;
    while(currentEl && currentEl !== container) {
        itemTop += currentEl.offsetTop;
        currentEl = currentEl.offsetParent;
    }
    return itemTop;
};

// ==========================================
// ✨ 6. 全域安全 Fetch 防護網 (包含 UI 鎖定、逾時與幽靈渲染防護)
// ==========================================
window.safeFetchWithGuard = async function(url, options = {}) {
    if (window._activeFetcher) window._activeFetcher.abort();
    window._activeFetcher = new AbortController();
    const controller = window._activeFetcher;

    window.toggleLoading(true, options.loadingText || 'FETCHING_DATA...', {
        onCancel: () => controller.abort()
    });
    document.body.style.cursor = 'wait';

    let isTimeout = false;
    let status = null;
    let fetchSucceeded = false;
    const timeoutId = setTimeout(() => { isTimeout = true; controller.abort(); }, window.getFetchTimeoutMs());

    try {
        await window.debugDelay(controller.signal);
        if (window.DEBUG_FORCE_FETCH_FAIL) {
            throw new Error('DEBUG_FORCE_FETCH_FAIL');
        }
        const res = await fetch(url, { signal: controller.signal });
        status = res.status;
        if (!res.ok) throw new Error(`HTTP ${status}`);
        const data = await (options.isJson ? res.json() : res.text());
        if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        fetchSucceeded = true;
        return { success: true, data, status, controller };
    } catch (error) {
        const aborted = controller.signal.aborted && !isTimeout;
        const isOffline = !navigator.onLine || (error.message && error.message.includes('Failed to fetch'));
        return { success: false, aborted, isTimeout, isOffline, status, error, controller };
    } finally {
        clearTimeout(timeoutId);
        if (window._activeFetcher === controller) {
            window._activeFetcher = null;
            const shouldKeep = Boolean(options.keepLoading && fetchSucceeded && !controller.signal.aborted);
            if (!shouldKeep) {
                document.body.style.cursor = '';
                window.toggleLoading(false);
            }
        }
    }
};

// ==========================================
// ✨ 測試用延遲引擎 (Debug Delay Engine)
// ==========================================
window.debugDelay = async function(signal = null) {
    if (CONFIG.DEBUG_FETCH_DELAY > 0) {
        console.log(`[SYS_DEBUG] 強制暫停 ${CONFIG.DEBUG_FETCH_DELAY} 毫秒...`);
        await new Promise((resolve, reject) => {
            if (signal?.aborted) {
                reject(new DOMException('Aborted', 'AbortError'));
                return;
            }
            const onAbort = () => {
                clearTimeout(timer);
                reject(new DOMException('Aborted', 'AbortError'));
            };
            const timer = setTimeout(() => {
                signal?.removeEventListener('abort', onAbort);
                resolve();
            }, CONFIG.DEBUG_FETCH_DELAY);
            signal?.addEventListener('abort', onAbort, { once: true });
        });
    }
};

// ==========================================
// ✨ 文章閱讀時間格式化與續讀進度儲存 (Reading Progress)
// ==========================================
window.getReadingMeterInfo = function(article) {
    if (!article || typeof article !== 'object') return null;
    const wc = Number(article.word_count);
    if (!Number.isFinite(wc) || wc <= 0) return null;
    if (wc >= 2000) return { strokes: 6, label: 'LV5' };
    if (wc >= 1000) return { strokes: 5, label: 'LV4' };
    if (wc >= 100) return { strokes: 3, label: 'LV3' };
    if (wc >= 30) return { strokes: 1, label: 'LV2' };
    return { strokes: 0, label: 'LV1' };
};

window.buildReadingMeterElement = function(item) {
    const readingInfo = window.getReadingMeterInfo?.(item) || null;
    const readingSvg = (typeof GLOBAL_SVGS !== 'undefined' && GLOBAL_SVGS.readingMeter) || '';
    if (!readingInfo || !readingSvg) return null;

    const statsSpan = document.createElement('span');
    statsSpan.className = 'article-reading-stats';
    statsSpan.dataset.level = String(readingInfo.strokes);
    statsSpan.setAttribute('data-tooltip', readingInfo.label);
    statsSpan.setAttribute('aria-label', readingInfo.label);
    statsSpan.innerHTML = readingSvg;

    const meterSvg = statsSpan.querySelector('svg');
    if (meterSvg && readingInfo.strokes > 0) {
        const tiers = [0, 1, 3, 5, 6];
        const prevStrokes = tiers[Math.max(0, tiers.indexOf(readingInfo.strokes) - 1)] || 0;
        const segs = Array.from(meterSvg.querySelectorAll('.rs-seg'));
        segs.map((el, i) => ({
            el,
            i,
            r: (i + 1) > readingInfo.strokes ? 0 : ((i + 1) > prevStrokes ? 2 : 1),
        }))
            .sort((a, b) => (a.r - b.r) || (a.i - b.i))
            .forEach(({ el }) => meterSvg.appendChild(el));
    }
    return statsSpan;
};

window.ReadingProgress = (function() {
    const STORAGE_KEY = 'azu_reading_progress_v1';
    const MAX_ITEMS = 10;
    const MIN_SCROLLABLE_PX = 600;
    const MIN_VERTICAL_SCROLLABLE_PX = 400;
    const MIN_RATIO = 0.15;
    const MIN_PROMPT_RATIO = 0.15;
    const COMPLETE_RATIO = 0.90;

    function isActiveFlag(val) {
        if (val === null || val === undefined || val === false || val === 0) return false;
        if (typeof val === 'string') return val.trim().length > 0;
        return Boolean(val);
    }

    function isEligible(proj, article, options = {}) {
        if (!proj || !article) return false;
        if (isActiveFlag(proj.is_hidden) || isActiveFlag(article.is_hidden)) return false;
        if (String(proj.lock_mode || '').trim().toLowerCase() === 'hidden') return false;
        if (String(article.lock_mode || '').trim().toLowerCase() === 'hidden') return false;
        if (isActiveFlag(proj.required_key) || isActiveFlag(article.required_key)) return false;

        const hasSensitive = isActiveFlag(proj.is_sensitive) || isActiveFlag(article.is_sensitive);
        if (hasSensitive && options.sensitiveConfirmed !== true) {
            if (options.sensitiveConfirmed === false) return false;
            if (typeof window.getPendingSensitiveWarning === 'function') {
                const pid = String(proj.id || '');
                const aid = String(article.id ?? '');
                const scope = typeof window.getMainAgreementScope === 'function'
                    ? window.getMainAgreementScope(proj, article)
                    : '';
                const pWarn = window.getPendingSensitiveWarning(proj.is_sensitive, `PROJ_${pid}`, [`PROJ_${pid}`], scope);
                if (pWarn) return false;
                const aWarn = window.getPendingSensitiveWarning(article.is_sensitive, `ART_${pid}_${aid}`, [`ART_${pid}_${aid}`], scope);
                if (aWarn) return false;
            } else {
                return false;
            }
        }
        return true;
    }

    function _read() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            return parsed.filter(item =>
                item && typeof item === 'object'
                && typeof item.projectId === 'string' && item.projectId
                && typeof item.articleId === 'string' && item.articleId
                && Number.isFinite(Number(item.scrollRatio))
                && Number(item.scrollRatio) > 0
                && Number(item.scrollRatio) < 1
            ).slice(0, MAX_ITEMS);
        } catch (e) {
            return [];
        }
    }

    function _write(items) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
        } catch (e) {
            // 無痕模式或配額不足時靜默略過
        }
    }

    function list() {
        return _read().map(item => Object.assign({}, item));
    }

    function get(projectId, articleId) {
        const pid = String(projectId || '');
        const aid = String(articleId || '');
        if (!pid || !aid) return null;
        return _read().find(item => item.projectId === pid && item.articleId === aid) || null;
    }

    function remove(projectId, articleId) {
        const pid = String(projectId || '');
        const aid = String(articleId || '');
        if (!pid || !aid) return false;
        const current = _read();
        const next = current.filter(item => !(item.projectId === pid && item.articleId === aid));
        if (next.length !== current.length) {
            _write(next);
            return true;
        }
        return false;
    }

    function save(entry) {
        if (!entry || typeof entry !== 'object') return 'ignored';
        const pid = String(entry.projectId || '');
        const aid = String(entry.articleId || '');
        const maxScroll = Number(entry.maxScroll);
        const scrollTop = Number(entry.scrollTop);
        if (!pid || !aid || !Number.isFinite(maxScroll) || !Number.isFinite(scrollTop)) return 'ignored';
        const isVertical = Number.isInteger(entry.verticalIndex) && entry.verticalIndex >= 0;
        const minScrollable = Number.isFinite(Number(entry.minScrollable))
            ? Math.max(0, Number(entry.minScrollable))
            : (isVertical ? MIN_VERTICAL_SCROLLABLE_PX : MIN_SCROLLABLE_PX);
        if (maxScroll < minScrollable) return 'ignored';

        const clampedTop = Math.max(0, Math.min(maxScroll, scrollTop));
        const ratio = clampedTop / maxScroll;
        if (ratio >= COMPLETE_RATIO) {
            remove(pid, aid);
            return 'completed';
        }
        if (ratio < MIN_RATIO) {
            remove(pid, aid);
            return 'cleared';
        }

        const pageScrollTop = Number.isFinite(Number(entry.pageScrollTop))
            ? Math.max(0, Number(entry.pageScrollTop))
            : clampedTop;
        const record = {
            projectId: pid,
            articleId: aid,
            title: String(entry.title || aid),
            projectTitle: String(entry.projectTitle || pid),
            scrollRatio: Math.round(ratio * 1000) / 1000,
            scrollTop: Math.round(pageScrollTop),
            updatedAt: Number.isFinite(Number(entry.updatedAt)) ? Number(entry.updatedAt) : Date.now(),
        };
        if (isVertical) {
            record.verticalIndex = entry.verticalIndex;
        }
        const rest = _read().filter(item => !(item.projectId === pid && item.articleId === aid));
        rest.unshift(record);
        _write(rest);
        return 'saved';
    }

    return {
        STORAGE_KEY,
        MAX_ITEMS,
        MIN_SCROLLABLE_PX,
        MIN_VERTICAL_SCROLLABLE_PX,
        MIN_RATIO,
        MIN_PROMPT_RATIO,
        COMPLETE_RATIO,
        isEligible,
        list,
        get,
        save,
        remove,
    };
})();
// END READING PROGRESS HELPERS
