/* ========================================================================== */
/* 5. 媒體與視覺引擎 (Image/Media, Lightbox, Mermaid, PDF, Fullscreen)             */
/* ========================================================================== */

// ==========================================
// ✨ 全域圖片破圖處理器 (終極解決 Safari/iOS 限制 + 點擊重試引擎)
// ==========================================
window.handleImageError = function(img) {
    if (img.dataset.isBroken) return;
    img.dataset.isBroken = "true";
    
    if (!img.dataset.retrySrc) img.dataset.retrySrc = img.src;
    
    img.onerror = null; 
    img.removeAttribute('srcset'); 
    
    img.classList.remove('is-loading');
    img.classList.add('is-broken');
    
    // 換上透明 SVG 讓 CSS 破圖背景透出來
    img.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";

    // ✨ 核心判定：排除目錄頁縮圖、群組縮圖 (.group-header-cover) 與其他非內文圖片
    // 只有當圖片位於內文 (.markdown-body) 或是 Lightbox，且「絕對不是」目錄清單或群組縮圖時才允許重試
    const isContentImage = (img.closest('.markdown-body') !== null || img.id === 'lightbox-img') && !img.classList.contains('article-item-cover') && !img.classList.contains('group-header-cover') && !img.classList.contains('card-image');
    if (!isContentImage) {
        img.style.cursor = 'default';
        return; // 提早結束，不綁定重試事件！
    }

    // ✨ 移除原生 tooltip，改由 JS 動態生成懸浮膠囊
    img.removeAttribute('title'); 
    img.style.cursor = 'pointer';

    // 動態插入高質感的重試懸浮提示膠囊
    let retryHint = img.parentNode.querySelector('.img-retry-hint');
    if (!retryHint) {
        retryHint = document.createElement('div');
        retryHint.className = 'img-retry-hint';
        // 使用我們預設的重新載入 SVG 圖標
        retryHint.innerHTML = `${GLOBAL_SVGS.retrySm} 點擊重試`;
        
        // 確保父容器有定位能力，讓 absolute 能精準置中
        if (window.getComputedStyle(img.parentNode).position === 'static') {
            img.parentNode.style.position = 'relative';
        }
        
        // 插入到圖片正後方，使其疊加在畫面上
        img.parentNode.insertBefore(retryHint, img.nextSibling);
    }

    // 建立捕獲階段的點擊攔截器 (阻斷 Lightbox 開啟，優先執行重試)
    const retryHandler = function(e) {
        e.preventDefault();
        e.stopImmediatePropagation();
        
        img.removeEventListener('click', retryHandler, true);
        
        // 動畫回饋：讓膠囊 Q 彈縮小並淡出
        if (retryHint) {
            retryHint.style.transition = 'transform 0.15s var(--ease-bounce), opacity 0.15s ease';
            retryHint.style.transform = 'translate(-50%, -50%) scale(0.85)';
            retryHint.style.opacity = '0';
        }
        
        // 延遲 150ms 等動畫演完，再拔除節點並重新載入
        setTimeout(() => {
            // 恢復 Loading 狀態
            delete img.dataset.isBroken;
            img.classList.remove('is-broken');
            img.classList.add('is-loading');
            img.style.cursor = '';
            
            // 移除 DOM 中的提示膠囊
            if (retryHint) retryHint.remove();
            
            // 重新綁定 onerror
            img.onerror = function() { window.handleImageError(this); };
            
            // 強制加上時間戳重新請求 (繞過失敗的瀏覽器快取)
            img.src = window.withRetryParam(img.dataset.retrySrc);
        }, 150);
    };
    
    // 使用 capture = true，確保它比任何外層的點擊事件 (如 Lightbox) 更早觸發！
    img.addEventListener('click', retryHandler, true);
};

// ==========================================
// ✨ 全域影音破圖處理器 (Media Fallback & Retry Engine)
// ==========================================
window.buildMediaElementHtml = function({ src, ext, isVideo, poster = '', aspectStyle = '' }) {
    const esc = window.escapeHtml;
    const safeSrc = esc(src || '');
    const safeExt = esc(String(ext || (isVideo ? 'mp4' : 'mp3')).replace(/[^a-zA-Z0-9.+-]/g, '') || (isVideo ? 'mp4' : 'mp3'));
    if (isVideo) {
        const posterAttr = poster ? ` poster="${esc(poster)}"` : '';
        const styleAttr = aspectStyle ? ` style="${esc(aspectStyle)}"` : '';
        return `<video preload="metadata" controls playsinline${posterAttr} class="md-video"${styleAttr}><source src="${safeSrc}" type="video/${safeExt}" onerror="window.handleMediaError(this)">您的瀏覽器不支援影片標籤。</video>`;
    }
    return `<audio preload="metadata" controls class="md-audio"><source src="${safeSrc}" type="audio/${safeExt}" onerror="window.handleMediaError(this)">您的瀏覽器不支援音樂標籤。</audio>`;
};

window.handleMediaError = function(sourceEl) {
    const wrapper = sourceEl.closest('.media-container-wrapper');
    if (!wrapper || wrapper.dataset.isBroken) return;
    wrapper.dataset.isBroken = "true";

    const isVideo = wrapper.querySelector('video') !== null;
    const mediaTag = wrapper.querySelector('.md-video, .md-audio');

    // 擷取副檔名、原網址與原始樣式，改由 dataset 安全傳遞避免 inline JS 字串斷裂
    const origSrc = sourceEl.getAttribute('src') || sourceEl.src || '';
    const ext = (sourceEl.type || '').split('/')[1] || (isVideo ? 'mp4' : 'mp3');
    const origPoster = mediaTag ? (mediaTag.getAttribute('poster') || '') : '';
    const origStyle = mediaTag ? (mediaTag.getAttribute('style') || '') : '';
    const fallbackStyle = isVideo ? "aspect-ratio: 16/9; min-height: 200px;" : "padding: 1rem 0;";

    if (mediaTag) {
        const esc = window.escapeHtml;
        mediaTag.outerHTML = `
            <div class="media-error-fallback" style="${fallbackStyle}"
                 data-retry-src="${esc(origSrc)}"
                 data-retry-ext="${esc(ext)}"
                 data-retry-video="${isVideo ? '1' : '0'}"
                 data-retry-poster="${esc(origPoster)}"
                 data-retry-style="${esc(origStyle)}"
                 onclick="window.retryMedia(this)">
                ${GLOBAL_SVGS.mediaBroken}
                <div class="media-error-title">MEDIA_NOT_FOUND</div>
                <div class="retry-text">
                    ${GLOBAL_SVGS.retry} 點擊區塊以重試載入
                </div>
            </div>
        `;
    }
};

// ✨ 影音重試執行引擎（優先讀取 dataset，保留舊版位置參數相容）
window.retryMedia = function(btnEl, origSrc, ext, isVideo) {
    const wrapper = btnEl && btnEl.closest('.media-container-wrapper');
    if (!wrapper) return;
    delete wrapper.dataset.isBroken;

    const ds = btnEl.dataset || {};
    const srcVal = origSrc !== undefined ? origSrc : (ds.retrySrc || '');
    const isVidVal = isVideo !== undefined ? Boolean(isVideo) : (ds.retryVideo === '1');
    const extVal = ext !== undefined ? ext : (ds.retryExt || (isVidVal ? 'mp4' : 'mp3'));
    const retrySrc = window.withRetryParam(srcVal);

    btnEl.outerHTML = window.buildMediaElementHtml({
        src: retrySrc,
        ext: extVal,
        isVideo: isVidVal,
        poster: ds.retryPoster || '',
        aspectStyle: ds.retryStyle || '',
    });
};

// ✨ 標題列重新整理按鈕（若已進入破圖 fallback 狀態，直接觸發重試避免 null TypeError）
window.reloadMediaContainer = function(btnEl) {
    const wrapper = btnEl && btnEl.closest('.media-container-wrapper');
    if (!wrapper) return;
    const media = wrapper.querySelector('.md-video, .md-audio');
    const source = media ? media.querySelector('source') : null;
    if (media && source) {
        source.src = window.withRetryParam(source.getAttribute('src') || source.src || '');
        media.load();
        return;
    }
    const fallback = wrapper.querySelector('.media-error-fallback');
    if (fallback) window.retryMedia(fallback);
};

// ==========================================
// ✨ 全域大圖預覽 (Lightbox 2.0) 控制引擎
// ==========================================

// 儲存目前的相簿狀態與縮放、平移比例
window.lightboxState = { 
    images: [], 
    currentIndex: 0, 
    zoom: 1, 
    x: 0, 
    y: 0,
    maxZoom: 2 // 預設 2 倍，之後會動態更新
};

window.openLightbox = function(btn, event) {
    event.stopPropagation();
    const container = btn.closest('figure');
    if (!container) return;
    
    const targetImg = container.querySelector('img');
    const gallery = btn.closest('.gallery'); // ✨ 補回尋找畫廊的邏輯
    const lightboxModal = document.getElementById('lightbox-modal');
    const lightboxImg = document.getElementById('lightbox-img');
    
    // 1. 初始化 Lightbox 狀態
    window.lightboxState = { 
        images: [], 
        currentIndex: 0, 
        zoom: 1, 
        x: 0, 
        y: 0,
        maxZoom: 2,
        activeGallery: gallery // ✨ 新增：記錄觸發的相簿容器
    };

    // 相簿圖片陣列讀取邏輯
    if (gallery) {
        const figures = Array.from(gallery.querySelectorAll('figure')).filter(fig => {
            const img = fig.querySelector('img');
            return img?.getAttribute('data-full') || img?.src;
        });
        window.lightboxState.images = figures.map(fig => {
            const img = fig.querySelector('img');
            return {
                src: img.getAttribute('data-full') || img.src,
                caption: fig.querySelector('figcaption')?.innerText.replace('查看大圖', '').trim(),
                figure: fig
            };
        });
        // 同一張圖可以在畫廊出現多次；用實際 figure 定位，避免跳回第一張。
        window.lightboxState.currentIndex = Math.max(0, figures.indexOf(container));
    } else {
        window.lightboxState.images = [{
            src: targetImg.getAttribute('data-full') || targetImg.src, // ✨ 優先拿 data-full
            caption: container.querySelector('figcaption')?.innerText.replace('查看大圖', '').trim()
        }];
    }

    if (lightboxImg && lightboxModal) {
        // 重置大圖定位動畫 (關閉過渡)
        lightboxImg.style.transition = 'none';

        // 2. 顯示 Modal
        setInteractiveLayer(lightboxModal, true, 'is-active');

        // ✨ 彈窗首次開啟時，強制校正視窗座標，防漏底！
        if (window.adjustModalViewports) window.adjustModalViewports();

        // ✨ 統一將圖片設定、載入與計算交給 View 更新器處理
        window.updateLightboxView();

        // 恢復動畫過渡效果
        setTimeout(() => { 
            lightboxImg.style.transition = 'transform 0.3s cubic-bezier(0.25, 0.8, 0.25, 1), opacity 0.3s ease'; 
        }, 50);
    }
};

window.updateLightboxView = function() {
    const state = window.lightboxState;
    if (state.images.length === 0) return;
    
    const currentItem = state.images[state.currentIndex];
    const lightboxImg = document.getElementById('lightbox-img');
    const customDom = document.getElementById('lightbox-custom-dom');
    const lightboxBackdrop = document.getElementById('lightbox-backdrop');
    const lightboxCaption = document.getElementById('lightbox-caption');
    const wrapper = document.querySelector('.lightbox-img-wrapper'); 
    
    // ✨ 修改後：同步隱藏/顯示前方的分隔線
    const newTabBtn = document.querySelector('.toolbar-btn[onclick*="new-tab"]');
    if (newTabBtn) {
        newTabBtn.style.display = state.isDomMode ? 'none' : 'flex';
        const prevDivider = newTabBtn.previousElementSibling;
        if (prevDivider && prevDivider.classList.contains('toolbar-divider')) {
            prevDivider.style.display = state.isDomMode ? 'none' : 'block';
        }
    }

    if (state.isDomMode) {
        state.zoom = 1; state.x = 0; state.y = 0; 
        if (lightboxImg) lightboxImg.style.display = 'none';
        if (customDom) customDom.style.display = 'flex';
        
        const target = document.getElementById('lightbox-active-mermaid');
        if (target) target.style.transform = `translate(0px, 0px) scale(1)`;
        if (wrapper) wrapper.classList.remove('is-fetching');
        if (lightboxBackdrop) lightboxBackdrop.src = '';
    } else {
        if (customDom) customDom.style.display = 'none';
        if (lightboxImg) {
            lightboxImg.style.display = 'block';
            state.zoom = 1; state.x = 0; state.y = 0; 
            lightboxImg.style.transform = `translate(0px, 0px) scale(1)`; 
            
            // ✨ 核心修復 1：徹底清除上一張圖片的殘留狀態 (不管上一張是成功還是破圖)
            lightboxImg.classList.remove('is-broken');
            delete lightboxImg.dataset.isBroken;
            
            // ✨ 拔除可能遺留的重試膠囊
            const existingHint = wrapper.querySelector('.img-retry-hint');
            if (existingHint) existingHint.remove();
            
            lightboxImg.style.opacity = '0';
            if (wrapper) wrapper.classList.add('is-fetching');

            lightboxImg.onload = () => {
                if (wrapper) wrapper.classList.remove('is-fetching');
                lightboxImg.style.opacity = '1';
                const naturalWidth = lightboxImg.naturalWidth; 
                const displayWidth = lightboxImg.clientWidth;   
                if (displayWidth > 0 && naturalWidth > 0) {
                    window.lightboxState.maxZoom = (naturalWidth / displayWidth) * 1.5;
                } else {
                    window.lightboxState.maxZoom = 2; 
                }
            };

            // ✨ 新增這段：為大圖預覽也接上破圖處理引擎
            lightboxImg.onerror = () => {
                if (wrapper) wrapper.classList.remove('is-fetching');
                lightboxImg.style.opacity = '1';
                window.handleImageError(lightboxImg);
            };
            
            lightboxImg.src = currentItem.src;
            
            // ✨ 嚴格判定：只在圖片確實從快取載入，且高度正常時，才手動觸發 onload。
            // 移除了錯誤的 synchronous onerror 觸發，將真正的破圖判定交還給瀏覽器底層事件。
            if (lightboxImg.complete && lightboxImg.naturalHeight > 0) {
                lightboxImg.onload();
            }
        }
        if (lightboxBackdrop) lightboxBackdrop.src = currentItem.src;
    }
    
    if (lightboxCaption) {
        lightboxCaption.innerText = currentItem.caption || "";
        lightboxCaption.style.display = currentItem.caption ? "block" : "none";
    }

    const navCapsule = document.getElementById('lightbox-nav-capsule');
    const counter = document.getElementById('lightbox-counter');
    const prevBtn = document.getElementById('lightbox-prev');
    const nextBtn = document.getElementById('lightbox-next');

    if (state.images.length > 1 && !state.isDomMode) {
        if (navCapsule) navCapsule.style.display = 'inline-flex';
        if (counter) counter.innerText = `${state.currentIndex + 1} / ${state.images.length}`;
        if (prevBtn) prevBtn.classList.toggle('disabled', state.currentIndex === 0);
        if (nextBtn) nextBtn.classList.toggle('disabled', state.currentIndex === state.images.length - 1);
    } else {
        if (navCapsule) navCapsule.style.display = 'none';
    }
};

// 相簿前後切換邏輯
window.navigateLightbox = function(direction, event) {
    if (event) event.stopPropagation();
    const state = window.lightboxState;
    
    if (direction === -1 && state.currentIndex > 0) {
        state.currentIndex--;
        window.updateLightboxView();
    } else if (direction === 1 && state.currentIndex < state.images.length - 1) {
        state.currentIndex++;
        window.updateLightboxView();
    }
};

// 工具列按鈕動作處理器
window.lightboxAction = function(action, event) {
    if (event) event.stopPropagation();
    const state = window.lightboxState;
    const target = state.isDomMode ? document.getElementById('lightbox-active-mermaid') : document.getElementById('lightbox-img');
    if (!target) return;

    if (action === 'zoom-in') {
        state.zoom = Math.min(state.zoom + 0.5, state.maxZoom);
    } else if (action === 'zoom-out') {
        state.zoom = Math.max(state.zoom - 0.5, 0.5);
    } else if (action === 'reset' || action === 'center') {
        if(action === 'reset') state.zoom = 1;
        state.x = 0; state.y = 0;
    } else if (action === 'reload') {
        if (state.isDomMode) {
            // ✨ Mermaid 圖表重整邏輯
            const activeMermaid = document.getElementById('lightbox-active-mermaid');
            if (activeMermaid && window.mermaid) {
                // 1. 核心修復：重整瞬間，先將座標歸零，防止 Mermaid 在縮放狀態下重繪算錯邊界！
                state.zoom = 1;
                state.x = 0;
                state.y = 0;
                activeMermaid.style.transform = 'translate(0px, 0px) scale(1)';
                
                // 2. 加上載入中特效並執行重繪
                activeMermaid.style.opacity = '0.3'; 
                setTimeout(() => {
                    const originalText = decodeURIComponent(activeMermaid.getAttribute('data-original-text') || '');
                    if (originalText) {
                        activeMermaid.removeAttribute('data-processed');
                        activeMermaid.innerHTML = window.processMermaidCssVars(originalText);
                        window.mermaid.run({ querySelector: '#lightbox-active-mermaid' })
                            .catch(e => console.warn('Mermaid reload failed:', e))
                            .finally(() => {
                                window.fitMermaidToLightbox(activeMermaid.querySelector('svg'));
                                activeMermaid.style.opacity = '1';
                            });
                    } else {
                        activeMermaid.style.opacity = '1';
                    }
                }, 150);
            }
            return;
        }
        
        // ✨ 一般圖片重整邏輯
        // 1. 先更新圖片網址，加上時間戳強制繞過瀏覽器快取
        const currentItem = state.images[state.currentIndex];
        currentItem.src = window.withRetryParam(currentItem.src);
        
        // 2. 再呼叫 update 引擎，讓它用「帶有新時間戳的網址」去重置畫面與座標並載入
        window.updateLightboxView();
        return;
    } else if (action === 'new-tab') {
        if (state.isDomMode) return;
        
        // ✨ 還原：PWA 繼續使用最強的 Blob 呼叫原生瀏覽器！
        if (window.isPWAEnvironment()) {
            window.triggerSecureDownload(target.src, 'image.webp', true);
        } else {
            window.open(target.src, '_blank');
        }
        return;
    }
    
    target.style.transform = `translate(${state.x}px, ${state.y}px) scale(${state.zoom})`;
};

// ✨ 手機版工具列開關
window.toggleLightboxTools = function(event) {
    if (event) event.stopPropagation();
    const toolbox = document.getElementById('lightbox-toolbox');
    const btn = event ? event.currentTarget : null; // ✨ 抓取被點擊的按鈕
    
    if (toolbox) {
        toolbox.classList.toggle('is-open');
        syncLightboxToolboxInteraction();
        if (btn) btn.classList.toggle('is-active'); // ✨ 同步切換狀態
    }
};

window.closeLightbox = function() {
    const lightboxModal = document.getElementById('lightbox-modal');
    const toolbox = document.getElementById('lightbox-toolbox');
    const toggleBtn = document.querySelector('.toolbox-toggle-btn'); // ✨ 抓取按鈕
    
    // ✨ 修正 1：只在「畫廊相簿模式 (activeGallery)」下執行水平置中，
    // 單張圖片絕對不觸發任何捲動！且改用 gallery.scrollTo 僅移動水平捲軸，徹底防止外層頁面上下跑掉！
    const state = window.lightboxState;
    if (state && !state.isDomMode && state.activeGallery) {
        const gallery = state.activeGallery;
        const targetFig = state.images[state.currentIndex]?.figure;
        if (targetFig && gallery.scrollWidth > gallery.clientWidth) {
            window.centerHorizontalItem(gallery, targetFig);
        }
    }

    if (lightboxModal) {
        setInteractiveLayer(lightboxModal, false, 'is-active');
        if (toolbox) toolbox.classList.remove('is-open');
        syncLightboxToolboxInteraction();
        if (toggleBtn) toggleBtn.classList.remove('is-active'); // ✨ 關閉時拔除狀態
        
        clearTimeout(lightboxModal._closeCleanupTimer);
        lightboxModal._closeCleanupTimer = setTimeout(() => {
            if (lightboxModal.classList.contains('is-active')) return;
            const lightboxImg = document.getElementById('lightbox-img');
            if (lightboxImg) {
                // ✨ 核心修復 2：關閉前先拔掉 onerror 監聽，並使用 removeAttribute
                // 避免單純把 src 設為 "" 時，引發瀏覽器底層的誤判報錯！
                lightboxImg.onerror = null;
                lightboxImg.removeAttribute('src');
                lightboxImg.classList.remove('is-broken');
                delete lightboxImg.dataset.isBroken;
            }
            const backdrop = document.getElementById('lightbox-backdrop');
            if (backdrop) backdrop.removeAttribute('src');
            const caption = document.getElementById('lightbox-caption');
            if (caption) caption.innerText = "";
            
            // 清理 Mermaid 記憶體
            const customDom = document.getElementById('lightbox-custom-dom');
            if (customDom) customDom.innerHTML = "";
            window.lightboxState.isDomMode = false;
        }, 300);
    }
    if (document.activeElement) document.activeElement.blur();
};

window.downloadLightboxImage = async function() {
        const img = document.getElementById('lightbox-img');
        if (!img || !img.src) return;
        const url = img.src;
        const fileName = url.substring(url.lastIndexOf('/') + 1).split('?')[0] || 'download_image.jpg';
        
        window.triggerSecureDownload(url, fileName);
    };

// ==========================================
// ✨ 智慧分流下載器 (自動判斷當前是圖片還是 Mermaid 圖表)
// ==========================================
window.handleLightboxDownload = function(btn) {
    const state = window.lightboxState;
    
    if (state && state.isDomMode) {
        // 如果目前在 Lightbox 裡看的是 Mermaid 圖表，呼叫 PNG 下載引擎
        window.downloadMermaidPNG(btn);
    } else {
        // 如果看的是一般圖片，呼叫原本的圖片下載引擎
        window.downloadLightboxImage();
    }
};

// ==========================================
// ✨ 新增：動態非同步引入 Mermaid 引擎 (ESM 模組)
// ==========================================
window.mermaid = null;
window.getThemeScheme = function(theme) {
    const meta = CONFIG.THEME_META && CONFIG.THEME_META[theme];
    if (meta && (meta.scheme === 'dark' || meta.scheme === 'light')) return meta.scheme;
    const rootScheme = document.documentElement.getAttribute('data-theme-scheme')
        || getComputedStyle(document.documentElement).getPropertyValue('color-scheme').trim();
    if (rootScheme === 'dark' || rootScheme === 'light') return rootScheme;
    return theme === 'light' ? 'light' : 'dark';
};
window.initMermaidWithTheme = function(theme) {
    const scheme = window.getThemeScheme(theme);
    window.mermaid.initialize({
        startOnLoad: false,
        theme: scheme === 'dark' ? 'dark' : 'default',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans TC", sans-serif',
        securityLevel: 'loose',
        useMaxWidth: false,
        flowchart: {
            padding: 15,
            htmlLabels: false
        }
    });
};
import('https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs').then(m => {
    window.mermaid = m.default;
    const currentTheme = document.documentElement.getAttribute('data-theme') || CONFIG.DEFAULT_THEME;
    window.initMermaidWithTheme(currentTheme);
}).catch(err => console.error("Mermaid 引擎載入失敗:", err));

// ==========================================
// ✨ Mermaid CSS 變數轉譯引擎 (將 var 與 rgba 轉為標準 Hex 色碼)
// ==========================================
window.processMermaidCssVars = function(text) {
    // 1. 物理超渡隱形空白 (避免全形空白報錯)
    let processed = text.replace(/[\u00A0\u3000]/g, ' ');

    // 2. 將 var(--xxx) 替換為當下實際的 CSS 數值 (從根目錄抓取)
    processed = processed.replace(/var\((--[^,)]+)(?:,[^)]+)?\)/g, (match, varName) => {
        let val = getComputedStyle(document.documentElement).getPropertyValue(varName.trim()).trim();
        return val || match;
    });

    // 3. 將 rgba() / rgb() 轉為 Mermaid 100% 支援的 8/6 碼 Hex 色碼
    processed = processed.replace(/rgba?\(([^)]+)\)/g, (match, inner) => {
        let parts = inner.split(',').map(s => s.trim());
        if (parts.length >= 3) {
            let r = parseInt(parts[0]);
            let g = parseInt(parts[1]);
            let b = parseInt(parts[2]);
            let a = parts.length >= 4 ? parseFloat(parts[3]) : 1;
            
            // 轉換 RGB 為 6 碼 Hex
            let hex = "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase();
            // 若有透明度，轉換 Alpha 頻道為後 2 碼 Hex
            if (a < 1) {
                let alphaHex = Math.round(a * 255).toString(16).padStart(2, '0').toUpperCase();
                hex += alphaHex;
            }
            return hex;
        }
        return match;
    });

    return processed;
};

// ==========================================
// ✨ Mermaid 自適應比例引擎 (支援動態 Max-Height 與強制高度拖曳)
// ==========================================
window.applyMermaidAspectRatio = function(mermaidDiv) {
    const svg = mermaidDiv.querySelector('svg');
    const wrapper = mermaidDiv.closest('.mermaid-wrapper');
    const container = mermaidDiv.closest('.mermaid-container');
    if (!svg || !wrapper || !container) return;

    const customH = wrapper.getAttribute('data-custom-height');
    
    // 🔥 拔除錯誤的 aspectRatio 設定，讓 Padding 空間真正釋放！
    // 讓高度回歸自然流動 (auto)，瀏覽器會自動包覆 SVG 並完美保留 1.5rem 的上下左右留白。
    wrapper.style.aspectRatio = 'auto';
    wrapper.style.width = '100%';
    wrapper.style.height = 'auto';
    wrapper.style.overflow = 'hidden'; 
    
    if (customH) {
        // 如果有指定 h，將其作為最大高度限制
        // 👉 在手機上：自然高度若小於 customH，完美等比縮放。
        // 👉 在大螢幕：自然高度若超過 customH，高度被鎖死，轉為可拖曳的視窗。
        wrapper.style.maxHeight = `${customH}px`;
    } else {
        wrapper.style.maxHeight = 'none';
    }

    // 內部圖表維持 100% 寬度自然流動
    mermaidDiv.style.width = '100%';
    mermaidDiv.style.height = 'auto';
    mermaidDiv.style.transform = `translate(0px, 0px) scale(1)`;
    container.dataset.x = 0; 
    container.dataset.y = 0; 

    // 解放 SVG 本體：拔除 Mermaid 寫死的絕對像素
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    svg.style.width = '100%';
    svg.style.height = 'auto';
    svg.style.maxWidth = 'none'; 
    svg.style.display = 'block';
};

// ==========================================
// ✨ 全域 Mermaid 渲染引擎 (自動修復大小自適應與高度裁切)
// ==========================================
window._mermaidRetryCount = 0;
window.renderAllMermaidCharts = function(rootElement = document, onComplete = null) {
    if (window.mermaid) {
        const charts = Array.from(rootElement.querySelectorAll('.mermaid'));
        if (!charts.length) { if (onComplete) onComplete(); return; }
        const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
        window.initMermaidWithTheme(currentTheme);
        // 已渲染的 SVG 不再當成 Mermaid 原始碼；單圖重整會自行還原原文。
        
        return window.mermaid.run({ nodes: charts })
        .catch(e => console.warn('Mermaid 語法錯誤:', e))
        .finally(() => {
            // ✨ 核心修復：強制 SVG 補上 height: auto，解決大小自適應錯亂
            rootElement.querySelectorAll('.mermaid.is-mermaid-pending').forEach(el => {
                el.classList.remove('is-mermaid-pending');
                el.style.minHeight = '';
                el.style.maxHeight = '';
            });
            rootElement.querySelectorAll('.mermaid svg').forEach(svg => {
                svg.style.maxWidth = '100%'; svg.style.height = 'auto';
            });
            rootElement.querySelectorAll('.mermaid').forEach(el => window.applyMermaidAspectRatio(el));
            window.initMermaidDrag(rootElement);
            
            if (onComplete) onComplete();
        });
    } else if (window._mermaidRetryCount < 10) {
        window._mermaidRetryCount++;
        setTimeout(() => window.renderAllMermaidCharts(rootElement, onComplete), 300);
    } else {
        console.warn("Mermaid 引擎載入超時，放棄渲染。");
    }
};

// ✨ 序列單張渲染與捲近懶載入（避免多張圖同時阻塞首屏或並發呼叫 mermaid.run 衝突）
window._mermaidRenderQueue = Promise.resolve();
window._renderSingleMermaidChart = function(chartEl, onComplete = null) {
    if (!chartEl || !chartEl.isConnected) {
        if (onComplete) onComplete();
        return Promise.resolve();
    }
    if (chartEl.getAttribute('data-processed') === 'true') {
        chartEl.classList.remove('is-mermaid-pending');
        if (onComplete) onComplete();
        return Promise.resolve();
    }
    const runTask = () => {
        if (!chartEl.isConnected || chartEl.getAttribute('data-processed') === 'true') {
            chartEl.classList.remove('is-mermaid-pending');
            if (onComplete) onComplete();
            return Promise.resolve();
        }
        const runWithRetry = (attempt = 0) => {
            if (!chartEl.isConnected) return Promise.resolve();
            if (!window.mermaid) {
                if (attempt < 10) {
                    return new Promise(resolve => setTimeout(() => resolve(runWithRetry(attempt + 1)), 300));
                }
                console.warn("Mermaid 引擎載入超時，放棄渲染。");
                chartEl.classList.remove('is-mermaid-pending');
                if (onComplete) onComplete();
                return Promise.resolve();
            }
            const wrapper = chartEl.closest('.mermaid-wrapper');
            const scroller = chartEl.closest('.modal-content');
            const prevHeight = wrapper ? wrapper.offsetHeight : 0;
            const currentTheme = document.documentElement.getAttribute('data-theme') || 'light';
            window.initMermaidWithTheme(currentTheme);
            return window.mermaid.run({ nodes: [chartEl] })
                .catch(e => console.warn('Mermaid 語法錯誤:', e))
                .finally(() => {
                    chartEl.classList.remove('is-mermaid-pending');
                    chartEl.style.minHeight = '';
                    chartEl.style.maxHeight = '';
                    const svg = chartEl.querySelector('svg');
                    if (svg) {
                        svg.style.maxWidth = '100%';
                        svg.style.height = 'auto';
                    }
                    window.applyMermaidAspectRatio(chartEl);
                    if (wrapper && scroller && prevHeight > 0 && !window._isAnchorScrollActive) {
                        const delta = wrapper.offsetHeight - prevHeight;
                        if (Math.abs(delta) >= 1) {
                            const topBar = scroller.querySelector('.modal-top-bar');
                            const topEdge = scroller.getBoundingClientRect().top + (topBar ? topBar.offsetHeight : 0);
                            if (wrapper.getBoundingClientRect().top < topEdge) {
                                scroller.scrollTop += delta;
                            }
                        }
                    }
                    const container = chartEl.closest('.mermaid-container') || chartEl.parentElement || document;
                    window.initMermaidDrag(container);
                    if (onComplete) onComplete();
                });
        };
        return runWithRetry(0);
    };
    window._mermaidRenderQueue = window._mermaidRenderQueue.then(runTask, runTask);
    return window._mermaidRenderQueue;
};

window.observeLazyMermaidCharts = function(rootElement = document, options = {}) {
    if (!rootElement || typeof rootElement.querySelectorAll !== 'function') return;
    const charts = Array.from(rootElement.querySelectorAll('.mermaid'))
        .filter(el => el.getAttribute('data-processed') !== 'true');
    if (!charts.length) return;
    if (options.eager || typeof IntersectionObserver !== 'function') {
        window.renderAllMermaidCharts(rootElement, options.onComplete || null);
        return;
    }
    charts.forEach(el => {
        el.classList.add('is-mermaid-pending');
        const wrapper = el.closest('.mermaid-wrapper');
        const customH = wrapper && Number(wrapper.getAttribute('data-custom-height'));
        if (customH && customH > 0) {
            const px = `${Math.max(120, Math.round(customH))}px`;
            el.style.minHeight = px;
            el.style.maxHeight = px;
        }
    });
    const scrollRoot = options.scrollRoot || document.querySelector('.modal-content') || null;
    const obs = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            const target = entry.target;
            obs.unobserve(target);
            window._renderSingleMermaidChart(target);
        });
    }, { root: scrollRoot, rootMargin: options.rootMargin || '400px 0px', threshold: 0.01 });
    charts.forEach(el => obs.observe(el));
    if (typeof window.registerArticleObserver === 'function') {
        window.registerArticleObserver(obs);
    }
};

// ==========================================
// ✨ Mermaid 專業控制台引擎
// ==========================================
window.zoomMermaid = function(btn, action) {
    const container = btn.closest('.mermaid-container');
    const mermaidDiv = container.querySelector('.mermaid');
    if (!mermaidDiv) return;

    let zoom = parseFloat(container.dataset.zoom) || 1;
    let x = parseFloat(container.dataset.x) || 0;
    let y = parseFloat(container.dataset.y) || 0;

    if (action === 'reset') {
        zoom = 1; x = 0; y = 0;
    } else if (action === 'center') {
        // ✨ 新增：只將座標歸零，但不改變目前的縮放倍率
        x = 0; y = 0;
    } else if (action === 'zoom-in') {
        zoom = Math.min(zoom + 0.5, 3);
    } else if (action === 'zoom-out') {
        zoom = Math.max(0.5, zoom - 0.5);
    }

    container.dataset.zoom = zoom;
    container.dataset.x = x;
    container.dataset.y = y;
    mermaidDiv.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
};

// ==========================================
// ✨ Mermaid 重新整理引擎 (主動重繪 + 瞬間歸零防跑版)
// ==========================================
window.reloadMermaid = function(btn) {
    const container = btn.closest('.mermaid-container');
    const wrapper = container.querySelector('.mermaid-wrapper');
    const mermaidDiv = container.querySelector('.mermaid');
    if (!mermaidDiv || !wrapper) return;

    // 1. 重置數據狀態
    container.dataset.zoom = 1;
    container.dataset.x = 0;
    container.dataset.y = 0;
    
    // 🔥 2. 核心防跑版修復：鎖定外層 Wrapper 的實際尺寸！
    const rect = wrapper.getBoundingClientRect();
    wrapper.style.minHeight = `${rect.height}px`;
    
    // 強制「瞬間」歸零，拔除所有 CSS 動畫過渡
    mermaidDiv.style.transition = 'none';
    mermaidDiv.style.transform = 'translate(0px, 0px) scale(1)';
    
    // 強制瀏覽器立刻重繪 (Reflow)
    void mermaidDiv.offsetWidth; 
    mermaidDiv.style.opacity = '0.3';
    
    setTimeout(() => {
        const originalText = decodeURIComponent(mermaidDiv.getAttribute('data-original-text') || '');
        if (originalText) {
            mermaidDiv.removeAttribute('data-processed');
            mermaidDiv.innerHTML = window.processMermaidCssVars(originalText);
            
            // ✨ 直接呼叫全域引擎，利用 onComplete 進行完美收尾！
            window.renderAllMermaidCharts(container, () => {
                wrapper.style.minHeight = ''; 
                mermaidDiv.style.opacity = '1';
                mermaidDiv.style.transition = 'transform 0.15s var(--ease-smooth)';
            });
        } else {
            mermaidDiv.style.opacity = '1';
            mermaidDiv.style.transition = 'transform 0.15s var(--ease-smooth)';
            wrapper.style.minHeight = '';
        }
    }, 50); 
};

window.fitMermaidToLightbox = function(svg) {
    if (!svg) return;
    const vb = svg.getAttribute('viewBox');
    if (!vb) return;
    const [, , vbW, vbH] = vb.trim().split(/[\s,]+/).map(Number);
    if (vbW > 0 && vbH > 0) {
        const maxW = window.innerWidth * 0.85;
        const maxH = window.innerHeight - 220;
        const fitScale = Math.min(maxW / vbW, maxH / vbH, 1.5);
        svg.style.width = `${Math.round(Math.max(Math.min(vbW * fitScale, maxW), Math.min(280, maxW)))}px`;
        svg.style.height = 'auto';
    }
};

// ✨ 全新：完美偽裝成 Lightbox 的 Mermaid 全螢幕引擎
window.fullscreenMermaid = function(btn) {
    const container = btn.closest('.mermaid-container');
    const mermaidDiv = container.querySelector('.mermaid');
    const titleNode = container.querySelector('.mermaid-title');
    if (!mermaidDiv) return;

    const lightboxModal = document.getElementById('lightbox-modal');
    const lightboxWrapper = document.querySelector('.lightbox-img-wrapper');
    
    // 1. 動態建立一個專屬的 DOM 容器放在 Lightbox 裡
    let customContainer = document.getElementById('lightbox-custom-dom');
    if (!customContainer) {
        customContainer = document.createElement('div');
        customContainer.id = 'lightbox-custom-dom';
        customContainer.style.cssText = 'display: none; position: absolute; inset: 0; width: 100%; height: 100%; align-items: center; justify-content: center; pointer-events: none;';
        lightboxWrapper.appendChild(customContainer);
    }

    // 2. 完美克隆圖表，並根據 SVG 的 viewBox 計算不撐破畫面的最佳初始尺寸
    const clonedMermaid = mermaidDiv.cloneNode(true);
    clonedMermaid.id = 'lightbox-active-mermaid';
    clonedMermaid.className = 'lightbox-mermaid-clone';
    clonedMermaid.style.width = '';
    clonedMermaid.style.height = '';
    clonedMermaid.style.transform = 'translate(0px, 0px) scale(1)';

    window.fitMermaidToLightbox(clonedMermaid.querySelector('svg'));
    
    customContainer.innerHTML = '';
    customContainer.appendChild(clonedMermaid);

    // 3. 設定 Lightbox 狀態，加上 isDomMode 隱藏屬性
    window.lightboxState = { 
        images: [{ src: '', caption: titleNode ? titleNode.innerText : "Mermaid 流程圖" }], 
        currentIndex: 0, 
        zoom: 1, 
        x: 0, 
        y: 0,
        maxZoom: 5, // 圖表允許放得更大
        isDomMode: true
    };

    setInteractiveLayer(lightboxModal, true, 'is-active');
    window.updateLightboxView();
};

// ==========================================
// ✨ Mermaid 專業控制台引擎 (支援手機點擊與桌機絲滑拖曳)
// ==========================================
window.initMermaidDrag = function(rootElement = document) {
    const containers = Array.from(rootElement.querySelectorAll('.mermaid-container'));
    if (rootElement.classList?.contains('mermaid-container')) containers.unshift(rootElement);
    containers.forEach(container => {
        const wrapper = container.querySelector('.mermaid-wrapper');
        const mermaidDiv = container.querySelector('.mermaid');
        if (!wrapper || !mermaidDiv || container._mermaidDragWrapper === wrapper) return;
        container._mermaidDragWrapper = wrapper;
        container.classList.add('drag-initialized');

        // ✨ 觸控版專屬：點擊直接進入大圖預覽
        wrapper.addEventListener('click', (e) => {
            // 將原本的寬度判斷改為觸控裝置判斷
            if (document.body.classList.contains('is-touch-device')) {
                const btn = container.querySelector('.mermaid-btn[onclick*="fullscreenMermaid"]');
                if (btn) btn.click();
            }
        });

        let isDragging = false;
        let startX = 0, startY = 0;
        let animationFrameId = null; // 用於高更新率螢幕的效能優化

        // 1. 滑鼠與觸控平移 (Pan)
        wrapper.addEventListener('pointerdown', (e) => {
            if (document.body.classList.contains('is-touch-device')) return;
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            
            isDragging = true;
            wrapper.classList.add('is-dragging'); // ✨ 核心：掛上 class 瞬間拔除 CSS 動畫
            wrapper.style.cursor = 'grabbing';
            
            startX = e.clientX - (parseFloat(container.dataset.x) || 0);
            startY = e.clientY - (parseFloat(container.dataset.y) || 0);
            
            if (wrapper.setPointerCapture) wrapper.setPointerCapture(e.pointerId);
        });

        wrapper.addEventListener('pointermove', (e) => {
            if (!isDragging) return;
            
            let x = e.clientX - startX;
            let y = e.clientY - startY;
            container.dataset.x = x;
            container.dataset.y = y;
            const zoom = parseFloat(container.dataset.zoom) || 1;
            
            // ✨ 核心：使用 requestAnimationFrame 確保拖曳時畫面不撕裂
            if (animationFrameId) cancelAnimationFrame(animationFrameId);
            animationFrameId = requestAnimationFrame(() => {
                mermaidDiv.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
            });
        });

        const endDrag = (e) => {
            if (isDragging) {
                isDragging = false;
                wrapper.classList.remove('is-dragging'); // ✨ 核心：放開滑鼠時把 CSS 動畫還回去
                wrapper.style.cursor = 'grab';
                
                if (wrapper.releasePointerCapture) wrapper.releasePointerCapture(e.pointerId);
                if (animationFrameId) cancelAnimationFrame(animationFrameId);
            }
        };

        wrapper.addEventListener('pointerup', endDrag);
        wrapper.addEventListener('pointercancel', endDrag);

        // 2. 滾輪對準游標中心縮放
        let mermaidWheelTimer = null;
        wrapper.addEventListener('wheel', (e) => {
            if (document.body.classList.contains('is-touch-device')) return;
            e.preventDefault();
            let zoom = parseFloat(container.dataset.zoom) || 1;
            let x = parseFloat(container.dataset.x) || 0;
            let y = parseFloat(container.dataset.y) || 0;

            const delta = e.deltaY < 0 ? 1 : -1;
            let newZoom = Math.max(0.5, Math.min(zoom * (1 + delta * 0.15), 3));

            const rect = wrapper.getBoundingClientRect();
            const mouseX = e.clientX - rect.left - rect.width / 2;
            const mouseY = e.clientY - rect.top - rect.height / 2;

            const ratio = newZoom / zoom - 1;
            x -= (mouseX - x) * ratio;
            y -= (mouseY - y) * ratio;

            container.dataset.zoom = newZoom;
            container.dataset.x = x;
            container.dataset.y = y;
            wrapper.classList.add('is-dragging');
            clearTimeout(mermaidWheelTimer);
            mermaidWheelTimer = setTimeout(() => { if (!isDragging) wrapper.classList.remove('is-dragging'); }, 120);
            if (animationFrameId) cancelAnimationFrame(animationFrameId);
            animationFrameId = requestAnimationFrame(() => {
                mermaidDiv.style.transform = `translate(${x}px, ${y}px) scale(${newZoom})`;
            });
        }, { passive: false });
    });
};

// ==========================================
// ✨ Mermaid 圖表：一鍵下載高清 PNG 引擎 (相容文章內頁與 Lightbox 全螢幕模式)
// ==========================================
window.downloadMermaidPNG = function(btn) {
    let svgEl = null;
    let fileName = 'diagram.png';

    // ✨ 智慧判斷：檢查這個按鈕是在 Lightbox 裡面，還是文章一般的工具列裡
    const lightboxModal = document.getElementById('lightbox-modal');
    const isInsideLightbox = lightboxModal && lightboxModal.contains(btn);

    if (isInsideLightbox) {
        // 模式 A：在 Lightbox 全螢幕檢視中點擊下載
        const customDom = document.getElementById('lightbox-custom-dom');
        if (customDom) {
            svgEl = customDom.querySelector('svg');
        }
        const captionEl = document.getElementById('lightbox-caption');
        if (captionEl && captionEl.innerText) {
            fileName = `${captionEl.innerText.trim()}.png`;
        }
    } else {
        // 模式 B：在文章內頁的工具列點擊下載
        const container = btn.closest('.mermaid-container');
        if (container) {
            svgEl = container.querySelector('.mermaid svg');
            const titleEl = container.querySelector('.mermaid-title');
            if (titleEl) {
                fileName = `${titleEl.innerText.trim()}.png`;
            }
        }
    }

    if (!svgEl) return;

    // 1. 複製一份 SVG 進行處理
    const clonedSvg = svgEl.cloneNode(true);
    if (!clonedSvg.getAttribute('xmlns')) clonedSvg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    
    // 取得 SVG 的真實寬高 (用來設定畫布尺寸)
    const viewBox = clonedSvg.getAttribute('viewBox');
    let width = parseInt(clonedSvg.getAttribute('width')) || svgEl.getBoundingClientRect().width || 800;
    let height = parseInt(clonedSvg.getAttribute('height')) || svgEl.getBoundingClientRect().height || 600;
    
    if (viewBox) {
        const [, , w, h] = viewBox.split(' ').map(Number);
        width = w || width;
        height = h || height;
    }

    // 2. 序列化 SVG 並轉為 Data URL
    const serializer = new XMLSerializer();
    let svgString = serializer.serializeToString(clonedSvg);
    const encodedData = encodeURIComponent(svgString)
        .replace(/'/g, '%27')
        .replace(/"/g, '%22');
    const svgUrl = 'data:image/svg+xml;charset=utf-8,' + encodedData;

    // 3. 利用 Image 物件將 SVG 畫到 Canvas 上
    const img = new Image();
    img.onload = () => {
        // ✨ 設定放大倍率為 3 倍，輸出超高清 Retina 解析度
        const scale = 3; 
        const canvas = document.createElement('canvas');
        canvas.width = width * scale;
        canvas.height = height * scale;
        
        const ctx = canvas.getContext('2d');
        
        // ✨ 智慧背景色補全：從主題 CSS 變數讀取背景色，防止 PNG 變透明導致字看不見！
        const currentTheme = document.documentElement.getAttribute('data-theme') || CONFIG.DEFAULT_THEME;
        const currentScheme = window.getThemeScheme ? window.getThemeScheme(currentTheme) : (currentTheme === 'light' ? 'light' : 'dark');
        const rootStyles = getComputedStyle(document.documentElement);
        const themeBg = rootStyles.getPropertyValue(currentScheme === 'dark' ? '--bg' : '--card').trim()
            || rootStyles.getPropertyValue('--bg').trim();
        ctx.fillStyle = themeBg || (currentScheme === 'dark' ? '#020617' : '#ffffff');
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, width, height);

        // 4. 輸出為 PNG 檔案並下載
        canvas.toBlob((blob) => {
            const url = URL.createObjectURL(blob);
            
            // ✨ 統一使用創建 a 標籤來點擊 Blob 網址，絕對不要使用 window.open
            const a = document.createElement('a');
            a.style.display = 'none';
            a.href = url;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            
            setTimeout(() => {
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
            }, 100);
            
            const isPWA = window.isPWAEnvironment();
            if (!isPWA) {
                window.triggerHaptic('success');
                if (window.showSystemToast) {
                     window.showSystemToast('SUCCESS', '圖表已下載', fileName, 3000, 'success');
                }
            }
        }, 'image/png', 1.0);
    };
    img.src = svgUrl;
};

// ==========================================
// ✨ 7. PDF 專用隱形重試載入器 (Background Image Retry Engine)
// ==========================================
window.executePdfImageRetry = function(img, retryUrl) {
    const coverDiv = img.closest('.pdf-mobile-cover');
    const fallback = coverDiv.querySelector('.pdf-fallback-wrapper');
    const floatBtn = coverDiv.querySelector('.pdf-floating-btn');
    const brokenIcon = fallback ? fallback.querySelector('.pdf-status-icon.broken') : null;
    const loadingIcon = fallback ? fallback.querySelector('.pdf-status-icon.loading') : null;
    const hintOverlay = coverDiv.querySelector('.pdf-first-time-overlay');

    if (brokenIcon) brokenIcon.style.display = 'none';
    if (loadingIcon) loadingIcon.style.display = 'block';

    const bgImg = new Image();
    bgImg.onload = function() {
        img.src = retryUrl;
        img.style.display = 'block';
        img.classList.remove('is-loading');
        if (floatBtn) floatBtn.style.display = '';
        if (fallback) fallback.style.display = 'none';
        
        if (hintOverlay && sessionStorage.getItem('sys_pdf_hint_seen') !== 'true') {
            hintOverlay.style.display = 'flex';
        }
        
        if (brokenIcon) brokenIcon.style.display = 'block';
        if (loadingIcon) loadingIcon.style.display = 'none';
    };
    bgImg.onerror = function() {
        img.dataset.isPermanentBroken = 'true';
        if (brokenIcon) brokenIcon.style.display = 'block';
        if (loadingIcon) loadingIcon.style.display = 'none';
    };
    setTimeout(() => { bgImg.src = retryUrl; }, 500);
};

// ==========================================
// ✨ 專屬：PDF 首次引導遮罩解除引擎 (Session 級別)
// ==========================================
// 網頁一載入，立刻檢查「本次瀏覽期間」是否已經點擊過 PDF
if (sessionStorage.getItem('sys_pdf_hint_seen') === 'true') {
    document.documentElement.classList.add('pdf-hint-dismissed');
}

window.dismissPdfHint = function() {
    // 🔥 拔除 if 檢查，無論如何只要函式觸發就銷毀畫面上的遮罩！
    sessionStorage.setItem('sys_pdf_hint_seen', 'true');
    document.documentElement.classList.add('pdf-hint-dismissed');
    document.querySelectorAll('.pdf-first-time-overlay').forEach(el => {
        el.style.opacity = '0';
        setTimeout(() => el.remove(), 400); 
    });
};

// ==========================================
// ✨ 專屬：PDF 縮圖背景無縫重試引擎
// ==========================================
window.handlePdfPosterError = function(img) {
    const coverDiv = img.closest('.pdf-mobile-cover');
    if (!coverDiv || img.dataset.isPermanentBroken) return;

    const floatBtn = coverDiv.querySelector('.pdf-floating-btn');
    const fallback = coverDiv.querySelector('.pdf-fallback-wrapper');
    const brokenIcon = fallback ? fallback.querySelector('.pdf-status-icon.broken') : null;
    const loadingIcon = fallback ? fallback.querySelector('.pdf-status-icon.loading') : null;
    const hintOverlay = coverDiv.querySelector('.pdf-first-time-overlay'); // 🔥 抓取遮罩

    // 1. 紀錄原始網址供重試使用
    if (!img.dataset.retrySrc) img.dataset.retrySrc = img.src;

    // 2. 發生錯誤時，立刻切換至 Fallback 降級版面
    img.style.display = 'none';
    img.classList.remove('is-loading');
    if (floatBtn) floatBtn.style.display = 'none';
    if (fallback) fallback.style.display = 'flex';
    if (hintOverlay) hintOverlay.style.display = 'none'; // 🔥 第一時間強制隱藏遮罩，防止重疊！

    // 3. 背景隱形重試機制：最多重試 1 次
    let retryCount = parseInt(img.dataset.retryCount || '0');
    if (retryCount < 1) {
        img.dataset.retryCount = (retryCount + 1).toString();
        const retryUrl = window.withRetryParam(img.dataset.retrySrc);
        
        // 🔥 直接呼叫共用引擎
        window.executePdfImageRetry(img, retryUrl);
    } else {
        img.dataset.isPermanentBroken = 'true';
        if (brokenIcon) brokenIcon.style.display = 'block';
        if (loadingIcon) loadingIcon.style.display = 'none';
    }
};

// ✨ 統一重新載入引擎 (同時重整 iframe 與手機縮圖)
window.reloadPdfContainer = function(btn) {
    const container = btn.closest('.pdf-container');
    if (!container) return;

    // 1. 重整桌機版 iframe
    const ifr = container.querySelector('iframe');
    if (ifr) {
        const orig = ifr.src;
        ifr.src = '';
        setTimeout(() => ifr.src = orig, 100);
    }

    // 2. 重整手機版縮圖
    const img = container.querySelector('.pdf-poster-img');
    if (img) {
        const coverDiv = container.querySelector('.pdf-mobile-cover');
        const fallback = coverDiv.querySelector('.pdf-fallback-wrapper');
        const floatBtn = coverDiv.querySelector('.pdf-floating-btn');
        const hintOverlay = coverDiv.querySelector('.pdf-first-time-overlay'); // 🔥 抓取遮罩

        delete img.dataset.isPermanentBroken;
        img.dataset.retryCount = '0';
        
        const retryUrl = window.withRetryParam(img.dataset.retrySrc || img.src, 'manual_retry');

        const isBroken = fallback && window.getComputedStyle(fallback).display !== 'none';

        if (isBroken) {
            // 🔥 直接呼叫共用引擎
            window.executePdfImageRetry(img, retryUrl);
        } else {
            if (fallback) fallback.style.display = 'none';
            img.style.display = 'block';
            img.classList.add('is-loading');
            if (floatBtn) floatBtn.style.display = ''; 
            img.src = retryUrl;
        }
    }
};

// ==========================================
// ✨ 輔助函數：渲染 PDF 嵌入框架 (動態高度預覽版)
// ==========================================
function renderPDFIframe(href, altText, posterUrl = '', ar = '') {
    let customHeight = "600px";
    const hMatch = href.match(/[?&]h=(\d+)/i);
    if (hMatch) customHeight = hMatch[1] + "px";
    
    const esc = window.escapeHtml;
    const safePdfHref = window.isSafeHref(href) ? String(href) : '';
    const pdfTitle = String(altText || 'Document.pdf');
    const escHref = esc(safePdfHref);
    const escTitle = esc(pdfTitle);
    const escPoster = posterUrl && window.isSafeHref(posterUrl) ? esc(posterUrl) : '';

    const coverStyle = ar ? ` style="aspect-ratio: ${esc(ar)}; width: 100%; height: auto;"` : '';
    const iframeStyle = `height: ${esc(customHeight)}; width: 100%; border: none; display: block; background: var(--bg);`;

    const posterHtml = escPoster
        ? `<img src="${escPoster}" class="pdf-poster-img is-loading" alt="PDF Cover" onload="this.classList.remove('is-loading')" onerror="window.handlePdfPosterError(this)"${coverStyle}>`
        : '';

    // 🔥 修復 2：讓 Fallback 錯誤頁面框框也完美繼承算好的長寬比例！
    const fallbackArStyle = ar ? ` aspect-ratio: ${ar}; width: 100%; height: auto;` : '';
    const fallbackStyle = (posterUrl ? 'display: none;' : 'display: flex;') + fallbackArStyle;

    // ✨ 準備三種 SVG 圖示，確保它們的尺寸完全一致 (64x64)，這樣切換時就絕對不會位移！
    const genericDocSvg = GLOBAL_SVGS.docIconLg.replace('width="20" height="20"', 'class="pdf-status-icon generic" width="64" height="64" style="opacity: 0.5; margin-bottom: 1.2rem;"');
    const brokenImgSvg = `<svg class="pdf-status-icon broken" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="opacity: 0.5; margin-bottom: 1.2rem; ${posterUrl ? '' : 'display: none;'}"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline><line x1="3" y1="3" x2="21" y2="21"></line></svg>`;
    const loadingSvg = `<svg class="pdf-status-icon loading" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="opacity: 0.5; margin-bottom: 1.2rem; transform-origin: center center; animation: lightbox-spin 0.8s linear infinite; display: none;"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>`;

    // 將三個 SVG 疊加在同一個位置
    const fallbackHtml = `
        <div class="pdf-fallback-wrapper" style="${fallbackStyle}">
            <div class="pdf-poster-fallback">
                ${posterUrl ? brokenImgSvg + loadingSvg : genericDocSvg}
            </div>
            <div class="pdf-fallback-text">點擊下方按鈕以檢視或下載 PDF 檔案</div>
            <div class="pdf-hint-capsule">
                ${GLOBAL_SVGS.newTab} 點擊開啟 PDF 操作選單
            </div>
        </div>
    `;

    const firstTimeOverlayHtml = posterUrl ? `
        <div class="pdf-first-time-overlay">
            <div class="pdf-first-time-icon">
                ${GLOBAL_SVGS.newTab}
            </div>
            <div class="pdf-first-time-text">點擊區塊以檢視<br>或下載 PDF 檔案</div>
        </div>
    ` : '';

    return `
    <div class="pdf-container"
        data-pdf-href="${escHref}"
        data-pdf-title="${escTitle}"
        onclick="window.handlePdfContainerClick(this, event)">
        
        <div class="pdf-container-header" onclick="event.stopPropagation();">
            <div class="pdf-container-title">
                ${GLOBAL_SVGS.docIcon}
                <span style="transform: translateY(1px);">${escTitle}</span>
            </div>
            
            <div style="display: flex; gap: 0.5rem; align-items: center;">
                <button class="mermaid-btn" data-tooltip="重新整理" onclick="event.stopPropagation(); window.reloadPdfContainer(this);">
                    ${GLOBAL_SVGS.mermaidReload}
                </button>
                <div class="action-btn-divider desktop-only"></div>
                <button class="mermaid-btn desktop-only" data-tooltip="新分頁開啟" onclick="window.openPdfInNewTab(this, event)">
                    ${GLOBAL_SVGS.newTab16}
                </button>
            </div>
        </div>
        
        <iframe class="pdf-iframe" src="${escHref}" loading="lazy" style="${iframeStyle}">您的瀏覽器不支援 PDF 嵌入。</iframe>
        
        <div class="pdf-mobile-cover">
            ${posterHtml}
            ${fallbackHtml}
            ${posterUrl ? `<button class="zoom-btn floating pdf-floating-btn">${GLOBAL_SVGS.newTab}</button>` : ''}
            ${firstTimeOverlayHtml}
        </div>
    </div>`;
}

window.handlePdfContainerClick = function(containerEl, event) {
    if (!document.body.classList.contains('is-touch-device')) return;
    if (event) event.stopPropagation();
    const overlay = containerEl.querySelector('.pdf-first-time-overlay');
    if (overlay && window.getComputedStyle(overlay).display !== 'none' && window.dismissPdfHint) {
        window.dismissPdfHint();
    }
    const href = containerEl.dataset.pdfHref || '';
    const title = containerEl.dataset.pdfTitle || 'Document.pdf';
    if (href && window.isSafeHref(href)) window.showPdfActionModal(href, title);
};

window.openPdfInNewTab = function(btnEl, event) {
    if (event) event.stopPropagation();
    const containerEl = btnEl && btnEl.closest('.pdf-container');
    const href = containerEl ? (containerEl.dataset.pdfHref || '') : '';
    if (href && window.isSafeHref(href)) window.open(href, '_blank', 'noopener,noreferrer');
};

window.showPdfActionModal = function(href, title) {
    // ✨ 判斷是否為 PWA (Standalone) 模式
    const isPWA = window.isPWAEnvironment();
    
    // 為了完美的 UX：如果是 PWA，我們直接把藍色主按鈕變成「下載」，並隱藏下方的第二顆按鈕
    const viewBtnText = isPWA ? '檢視 PDF 檔案' : '在新視窗檢視 PDF';
    const viewBtnIcon = GLOBAL_SVGS.newTab;
    const downloadBtnDisplay = isPWA ? 'none' : 'flex';

    const { overlay, close } = openActionSheet(`
        <div class="pdf-action-sheet">
            <div class="pdf-drag-handle"></div>
            <div class="pdf-sheet-title">${window.escapeHtml(title || 'Document.pdf')}</div>
            <div class="pdf-sheet-subtitle">PDF DOCUMENT</div>
            <div class="pdf-btn-group">
                <button id="pdf-view-btn" class="pdf-action-btn primary">
                    <span style="width: 20px; height: 20px; display: inline-flex; align-items: center;">${viewBtnIcon}</span>${viewBtnText}
                </button>
                <button id="pdf-download-btn" class="pdf-action-btn secondary" style="display: ${downloadBtnDisplay};">
                    <span style="width: 20px; height: 20px; display: inline-flex; align-items: center;">${GLOBAL_SVGS.download}</span>下載 PDF 檔案
                </button>
                <button id="pdf-modal-close" class="pdf-action-btn cancel">取消</button>
            </div>
        </div>
    `);

    // 綁定事件
    overlay.querySelector('#pdf-view-btn').onclick = () => {
        if (isPWA) {
            // ✨ 聽你的！為了原生的 Safari 工具列，我們換回最強的 Blob 大法！
            window.triggerSecureDownload(href, title, true);
        } else {
            // 普通瀏覽器直接另開分頁即可
            window.open(href, '_blank');
        }
        close();
    };

    if (!isPWA) {
        overlay.querySelector('#pdf-download-btn').onclick = () => {
            // ✨ 單純下載 PDF，傳入 false
            window.triggerSecureDownload(href, title, false);
            close();
        };
    }
};

// ==========================================
// ✨ 自製影片網頁全螢幕引擎 (Web Fullscreen) - 破解 PWA 原生限制與 Modal 封印
// ==========================================
window.toggleWebFullscreen = function(videoEl) {
    if (!videoEl) return;

    const enterCustomWebFullscreen = () => {
        const isPaused = videoEl.paused;

        const placeholder = document.createElement('div');
        placeholder.className = 'video-fs-placeholder';

        videoEl._fsPlaceholder = placeholder;
        videoEl.parentNode.insertBefore(placeholder, videoEl);
        document.body.appendChild(videoEl); // ✨ 瞬間搬家到最高層級

        videoEl.classList.add('is-web-fullscreen');
        window.lockScroll(); // 鎖定背景捲動

        // 防止全螢幕觀看時上下滑動喚出瀏覽器工具列，同時保留底部 72px 原生進度條拖曳區
        if (!videoEl._fsTouchGuard) {
            videoEl._fsTouchGuard = (e) => {
                if (!videoEl.classList.contains('is-web-fullscreen') || !e.cancelable) return;
                const touchY = e.touches?.[0]?.clientY;
                const rect = videoEl.getBoundingClientRect();
                if (touchY === undefined || touchY < rect.bottom - 72) {
                    e.preventDefault();
                }
            };
            document.addEventListener('touchmove', videoEl._fsTouchGuard, { passive: false });
        }

        // 確保搬家後影片繼續播放
        if (!isPaused) videoEl.play().catch(e => console.warn("自動播放被系統阻擋", e));

        // 建立並顯示專屬的關閉按鈕 (一樣放在 body 下)
        if (!videoEl._fsExitBtn) {
            const exitBtn = document.createElement('button');
            exitBtn.className = 'video-exit-fullscreen-btn';
            exitBtn.innerHTML = GLOBAL_SVGS.closeXLg;
            exitBtn.onclick = (e) => {
                e.stopPropagation();
                window.toggleWebFullscreen(videoEl);
            };
            document.body.appendChild(exitBtn);
            videoEl._fsExitBtn = exitBtn;
        } else {
            document.body.appendChild(videoEl._fsExitBtn);
        }
    };

    if (videoEl.classList.contains('is-web-fullscreen')) {
        // 退出自製網頁全螢幕
        videoEl.classList.remove('is-web-fullscreen');
        if (videoEl._fsTouchGuard) {
            document.removeEventListener('touchmove', videoEl._fsTouchGuard);
            videoEl._fsTouchGuard = null;
        }
        window.unlockScroll(); // 恢復背景捲動

        // ✨ 核心修復：把影片從 body 搬回 Modal 裡的原本位置！
        const placeholder = videoEl._fsPlaceholder;
        if (placeholder && placeholder.parentNode) {
            placeholder.parentNode.insertBefore(videoEl, placeholder);
            placeholder.remove();
        }

        // 移除 body 下的關閉按鈕
        const exitBtn = videoEl._fsExitBtn;
        if (exitBtn) exitBtn.remove();
        return;
    }

    // 非 PWA 的觸控瀏覽器（手機／平板 Safari、Chrome）：優先使用原生全螢幕徹底隱藏瀏覽器工具列
    const isTouchBrowser = !window.isPWAEnvironment() && (
        document.body.classList.contains('is-touch-device') ||
        ('ontouchstart' in window) ||
        (navigator.maxTouchPoints > 0)
    );
    if (isTouchBrowser) {
        if (document.fullscreenElement === videoEl) {
            document.exitFullscreen?.().catch(() => {});
            return;
        }
        if (typeof videoEl.webkitEnterFullscreen === 'function' && !videoEl.requestFullscreen) {
            try {
                videoEl.webkitEnterFullscreen();
                return;
            } catch (_) { /* 降級至自製網頁全螢幕 */ }
        }
        if (typeof videoEl.requestFullscreen === 'function') {
            Promise.resolve(videoEl.requestFullscreen()).catch(() => {
                if (typeof videoEl.webkitEnterFullscreen === 'function') {
                    try { videoEl.webkitEnterFullscreen(); return; } catch (_) {}
                }
                enterCustomWebFullscreen();
            });
            return;
        }
    }

    enterCustomWebFullscreen();
};

