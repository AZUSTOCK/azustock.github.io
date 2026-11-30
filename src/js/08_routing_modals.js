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
        window.toggleLoading(false);
    }
    if (document.body.style.cursor === 'wait') document.body.style.cursor = '';
    window._cancelModalTransition?.();
    window.clearArticleObservers();
    return navigation;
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
window.updateRouteState = function(projectId, articleId = null, targetHash = null) {
    const cleanPath = window.getCleanBasePath();
    
    // ✨ 修改：加入 !== null 的嚴格判斷，防止 articleId 為 0 時失效
    const spaUrl = articleId !== null 
        ? `${window.location.origin}${cleanPath}?p=${projectId}&a=${articleId}${targetHash || ''}`
        : `${window.location.origin}${cleanPath}?p=${projectId}`;
        
    const shareUrl = articleId !== null
        ? `${window.location.origin}${cleanPath}api/${projectId}/${articleId}/index.html`
        : `${window.location.origin}${cleanPath}api/${projectId}/index.html`;

    window.history.replaceState({ path: spaUrl }, '', spaUrl);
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
    event.preventDefault(); 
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
    const headings = rootEl ? rootEl.querySelectorAll('h1, h2, h3') : [];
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

// ✨ 文章標題列分享按鈕動態自適應（單行優先：1.單行完整文字 → 2.單行純圖示 → 3.雙行完整文字 → 4.雙行純圖示）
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
            const leftGroup = wrapper.querySelector('.header-left');
            const rightGroup = wrapper.querySelector('.header-right');
            if (!leftGroup || !rightGroup) return;

            const wStyle = getComputedStyle(wrapper);
            const innerW = wrapper.clientWidth
                - parseFloat(wStyle.paddingLeft || 0)
                - parseFloat(wStyle.paddingRight || 0);
            const rowGap = parseFloat(wStyle.columnGap || wStyle.gap || 0) || 8;

            rightGroup.classList.remove('is-icon-only');
            const leftNaturalW = _measureChildrenWidth(leftGroup);
            const fullRightW = _measureChildrenWidth(rightGroup);
            if (!_isOnLowerLine(rightGroup, leftGroup) && (leftNaturalW + rowGap + fullRightW <= innerW - 2)) return;

            rightGroup.classList.add('is-icon-only');
            const iconRightW = _measureChildrenWidth(rightGroup);
            if (!_isOnLowerLine(rightGroup, leftGroup) && (leftNaturalW + rowGap + iconRightW <= innerW - 2)) return;

            rightGroup.classList.remove('is-icon-only');
            if (_measureChildrenWidth(rightGroup) > innerW - 4) {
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
    window.modalBodyObserver = new ResizeObserver(() => {
        window.syncModalHeaderLayouts();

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

function switchModalContent(updateDOMCallback, afterUpdateCallback = null, animateTopBar = true) {
    window._cancelModalTransition?.();
    const isModalOpen = modalOverlay.classList.contains('active');
    const topLeft = document.getElementById('modal-top-left');
    const modalContainer = document.querySelector('.modal-content');
    const syncBodyTransformOrigin = () => {
        if (!modalBody || !modalContainer) return;
        const originY = Math.max(0, Math.round(modalContainer.scrollTop + modalContainer.clientHeight * 0.35));
        modalBody.style.transformOrigin = `50% ${originY}px`;
    };
    
    
    if (window.indexScrollHandler) {
        // ✨ 核心修復 1：改為從 modalContainer 移除捲動監聽，徹底消滅殘影！
        if (modalContainer) modalContainer.removeEventListener('scroll', window.indexScrollHandler);
        window.indexScrollHandler = null;
    }
    const jumpToast = document.getElementById('new-jump-toast');
    if (jumpToast) jumpToast.classList.remove('is-visible');

    if (isModalOpen) {
        syncBodyTransformOrigin();
        modalBody.classList.add('content-fade-out');
        if (animateTopBar && topLeft) {
            topLeft.classList.add('content-fade-out');
        }
        
        const timer = setTimeout(() => {
            window._cancelModalTransition = null;
            modalContainer.style.transition = 'none'; 
            modalContainer.style.height = ''; 
            
            // 執行 DOM 替換
            updateDOMCallback();
            
            // ✨ DOM 替換完畢後，先依寬度校正目錄按鈕，再更新 TopBar 高度變數！
            window.syncModalHeaderLayouts();
            
            if (afterUpdateCallback) afterUpdateCallback();
            syncBodyTransformOrigin();

            void modalContainer.offsetHeight; 
            
            modalBody.classList.remove('content-fade-out'); 
            if (animateTopBar && topLeft) {
                topLeft.classList.remove('content-fade-out');
            }
            
            requestAnimationFrame(() => {
                window.syncModalHeaderLayouts();
            });
            setTimeout(() => { 
                modalContainer.style.transition = ''; 
            }, 50);
        }, 120);
        window._cancelModalTransition = () => {
            clearTimeout(timer);
            window._cancelModalTransition = null;
            modalBody.classList.remove('content-fade-out');
            if (topLeft) topLeft.classList.remove('content-fade-out');
        };
    } else {
        updateDOMCallback();
        window.syncModalHeaderLayouts(); // ✨ 第一次開啟也要更新
        if (afterUpdateCallback) afterUpdateCallback();
        syncBodyTransformOrigin();
        
        modalBody.classList.remove('content-fade-out');
        if (topLeft) topLeft.classList.remove('content-fade-out');
        
        if (window.adjustModalViewports) window.adjustModalViewports();
        requestAnimationFrame(() => {
            window.syncModalHeaderLayouts();
        });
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

    switchModalContent(
        () => {
            const modalContainer = document.querySelector('.modal-content');

            let currentSort = sessionStorage.getItem(`sort_${projectId}`) || proj.default_sort || 'desc';
            sessionStorage.setItem(`sort_${projectId}`, currentSort);

            // ✨ 計算可見文章數
            const visibleCount = window.getVisibleArticleCount(proj);

            const shareUrl = window.updateRouteState(projectId);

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
                        <button class="share-link-btn responsive-share-btn" id="index-share-btn" style="margin: 0;" data-tooltip="複製連結">
                            ${GLOBAL_SVGS.link}
                            <span class="btn-text-hideable">複製連結</span>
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
                shareBtn.addEventListener('click', function() { window.handleCopy(this, shareUrl); });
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

                    // ✨ 補上 window. 前綴
                    let onClickAttr = artLocked 
                        ? `onclick="event.preventDefault(); window.showSystemToast('>_ ACCESS_DENIED', '存取被拒', '${lockPrompt} 才能解鎖', 4000, 'error');"` 
                        : `onclick="event.preventDefault(); window.openArticle('${projectId}',${idx})"`;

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
                                <a href="#" ${onClickAttr} class="article-link">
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
        }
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
        ? await window.safeFetchWithGuard(requestUrl, { isJson: true })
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
    if (/\bmermaid\b/i.test(markdownContent)) {
        await window.getMermaidStyles();
        if (navigation !== window._modalNavigation) return;
    }

    // ✨ 智慧判斷：如果彈窗是開著的... (這行以下維持原樣)
    // 代表這是「文章切換文章」，我們就把頂部列的動畫關掉！
    const isCurrentlyArticle = document.querySelector('#modal-top-left .unified-nav-capsule') !== null;
    const animateTopBar = !(modalOverlay.classList.contains('active') && isCurrentlyArticle);

    switchModalContent(
        () => {
            setInteractiveLayer(modalOverlay, true);
            window.lockScroll();
            window._lastMarkdownHeadings = [];
            
            const viewIndex = document.getElementById('view-index');
            const viewArticle = document.getElementById('view-article');

            // ✨ 隱藏目錄，顯示並注入文章
            if (viewIndex) viewIndex.style.display = 'none';
            if (viewArticle) {
                viewArticle.style.display = 'block';
                // ✨ 賦予目前渲染環境的專屬 ID，供解鎖特效記憶使用
                window._currentRenderPlace = projectId + '_' + articleIndex;
                // ✨ 核心修復：清除空行上的不換行空白 (\u00A0)，防止 <div class="tab-panel"> 吞掉內部的 :::lang 語法！
                if (hasContent) {
                    const cleanMarkdown = markdownContent.replace(/^[ \t\u00A0]+$/gm, '');
                    viewArticle.innerHTML = marked.parse(cleanMarkdown);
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

            // ✨ Step 3：分頁狀態確定後，統一執行高度同步與防雷貼紙自動降級偵測
            window.syncTabPanelsHeight(activeView);
            window.syncSpoilerLayout(activeView);
            setTimeout(() => {
                window.syncTabPanelsHeight(activeView);
                window.syncSpoilerLayout(activeView);
            }, 60);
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
                
                const cardHtml = `<a href="javascript:void(0)" class="nav-card ${type}" onclick="window.openArticle('${projectId}', ${item.idx})"><div class="nav-label">${isPrev ? `${iconSvg}${text}` : `${text}${iconSvg}`}</div><div class="nav-title">${uiTitle}</div></a>`;
                
                const btnHtml = `<button class="capsule-btn ${type}" onclick="window.openArticle('${projectId}', ${item.idx})" data-tooltip="${tooltipText}">${iconSvg}</button>`;
                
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

            // ✨ 呼叫全域 Mermaid 渲染引擎 (取代原本 30 幾行的 renderMermaid 函數)
            window.renderAllMermaidCharts(activeView);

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
                        const targets = secretId ? document.querySelectorAll(`[data-secret-id="${secretId}"]`) : [block];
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

                const leftGroup = document.createElement('div');
                leftGroup.className = 'header-left';
                leftGroup.appendChild(firstH1);
                if (article.date) {
                    const dateSpan = document.createElement('div');
                    dateSpan.className = 'article-date';
                    dateSpan.innerText = article.date;
                    leftGroup.appendChild(dateSpan);
                }
                wrapper.appendChild(leftGroup);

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
                shareBtn.setAttribute('data-tooltip', '複製連結');
                shareBtn.innerHTML = `${GLOBAL_SVGS.link} <span class="btn-text-hideable">複製連結</span>`;
                shareBtn.addEventListener('click', function() { window.handleCopy(this, shareUrl); });

                rightGroup.appendChild(shareBtn);
                wrapper.appendChild(rightGroup);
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
                
                historyBtnHtml = `<div class="capsule-divider"></div><button class="capsule-btn history-btn" onclick="window.goBackInHistory()" data-tooltip="返回：${prevTitle}">${GLOBAL_SVGS.historyBack}</button>`;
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
                        <button class="capsule-btn main-back" onclick="window.openProjectIndex('${projectId}', true)" data-tooltip="返回目錄">${GLOBAL_SVGS.arrowLeft}<span class="capsule-back-text">目錄</span></button>${sequenceHtml}${historyBtnHtml}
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
            
            if (targetHash) {
                const success = window.executeAnchorScroll(targetHash, true);
                if (success) return; 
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
        },
        animateTopBar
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
    
    // ✨ 關閉 Modal 時，精準拔除 Jump Toast 捲動監聽器，防止 Memory Leak
    if (window.indexScrollHandler) {
        const modalContainer = document.querySelector('.modal-content');
        if (modalContainer) modalContainer.removeEventListener('scroll', window.indexScrollHandler);
        window.indexScrollHandler = null;
    }
    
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

    const jumpToast = document.getElementById('new-jump-toast');
    if (jumpToast) jumpToast.classList.remove('is-visible');

    window.history.replaceState(null, '', window.location.pathname);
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
                        const targetCard = document.querySelector(`.card[data-project-id="${project.id}"]`);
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
        const fetchResult = await window.safeFetchWithGuard(`${fetchUrl}?v=${encodeURIComponent(version)}`, { isJson: false });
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
                const btn = document.querySelector(`#bilingual-switcher .lang-btn[data-lang="${activeLang}"]`);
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
            let badgeHTML = logData ? `<span class="status-badge title-badge" data-status="${activeStatus}">${logData.status}</span>` : '';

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
                const safeId = window.escapeJsSingleQuote(item.id);
                const safeVer = String(item.version || item.id).replace(/"/g, '&quot;');
                return `<button class="capsule-btn ${type}" onclick="window.renderChangelogDetail('${safeId}')" data-tooltip="${label}：${safeVer}">${iconSvg}</button>`;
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

            modalTopLeft.innerHTML = `
                <div class="changelog-header-row">
                    <div class="top-nav-stack">
                        ${groupHtml}
                        <div class="unified-nav-capsule">
                            <button class="capsule-btn main-back" onclick="window.renderChangelogIndex(true)" data-tooltip="返回清單">${GLOBAL_SVGS.arrowLeft}<span class="capsule-back-text">清單</span></button>${sequenceHtml}
                        </div>
                    </div>
                    <div class="changelog-meta">
                        <span class="changelog-version">${logData ? logData.version : ''}</span>
                        ${badgeHTML}
                        <span class="changelog-date">${logData ? logData.date : ''}</span>
                    </div>
                </div>
            `;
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
                            const safeId = window.escapeJsSingleQuote(log.id);
                            const liClass = isHighlightGroup ? `article-li is-highlight changelog-list-item${themeClass}` : `article-li is-highlight changelog-list-item`;
                            return `
                                <li id="changelog-item-${log.id}" class="${liClass}" data-status="${activeStatus}"${customStyle}>
                                    <a href="javascript:void(0)" class="article-link" onclick="window.renderChangelogDetail('${safeId}')" >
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
        if (logContent === null) {
            const detailNav = window.beginModalNavigation();
            const baseFetchUrl = targetLog.content_path || `./api/_changelogs/${encodeURIComponent(targetLog.id)}.json`;
            const fetchUrl = forceRetry ? window.withRetryParam(baseFetchUrl) : baseFetchUrl;
            chunkResult = await window.safeFetchWithGuard(fetchUrl, { isJson: true });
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
                    const labelHtml = isPrev
                        ? `${GLOBAL_SVGS.chevronLeft} 較新版本`
                        : `較舊版本 ${GLOBAL_SVGS.chevronRight}`;
                    const descText = item.description ? ` - ${item.description}` : '';
                    return `<a href="javascript:void(0)" class="nav-card ${type}" onclick="window.renderChangelogDetail('${safeId}')"><span class="nav-label">${labelHtml}</span><span class="nav-title">${item.version}${descText}</span></a>`;
                };

                const navCardsHtml = (prevLog || nextLog)
                    ? `<div class="article-nav-cards">${makeNavCard(prevLog, 'prev')}${makeNavCard(nextLog, 'next')}</div>`
                    : '';

                const safeLogId = window.escapeJsSingleQuote(targetLog.id);
                const logRetryBtn = `<button type="button" class="btn sys-error-btn" onclick="window.renderChangelogDetail('${safeLogId}', true)">${GLOBAL_SVGS.retry} 重新載入</button>`;
                const renderedBody = contentLoadError
                    ? window.getSystemErrorHtml('Loading failed', `無法讀取該版本的更新記錄。<br>${window.formatFetchErrorReason(chunkResult)}`, logRetryBtn)
                    : `<div class="markdown-body" style="margin-top: -0.5rem;">${marked.parse(logContent || '')}</div>`;
                const endMarkerHtml = (!contentLoadError && window.getEndMarkerHtml)
                    ? window.getEndMarkerHtml('is-article-marker')
                    : '';
                modalBody.innerHTML = `${renderedBody}${navCardsHtml}${endMarkerHtml}`;

                window.buildHeadingTocMenu(contentLoadError ? null : modalBody.querySelector('.markdown-body'), '本頁目錄', 'changelog-heading');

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
            animateTopBar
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
                <button id="sys-memory-back" class="pdf-action-btn secondary">返回系統維護</button>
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
    $('#sys-memory-back').onclick = () => window.showSystemReloadModal();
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

window.showSystemReloadModal = function() {
    const refreshIcon = GLOBAL_SVGS.refreshLg;
    const trashIcon = GLOBAL_SVGS.trashLg;

    // 套用與 PDF 彈窗 100% 相同的 HTML 結構 (pdf-action-sheet, pdf-action-btn)
    const { overlay, close } = openActionSheet(`
        <div class="pdf-action-sheet sys-memory-sheet">
            <div class="pdf-drag-handle"></div>
            <div class="pdf-sheet-title" style="color: var(--accent); font-family: monospace;">&gt;_ 系統維護控制台</div>
            <div class="pdf-sheet-subtitle">SYSTEM MAINTENANCE CONSOLE</div>
            <div class="pdf-btn-group">
                <button id="sys-btn-soft-reload" class="pdf-action-btn primary">
                    <span style="width: 20px; height: 20px; display: inline-flex; align-items: center;">${refreshIcon}</span>重新整理系統 (SOFT_RELOAD)
                </button>
                <button id="sys-btn-export-memory" class="pdf-action-btn secondary">
                    匯出系統記憶 (EXPORT_MEMORY)
                </button>
                <button id="sys-btn-import-memory" class="pdf-action-btn secondary">
                    匯入系統記憶 (IMPORT_MEMORY)
                </button>
                <button id="sys-btn-format-memory" class="pdf-action-btn secondary" style="color: var(--error-color); border-color: var(--error-shadow); background: var(--card);">
                    <span style="width: 20px; height: 20px; display: inline-flex; align-items: center;">${trashIcon}</span>重置系統記憶 (FORMAT_MEMORY)
                </button>
                <button id="sys-modal-close" class="pdf-action-btn cancel">取消</button>
            </div>
        </div>
    `);

    // 綁定維護操作
    overlay.querySelector('#sys-btn-soft-reload').onclick = (e) => {
        e.stopPropagation();
        if (typeof window.triggerHaptic === 'function') window.triggerHaptic('selection');
        close();
        setTimeout(() => window.location.reload(), 300);
    };

    overlay.querySelector('#sys-btn-export-memory').onclick = () => window.showSystemMemoryModal('export');
    overlay.querySelector('#sys-btn-import-memory').onclick = () => window.showSystemMemoryModal('import');

    overlay.querySelector('#sys-btn-format-memory').onclick = (e) => {
        e.stopPropagation();
        window.triggerHaptic('warning');
        window.showSystemFormatMemoryModal();
    };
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
                <label><input type="checkbox" id="sys-format-backup" checked>重置前先下載完整備份（含永久同意紀錄）</label>
                <label><input type="checkbox" id="sys-format-ack">我已了解，確定要清除系統記憶。</label>
                <p id="sys-format-status" class="sys-memory-status" role="status" aria-live="polite"></p>
            </div>
            <div class="pdf-btn-group">
                <button id="sys-format-confirm" class="pdf-action-btn secondary" style="color: var(--error-color); border-color: var(--error-shadow);" disabled>確認重置 (FORMAT_MEMORY)</button>
                <button id="sys-format-back" class="pdf-action-btn secondary">返回系統維護</button>
                <button class="pdf-action-btn cancel">取消</button>
            </div>
        </div>
    `);
    const ack = overlay.querySelector('#sys-format-ack');
    const backup = overlay.querySelector('#sys-format-backup');
    const confirmBtn = overlay.querySelector('#sys-format-confirm');
    const status = overlay.querySelector('#sys-format-status');
    const reportError = message => { status.textContent = message; status.classList.add('is-error'); };
    overlay.querySelector('#sys-format-back').onclick = () => window.showSystemReloadModal();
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

            // ✨ 徹底清除所有由系統寫入的權限與快取紀錄
            window.SysStorage.removeLocalSet('sys_unlocked_secrets');
            window.SysStorage.removeLocalSet('sys_animated_secrets');
            localStorage.removeItem('sys_data_versions');
            window.SysStorage.removeLocalSet('sys_agreed_sensitive'); // ✨ 新增：清除永久同意的敏感內容紀錄
            window.SysStorage.removeLocalSet('sys_read_articles');
            window.SysStorage.removeLocalSet('sys_clicked_kotoba');
            
            sessionStorage.clear();
            window.SysStorage.clearCache();
            window._agreedSensitiveTypes?.clear();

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

