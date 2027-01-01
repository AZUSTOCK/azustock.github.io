/* ========================================================================== */
/* 3. 金鑰、權限與敏感內容引擎 (Key-Lock & Sensitive Content)                           */
/* ========================================================================== */

window.countUnlockedFragments = function(baseId) {
    const unlockedSet = window.SysStorage.getSet('sys_unlocked_secrets');
    let count = 0;
    const prefix = baseId + '#';
    unlockedSet.forEach(k => { if (k.startsWith(prefix)) count++; });
    return count;
};

// 3b. 統一產生鎖定提示文字 (支援碎片進度顯示，取代原本散落 5 處的重複判斷)
window.getPlainDisplayText = function(raw, context = 'TOOLTIP') {
    const str = String(raw || '');
    const parsed = typeof window.parseDynamicText === 'function' ? window.parseDynamicText(str, context) : str;
    return typeof window.stripHtml === 'function' ? window.stripHtml(parsed) : parsed;
};

window._splitReadProjectTarget = function(rawProj) {
    const s = String(rawProj || '').trim();
    if (!s) return null;
    const atIdx = s.indexOf('@');
    if (atIdx === -1) return { projectId: s, groupId: null };
    const projectId = s.slice(0, atIdx).trim();
    const groupId = s.slice(atIdx + 1).trim();
    if (!projectId || !groupId || groupId.includes('@')) return null;
    return { projectId, groupId };
};

window.parseReadKeySpec = function(rawStr) {
    if (typeof rawStr !== 'string') return null;
    const trimmed = rawStr.trim();
    if (!/^READ:/i.test(trimmed)) return null;
    const silent = /\|\s*SILENT\s*$/i.test(trimmed);
    const body = trimmed.replace(/\|\s*SILENT\s*$/i, '').slice(5).trim();
    if (!body) return null;
    if (body.endsWith(':*')) {
        const target = window._splitReadProjectTarget(body.slice(0, -2));
        if (!target) return null;
        return target.groupId
            ? { type: 'project_all', projectId: target.projectId, groupId: target.groupId, silent, raw: trimmed }
            : { type: 'project_all', projectId: target.projectId, silent, raw: trimmed };
    }
    const countMatch = /^([^:|]+)\|(\d+)$/.exec(body);
    if (countMatch) {
        const target = window._splitReadProjectTarget(countMatch[1]);
        const count = parseInt(countMatch[2], 10);
        if (!target || count < 1) return null;
        return target.groupId
            ? { type: 'project_count', projectId: target.projectId, groupId: target.groupId, count, silent, raw: trimmed }
            : { type: 'project_count', projectId: target.projectId, count, silent, raw: trimmed };
    }
    const artMatch = /^([^:|@]+):([^:|@]+)$/.exec(body);
    if (artMatch) {
        const projectId = artMatch[1].trim();
        const articleId = artMatch[2].trim();
        return (projectId && articleId) ? { type: 'article', projectId, articleId, silent, raw: trimmed } : null;
    }
    return null;
};

window.parseFragmentThreshold = function(token) {
    if (typeof token !== 'string') return null;
    const trimmed = token.trim();
    if (!trimmed || /^READ:/i.test(trimmed)) return null;
    const m = /^([^|]+)\|(\d+)$/.exec(trimmed);
    if (!m) return null;
    const baseId = m[1].trim();
    const count = parseInt(m[2], 10);
    return (baseId && count >= 1) ? { baseId, count } : null;
};

window.expandDetailKeyEntries = function(spec) {
    const rawEntries = Array.isArray(spec) ? spec.flat() : [spec];
    const out = [];
    for (const item of rawEntries) {
        if (typeof item !== 'string' || !item.trim()) continue;
        item.split(',').forEach(part => { const t = part.trim(); if (t) out.push(t); });
    }
    return out;
};

window.getDefaultProjectGroupId = function(proj) {
    if (!proj || !proj.groups || typeof proj.groups !== 'object') return null;
    return Object.keys(proj.groups).find(gid => proj.groups[gid] && proj.groups[gid].default) || null;
};

window.getProjectReadProgress = function(projectId, options = {}) {
    const excludeSelfReadKey = !!options.excludeSelfReadKey;
    const groupId = options.groupId ? String(options.groupId).trim() : null;
    const projects = Array.isArray(window.siteProjects) ? window.siteProjects : [];
    const proj = projects.find(p => p && p.id === projectId) || null;
    if (!proj || !Array.isArray(proj.articles)) {
        return { proj, readCount: 0, totalCount: 0 };
    }
    const defaultGroupId = window.getDefaultProjectGroupId(proj);
    const readSet = window.SysStorage.getSet('sys_read_articles');
    const override = typeof window.isSystemOverrideActive === 'function' && window.isSystemOverrideActive();
    let readCount = 0;
    let totalCount = 0;
    proj.articles.forEach((art, idx) => {
        if (!art) return;
        if (groupId) {
            const effGroup = (art.group && String(art.group).trim()) || defaultGroupId;
            if (effGroup !== groupId) return;
        }
        let eligible = false;
        if (excludeSelfReadKey) {
            if (!override && art.is_hidden) return;
            const req = art.required_key;
            const dependsOnSelfProject = req && window.parseKeyLogic(req).some(grp => grp.some(k => {
                const rs = window.parseReadKeySpec(k);
                return rs && rs.type !== 'article' && rs.projectId === projectId && (!groupId || !rs.groupId || rs.groupId === groupId);
            }));
            if (dependsOnSelfProject) return;
            if (req && !window.isSecretUnlocked(req)) return;
            eligible = true;
        } else {
            eligible = typeof window.isListingVisible === 'function' ? window.isListingVisible(art) : !art.is_hidden;
        }
        if (!eligible) return;
        totalCount++;
        if (readSet.has(window.getArticleReadKey(projectId, art, idx))) readCount++;
    });
    return { proj, readCount, totalCount };
};

window.getLockPromptText = function(item) {
    if (!item) return '';
    if (item.lock_prompt) return item.lock_prompt;
    const req = item.required_key;
    if (!req) return '';
    const isComplex = Array.isArray(req) || (typeof req === 'string' && (req.includes('||') || req.includes('&&')));
    if (isComplex) return '需要多重金鑰';
    if (typeof req === 'string') {
        const readSpec = window.parseReadKeySpec(req);
        if (readSpec) {
            const projects = Array.isArray(window.siteProjects) ? window.siteProjects : [];
            const proj = projects.find(p => p && p.id === readSpec.projectId);
            const projTitle = proj ? window.getPlainDisplayText(proj.title || proj.id) : readSpec.projectId;
            if (readSpec.type === 'article') {
                const art = proj && Array.isArray(proj.articles)
                    ? proj.articles.find(a => a && a.id === readSpec.articleId)
                    : null;
                const artVisible = art && !art.is_hidden && !(art.required_key && !window.isSecretUnlocked(art.required_key));
                return artVisible ? `需要先閱讀「${window.getPlainDisplayText(art.title || art.id)}」` : '需要閱讀指定前置文章';
            }
            const groupTitle = (readSpec.groupId && proj && proj.groups && proj.groups[readSpec.groupId] && proj.groups[readSpec.groupId].title)
                ? window.getPlainDisplayText(proj.groups[readSpec.groupId].title)
                : readSpec.groupId;
            const scopeTitle = groupTitle ? `${projTitle}・${groupTitle}` : projTitle;
            if (readSpec.type === 'project_count') {
                const { readCount } = window.getProjectReadProgress(readSpec.projectId, { excludeSelfReadKey: true, groupId: readSpec.groupId });
                const shown = Math.min(readCount, readSpec.count);
                return proj ? `需要在「${scopeTitle}」閱讀 ${readSpec.count} 篇文章 (${shown}/${readSpec.count})` : `需要閱讀 ${readSpec.count} 篇指定文章 (${shown}/${readSpec.count})`;
            }
            if (readSpec.type === 'project_all') {
                const { readCount, totalCount } = window.getProjectReadProgress(readSpec.projectId, { excludeSelfReadKey: true, groupId: readSpec.groupId });
                return proj ? `需要讀完「${scopeTitle}」所有章節 (${readCount}/${totalCount})` : '需要讀完指定專案所有章節';
            }
        }
        const fragThreshold = window.parseFragmentThreshold(req);
        if (fragThreshold) {
            const current = Math.min(window.countUnlockedFragments(fragThreshold.baseId), fragThreshold.count);
            return `需要收集 [${fragThreshold.baseId}] 碎片 (${current}/${fragThreshold.count})`;
        }
    }
    return `需要金鑰 [${req}]`;
};

// 4. 統一解析金鑰與碎片字串 (支援單一碎片 "KEY_A#1/5|SILENT" 與區間 "KEY_A#1~11|SILENT")
window.parseKeySpec = function(rawEntry) {
    if (typeof rawEntry !== 'string' || !rawEntry.trim()) return null;
    const silent = /\|\s*SILENT\s*$/i.test(rawEntry);
    const rawKey = rawEntry.replace(/\|\s*SILENT\s*$/i, '').trim();
    const match = /^([^#|]+)(?:#([^/#|]+)(?:\/(\d+))?)?$/.exec(rawKey);
    if (!match || !match[1].trim()) return null;

    const baseId = match[1].trim();
    const fragIndex = match[2] ? match[2].trim() : null;
    const reqCount = match[3] ? parseInt(match[3], 10) : 1;
    const hasExplicitTotal = !!match[3];

    if ((match[2] && !fragIndex) || (hasExplicitTotal && (isNaN(reqCount) || reqCount < 1))) {
        return null;
    }

    if (fragIndex && fragIndex.includes('~')) {
        const rangeMatch = /^(\d+)\s*~\s*(\d+)$/.exec(fragIndex);
        if (!rangeMatch) return null;
        const rangeStart = parseInt(rangeMatch[1], 10);
        const rangeEnd = parseInt(rangeMatch[2], 10);
        if (rangeStart < 1 || rangeEnd < rangeStart || (rangeEnd - rangeStart + 1) > 100) {
            return null;
        }
        const storeKeys = [];
        for (let i = rangeStart; i <= rangeEnd; i++) {
            storeKeys.push(`${baseId}#${i}`);
        }
        return {
            rawKey, baseId, fragIndex: `${rangeStart}~${rangeEnd}`,
            reqCount, hasExplicitTotal,
            storeKey: storeKeys[0], storeKeys,
            isRange: true, rangeStart, rangeEnd, silent
        };
    }

    const storeKey = fragIndex ? `${baseId}#${fragIndex}` : baseId;
    return {
        rawKey, baseId, fragIndex, reqCount, hasExplicitTotal,
        storeKey, storeKeys: [storeKey],
        isRange: false, rangeStart: null, rangeEnd: null, silent
    };
};

// 5. 同步喚醒畫面上已達解鎖條件的機密區塊
window.revealUnlockedSecretNodes = function(root = document) {
    const lockedNodes = root.querySelectorAll(
        '.md-secret-block.is-locked, .md-inline-secret.is-locked, .md-stealth-secret.is-locked, .md-stealth-block.is-locked, .pending-auto-unlock'
    );
    lockedNodes.forEach(block => {
        const reqId = block.getAttribute('data-secret-id');
        if (!reqId || !window.isSecretUnlocked(reqId)) return;
        block.classList.remove('is-locked', 'pending-auto-unlock');
        block.classList.add('is-unlocked');
        const placeId = block.getAttribute('data-place-id');
        if (placeId) window.SysStorage.add('sys_animated_secrets', placeId);
    });
};

// 同一可見性規則供目錄、數量、卡片及跑馬燈使用。Override 不會略過金鑰。
window.isListingVisible = function(item) {
    return !!item && (window.isSystemOverrideActive() || !item.is_hidden)
        && !(window.isItemLocked(item) && (item.lock_mode || 'visible') === 'hidden');
};

window.getVisibleArticleCount = function(proj) {
    return Array.isArray(proj?.articles) ? proj.articles.filter(window.isListingVisible).length : 0;
};

// 來源 tags 保持不變；每次依當前可見文章重新計算互斥群組。
window.getProjectDisplayTags = function(proj) {
    const groups = window.STATUS_LIST;
    const statuses = new Set(groups.flat());
    const own = proj.tags || [];
    const visibleArticles = (proj.articles || []).filter(window.isListingVisible);
    const hasStatus = (item, status) => item[`is_${status.toLowerCase()}`] === true || (item.tags || []).includes(status);
    const active = status => hasStatus(proj, status)
        || (status !== 'NEW' && visibleArticles.some(art => hasStatus(art, status)))
        || (status === 'UPDATED' && !proj.is_new && visibleArticles.some(art => ['NEW', 'UPDATED', 'LATEST'].some(tag => hasStatus(art, tag))));
    return [...groups.map(group => group.find(active)).filter(Boolean), ...own.filter(tag => !statuses.has(tag))];
};

// Revision also invalidates cached indices that are not currently open.
window._listingRevision = 0;
window.scheduleListingRefresh = function() {
    window._listingRevision++;
    if (!window._keysRefreshFrame) window._keysRefreshFrame = requestAnimationFrame(() => {
        window._keysRefreshFrame = 0;
        if (typeof window.refreshHomeKeysUI === 'function') window.refreshHomeKeysUI();
        if (typeof window.refreshActiveExplorationModal === 'function') window.refreshActiveExplorationModal();
        const modal = document.getElementById('modal-overlay');
        const viewIndex = document.getElementById('view-index');
        if (modal && modal.classList.contains('open') && viewIndex && viewIndex.classList.contains('active')
            && viewIndex.dataset.viewMode === 'project' && viewIndex.dataset.projectId
            && typeof window.openProjectIndex === 'function') {
            const expectedRev = `${window._listingRevision}:${typeof window.isSystemOverrideActive === 'function' ? window.isSystemOverrideActive() : false}`;
            if (viewIndex.dataset.listingRevision !== expectedRev) {
                window.openProjectIndex(viewIndex.dataset.projectId, true);
            }
        }
    });
};

// ==========================================
// ✨ 機密檔案解鎖記憶引擎 (支援碎片收集 Key Fragments & 多重邏輯 DNF)
// ==========================================
window.parseKeyLogic = function(input) {
    if (Array.isArray(input)) {
        if (input.length > 0 && typeof input[0] === 'string') {
            return input.map(k => [k]);
        }
        return input; 
    }
    if (typeof input !== 'string') return [];
    return input.split('||').map(group => {
        let cleanGroup = group.trim();
        if (cleanGroup.startsWith('(') && cleanGroup.endsWith(')')) {
            cleanGroup = cleanGroup.slice(1, -1).trim();
        }
        return cleanGroup.split('&&').map(k => k.trim()).filter(k => k.length > 0);
    }).filter(g => g.length > 0);
};

window.isSingleKeyUnlocked = function(reqStr) {
    if (!reqStr) return true;
    const readSpec = window.parseReadKeySpec(String(reqStr));
    if (readSpec) {
        const readSet = window.SysStorage.getSet('sys_read_articles');
        if (readSpec.type === 'article') {
            return readSet.has(`${readSpec.projectId}:${readSpec.articleId}`);
        }
        if (readSpec.type === 'project_count') {
            const { proj, readCount } = window.getProjectReadProgress(readSpec.projectId, { excludeSelfReadKey: true, groupId: readSpec.groupId });
            if (proj) return readCount >= readSpec.count;
            if (readSpec.groupId) return false;
            const prefix = `${readSpec.projectId}:`;
            let fallbackCount = 0;
            readSet.forEach(k => { if (typeof k === 'string' && k.startsWith(prefix)) fallbackCount++; });
            return fallbackCount >= readSpec.count;
        }
        if (readSpec.type === 'project_all') {
            const { readCount, totalCount } = window.getProjectReadProgress(readSpec.projectId, { excludeSelfReadKey: true, groupId: readSpec.groupId });
            return totalCount > 0 && readCount >= totalCount;
        }
        return false;
    }

    const parts = String(reqStr).split('|');
    const baseId = parts[0].trim();
    const reqCount = parts.length > 1 ? parseInt(parts[1], 10) : 1;
    
    const unlockedSet = window.SysStorage.getSet('sys_unlocked_secrets');
    if (unlockedSet.has(baseId)) return true; 
    
    if (parts.length > 1) {
        if (isNaN(reqCount) || reqCount < 1) return false;
        return window.countUnlockedFragments(baseId) >= reqCount;
    }
    return false;
};

window.isSecretUnlocked = function(input) {
    if (!input) return true;
    const dnf = window.parseKeyLogic(input);
    if (dnf.length === 0) return true;
    return dnf.some(andGroup => andGroup.every(key => window.isSingleKeyUnlocked(key)));
};

window.unlockSecret = function(rawKey) {
    const spec = window.parseKeySpec(rawKey);
    if (!spec) return null;
    const { baseId, fragIndex, reqCount, hasExplicitTotal, storeKeys, isRange, rangeStart, rangeEnd } = spec;

    let addedCount = 0;
    for (const key of storeKeys) {
        if (window.SysStorage.add('sys_unlocked_secrets', key)) addedCount++;
    }
    const currentCount = window.countUnlockedFragments(baseId);

    if (addedCount === 0) {
        return { status: 'ALREADY_HAVE', baseId, currentCount, reqCount, hasExplicitTotal, fragIndex, isRange, rangeStart, rangeEnd, addedCount: 0 };
    }
    
    window.scheduleListingRefresh();
    
    if (fragIndex) {
        const isComplete = hasExplicitTotal && currentCount >= reqCount;
        const status = isComplete
            ? 'GRANTED_FRAGMENTS_COMPLETE'
            : (isRange ? 'ACQUIRED_RANGE' : 'ACQUIRED_FRAGMENT');
        return {
            status, baseId, currentCount, reqCount, hasExplicitTotal,
            fragIndex, isRange, rangeStart, rangeEnd, addedCount
        };
    }
    return { status: 'GRANTED', baseId };
};

window.grantDetailKeys = function(spec) {
    const entries = window.expandDetailKeyEntries(spec);
    const received = [];
    for (const entry of entries) {
        const parsed = window.parseKeySpec(entry);
        if (!parsed) {
            console.warn('[SYS] 已略過無效的 detail.json key 設定。');
            continue;
        }
        const result = window.unlockSecret(parsed.rawKey);
        if (result && result.status !== 'ALREADY_HAVE') received.push({ result, silent: parsed.silent });
    }
    if (!received.length) return false;

    window.revealUnlockedSecretNodes(document);

    const visible = received.filter(item => !item.silent);
    if (visible.length) {
        let title = '>_ ACCESS_GRANTED';
        let msg = '取得授權金鑰';
        let subMsg;
        if (visible.length === 1) {
            const result = visible[0].result;
            const baseId = window.escapeHtml(result.baseId);
            subMsg = `已解鎖機密 [${baseId}]`;
            if (result.status === 'ACQUIRED_RANGE') {
                title = '>_ FRAGMENT_ACQUIRED';
                msg = '批次取得金鑰碎片';
                subMsg = result.hasExplicitTotal
                    ? `已解鎖 [${baseId}#${result.rangeStart}~${result.rangeEnd}] (進度: ${result.currentCount}/${result.reqCount})`
                    : `已解鎖 [${baseId}#${result.rangeStart}~${result.rangeEnd}]`;
            } else if (result.status === 'ACQUIRED_FRAGMENT') {
                title = '>_ FRAGMENT_ACQUIRED';
                msg = '取得金鑰碎片';
                subMsg = result.hasExplicitTotal
                    ? `進度: ${result.currentCount}/${result.reqCount} [${baseId}]`
                    : `已取得碎片 [${baseId}#${window.escapeHtml(result.fragIndex)}]`;
            } else if (result.status === 'GRANTED_FRAGMENTS_COMPLETE') {
                msg = '金鑰合成完畢';
                subMsg = `權限已解開！(${result.currentCount}/${result.reqCount}) [${baseId}]`;
            }
        } else {
            msg = `取得 ${visible.length} 個金鑰或碎片`;
            subMsg = visible.map(({result}) => `[${window.escapeHtml(result.baseId)}${result.fragIndex ? '#' + window.escapeHtml(result.fragIndex) : ''}]`).join('、');
        }
        if (window.showSystemToast) window.showSystemToast(title, msg, subMsg, 6000, 'success');
        if (window.triggerHaptic) window.triggerHaptic('success');
    }
    return true;
};

// ✨ 動態文字解析引擎 (O(1) 快取查詢版)
window.parseDynamicText = function(text, renderContext = 'DEFAULT') {
    if (!text || typeof text !== 'string') return text;
    return text.replace(/\?\?\[(.*?)\](?:[ \t]*"([^"]+)")?\s*([\s\S]*?)\s*\?\?/g, function(match, key, cover, real) {
        const cleanKey = key.trim();
        const isUnlocked = window.isSecretUnlocked(cleanKey);
        
        if (renderContext === 'TOOLTIP') {
            return isUnlocked ? real.trim() : (cover || '***').trim();
        }

        let strHash = 0;
        for (let i = 0; i < match.length; i++) {
            strHash = Math.imul(31, strHash) + match.charCodeAt(i) | 0;
        }
        
        const placeId = `UI_FX_${renderContext}_${cleanKey}_${strHash}`;
        const hasAnimatedHere = window.SysStorage.has('sys_animated_secrets', placeId);

        let statusClass = 'is-locked';
        if (isUnlocked) {
            statusClass = hasAnimatedHere ? 'is-unlocked already-unlocked' : 'is-unlocked';
            if (!hasAnimatedHere) window.SysStorage.add('sys_animated_secrets', placeId);
        }

        return `<span class="md-stealth-secret ${statusClass}" data-secret-id="${cleanKey}" data-place-id="${placeId}"><span class="stealth-cover">${(cover || '***').trim()}</span><span class="stealth-real">${real.trim()}</span></span>`;
    });
};

// ==========================================
// ✨ 敏感內容雙軌儲存引擎 (Session vs Local)
// ==========================================
window.hasAgreedToSensitive = function(key) {
    if (window._agreedSensitiveTypes && window._agreedSensitiveTypes.has(key)) return true;
    if (window.SysStorage.has('sys_agreed_sensitive', key, localStorage)) return true;
    if (window.SysStorage.has('sys_session_agreed_sensitive', key, sessionStorage)) return true;
    return false;
};

window.saveSensitiveAgreement = function(key, permanent) {
    if (!window._agreedSensitiveTypes) window._agreedSensitiveTypes = new Set();
    window._agreedSensitiveTypes.add(key);
    window.SysStorage.add('sys_session_agreed_sensitive', key, sessionStorage);
    if (permanent) {
        window.SysStorage.add('sys_agreed_sensitive', key, localStorage);
    }
};


// MAIN 的永久同意以專案與 Group 為範圍，而不是逐篇文章。
// null Group 代表未分組文章；使用 JSON tuple 避免不同 ID 組合發生碰撞。
window.getMainAgreementScope = function(project, article = null) {
    if (!project?.id) return null;
    const groupOf = item => item?.group ? String(item.group) : null;
    let group;
    if (article) {
        group = groupOf(article);
    } else {
        // 目錄尚未選擇文章：只有所有文章同屬一個範圍時才允許永久放行。
        const groups = new Set((project.articles || []).map(groupOf));
        if (groups.size > 1) return null;
        group = groups.size ? groups.values().next().value : null;
    }
    return `MAIN_GROUP:${JSON.stringify([String(project.id), group])}`;
};

window.isProjectScopedSensitive = function(type) {
    const tpl = window.SENSITIVE_TEMPLATES && window.SENSITIVE_TEMPLATES[type];
    if (tpl && typeof tpl.project_scope === 'boolean') return tpl.project_scope;
    return type === 'MAIN';
};

window.savePendingSensitiveAgreement = function(warning, permanent, mainScopeKey = null) {
    // 勾選專案範圍模板（預設 MAIN 或 project_scope: true）時，只記住 Group 範圍，避免連帶略過其他 Group 的警告。
    const projectScoped = window.isProjectScopedSensitive(warning.type);
    if (projectScoped && permanent && mainScopeKey) {
        window.saveSensitiveAgreement(mainScopeKey, true);
    } else {
        window.saveSensitiveAgreement(warning.key, !projectScoped && permanent);
    }
};

// 解析舊版警告設定，以及每個警告各自設定略過條件的物件格式。
window.parseSensitiveSetting = function(setting) {
    if (!setting) return { types: [], bypassKey: null };

    if (typeof setting === 'object' && !Array.isArray(setting)) {
        // 此檢查僅用在新版物件格式，不改變既有 required_key 的行為。
        // 空條件在 isSecretUnlocked 中會被視為通過，因此不能直接交給它。
        const validAtom = atom => {
            if (typeof atom !== 'string' || !atom.trim()) return false;
            const parts = atom.trim().split('|');
            if (parts.length > 2 || !parts[0].trim()) return false;
            return parts.length === 1 || (/^\d+$/.test(parts[1].trim()) && parseInt(parts[1], 10) > 0);
        };
        const validCondition = value => {
            if (typeof value === 'string') {
                if (!value.trim()) return false;
                return value.split('||').every(rawGroup => {
                    let group = rawGroup.trim();
                    if (!group) return false;
                    if (group.startsWith('(') && group.endsWith(')')) group = group.slice(1, -1).trim();
                    // 與既有 DNF 語法一致：僅接受整個 AND 群組的外層括號。
                    if (!group || /[()]/.test(group)) return false;
                    return group.split('&&').every(validAtom);
                });
            }
            if (!Array.isArray(value) || !value.length) return false;
            if (value.every(item => typeof item === 'string')) return value.every(validAtom);
            return value.every(group => Array.isArray(group) && group.length > 0 && group.every(validAtom));
        };

        const types = [];
        const bypassByType = Object.create(null);
        for (const [rawType, condition] of Object.entries(setting)) {
            if (condition === false) continue;
            const name = rawType.trim().toUpperCase();
            const known = Object.prototype.hasOwnProperty.call(window.SENSITIVE_TEMPLATES, name);
            const type = known ? name : 'DEFAULT';
            if (!known) console.warn(`[SYS] 未知的 sensitive 警告類型「${rawType}」，改顯示 DEFAULT。`);
            if (Object.prototype.hasOwnProperty.call(bypassByType, type)) {
                // 相同類型若被重複定義，保留警告並停用此類型的略過條件。
                bypassByType[type] = null;
                console.warn(`[SYS] sensitive 警告類型「${type}」重複，已停用其略過條件。`);
                continue;
            }
            types.push(type);
            bypassByType[type] = null;
            if (!known || condition === true) continue;
            if (validCondition(condition)) bypassByType[type] = condition;
            else console.warn(`[SYS] sensitive 警告「${type}」的略過條件無效，將顯示警告。`);
        }
        return { types, bypassKey: null, bypassByType };
    }

    let bypassKey = null;
    let values;
    if (Array.isArray(setting)) {
        values = setting.flatMap(value => String(value).split(/\|\||[,+&]/));
    } else if (typeof setting === 'string') {
        let value = setting.trim();
        const match = value.match(/^(.*?)\s+\|\s+(.*)$/);
        if (match) {
            value = match[1].trim();
            bypassKey = match[2].trim();
        }
        values = value.split(/\|\||[,+&]/);

        // 舊格式中，未指定模板的整個字串是一個金鑰條件，放行前顯示 DEFAULT。
        const hasKnownType = values.some(type =>
            Object.prototype.hasOwnProperty.call(window.SENSITIVE_TEMPLATES, type.trim().toUpperCase())
        );
        if (!match && !hasKnownType) {
            bypassKey = value;
            values = ['DEFAULT'];
        }
    } else {
        values = ['DEFAULT'];
    }

    const types = values.map(value => value.trim().toUpperCase()).filter(Boolean).map(type =>
        Object.prototype.hasOwnProperty.call(window.SENSITIVE_TEMPLATES, type) ? type : 'DEFAULT'
    );
    return { types: [...new Set(types.length ? types : ['DEFAULT'])], bypassKey };
};

window.getPendingSensitiveWarning = function(setting, agreePrefix, legacyKeys = [], mainScopeKey = null) {
    const { types, bypassKey, bypassByType } = window.parseSensitiveSetting(setting);
    if (bypassKey && window.isSecretUnlocked(bypassKey)) return null;
    // 保留舊紀錄原本的有效期限，避免把工作階段的同意自動變成永久同意。
    if (legacyKeys.some(key => window.hasAgreedToSensitive(key))) return null;
    for (const type of types) {
        const key = `${agreePrefix}_${type}`;
        if (window.isProjectScopedSensitive(type) && mainScopeKey && window.hasAgreedToSensitive(mainScopeKey)) continue;
        if (window.hasAgreedToSensitive(key)) continue;
        const condition = bypassByType && bypassByType[type];
        if (condition && window.isSecretUnlocked(condition)) continue;
        return { type, key, bypassCondition: condition || bypassKey || null };
    }
    return null;
};

// ✨ 文章已讀紀錄與 MAIN 警告「最前面未閱讀文章」搜尋引擎
window.getArticleReadKey = function(projectId, article, articleIndex) {
    return `${projectId}:${article?.id || articleIndex}`;
};

window._collectLockedReadKeyTargets = function() {
    const targets = [];
    const projects = Array.isArray(window.siteProjects) ? window.siteProjects : [];
    const override = typeof window.isSystemOverrideActive === 'function' && window.isSystemOverrideActive();
    const inspect = (item, kind) => {
        if (!item || !item.required_key) return;
        if (!override && item.is_hidden) return;
        const dnf = window.parseKeyLogic(item.required_key);
        const readSpecs = dnf.flat().map(k => window.parseReadKeySpec(k)).filter(Boolean);
        if (!readSpecs.length) return;
        if (!window.isSecretUnlocked(item.required_key)) {
            const silent = readSpecs.every(rs => rs.silent);
            targets.push({ item, kind, silent });
        }
    };
    projects.forEach(proj => {
        if (!proj || (!override && proj.is_hidden)) return;
        inspect(proj, 'project');
        if (Array.isArray(proj.articles)) proj.articles.forEach(art => inspect(art, 'article'));
    });
    return targets;
};

window.markArticleRead = function(projectId, article, articleIndex) {
    if (!projectId || !article) return false;
    const readKey = window.getArticleReadKey(projectId, article, articleIndex);
    if (window.SysStorage.has('sys_read_articles', readKey)) return false;

    const lockedBefore = window._collectLockedReadKeyTargets();
    if (!window.SysStorage.add('sys_read_articles', readKey)) return false;

    const newlyUnlocked = lockedBefore.filter(t => window.isSecretUnlocked(t.item.required_key));
    window.scheduleListingRefresh();
    if (typeof window.revealUnlockedSecretNodes === 'function') {
        window.revealUnlockedSecretNodes(document);
    }

    const visibleUnlocks = newlyUnlocked.filter(t => !t.silent);
    if (visibleUnlocks.length) {
        const formatTitle = (item) => window.escapeHtml(window.getPlainDisplayText(item.title || item.id));
        let msg = `已解鎖 ${visibleUnlocks.length} 項新內容`;
        let subMsg = visibleUnlocks.map(t => `[${formatTitle(t.item)}]`).join('、');
        if (visibleUnlocks.length === 1) {
            msg = visibleUnlocks[0].kind === 'project' ? '已解鎖新專案' : '已解鎖新文章';
            subMsg = `已解鎖 [${formatTitle(visibleUnlocks[0].item)}]`;
        }
        if (typeof window.showSystemToast === 'function') {
            window.showSystemToast('>_ ACCESS_GRANTED', msg, subMsg, 6000, 'success');
        }
        if (typeof window.triggerHaptic === 'function') {
            window.triggerHaptic('success');
        }
    }
    return true;
};

window.hasReadArticle = function(projectId, article, articleIndex) {
    if (!projectId || !article) return false;
    return window.SysStorage.has('sys_read_articles', window.getArticleReadKey(projectId, article, articleIndex));
};

window.findFirstUnreadArticleForMain = function(projectId, currentArticleIndex = null, bypassCondition = null) {
    const projects = Array.isArray(window.siteProjects) ? window.siteProjects : [];
    const currentProj = projects.find(p => p.id === projectId);
    if (!currentProj || !Array.isArray(currentProj.articles)) return null;

    const isUnlockedSys = window.isSystemOverrideActive();
    const isProjAccessible = (proj) => {
        if (!proj || !Array.isArray(proj.articles)) return false;
        if (proj.required_key && !window.isSecretUnlocked(proj.required_key)) return false;
        if (!isUnlockedSys && proj.is_hidden) return false;
        return true;
    };
    const isArtAccessible = (art) => {
        if (!art) return false;
        if (art.required_key && !window.isSecretUnlocked(art.required_key)) return false;
        if (!isUnlockedSys && art.is_hidden) return false;
        return true;
    };
    const getReadingOrder = (proj) => {
        const indexed = proj.articles.map((art, idx) => ({ art, idx }));
        if (proj.groups && Object.keys(proj.groups).length > 0) {
            const ordered = [];
            for (const groupId of Object.keys(proj.groups)) {
                ordered.push(...indexed.filter(item => item.art.group === groupId));
            }
            ordered.push(...indexed.filter(item => !Object.prototype.hasOwnProperty.call(proj.groups, item.art.group)));
            return ordered;
        }
        return indexed;
    };
    const articleGrantsKey = (art, targetStoreKey, unlockedSet = null) => {
        if (!art?.key) return false;
        const entries = window.expandDetailKeyEntries(art.key);
        if (targetStoreKey.endsWith('#')) {
            return entries.some(entry => {
                const parsed = window.parseKeySpec(entry);
                return parsed && parsed.storeKeys.some(k => k.startsWith(targetStoreKey) && (!unlockedSet || !unlockedSet.has(k)));
            });
        }
        return entries.some(entry => {
            const parsed = window.parseKeySpec(entry);
            return parsed && parsed.storeKeys.includes(targetStoreKey);
        });
    };

    const currentOrdered = getReadingOrder(currentProj);

    // 1. 優先依 MAIN 綁定的略過金鑰反查：支援 READ: (含 @group) 與實體金鑰／碎片
    if (bypassCondition) {
        const dnf = window.parseKeyLogic(bypassCondition);
        const targetGroup = dnf.find(group => !group.every(k => window.isSingleKeyUnlocked(k)));
        if (targetGroup) {
            const unlockedSet = window.SysStorage.getSet('sys_unlocked_secrets');
            const missingKeys = [];
            for (const reqStr of targetGroup) {
                if (window.isSingleKeyUnlocked(reqStr)) continue;
                const readSpec = window.parseReadKeySpec(reqStr);
                if (readSpec) {
                    const targetProj = projects.find(p => p && p.id === readSpec.projectId);
                    if (targetProj && isProjAccessible(targetProj)) {
                        const ordered = targetProj.id === currentProj.id ? currentOrdered : getReadingOrder(targetProj);
                        if (readSpec.type === 'article') {
                            const hit = ordered.find(({ art, idx }) =>
                                art.id === readSpec.articleId
                                && !(targetProj.id === currentProj.id && idx === currentArticleIndex)
                                && isArtAccessible(art)
                            );
                            if (hit) return { projectId: targetProj.id, articleIndex: hit.idx, article: hit.art };
                        } else {
                            const defGrp = window.getDefaultProjectGroupId(targetProj);
                            const hit = ordered.find(({ art, idx }) => {
                                if (targetProj.id === currentProj.id && idx === currentArticleIndex) return false;
                                if (readSpec.groupId) {
                                    const effGrp = (art.group && String(art.group).trim()) || defGrp;
                                    if (effGrp !== readSpec.groupId) return false;
                                }
                                return isArtAccessible(art) && !window.hasReadArticle(targetProj.id, art, idx);
                            });
                            if (hit) return { projectId: targetProj.id, articleIndex: hit.idx, article: hit.art };
                        }
                    }
                    continue;
                }
                const fragSpec = window.parseFragmentThreshold(reqStr);
                if (fragSpec) {
                    missingKeys.push(`${fragSpec.baseId}#`);
                } else {
                    const baseId = String(reqStr).split('|')[0].trim();
                    if (baseId) missingKeys.push(baseId);
                }
            }

            for (const missingKey of missingKeys) {
                const matchInCurrent = currentOrdered.find(({ art, idx }) =>
                    idx !== currentArticleIndex && isArtAccessible(art) && articleGrantsKey(art, missingKey, unlockedSet)
                );
                if (matchInCurrent) {
                    return { projectId: currentProj.id, articleIndex: matchInCurrent.idx, article: matchInCurrent.art };
                }
            }
            for (const missingKey of missingKeys) {
                for (const otherProj of projects) {
                    if (otherProj.id === currentProj.id || !isProjAccessible(otherProj)) continue;
                    const matchInOther = getReadingOrder(otherProj).find(({ art }) =>
                        isArtAccessible(art) && articleGrantsKey(art, missingKey, unlockedSet)
                    );
                    if (matchInOther) {
                        return { projectId: otherProj.id, articleIndex: matchInOther.idx, article: matchInOther.art };
                    }
                }
            }
        }
    }

    // 2. 兜底：在整個專案依閱讀順序找目前文章之前的第一篇未讀文章
    let candidates = currentOrdered;
    if (currentArticleIndex !== null) {
        const curPos = currentOrdered.findIndex(item => item.idx === currentArticleIndex);
        candidates = curPos > 0 ? currentOrdered.slice(0, curPos) : [];
    }
    const unread = candidates.find(({ art, idx }) =>
        isArtAccessible(art) && !window.hasReadArticle(currentProj.id, art, idx)
    );
    return unread ? { projectId: currentProj.id, articleIndex: unread.idx, article: unread.art } : null;
};

// ==========================================
// ✨ 敏感內容/使用者協議攔截引擎 (Content Warning Engine)
// ==========================================

window.showSensitiveAgreementModal = function(sensitiveType, onAgreeCallback, onDeclineCallback, options = {}) {
    if (document.getElementById('sensitive-modal-overlay')) return;
    const sType = typeof sensitiveType === 'string' ? sensitiveType.toUpperCase() : 'DEFAULT';
    const tpl = window.SENSITIVE_TEMPLATES[sType] || window.SENSITIVE_TEMPLATES["DEFAULT"];
    const isMain = sType === 'MAIN';
    const rec = isMain ? options?.recommendedArticle : null;
    const canRemember = !isMain || Boolean(options.mainScopeKey);
    const rememberText = isMain ? '本作品不再詢問' : '在此設備永久放行';
    const recTitle = rec?.article
        ? window.escapeHtml(window.getPlainDisplayText(rec.article.title || rec.article.id))
        : '';
    const jumpUnreadHtml = recTitle ? `
            <button type="button" id="sensitive-jump-unread-btn" class="sensitive-jump-card">
                <span class="sensitive-jump-icon">${GLOBAL_SVGS.docIcon}</span>
                <span class="sensitive-jump-body">
                    <span class="sensitive-jump-kicker">建議先閱讀未讀前篇</span>
                    <span class="sensitive-jump-title">${recTitle}</span>
                </span>
                <span class="sensitive-jump-arrow">${GLOBAL_SVGS.chevronRight}</span>
            </button>` : '';

    const overlay = document.createElement('div');
    overlay.id = 'sensitive-modal-overlay';
    overlay.className = 'modal-overlay active'; 
    overlay.style.zIndex = '1100'; 
    overlay.style.cursor = 'pointer';
    overlay.style.transition = 'opacity 0.2s ease';
    
    let closing = false;
    const unlockIfIdle = () => {
        const mdModal = document.getElementById('md-modal');
        if (!document.getElementById('sensitive-modal-overlay') && (!mdModal || !mdModal.classList.contains('active'))) {
            window.unlockScroll();
        }
    };
    const closeOverlayAndRun = (afterClose) => {
        if (closing) return false;
        closing = true;
        document.removeEventListener('keydown', escListener);
        overlay.style.opacity = '0';
        overlay.setAttribute('inert', '');
        overlay.style.pointerEvents = 'none';
        setTimeout(() => {
            overlay.remove();
            afterClose();
        }, 250);
        return true;
    };
    const declineAction = () => {
        closeOverlayAndRun(() => {
            unlockIfIdle();
            if (onDeclineCallback) onDeclineCallback();
            else window.history.replaceState(null, '', window.location.pathname);
        });
    };

    const escListener = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); declineAction(); }
    };
    document.addEventListener('keydown', escListener);

    overlay.innerHTML = `
        <div class="sensitive-modal-content${recTitle ? ' has-jump-card' : ''}" data-sensitive-type="${sType}" style="--current-warning-color: ${tpl.color};">
            <button type="button" id="sensitive-close-x" class="sensitive-close-btn">${GLOBAL_SVGS.closeX}</button>
            <div id="sensitive-warning-icon-wrapper" style="color: var(--current-warning-color);">${GLOBAL_SVGS.warning}</div>
            <h2 class="sensitive-title">${tpl.title}</h2>
            <p class="sensitive-desc">
                ${tpl.desc}<br>
                <span class="sensitive-desc-hint" style="font-size: 0.8rem; opacity: 0.7;">(預設僅於本次瀏覽器存續期間放行)</span>
            </p>
            ${jumpUnreadHtml}
            ${canRemember ? `<label class="sensitive-checkbox-label">
                <input type="checkbox" id="sensitive-remember-checkbox">
                <span class="sensitive-checkbox-text">${rememberText}</span>
            </label>` : ''}
            <div class="sensitive-actions">
                <button type="button" id="sensitive-decline-btn" class="btn">不感興趣</button>
                <button type="button" id="sensitive-agree-btn" class="btn">${tpl.btn_text}</button>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);
    window.lockScroll();

    const jumpUnreadBtn = document.getElementById('sensitive-jump-unread-btn');
    if (jumpUnreadBtn && rec) {
        jumpUnreadBtn.onclick = (e) => {
            if (e) { e.preventDefault(); e.stopPropagation(); }
            if (jumpUnreadBtn.disabled || !closeOverlayAndRun(() => {
                try {
                    const result = window.openArticle(rec.projectId, rec.articleIndex);
                    Promise.resolve(result).finally(unlockIfIdle).catch(error => console.error('跳轉未讀前篇失敗：', error));
                } catch (error) {
                    unlockIfIdle();
                    console.error('跳轉未讀前篇失敗：', error);
                }
            })) return;
            jumpUnreadBtn.disabled = true;
        };
    }

    document.getElementById('sensitive-decline-btn').onclick = (e) => { if(e) { e.preventDefault(); e.stopPropagation(); } declineAction(); };
    document.getElementById('sensitive-close-x').onclick = (e) => { if(e) { e.preventDefault(); e.stopPropagation(); } declineAction(); };
    overlay.onclick = (e) => { if (e.target === overlay) { e.preventDefault(); e.stopPropagation(); declineAction(); } };

    document.getElementById('sensitive-agree-btn').onclick = (e) => {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        const btn = document.getElementById('sensitive-agree-btn');
        const isPermanent = Boolean(document.getElementById('sensitive-remember-checkbox')?.checked);
        if (btn.disabled || !closeOverlayAndRun(() => {
            try {
                const result = onAgreeCallback ? onAgreeCallback(isPermanent) : null;
                Promise.resolve(result).finally(unlockIfIdle).catch(error => console.error('內容警告後續流程失敗：', error));
            } catch (error) {
                unlockIfIdle();
                console.error('內容警告後續流程失敗：', error);
            }
        })) return;
        btn.disabled = true;
    };
};

