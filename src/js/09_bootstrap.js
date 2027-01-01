/* ========================================================================== */
/* 9. 全域事件監聽與啟動入口 (Global Listeners & Bootstrap)                            */
/* ========================================================================== */

window.addEventListener('storage', event => {
    const storage = event.storageArea;
    if (storage !== localStorage && storage !== sessionStorage) return;
    const prefix = window.SysStorage._prefix;
    const key = event.key?.startsWith(prefix) ? event.key.slice(prefix.length).split(':', 1)[0] : event.key;
    window.SysStorage.invalidate(key, storage);
    if (storage === localStorage && window.isKotobaActive && (key === null || key === 'sys_clicked_kotoba')) {
        window.updateFilterToast?.();
    }
    if (storage === localStorage && (key === null || key === 'sys_unlocked_secrets' || key === 'sys_read_articles')) {
        window.scheduleListingRefresh();
    }
    if (storage === localStorage && (event.key === null || event.key === (window.AzuNotifications?.STORAGE_KEY || 'azu_notif_seen_v1'))) {
        window.syncNotificationsFromStorage?.();
    }
});

// === 2. 返回頂部 (Back to Top) 邏輯 ===
const bttBtn = document.getElementById('back-to-top');
const handleMainScroll = () => {
    if (bttBtn) {
        const currentY = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
        bttBtn.classList.toggle('visible', currentY > 300);
    }
};
window.addEventListener('scroll', handleMainScroll, { passive: true });
document.body.addEventListener('scroll', handleMainScroll, { passive: true });

if (bttBtn) {
    bttBtn.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        document.body.scrollTo({ top: 0, behavior: 'smooth' });
    });
}

// ==========================================
// ✨ 全域鍵盤快捷鍵引擎 (Unified Keyboard Engine)
// ==========================================
document.addEventListener('keydown', (e) => {
    // ✨ 絕對防護：當敏感內容警告窗或 PDF 操作選單開啟時，阻斷所有的方向鍵與背景操作！
    const sensitiveModal = document.getElementById('sensitive-modal-overlay');
    const pdfActionModal = document.querySelector('#pdf-action-modal:not([data-closing])');

    if (sensitiveModal || pdfActionModal) {
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(e.key)) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }
        if (e.key === 'Escape') {
            if (pdfActionModal) {
                const closeBtn = pdfActionModal.querySelector('.cancel');
                if (closeBtn) closeBtn.click();
                e.preventDefault();
            }
            return; // 放行 ESC 給敏感警告窗，並阻斷其他按鍵穿透
        }
    }

    // ✨ 宣告必要狀態變數
    const lightboxModal = document.getElementById('lightbox-modal');
    const isLightboxOpen = lightboxModal && lightboxModal.classList.contains('is-active');
    
    const modalOverlay = document.getElementById('md-modal');
    const isArticleOpen = modalOverlay && modalOverlay.classList.contains('active');

    // --- 🎬 第 0 層：自製影片全螢幕 (最最高優先權) ---
    const fullscreenVideo = document.querySelector('video.is-web-fullscreen');
    if (fullscreenVideo) {
        if (e.key === 'Escape') {
            window.toggleWebFullscreen(fullscreenVideo); // 退出影片全螢幕
            e.preventDefault();
        }
        return; 
    }

    // ==========================================
    // ✨ 全域通用快捷鍵 (Global Shortcuts)
    // ==========================================
    // 按 [M] 鍵：一鍵切換深淺色主題 (確保沒有在輸入文字時觸發)
    if (e.key.toLowerCase() === 'm' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
        const themeBtn = document.getElementById('theme-toggle');
        if (themeBtn) themeBtn.click();
    }

    // ✨ 新增：按 [T] 鍵：一鍵切換全站字體大小
    if (e.key.toLowerCase() === 't' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
        window.toggleTextScale();
    }

    // --- 🥊 第一層：Lightbox 大圖預覽 ---
    if (isLightboxOpen) {
        if (e.key === 'Escape') {
            const toolbox = document.getElementById('lightbox-toolbox');
            const state = window.lightboxState;
            if (toolbox && toolbox.classList.contains('is-open')) {
                toolbox.classList.remove('is-open');
                syncLightboxToolboxInteraction();
                document.querySelector('.toolbox-toggle-btn')?.classList.remove('is-active');
            } else if (state.zoom !== 1) {
                window.lightboxAction('reset');      
            } else {
                window.closeLightbox();              
            }
            e.preventDefault();
        }
        if (e.key === 'ArrowLeft') { window.navigateLightbox(-1); e.preventDefault(); }
        if (e.key === 'ArrowRight') { window.navigateLightbox(1); e.preventDefault(); }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.preventDefault();
        return; // 終止事件，絕不把按鍵傳給底下的文章 Modal
    }

    // --- 📖 第二層：文章 Modal 閱讀模式 ---
    if (isArticleOpen) {
        const tocDropdown = document.querySelector('.toc-dropdown');
        const tocBtn = document.querySelector('.toc-toggle-btn');

        if (e.key === 'Escape') {
            // ✨ 智慧關閉：依序先關右上目錄、再關左側頁籤選單，最後才關閉整篇文章
            if (tocDropdown && tocDropdown.classList.contains('active') && tocBtn) {
                tocBtn.click();
            } else if (typeof window._activeTabPickerClose === 'function') {
                window._activeTabPickerClose(true);
            } else {
                closeModal();
            }
            e.preventDefault();
        }
        
        // ✨ 嚴格判定：必須是「文章內文 (view-article)」顯示中，才允許左右鍵跳轉！
        const viewArticle = document.getElementById('view-article');
        if (viewArticle && viewArticle.style.display !== 'none') {
            if (e.key === 'ArrowLeft') {
                const prevBtn = document.querySelector('#modal-top-left .unified-nav-capsule .capsule-btn.prev:not(:disabled)');
                if (prevBtn) { prevBtn.click(); e.preventDefault(); }
            }
            if (e.key === 'ArrowRight') {
                const nextBtn = document.querySelector('#modal-top-left .unified-nav-capsule .capsule-btn.next:not(:disabled)');
                if (nextBtn) { nextBtn.click(); e.preventDefault(); }
            }
        }
    } else {
        // --- 🏠 第三層：首頁全螢幕選單 ---
        if (e.key === 'Escape') {
            const fullscreenMenu = document.getElementById('fullscreen-menu');
            const menuToggle = document.getElementById('menu-toggle');
            if (fullscreenMenu && fullscreenMenu.classList.contains('active') && menuToggle) {
                menuToggle.click();
                e.preventDefault();
            }
        }
    }
});

// ==========================================
// ✨ 網址列動態監聽引擎 (支援直接改網址、按上下頁、改 Hash)
// ==========================================
window.addEventListener('popstate', () => {
    const urlParams = new URLSearchParams(window.location.search);
    const pParam = urlParams.get('p');
    const aParam = urlParams.get('a');
    const hashParam = window.location.hash || null;

    const modalOverlay = document.getElementById('md-modal');
    const isArticleOpen = modalOverlay && modalOverlay.classList.contains('active');

    if (window.handleSystemModalRouting?.(urlParams)) {
        return;
    }
    if (pParam) {
        // 如果網址帶有專案參數，直接驅動路由與文章開啟器
        window.handleAppRouting(pParam, aParam, hashParam);
    } else if (isArticleOpen) {
        // 如果網址的專案參數被清空，但 Modal 還開著，就自動關閉 Modal
        closeModal();
    }
});

window.addEventListener('hashchange', () => {
    const hash = window.location.hash;
    if (hash) {
        const modalOverlay = document.getElementById('md-modal');
        if (modalOverlay && modalOverlay.classList.contains('active')) {
            setTimeout(() => {
                window.executeAnchorScroll(hash, true);
            }, 10);
        }
    }
});

// ==========================================
// ✨ 全域事件監聽：X光透視互動 (點擊切換)
// ==========================================
document.addEventListener('click', (e) => {
    // ✨ 絕對防護 1：如果點擊的是防雷貼紙，直接退出，絕對不准切換高光！
    if (e.target.closest('.spoiler-text')) return;

    // ✨ 絕對防護 2：如果點擊的是圖片、畫廊、放大鏡、影音或 PDF，直接退出，防止點擊穿透！
    if (e.target.closest('figure, img, .zoom-btn, .media-container-wrapper, .pdf-container, .code-block-wrapper')) return;

    // 找出點擊的對象是不是我們的高光文字
    const xrayTarget = e.target.closest('.md-highlight-text');
    
    // 先把「其他」已經開啟透視的高光文字關閉
    document.querySelectorAll('.md-highlight-text.is-xray-active').forEach(el => {
        if (el !== xrayTarget) {
            el.classList.remove('is-xray-active');
        }
    });

    // 如果點擊的是高光文字，就切換它的透視狀態
    if (xrayTarget) {
        xrayTarget.classList.toggle('is-xray-active');
    }
});


// ==========================================
// ✨ 全域網路狀態監聽引擎 (Network Status Monitor)
// ==========================================
let _wasNetworkOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

window.addEventListener('online', () => {
    // iOS/行動端 PWA 從外部 PDF 檢視器或背景切回時，系統常會先觸發背景 offline 再補發 online。
    // 若頁面已完成初始化或正在閱讀文章／彈窗，絕不自動重整，僅提示連線恢復。
    if (!_wasNetworkOffline) return;
    _wasNetworkOffline = false;
    const hasLoadedSite = Array.isArray(window.siteProjects) && window.siteProjects.length > 0;
    const modalOpen = Boolean(document.getElementById('md-modal')?.classList.contains('active'));
    if (hasLoadedSite || modalOpen) {
        console.log("[SYS_NET] 網路連線已恢復（保留目前閱讀狀態，不觸發重整）。");
        window.showSystemToast?.(
            '>_ SYSTEM_ONLINE',
            '網路連線已恢復',
            '已保留您目前的閱讀進度。',
            4000,
            'success'
        );
        return;
    }
    console.log("[SYS_NET] 網路連線已恢復，重新載入初始資料...");
    window.location.reload();
});

window.addEventListener('offline', () => {
    // 頁面處於背景（例如 PWA 開啟外部 PDF 檢視器）時忽略系統休眠造成的假性斷線。
    if (document.hidden) return;
    _wasNetworkOffline = true;
    console.warn("[SYS_NET] 網路連線已中斷！");
    
    // 如果系統有載入畫面的遮罩卡著，強制關閉它
    if (window.hideSystemRebootScreen) {
        window.hideSystemRebootScreen(false);
    }

    // ✨ 呼叫共用引擎：顯示網路斷線提示
    window.showSystemToast(
        '>_ SYSTEM_OFFLINE', 
        '網路連線中斷', 
        '請檢查您的網路設定，連線恢復後可繼續瀏覽。', 
        12000, 
        'error'
    );
});

// ==========================================
// ✨ 統一視窗 Resize 節流處理器（取代原先 5 處分散監聽）
// ==========================================
let _unifiedResizeFrame = null;
window.addEventListener('resize', () => {
    if (_unifiedResizeFrame !== null) return;
    _unifiedResizeFrame = window.requestAnimationFrame(() => {
        _unifiedResizeFrame = null;
        window.adjustModalViewports?.();
        window._checkMobileLayout?.();
        window.syncCardMetaLayout?.();
        window.syncSocialIconsLayout?.();
        window.syncEndMarkers?.(document);
        if (modalOverlay?.classList.contains('active')) {
            window.syncModalHeaderLayouts?.();
        }

        const viewArticle = document.getElementById('view-article');
        if (viewArticle && viewArticle.style.display !== 'none') {
            window.syncTabPanelsHeight?.(viewArticle);
            window.syncSpoilerLayout?.(viewArticle);
        }

        const lightboxModal = document.getElementById('lightbox-modal');
        const lightboxImg = document.getElementById('lightbox-img');
        if (lightboxModal?.classList.contains('is-active') && lightboxImg) {
            const naturalWidth = lightboxImg.naturalWidth;
            const displayWidth = lightboxImg.clientWidth;
            if (displayWidth > 0 && naturalWidth > 0) {
                window.lightboxState.maxZoom = (naturalWidth / displayWidth) * 1.5;
            }
        }
    });
});

window.addEventListener('orientationchange', window.handleOrientationChange);
if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', window.adjustModalViewports);
}

// ==========================================
// ✨ 統一啟動入口 (Single DOMContentLoaded Bootstrap)
// ==========================================
function _azuBridgeCookieDomain() {
    const host = (window.location && window.location.hostname || '').toLowerCase();
    return (host === 'azustock.com' || host.endsWith('.azustock.com')) ? '; domain=.azustock.com' : '';
}
function _azuReadCookie(name) {
    try {
        const prefix = name + '=';
        const parts = (document.cookie || '').split(';');
        for (let i = 0; i < parts.length; i++) {
            const item = parts[i].trim();
            if (item.startsWith(prefix)) return decodeURIComponent(item.slice(prefix.length));
        }
    } catch (e) {}
    return null;
}
function _azuWriteCookie(name, value) {
    try {
        const sec = window.location && window.location.protocol === 'https:' ? '; Secure' : '';
        document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=31536000; SameSite=Lax${_azuBridgeCookieDomain()}${sec}`;
    } catch (e) {}
}

function initThemeAndMenu() {
    
    const themeToggle = document.getElementById('theme-toggle');
    try {
        const url = new URL(window.location.href);
        const urlTheme = url.searchParams.get('theme');
        if (urlTheme) {
            url.searchParams.delete('theme');
            window.history?.replaceState?.(null, '', url.pathname + url.search + url.hash);
            localStorage.setItem('theme', urlTheme);
            _azuWriteCookie('sys_theme', urlTheme);
        }
    } catch (e) {}
    const cookieTheme = _azuReadCookie('sys_theme');
    const savedTheme = cookieTheme || localStorage.getItem('theme');
    if (cookieTheme && cookieTheme !== localStorage.getItem('theme')) {
        try { localStorage.setItem('theme', cookieTheme); } catch (e) {}
    }
    const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches;

    const getAvailableThemes = () => (Array.isArray(CONFIG.THEMES) && CONFIG.THEMES.length ? CONFIG.THEMES : ['dark', 'light']);
    const getNextTheme = (current) => {
        const list = getAvailableThemes();
        const idx = list.indexOf(current);
        return list[(idx + 1 + list.length) % list.length];
    };

    let initialTheme = CONFIG.DEFAULT_THEME;
    if (savedTheme && getAvailableThemes().includes(savedTheme)) initialTheme = savedTheme;
    else if (prefersLight && getAvailableThemes().includes('light')) initialTheme = 'light';

    function applyTheme(theme) {
        const root = document.documentElement;
        const available = getAvailableThemes();
        const activeTheme = available.includes(theme) ? theme : CONFIG.DEFAULT_THEME;
        const meta = CONFIG.THEME_META && CONFIG.THEME_META[activeTheme];

        // 先切換 data-theme 並清除舊的 inline color-scheme，避免 inline 樣式蓋過 CSS 主題規則導致 data-theme-scheme 卡死。
        root.setAttribute('data-theme', activeTheme);
        root.style.removeProperty('color-scheme');
        const rootStyles = getComputedStyle(root);
        const fallbackScheme = (meta && meta.scheme) || (activeTheme === 'light' ? 'light' : 'dark');
        const fallbackBg = (meta && meta.bg) || (fallbackScheme === 'light' ? '#F1F5F9' : '#020617');
        const bgHex = rootStyles.getPropertyValue('--bg').trim() || fallbackBg;
        const rawScheme = rootStyles.getPropertyValue('color-scheme').trim();
        const scheme = (rawScheme === 'dark' || rawScheme === 'light') ? rawScheme : fallbackScheme;

        root.setAttribute('data-theme-scheme', scheme);
        root.style.backgroundColor = bgHex;
        root.style.colorScheme = scheme;
        if (themeToggle) {
            const customIcon = meta && meta.icon ? String(meta.icon).trim() : '';
            const sunImg = themeToggle.querySelector('#icon-sun');
            const moonImg = themeToggle.querySelector('#icon-moon');
            const oldCustom = themeToggle.querySelector('.theme-custom-icon');
            if (oldCustom) oldCustom.remove();
            const svgMap = (typeof GLOBAL_SVGS !== 'undefined' && GLOBAL_SVGS) ? GLOBAL_SVGS : {};
            let customMarkup = '';
            let customImgSrc = '';
            if (customIcon) {
                if (customIcon.startsWith('svg:')) {
                    customMarkup = svgMap[customIcon.slice(4)] || '';
                } else if (customIcon.startsWith('<svg')) {
                    customMarkup = customIcon;
                } else {
                    customImgSrc = customIcon;
                }
            }
            if (customMarkup || customImgSrc) {
                if (sunImg) sunImg.style.display = 'none';
                if (moonImg) moonImg.style.display = 'none';
                const wrap = document.createElement('span');
                wrap.className = 'theme-custom-icon';
                wrap.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;';
                if (customMarkup) {
                    wrap.innerHTML = customMarkup;
                } else {
                    const img = document.createElement('img');
                    img.className = 'theme-img';
                    img.src = customImgSrc;
                    img.alt = activeTheme;
                    img.style.cssText = 'opacity:1;transform:none;position:static;width:22px;height:22px;object-fit:contain;';
                    wrap.appendChild(img);
                }
                themeToggle.appendChild(wrap);
            } else {
                if (sunImg) sunImg.style.display = '';
                if (moonImg) moonImg.style.display = '';
            }
        }

        // ✨ 2. 原地更新 meta 屬性（嚴禁 remove() 重建，避免觸發 iOS WebKit 將 env(safe-area-inset-top) 歸零的 Bug！）
        let metaTheme = document.getElementById('meta-theme-color') || document.querySelector('meta[name="theme-color"]');
        if (metaTheme) {
            metaTheme.setAttribute('content', bgHex);
        }

        // ✨ 3. 強制同步刷新實體遮罩的底色與 GPU 重繪，確保 100% 不消失
        const shield = document.getElementById('pwa-status-bar-shield');
        if (shield) {
            shield.style.backgroundColor = bgHex;
        }

        if (window.mermaid) {
            window.initMermaidWithTheme(theme);
            
            const mermaidEls = Array.from(document.querySelectorAll('.mermaid'));
            if (mermaidEls.length > 0) {
                const renderedTargets = [];
                mermaidEls.forEach(el => {
                    const originalText = decodeURIComponent(el.getAttribute('data-original-text') || '');
                    if (!originalText) return;
                    const isPendingLazy = el.classList.contains('is-mermaid-pending') && el.getAttribute('data-processed') !== 'true';
                    el.textContent = window.processMermaidCssVars(originalText);
                    el.removeAttribute('data-processed');
                    if (!isPendingLazy) renderedTargets.push(el);
                });
                if (typeof window._renderSingleMermaidChart === 'function') {
                    renderedTargets.forEach(el => window._renderSingleMermaidChart(el));
                } else if (renderedTargets.length > 0) {
                    window.renderAllMermaidCharts(document);
                }
            }
        }
        //主題網頁標籤示切換//
        // const targetFaviconUrl = theme === 'light' ? CONFIG.FAVICON_LIGHT : CONFIG.FAVICON_DARK;
        // document.querySelectorAll("link[rel='icon']").forEach(link => link.href = targetFaviconUrl);
    }

    applyTheme(initialTheme);
    _azuWriteCookie('sys_theme', initialTheme);

    themeToggle.addEventListener('click', () => {
        const currentAttr = document.documentElement.getAttribute('data-theme') || CONFIG.DEFAULT_THEME;
        const newTheme = getNextTheme(currentAttr);
        applyTheme(newTheme);
        localStorage.setItem('theme', newTheme);
        _azuWriteCookie('sys_theme', newTheme);
    });

    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', (e) => {
        if (!localStorage.getItem('theme')) applyTheme(e.matches ? 'light' : 'dark');
    });

    const menuToggle = document.getElementById('menu-toggle');
    const fullscreenMenu = document.getElementById('fullscreen-menu');

    menuToggle.addEventListener('click', () => {
        if (document.querySelector('#pdf-action-modal:not([data-closing])')) return;
        menuToggle.classList.toggle('open');
        setInteractiveLayer(fullscreenMenu, !fullscreenMenu.classList.contains('active'));
        if (fullscreenMenu.classList.contains('active')) {
            window.lockScroll();
            window.syncEndMarkers?.(fullscreenMenu);
        } else {
            // ✨ 延遲 600 毫秒，等選單完全滑出畫面後，再解鎖捲軸！
            setTimeout(() => window.unlockScroll(), 600); 
        }
    });

    // ==========================================
    // ✨ 漢堡選單：事件代理 (Event Delegation) 與同頁面強制跳轉/動畫重播
    // ==========================================
    fullscreenMenu.addEventListener('click', (e) => {
        // 開啟操作面板的點擊仍會冒泡；不要讓它同時導覽或收起選單。
        if (document.querySelector('#pdf-action-modal:not([data-closing])')) {
            e.preventDefault();
            return;
        }
        const navItem = e.target.closest('.nav-item');
        if (navItem) {
            e.preventDefault(); 
            
            const targetHash = navItem.getAttribute('href');
            if (!targetHash?.startsWith('#')) return;
            const targetId = targetHash.substring(1);
            const targetSection = document.getElementById(targetId);
            
            if (!targetSection) return;

            // 1. 關閉選單視覺
            menuToggle.classList.remove('open');
            setInteractiveLayer(fullscreenMenu, false);
            
            // 如果網址列不一樣，就手動更新網址列 (不觸發預設跳動)
            if (window.location.hash !== targetHash) {
                window.history.pushState(null, null, targetHash);
            }

            // ✨ 效能修復：先等選單的透明度動畫開始，再來做滾動，最後才解鎖 CSS 的 overflow: hidden
            setTimeout(() => {
                
                // ✨ 定位修復：放棄寫死的座標，改回使用原生支援 CSS `scroll-margin-top` 的 scrollIntoView！
                // 因為我們已經把它放進 setTimeout 避開了效能衝突，現在它既不卡頓，又能完美定位了。
                targetSection.scrollIntoView({ behavior: 'smooth' });

                // 處理光暈特效過渡重播
                if (targetSection.animationTimer) clearTimeout(targetSection.animationTimer);
                
                targetSection.classList.remove('force-target');
                void targetSection.offsetWidth; 
                
                targetSection.classList.add('force-target');
                
                // ✨ 兩秒後移除系統輔助。若此時滑鼠正在上面 (Hover)，
                // 視覺會被滑鼠完美接管，直到滑鼠移開才會消失！
                targetSection.animationTimer = setTimeout(() => {
                    targetSection.classList.remove('force-target');
                }, 2000);

                // 動畫跑得差不多了，最後再把捲軸防護解開
                setTimeout(() => {
                    window.unlockScroll();
                }, 200);

            }, 50);


        }
    });

    // ✨ 言の箱彩蛋
    const siteTitle = document.querySelector('header h1');
    const profileSection = document.querySelector('main section p');
    let clickCount = 0;
    let clickTimer = null;
    let lastWhisperedKotoba = null;
    const originalProfile = profileSection ? profileSection.innerHTML : '';

    if (siteTitle && profileSection) {
        siteTitle.style.cursor = 'pointer';
        window.isWhispering = false;

        siteTitle.addEventListener('click', async () => {
            if (window.isWhispering) return; 
            
            clickCount++;
            clearTimeout(clickTimer);
            
            if (clickCount >= 5) {
                window.isWhispering = true; 
                clickCount = 0; 
                
                // ✨ 核心修改 1：在解鎖前，先記住當下是否為「剛好被解鎖的瞬間」
                const isJustUnlocked = !window.isSystemOverrideActive();
                
                // 強制保持解鎖狀態
                document.body.classList.add('system-override-active');
                
                // 呼叫全域重刷引擎 (它內部已有防止重複執行的保護機制)
                window.refreshUIAfterOverrideToggle();
                
                const currentHeight = profileSection.offsetHeight;
                profileSection.style.height = currentHeight + 'px';
                profileSection.style.overflowY = 'auto'; 
                
                profileSection.style.opacity = 0;
                
                try {
                    const notes = await window.getKotobaList();
                    if (notes.length === 0) throw new Error("無可用題庫");
                    const randomNote = window.pickKotoba(notes, { exclude: lastWhisperedKotoba });
                    if (!randomNote) throw new Error("無可用題庫");
                    lastWhisperedKotoba = randomNote;
                    const hasValidNote = typeof randomNote === 'string' && randomNote.trim().length > 0;
                    const isNewKotoba = Boolean(hasValidNote && window.SysStorage?.add('sys_clicked_kotoba', randomNote));
                    if (hasValidNote && window.SysStorage && window.isKotobaActive) window.updateFilterToast?.();
                    const { unlocked: unlockedCount, total: totalKotoba } = window.getKotobaProgress(notes);
                    const progressText = ` (${unlockedCount}/${totalKotoba}${isNewKotoba ? ' · NEW' : ''})`;
                    
                    setTimeout(() => {
                        // ✨ 核心修改 2：只有「解鎖的當下」亮紅燈，其餘時候都是黃燈日誌！
                        const baseStatus = isJustUnlocked ? "[ SYSTEM_OVERRIDE_ENABLED : CLASSIFIED_DATA_UNLOCKED ]" : "[ SYSTEM_LOG : KOTOBA_NO_BOX ]";
                        const statusText = `${baseStatus}${progressText}`;
                        const textColor = isJustUnlocked ? "var(--error-color)" : "var(--accent-2)";
                        
                        const logHeader = `<div style="color: ${textColor}; font-family: 'Courier New', monospace; font-size: 0.85rem; font-variant-numeric: tabular-nums; margin-bottom: 0;">${statusText}</div>`;
                        const parsedNote = `<div style="margin-top: -1rem; margin-bottom: 0;">${marked.parse(randomNote)}</div>`;
                        
                        profileSection.innerHTML = logHeader + parsedNote;
                        profileSection.style.opacity = 1;
                    }, 300);
                } catch (err) {
                    console.error("言の箱載入失敗:", err);
                    setTimeout(() => {
                        profileSection.innerHTML = `<span style="color: var(--error-color);">[ERR] KOTOBA_NO_BOX_OFFLINE</span>`;
                        profileSection.style.opacity = 1;
                    }, 300);
                }

                setTimeout(() => {
                    profileSection.style.opacity = 0;
                    setTimeout(() => {
                        profileSection.innerHTML = originalProfile;
                        profileSection.style.opacity = 1;
                        window.isWhispering = false; 
                        
                        profileSection.style.height = '';
                        profileSection.style.overflowY = '';
                    }, 300);
                }, 12000);
            } else {
                clickTimer = setTimeout(() => { clickCount = 0; }, 1000);
            }
        });
    }
}

function initMobileLayoutAndLightboxGestures() {
    // 2. 觸控裝置與窄螢幕動態偵測引擎 (解決桌面版縮小視窗時工具列擠壓消失的問題)
    const checkMobileLayout = () => {
        const isTouch = (('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || (navigator.msMaxTouchPoints > 0));
        const isNarrowScreen = window.innerWidth < 700; // ✨ 螢幕寬度小於 700px 時強制啟動收合工具列
        
        if (window.DEBUG_FORCE_TOUCH || isTouch || isNarrowScreen) {
            document.body.classList.add('is-touch-device');
            
            // ✨ 強制替換手機版工具列開關的圖示，確保結構可被 CSS 動畫精準控制
            const toggleBtn = document.querySelector('.toolbox-toggle-btn');
            if (toggleBtn && !toggleBtn.dataset.iconInjected) {
                toggleBtn.innerHTML = GLOBAL_SVGS.meatballMenu;
                toggleBtn.dataset.iconInjected = 'true'; // 標記已注入，避免重複執行
            }
        } else {
            document.body.classList.remove('is-touch-device');
            
            // 當恢復寬螢幕桌面版時，確保下拉選單處於關閉狀態，避免版面錯亂
            const toolbox = document.getElementById('lightbox-toolbox');
            const toggleBtn = document.querySelector('.toolbox-toggle-btn');
            if (toolbox) toolbox.classList.remove('is-open');
            if (toggleBtn) toggleBtn.classList.remove('is-active');
        }
        syncLightboxToolboxInteraction();
    };

    window._checkMobileLayout = checkMobileLayout;
    checkMobileLayout();
    
    // 針對真實觸控裝置，保留 passive touchstart 監聽以觸發 CSS :active 按壓回饋
    if (('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || (navigator.msMaxTouchPoints > 0)) {
        document.addEventListener('touchstart', function() {}, {passive: true});
    }

    // 觸控裝置點擊閱讀量圖示 (.article-reading-stats) 切換顯示 LV 氣泡，點他處或逾時自動收起
    let readingTooltipTimer = null;
    document.addEventListener('click', (e) => {
        const active = document.querySelector('.article-reading-stats.is-tooltip-open');
        const target = e.target?.closest?.('.article-reading-stats[data-tooltip]');
        if (!document.body.classList.contains('is-touch-device')) {
            if (active) active.classList.remove('is-tooltip-open');
            return;
        }
        if (target) {
            const willOpen = !target.classList.contains('is-tooltip-open');
            if (active && active !== target) active.classList.remove('is-tooltip-open');
            clearTimeout(readingTooltipTimer);
            target.classList.toggle('is-tooltip-open', willOpen);
            if (willOpen) {
                readingTooltipTimer = setTimeout(() => target.classList.remove('is-tooltip-open'), 2500);
            }
            return;
        }
        if (active) {
            clearTimeout(readingTooltipTimer);
            active.classList.remove('is-tooltip-open');
        }
    });

    // 3. ✨ Lightbox 多指觸控與拖曳引擎
    const wrapper = document.querySelector('.lightbox-img-wrapper');
    // 移除原本寫死的 const lightboxImg = ...

    let isDragging = false;
    let startClientX = 0, startClientY = 0;
    let activePointers = [];
    let initialPinchDistance = null;
    let initialZoom = 1;

    if (wrapper) {
        let lightboxRafId = null;
        let wheelEndTimer = null;

        // ✨ 動態解析目標
        const getActiveTarget = () => window.lightboxState.isDomMode 
            ? document.getElementById('lightbox-active-mermaid') 
            : document.getElementById('lightbox-img');

        const updateTransform = () => {
            lightboxRafId = null;
            const target = getActiveTarget();
            if (target) {
                target.style.transform = `translate(${window.lightboxState.x}px, ${window.lightboxState.y}px) scale(${window.lightboxState.zoom})`;
            }
        };

        const scheduleTransform = () => {
            if (lightboxRafId === null) {
                lightboxRafId = requestAnimationFrame(updateTransform);
            }
        };

        wrapper.addEventListener('dragstart', (e) => {
            if (e.target.tagName === 'IMG') e.preventDefault();
        });

        const onPointerMove = (e) => {
            const index = activePointers.findIndex(p => p.id === e.pointerId);
            if (index !== -1) {
                activePointers[index].x = e.clientX;
                activePointers[index].y = e.clientY;
            }

            if (activePointers.length === 1 && isDragging) {
                e.preventDefault();
                window.lightboxState.x = activePointers[0].x - startClientX;
                window.lightboxState.y = activePointers[0].y - startClientY;
                scheduleTransform();
            } else if (activePointers.length === 2) {
                e.preventDefault();
                const currentDistance = Math.hypot(
                    activePointers[0].x - activePointers[1].x,
                    activePointers[0].y - activePointers[1].y
                );

                if (initialPinchDistance) {
                    let newZoom = initialZoom * (currentDistance / initialPinchDistance);
                    newZoom = Math.max(0.5, Math.min(newZoom, window.lightboxState.maxZoom)); 
                    const centerX = (activePointers[0].x + activePointers[1].x) / 2;
                    const centerY = (activePointers[0].y + activePointers[1].y) / 2;
                    const ratio = newZoom / window.lightboxState.zoom - 1;
                    
                    window.lightboxState.x -= (centerX - (window.innerWidth / 2) - window.lightboxState.x) * ratio;
                    window.lightboxState.y -= (centerY - (window.innerHeight / 2) - window.lightboxState.y) * ratio;
                    window.lightboxState.zoom = newZoom;
                    scheduleTransform();
                }
            }
        };

        const onPointerUp = (e) => {
            activePointers = activePointers.filter(p => p.id !== e.pointerId);
            if (activePointers.length < 2) initialPinchDistance = null; 

            if (activePointers.length === 1) {
                isDragging = true;
                startClientX = activePointers[0].x - window.lightboxState.x;
                startClientY = activePointers[0].y - window.lightboxState.y;
            } else if (activePointers.length === 0) {
                isDragging = false;
                if (lightboxRafId !== null) {
                    cancelAnimationFrame(lightboxRafId);
                    lightboxRafId = null;
                }
                wrapper.classList.remove('is-dragging');
                if (wrapper.hasPointerCapture && wrapper.hasPointerCapture(e.pointerId)) {
                    wrapper.releasePointerCapture(e.pointerId);
                }
                window.removeEventListener('pointermove', onPointerMove);
                window.removeEventListener('pointerup', onPointerUp);
                window.removeEventListener('pointercancel', onPointerUp);
            }
        };

        wrapper.addEventListener('pointerdown', (e) => {
            const target = getActiveTarget();
            // 確保點擊點在目標圖表或圖片身上
            if (!target || (!target.contains(e.target) && e.target !== target)) return;
            
            // ✨ 核心修復：如果目標是破圖，直接退出事件！絕對不要啟動拖曳與游標綁架！
            // 把點擊的權利完整還給破圖的「重試膠囊」！
            if (e.target.tagName === 'IMG' && e.target.classList.contains('is-broken')) {
                return;
            }
            
            if ((e.target.tagName === 'IMG' && !e.target.classList.contains('is-broken')) || e.target.closest('svg')) {
                 e.preventDefault(); 
            }

            activePointers.push({ id: e.pointerId, x: e.clientX, y: e.clientY });

            if (activePointers.length === 1) {
                isDragging = true;
                wrapper.classList.add('is-dragging');
                if (wrapper.setPointerCapture) wrapper.setPointerCapture(e.pointerId);
                
                startClientX = e.clientX - window.lightboxState.x;
                startClientY = e.clientY - window.lightboxState.y;
                
                window.addEventListener('pointermove', onPointerMove);
                window.addEventListener('pointerup', onPointerUp);
                window.addEventListener('pointercancel', onPointerUp);
            } else if (activePointers.length === 2) {
                isDragging = false; 
                initialPinchDistance = Math.hypot(
                    activePointers[0].x - activePointers[1].x,
                    activePointers[0].y - activePointers[1].y
                );
                initialZoom = window.lightboxState.zoom;
            }
        });
        
        wrapper.addEventListener('wheel', (e) => {
            if (!document.getElementById('lightbox-modal').classList.contains('is-active')) return;
            e.preventDefault();
            
            const target = getActiveTarget();
            if(!target) return;

            const state = window.lightboxState;
            const delta = e.deltaY < 0 ? 1 : -1;
            
            const newZoom = Math.max(0.5, Math.min(state.zoom * (1 + delta * 0.15), state.maxZoom));
            
            const ratio = newZoom / state.zoom - 1;
            const centerX = window.innerWidth / 2;
            const centerY = window.innerHeight / 2;
            
            state.x -= (e.clientX - centerX - state.x) * ratio;
            state.y -= (e.clientY - centerY - state.y) * ratio;
            state.zoom = newZoom;

            wrapper.classList.add('is-dragging');
            clearTimeout(wheelEndTimer);
            wheelEndTimer = setTimeout(() => { if (!isDragging) wrapper.classList.remove('is-dragging'); }, 120);
            scheduleTransform();
        }, { passive: false });
    }
}

async function initSystemQuote() {
    const quoteTextEl = document.querySelector('.sys-quote-box .quote-text');
    if (!quoteTextEl) return;

    try {
        // ✨ 修改這裡：改去呼叫專屬的名言題庫！
        const notes = await window.getQuotesList();
        
        if (notes && notes.length > 0) {
            const randomNote = notes[Math.floor(Math.random() * notes.length)];
            
            quoteTextEl.style.opacity = '0';
            
            setTimeout(() => {
                quoteTextEl.innerHTML = marked.parse(randomNote);
                quoteTextEl.style.opacity = '1';
            }, 400); 
        }
    } catch (err) {
        console.warn("系統名言載入失敗，維持預設顯示:", err);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    if (window.DEBUG_FORCE_OVERRIDE) document.body.classList.add('system-override-active');
    window.applyTextScale();
    window.adjustModalViewports();
    initThemeAndMenu();
    initMobileLayoutAndLightboxGestures();
    window.renderSocialLinks();
    window.initMenuFooterControls();
    window.initStaticEndMarkers();
    // Read the current data-version manifest before prefetching independent resources.
    checkSystemVersionAndBoot().then(() => {
        window.getMermaidStyles();
        initSystemQuote();
        window.initNotifications?.();
    });
    document.documentElement.classList.toggle('is-debug-pwa', Boolean(window.DEBUG_FORCE_PWA));
    window.initPWAPullToRefresh();
    if (typeof window.initPWAInstallPrompt === 'function') window.initPWAInstallPrompt();
});

// ==========================================
// ✨ PWA 安裝提示（樣式 3：頂部細長橫幅 + 選單常駐入口 + 極簡 SW 註冊）
// ==========================================
(function () {
    const DISMISS_KEY = 'sys_pwa_install_dismissed';
    let deferredInstallPrompt = null;
    let installMode = null; // 'native' | 'ios' | null
    let bannerTimer = null;
    let domReady = false;

    function isStandalone() {
        return typeof window.isPWAEnvironment === 'function' && window.isPWAEnvironment();
    }

    function isIOSDevice() {
        const ua = navigator.userAgent || '';
        return /iPad|iPhone|iPod/i.test(ua)
            || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    }

    function isBannerDismissed() {
        try { return localStorage.getItem(DISMISS_KEY) === '1'; } catch (_) { return false; }
    }

    function markBannerDismissed() {
        try { localStorage.setItem(DISMISS_KEY, '1'); } catch (_) {}
    }

    function setMenuButtonVisible(visible) {
        const menuBtn = document.getElementById('menu-pwa-install-btn');
        const menuFooter = document.querySelector('#fullscreen-menu .fullscreen-nav-footer');
        if (menuBtn) menuBtn.hidden = !visible;
        if (menuFooter) menuFooter.classList.toggle('has-pwa-btn', Boolean(visible));
    }

    function setBannerVisible(visible) {
        const banner = document.getElementById('pwa-install-banner');
        if (!banner) return;
        if (!visible && document.activeElement && banner.contains(document.activeElement)) {
            try { document.activeElement.blur(); } catch (_) {}
        }
        banner.inert = !visible;
        banner.classList.toggle('is-visible', Boolean(visible));
        banner.setAttribute('aria-hidden', visible ? 'false' : 'true');
    }

    window.showIOSPWAInstallGuide = function () {
        if (typeof openActionSheet !== 'function') return;
        const shareSvg = '<svg class="pwa-ios-share-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>';
        const chevronDownSvg = '<svg class="pwa-ios-share-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
        const { overlay, close } = openActionSheet(`
            <div class="pdf-action-sheet sys-memory-sheet pwa-ios-guide-sheet">
                <div class="pdf-drag-handle"></div>
                <div class="pdf-sheet-title" style="color: var(--accent);">如何將 Azustock 加入主畫面？</div>
                <div class="pdf-sheet-subtitle">IOS_PWA_INSTALL_GUIDE</div>
                <ol class="pwa-ios-guide-list">
                    <li class="pwa-ios-guide-step">
                        <span class="pwa-ios-guide-num">1</span>
                        <div class="pwa-ios-guide-body">
                            <div class="pwa-ios-guide-head">開啟分享頁</div>
                            <p>點選瀏覽器工具列的 <kbd class="pwa-ios-guide-kbd">分享 ${shareSvg}</kbd> 按鈕。</p>
                        </div>
                    </li>
                    <li class="pwa-ios-guide-step">
                        <span class="pwa-ios-guide-num">2</span>
                        <div class="pwa-ios-guide-body">
                            <div class="pwa-ios-guide-head">檢視較多 <span class="pwa-ios-guide-opt">視系統版本</span></div>
                            <p>若選單未直接顯示，請點選 <kbd class="pwa-ios-guide-kbd">檢視較多 ${chevronDownSvg}</kbd> 或往下捲動動作列表。</p>
                        </div>
                    </li>
                    <li class="pwa-ios-guide-step">
                        <span class="pwa-ios-guide-num">3</span>
                        <div class="pwa-ios-guide-body">
                            <div class="pwa-ios-guide-head">加入主畫面</div>
                            <p>選擇 <kbd class="pwa-ios-guide-kbd">加入主畫面 ＋</kbd>，再點右上角「新增」即可像 App 一樣開啟。</p>
                        </div>
                    </li>
                </ol>
                <p class="pwa-ios-guide-hint">若無法操作，請改用 Safari 瀏覽。</p>
                <div class="pdf-btn-group">
                    <button type="button" id="pwa-ios-guide-ok" class="pdf-action-btn primary">我知道了</button>
                </div>
            </div>
        `);
        const okBtn = overlay.querySelector('#pwa-ios-guide-ok');
        if (okBtn) {
            okBtn.onclick = (e) => {
                e.stopPropagation();
                if (typeof window.triggerHaptic === 'function') window.triggerHaptic('selection');
                close();
            };
        }
    };

    function syncBannerCopy(mode) {
        const fullEl = document.getElementById('pwa-banner-text-full');
        const shortEl = document.getElementById('pwa-banner-text-short');
        const ctaEl = document.getElementById('pwa-banner-cta');
        if (mode === 'ios') {
            if (fullEl) fullEl.textContent = '將 Azustock 作為 App 加入主畫面';
            if (shortEl) shortEl.textContent = '以 App 加入主畫面';
            if (ctaEl) ctaEl.textContent = '教學';
        } else {
            if (fullEl) fullEl.textContent = '可將 Azustock 安裝為應用程式';
            if (shortEl) shortEl.textContent = '安裝 Azustock App';
            if (ctaEl) ctaEl.textContent = '安裝';
        }
    }

    function hideAllPWAInstallUI() {
        if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; }
        installMode = null;
        setBannerVisible(false);
        setMenuButtonVisible(false);
    }

    function enableInstallUI(mode, delayMs) {
        if (isStandalone()) return;
        installMode = mode;
        syncBannerCopy(mode);
        setMenuButtonVisible(true);
        if (!isBannerDismissed()) {
            if (bannerTimer) clearTimeout(bannerTimer);
            bannerTimer = setTimeout(() => {
                if (!isStandalone() && installMode) setBannerVisible(true);
            }, delayMs);
        }
    }

    // 同步提早攔截 beforeinstallprompt，避免事件在 DOMContentLoaded 之前觸發而漏接
    if (!window.__pwaEarlyListenersBound) {
        window.__pwaEarlyListenersBound = true;
        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            deferredInstallPrompt = e;
            if (domReady) enableInstallUI('native', 1200);
        });
        window.addEventListener('appinstalled', () => {
            deferredInstallPrompt = null;
            hideAllPWAInstallUI();
        });
    }

    window.dismissPWAInstallBanner = function (event) {
        if (event) event.stopPropagation();
        if (typeof window.triggerHaptic === 'function') window.triggerHaptic('selection');
        markBannerDismissed();
        setBannerVisible(false);
    };

    window.triggerPWAInstall = async function (event, source) {
        if (event) event.stopPropagation();
        if (typeof window.triggerHaptic === 'function') window.triggerHaptic('selection');

        if (deferredInstallPrompt) {
            const promptEvent = deferredInstallPrompt;
            deferredInstallPrompt = null;
            try {
                await promptEvent.prompt();
                const choice = await promptEvent.userChoice;
                if (choice && choice.outcome === 'accepted') {
                    hideAllPWAInstallUI();
                    return;
                }
            } catch (_) {}
            setBannerVisible(false);
            setMenuButtonVisible(false);
            return;
        }

        if (installMode === 'ios') {
            window.showIOSPWAInstallGuide();
        }
    };

    // 本機除錯預覽輔助：在 DevTools Console 呼叫 previewPWAInstallPrompt('native' | 'ios' | 'off')
    window.previewPWAInstallPrompt = function (mode = 'native') {
        if (mode === 'off' || mode === false) {
            hideAllPWAInstallUI();
            return;
        }
        installMode = mode === 'ios' ? 'ios' : 'native';
        syncBannerCopy(installMode);
        setMenuButtonVisible(true);
        setBannerVisible(true);
    };

    window.initPWAInstallPrompt = function () {
        if (window.__pwaInstallPromptInitialized) return;
        window.__pwaInstallPromptInitialized = true;
        domReady = true;

        if ('serviceWorker' in navigator && (
            window.location.protocol === 'https:'
            || window.location.hostname === 'localhost'
            || window.location.hostname === '127.0.0.1'
        )) {
            navigator.serviceWorker.register('./sw.js').catch(() => {});
        }

        window.addEventListener('offline', () => {
            window.showSystemToast?.('>_ OFFLINE_MODE', '離線模式', '已瀏覽內容仍可離線閱讀', 3600, 'error');
        });
        window.addEventListener('online', () => {
            window.showSystemToast?.('>_ ONLINE_RESTORED', '網路已恢復', '可重新載入最新內容', 3200, 'success');
        });

        const forcedPrompt = (window.DEBUG_FORCE_PWA_PROMPT === 'native' || window.DEBUG_FORCE_PWA_PROMPT === 'ios')
            ? window.DEBUG_FORCE_PWA_PROMPT
            : '';
        if (forcedPrompt) {
            window.previewPWAInstallPrompt(forcedPrompt);
            return;
        }

        if (isStandalone()) {
            hideAllPWAInstallUI();
            return;
        }

        if (deferredInstallPrompt) {
            enableInstallUI('native', 1200);
        } else if (isIOSDevice()) {
            enableInstallUI('ios', 2200);
        }
    };
})();
