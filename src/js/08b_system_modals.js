// ==========================================
// ✨ 系統級 Markdown 彈窗共用引擎 (Credits, License, Privacy 等)
// ==========================================
window.cachedMarkdownFiles = {}; // 統一管理快取

window.updateSystemModalUrl = function(sysType, params = {}) {
    const sp = new URLSearchParams();
    sp.set('sys', sysType);
    Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== null && String(v).trim() !== '') {
            sp.set(k, String(v).trim());
        }
    });
    const targetUrl = `${window.location.pathname}?${sp.toString()}`;
    window.history.replaceState({ path: targetUrl, sys: sysType, ...params }, '', targetUrl);
};

window.handleSystemModalRouting = function(urlParams) {
    const sysParam = (urlParams.get('sys') || '').trim().toLowerCase();
    if (!sysParam) return false;
    if (sysParam === 'credits') {
        window.showCreditsModal();
        return true;
    }
    if (sysParam === 'license' || sysParam === 'licence') {
        window.showLicenseModal(urlParams.get('lang') || 'zh');
        return true;
    }
    if (sysParam === 'changelog' || sysParam === 'log') {
        window.showChangelogModal(true, urlParams.get('v'));
        return true;
    }
    return false;
};

window.showSystemMarkdownModal = async function(title, badgeText, fetchUrl, cacheKey, extraHtml = '', options = {}) {
    window.checkUpdatesInBackground?.();
    const navigation = window.beginModalNavigation();

    let mdText = "載入失敗"; let isError = false; let lastFetchResult = null;

    const version = window.getResVersion(cacheKey);
    const cached = window.cachedMarkdownFiles[cacheKey];
    if (cached?.version === version) {
        mdText = cached.text;
    } else {
        const fetchResult = await window.safeFetchWithGuard(`${fetchUrl}?v=${encodeURIComponent(version)}`, { isJson: false, keepLoading: true });
        lastFetchResult = fetchResult;
        if (fetchResult.aborted || navigation !== window._modalNavigation) return;

        if (fetchResult.success) {
            mdText = fetchResult.data;
            window.cachedMarkdownFiles[cacheKey] = { version, text: mdText };
        } else {
            console.error(`${title} 載入失敗:`, fetchResult.error);
            isError = true;
        }
    }

    if (navigation !== window._modalNavigation) return;

    switchModalContent(
        () => {
            const modalOverlay = document.getElementById('md-modal');
            const modalBody = window.setModalView('article');
            
            window.renderTocMenu?.([]);
            
            const modalTopLeft = document.getElementById('modal-top-left');
            if (modalTopLeft) {
                modalTopLeft.innerHTML = `
                    <div class="index-header-container">
                        <h1 class="index-header-title">${options.titleHtml || title}</h1>
                        <div class="index-header-actions">
                            <span class="article-count-badge">${badgeText}</span>
                        </div>
                    </div>
                `;
            }

            if (isError) {
                window._retrySystemMarkdownModal = () => window.showSystemMarkdownModal(title, badgeText, fetchUrl, cacheKey, extraHtml, options);
                const sysRetryBtn = `<button type="button" class="btn sys-error-btn" onclick="window._retrySystemMarkdownModal?.()">${GLOBAL_SVGS.retry} 重新載入</button>`;
                modalBody.innerHTML = window.getSystemErrorHtml('Loading failed', `無法載入 ${title} 檔案。<br>${window.formatFetchErrorReason(lastFetchResult)}`, sysRetryBtn);
            } else {
                // ✨ 核心修改：將 ${extraHtml} 移到 .markdown-body 的上方！
                // 同時微調 markdown-body 的 marginTop，讓它與上方按鈕保持完美間距
                const endMarkerHtml = window.getEndMarkerHtml ? window.getEndMarkerHtml('is-article-marker') : '';
                modalBody.innerHTML = `
                    ${extraHtml}
                    <div class="markdown-body" style="margin-top: 0; padding-bottom: 2rem;">
                        ${marked.parse(mdText)}
                    </div>
                    ${endMarkerHtml}
                `;
            }

            const modalContainer = document.querySelector('.modal-content');
            const topBar = document.querySelector('.modal-top-bar');
            if (modalContainer && topBar) window.initProgressBar(topBar, modalContainer, 'top', 'reading-progress-bar');

            if (options.routeKey) {
                window.updateSystemModalUrl(options.routeKey, options.routeParams || {});
            }
            if (!isError && typeof options.onAfterRender === 'function') {
                options.onAfterRender();
            }

            setInteractiveLayer(modalOverlay, true);
            window.lockScroll();
            window.syncEndMarkers?.(modalBody);
        },
        () => {
            const modalContainer = document.querySelector('.modal-content');
            if (modalContainer) modalContainer.scrollTo({ top: 0, behavior: 'auto' });
            window.syncEndMarkers?.(document.getElementById('modal-body') || document);
        },
        true,
        {
            isHeavyHint: String(mdText || '').length >= (window.HEAVY_MARKDOWN_LENGTH || 8000),
            onReady: () => window.finishModalLoading(navigation)
        }
    );
};

// ✨ 使用時只需呼叫一行，乾淨俐落！
window.showCreditsModal = () => window.showSystemMarkdownModal(
    'Credits',
    'Acknowledgments',
    `./${CONFIG.RESOURCES.credits}`,
    'credits',
    '',
    { routeKey: 'credits' }
);

window.showLicenseModal = (initialLang = 'zh') => {
    const activeLang = ['zh', 'en', 'ja'].includes(String(initialLang || '').toLowerCase())
        ? String(initialLang).toLowerCase()
        : 'zh';
    return window.showSystemMarkdownModal(
        'License & Copyright',
        'important',
        `./${CONFIG.RESOURCES.copyright}`,
        'copyright',
        `<div id="bilingual-switcher"><div class="lang-tabs">
            <button class="lang-btn${activeLang === 'zh' ? ' active' : ''}" data-lang="zh" onclick="window.switchBilingualTab('zh', this)">中文版</button>
            <button class="lang-btn${activeLang === 'en' ? ' active' : ''}" data-lang="en" onclick="window.switchBilingualTab('en', this)">English</button>
            <button class="lang-btn${activeLang === 'ja' ? ' active' : ''}" data-lang="ja" onclick="window.switchBilingualTab('ja', this)">日本語</button>
        </div></div>`,
        {
            titleHtml: 'License<span class="title-hideable"> &amp; Copyright</span>',
            routeKey: 'license',
            routeParams: activeLang !== 'zh' ? { lang: activeLang } : {},
            onAfterRender: () => {
                const btn = document.querySelector(`#bilingual-switcher .lang-btn[data-lang="${window.escapeCssAttrValue(activeLang)}"]`);
                window.switchBilingualTab(activeLang, btn);
            }
        }
    );
};

// ==========================================
// ✨ 升級版系統日誌：支援兩層式架構、平滑動畫過場，與「手動強制更新檢查」！
// ==========================================
window.cachedChangelogs = null;
window.cachedChangelogVersion = null;

// ✨ 若更新日誌採用「頂層 ## 分組（內含 ### 類別）」的純 Markdown 結構，自動升格為互動頁籤（維持 GitHub／Discord 純文字相容）
window.enhanceChangelogScopeTabs = function(markdownEl, modalBodyEl, onTabChange = null) {
    if (!markdownEl) return false;
    const children = Array.from(markdownEl.children);
    const h2Indices = [];
    children.forEach((el, idx) => {
        if (el.tagName === 'H2') h2Indices.push(idx);
    });
    if (h2Indices.length < 2) return false;

    const rawSections = h2Indices.map((startIdx, i) => {
        const endIdx = i + 1 < h2Indices.length ? h2Indices[i + 1] : children.length;
        const nodes = children.slice(startIdx, endIdx);
        const heading = nodes[0];
        const hasSubHeadings = nodes.slice(1).some(n => n.tagName === 'H3' || Boolean(n.querySelector?.('h3')));
        return { heading, nodes, hasSubHeadings };
    });
    if (!rawSections.every(sec => sec.hasSubHeadings)) return false;

    const formatScopeLabel = (rawTitle) => {
        const clean = String(rawTitle || '').trim();
        if (/^frontend\b/i.test(clean)) return 'Frontend';
        if (/^(tooling|backend|build|pipeline|dev\s*tools)\b/i.test(clean)) return 'Tools & Build';
        if (/^docs?\b/i.test(clean)) return 'Docs';
        return clean.replace(/\s*\([^)]*\)\s*$/, '').trim() || clean;
    };

    const toSlug = (text, fallback) =>
        String(text || '').trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-').replace(/^-+|-+$/g, '') || fallback;

    const usedIds = new Set();
    const makeUniqueId = (base) => {
        let candidate = base;
        let seq = 2;
        while (usedIds.has(candidate)) {
            candidate = `${base}-${seq++}`;
        }
        usedIds.add(candidate);
        return candidate;
    };

    const tabBar = document.createElement('div');
    tabBar.className = 'tab-buttons';
    tabBar.setAttribute('role', 'tablist');
    tabBar.setAttribute('aria-label', '更新分類篩選');

    const panels = [];
    let totalItems = 0;

    rawSections.forEach((sec, idx) => {
        const rawTitle = (sec.heading.textContent || '').trim();
        const slug = toSlug(rawTitle, `scope-${idx + 1}`);
        const panel = document.createElement('div');
        panel.className = 'changelog-scope-panel';
        panel.dataset.scopeKey = slug;
        panel.setAttribute('role', 'tabpanel');
        panel.id = `changelog-scope-panel-${idx + 1}`;

        sec.nodes.forEach(node => panel.appendChild(node));

        // 避免多個分組內同名 ### add / ### fix 的 heading ID 碰撞
        sec.heading.id = makeUniqueId(sec.heading.id || `md-sys-${slug}`);
        panel.querySelectorAll('h3').forEach((h3, hIdx) => {
            const rawSub = (h3.id || '').replace(/^md-sys-/, '')
                || toSlug(h3.textContent, `item-${hIdx + 1}`);
            h3.id = makeUniqueId(`md-sys-${slug}-${rawSub}`);
        });

        const itemCount = panel.querySelectorAll('ol > li, ul > li').length;
        totalItems += itemCount;
        panels.push({ key: slug, label: formatScopeLabel(rawTitle), count: itemCount, el: panel });
    });

    markdownEl.appendChild(tabBar);
    panels.forEach(p => markdownEl.appendChild(p.el));

    const tabSpecs = [
        { key: 'all', label: 'All', count: totalItems, controls: panels.map(p => p.el.id).join(' ') },
        ...panels.map(p => ({ key: p.key, label: p.label, count: p.count, controls: p.el.id })),
    ];

    const buttons = tabSpecs.map((spec, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = idx === 0 ? 'tab-btn active' : 'tab-btn';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');
        btn.setAttribute('aria-controls', spec.controls);
        btn.dataset.scopeKey = spec.key;
        const countSuffix = spec.count > 0 ? ` (${spec.count})` : '';
        btn.textContent = `${spec.label}${countSuffix}`;
        btn.addEventListener('click', () => activateTab(spec.key, btn));
        tabBar.appendChild(btn);
        return btn;
    });

    const activateTab = (key, activeBtn) => {
        buttons.forEach(b => {
            const isSel = b === activeBtn;
            b.classList.toggle('active', isSel);
            b.setAttribute('aria-selected', isSel ? 'true' : 'false');
        });
        panels.forEach(p => {
            const visible = key === 'all' || p.key === key;
            p.el.hidden = !visible;
            p.el.style.display = visible ? '' : 'none';
        });
        window.scrollTabButtonToStart?.(tabBar, activeBtn, 'smooth');
        tabBar._syncTabBarShell?.();
        const scroller = document.querySelector('.modal-content');
        if (scroller) {
            const topBar = scroller.querySelector('.modal-top-bar');
            const stickyBarEl = tabBar.parentElement?.classList?.contains('tab-bar-shell') ? tabBar.parentElement : tabBar;
            const firstVisible = panels.find(p => !p.el.hidden)?.el;
            if (firstVisible) {
                const panelTop = window.getRelativeOffsetTop ? window.getRelativeOffsetTop(firstVisible, scroller) : firstVisible.offsetTop;
                const barTop = panelTop - (topBar ? topBar.offsetHeight : 0) - stickyBarEl.offsetHeight;
                if (scroller.scrollTop > barTop) {
                    scroller.scrollTo({ top: Math.max(0, barTop), behavior: 'auto' });
                }
            }
            scroller.dispatchEvent(new Event('scroll'));
        }
        if (typeof onTabChange === 'function') onTabChange(key);
        window.syncEndMarkers?.(modalBodyEl || markdownEl);
    };

    window.enhanceScrollableTabBar?.(tabBar);
    return true;
};

window.showChangelogModal = async function(isSystemFallback = false, targetLogId = null, forceRetry = false) {
    const navigation = window.beginModalNavigation();
    let fetchError = false;
    let logFetchResult = null;

    if (!isSystemFallback) {
        // 手動點擊版本按鈕一律即時檢查（不受背景檢查冷卻時間限制），並同步最新 data_version.json
        const now = Date.now();
        const dataPromise = fetch(`./data_version.json?t=${now}`).then(r => r.ok ? r.json() : null).catch(() => null);
        const vResult = await window.safeFetchWithGuard(`./version.json?t=${now}`, { isJson: true });
        if (vResult.aborted || navigation !== window._modalNavigation) return;
        const freshDataVersions = await dataPromise;
        if (navigation !== window._modalNavigation) return;
        if (freshDataVersions && typeof freshDataVersions === 'object' && !Array.isArray(freshDataVersions)) {
            window._dataVersions = freshDataVersions;
        }
        window._lastBgUpdateCheckAt = now;
        if (vResult.success && vResult.data && vResult.data.version && vResult.data.version !== CONFIG.VERSION) {
            const nextVer = vResult.data.version;
            console.warn(`[MANUAL_UPDATE] 發現新版本 ${nextVer}，準備強制更新...`);
            sessionStorage.setItem('sys_intent', 'changelog');
            sessionStorage.removeItem('sys_reboot_count');

            // 🔥 直接呼叫共用過場畫面引擎
            window.showSystemRebootScreen(
                'MANUAL_OVERRIDE : UPDATE', 
                CONFIG.VERSION, 
                nextVer, 
                'FETCHING_AND_REBOOTING', 
                true
            );
            
            window.reloadWithCacheBust(1800);
            return;
        }
    }

    const logVersion = window.getResVersion('changelogs');
    if (forceRetry || window.cachedChangelogs === null || window.cachedChangelogVersion !== logVersion) {
        window.cachedChangelogs = null;
        window.cachedChangelogGroups = {};
        const baseLogUrl = `./changelogs.json?v=${encodeURIComponent(logVersion)}`;
        const logUrl = forceRetry ? window.withRetryParam(baseLogUrl) : baseLogUrl;
        const logResult = await window.safeFetchWithGuard(logUrl, { isJson: true });
        logFetchResult = logResult;
        if (logResult.aborted || navigation !== window._modalNavigation) return;
        if (logResult.success && Array.isArray(logResult.data)) {
            window.cachedChangelogs = logResult.data;
            window.cachedChangelogGroups = {};
            window.cachedChangelogVersion = logVersion;
        } else if (logResult.success && logResult.data && Array.isArray(logResult.data.logs)) {
            window.cachedChangelogs = logResult.data.logs;
            window.cachedChangelogGroups = (logResult.data.groups && typeof logResult.data.groups === 'object') ? logResult.data.groups : {};
            window.cachedChangelogVersion = logVersion;
        } else {
            console.error("日誌讀取或更新檢查失敗:", logResult.error || '無法載入 changelogs.json');
            fetchError = true;
        }
    }

    // 另一個頁面或錯誤畫面已接手時，不再更新 DOM。
    if (navigation !== window._modalNavigation) return;

    // 共用版本分組推導與樣式輔助函式（列表與內文頂部共用）
    const deriveLogGroup = (log) => {
        if (log && log.group && String(log.group).trim()) return String(log.group).trim();
        const m = String((log && log.version) || '').trim().match(/^([A-Za-z]*\d+\.\d+)/);
        return m ? m[1] : 'other';
    };
    const buildLogGroupContext = () => {
        const groupsMeta = window.cachedChangelogGroups || {};
        const logs = Array.isArray(window.cachedChangelogs) ? window.cachedChangelogs : [];
        const groupedMap = new Map();
        logs.forEach(log => {
            const gId = deriveLogGroup(log);
            if (!groupedMap.has(gId)) groupedMap.set(gId, []);
            groupedMap.get(gId).push(log);
        });
        const orderedGroupIds = Array.from(groupedMap.keys()).sort((a, b) => {
            const oa = groupsMeta[a] && Number.isFinite(Number(groupsMeta[a].order)) ? Number(groupsMeta[a].order) : null;
            const ob = groupsMeta[b] && Number.isFinite(Number(groupsMeta[b].order)) ? Number(groupsMeta[b].order) : null;
            if (oa !== null && ob !== null) return oa - ob;
            if (oa !== null) return -1;
            if (ob !== null) return 1;
            return 0;
        });
        const styleMap = new Map();
        let colorIndex = 0;
        orderedGroupIds.forEach(groupId => {
            const groupData = groupsMeta[groupId] || {};
            const groupTitle = groupData.title || (groupId === 'other' ? 'Other' : `${groupId} Series`);
            const { groupColor, isHighlight, themeClass, customStyle, labelStyle, nextColorIndex } = window.resolveGroupStyle(groupData, colorIndex);
            colorIndex = nextColorIndex;
            styleMap.set(groupId, { groupId, groupData, groupTitle, groupColor, isHighlight, themeClass, customStyle, labelStyle });
        });
        return { groupedMap, orderedGroupIds, styleMap };
    };

    // 共用標題渲染 (邏輯同步精簡)
    function renderChangelogHeader(isDetail = false, logData = null) {
        const modalTopLeft = document.getElementById('modal-top-left');
        if (!modalTopLeft) return;
        
        if (!isDetail) {
            modalTopLeft.innerHTML = `
                <div class="index-header-container">
                    <h1 class="index-header-title"><span class="title-hideable">System </span>Changelog</h1>
                    <div class="index-header-actions">
                        <span class="article-count-badge">Update History</span>
                    </div>
                </div>
            `;
        } else {
            let activeStatus = logData ? logData.status : 'UPDATE';
            let badgeHTML = logData ? `<span class="status-badge" data-status="${activeStatus}">${logData.status}</span>` : '';

            const logs = Array.isArray(window.cachedChangelogs) ? window.cachedChangelogs : [];
            const logIndex = logData ? logs.findIndex(l => l.id === logData.id) : -1;
            const prevLog = logIndex > 0 ? logs[logIndex - 1] : null;
            const nextLog = (logIndex >= 0 && logIndex < logs.length - 1) ? logs[logIndex + 1] : null;

            const makeCapsuleBtn = (item, type) => {
                const iconSvg = type === 'prev' ? GLOBAL_SVGS.chevronLeft : GLOBAL_SVGS.chevronRight;
                if (!item) {
                    return `<button class="capsule-btn ${type} disabled" disabled>${iconSvg}</button>`;
                }
                const label = type === 'prev' ? '較新版本' : '較舊版本';
                const safeId = window.escapeHtml(window.escapeJsSingleQuote(item.id));
                const safeVer = String(item.version || item.id).replace(/"/g, '&quot;');
                const navLogHref = window.escapeHtml(`?sys=changelog&v=${encodeURIComponent(item.id)}`);
                return `<a href="${navLogHref}" class="capsule-btn ${type}" onclick="if (window.isPlainLeftClick(event)) { event.preventDefault(); window.renderChangelogDetail('${safeId}'); }" data-tooltip="${label}：${safeVer}" aria-label="${label}：${safeVer}">${iconSvg}</a>`;
            };

            const sequenceHtml = (logs.length > 1 && logIndex >= 0)
                ? `<div class="capsule-divider"></div>${makeCapsuleBtn(prevLog, 'prev')}<span class="capsule-progress">${logIndex + 1} / ${logs.length}</span>${makeCapsuleBtn(nextLog, 'next')}`
                : '';

            let groupHtml = '';
            if (logData) {
                const { styleMap } = buildLogGroupContext();
                const gInfo = styleMap.get(deriveLogGroup(logData));
                if (gInfo) {
                    groupHtml = `<div class="article-group-label${gInfo.themeClass}"${gInfo.labelStyle}>${window.parseDynamicText(gInfo.groupTitle, 'GROUP_TITLE')}</div>`;
                }
            }

            const statsSpan = window.buildReadingMeterElement?.(logData) || null;
            modalTopLeft.innerHTML = `
                <div class="changelog-header-row">
                    <div class="top-nav-stack">
                        ${groupHtml}
                        <div class="unified-nav-capsule">
                            <a href="?sys=changelog" class="capsule-btn main-back" onclick="if (window.isPlainLeftClick(event)) { event.preventDefault(); window.renderChangelogIndex(true); }" data-tooltip="返回清單">${GLOBAL_SVGS.arrowLeft}<span class="capsule-back-text">清單</span></a>${sequenceHtml}
                        </div>
                    </div>
                    <div class="changelog-meta">
                        <span class="changelog-version">${logData ? logData.version : ''}</span>
                        ${badgeHTML}
                        <span class="changelog-date">${logData ? logData.date : ''}</span>
                    </div>
                </div>
            `;
            if (statsSpan) {
                modalTopLeft.querySelector('.changelog-meta')?.appendChild(statsSpan);
            }
        }
    }

    // 2. 渲染第一層：索引清單（與專案目錄共用 #view-index 雙視圖模板，避免重繪與 TOC 閃爍）
    window.renderChangelogIndex = function(restoreScroll = false) {
        switchModalContent(
            () => {
                const modalOverlay = document.getElementById('md-modal');
                const viewIndex = window.setModalView('index');

                // ✨ 隱藏閱讀進度條（TOC 交由 renderTocMenu 原地沿用或移除，不手動清空）
                const progressBar = document.getElementById('reading-progress-bar');
                if (progressBar) progressBar.style.display = 'none';

                renderChangelogHeader(false);

                const currentVersionKey = String(window.cachedChangelogVersion || '');
                if (fetchError || !window.cachedChangelogs) {
                    const targetArg = targetLogId ? `'${window.escapeJsSingleQuote(targetLogId)}'` : 'null';
                    const retryIndexBtn = `<button type="button" class="btn sys-error-btn" onclick="window.showChangelogModal(${Boolean(isSystemFallback)}, ${targetArg}, true)">${GLOBAL_SVGS.retry} 重新載入</button>`;
                    viewIndex.innerHTML = window.getSystemErrorHtml('Loading failed', `無法載入版本日誌。<br>${window.formatFetchErrorReason(logFetchResult)}`, retryIndexBtn);
                    delete viewIndex.dataset.viewMode;
                    delete viewIndex.dataset.changelogVersion;
                    window.renderTocMenu?.([]);
                } else {
                    const { groupedMap, orderedGroupIds, styleMap } = buildLogGroupContext();
                    const needsRender = viewIndex.dataset.viewMode !== 'changelog'
                        || viewIndex.dataset.changelogVersion !== currentVersionKey
                        || !viewIndex.querySelector('.changelog-list-item');

                    let tocItems = [];
                    if (needsRender) {
                        const renderLogLi = (log, isHighlightGroup, themeClass = '', customStyle = '') => {
                            const activeStatus = log.status;
                            const badgeHTML = `<span class="status-badge title-badge" data-status="${activeStatus}">${log.status}</span>`;
                            const safeId = window.escapeHtml(window.escapeJsSingleQuote(log.id));
                            const logHref = window.escapeHtml(`?sys=changelog&v=${encodeURIComponent(log.id)}`);
                            const liClass = isHighlightGroup ? `article-li is-highlight changelog-list-item${themeClass}` : `article-li is-highlight changelog-list-item`;
                            return `
                                <li id="changelog-item-${log.id}" class="${liClass}" data-status="${activeStatus}"${customStyle}>
                                    <a href="${logHref}" class="article-link" onclick="if (window.isPlainLeftClick(event)) { event.preventDefault(); window.renderChangelogDetail('${safeId}'); }" >
                                        <div class="article-item-icon-wrap">
                                            <div class="article-item-fallback changelog-item-icon">${GLOBAL_SVGS.docIconLg}</div>
                                        </div>
                                        <div class="article-item-content">
                                            <div class="article-item-title-row">
                                                <span class="article-item-title"><span class="changelog-item-version">${log.version}</span>${badgeHTML}</span>
                                                <span class="article-item-desc">${log.description}</span>
                                            </div>
                                            <span class="article-item-date">${log.date}</span>
                                        </div>
                                    </a>
                                </li>
                            `;
                        };

                        let listHTML = '';
                        let isFirstGroup = true;

                        orderedGroupIds.forEach(groupId => {
                            const groupLogs = groupedMap.get(groupId) || [];
                            if (groupLogs.length === 0) return;
                            const { groupData, groupTitle, groupColor, isHighlight, themeClass, customStyle } = styleMap.get(groupId);
                            const topMargin = isFirstGroup ? '0rem' : '1.2rem';
                            const inlineStyles = groupColor ? ` --current-group-color: ${groupColor};` : '';
                            const safeGroupId = `changelog-group-${groupId.replace(/[\s.&]+/g, '-').replace(/-+/g, '-')}`;

                            listHTML += `
                                <div id="${safeGroupId}" class="group-header${themeClass}" style="margin-top: ${topMargin}; margin-bottom: 0.8rem;${inlineStyles}">
                                    <div class="group-header-text">
                                        <div class="group-header-title">${window.parseDynamicText(groupTitle, 'GROUP_TITLE')}</div>${groupData.description ? `<div class="group-header-desc">${window.parseDynamicText(groupData.description, 'GROUP_DESC')}</div>` : ''}
                                    </div>
                                </div>
                                <ul class="article-list-ul">
                            `;
                            groupLogs.forEach(log => {
                                listHTML += renderLogLi(log, isHighlight, themeClass, customStyle);
                            });
                            listHTML += '</ul>';
                            isFirstGroup = false;
                        });

                        if (listHTML) {
                            listHTML += window.getEndMarkerHtml('is-index-marker');
                        }
                        viewIndex.innerHTML = listHTML;
                        viewIndex.dataset.viewMode = 'changelog';
                        viewIndex.dataset.changelogVersion = currentVersionKey;
                        delete viewIndex.dataset.projectId;
                        delete viewIndex.dataset.sort;
                        delete viewIndex.dataset.listingRevision;
                    }

                    orderedGroupIds.forEach(groupId => {
                        const groupLogs = groupedMap.get(groupId) || [];
                        if (groupLogs.length === 0) return;
                        const { groupTitle } = styleMap.get(groupId);
                        const safeGroupId = `changelog-group-${groupId.replace(/[\s.&]+/g, '-').replace(/-+/g, '-')}`;
                        tocItems.push({
                            label: window.parseDynamicText(groupTitle, 'TOC_GROUP'),
                            targetHash: `#${safeGroupId}`,
                            className: 'toc-h1'
                        });
                    });

                    window.renderTocMenu?.(tocItems.length >= 2 ? tocItems : [], '版本分群');
                }
                
                window.updateSystemModalUrl('changelog');
                setInteractiveLayer(modalOverlay, true);
                window.lockScroll();
            },
            () => {
                const modalContainer = document.querySelector('.modal-content');
                if (modalContainer) {
                    if (restoreScroll && window.lastReadChangelogId) {
                        const baseScroll = typeof window._changelogScrollTopCache === 'number' ? window._changelogScrollTopCache : 0;
                        const initialTargetScroll = Math.max(0, window.calculateIdealScrollCache('view-index', `changelog-item-${window.lastReadChangelogId}`, baseScroll));
                        window._changelogScrollTopCache = initialTargetScroll;
                        modalContainer.scrollTo({ top: initialTargetScroll, behavior: 'auto' });

                        window.restoreItemIntoModalView(`changelog-item-${window.lastReadChangelogId}`, (top) => {
                            window._changelogScrollTopCache = top;
                        });
                    } else {
                        modalContainer.scrollTo({ top: 0, behavior: 'auto' });
                    }
                }
            }
        );
    };

    // 3. 渲染第二層：詳細記錄
    window.renderChangelogDetail = async function(logId, forceRetry = false) {
        // ✨ 若目前正位於版本清單頁 (#view-index)，記錄當下的清單捲動位置
        const viewIndex = document.getElementById('view-index');
        const isFromChangelogIndex = Boolean(viewIndex && viewIndex.style.display !== 'none' && viewIndex.dataset.viewMode === 'changelog');
        if (isFromChangelogIndex) {
            const scroller = window.getActiveScrollContainer();
            if (scroller) window._changelogScrollTopCache = scroller.scrollTop;
        }
        window.lastReadChangelogId = logId;
        if (viewIndex && viewIndex.dataset.viewMode === 'changelog') {
            window._changelogScrollTopCache = window.calculateIdealScrollCache('view-index', `changelog-item-${logId}`, window._changelogScrollTopCache);
        }

        const targetLog = window.cachedChangelogs.find(l => l.id === logId);
        if (!targetLog) return;

        // ✨ 比照一般文章：一律走 beginModalNavigation + safeFetchWithGuard 顯示載入中膠囊（由 ?v=Hash 走瀏覽器快取）
        let logContent = typeof targetLog.content === 'string' ? targetLog.content : null;
        let contentLoadError = false;
        let chunkResult = null;
        let detailNav = null;
        if (logContent === null) {
            detailNav = window.beginModalNavigation();
            const baseFetchUrl = targetLog.content_path || `./api/_changelogs/${encodeURIComponent(targetLog.id)}.json`;
            const fetchUrl = forceRetry ? window.withRetryParam(baseFetchUrl) : baseFetchUrl;
            chunkResult = await window.safeFetchWithGuard(fetchUrl, { isJson: true, keepLoading: true });
            if (chunkResult.aborted || detailNav !== window._modalNavigation) return;
            if (chunkResult.success && chunkResult.data && typeof chunkResult.data.content === 'string') {
                logContent = chunkResult.data.content;
            } else {
                console.error('無法載入版本日誌分片:', chunkResult.error || fetchUrl);
                contentLoadError = true;
            }
        }

        // ✨ 比照一般文章：已在版本頁內切換前後版本時，鎖定頂部列不縮放淡出
        const isCurrentlyChangelogDetail = document.querySelector('#modal-top-left .changelog-header-row .unified-nav-capsule') !== null;
        const animateTopBar = !(modalOverlay.classList.contains('active') && isCurrentlyChangelogDetail);

        switchModalContent(
            () => {
                renderChangelogHeader(true, targetLog);
                const modalBody = window.setModalView('article');
                const logs = Array.isArray(window.cachedChangelogs) ? window.cachedChangelogs : [];
                const logIndex = logs.findIndex(l => l.id === targetLog.id);
                const prevLog = logIndex > 0 ? logs[logIndex - 1] : null;
                const nextLog = (logIndex >= 0 && logIndex < logs.length - 1) ? logs[logIndex + 1] : null;

                const makeNavCard = (item, type) => {
                    if (!item) return '';
                    const isPrev = type === 'prev';
                    const safeId = window.escapeJsSingleQuote(item.id);
                    const navLogHref = window.escapeHtml(`?sys=changelog&v=${encodeURIComponent(item.id)}`);
                    const labelHtml = isPrev
                        ? `${GLOBAL_SVGS.chevronLeft} 較新版本`
                        : `較舊版本 ${GLOBAL_SVGS.chevronRight}`;
                    const descText = item.description ? ` - ${item.description}` : '';
                    return `<a href="${navLogHref}" class="nav-card ${type}" onclick="if (window.isPlainLeftClick(event)) { event.preventDefault(); window.renderChangelogDetail('${safeId}'); }"><span class="nav-label">${labelHtml}</span><span class="nav-title">${item.version}${descText}</span></a>`;
                };

                const navCardsHtml = (prevLog || nextLog)
                    ? `<div class="article-nav-cards">${makeNavCard(prevLog, 'prev')}${makeNavCard(nextLog, 'next')}</div>`
                    : '';

                const safeLogId = window.escapeHtml(window.escapeJsSingleQuote(targetLog.id));
                const logRetryBtn = `<button type="button" class="btn sys-error-btn" onclick="window.renderChangelogDetail('${safeLogId}', true)">${GLOBAL_SVGS.retry} 重新載入</button>`;
                const renderedBody = contentLoadError
                    ? window.getSystemErrorHtml('Loading failed', `無法讀取該版本的更新記錄。<br>${window.formatFetchErrorReason(chunkResult)}`, logRetryBtn)
                    : `<div class="markdown-body" style="margin-top: -0.5rem;">${marked.parse(logContent || '')}</div>`;
                const endMarkerHtml = (!contentLoadError && window.getEndMarkerHtml)
                    ? window.getEndMarkerHtml('is-article-marker')
                    : '';
                modalBody.innerHTML = `${renderedBody}${navCardsHtml}${endMarkerHtml}`;

                const mdEl = contentLoadError ? null : modalBody.querySelector('.markdown-body');
                const refreshChangelogToc = () => window.buildHeadingTocMenu(mdEl, '本頁目錄', 'changelog-heading');
                if (mdEl && typeof window.enhanceChangelogScopeTabs === 'function') {
                    window.enhanceChangelogScopeTabs(mdEl, modalBody, refreshChangelogToc);
                }
                refreshChangelogToc();

                // ✨ 核心修復：閱讀進度條改為監聽真正的捲動容器 modalContainer
                const modalOverlay = document.getElementById('md-modal');
                const modalContainer = document.querySelector('.modal-content');
                const topBar = document.querySelector('.modal-top-bar');
                if (modalContainer && topBar) {
                    window.initProgressBar(topBar, modalContainer, 'top', 'reading-progress-bar');
                }
                window.updateSystemModalUrl('changelog', { v: targetLog.id });
                setInteractiveLayer(modalOverlay, true);
                window.lockScroll();
                window.syncEndMarkers?.(modalBody);
            },
            // 替換這一段
            () => {
                // 動畫結束後確保畫面在最頂端
                const modalContainer = document.querySelector('.modal-content');
                if (modalContainer) modalContainer.scrollTo({ top: 0, behavior: 'auto' });
            },
            animateTopBar,
            {
                isHeavyHint: String(logContent || '').length >= (window.HEAVY_MARKDOWN_LENGTH || 8000),
                onReady: detailNav !== null ? () => window.finishModalLoading(detailNav) : null
            }
        );
    };

    // 初始進入：若有指定版本 ID 或版號則直達該版本頁，否則顯示索引
    const normalizedTarget = targetLogId ? String(targetLogId).trim() : '';
    const matchedLog = normalizedTarget && Array.isArray(window.cachedChangelogs)
        ? window.cachedChangelogs.find(l => l.id === normalizedTarget || l.version === normalizedTarget)
        : null;
    if (matchedLog) {
        window.renderChangelogDetail(matchedLog.id);
    } else {
        window.renderChangelogIndex();
    }
};

window.triggerSystemUpdate = function(targetVersion) {
    // ✨ 新增：在關閉視窗前，擷取網址列的專案 ID 當作失敗時的退路
    const urlParams = new URLSearchParams(window.location.search);
    const pParam = urlParams.get('p');
    if (pParam) sessionStorage.setItem('sys_fallback_project', pParam);

    closeModal();
    sessionStorage.setItem('sys_reboot_count', '1');
    sessionStorage.setItem('sys_is_rebooting', 'true');
    sessionStorage.setItem('sys_expected_version', targetVersion);
    showSystemRebootScreen('CORE_UPDATE', CONFIG.VERSION, targetVersion, 'UPDATING', true);
    
    window.reloadWithCacheBust(1200);
};

// ==========================================
// ✨ 共用引擎：平滑淡入 / 無縫接軌的終端機重開機畫面
// ==========================================
window.showSystemRebootScreen = function(title, localV, remoteV, msg, immediate = false) {
    document.body.style.overflow = 'hidden'; 
    let screen = document.getElementById('sys-reboot-screen');
    
    if (!screen) {
        screen = document.createElement('div');
        screen.id = 'sys-reboot-screen';
        screen.style.opacity = immediate ? '1' : '0';
        document.body.appendChild(screen);
        
        if (!immediate) {
            setTimeout(() => { screen.style.opacity = '1'; }, 10);
        }
    }
    
    screen.innerHTML = `
        <div class="reboot-title">>_ ${title}</div>
        <div class="reboot-version">Local: ${localV} | Remote: ${remoteV}</div>
        <div class="loading-text">${msg}</div>
    `;
}

// ==========================================
// ✨ 移除遮罩的函數 (加入成功/失敗的主動狀態切換！)
// ==========================================
window.hideSystemRebootScreen = function(isSuccess = true) {
    const screen = document.getElementById('sys-reboot-screen');
    
    // 如果沒有遮罩 (一般訪客)，直接解除防護並返回
    if (!screen) {
        document.documentElement.classList.remove('sys-rebooting');
        window.unlockScroll();
        return;
    }

    // ✨ 魔法發生地：在消失前，主動把文字切換成成功或退回狀態！
    const titleEl = screen.querySelector('.reboot-title');
    const msgEl = screen.querySelector('.loading-text');
    
    if (isSuccess) {
        if (titleEl) { titleEl.innerText = '>_ SYSTEM_ONLINE'; titleEl.style.color = 'var(--accent-2)'; titleEl.style.textShadow = '0 0 10px var(--accent-2)'; }
        if (msgEl) { msgEl.innerText = 'UPDATE_SUCCESSFUL'; msgEl.style.color = 'var(--accent-2)'; msgEl.classList.add('is-done'); }
    } else {
        if (titleEl) { titleEl.innerText = '>_ SYSTEM_REVERTED'; titleEl.style.color = 'var(--muted)'; titleEl.style.textShadow = 'none'; }
        if (msgEl) { msgEl.innerText = 'CDN_CACHE_DELAY'; msgEl.style.color = 'var(--muted)'; msgEl.classList.add('is-done'); }
    }

    // ✨ 停頓 0.6 秒讓使用者欣賞成功訊息，再平滑淡出
    setTimeout(() => {
        // 瞬間拔除 HTML 的隱形斗篷，讓底層早就畫好的新版網站準備就緒
        document.documentElement.classList.remove('sys-rebooting');
        
        screen.style.transition = 'opacity 0.5s ease';
        screen.style.opacity = '0';
        setTimeout(() => {
            screen.remove();
            window.unlockScroll();
        }, 500);
    }, 600);
}

async function checkSystemVersionAndBoot() {
    const isRebooting = sessionStorage.getItem('sys_is_rebooting') === 'true';
    const expectedVersion = sessionStorage.getItem('sys_expected_version') || 'UNKNOWN';
    const sysIntent = sessionStorage.getItem('sys_intent');

    if (isRebooting) {
        showSystemRebootScreen('SYSTEM_REBOOTING', CONFIG.VERSION, expectedVersion, 'VERIFYING_MODULES', true);
    }

    try {
        // ✨ 微型化版本檢查：同時核對「系統版號 (version.json)」與「細項內容 Hash (data_version.json)」
        const [sysRes, dataRes] = await Promise.all([
            fetch(`./version.json?t=${new Date().getTime()}`).catch(() => null),
            fetch(`./data_version.json?t=${new Date().getTime()}`).catch(() => null)
        ]);

        const sysData = sysRes && sysRes.ok ? await sysRes.json() : null;
        const contentData = dataRes && dataRes.ok ? await dataRes.json() : null;

        let needReboot = false;
        let rebootReason = '';
        let remoteVersion = CONFIG.VERSION;

        // 1. 檢查系統層級更新 (優先級最高)
        if (sysData && sysData.version && sysData.version !== CONFIG.VERSION) {
            needReboot = true;
            rebootReason = 'SYS_UPDATING';
            remoteVersion = sysData.version;
            console.warn(`[SYS_UPDATE] 發現系統新版本 ${remoteVersion}，準備強制更新...`);
        }
        // 2. 內容層級版本表僅存於記憶體（不寫入 localStorage），後續 loadProjects 直接使用最新 Hash
        if (contentData && typeof contentData === 'object' && !Array.isArray(contentData)) {
            window._dataVersions = contentData;
        }
        window._lastBgUpdateCheckAt = Date.now();

        if (needReboot) {
            const rebootCount = window.DEBUG_FORCE_REVERT ? 2 : parseInt(sessionStorage.getItem('sys_reboot_count') || '0');
            if (rebootCount >= 2) {
                console.error("[SYS_UPDATE] 自動更新/同步失敗，已強制啟動緩存版本。");
                window.clearRebootState(true);
                
                // ✨ 新增：抓出退路 ID
                const fallbackP = sessionStorage.getItem('sys_fallback_project');
                sessionStorage.removeItem('sys_fallback_project');

                hideSystemRebootScreen(false); 
                loadProjects(); 
                
                // ✨ 新增：如果退路存在，就在載入完成後幫使用者重新打開目錄
                if (fallbackP) setTimeout(() => window.openProjectIndex(fallbackP), 300);

                if (sysIntent === 'changelog' && (new URLSearchParams(window.location.search).get('sys') || '').toLowerCase() !== 'changelog') setTimeout(() => { if (window.showChangelogModal) window.showChangelogModal(true); }, 600); 
                setTimeout(() => { window.showSystemToast('>_ UPDATE_FAILED', 'CDN_CACHE_DELAY_DETECTED', `已還原為落後版本 ${CONFIG.VERSION}`, 12000, 'error'); }, 1000);
                return;
            }
            
            sessionStorage.setItem('sys_reboot_count', (rebootCount + 1).toString());
            sessionStorage.setItem('sys_is_rebooting', 'true');
            sessionStorage.setItem('sys_expected_version', remoteVersion);

            // 根據不同更新原因，顯示不同的終端機過場文字
            const screenTitle = rebootReason === 'SYS_UPDATING' ? 'SYS_VERSION_MISMATCH' : 'CONTENT_SYNC_REQUIRED';
            showSystemRebootScreen(screenTitle, CONFIG.VERSION, remoteVersion, rebootReason, isRebooting);
            
            window.reloadWithCacheBust(1800);
            
            return; 
        } else {
            // ✨ 核心神修復：檢查重啟後，系統版本是否真的有達到文章要求的預期？
            if (isRebooting && expectedVersion !== 'UNKNOWN' && window.compareVersions(CONFIG.VERSION, expectedVersion) < 0) {
                console.error("[SYS_UPDATE] 強制升級失敗，CDN 仍快取舊版 JS。");
                
                window.clearRebootState();
                
                // ✨ 新增：抓出退路 ID
                const fallbackP = sessionStorage.getItem('sys_fallback_project');
                sessionStorage.removeItem('sys_fallback_project');

                // 觸發「紅色退回狀態」的終端機過場動畫
                hideSystemRebootScreen(false); 
                loadProjects();
                
                // ✨ 新增：如果退路存在，就在載入完成後幫使用者重新打開目錄
                if (fallbackP) setTimeout(() => window.openProjectIndex(fallbackP), 300);
                
                // 彈出精美的錯誤提示，告訴使用者 CDN 正在塞車
                setTimeout(() => { 
                    window.showSystemToast('>_ UPDATE_FAILED', 'CDN_CACHE_DELAY_DETECTED', `無法取得 ${expectedVersion} 核心，請稍後再試。`, 12000, 'error'); 
                }, 1000);
                
                return; // ⛔ 中斷執行，不再往下走！
            }

            // 如果順利達標，就正常清除標記並啟動
            window.clearRebootState();
            if (sysIntent === 'changelog' && (new URLSearchParams(window.location.search).get('sys') || '').toLowerCase() !== 'changelog') setTimeout(() => { if (window.showChangelogModal) window.showChangelogModal(true); }, 600);
            sessionStorage.removeItem('sys_intent'); 
        }
    } catch (err) {
        console.warn("系統檢查程序中斷:", err);
        sessionStorage.removeItem('sys_is_rebooting');
        sessionStorage.removeItem('sys_intent'); 
    }
    
    hideSystemRebootScreen(true);
    loadProjects();
}

// ==========================================
// ✨ 背景靜默更新檢查引擎（純記憶體，不碰 localStorage；僅系統升版提示）
// ==========================================
window._lastBgUpdateCheckAt = 0;
window._bgUpdateCheckRunning = false;
window._notifiedSysVersion = null;

window.checkUpdatesInBackground = function() {
    const COOLDOWN_MS = (typeof window.DEBUG_BG_COOLDOWN_MS === 'number' && window.DEBUG_BG_COOLDOWN_MS >= 0) ? window.DEBUG_BG_COOLDOWN_MS : (5 * 60 * 1000);
    const now = Date.now();
    if (window._bgUpdateCheckRunning || (now - window._lastBgUpdateCheckAt) < COOLDOWN_MS) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    window._bgUpdateCheckRunning = true;
    window._lastBgUpdateCheckAt = now;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    Promise.all([
        fetch(`./version.json?t=${now}`, { signal: controller.signal }).then(r => r.ok ? r.json() : null).catch(() => null),
        fetch(`./data_version.json?t=${now}`, { signal: controller.signal }).then(r => r.ok ? r.json() : null).catch(() => null),
    ]).then(async ([sysData, contentData]) => {
        if (sysData && sysData.version && sysData.version !== CONFIG.VERSION) {
            if (window._notifiedSysVersion !== sysData.version) {
                window._notifiedSysVersion = sysData.version;
                window.showSystemToast?.(
                    '>_ UPDATE_AVAILABLE',
                    `發現系統新版本 ${window.escapeHtml(sysData.version)}`,
                    '請重新整理頁面，或點擊右下角版本號以更新。',
                    10000,
                    'success',
                );
            }
        }

        if (contentData && typeof contentData === 'object' && !Array.isArray(contentData)) {
            const prevProjectsHash = window._dataVersions?.projects || null;
            window._dataVersions = contentData;

            if (prevProjectsHash && contentData.projects && prevProjectsHash !== contentData.projects) {
                try {
                    const projRes = await fetch(
                        `${CONFIG.DATA_SOURCE}?v=${encodeURIComponent(contentData.projects)}`,
                        { signal: controller.signal },
                    );
                    if (projRes.ok) {
                        const freshDb = await projRes.json();
                        const freshProjects = Array.isArray(freshDb?.projects) ? freshDb.projects : [];
                        const freshById = new Map(freshProjects.map(p => [p.id, p]));
                        for (const localProj of (window.siteProjects || [])) {
                            const remoteProj = freshById.get(localProj.id);
                            if (!remoteProj || !Array.isArray(localProj.articles) || !Array.isArray(remoteProj.articles)) continue;
                            const remoteArtById = new Map(remoteProj.articles.map(a => [a.id, a]));
                            for (const localArt of localProj.articles) {
                                const remoteArt = remoteArtById.get(localArt.id);
                                if (!remoteArt) continue;
                                if (remoteArt.content_path) localArt.content_path = remoteArt.content_path;
                                if (remoteArt.cover_image !== undefined) localArt.cover_image = remoteArt.cover_image;
                            }
                        }
                    }
                } catch (_) {
                    // 靜默失敗，不干擾使用者目前閱讀。
                }
            }
        }
    }).catch(() => {}).finally(() => {
        clearTimeout(timeoutId);
        window._bgUpdateCheckRunning = false;
    });
};

// 🖥️ 系統重載與記憶重置底部選單 (完美借用 PDF Modal UI)
// ==========================================
// 記憶管理沿用 PDF Action Sheet，不另建一套彈窗引擎。
window.showSystemMemoryModal = function(mode) {
    const exporting = mode === 'export';
    const { overlay, close } = openActionSheet(`
        <div class="pdf-action-sheet sys-memory-sheet sys-memory-transfer">
            <div class="pdf-drag-handle"></div>
            <div class="pdf-sheet-title" style="color: var(--accent); font-family: monospace;">&gt;_ ${exporting ? '匯出系統記憶' : '匯入系統記憶'}</div>
            <div class="pdf-sheet-subtitle">${exporting ? 'EXPORT_MEMORY' : 'IMPORT_MEMORY'}</div>
            <div class="sys-memory-options">
                <p>${exporting ? '備份系統記憶與外觀設定，請妥善保管。' : '選擇 JSON 備份，合併既有記憶。'}</p>
                ${exporting ? '' : '<input id="sys-memory-file" class="sys-memory-file" type="file" accept=".json,application/json" aria-label="選擇記憶備份">'}
                <label><input type="checkbox" id="sys-memory-agreements" disabled><span>${exporting ? '一併備份' : '一併還原'}永久內容警告同意紀錄</span></label>
                ${exporting ? '' : `<label><input type="checkbox" id="sys-memory-preferences" disabled><span>覆寫外觀偏好（主題、字體大小）</span></label>
                <label><input type="checkbox" id="sys-memory-prebackup" disabled><span>合併前下載完整備份（含永久同意）</span></label>`}
                <p id="sys-memory-meta" class="sys-memory-hint"></p>
                <p id="sys-memory-status" class="sys-memory-status" role="status" aria-live="polite"></p>
            </div>
            <div class="pdf-btn-group">
                <button id="sys-memory-confirm" class="pdf-action-btn primary" ${exporting ? '' : 'disabled'}>${exporting ? '下載 JSON 備份' : '確認合併'}</button>
                <button id="sys-memory-back" class="pdf-action-btn secondary">返回系統記憶管理</button>
                <button class="pdf-action-btn cancel">取消</button>
            </div>
        </div>
    `);
    const $ = selector => overlay.querySelector(selector);
    const status = $('#sys-memory-status');
    const confirmBtn = $('#sys-memory-confirm');
    const agreements = $('#sys-memory-agreements');
    const preferences = $('#sys-memory-preferences');
    const prebackup = $('#sys-memory-prebackup');
    const metadata = $('#sys-memory-meta');
    const fileInput = $('#sys-memory-file');
    const report = (message, error = false) => {
        status.textContent = message;
        status.classList.toggle('is-error', error);
    };
    const describeCounts = data => `鑰匙／碎片 ${data.sys_unlocked_secrets?.length || 0} 筆、已讀 ${data.sys_read_articles?.length || 0} 筆、動畫 ${data.sys_animated_secrets?.length || 0} 筆、言葉 ${data.sys_clicked_kotoba?.length || 0} 筆、永久同意 ${data.sys_agreed_sensitive?.length || 0} 筆。`;
    const setOptions = data => {
        agreements.checked = false;
        agreements.disabled = !data?.sys_agreed_sensitive?.length;
        if (preferences) {
            preferences.checked = false;
            preferences.disabled = !data || (data.theme === undefined && data.sys_text_scale === undefined);
        }
    };
    $('#sys-memory-back').onclick = () => window.showSystemMemoryMenuModal();
    let payload = null;
    let readSequence = 0;
    let committed = false;
    let reloading = false;
    const reload = () => {
        if (reloading) return;
        reloading = true;
        close();
        setTimeout(() => window.location.reload(), 300);
    };
    if (exporting) {
        try {
            const snapshot = window.SysMemory.snapshot(true);
            setOptions(snapshot.data);
            report('目前記憶：' + describeCounts(snapshot.data));
        } catch (_) { report('無法讀取目前記憶。', true); }
    } else {
        setOptions(null);
        prebackup.disabled = true;
        fileInput.onchange = async () => {
            const sequence = ++readSequence;
            payload = null;
            confirmBtn.disabled = true;
            setOptions(null);
            prebackup.disabled = true;
            metadata.textContent = '';
            const file = fileInput.files?.[0];
            if (!file) { report(''); return; }
            if (file.size > window.SysMemory.MAX_BYTES) { report('檔案超過 2 MiB。', true); return; }
            report('正在檢查備份格式…');
            try {
                const parsed = JSON.parse(await file.text());
                const data = window.SysMemory.validate(parsed);
                if (sequence !== readSequence || !overlay.isConnected) return;
                payload = parsed;
                setOptions(data);
                metadata.textContent = window.SysMemory.describe(parsed);
                report('備份內容：' + describeCounts(data));
                confirmBtn.disabled = prebackup.disabled = false;
            } catch (_) {
                if (sequence !== readSequence || !overlay.isConnected) return;
                report('無法讀取備份：JSON 格式、版本或資料內容無效。', true);
            }
        };
    }
    const finish = (message, error = false) => {
        committed = true;
        report(message, error);
        confirmBtn.textContent = '重新整理系統';
        confirmBtn.disabled = false;
        fileInput.disabled = agreements.disabled = preferences.disabled = prebackup.disabled = true;
        // 完成摘要留在畫面，離開時才重新整理，避免舊 UI 使用過期記憶。
        $('#sys-memory-back').style.display = 'none';
        $('.cancel').textContent = '關閉並重新整理';
        $('.cancel').onclick = reload;
        overlay.onclick = event => { if (event.target === overlay) reload(); };
    };
    confirmBtn.onclick = () => {
        if (committed) { reload(); return; }
        if (exporting) {
            try {
                window.SysMemory.download(agreements.checked);
                report('已開始下載，請確認備份已儲存。');
                window.triggerHaptic('success');
            } catch (_) { report('無法匯出記憶，請確認瀏覽器允許儲存及下載。', true); }
            return;
        }
        if (!payload) return;
        confirmBtn.disabled = true;
        if (prebackup.checked) {
            try { window.SysMemory.download(true, 'before-import'); }
            catch (_) {
                report('無法建立匯入前備份，尚未合併任何記憶。', true);
                confirmBtn.disabled = false;
                return;
            }
        }
        try {
            const result = window.SysMemory.merge(payload, {
                includeAgreements: agreements.checked,
                restorePreferences: preferences.checked
            });
            if (result.added.sys_unlocked_secrets) window.scheduleListingRefresh();
            const counts = Object.fromEntries(Object.entries(result.added).map(([key, length]) => [key, { length }]));
            const summary = '本次新增：' + describeCounts(counts) + `更新 ${result.preferences} 項外觀偏好。`;
            const backupNote = prebackup.checked ? ' 請確認匯入前備份已儲存。' : '';
            if (result.failed) {
                finish(summary + ` ${result.failed} 筆資料未能儲存；請保留原始備份，重新整理後可再次匯入。` + backupNote, true);
            } else {
                finish('合併完成。' + summary + backupNote);
                window.triggerHaptic('success');
            }
        } catch (_) {
            finish('記憶儲存中斷，可能已有部分資料合併。請保留備份，重新整理後再試。', true);
        }
    };
};

const renderSysBtnIcon = (svg) => `<span class="sys-btn-icon">${svg}</span>`;

window.showSystemReloadModal = function() {

    const { overlay, close } = openActionSheet(`
        <div class="pdf-action-sheet sys-memory-sheet">
            <div class="pdf-drag-handle"></div>
            <div class="pdf-sheet-title" style="color: var(--accent); font-family: monospace;">&gt;_ 系統維護控制台</div>
            <div class="pdf-sheet-subtitle">SYSTEM MAINTENANCE CONSOLE</div>
            <div class="pdf-btn-group">
                <button id="sys-btn-soft-reload" class="pdf-action-btn primary">
                    ${renderSysBtnIcon(GLOBAL_SVGS.refreshLg)}重新整理系統 (SOFT_RELOAD)
                </button>
                <button id="sys-btn-explore-log" class="pdf-action-btn secondary">
                    ${renderSysBtnIcon(GLOBAL_SVGS.compassLg)}探索檔案 (EXPLORATION_LOG)
                </button>
                <button id="sys-btn-memory-menu" class="pdf-action-btn secondary">
                    ${renderSysBtnIcon(GLOBAL_SVGS.databaseLg)}系統記憶管理 (MEMORY_MANAGER)
                </button>
                <button id="sys-modal-close" class="pdf-action-btn cancel">取消</button>
            </div>
        </div>
    `);

    overlay.querySelector('#sys-btn-soft-reload').onclick = (e) => {
        e.stopPropagation();
        window.triggerHaptic?.('selection');
        close();
        setTimeout(() => window.location.reload(), 300);
    };

    overlay.querySelector('#sys-btn-explore-log').onclick = () => window.showExplorationModal();
    overlay.querySelector('#sys-btn-memory-menu').onclick = () => window.showSystemMemoryMenuModal();
};

window.clearOfflineCaches = async function() {
    let deletedCount = 0;
    const supported = typeof caches !== 'undefined' && typeof caches.keys === 'function';
    if (supported) {
        try {
            const keys = await caches.keys();
            const targets = keys.filter(k => k.startsWith('azu-'));
            await Promise.all(targets.map(k => caches.delete(k)));
            deletedCount = targets.length;
        } catch (_) {}
    } else {
        try {
            navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_CACHES' });
        } catch (_) {}
    }
    return { supported, deletedCount };
};

window.showSystemMemoryMenuModal = function() {

    const { overlay, close } = openActionSheet(`
        <div class="pdf-action-sheet sys-memory-sheet">
            <div class="pdf-drag-handle"></div>
            <div class="pdf-sheet-title" style="color: var(--accent); font-family: monospace;">&gt;_ 系統記憶管理</div>
            <div class="pdf-sheet-subtitle">MEMORY_MANAGER</div>
            <div class="pdf-btn-group">
                <button id="sys-btn-export-memory" class="pdf-action-btn secondary">
                    ${renderSysBtnIcon(GLOBAL_SVGS.download)}匯出系統記憶 (EXPORT_MEMORY)
                </button>
                <button id="sys-btn-import-memory" class="pdf-action-btn secondary">
                    ${renderSysBtnIcon(GLOBAL_SVGS.upload)}匯入系統記憶 (IMPORT_MEMORY)
                </button>
                <button id="sys-btn-clear-cache" class="pdf-action-btn secondary">
                    ${renderSysBtnIcon(GLOBAL_SVGS.refreshLg)}清除離線快取 (CLEAR_OFFLINE_CACHE)
                </button>
                <button id="sys-btn-format-memory" class="pdf-action-btn secondary" style="color: var(--error-color); border-color: var(--error-shadow); background: var(--card);">
                    ${renderSysBtnIcon(GLOBAL_SVGS.trashLg)}重置系統記憶 (FORMAT_MEMORY)
                </button>
                <button id="sys-memory-menu-back" class="pdf-action-btn primary">
                    ${renderSysBtnIcon(GLOBAL_SVGS.arrowLeft)}返回系統維護
                </button>
                <button class="pdf-action-btn cancel">取消</button>
            </div>
        </div>
    `);

    overlay.querySelector('#sys-btn-export-memory').onclick = () => window.showSystemMemoryModal('export');
    overlay.querySelector('#sys-btn-import-memory').onclick = () => window.showSystemMemoryModal('import');
    overlay.querySelector('#sys-btn-clear-cache').onclick = async (e) => {
        e.stopPropagation();
        const btn = e.currentTarget;
        if (btn.disabled) return;
        btn.disabled = true;
        window.triggerHaptic?.('selection');
        const { supported, deletedCount } = await window.clearOfflineCaches();
        close();
        if (!supported) {
            window.showSystemToast?.('>_ CACHE_UNAVAILABLE', '不支援離線快取', '環境未啟用 Cache Storage', 3200, 'error');
        } else if (deletedCount > 0) {
            window.showSystemToast?.('>_ CACHE_CLEARED', '已清除離線快取', '記憶與進度已保留', 3200, 'success');
        } else {
            window.showSystemToast?.('>_ CACHE_CLEARED', '無離線快取', '目前沒有可清除的項目', 3000, 'success');
        }
    };
    overlay.querySelector('#sys-btn-format-memory').onclick = (e) => {
        e.stopPropagation();
        window.triggerHaptic?.('warning');
        window.showSystemFormatMemoryModal();
    };
    overlay.querySelector('#sys-memory-menu-back').onclick = () => window.showSystemReloadModal();
};

window._activeExplorationRefresh = null;
window.refreshActiveExplorationModal = function() {
    if (typeof window._activeExplorationRefresh === 'function') {
        window._activeExplorationRefresh();
    }
};

window.collectPublicFragmentTotals = function() {
    const totals = new Map();
    const publicIds = new Map();
    const projects = Array.isArray(window.siteProjects) ? window.siteProjects : [];
    const isVisible = item => typeof window.isListingVisible === 'function'
        ? window.isListingVisible(item)
        : Boolean(item && !item.is_hidden);

    const scanItem = (item) => {
        if (!item) return;
        if (item.required_key && typeof window.parseKeyLogic === 'function' && typeof window.parseFragmentThreshold === 'function') {
            window.parseKeyLogic(item.required_key).forEach(grp => {
                grp.forEach(token => {
                    const parsed = window.parseFragmentThreshold(token);
                    if (parsed) totals.set(parsed.baseId, Math.max(totals.get(parsed.baseId) || 0, parsed.count));
                });
            });
        }
        if (item.key && typeof window.parseKeySpec === 'function') {
            const rawList = Array.isArray(item.key) ? item.key : String(item.key).split(',');
            rawList.forEach(raw => {
                const spec = window.parseKeySpec(String(raw || ''));
                if (!spec || !spec.baseId) return;
                if (spec.hasExplicitTotal && spec.reqCount > 0) {
                    totals.set(spec.baseId, Math.max(totals.get(spec.baseId) || 0, spec.reqCount));
                }
                if (spec.fragIndex) {
                    if (!publicIds.has(spec.baseId)) publicIds.set(spec.baseId, new Set());
                    const set = publicIds.get(spec.baseId);
                    spec.storeKeys.forEach(sk => {
                        const idx = sk.indexOf('#');
                        if (idx > 0) set.add(sk.slice(idx + 1));
                    });
                }
            });
        }
    };

    projects.forEach(proj => {
        if (!isVisible(proj)) return;
        scanItem(proj);
        if (Array.isArray(proj.articles)) {
            proj.articles.forEach(art => {
                if (isVisible(art)) scanItem(art);
            });
        }
    });

    publicIds.forEach((idSet, base) => {
        if (idSet.size > 0) totals.set(base, Math.max(totals.get(base) || 0, idSet.size));
    });
    return totals;
};

window.showExplorationModal = function(initialTab = 'reading') {
    const validTabs = ['reading', 'keys', 'kotoba'];
    let activeTab = validTabs.includes(initialTab) ? initialTab : 'reading';
    const tabScrollTop = { reading: 0, keys: 0, kotoba: 0 };
    const expandedFrags = new Set();

    const { overlay, close } = openActionSheet(`
        <div class="pdf-action-sheet sys-memory-sheet sys-explore-sheet">
            <div class="pdf-drag-handle"></div>
            <div class="pdf-sheet-title" style="color: var(--accent); font-family: monospace;">&gt;_ 探索檔案</div>
            <div class="pdf-sheet-subtitle">EXPLORATION_LOG</div>
            <div class="sys-explore-tabs" role="tablist" aria-label="探索檔案分類">
                <button type="button" class="sys-explore-tab" data-tab="reading" role="tab">
                    <span class="sys-explore-tab-val" id="sys-explore-val-reading">0 / 0</span>
                    <span class="sys-explore-tab-lbl">${GLOBAL_SVGS.docIcon}<span>閱讀進度</span></span>
                </button>
                <button type="button" class="sys-explore-tab" data-tab="keys" role="tab">
                    <span class="sys-explore-tab-val" id="sys-explore-val-keys">0 項</span>
                    <span class="sys-explore-tab-lbl">${GLOBAL_SVGS.keySm}<span>鑰匙／碎片</span></span>
                </button>
                <button type="button" class="sys-explore-tab" data-tab="kotoba" role="tab">
                    <span class="sys-explore-tab-val" id="sys-explore-val-kotoba">0 / …</span>
                    <span class="sys-explore-tab-lbl">${GLOBAL_SVGS.kotobaSm}<span>言葉圖鑑</span></span>
                </button>
            </div>
            <div class="sys-explore-panel" id="sys-explore-panel" role="tabpanel"></div>
            <div class="pdf-btn-group sys-explore-footer">
                <button id="sys-explore-back" class="pdf-action-btn primary">
                    ${renderSysBtnIcon(GLOBAL_SVGS.arrowLeft)}返回系統維護
                </button>
                <button class="pdf-action-btn cancel">關閉</button>
            </div>
        </div>
    `);

    const valReading = overlay.querySelector('#sys-explore-val-reading');
    const valKeys = overlay.querySelector('#sys-explore-val-keys');
    const valKotoba = overlay.querySelector('#sys-explore-val-kotoba');
    const panelBox = overlay.querySelector('#sys-explore-panel');
    const tabBtns = Array.from(overlay.querySelectorAll('.sys-explore-tab'));

    const renderFragmentChips = (frags, publicTotal) => {
        const collectedSet = new Set(frags.map(String));
        const chipItems = [];
        if (publicTotal > 0) {
            for (let i = 1; i <= publicTotal; i++) {
                const idStr = String(i);
                chipItems.push({ id: idStr, got: collectedSet.has(idStr) });
            }
            frags.forEach(f => {
                const fStr = String(f);
                const num = Number(fStr);
                if (!Number.isInteger(num) || num < 1 || num > publicTotal) {
                    chipItems.push({ id: fStr, got: true });
                }
            });
        } else {
            frags.forEach(f => chipItems.push({ id: String(f), got: true }));
        }
        return chipItems.map(c =>
            `<span class="sys-explore-frag-chip ${c.got ? 'is-got' : 'is-missing'}">#${window.escapeHtml(c.id)}</span>`
        ).join('');
    };

    const collectReadingStats = () => {
        const projects = Array.isArray(window.siteProjects) ? window.siteProjects : [];
        const rows = [];
        let totalRead = 0;
        let totalVisible = 0;
        projects.forEach(proj => {
            if (!proj || !Array.isArray(proj.articles) || proj.articles.length === 0) return;
            if (typeof window.isListingVisible === 'function' && !window.isListingVisible(proj)) return;
            const { readCount, totalCount } = typeof window.getProjectReadProgress === 'function'
                ? window.getProjectReadProgress(proj.id)
                : { readCount: 0, totalCount: proj.articles.length };
            if (totalCount <= 0) return;
            totalRead += readCount;
            totalVisible += totalCount;
            rows.push({
                id: proj.id,
                title: window.getPlainDisplayText(proj.title || proj.id),
                readCount,
                totalCount,
                pct: Math.round((readCount / totalCount) * 100),
                isSpecial: Boolean(proj.required_key || proj.is_hidden),
            });
        });
        return { rows, totalRead, totalVisible };
    };

    const collectKeysSummary = () => {
        const unlocked = Array.from(window.SysStorage.getSet('sys_unlocked_secrets'));
        const standalone = [];
        const fragMap = new Map();
        unlocked.forEach(entry => {
            const idx = entry.indexOf('#');
            if (idx > 0) {
                const base = entry.slice(0, idx);
                const frag = entry.slice(idx + 1);
                if (!fragMap.has(base)) fragMap.set(base, []);
                fragMap.get(base).push(frag);
            } else {
                standalone.push(entry);
            }
        });
        const standaloneSet = new Set(standalone);
        const keys = standalone.sort();
        const fragments = Array.from(fragMap.keys())
            .filter(base => !standaloneSet.has(base))
            .sort()
            .map(base => {
                const frags = fragMap.get(base).sort((a, b) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0));
                return { base, count: frags.length, frags };
            });
        return { keys, fragments, totalCount: keys.length + fragments.length };
    };

    const renderAll = () => {
        if (!document.body.contains(overlay)) {
            window._activeExplorationRefresh = null;
            return;
        }
        if (panelBox.dataset.renderedTab === activeTab) {
            tabScrollTop[activeTab] = panelBox.scrollTop;
        }
        const { rows, totalRead, totalVisible } = collectReadingStats();
        const { keys, fragments, totalCount: keyTotalCount } = collectKeysSummary();
        const kotobaNotes = Array.isArray(window.cachedKotobaList) ? window.cachedKotobaList : null;
        const clickedKotobaSet = window.SysStorage.getSet('sys_clicked_kotoba');
        const kotobaProg = typeof window.getKotobaProgress === 'function'
            ? window.getKotobaProgress(kotobaNotes || [])
            : { unlocked: clickedKotobaSet.size, total: kotobaNotes ? kotobaNotes.length : 0 };
        const kotobaValue = kotobaNotes
            ? `${kotobaProg.unlocked} / ${kotobaProg.total}`
            : `${clickedKotobaSet.size} / …`;

        valReading.textContent = `${totalRead} / ${totalVisible}`;
        valKeys.textContent = `${keyTotalCount} 項`;
        valKotoba.textContent = kotobaValue;

        tabBtns.forEach(btn => {
            const isActive = btn.dataset.tab === activeTab;
            btn.classList.toggle('is-active', isActive);
            btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
        });

        if (activeTab === 'reading') {
            if (!rows.length) {
                panelBox.innerHTML = '<p class="sys-explore-empty">目前尚無可顯示的專案進度。</p>';
            } else {
                panelBox.innerHTML = rows.map(row => `
                    <button type="button" class="sys-explore-row${row.isSpecial ? ' is-special' : ''}" data-project-id="${window.escapeHtml(row.id)}">
                        <div class="sys-explore-row-top">
                            <span class="sys-explore-row-title">${row.isSpecial ? `<span class="sys-explore-row-ico" aria-hidden="true">${GLOBAL_SVGS.keySm}</span>` : ''}<span class="sys-explore-row-name">${window.escapeHtml(row.title)}</span></span>
                            <span class="sys-explore-row-count">${row.readCount} / ${row.totalCount}</span>
                        </div>
                        <div class="sys-explore-bar"><span class="sys-explore-bar-fill" style="width:${row.pct}%"></span></div>
                    </button>
                `).join('');
                panelBox.querySelectorAll('.sys-explore-row').forEach(btn => {
                    btn.onclick = () => {
                        const pid = btn.dataset.projectId;
                        if (!pid) return;
                        window.triggerHaptic?.('selection');
                        window._activeExplorationRefresh = null;
                        close();
                        if (typeof window.openProjectIndex === 'function') {
                            setTimeout(() => window.openProjectIndex(pid), 200);
                        }
                    };
                });
            }
        } else if (activeTab === 'keys') {
            if (!keyTotalCount) {
                panelBox.innerHTML = '<p class="sys-explore-empty">尚未取得任何鑰匙或碎片。繼續探索文章與線索吧。</p>';
            } else {
                let html = '';
                if (keys.length) {
                    html += `<div class="sys-explore-sec-title">完整金鑰 (${keys.length})</div>`;
                    html += `<div class="sys-explore-key-grid">${keys.map(base => `
                        <div class="sys-explore-key-card" title="${window.escapeHtml(base)}">
                            ${GLOBAL_SVGS.keySm}<span class="sys-explore-key-name">${window.escapeHtml(base)}</span>
                        </div>
                    `).join('')}</div>`;
                }
                if (fragments.length) {
                    const fragTotals = window.collectPublicFragmentTotals();
                    html += `<div class="sys-explore-sec-title">碎片收集 (${fragments.length})</div>`;
                    html += `<div class="sys-explore-frag-list">${fragments.map(item => {
                        const publicTotal = fragTotals.get(item.base) || 0;
                        const isComplete = publicTotal > 0 && item.count >= publicTotal;
                        const badgeText = publicTotal > 0 ? `${item.count} / ${publicTotal}` : `${item.count} 枚`;
                        const isOpen = expandedFrags.has(item.base);
                        const chipsHtml = renderFragmentChips(item.frags, publicTotal);
                        return `
                            <div class="sys-explore-frag-card${isOpen ? ' is-open' : ''}">
                                <button type="button" class="sys-explore-frag-row" data-frag-base="${window.escapeHtml(item.base)}" aria-expanded="${isOpen ? 'true' : 'false'}">
                                    <div class="sys-explore-frag-left">${GLOBAL_SVGS.puzzle}<span class="sys-explore-key-name">${window.escapeHtml(item.base)}</span></div>
                                    <div class="sys-explore-frag-right">
                                        <span class="sys-explore-frag-badge${isComplete ? ' is-complete' : ''}">${badgeText}</span>
                                        <span class="sys-explore-frag-chev" aria-hidden="true">${GLOBAL_SVGS.chevronRight}</span>
                                    </div>
                                </button>
                                <div class="sys-explore-frag-drawer"${isOpen ? '' : ' hidden'}>
                                    <div class="sys-explore-frag-chips">${chipsHtml}</div>
                                </div>
                            </div>
                        `;
                    }).join('')}</div>`;
                }
                panelBox.innerHTML = html;
                panelBox.querySelectorAll('.sys-explore-frag-row').forEach(btn => {
                    btn.onclick = () => {
                        const base = btn.dataset.fragBase;
                        const card = btn.closest('.sys-explore-frag-card');
                        const drawer = card ? card.querySelector('.sys-explore-frag-drawer') : null;
                        if (!base || !card || !drawer) return;
                        const willOpen = !expandedFrags.has(base);
                        if (willOpen) expandedFrags.add(base);
                        else expandedFrags.delete(base);
                        card.classList.toggle('is-open', willOpen);
                        btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
                        drawer.hidden = !willOpen;
                        window.triggerHaptic?.('selection');
                    };
                });
            }
        } else if (activeTab === 'kotoba') {
            if (!kotobaNotes) {
                panelBox.innerHTML = '<p class="sys-explore-empty">載入言葉目錄中…</p>';
            } else if (!kotobaNotes.length) {
                panelBox.innerHTML = '<p class="sys-explore-empty">目前尚無可收集的言葉。</p>';
            } else {
                panelBox.innerHTML = kotobaNotes.map((note, idx) => {
                    const num = `${idx + 1}.`;
                    if (clickedKotobaSet.has(note)) {
                        return `
                            <div class="sys-explore-kotoba-item">
                                <span class="sys-explore-kotoba-num">${num}</span>
                                <span class="sys-explore-kotoba-text">${window.escapeHtml(note)}</span>
                            </div>
                        `;
                    }
                    return `
                        <div class="sys-explore-kotoba-item is-locked" aria-label="第 ${idx + 1} 則言葉尚未解鎖">
                            <span class="sys-explore-kotoba-num">${num}</span>
                            <span class="sys-explore-kotoba-locked">${GLOBAL_SVGS.lockSm}<span>？？？</span></span>
                        </div>
                    `;
                }).join('');
            }
        }
        panelBox.dataset.renderedTab = activeTab;
        panelBox.scrollTop = tabScrollTop[activeTab] || 0;
    };

    tabBtns.forEach(btn => {
        btn.onclick = () => {
            if (activeTab === btn.dataset.tab) return;
            tabScrollTop[activeTab] = panelBox.scrollTop;
            activeTab = btn.dataset.tab;
            window.triggerHaptic?.('selection');
            renderAll();
        };
    });

    const clearActiveRefresh = () => {
        if (window._activeExplorationRefresh === renderAll) window._activeExplorationRefresh = null;
    };
    const closeAndCleanup = () => {
        clearActiveRefresh();
        close();
    };
    const cancelBtn = overlay.querySelector('.cancel');
    if (cancelBtn) cancelBtn.onclick = closeAndCleanup;
    overlay.onclick = (e) => { if (e.target === overlay) closeAndCleanup(); };
    overlay.querySelector('#sys-explore-back').onclick = () => {
        clearActiveRefresh();
        window.showSystemReloadModal();
    };

    window._activeExplorationRefresh = renderAll;
    renderAll();

    if (!Array.isArray(window.cachedKotobaList) && typeof window.getKotobaList === 'function') {
        window.getKotobaList().then(() => renderAll()).catch(() => {});
    }
};

window.showSystemFormatMemoryModal = function() {
    const { overlay, close } = openActionSheet(`
        <div class="pdf-action-sheet sys-memory-sheet">
            <div class="pdf-drag-handle"></div>
            <div class="pdf-sheet-title" style="color: var(--error-color); font-family: monospace;">&gt;_ 確認重置系統記憶</div>
            <div class="pdf-sheet-subtitle">CONFIRM_FORMAT_MEMORY</div>
            <div class="sys-memory-options">
                <p>此操作將清除目前網域的鑰匙、碎片、已讀、動畫、言葉及永久內容警告同意紀錄，也會清除系統版本快取及暫時狀態。主題與字體大小將保留。</p>
                <p>若沒有備份，清除後將無法透過本站還原。</p>
                <label class="sys-format-opt"><input type="checkbox" id="sys-format-backup" checked><span>重置前先下載完整備份（含永久同意紀錄）</span><span class="sys-format-tag is-opt">選填</span></label>
                <label class="sys-format-ack-card"><input type="checkbox" id="sys-format-ack" required><span>我已了解，確定要清除系統記憶。</span><span class="sys-format-tag is-req">必填</span></label>
                <p id="sys-format-status" class="sys-memory-status" role="status" aria-live="polite"></p>
            </div>
            <div class="pdf-btn-group">
                <button id="sys-format-confirm" class="pdf-action-btn secondary" style="color: var(--error-color); border-color: var(--error-shadow);" disabled>確認重置 (FORMAT_MEMORY)</button>
                <button id="sys-format-back" class="pdf-action-btn secondary">返回系統記憶管理</button>
                <button class="pdf-action-btn cancel">取消</button>
            </div>
        </div>
    `);
    const ack = overlay.querySelector('#sys-format-ack');
    const backup = overlay.querySelector('#sys-format-backup');
    const confirmBtn = overlay.querySelector('#sys-format-confirm');
    const status = overlay.querySelector('#sys-format-status');
    const reportError = message => { status.textContent = message; status.classList.add('is-error'); };
    overlay.querySelector('#sys-format-back').onclick = () => window.showSystemMemoryMenuModal();
    ack.onchange = () => { confirmBtn.disabled = !ack.checked; };
    let resetting = false;
    confirmBtn.onclick = () => {
        if (!ack.checked || resetting) return;
        confirmBtn.disabled = true;
        if (backup.checked) {
            try { window.SysMemory.download(true, 'before-reset'); }
            catch (_) {
                reportError('無法建立備份，尚未清除任何記憶。');
                confirmBtn.disabled = false;
                return;
            }
            // 下載可能被瀏覽器取消。必須另行確認已儲存，才開始不可逆的重置。
            backup.checked = false;
            backup.disabled = true;
            ack.checked = false;
            status.textContent = '已交由瀏覽器下載備份。請確認檔案已儲存，再勾選確認並重置。';
            status.classList.remove('is-error');
            return;
        }
        resetting = true;
        ack.disabled = backup.disabled = true;
        try {
            const savedTheme = localStorage.getItem('theme');
            const savedTextScale = localStorage.getItem('sys_text_scale');

            // ✨ 徹底清除所有由系統寫入的權限、閱讀與快取紀錄
            const setKeys = window.SysMemory?.SET_KEYS || [
                'sys_unlocked_secrets', 'sys_read_articles', 'sys_animated_secrets',
                'sys_agreed_sensitive', 'sys_clicked_kotoba'
            ];
            for (const setKey of setKeys) window.SysStorage.removeLocalSet(setKey);
            localStorage.removeItem('sys_data_versions');
            localStorage.removeItem(window.AzuNotifications?.STORAGE_KEY || 'azu_notif_seen_v1');
            localStorage.removeItem(window.ReadingProgress?.STORAGE_KEY || 'azu_reading_progress_v1');
            
            sessionStorage.clear();
            window.SysStorage.clearCache();
            window._agreedSensitiveTypes?.clear();
            if (typeof window.clearOfflineCaches === 'function') {
                window.clearOfflineCaches().catch(() => {});
            }

            // 恢復無關權限的外觀偏好設定
            if (savedTheme) localStorage.setItem('theme', savedTheme);
            if (savedTextScale) localStorage.setItem('sys_text_scale', savedTextScale);

            close();

            setTimeout(() => {
                try {
                    window.showSystemRebootScreen("FORMATTING_MEMORY", CONFIG.VERSION, "N/A", "CLEARING_CACHE", true);
                    setTimeout(() => { window.location.reload(); }, 1200);
                } catch (error) {
                    window.location.reload();
                }
            }, 300);
        } catch (_) {
            reportError('重置中斷，可能已有部分記憶被清除。請保留備份並重新整理系統。');
            confirmBtn.textContent = '重新整理系統';
            confirmBtn.disabled = false;
            confirmBtn.onclick = () => window.location.reload();
            overlay.querySelector('#sys-format-back').onclick = confirmBtn.onclick;
            overlay.querySelector('.cancel').onclick = confirmBtn.onclick;
            overlay.onclick = event => { if (event.target === overlay) window.location.reload(); };
        }
    };
};

