/* ========================================================================== */
/* 8. 路由、Modal 導覽與系統彈窗 (Routing, Modals & Maintenance)                      */
/* ========================================================================== */

// 8. 管理文章內的動態 Observer，於切換文章時統一釋放記憶體
window._articleObservers = [];
window.registerArticleObserver = function(observer) {
    if (observer) window._articleObservers.push(observer);
    return observer;
};
window.clearArticleObservers = function() {
    window._articleObservers.forEach(obs => {
        if (obs && typeof obs.disconnect === 'function') obs.disconnect();
    });
    window._articleObservers = [];
};


// 每次確定要離開目前畫面時更新代號，讓先前的下載與延後的畫面切換一起失效。
window._modalNavigation = 0;
window.beginModalNavigation = function() {
    const navigation = ++window._modalNavigation;
    if (window._activeFetcher) {
        window._activeFetcher.abort();
        window._activeFetcher = null;
    }
    window.toggleLoading(false);
    if (document.body.style.cursor === 'wait') document.body.style.cursor = '';
    window._cancelModalTransition?.();
    window._cancelAnchorScrollSettle?.();
    window.cleanupResumeToast?.({ flush: true });
    window.clearArticleObservers();
    return navigation;
};

window.finishModalLoading = function(navigation) {
    if (navigation !== window._modalNavigation) return;
    if (document.body.style.cursor === 'wait') document.body.style.cursor = '';
    window.toggleLoading(false);
};

// ==========================================
// ✨ 共用路徑與路由處理器 (重構優化)
// ==========================================
window.getCleanBasePath = function() {
    // ✨ 核心修復：支援 index.html 與 index_local.html，同時忽略尾端可能多出的斜線 (/)
    const basePath = window.location.pathname.replace(/index(_local)?\.html\/?$/i, '');
    return basePath.endsWith('/') ? basePath : basePath + '/';
};

window.resolveRouteTarget = function(pParam, aParam) {
    if (!pParam) return { project: null, article: null, aIndex: -1 };
    const cleanProjectId = pParam.replace(/^\d+_/, '');
    const project = window.siteProjects.find(proj => proj.id === cleanProjectId) || null;
    let aIndex = -1, article = null;
    if (project && Array.isArray(project.articles) && aParam !== null && aParam !== undefined) {
        aIndex = project.articles.findIndex(art => art.id === aParam);
        if (aIndex === -1 && !isNaN(parseInt(aParam, 10))) aIndex = parseInt(aParam, 10);
        if (aIndex >= 0 && aIndex < project.articles.length) article = project.articles[aIndex];
        else aIndex = -1;
    }
    return { project, article, aIndex };
};

window.handleAppRouting = function(pParam, aParam, hashParam = null) {
    if (!pParam) return;
    
    const { project, article, aIndex } = window.resolveRouteTarget(pParam, aParam);
    
    if (!project) {
        show404Modal('404 Project Not Found', '無法找到您指定的專案。<br/>可能不存在或已被移除');
        window.history.replaceState(null, '', window.location.pathname);
        return;
    }

    const isUnlockedSys = window.isSystemOverrideActive();
    
    // ✨ 1. 專案層級：只要專案未公開 (is_hidden) 或金鑰未解鎖 (projLocked)，從網址進入一律先攔截顯示 403
    const projLocked = project.required_key && !window.isSecretUnlocked(project.required_key);
    const projHidden = !isUnlockedSys && project.is_hidden;

    if (projHidden || projLocked) {
        show404Modal('403 ACCESS_DENIED', '拒絕存取。<br/><span style="opacity: 0.8; font-size: 0.85em; font-family: monospace;">ERR_SEC_PROTOCOL: Unauthorized request blocked by <span style="cursor: pointer; position: relative;" class="secret-admin-trigger">風川梓</span>.</span>');
        return;
    }

    if (aParam !== null && aParam !== undefined) {
        if (article) {
            
            // ✨ 2. 文章層級：只要文章未公開 (is_hidden) 或金鑰未解鎖 (artLocked)，從網址進入同樣先攔截顯示 403
            const artLocked = article.required_key && !window.isSecretUnlocked(article.required_key);
            const artHidden = !isUnlockedSys && article.is_hidden;
            
            if (artHidden || artLocked) {
                show404Modal('403 ACCESS_DENIED', '拒絕存取。<br/><span style="opacity: 0.8; font-size: 0.85em; font-family: monospace;">ERR_SEC_PROTOCOL: Unauthorized request blocked by <span style="cursor: pointer; position: relative;" class="secret-admin-trigger">風川梓</span>.</span>');
                return;
            }
            window.openArticle(project.id, aIndex, false, 0, hashParam);
        } else {
            show404Modal('404 Article Not Found', `在專案「${project.title}」中找不到此文章。<br/>可能不存在或已被移除。`);
            window.history.replaceState(null, '', window.location.pathname);
        }
    } else {
        window.openProjectIndex(project.id); 
    }
};

// ✅ 1. 新增此共用函式到全域區 (Global Helpers)

const _SITE_DEFAULT_SEO = {
    title: document.title || '風川梓 | Azustock',
    description: document.querySelector('meta[name="description"]')?.getAttribute('content') || '',
    origin: (document.getElementById('dynamic-canonical')?.getAttribute('href') || 'https://azustock.com/').split('?')[0].replace(/\/+$/, '') + '/'
};

window.updatePageSeoMeta = function(projectId = null, articleId = null) {
    const canonEl = document.getElementById('dynamic-canonical') || document.querySelector('link[rel="canonical"]');
    const descEl = document.querySelector('meta[name="description"]');
    let robotsEl = document.getElementById('dynamic-robots');

    const setNoindex = (shouldNoindex) => {
        if (shouldNoindex) {
            if (!robotsEl) {
                robotsEl = document.createElement('meta');
                robotsEl.id = 'dynamic-robots';
                robotsEl.name = 'robots';
                document.head.appendChild(robotsEl);
            }
            robotsEl.setAttribute('content', 'noindex, nofollow');
        } else if (robotsEl) {
            robotsEl.remove();
        }
    };

    if (!projectId) {
        document.title = _SITE_DEFAULT_SEO.title;
        if (descEl && _SITE_DEFAULT_SEO.description) descEl.setAttribute('content', _SITE_DEFAULT_SEO.description);
        if (canonEl) canonEl.setAttribute('href', _SITE_DEFAULT_SEO.origin);
        setNoindex(false);
        return;
    }

    const proj = Array.isArray(window.siteProjects) ? window.siteProjects.find(p => p.id === projectId) : null;
    const art = (proj && articleId !== null && Array.isArray(proj.articles))
        ? proj.articles.find((item, idx) => String(item.id) === String(articleId) || String(idx) === String(articleId))
        : null;

    const cleanText = (val) => {
        const raw = typeof window.parseDynamicText === 'function' ? window.parseDynamicText(String(val || ''), 'TOOLTIP') : String(val || '');
        const plain = typeof window.stripHtml === 'function' ? window.stripHtml(raw) : raw.replace(/<[^>]*>/g, '');
        return plain.replace(/\s+/g, ' ').trim();
    };
    const isRestricted = (entry) => Boolean(
        entry && (
            entry.is_hidden
            || String(entry.lock_mode || '').trim().toLowerCase() === 'hidden'
            || entry.required_key
            || entry.is_sensitive
        )
    );

    const base = _SITE_DEFAULT_SEO.origin;
    const canonUrl = articleId !== null
        ? `${base}?p=${encodeURIComponent(projectId)}&a=${encodeURIComponent(articleId)}`
        : `${base}?p=${encodeURIComponent(projectId)}`;

    if (canonEl) canonEl.setAttribute('href', canonUrl);

    if (art && proj) {
        const artTitle = cleanText(art.title || art.id || '');
        const projTitle = cleanText(proj.title || proj.id || '');
        document.title = artTitle && projTitle && artTitle !== projTitle
            ? `${artTitle} | ${projTitle}`
            : (artTitle || projTitle || _SITE_DEFAULT_SEO.title);
        const artDesc = cleanText(art.description || proj.description || _SITE_DEFAULT_SEO.description);
        if (descEl && artDesc) descEl.setAttribute('content', artDesc);
        setNoindex(isRestricted(proj) || isRestricted(art));
    } else if (proj) {
        const projTitle = cleanText(proj.title || proj.id || '');
        document.title = projTitle || _SITE_DEFAULT_SEO.title;
        const projDesc = cleanText(proj.description || _SITE_DEFAULT_SEO.description);
        if (descEl && projDesc) descEl.setAttribute('content', projDesc);
        setNoindex(isRestricted(proj));
    } else {
        setNoindex(true);
    }
};

window.updateRouteState = function(projectId, articleId = null, targetHash = null) {
    const cleanPath = window.getCleanBasePath();
    
    // ✨ 修改：加入 !== null 的嚴格判斷，防止 articleId 為 0 時失效，並統一對路由參數編碼
    const encProj = encodeURIComponent(projectId);
    const encArt = articleId !== null ? encodeURIComponent(articleId) : null;
    const spaUrl = encArt !== null
        ? `${window.location.origin}${cleanPath}?p=${encProj}&a=${encArt}${targetHash || ''}`
        : `${window.location.origin}${cleanPath}?p=${encProj}`;

    const shareUrl = encArt !== null
        ? `${window.location.origin}${cleanPath}api/${encProj}/${encArt}/index.html`
        : `${window.location.origin}${cleanPath}api/${encProj}/index.html`;

    window.history.replaceState({ path: spaUrl }, '', spaUrl);
    window.updatePageSeoMeta?.(projectId, articleId);
    return shareUrl; 
};

window.getArticleSequence = function(projectId) {
    const proj = window.siteProjects.find(p => p.id === projectId);
    if (!proj || !proj.articles) return [];
    
    let currentSort = sessionStorage.getItem(`sort_${projectId}`) || proj.default_sort || 'desc';
    
    let displayArticles = proj.articles
        .map((art, idx) => ({ art, idx }))
        .filter(item => window.isListingVisible(item.art));
    
    const pinned = displayArticles.filter(item => item.art.pinned);
    const unpinned = displayArticles.filter(item => !item.art.pinned);
    const renderUnpinned = currentSort === 'asc' ? [...unpinned] : [...unpinned].reverse();
    const finalArray = [...pinned, ...renderUnpinned];
    
    let flatSequence = [];
    if (proj.groups && Object.keys(proj.groups).length > 0) {
        for (const groupId of Object.keys(proj.groups)) {
            flatSequence.push(...finalArray.filter(item => item.art.group === groupId));
        }
        flatSequence.push(...finalArray.filter(item => !Object.prototype.hasOwnProperty.call(proj.groups, item.art.group)));
    } else {
        flatSequence = [...finalArray];
    }
    
    return flatSequence;
};

// ✨ 全域 SPA 路由跳轉攔截器 (支援錨點擷取版 + 防呆)
// ==========================================
window.handleSpaLink = function(event, url) {
    if (event && !window.isPlainLeftClick(event)) return;
    if (event) event.preventDefault();
    // 防呆：防止 Marked.js 偷偷把網址裡的 & 轉譯成 &amp;
    const cleanUrl = url.replace(/&amp;/g, '&');
    
    // ✨ 核心修復 2：精準分離 Query String 與 Hash，無視前方的路徑 (如 /index.html 或 ./)
    const queryString = cleanUrl.includes('?') ? cleanUrl.split('?')[1].split('#')[0] : '';
    const hashPart = cleanUrl.includes('#') ? cleanUrl.split('#')[1] : null;
    
    const urlParams = new URLSearchParams(queryString);
    
    // 將 hash 傳遞給路由處理器
    window.handleAppRouting(urlParams.get('p'), urlParams.get('a'), hashPart ? '#' + hashPart : null);
};

// ✨ 智慧定位預判引擎：在離開清單前，預先計算並快取最佳的返回捲軸位置
window.calculateIdealScrollCache = function(containerId, targetItemId, currentCache) {
    const container = document.getElementById(containerId);
    const scroller = window.getActiveScrollContainer() || container; 
    if (!container) return currentCache || 0;
    
    // ✨ 終極佈局隔離：確保計算期間，另一個視圖絕對不會佔用空間推擠座標！
    const viewArticle = document.getElementById('view-article');
    const viewIndex = document.getElementById('view-index');
    const articleWasVisible = viewArticle && viewArticle.style.display !== 'none';
    const indexWasVisible = viewIndex && viewIndex.style.display !== 'none';

    const wasHidden = container.style.display === 'none';
    
    if (wasHidden) {
        if (containerId === 'view-index' && articleWasVisible) viewArticle.style.display = 'none';
        if (containerId === 'view-article' && indexWasVisible) viewIndex.style.display = 'none';
        
        container.style.visibility = 'hidden';
        container.style.display = 'block';
    }
    
    let finalScroll = currentCache || 0;
    const targetItem = document.getElementById(targetItemId);
    
    if (targetItem) {
        const topBarHeight = document.querySelector('.modal-top-bar')?.offsetHeight || 80;
        const itemTop = window.getRelativeOffsetTop(targetItem, scroller); 
        const itemBottom = itemTop + targetItem.offsetHeight;
        const containerHeight = scroller.clientHeight || window.innerHeight; 
        
        // 判斷目標是否超出現在的捲軸可視範圍，並進行微調
        if (itemTop < finalScroll + topBarHeight) {
            finalScroll = itemTop - topBarHeight - 15;
        } else if (itemBottom > finalScroll + containerHeight) {
            finalScroll = itemBottom - containerHeight + 40; // 加一點緩衝，不要貼死底部
        }
    }
    
    if (wasHidden) {
        container.style.display = 'none';
        container.style.visibility = '';
        
        // 恢復原本的顯示狀態
        if (containerId === 'view-index' && articleWasVisible) viewArticle.style.display = 'block';
        if (containerId === 'view-article' && indexWasVisible) viewIndex.style.display = 'block';
    }
    
    return Math.max(0, finalScroll);
};

// ✨ 獲取當下啟用的獨立捲動容器
window.getActiveScrollContainer = function() {
    // ✨ 核心神修復：因為我們把捲動權還給外層的 Modal 了，
    // 現在不論是在目錄還是文章，捲動的永遠都是 .modal-content！
    return document.querySelector('.modal-content'); 
};

// === 4. 索引式 Markdown Modal 邏輯 ===
window.setModalView = function(mode) {
    const viewIndex = document.getElementById('view-index');
    const viewArticle = document.getElementById('view-article');
    if (mode === 'index') {
        if (viewArticle) viewArticle.style.display = 'none';
        if (viewIndex) {
            viewIndex.querySelectorAll('.is-unlocked:not(.already-unlocked)').forEach(el => el.classList.add('already-unlocked'));
            viewIndex.style.display = 'block';
        }
        return viewIndex;
    }
    if (viewIndex) viewIndex.style.display = 'none';
    if (viewArticle) viewArticle.style.display = 'block';
    return viewArticle || document.getElementById('modal-body');
};

const modalOverlay = document.getElementById('md-modal');
const closeModalBtn = document.getElementById('close-modal');
const modalBody = document.getElementById('modal-body');

// ✨ 共用排版量測與 UI 輔助引擎（統一供目錄頁、文章頁與版本日誌共用）
const _measureChildrenWidth = (container) => {
    const cs = getComputedStyle(container);
    const gap = parseFloat(cs.columnGap || cs.gap || 0) || 0;
    const kids = Array.from(container.children).filter(el => getComputedStyle(el).display !== 'none');
    if (!kids.length) return 0;
    return kids.reduce((sum, el) => sum + el.offsetWidth, 0) + gap * (kids.length - 1);
};
const _isOnLowerLine = (el, ref) => {
    if (!el || !ref) return false;
    return el.offsetTop >= ref.offsetTop + ref.offsetHeight - 2;
};

window.resolveGroupStyle = function(groupData, colorIndex = 0) {
    const groupColor = groupData && groupData.color;
    const isHighlight = Boolean(groupData && groupData.highlight);
    let themeClass = '';
    let customStyle = '';
    let labelStyle = '';
    let nextColorIndex = colorIndex;
    if (isHighlight) {
        if (groupColor) {
            customStyle = ` style="--current-group-color: ${groupColor}; --tab-color: ${groupColor};"`;
        } else {
            const groupNum = (colorIndex % 5) + 1;
            themeClass = ` group-color-${groupNum}`;
            nextColorIndex = colorIndex + 1;
        }
    } else if (groupColor) {
        customStyle = ` style="--current-group-color: ${groupColor};"`;
    }
    if (groupColor) {
        labelStyle = ` style="color: ${groupColor}; text-shadow: 0 0 8px color-mix(in srgb, ${groupColor} 30%, transparent);"`;
    }
    return { groupColor, isHighlight, themeClass, customStyle, labelStyle, nextColorIndex };
};

window.restoreItemIntoModalView = function(targetItemId, onScrollUpdated = null) {
    const modalContainer = document.querySelector('.modal-content');
    if (!modalContainer || !targetItemId) return;
    setTimeout(() => {
        const targetItem = document.getElementById(targetItemId);
        if (!targetItem) return;
        const topBarHeight = document.querySelector('.modal-top-bar')?.offsetHeight || 80;
        const itemTop = window.getRelativeOffsetTop(targetItem, modalContainer);
        const itemBottom = itemTop + targetItem.offsetHeight;
        const containerHeight = modalContainer.clientHeight || window.innerHeight;
        let finalScroll = modalContainer.scrollTop;
        let needsScroll = false;
        if (itemTop < finalScroll + topBarHeight) {
            finalScroll = itemTop - topBarHeight - 20;
            needsScroll = true;
        } else if (itemBottom > finalScroll + containerHeight) {
            finalScroll = itemBottom - containerHeight + 40;
            needsScroll = true;
        }
        if (needsScroll) {
            const clamped = Math.max(0, finalScroll);
            modalContainer.scrollTo({ top: clamped, behavior: 'auto' });
            if (typeof onScrollUpdated === 'function') onScrollUpdated(clamped);
        }
        window.simulateHoverFlash(targetItem, 1200);
    }, 50);
};

window.buildHeadingTocMenu = function(rootEl, titleText, fallbackPrefix = 'article-heading') {
    const menuItems = [];
    const headings = rootEl
        ? Array.from(rootEl.querySelectorAll('h1, h2, h3')).filter(h => !h.closest('[hidden]'))
        : [];
    if (headings.length > 1) {
        headings.forEach((h, index) => {
            if (!h.id) h.id = h.innerText.toLowerCase().replace(/[\s&]+/g, '-').replace(/-+/g, '-') || `${fallbackPrefix}-${index}`;
            const tempDiv = document.createElement('div');
            tempDiv.innerHTML = h.innerHTML;
            tempDiv.querySelectorAll('a').forEach(aTag => {
                const span = document.createElement('span');
                span.innerHTML = aTag.innerHTML;
                aTag.parentNode.replaceChild(span, aTag);
            });
            let targetHash = '#' + h.id;
            if (h.id.startsWith('md-sys-')) {
                const baseId = h.id.replace('md-sys-', '');
                if (document.getElementById(baseId)) targetHash = '#' + baseId;
            }
            menuItems.push({ label: tempDiv.innerHTML, targetHash, className: `toc-${h.tagName.toLowerCase()}` });
        });
    }
    if (window.renderTocMenu) window.renderTocMenu(menuItems, titleText);
};

window.syncIndexDescWrap = function() {
    if (window._syncingIndexDescWrap) return;
    const viewIndex = document.getElementById('view-index');
    if (!viewIndex || viewIndex.style.display === 'none') return;
    const pairs = [];
    viewIndex.querySelectorAll('.article-item-title-row').forEach(row => {
        const titleEl = row.querySelector('.article-item-title');
        const descEl = row.querySelector('.article-item-desc');
        if (titleEl && descEl) pairs.push([titleEl, descEl]);
    });
    if (!pairs.length) return;
    window._syncingIndexDescWrap = true;
    try {
        // 1. 先統一還原為含 "-" 狀態，避免逐筆量測造成反覆重排
        pairs.forEach(([, descEl]) => descEl.classList.remove('is-wrapped'));
        // 2. 一次性量測哪些副標換到標題下方
        const wrappedFlags = pairs.map(([titleEl, descEl]) => _isOnLowerLine(descEl, titleEl));
        // 3. 批次套用 .is-wrapped，隱藏 "-" 並鎖定換行防止回彈抖動
        pairs.forEach(([, descEl], idx) => {
            if (wrappedFlags[idx]) descEl.classList.add('is-wrapped');
        });
    } finally {
        window._syncingIndexDescWrap = false;
    }
};

window.syncModalHeaderLayouts = function() {
    if (window.syncIndexHeaderLayout) window.syncIndexHeaderLayout();
    if (window.syncArticleHeaderLayout) window.syncArticleHeaderLayout();
    if (window.syncIndexDescWrap) window.syncIndexDescWrap();
    if (window.syncEndMarkers) window.syncEndMarkers(document.getElementById('modal-body') || document);
    if (window.updateTopBarHeight) window.updateTopBarHeight();
};

// ✨ 頂部列動態自適應引擎（改用不受 transform:scale 影響的 offsetWidth + 實體折行檢查）
window.syncIndexHeaderLayout = function() {
    if (window._syncingIndexHeader) return;
    const topBar = document.querySelector('.modal-top-bar');
    if (!topBar || topBar.clientWidth <= 0) return;
    const topRight = document.getElementById('modal-top-right');
    if (!topRight) return;

    const title = topBar.querySelector('.index-header-title');
    const actions = topBar.querySelector('.index-header-actions');
    const clCapsule = topBar.querySelector('.changelog-header-row .unified-nav-capsule');
    const clMeta = topBar.querySelector('.changelog-header-row .changelog-meta');
    const anyCapsule = topBar.querySelector('#modal-top-left .unified-nav-capsule');

    if (!(title && actions) && !(clCapsule && clMeta) && !anyCapsule) {
        topBar.classList.remove('is-topbar-wrapped');
        return;
    }

    window._syncingIndexHeader = true;
    try {
        const barStyle = getComputedStyle(topBar);
        const innerWidth = topBar.clientWidth
            - parseFloat(barStyle.paddingLeft || 0)
            - parseFloat(barStyle.paddingRight || 0);
        const colGap = parseFloat(barStyle.columnGap || 0) || 12.8;
        const rightW = topRight.offsetWidth;

        const fitCapsule = (capsule) => {
            if (!capsule) return 0;
            const availCapsule = innerWidth - rightW - colGap - 8;
            capsule.classList.remove('capsule-compact-1', 'capsule-compact-2', 'capsule-compact-3');
            if (capsule.offsetWidth > availCapsule) {
                capsule.classList.add('capsule-compact-1');
                if (capsule.offsetWidth > availCapsule) {
                    capsule.classList.add('capsule-compact-2');
                    if (capsule.offsetWidth > availCapsule) {
                        capsule.classList.add('capsule-compact-3');
                    }
                }
            }
            return capsule.offsetWidth;
        };

        topBar.classList.remove('is-topbar-wrapped');

        if (title && actions) {
            title.classList.remove('is-short-title');
            actions.classList.remove('is-icon-only');
            let titleW = title.offsetWidth;
            let availRow1 = innerWidth - titleW - rightW - colGap * 2 - 8;
            const availRow2 = innerWidth - 8;
            const fullW = _measureChildrenWidth(actions);
            let row1WrappedFull = _isOnLowerLine(actions, title) || _isOnLowerLine(topRight, title);

            if (fullW <= availRow1 && !row1WrappedFull) {
                // 1. 單行完整標題 + 完整文字
            } else {
                // 1.5 若標題含有可精簡字詞（如 System / & Copyright），先縮成單詞嘗試保單行
                let fitsShortSingleRow = false;
                if (title.querySelector('.title-hideable')) {
                    title.classList.add('is-short-title');
                    titleW = title.offsetWidth;
                    availRow1 = innerWidth - titleW - rightW - colGap * 2 - 8;
                    row1WrappedFull = _isOnLowerLine(actions, title) || _isOnLowerLine(topRight, title);
                    fitsShortSingleRow = (fullW <= availRow1 && !row1WrappedFull);
                }
                if (fitsShortSingleRow) {
                    // 單行精簡標題 + 完整文字
                } else if (fullW <= availRow2) {
                    // 2. 換行完整文字
                    topBar.classList.add('is-topbar-wrapped');
                } else {
                    actions.classList.add('is-icon-only');
                    const iconW = _measureChildrenWidth(actions);
                    const row1WrappedIcon = _isOnLowerLine(actions, title) || _isOnLowerLine(topRight, title);
                    if (iconW <= availRow1 && !row1WrappedIcon) {
                        // 3. 單行純圖示
                    } else {
                        // 4. 換行純圖示
                        topBar.classList.add('is-topbar-wrapped');
                    }
                }
            }
        } else if (clCapsule && clMeta) {
            const capsuleW = fitCapsule(clCapsule);
            const clStack = topBar.querySelector('.changelog-header-row .top-nav-stack') || clCapsule;
            const leftW = Math.max(capsuleW, clStack.offsetWidth);
            const metaW = _measureChildrenWidth(clMeta);
            const clWrapped = _isOnLowerLine(clMeta, clStack) || _isOnLowerLine(topRight, clStack);
            if (leftW + metaW + rightW + colGap * 2 + 8 > innerWidth || clWrapped) {
                topBar.classList.add('is-topbar-wrapped');
            }
        } else if (anyCapsule) {
            fitCapsule(anyCapsule);
        }
    } finally {
        window._syncingIndexHeader = false;
    }
};

// ✨ 文章標題列分享按鈕動態自適應（1.單行完整文字 → 2.單行純圖示 → 3.雙行時旗幟與按鈕同行，必要時縮為純圖示）
window.syncArticleHeaderLayout = function() {
    if (window._syncingArticleHeader) return;
    const viewArticle = document.getElementById('view-article');
    if (!viewArticle || viewArticle.style.display === 'none') return;
    const wrappers = viewArticle.querySelectorAll('.article-header-wrapper');
    if (!wrappers.length) return;

    window._syncingArticleHeader = true;
    try {
        wrappers.forEach(wrapper => {
            if (wrapper.clientWidth <= 0) return;
            const h1El = wrapper.querySelector(':scope > h1');
            const metaRow = wrapper.querySelector(':scope > .article-meta-row');
            const rightGroup = wrapper.querySelector(':scope > .header-right');
            if (!h1El || !rightGroup) return;
            if (rightGroup.querySelector('.share-link-btn.copied')) return;

            const wStyle = getComputedStyle(wrapper);
            const innerW = wrapper.clientWidth
                - parseFloat(wStyle.paddingLeft || 0)
                - parseFloat(wStyle.paddingRight || 0);
            const colGap = parseFloat(wStyle.columnGap || wStyle.gap || 0) || 8;

            rightGroup.classList.remove('is-icon-only');
            const h1W = h1El.offsetWidth;
            const metaW = metaRow ? _measureChildrenWidth(metaRow) : 0;
            const leftNaturalW = metaRow ? (h1W + colGap + metaW) : h1W;
            const fullRightW = _measureChildrenWidth(rightGroup);
            if (!_isOnLowerLine(rightGroup, h1El) && (leftNaturalW + colGap + fullRightW <= innerW - 2)) return;

            rightGroup.classList.add('is-icon-only');
            const iconRightW = _measureChildrenWidth(rightGroup);
            if (!_isOnLowerLine(rightGroup, h1El) && (leftNaturalW + colGap + iconRightW <= innerW - 2)) return;

            rightGroup.classList.remove('is-icon-only');
            if (metaRow && _isOnLowerLine(metaRow, h1El)) {
                if (metaW + colGap + fullRightW > innerW - 2) {
                    rightGroup.classList.add('is-icon-only');
                }
                return;
            }
            if (fullRightW > innerW - 4) {
                rightGroup.classList.add('is-icon-only');
            }
        });
    } finally {
        window._syncingArticleHeader = false;
    }
};

// ✨ 新增：動態計算 TopBar 真實高度的引擎
window.updateTopBarHeight = function() {
    const topBar = document.querySelector('.modal-top-bar');
    if (topBar) {
        document.documentElement.style.setProperty('--top-bar-height', `${topBar.offsetHeight}px`);
    }
};

if (!window.modalBodyObserver) {
    let lastTopBarWidth = -1;
    let lastTopBarHeight = -1;
    let lastTopRightWidth = -1;
    let lastBodyWidth = -1;
    window.modalBodyObserver = new ResizeObserver((entries) => {
        let shouldSyncTopBar = false;
        let shouldUpdateTopBarHeight = false;
        let bodyWidthChanged = false;
        let bodyResized = false;

        for (const entry of entries) {
            const target = entry.target;
            if (target === modalBody) {
                const w = Math.round(target.clientWidth);
                if (w !== lastBodyWidth) {
                    lastBodyWidth = w;
                    bodyWidthChanged = true;
                }
                bodyResized = true;
            } else if (target.classList?.contains('modal-top-bar')) {
                const w = Math.round(target.clientWidth);
                const h = Math.round(target.offsetHeight);
                if (w !== lastTopBarWidth) {
                    lastTopBarWidth = w;
                    shouldSyncTopBar = true;
                }
                if (h !== lastTopBarHeight) {
                    lastTopBarHeight = h;
                    shouldUpdateTopBarHeight = true;
                }
            } else if (target.id === 'modal-top-right') {
                const w = Math.round(target.offsetWidth);
                if (w !== lastTopRightWidth) {
                    lastTopRightWidth = w;
                    shouldSyncTopBar = true;
                }
            }
        }

        if (shouldSyncTopBar) {
            window.syncIndexHeaderLayout?.();
            shouldUpdateTopBarHeight = true;
        }
        if (shouldUpdateTopBarHeight) {
            window.updateTopBarHeight?.();
        }
        if (bodyWidthChanged) {
            window.syncArticleHeaderLayout?.();
            window.syncIndexDescWrap?.();
        }
        if (bodyResized) {
            window.syncEndMarkers?.(document.getElementById('modal-body') || document);
        }

        const activeContainer = window.getActiveScrollContainer();
        if (activeContainer) {
            activeContainer.dispatchEvent(new Event('scroll'));
        }
        
        const verticalWrappers = document.querySelectorAll('.vertical-wrapper');
        if (verticalWrappers.length > 0) {
            verticalWrappers.forEach(w => w.dispatchEvent(new Event('scroll')));
        }
    });
    window.modalBodyObserver.observe(modalBody);
    
    // 順便監聽 TopBar 與右側控制區（含 TOC 出現/消失時的寬度變化）
    const initialTopBar = document.querySelector('.modal-top-bar');
    if (initialTopBar) window.modalBodyObserver.observe(initialTopBar);
    const initialTopRight = document.getElementById('modal-top-right');
    if (initialTopRight) window.modalBodyObserver.observe(initialTopRight);
}
if (!window._responsiveHeaderFontsBound) {
    window._responsiveHeaderFontsBound = true;
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => {
            window.syncModalHeaderLayouts();
        });
    }
}

const HEAVY_MODAL_HEIGHT_PX = 2500;
const HEAVY_MODAL_NODE_COUNT = 350;
window.HEAVY_MARKDOWN_LENGTH = 8000;

function switchModalContent(updateDOMCallback, afterUpdateCallback = null, animateTopBar = true, options = {}) {
    window._cancelModalTransition?.();
    const isModalOpen = modalOverlay.classList.contains('active');
    const topLeft = document.getElementById('modal-top-left');
    const modalContainer = document.querySelector('.modal-content');
    const onReady = typeof options?.onReady === 'function' ? options.onReady : null;
    const isHeavyHint = Boolean(options?.isHeavyHint);
    const syncBodyTransformOrigin = () => {
        if (!modalBody || !modalContainer) return;
        const originY = Math.max(0, Math.round(modalContainer.scrollTop + modalContainer.clientHeight * 0.35));
        modalBody.style.transformOrigin = `50% ${originY}px`;
        const bodyStage = modalBody.querySelector('#view-article > .article-body-stage');
        if (bodyStage) bodyStage.style.transformOrigin = `50% ${originY}px`;
    };
    const syncHeavyState = (hint = false) => {
        if (!modalBody) return false;
        const viewArticle = document.getElementById('view-article');
        const isArticleVisible = Boolean(viewArticle && viewArticle.style.display !== 'none');
        const heavy = Boolean(
            hint ||
            modalBody.scrollHeight > HEAVY_MODAL_HEIGHT_PX ||
            (isArticleVisible && viewArticle.getElementsByTagName('*').length >= HEAVY_MODAL_NODE_COUNT)
        );
        modalBody.classList.toggle('is-heavy-content', heavy);
        return heavy;
    };

    let readyRaf1 = 0;
    let readyRaf2 = 0;
    let readyDone = false;
    const cancelReadyRafs = () => {
        if (readyRaf1) { cancelAnimationFrame(readyRaf1); readyRaf1 = 0; }
        if (readyRaf2) { cancelAnimationFrame(readyRaf2); readyRaf2 = 0; }
    };
    const scheduleReady = () => {
        if (!onReady || readyDone) return;
        readyRaf1 = requestAnimationFrame(() => {
            readyRaf1 = 0;
            readyRaf2 = requestAnimationFrame(() => {
                readyRaf2 = 0;
                if (readyDone) return;
                readyDone = true;
                onReady();
            });
        });
    };
    
    // 統一清理捲動監聽、延遲計時器與過場監聽，避免切換視圖後殘留跳出
    window.cleanupJumpToast?.(modalContainer);

    const applyContentUpdate = ({ adjustViewport = false, forceReflow = false, restoreTopLeft = true } = {}) => {
        window._cancelModalTransition = () => {
            cancelReadyRafs();
            window._cancelModalTransition = null;
        };
        try {
            if (adjustViewport && window.adjustModalViewports) window.adjustModalViewports();
            updateDOMCallback();
            syncHeavyState(isHeavyHint);
            window.syncModalHeaderLayouts();
            if (afterUpdateCallback) afterUpdateCallback();
            syncBodyTransformOrigin();
            if (forceReflow) void modalContainer.offsetHeight;
        } catch (err) {
            if (onReady && !readyDone) { readyDone = true; onReady(); }
            throw err;
        }
        modalBody.classList.remove('content-fade-out');
        if (restoreTopLeft && topLeft) topLeft.classList.remove('content-fade-out');
        requestAnimationFrame(() => {
            window.syncModalHeaderLayouts();
        });
        scheduleReady();
    };

    if (isModalOpen) {
        syncHeavyState(isHeavyHint);
        syncBodyTransformOrigin();
        modalBody.classList.add('content-fade-out');
        if (animateTopBar && topLeft) {
            topLeft.classList.add('content-fade-out');
        }
        
        const timer = setTimeout(() => {
            modalContainer.style.transition = 'none';
            modalContainer.style.height = '';
            applyContentUpdate({ forceReflow: true, restoreTopLeft: animateTopBar });
            setTimeout(() => {
                modalContainer.style.transition = '';
            }, 50);
        }, 120);
        window._cancelModalTransition = () => {
            clearTimeout(timer);
            cancelReadyRafs();
            window._cancelModalTransition = null;
            modalBody.classList.remove('content-fade-out');
            if (topLeft) topLeft.classList.remove('content-fade-out');
        };
    } else {
        applyContentUpdate({ adjustViewport: true });
    }
}

// ==========================================

// 打開該專案的「目錄頁面」
// ==========================================
window.openProjectIndex = function(projectId, restoreScroll = false) {
    window.checkUpdatesInBackground?.();
    const proj = window.siteProjects.find(p => p.id === projectId);
    if (!proj || !proj.articles) return;

    if (window.isItemLocked(proj)) {
        window.showAccessDeniedToast(proj);
        return;
    }
    if (!window.ensureMinSysVersion(proj)) return;

    // 在切換或渲染目錄之前完成警告，避免背景內容提前變動。
    const mainScopeKey = window.getMainAgreementScope(proj);
    const pendingWarning = window.getPendingSensitiveWarning(
        proj.is_sensitive, `PROJ_${projectId}`, [`PROJ_${projectId}`], mainScopeKey
    );
    if (pendingWarning) {
        const recommendedArticle = pendingWarning.type === 'MAIN'
            ? window.findFirstUnreadArticleForMain(projectId, null, pendingWarning.bypassCondition)
            : null;
        window.showSensitiveAgreementModal(
            pendingWarning.type,
            (isPermanent) => {
                window.savePendingSensitiveAgreement(pendingWarning, isPermanent, mainScopeKey);
                return window.openProjectIndex(projectId, restoreScroll);
            },
            () => closeModal(),
            { recommendedArticle, mainScopeKey }
        );
        return;
    }

    window.beginModalNavigation();
    window.isRendering = false; 
    window.historyStack = []; 

    const isReturningFromArticle = modalOverlay.classList.contains('active')
        && document.querySelector('#modal-top-left .unified-nav-capsule') !== null;
    const animateTopBar = !isReturningFromArticle;

    switchModalContent(
        () => {
            const modalContainer = document.querySelector('.modal-content');

            let currentSort = sessionStorage.getItem(`sort_${projectId}`) || proj.default_sort || 'desc';
            sessionStorage.setItem(`sort_${projectId}`, currentSort);

            // ✨ 計算可見文章數
            const visibleCount = window.getVisibleArticleCount(proj);

            const shareUrl = window.updateRouteState(projectId);
            const shareBtnCfg = window.getShareButtonConfig();

            // 2. 將目錄標題與功能按鈕直接注入 modal-top-left
            document.getElementById('modal-top-left').innerHTML = `
                <div class="index-header-container">
                    <h1 class="index-header-title">${window.parseDynamicText(proj.title, 'INDEX_HEADER')}</h1>
                    <div class="index-header-actions">
                        <span class="article-count-badge">共 ${visibleCount} 篇</span>
                        <button id="toggle-sort-btn" class="share-link-btn responsive-share-btn" style="margin: 0;">
                            ${GLOBAL_SVGS.sortArrows}
                            <span id="sort-btn-text" class="btn-text-hideable"></span>
                        </button>
                        <button class="share-link-btn responsive-share-btn" id="index-share-btn" style="margin: 0;" data-tooltip="${shareBtnCfg.label}">
                            ${shareBtnCfg.icon}
                            <span class="btn-text-hideable">${shareBtnCfg.label}</span>
                        </button>
                    </div>
                </div>
            `;
            
            const viewIndex = window.setModalView('index');

            const listingRevision = () => `${window._listingRevision}:${window.isSystemOverrideActive()}`;
            const needsRender = viewIndex.dataset.viewMode !== 'project' || viewIndex.dataset.projectId !== projectId || viewIndex.dataset.sort !== currentSort || viewIndex.dataset.listingRevision !== listingRevision();

            if (needsRender) {
                viewIndex.innerHTML = `<div id="article-list-container" style="transition: opacity 0.2s ease;"></div>`;
            }
            
            // ✨ 目錄模式：隱藏閱讀進度條
            const progressBar = document.getElementById('reading-progress-bar');
            if (progressBar) progressBar.style.display = 'none';

            const shareBtn = document.getElementById('index-share-btn');
            if (shareBtn) {
                shareBtn.addEventListener('click', function() { window.handleCopy(this, shareUrl, { title: proj.title, text: proj.description }); });
            }

            const listContainer = viewIndex.querySelector('#article-list-container');
            const sortBtn = document.getElementById('toggle-sort-btn');

            const renderList = (forceRegenerateHTML) => {
                if (forceRegenerateHTML) viewIndex.dataset.listingRevision = listingRevision();
                const finalArray = window.getArticleSequence(projectId);

                if (forceRegenerateHTML) {
                    const generateLi = (art, idx, isHighlightGroup, themeClass = '', customStyle = '') => {
                    // ✨ 移除 && !isUnlockedSys，並分流 key-hidden-item
                    const artLocked = art.required_key && !window.isSecretUnlocked(art.required_key);
                    const lockMode = art.lock_mode || 'visible';

                    let hiddenClass = '';
                    if (art.is_hidden) hiddenClass += ' sys-hidden-item';
                    if (artLocked && lockMode === 'hidden') hiddenClass += ' key-hidden-item';
                    // ✨ 1. 補上這行：未解鎖且可見時，掛上灰階與紅字 Hover 樣式
                    if (artLocked && lockMode === 'visible') hiddenClass += ' is-key-locked-item';

                    // ✨ 動態判定提示文字
                    const lockPrompt = window.getLockPromptText(art);
                    const safeLockAttr = window.escapeHtml(window.escapeJsSingleQuote(lockPrompt));
                    const safeProjAttr = window.escapeHtml(window.escapeJsSingleQuote(projectId));

                    const artHref = artLocked
                        ? '#'
                        : window.escapeHtml(`?p=${encodeURIComponent(projectId)}&a=${encodeURIComponent(String(art.id ?? idx))}`);
                    let onClickAttr = artLocked
                        ? `onclick="event.preventDefault(); window.showSystemToast('>_ ACCESS_DENIED', '存取被拒', '${safeLockAttr} 才能解鎖', 4000, 'error');"`
                        : `onclick="if (window.isPlainLeftClick(event)) { event.preventDefault(); window.openArticle('${safeProjAttr}',${idx}); }"`;

                    let descHtml = art.description ? `<span class="article-item-desc">${window.parseDynamicText(art.description, 'INDEX_DESC')}</span>` : '';
                    let dateHtml = art.date ? `<span class="article-item-date">${art.date}</span>` : '';
                    let statusBadgeHtml = window.getStatusBadgeHtml(art, true);
                    
                    let baseIconHtml = art.cover_image 
                        ? `<img src="${art.cover_image}" alt="cover" class="article-item-cover is-loading" loading="lazy" onload="this.classList.remove('is-loading')" onerror="window.handleImageError(this)">` 
                        : `<div class="article-item-fallback" style="color: var(--muted);">${GLOBAL_SVGS.docIconLg}</div>`;
                    
                    let pinnedBadgeHtml = art.pinned ? `<div class="modal-pin">${GLOBAL_SVGS.pinSmall}</div>` : '';
                    
                    // ✨ 2. 修正：未解鎖顯示「鎖頭」；只要已解鎖 (含 required_key 解鎖後) 或為 is_hidden 皆顯示「鑰匙」！
                    let secretBadgeHtml = '';
                    if (artLocked) {
                        secretBadgeHtml = `<div class="modal-secret-pin key-lock-pin">${GLOBAL_SVGS.secretPinSmall}</div>`;
                    } else if (art.is_hidden || art.required_key) {
                        secretBadgeHtml = `<div class="modal-secret-pin">${GLOBAL_SVGS.secretPinSmall}</div>`;
                    }
                    
                    let iconHtml = `<div class="article-item-icon-wrap">${pinnedBadgeHtml}${secretBadgeHtml}${baseIconHtml}</div>`;

                    return `
                        <li id="article-item-${idx}" class="article-li ${isHighlightGroup ? 'is-highlight' : 'is-normal'}${hiddenClass}${themeClass}"${customStyle}>
                                <a href="${artHref}" ${onClickAttr} class="article-link">
                                    ${iconHtml}
                                    <div class="article-item-content">
                                        <div class="article-item-title-row">
                                            <span class="article-item-title">${window.formatArticleTitleLanguage(window.parseDynamicText(art.title, 'INDEX_TITLE'), art, proj)}${statusBadgeHtml}</span>
                                            ${descHtml}
                                        </div>
                                        ${dateHtml}
                                    </div>
                                </a>
                            </li>
                        `;
                    };

                    let html = '';

                    if (proj.groups && Object.keys(proj.groups).length > 0) {
                        let colorIndex = 0; 
                        let isFirstGroup = true; 
                        
                        for (const [groupId, groupData] of Object.entries(proj.groups)) {
                            const groupArticles = finalArray.filter(item => item.art.group === groupId);
                            if (groupArticles.length === 0) continue;

                            const { groupColor, themeClass, customStyle, nextColorIndex } = window.resolveGroupStyle(groupData, colorIndex);
                            colorIndex = nextColorIndex;

                            const topMargin = isFirstGroup ? '0rem' : '1.2rem';
                            // 👇 把這一行補回來即可！
                            const inlineStyles = groupColor ? ` --current-group-color: ${groupColor};` : '';

                            // ✨ 加上專屬 ID 供漢堡選單跳轉定位
                            const safeGroupId = `group-${groupId.replace(/[\s&]+/g, '-').replace(/-+/g, '-')}`;
                            
                            // ✨ 判斷該群組是否有縮圖
                            let groupCoverHtml = '';
                            if (groupData.cover_image) {
                                // ✨ 新增外層包裝盒 .group-header-cover-wrapper
                                groupCoverHtml = `
                                <div class="group-header-cover-wrapper">
                                    <img src="${groupData.cover_image}" alt="Group Cover" class="group-header-cover is-loading" loading="lazy" onload="this.classList.remove('is-loading')" onerror="window.handleImageError(this)">
                                </div>`;
                            }

                            // ✨ 修復：將 ${inlineStyles} 補進 style 屬性尾端！
                            html += `
                                <div id="${safeGroupId}" class="group-header${themeClass}" style="margin-top: ${topMargin}; margin-bottom: 0.8rem;${inlineStyles}">
                                    <div class="group-header-text">
                                        <div class="group-header-title">${window.parseDynamicText(groupData.title || groupId, 'GROUP_TITLE')}</div>${groupData.description ? `<div class="group-header-desc">${window.parseDynamicText(groupData.description, 'GROUP_DESC')}</div>` : ''}
                                    </div>
                                    ${groupCoverHtml}
                                </div>
                                <ul class="article-list-ul">
                            `;
                            
                            groupArticles.forEach(({art, idx}) => { 
                                html += generateLi(art, idx, groupData.highlight, themeClass, customStyle);
                            });
                            html += `</ul>`;
                            
                            isFirstGroup = false;
                        }
                        const ungrouped = finalArray.filter(item => !Object.prototype.hasOwnProperty.call(proj.groups, item.art.group));
                        if (ungrouped.length > 0) {
                            const topMargin = isFirstGroup ? '0rem' : '1rem';
                            // ✨ 未分群區塊也加上 ID
                            html += `<ul id="group-ungrouped" class="article-list-ul" style="margin-top:${topMargin};">`;
                            
                            ungrouped.forEach(({art, idx}) => { 
                                html += generateLi(art, idx, false);
                            });
                            html += `</ul>`;
                        }
                    } else {
                        html += `<ul class="article-list-ul" style="margin-top:0rem;">`;
                        finalArray.forEach(({art, idx}) => { 
                            html += generateLi(art, idx, false);
                        });
                        html += `</ul>`;
                    }
                    html += window.getEndMarkerHtml('is-index-marker');
                    listContainer.innerHTML = html;
                } // ✨ 結束 forceRegenerateHTML 區塊

                // ==========================================
                // ✨ 動態建立群組跳轉漢堡選單 (導入共用引擎)
                // ==========================================
                let menuItems = [];
                if (proj.groups && Object.keys(proj.groups).length > 0) {
                    const validGroups = Object.entries(proj.groups).filter(([gId, gData]) => finalArray.some(item => item.art.group === gId));
                    const hasUngrouped = finalArray.some(item => !Object.prototype.hasOwnProperty.call(proj.groups, item.art.group));
                    
                    if ((validGroups.length + (hasUngrouped ? 1 : 0)) >= 2) {
                        validGroups.forEach(([groupId, groupData]) => {
                            menuItems.push({
                                label: window.parseDynamicText(groupData.title || groupId, 'TOC_GROUP'),
                                targetHash: `#group-${groupId.replace(/[\s&]+/g, '-').replace(/-+/g, '-')}`,
                                className: 'toc-h1'
                            });
                        });
                        if (hasUngrouped) menuItems.push({ label: '其他', targetHash: '#group-ungrouped', className: 'toc-h1' });
                    }
                }
                window.renderTocMenu(menuItems, '系列分群');
                
                // ✨ 呼叫全域智慧跳轉提示引擎
                window.initJumpToast(modalContainer, '.article-li');
            };

            const updateSortBtnUI = () => {
                const isAsc = currentSort === 'asc';
                const labelText = isAsc ? '由舊到新' : '由新到舊';
                sortBtn.classList.toggle('is-asc', isAsc);
                sortBtn.classList.toggle('is-desc', !isAsc);
                sortBtn.querySelector('#sort-btn-text').innerText = labelText;
                sortBtn.setAttribute('data-tooltip', labelText);
            };

            updateSortBtnUI();
            // Re-render an already open index without navigation, replaying warnings or changing scroll.
            window._refreshOpenProjectIndex = () => {
                if (!modalOverlay.classList.contains('active') || viewIndex.style.display === 'none'
                    || window._cancelModalTransition || !listContainer.isConnected
                    || viewIndex.dataset.projectId !== projectId
                    || !document.querySelector('#modal-top-left .index-header-title')) return;
                if (viewIndex.dataset.listingRevision === listingRevision()) return;
                const header = document.getElementById('modal-top-left');
                const title = header.querySelector('.index-header-title');
                title.innerHTML = window.parseDynamicText(proj.title, 'INDEX_HEADER');
                const badge = header.querySelector('.article-count-badge');
                if (badge) badge.textContent = `共 ${window.getVisibleArticleCount(proj)} 篇`;
                renderList(true);
                window.syncModalHeaderLayouts();
            };

            if (needsRender) {
                renderList(true);
                viewIndex.dataset.viewMode = 'project';
                viewIndex.dataset.projectId = projectId;
                viewIndex.dataset.sort = currentSort;
                delete viewIndex.dataset.changelogVersion;
            } else {
                renderList(false); // 若 DOM 已存在，只重新綁定事件
            }

            sortBtn.addEventListener('click', () => {
                if (window.isRendering) return;
                sortBtn.disabled = true; 
                window.isRendering = true;

                currentSort = currentSort === 'desc' ? 'asc' : 'desc';
                sessionStorage.setItem(`sort_${projectId}`, currentSort); 
                
                listContainer.style.transition = 'opacity 0.2s ease';
                listContainer.style.opacity = '0';
                updateSortBtnUI(); 
                
                setTimeout(() => {
                    renderList(true); // 排序改變時強制重繪
                    viewIndex.dataset.sort = currentSort;
                    window.syncIndexDescWrap?.();
                    void listContainer.offsetWidth;
                    listContainer.style.opacity = '1';
                    setTimeout(() => { window.isRendering = false; sortBtn.disabled = false; }, 200); 
                }, 200); 
            });

            setInteractiveLayer(modalOverlay, true);
            window.lockScroll();
            if (window.grantDetailKeys(proj.key)) {
                const header = document.getElementById('modal-top-left');
                const title = header && header.querySelector('.index-header-title');
                if (title) title.innerHTML = `${window.parseDynamicText(proj.title, 'INDEX_HEADER')}`;
                const badge = header && header.querySelector('.article-count-badge');
                if (badge) {
                    const count = window.getVisibleArticleCount(proj);
                    badge.textContent = `共 ${count} 篇`;
                }
                renderList(true);
            }
        },
        () => {
            const modalContainer = document.querySelector('.modal-content'); 
            if (modalContainer) {
                if (restoreScroll && window._indexScrollTopCache !== undefined) {
                    // 1. 先試著捲動到快取位置
                    modalContainer.scrollTo({ top: window._indexScrollTopCache, behavior: 'auto' });
                    
                    window.restoreItemIntoModalView(`article-item-${window.lastReadArticleIndex}`, (top) => {
                        window._indexScrollTopCache = top;
                    });
                    
                } else {
                    modalContainer.scrollTo({ top: 0, behavior: 'auto' });
                }
            }
        },
        animateTopBar
    ); 
};

// ==========================================
// 打開具體的「文章內文」
// ==========================================
window.openArticle = async function(projectId, articleIndex, isFromHistory = false, restoreScrollTop = 0, targetHash = null, restoreInnerScrolls = [], restoreActiveTabs = [], forceRetry = false) {
    window.checkUpdatesInBackground?.();
    const proj = window.siteProjects.find(p => p.id === projectId);
    if (!proj || !Array.isArray(proj.articles)) return;
    const article = proj.articles[articleIndex];
    if (!article) return;
    if (window.isItemLocked(proj)) {
        window.showAccessDeniedToast(proj);
        return;
    }
    if (!window.ensureMinSysVersion(proj, article)) return;
    if (window.isItemLocked(article)) {
        window.showAccessDeniedToast(article, '才能解鎖此文章');
        window.history.replaceState(null, '', window.location.pathname);
        return;
    }

    // 專案警告優先，確認完畢後再逐一檢查文章警告。
    const artSlug = article.id || articleIndex;
    const mainScopeKey = window.getMainAgreementScope(proj, article);
    const projectWarning = window.getPendingSensitiveWarning(
        proj.is_sensitive, `PROJ_${projectId}`, [`PROJ_${projectId}`], mainScopeKey
    );
    const articleWarning = projectWarning ? null : window.getPendingSensitiveWarning(
        article.is_sensitive, `ART_${projectId}_${artSlug}`,
        [`ART_${projectId}_${artSlug}`, `ART_${projectId}_${articleIndex}`], mainScopeKey
    );
    const pendingWarning = projectWarning || articleWarning;
    if (pendingWarning) {
        const recommendedArticle = pendingWarning.type === 'MAIN'
            ? window.findFirstUnreadArticleForMain(projectId, projectWarning ? null : articleIndex, pendingWarning.bypassCondition)
            : null;
        window.showSensitiveAgreementModal(
            pendingWarning.type,
            (isPermanent) => {
                window.savePendingSensitiveAgreement(pendingWarning, isPermanent, mainScopeKey);
                return window.openArticle(projectId, articleIndex, isFromHistory, restoreScrollTop, targetHash, restoreInnerScrolls, restoreActiveTabs);
            },
            () => {
                const viewArticle = document.getElementById('view-article');
                const isReadingArticle = modalOverlay?.classList.contains('active')
                    && viewArticle && viewArticle.style.display !== 'none'
                    && Array.isArray(window.historyStack) && window.historyStack.length > 0;
                if (isReadingArticle) {
                    const cur = window.historyStack[window.historyStack.length - 1];
                    const curProj = window.siteProjects.find(p => p.id === cur.projectId);
                    const curArt = curProj?.articles?.[cur.articleIndex];
                    if (curProj && curArt) {
                        window.updateRouteState(cur.projectId, curArt.id || cur.articleIndex);
                    }
                    return;
                }
                if (projectWarning) {
                    closeModal();
                } else {
                    const viewIndex = document.getElementById('view-index');
                    if (viewIndex && viewIndex.dataset.projectId === projectId && viewIndex.style.display !== 'none') {
                        window.updateRouteState(projectId);
                        // 警告關閉後，立即依目前目錄位置更新新內容提示。
                        if (typeof window.indexScrollHandler === 'function') window.indexScrollHandler();
                    } else {
                        window.openProjectIndex(projectId, true);
                    }
                }
            },
            { recommendedArticle, mainScopeKey }
        );
        return;
    }

    if (article.id) window.markNotificationRead?.(`art:${proj.id}/${article.id}`);

    // 警告全部通過後才寫入歷史，避免每確認一次就重複加入同一篇文章。
    if (!isFromHistory) {
        if (!window.historyStack) window.historyStack = [];
        
        // ✨ 核心修復 1：改抓真正負責捲動的容器 (modalContainer) 的捲軸位置
        if (window.historyStack.length === 0) {
            const scroller = window.getActiveScrollContainer();
            if (scroller) window._indexScrollTopCache = scroller.scrollTop;
        }

        if (window.historyStack.length > 0) {
            const activeContainer = window.getActiveScrollContainer();
            if (activeContainer) {
                window.historyStack[window.historyStack.length - 1].scrollTop = activeContainer.scrollTop;
                
                // ✨ 修正：改由判斷 view-article 是否存在且顯示中，來記錄內部的直書捲軸與分頁狀態
                const viewArticle = document.getElementById('view-article');
                if (viewArticle && viewArticle.style.display !== 'none') {
                    const wrappers = viewArticle.querySelectorAll('.vertical-wrapper');
                    window.historyStack[window.historyStack.length - 1].innerScrolls = Array.from(wrappers).map(w => ({
                        scrollTop: w.scrollTop,
                        scrollLeft: w.scrollLeft
                    }));

                    // 👇 新增：記錄離開前所有處於 active 狀態的 tab-btn 索引 (支援同一篇內有多組分頁)
                    const allTabBtns = viewArticle.querySelectorAll('.tab-btn');
                    window.historyStack[window.historyStack.length - 1].activeTabs = Array.from(allTabBtns)
                        .map((btn, idx) => btn.classList.contains('active') ? idx : -1)
                        .filter(idx => idx !== -1);
                }
            }
        }
        
        window.historyStack.push({ projectId, articleIndex, scrollTop: 0, innerScrolls: [], activeTabs: [] });
    }

    window.lastReadArticleIndex = articleIndex;
    // ✨ 進入文章的瞬間，預先計算並快取好返回目錄時的最佳捲軸位置
    window._indexScrollTopCache = window.calculateIdealScrollCache('view-index', `article-item-${articleIndex}`, window._indexScrollTopCache);
    
    // 驗證 contents.json，失敗時保留文章操作，只替換內文。
    const hasContentPath = typeof article.content_path === 'string' && article.content_path.trim() !== '';
    const requestUrl = hasContentPath
        ? (forceRetry ? window.withRetryParam(article.content_path) : article.content_path)
        : '';
    const navigation = window.beginModalNavigation();
    const fetchResult = hasContentPath
        ? await window.safeFetchWithGuard(requestUrl, { isJson: true, keepLoading: true })
        : { success: false, isInvalidData: true };

    if (fetchResult.aborted || navigation !== window._modalNavigation) {
        // 取消載入時回滾剛推入的歷史紀錄，避免返回鍵出現幽靈項目
        if (!isFromHistory && Array.isArray(window.historyStack) && window.historyStack.length > 0) {
            const last = window.historyStack[window.historyStack.length - 1];
            if (last.projectId === projectId && last.articleIndex === articleIndex) {
                window.historyStack.pop();
            }
        }
        return;
    }

    const hasContent = fetchResult.success && fetchResult.data && typeof fetchResult.data.content === 'string';
    if (!hasContent) {
        console.error('無法載入文章 contents.json:', fetchResult.error || '缺少有效的 content_path 或 content 欄位');
    }
    const markdownContent = hasContent ? fetchResult.data.content : '';
    const isHeavyArticle = markdownContent.length >= window.HEAVY_MARKDOWN_LENGTH;
    let parsedArticleHtml = '';
    window._lastMarkdownHeadings = [];
    window._currentRenderPlace = projectId + '_' + articleIndex;

    try {
        if (hasContent && /\bmermaid\b/i.test(markdownContent)) {
            await window.getMermaidStyles();
            if (navigation !== window._modalNavigation) return;
        }
        if (hasContent) {
            if (isHeavyArticle) {
                window.toggleLoading(true, 'RENDERING_CONTENT...');
                await new Promise(resolve => requestAnimationFrame(() => resolve()));
                if (navigation !== window._modalNavigation) return;
            }
            // ✨ 核心修復：清除空行上的不換行空白 (\u00A0)，防止 <div class="tab-panel"> 吞掉內部的 :::lang 語法！
            const cleanMarkdown = markdownContent.replace(/^[ \t\u00A0]+$/gm, '');
            parsedArticleHtml = marked.parse(cleanMarkdown);
        }
    } catch (err) {
        window.finishModalLoading(navigation);
        throw err;
    }

    // ✨ 智慧判斷：如果彈窗是開著的... (這行以下維持原樣)
    // 代表這是「文章切換文章」，我們就把頂部列的動畫關掉！
    const isCurrentlyArticle = document.querySelector('#modal-top-left .unified-nav-capsule') !== null;
    const animateTopBar = !(modalOverlay.classList.contains('active') && isCurrentlyArticle);

    switchModalContent(
        () => {
            setInteractiveLayer(modalOverlay, true);
            window.lockScroll();
            
            const viewIndex = document.getElementById('view-index');
            const viewArticle = document.getElementById('view-article');

            // ✨ 隱藏目錄，顯示並注入文章
            if (viewIndex) viewIndex.style.display = 'none';
            if (viewArticle) {
                viewArticle.style.display = 'block';
                if (hasContent) {
                    viewArticle.innerHTML = parsedArticleHtml;
                    window.applyArticleDefaultLanguage(viewArticle, article, proj);
                    window.markArticleRead(projectId, article, articleIndex);
                    window.grantDetailKeys([proj.key, article.key]);
                } else {
                    const articleName = window.escapeHtml(window.parseDynamicText(String(article.title || article.id || articleIndex), 'TOOLTIP'));
                    const reason = window.formatFetchErrorReason(fetchResult, '無法讀取文章內容，請稍後重試。');
                    const safeProjId = window.escapeJsSingleQuote(projectId);
                    const hashArg = targetHash ? `'${window.escapeJsSingleQuote(targetHash)}'` : 'null';
                    const retryBtnHtml = `<button type="button" class="btn sys-error-btn" onclick="window.openArticle('${safeProjId}', ${articleIndex}, true, ${restoreScrollTop || 0}, ${hashArg}, [], [], true)">${GLOBAL_SVGS.retry} 重新載入</button>`;
                    viewArticle.innerHTML = window.getSystemErrorHtml('Loading failed', `文章「${articleName}」載入失敗。<br>${reason}`, retryBtnHtml);
                    window.updateRouteState(projectId, article.id || articleIndex, targetHash);
                }
            }
            
            /// 建立操作指標
            const activeView = viewArticle || modalBody;

            // ✨ Step 1：自動封裝分頁區塊邊界，並校正預設 .tab-btn.active 顯示狀態
            window.initTabSections(activeView);

            // ✨ Step 2：若從歷史紀錄返回，覆蓋還原當時選中的 tab-btn
            if (isFromHistory && restoreActiveTabs && restoreActiveTabs.length > 0) {
                const allTabBtns = activeView.querySelectorAll('.tab-btn');
                restoreActiveTabs.forEach(idx => {
                    const targetBtn = allTabBtns[idx];
                    if (targetBtn && !targetBtn.classList.contains('active')) {
                        if (typeof targetBtn.onclick === 'function') {
                            targetBtn.onclick();
                        } else {
                            targetBtn.click();
                        }
                    }
                });
            }

            // ✨ Step 3：分頁狀態確定後，統一執行高度同步與防雷貼紙自動降級偵測（延後補測避開 200ms 過場動畫中途重排）
            window.syncTabPanelsHeight(activeView);
            window.syncSpoilerLayout(activeView);
            setTimeout(() => {
                if (navigation !== window._modalNavigation) return;
                window.syncTabPanelsHeight(activeView);
                window.syncSpoilerLayout(activeView);
            }, 240);
            activeView.querySelectorAll('details.md-details').forEach(detailsEl => {
                detailsEl.addEventListener('toggle', () => {
                    if (detailsEl.open) window.requestAnimationFrame(() => window.syncSpoilerLayout(detailsEl));
                });
            });

            // ==========================================
            // ✨ 啟動進度條引擎 (主進度條 & 直書獨立進度條)
            // ==========================================
            // ✨ 核心修復：閱讀進度條改為監聽真正的捲動容器 modalContainer
            const modalContainer = document.querySelector('.modal-content');
            const topBar = document.querySelector('.modal-top-bar');
            if (modalContainer && topBar) {
                window.initProgressBar(topBar, modalContainer, 'top', 'reading-progress-bar');
            }

            // 2. 綁定直書模式 (Vertical Wrapper) 專屬獨立進度條
            const verticalWrappers = activeView.querySelectorAll('.vertical-wrapper');
            verticalWrappers.forEach(wrapper => {
                const container = document.createElement('div');
                container.style.position = 'relative';
                container.style.margin = '1rem 0';
                container.style.borderRadius = '12px';
                container.style.overflow = 'hidden'; // 防突出
                
                wrapper.parentNode.insertBefore(container, wrapper);
                wrapper.style.margin = '0';
                container.appendChild(wrapper);

                // ✨ 呼叫中文直書專屬：自動段落縮排處理器
                window.applyIndentToVerticalWrapper(wrapper);

                // ✨ 直接呼叫引擎，一行搞定所有特效與事件綁定！
                window.initProgressBar(container, wrapper, 'vertical');
            });

            const flatSequence = window.getArticleSequence(projectId);
            const seqIndex = flatSequence.findIndex(item => item.idx === articleIndex);

            const generateNavBtn = (item, type) => {
                const isPrev = type === 'prev';
                const iconSvg = isPrev ? GLOBAL_SVGS.chevronLeft : GLOBAL_SVGS.chevronRight;
                const text = isPrev ? '上一篇' : '下一篇'; 
                
                if (!item) {
                    return { cardHtml: '', btnHtml: `<button class="capsule-btn ${type} disabled" disabled>${iconSvg}</button>` };
                }
                
                // ✨ 安全解析：TOOLTIP 不消耗特效額度，NAV_BTN 觸發獨立特效
                const plainTitle = window.stripHtml(window.parseDynamicText(item.art.title, 'TOOLTIP'));
                const tooltipText = plainTitle.replace(/"/g, '&quot;');
                const uiTitle = window.formatArticleTitleLanguage(window.parseDynamicText(item.art.title, 'NAV_BTN'), item.art, proj);
                
                const navProjAttr = window.escapeHtml(window.escapeJsSingleQuote(projectId));
                const navHref = window.escapeHtml(`?p=${encodeURIComponent(projectId)}&a=${encodeURIComponent(String(item.art.id ?? item.idx))}`);
                const cardHtml = `<a href="${navHref}" class="nav-card ${type}" onclick="if (window.isPlainLeftClick(event)) { event.preventDefault(); window.openArticle('${navProjAttr}', ${item.idx}); }"><div class="nav-label">${isPrev ? `${iconSvg}${text}` : `${text}${iconSvg}`}</div><div class="nav-title">${uiTitle}</div></a>`;
                
                const btnHtml = `<a href="${navHref}" class="capsule-btn ${type}" onclick="if (window.isPlainLeftClick(event)) { event.preventDefault(); window.openArticle('${navProjAttr}', ${item.idx}); }" data-tooltip="${tooltipText}" aria-label="${text}：${tooltipText}">${iconSvg}</a>`;
                
                return { cardHtml, btnHtml };
            };

            const prevData = seqIndex > 0 ? generateNavBtn(flatSequence[seqIndex - 1], 'prev') : generateNavBtn(null, 'prev');
            const nextData = seqIndex < flatSequence.length - 1 ? generateNavBtn(flatSequence[seqIndex + 1], 'next') : generateNavBtn(null, 'next');

            if (hasContent && (prevData.cardHtml || nextData.cardHtml)) {
                const navContainer = document.createElement('div');
                navContainer.className = 'article-nav-cards';
                navContainer.innerHTML = prevData.cardHtml + nextData.cardHtml;
                activeView.appendChild(navContainer);
            }

            if (hasContent && window.getEndMarkerHtml) {
                activeView.insertAdjacentHTML('beforeend', window.getEndMarkerHtml('is-article-marker'));
                window.syncEndMarkers?.(activeView);
            }

            activeView.querySelectorAll('img').forEach(img => {
                if (!img.getAttribute('onerror')) {
                    img.classList.add('is-loading');
                    img.setAttribute('loading', 'lazy'); 
                    img.setAttribute('onerror', 'window.handleImageError(this)');
                    img.addEventListener('load', function() { this.classList.remove('is-loading'); });
                    if (img.complete && img.naturalHeight === 0) window.handleImageError(img);
                }
            });

            // ✨ 改用捲近懶渲染（序列單張執行），避免視窗外多張圖表阻塞首屏
            window.observeLazyMermaidCharts(activeView, { scrollRoot: document.querySelector('.modal-content') });

            // ==========================================
            // ✨ 機密檔案解鎖監視引擎 (Secret Unlock Engine)
            // ==========================================
            const keys = activeView.querySelectorAll('[data-secret-key]');
            if (keys.length > 0) {
                const keyObserver = window.registerArticleObserver(new IntersectionObserver((entries) => {
                    if (navigation !== window._modalNavigation) return;
                    entries.forEach(entry => {
                        if (!entry.isIntersecting) return;
                        const keyEl = entry.target;
                        const secretId = keyEl.getAttribute('data-secret-key');
                        const isSilent = keyEl.getAttribute('data-silent') === 'true';
                        window.grantDetailKeys(isSilent ? `${secretId}|SILENT` : secretId);
                        keyEl.classList.add('is-key-triggered');
                        keyObserver.unobserve(keyEl);
                    });
                }, { threshold: 0.5 }));

                keys.forEach(k => {
                    const spec = window.parseKeySpec(k.getAttribute('data-secret-key'));
                    if (!spec) return;
                    const hasMissingKey = spec.storeKeys.some(key => !window.SysStorage.has('sys_unlocked_secrets', key));
                    if (hasMissingKey) {
                        keyObserver.observe(k);
                    } else {
                        k.classList.add('is-key-triggered');
                    }
                });
            }

            // ==========================================
            // ✨ 跨文章機密自動解碼引擎 (Auto-Decrypt for Global Secrets)
            // ==========================================
            const autoUnlockBlocks = activeView.querySelectorAll('.pending-auto-unlock');
            if (autoUnlockBlocks.length > 0) {
                const autoObserver = window.registerArticleObserver(new IntersectionObserver((entries) => {
                    if (navigation !== window._modalNavigation) return;
                    entries.forEach(entry => {
                        if (!entry.isIntersecting) return;
                        const block = entry.target;
                        const placeId = block.getAttribute('data-place-id');
                        if (placeId) window.SysStorage.add('sys_animated_secrets', placeId);
                        
                        const secretId = block.getAttribute('data-secret-id');
                        const targets = secretId ? document.querySelectorAll(`[data-secret-id="${window.escapeCssAttrValue(secretId)}"]`) : [block];
                        targets.forEach(b => {
                            b.classList.remove('is-locked', 'pending-auto-unlock');
                            b.classList.add('is-unlocked');
                        });
                        autoObserver.unobserve(block);
                    });
                }, { threshold: 0.15 }));

                autoUnlockBlocks.forEach(b => autoObserver.observe(b));
            }

            const firstH1 = activeView.querySelector('h1');
            if (firstH1) {
                const wrapper = document.createElement('div');
                wrapper.className = 'article-header-wrapper';
                wrapper.style.marginTop = (firstH1 === activeView.firstElementChild)? '0' : '0.8rem';

                firstH1.style.borderBottom = 'none';
                firstH1.style.paddingBottom = '0';
                firstH1.style.margin = '0';
                firstH1.parentNode.insertBefore(wrapper, firstH1);

                wrapper.appendChild(firstH1);
                const statsSpan = window.buildReadingMeterElement?.(article) || null;
                if (article.date || statsSpan) {
                    const metaRow = document.createElement('div');
                    metaRow.className = 'article-meta-row';
                    if (article.date) {
                        const dateSpan = document.createElement('span');
                        dateSpan.className = 'article-date';
                        dateSpan.innerText = article.date;
                        metaRow.appendChild(dateSpan);
                    }
                    if (statsSpan) {
                        metaRow.appendChild(statsSpan);
                    }
                    wrapper.appendChild(metaRow);
                }

                const rightGroup = document.createElement('div');
                rightGroup.className = 'header-right';
                const statusBadge = window.getStatusBadgeHtml(article, false);
                if (statusBadge) {
                    const tagContainer = document.createElement('div');
                    tagContainer.className = 'status-badge-container';
                    tagContainer.innerHTML = statusBadge;
                    rightGroup.appendChild(tagContainer);
                }

                // ✅ 【替換為這 2 行】：
                const articleSlug = article.id || articleIndex;
                const shareUrl = window.updateRouteState(projectId, articleSlug, targetHash);

                // ✨ 替換這兩行，將文章內的複製按鈕升級為無氣泡的響應式
                const shareBtn = document.createElement('button');
                shareBtn.className = 'share-link-btn responsive-share-btn';
                const shareBtnCfg = window.getShareButtonConfig();
                shareBtn.setAttribute('data-tooltip', shareBtnCfg.label);
                shareBtn.innerHTML = `${shareBtnCfg.icon} <span class="btn-text-hideable">${shareBtnCfg.label}</span>`;
                shareBtn.addEventListener('click', function() { window.handleCopy(this, shareUrl, { title: article.title, text: article.description }); });

                rightGroup.appendChild(shareBtn);
                wrapper.appendChild(rightGroup);

                if (wrapper.parentNode === activeView) {
                    const bodyStage = document.createElement('div');
                    bodyStage.className = 'article-body-stage';
                    let sibling = wrapper.nextSibling;
                    let endMarker = null;
                    while (sibling) {
                        const next = sibling.nextSibling;
                        if (sibling.nodeType === 1 && sibling.classList.contains('sys-end-marker')) {
                            endMarker = sibling;
                        } else {
                            bodyStage.appendChild(sibling);
                        }
                        sibling = next;
                    }
                    activeView.appendChild(bodyStage);
                    if (endMarker) {
                        activeView.appendChild(endMarker);
                        window.syncEndMarkers?.(activeView);
                    }
                }
            }

            const topLeft = document.getElementById('modal-top-left');
            
            // ✨ 動態抓取歷史堆疊中「上一篇（length - 2）」的文章標題，並透過 TOOLTIP 模式安全解析無痕機密文字
            let historyBtnHtml = '';
            if (window.historyStack && window.historyStack.length > 1) {
                const prevEntry = window.historyStack[window.historyStack.length - 2];
                const prevProj = window.siteProjects.find(p => p.id === prevEntry.projectId);
                const prevArt = prevProj && prevProj.articles ? prevProj.articles[prevEntry.articleIndex] : null;
                const prevTitle = prevArt 
                    ? window.stripHtml(window.parseDynamicText(prevArt.title, 'TOOLTIP')).replace(/"/g, '&quot;') 
                    : '跳轉前頁面';
                
                const prevHref = prevEntry && prevEntry.projectId
                    ? window.escapeHtml(`?p=${encodeURIComponent(prevEntry.projectId)}&a=${encodeURIComponent(String(prevArt?.id ?? prevEntry.articleIndex))}`)
                    : '#';
                historyBtnHtml = `<div class="capsule-divider"></div><a href="${prevHref}" class="capsule-btn history-btn" onclick="if (window.isPlainLeftClick(event)) { event.preventDefault(); window.goBackInHistory(); }" data-tooltip="返回：${prevTitle}" aria-label="返回：${prevTitle}">${GLOBAL_SVGS.historyBack}</a>`;
            }

            let sequenceHtml = (flatSequence.length > 1) ? `<div class="capsule-divider"></div>${prevData.btnHtml}<span class="capsule-progress">${seqIndex + 1} / ${flatSequence.length}</span>${nextData.btnHtml}` : '';

            // ✨ 新增：動態生成群組標籤 (Group Badge) 邏輯
            let groupHtml = '';
            if (article.group && proj.groups && proj.groups[article.group]) {
                const groupData = proj.groups[article.group];
                let colorIndex = 0;
                if (!groupData.color && groupData.highlight) {
                    for (const [gId, gData] of Object.entries(proj.groups)) {
                        if (!flatSequence.some(item => item.art.group === gId)) continue;
                        if (gId === article.group) break;
                        if (gData.highlight && !gData.color) colorIndex++;
                    }
                }
                const { themeClass, labelStyle } = window.resolveGroupStyle(groupData, colorIndex);
                const groupTitle = groupData.title || article.group;
                groupHtml = `<div class="article-group-label${themeClass}"${labelStyle}>${groupTitle}</div>`;
            }

            // ✨ 修改：將標籤與膠囊用 top-nav-stack 垂直疊加
            topLeft.innerHTML = `
                <div class="top-nav-stack">
                    ${groupHtml}
                    <div class="unified-nav-capsule">
                        <a href="${window.escapeHtml(`?p=${encodeURIComponent(projectId)}`)}" class="capsule-btn main-back" onclick="if (window.isPlainLeftClick(event)) { event.preventDefault(); window.openProjectIndex('${window.escapeHtml(window.escapeJsSingleQuote(projectId))}', true); }" data-tooltip="返回目錄">${GLOBAL_SVGS.arrowLeft}<span class="capsule-back-text">目錄</span></a>${sequenceHtml}${historyBtnHtml}
                    </div>
                </div>
            `;

            // ==========================================
            // ✨ 建立文章內文目錄漢堡選單 (導入共用引擎)
            // ==========================================
            window.buildHeadingTocMenu(activeView, '文章目錄', 'article-heading');

            window.initArticleGalleries(activeView);

            // ✅ 【將原本的 figure 迴圈內部重構為】：
            activeView.querySelectorAll('figure').forEach(figure => {
                const figcaption = figure.querySelector('figcaption');
                const img = figure.querySelector('img');
                const isGallery = figure.closest('.gallery') !== null;
                
                // 共用按鈕生成器
                const createZoomBtn = (isFloating) => {
                    const btn = document.createElement('button');
                    btn.className = isFloating ? 'zoom-btn floating' : 'zoom-btn';
                    btn.setAttribute('data-tooltip', '放大檢視');
                    btn.innerHTML = GLOBAL_SVGS.zoomIcon;
                    btn.onclick = (e) => { e.stopPropagation(); window.openLightbox(btn, e); };
                    return btn;
                };

                if (isGallery) {
                    if (figcaption) {
                        figure.style.cursor = 'pointer'; 
                        figure.addEventListener('click', () => figure.classList.toggle('hide-caption'));
                        if (img && !figcaption.querySelector('.zoom-btn')) {
                            figcaption.appendChild(createZoomBtn(false));
                        }
                    }
                } else {
                    figure.classList.add('standalone-figure'); 
                    if (img) {
                        img.style.cursor = 'pointer';
                        img.addEventListener('click', (e) => { e.stopPropagation(); window.openLightbox(img, e); });

                        if (!figure.querySelector('.zoom-btn')) {
                            const isFloating = !figcaption;
                            const zoomBtn = createZoomBtn(isFloating);
                            if (figcaption) {
                                figcaption.appendChild(zoomBtn);
                            } else {
                                figure.classList.add('no-caption');
                                figure.appendChild(zoomBtn);
                            }
                        }
                    }
                }
            });
        },
        () => {
            const modalContainer = document.querySelector('.modal-content');
            if (!modalContainer) return;
            
            const attachReadingProgress = (skipPrompt) => {
                window.initArticleReadingProgress?.(modalContainer, proj, article, {
                    navigation,
                    articleIndex,
                    skipPrompt,
                    sensitiveConfirmed: true,
                });
            };
            if (targetHash) {
                const success = window.executeAnchorScroll(targetHash, true);
                if (success) {
                    attachReadingProgress(true);
                    return;
                }
            }

            if (isFromHistory) {
                modalContainer.scrollTo({ top: restoreScrollTop, behavior: 'auto' }); 
                
                if (restoreInnerScrolls && restoreInnerScrolls.length > 0) {
                    // ✨ 加上微幅延遲，等待直書排版與 DOM 結構完全穩定後再還原位置
                    setTimeout(() => {
                        const wrappers = document.querySelectorAll('#view-article .vertical-wrapper');
                        wrappers.forEach((w, i) => {
                            if (restoreInnerScrolls[i]) {
                                w.scrollTo({ 
                                    top: restoreInnerScrolls[i].scrollTop, 
                                    left: restoreInnerScrolls[i].scrollLeft, 
                                    behavior: 'auto' 
                                });
                            }
                        });
                    }, 60);
                }
            } else {
                // ✨ 開啟新文章：主容器與直書容器全部強制歸零
                modalContainer.scrollTo({ top: 0, behavior: 'auto' });
                
                // 加上微幅延遲，確保新生成的 DOM 佈局完成後徹底拔除瀏覽器的自動記憶
                setTimeout(() => {
                    const wrappers = document.querySelectorAll('#view-article .vertical-wrapper');
                    wrappers.forEach(w => w.scrollTo({ top: 0, left: 0, behavior: 'auto' }));
                }, 10);
            }
            attachReadingProgress(Boolean(isFromHistory || targetHash));
        },
        animateTopBar,
        {
            isHeavyHint: isHeavyArticle,
            onReady: () => window.finishModalLoading(navigation)
        }
    ); 
};

// ==========================================
// ✨ 歷史紀錄與狀態控制
// ==========================================
window.goBackInHistory = function() {
    if (!window.historyStack || window.historyStack.length <= 1) return;
    window.historyStack.pop(); 
    const prev = window.historyStack[window.historyStack.length - 1]; 
    
    // ✨ 傳入 7 個參數：第 5 個給 null (無錨點)，第 6 個還原直書捲軸，第 7 個還原分頁按鈕狀態
    window.openArticle(prev.projectId, prev.articleIndex, true, prev.scrollTop || 0, null, prev.innerScrolls || [], prev.activeTabs || []); 
};

function closeModal() {
    window.beginModalNavigation();

    window.historyStack = []; 
    setInteractiveLayer(modalOverlay, false);
    
    // 關閉 Modal 時統一清理 Jump Toast 監聽與計時器，防止延遲誤跳出
    window.cleanupJumpToast?.(document.querySelector('.modal-content'));
    
    // ✨ 延遲解鎖，並在視窗完全隱形後，默默把捲軸推回頂部、清除快取！
    // 這樣下次開啟任何頁面時，絕對是從 0 乾淨開始，不會閃爍殘影。
    setTimeout(() => {
        // 延遲關閉期間可能已重新開啟視窗，不能解除新視窗的捲動鎖定。
        if (modalOverlay.classList.contains('active') || document.getElementById('sensitive-modal-overlay')) return;
        window.unlockScroll();
        const modalContainer = document.querySelector('.modal-content');
        if (modalContainer) modalContainer.scrollTo({ top: 0, behavior: 'auto' });
        window._indexScrollTopCache = 0;
        window._changelogScrollTopCache = 0;
    }, 300);

    window.history.replaceState(null, '', window.location.pathname);
    window.updatePageSeoMeta?.(null, null);
}

closeModalBtn.addEventListener('click', closeModal);
modalOverlay.addEventListener('click', (e) => { if (e.target === modalOverlay) closeModal(); });

modalOverlay.addEventListener('touchmove', (e) => { if (e.target === modalOverlay) e.preventDefault(); }, { passive: false });

const lightboxOverlayEl = document.getElementById('lightbox-modal');
if (lightboxOverlayEl) {
    lightboxOverlayEl.addEventListener('touchmove', (e) => {
        if (lightboxOverlayEl.classList.contains('is-active') && e.cancelable) {
            e.preventDefault();
        }
    }, { passive: false });
}

function show404Modal(title, message) {
    window.beginModalNavigation();
    const modalOverlay = document.getElementById('md-modal');
    const modalBody = window.setModalView('article');
    const modalTopLeft = document.getElementById('modal-top-left');

    const progressBar = document.getElementById('reading-progress-bar');
    if (progressBar) progressBar.style.display = 'none';

    if (modalTopLeft) modalTopLeft.innerHTML = `<span style="color: var(--muted); font-weight: 600; font-family: monospace; letter-spacing: 0.05em;">SYSTEM_ERROR</span>`;
    window.renderTocMenu?.([]);

    // ✨ 動態判斷：如果是 403 就顯示鎖頭，否則顯示驚嘆號
    const is403 = title.includes('403');
    const iconSvg = is403 
        ? GLOBAL_SVGS.errorLock.replace('<svg ', '<svg class="sys-error-icon" ') 
        : GLOBAL_SVGS.errorAlert.replace('<svg ', '<svg class="sys-error-icon" ');

    modalBody.innerHTML = `
        <div class="sys-error-layout">
            ${iconSvg}
            <h1>${title}</h1>
            <p class="sys-error-desc">${message}</p>
            <button class="btn sys-error-btn" onclick="closeModal()">
                ${GLOBAL_SVGS.arrowLeft} 返回首頁
            </button>
        </div>`;

    setInteractiveLayer(modalOverlay, true);
    window.lockScroll();

    // ✨ 403 畫面中的「管理員解鎖彩蛋」與「遠端鎖頭連動特效」
    const trigger = modalBody.querySelector('.secret-admin-trigger');
    if (trigger) {
        const lockIcon = modalBody.querySelector('.error-lock-icon');
        const shackle = modalBody.querySelector('.error-lock-shackle');

        // 當滑鼠移入「風川梓」時：大鎖頭亮起紅光並暴力彈開
        trigger.addEventListener('mouseenter', () => {
            if (lockIcon) {
                lockIcon.style.stroke = 'var(--error-color)';
                lockIcon.style.opacity = '1';
                lockIcon.style.filter = 'drop-shadow(0 0 15px var(--error-color))';
            }
            if (shackle) {
                shackle.style.transform = 'translateY(-10px) translateX(4px) rotate(15deg)';
            }
        });

        // 當滑鼠移出時：大鎖頭扣回原位並變回灰色
        trigger.addEventListener('mouseleave', () => {
            if (lockIcon) {
                lockIcon.style.stroke = 'var(--muted)';
                lockIcon.style.opacity = '0.5';
                lockIcon.style.filter = 'none';
            }
            if (shackle) {
                shackle.style.transform = 'none';
            }
        });

        // 點擊執行解鎖與無縫轉場 / 智慧降級退出與焦點定位
        trigger.addEventListener('click', () => {
            const urlParams = new URLSearchParams(window.location.search);
            const pParam = urlParams.get('p');
            const aParam = urlParams.get('a');
            const hashParam = window.location.hash || null;
            const { project, article, aIndex } = window.resolveRouteTarget(pParam, aParam);

            // 1. 啟動 System Override 並重刷首頁 UI
            document.body.classList.add('system-override-active');
            window.refreshUIAfterOverrideToggle();

            if (!project) {
                closeModal();
                return;
            }

            // ✨ 2. 檢查「專案層級」是否受金鑰鎖定 -> 強制退回【主頁】並定位閃爍卡片
            const projLocked = project.required_key && !window.isSecretUnlocked(project.required_key);
            if (projLocked) {
                closeModal(); // 關閉 403 Modal (約 300ms 後會自動執行 unlockScroll)
                const projLockMode = project.lock_mode || 'visible';
                
                if (projLockMode !== 'hidden') {
                    window.showAccessDeniedToast(project);

                    // ✨ 等待 350ms 讓 closeModal 完成捲軸解鎖後，平滑捲動對準該張上鎖卡片並觸發彈跳與紅框閃爍
                    setTimeout(() => {
                        const targetCard = document.querySelector(`.card[data-project-id="${window.escapeCssAttrValue(project.id)}"]`);
                        if (targetCard && targetCard.offsetWidth > 0) {
                            window.focusAndBumpCard(targetCard);
                            window.simulateHoverFlash(targetCard, 1500);
                        }
                    }, 350);
                }
                return;
            }

            // ✨ 3. 檢查「文章層級」是否受金鑰鎖定 -> 強制退回【專案目錄】並定位閃爍文章
            if (article) {
                const artLocked = article.required_key && !window.isSecretUnlocked(article.required_key);
                if (artLocked) {
                    const artLockMode = article.lock_mode || 'visible';
                    
                    if (artLockMode !== 'hidden') {
                        window.showAccessDeniedToast(article, '才能解鎖此文章');
                        window.lastReadArticleIndex = aIndex;
                        window._indexScrollTopCache = 0;
                        window.openProjectIndex(project.id, true);
                    } else {
                        // 若為 hidden 隱藏式文章，單純退回目錄頂端，不定位也不閃爍
                        window.openProjectIndex(project.id, false);
                    }
                    return;
                }
            }

            // 4. 若皆無金鑰鎖定（純 is_hidden 解封），預先檢查目標的版本需求後正常開啟
            if (!window.ensureMinSysVersion(project, article)) return;

            // 放行進入目標專案或文章
            window.handleAppRouting(pParam, aParam, hashParam);
        });
    }
}

