/* ========================================================================== */
/* 4. 共用 UI 元件與互動控制 (Shared UI & Viewport Controls)                         */
/* ========================================================================== */

// ==========================================
// ✨ 全域字體縮放引擎 (Text Scaling Engine)
// ==========================================
window.currentTextScale = parseInt(localStorage.getItem('sys_text_scale')) || 0; 

window.applyTextScale = function() {
    // ✨ 全站縮放：100% (標準) -> 110% (微放) -> 125% (大字)
    const sizes = ['100%', '110%', '125%'];
    document.documentElement.style.setProperty('--sys-base-font-size', sizes[window.currentTextScale]);
    if (window.syncTextScaleButtonUI) window.syncTextScaleButtonUI();
    
    const recalcTabs = () => {
        const viewArticle = document.getElementById('view-article');
        if (viewArticle && viewArticle.style.display !== 'none') {
            if (window.syncTabPanelsHeight) window.syncTabPanelsHeight(viewArticle);
            if (window.syncSpoilerLayout) window.syncSpoilerLayout(viewArticle);
        }
        if (window.syncModalHeaderLayouts) {
            window.syncModalHeaderLayouts();
        }
        if (window.syncCardMetaLayout) {
            window.syncCardMetaLayout();
        }
        if (window.syncSocialIconsLayout) {
            window.syncSocialIconsLayout();
        }
    };

    requestAnimationFrame(() => {
        recalcTabs();
        const activeContainer = window.getActiveScrollContainer();
        if (activeContainer) activeContainer.dispatchEvent(new Event('scroll'));
    });
};

window.toggleTextScale = function(event) {
    if (event) event.stopPropagation();
    window.currentTextScale = (window.currentTextScale + 1) % 3;
    localStorage.setItem('sys_text_scale', window.currentTextScale);
    window.applyTextScale();
    
    const scaleNames = ['標準字體 100%', '全站放大 110%', '全站特大 125%'];
    if (window.showSystemToast) {
         window.showSystemToast('>_ SYS_PREFERENCE', '排版尺寸已更新', scaleNames[window.currentTextScale], 2500, 'success');
    }
};

// ==========================================
// ✨ 全域防止捲軸跳動控制器 (Scroll Lock Engine)
// ==========================================
const _reducedMotionQuery = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

window.prefersReducedMotion = function() {
    return Boolean(_reducedMotionQuery?.matches);
};

window.shouldPauseMarqueeTrack = function(m) {
    if (document.hidden || document.body.classList.contains('has-scroll-lock')) return true;
    if (window.prefersReducedMotion()) return true;
    if (!document.body.classList.contains('is-touch-device') && m?.closest?.('.marquee-container:hover')) return true;
    return false;
};

window.syncMarqueePlayback = function() {
    document.querySelectorAll('.marquee-content').forEach(m => {
        const player = m.marqueePlayer;
        if (!player) return;
        if (window.shouldPauseMarqueeTrack(m)) {
            if (player.playState === 'running') player.pause();
        } else if (player.playState === 'paused') {
            player.play();
        }
    });
};

function syncMarqueePauseForLock(paused) {
    document.body.classList.toggle('has-scroll-lock', paused);
    window.syncMarqueePlayback();
}

document.addEventListener('visibilitychange', () => {
    document.body.classList.toggle('is-page-hidden', document.hidden);
    window.syncMarqueePlayback();
});
_reducedMotionQuery?.addEventListener?.('change', () => window.syncMarqueePlayback());

window.lockScroll = function() {
    document.body.style.overflow = 'hidden';
    syncMarqueePauseForLock(true);
};

// 浮動層的視覺狀態與互動狀態同步：inert 同時阻止鍵盤焦點及滑鼠事件。
function setInteractiveLayer(element, active, stateClass = 'active') {
    if (!element) return;
    element.toggleAttribute('inert', !active);
    element.classList.toggle(stateClass, active);
}

function syncLightboxToolboxInteraction() {
    const toolbox = document.getElementById('lightbox-toolbox');
    if (toolbox) toolbox.toggleAttribute('inert',
        document.body.classList.contains('is-touch-device') && !toolbox.classList.contains('is-open'));
}

// main.js 由 defer 載入；初始關閉的常駐容器也不得取得焦點。
for (const [id, stateClass] of [['md-modal', 'active'], ['fullscreen-menu', 'active'], ['lightbox-modal', 'is-active'], ['filter-toast', 'active']]) {
    const element = document.getElementById(id);
    if (element) element.toggleAttribute('inert', !element.classList.contains(stateClass));
}

// 延遲動畫可能交錯；以仍在畫面上的捲動鎖定層為準。
function hasActiveScrollLock() {
    return !!document.querySelector(
        '#fullscreen-menu.active, #pdf-action-modal, #md-modal.active, .modal-overlay.active, ' +
        '#lightbox-modal.is-active, #sensitive-modal-overlay, video.is-web-fullscreen, #sys-reboot-screen'
    );
}

window.unlockScroll = function(overflow = '') {
    if (!hasActiveScrollLock()) {
        document.body.style.overflow = overflow;
        syncMarqueePauseForLock(false);
    }
};

// ==========================================
// ✨ 全域視窗安全高度與座標引擎 + PWA 頂部實體遮罩守護器
// ==========================================
window.initPWATopShield = function() {
    // 保留可供 iOS/WebKit 取樣的實體遮罩；重複校正視窗時不重建。
    if (!document.getElementById('pwa-status-bar-shield')) {
        const shield = document.createElement('div');
        shield.id = 'pwa-status-bar-shield';
        shield.setAttribute('aria-hidden', 'true');
        document.body.appendChild(shield);
    }

    // --safe-top 直接使用 CSS env(safe-area-inset-top)。
    // 0 可能表示狀態列已由系統保留空間，不可強制補 24/44px 或沿用舊方向的值。
};

window.adjustModalViewports = function() {
    const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    const vw = window.visualViewport ? window.visualViewport.width : window.innerWidth;
    
    document.documentElement.style.setProperty('--vv-height', vh + 'px');
    document.documentElement.style.setProperty('--vv-width', vw + 'px');

    // ✨ 每次校正視窗時，順便守護頂部安全高度
    if (window.initPWATopShield) window.initPWATopShield();
};

// ✨ 專治蘋果 iOS/iPadOS 旋轉延遲的「多段式校正引擎」
window.handleOrientationChange = function() {
    // iPad 旋轉時，螢幕高度變化的 UI 動畫大約需要 400~500ms 才會完全穩定
    // 透過連續多次重新抓取高度，保證不管動畫卡多久，最終必定能抓到完美數值！
    window.adjustModalViewports();
    setTimeout(window.adjustModalViewports, 100);
    setTimeout(window.adjustModalViewports, 300);
    setTimeout(window.adjustModalViewports, 600); 
};

// ==========================================
// ✨ PWA 下拉重整：手勢鎖定與平滑回原點引擎
// ==========================================
window.initPWAPullToRefresh = function() {
    if (!window.isPWAEnvironment() || window.__pwaPullToRefreshInitialized) return;
    window.__pwaPullToRefreshInitialized = true;

    let indicator = document.getElementById('pwa-refresh-indicator');
    if (!indicator) {
        indicator = document.createElement('div');
        indicator.id = 'pwa-refresh-indicator';
        indicator.className = 'pwa-refresh-indicator';
        document.body.appendChild(indicator);
    }
    indicator.innerHTML = GLOBAL_SVGS.mermaidReload;
    indicator.setAttribute('aria-hidden', 'true');

    const deadZone = 25; // 指示器的視覺死區；觸控攔截需要更早判定
    const directionTolerance = 6;
    const returnTransition = 'transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.3s ease';
    const hiddenTransform = 'translate(-50%, -100%) scale(1)';
    const ignoredTargets = '.gallery, .vertical-wrapper, .tab-bar-shell, .tab-buttons, .grid, .mermaid-wrapper, ' +
        'input, textarea, select, [contenteditable]:not([contenteditable="false"]), ' +
        'video, audio, canvas, [data-pwa-pull-ignore]';

    let gesture = null;
    let ignoreUntilAllReleased = false;
    let isRefreshing = false;
    let lastPullEndTime = null;
    let ignorePullUntil = 0;

    const getDynamicThreshold = () => Math.max(Math.min(Math.round(window.innerHeight * 0.12), 100), 50);

    const hideIndicator = (animate = true) => {
        indicator.style.transition = animate ? returnTransition : 'none';
        indicator.style.setProperty('transform', hiddenTransform, 'important');
        indicator.style.opacity = '0';
        indicator.classList.remove('ready', 'is-reloading', 'is-success');
    };

    const cancelGesture = (animate = true) => {
        gesture = null;
        hideIndicator(animate);
    };

    const getRefreshContext = (target) => {
        if (document.getElementById('lightbox-modal')?.classList.contains('is-active')) return null;
        if (document.getElementById('sensitive-modal-overlay')) return null;
        if (document.getElementById('pdf-action-modal')) return null;
        if (document.getElementById('sys-reboot-screen')) return null;
        if (document.fullscreenElement || document.querySelector('video.is-web-fullscreen')) return null;

        const menu = document.getElementById('fullscreen-menu');
        if (menu && menu.classList.contains('active')) {
            return menu.contains(target) ? { el: menu, scrollTop: menu.scrollTop } : null;
        }

        const modal = document.getElementById('md-modal');
        const modalContent = document.querySelector('.modal-content');
        if (modal && modal.classList.contains('active')) {
            return modalContent && modalContent.contains(target)
                ? { el: modalContent, scrollTop: modalContent.scrollTop }
                : null;
        }

        const root = document.scrollingElement || document.documentElement;
        if (!root.contains(target)) return null;
        return {
            el: root,
            scrollTop: window.scrollY !== undefined ? window.scrollY : (root.scrollTop || 0)
        };
    };

    // 只在 touchstart 搜尋捲動祖先；後續移動時僅檢查已找到的容器。
    const getNestedScrollers = (target, contextElement) => {
        const result = [];
        for (let node = target; node && node !== contextElement; node = node.parentElement) {
            const overflowY = window.getComputedStyle(node).overflowY;
            if (/^(auto|scroll|overlay)$/.test(overflowY) && node.scrollHeight > node.clientHeight + 1) {
                result.push(node);
            }
        }
        return result;
    };

    const contextStillAtTop = (currentGesture) => {
        if (currentGesture.target.isConnected === false) return false;
        const ctx = getRefreshContext(currentGesture.target);
        return !!ctx && ctx.el === currentGesture.contextElement && ctx.scrollTop <= 0 &&
            currentGesture.nestedScrollers.every(el => el.scrollTop <= 0);
    };

    const findTouch = (touches, identifier) => {
        for (let i = 0; i < touches.length; i++) {
            if (touches[i].identifier === identifier) return touches[i];
        }
        return null;
    };

    const haptic = (type) => {
        if (typeof window.triggerHaptic === 'function') window.triggerHaptic(type);
    };

    const beginReload = (threshold) => {
        isRefreshing = true;
        indicator.style.transition = returnTransition;
        indicator.classList.remove('ready', 'is-reloading');
        indicator.innerHTML = GLOBAL_SVGS.check;
        indicator.classList.add('is-success');
        indicator.style.setProperty('transform', `translate(-50%, calc(${threshold}px - 100%)) scale(1)`, 'important');
        haptic('light');

        // 打勾圖示短暫彈出後收回消失，交由重整過場彈窗接手。
        setTimeout(() => {
            hideIndicator(true);
            // 若其他更新流程已建立重開機畫面，交由該流程繼續處理。
            if (document.getElementById('sys-reboot-screen')) {
                isRefreshing = false;
                return;
            }

            const previousOverflow = hasActiveScrollLock() ? '' : document.body.style.overflow;
            let ownRebootScreen = null;
            try {
                const showReboot = typeof window.showSystemRebootScreen === 'function'
                    ? window.showSystemRebootScreen
                    : (typeof showSystemRebootScreen === 'function' ? showSystemRebootScreen : null);
                if (showReboot) {
                    showReboot('MANUAL_RELOAD', CONFIG.VERSION, 'N/A', 'RELOADING', true);
                    ownRebootScreen = document.getElementById('sys-reboot-screen');
                }
            } catch (error) {
                ownRebootScreen = document.getElementById('sys-reboot-screen');
                console.warn('[PWA_REFRESH] 無法顯示重整畫面，仍會嘗試重新載入。', error);
            }

            const restoreAfterFailure = () => {
                if (!isRefreshing) return;
                isRefreshing = false;
                if (ownRebootScreen && document.getElementById('sys-reboot-screen') === ownRebootScreen) {
                    ownRebootScreen.remove();
                }
                if (document.body.style.overflow === 'hidden') window.unlockScroll(previousOverflow);
                hideIndicator();
                if (typeof window.showSystemToast === 'function') {
                    window.showSystemToast('>_ RELOAD_INCOMPLETE', '重新整理尚未完成', '請再次嘗試。', 6000, 'error');
                }
            };

            // 留一個繪製機會給過場畫面；若導覽遭取消或長時間未完成，允許重試。
            setTimeout(() => {
                const retryTimer = setTimeout(restoreAfterFailure, 15000);
                try {
                    window.location.reload();
                } catch (error) {
                    clearTimeout(retryTimer);
                    console.warn('[PWA_REFRESH] 重新整理失敗。', error);
                    restoreAfterFailure();
                }
            }, 400);
        }, 450);
    };

    hideIndicator(false);

    document.addEventListener('touchstart', (e) => {
        if (isRefreshing || Date.now() < ignorePullUntil) return;
        if (e.touches.length !== 1) {
            if (gesture) cancelGesture();
            ignoreUntilAllReleased = true;
            return;
        }
        if (ignoreUntilAllReleased) return;

        // 任何提前返回都不能沿用上一次的手勢。
        if (gesture) cancelGesture(false);
        const target = e.target && e.target.nodeType === 1 ? e.target : e.target?.parentElement;
        if (!target || target.closest(ignoredTargets)) return;

        const ctx = getRefreshContext(target);
        if (!ctx || ctx.scrollTop > 0) return;
        const nestedScrollers = getNestedScrollers(target, ctx.el);
        if (nestedScrollers.some(el => el.scrollTop > 0)) return;

        const touch = e.touches[0];
        const startedAt = Date.now();
        const repeatedPull = lastPullEndTime !== null && startedAt - lastPullEndTime < 500;
        gesture = {
            id: touch.identifier,
            target,
            contextElement: ctx.el,
            nestedScrollers,
            startX: touch.clientX,
            startY: touch.clientY,
            threshold: getDynamicThreshold() * (repeatedPull ? 1.2 : 1),
            phase: 'tracking',
            startedPull: false,
            canRefresh: false
        };
        hideIndicator(false);
        indicator.innerHTML = GLOBAL_SVGS.mermaidReload;
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
        if (isRefreshing || ignoreUntilAllReleased || !gesture) return;
        if (e.touches.length !== 1) {
            cancelGesture();
            ignoreUntilAllReleased = e.touches.length > 0;
            return;
        }
        const touch = findTouch(e.touches, gesture.id);
        if (!touch || !contextStillAtTop(gesture)) {
            cancelGesture();
            return;
        }

        const diffX = Math.abs(touch.clientX - gesture.startX);
        const diffY = touch.clientY - gesture.startY;

        if (gesture.phase === 'tracking') {
            // 水平或向上的意圖明確時退出；微小的水平漂移先不攔截。
            if (diffY <= 0 || diffX >= diffY) {
                if (diffX > directionTolerance || -diffY > directionTolerance) cancelGesture(false);
                return;
            }
            // 瀏覽器已接管或其他元件已處理時，不顯示無法真正接管的下拉動畫。
            if (!e.cancelable || e.defaultPrevented) {
                cancelGesture(false);
                return;
            }
            e.preventDefault();
            if (!e.defaultPrevented) {
                cancelGesture(false);
                return;
            }
            gesture.phase = 'pulling';
        } else if (diffY > 0 && e.cancelable) {
            // 已接管後，往下拉和往回推都維持攔截，避免原生捲動搶走手勢。
            e.preventDefault();
        }

        if (diffY <= 0) {
            gesture.canRefresh = false;
            indicator.style.setProperty('transform', hiddenTransform, 'important');
            indicator.style.opacity = '0';
            indicator.classList.remove('ready');
            return;
        }

        if (diffY > deadZone) gesture.startedPull = true;
        const effectivePull = Math.max(0, diffY - deadZone);
        const rawDistance = effectivePull * 0.4;
        const displayedDistance = Math.min(rawDistance, gesture.threshold);
        indicator.style.opacity = Math.min(diffY / 30, 1).toString();
        const icon = indicator.querySelector('svg');
        if (icon) icon.style.transform = `rotate(${-effectivePull * 1.8}deg)`;

        const ready = rawDistance >= gesture.threshold;
        if (ready !== gesture.canRefresh) {
            gesture.canRefresh = ready;
            indicator.classList.toggle('ready', ready);
            haptic('light');
        }
        indicator.style.setProperty('transform',
            `translate(-50%, calc(${displayedDistance}px - 100%)) scale(${ready ? 1.1 : 1})`, 'important');
    }, { passive: false });

    document.addEventListener('touchend', (e) => {
        if (isRefreshing) return;
        if (ignoreUntilAllReleased) {
            if (e.touches.length === 0) ignoreUntilAllReleased = false;
            return;
        }
        if (!gesture || !findTouch(e.changedTouches, gesture.id)) return;
        if (e.touches.length > 0 || !contextStillAtTop(gesture)) {
            cancelGesture();
            ignoreUntilAllReleased = e.touches.length > 0;
            return;
        }

        const completed = gesture;
        gesture = null;
        if (completed.startedPull) lastPullEndTime = Date.now();
        if (completed.phase === 'pulling' && completed.canRefresh) beginReload(completed.threshold);
        else hideIndicator();
    });

    document.addEventListener('touchcancel', (e) => {
        if (isRefreshing) return;
        if (gesture) cancelGesture();
        ignoreUntilAllReleased = e.touches.length > 0;
    });

    document.addEventListener('visibilitychange', () => {
        if (gesture && !isRefreshing) cancelGesture();
        ignoreUntilAllReleased = false;
        if (!document.hidden) {
            ignorePullUntil = Date.now() + 600;
        }
    });
};

window.handleCopy = function(element, shareUrl) {
    if (element.classList.contains('copied') || window.isCopying) return;
    window.isCopying = true;

    const originalContent = element.innerHTML;
    const originalTooltip = element.getAttribute('data-tooltip');
    const isIconOnly = element.classList.contains('icon-only-copy') || Boolean(element.closest('.is-icon-only'));

    // 僅在文字模式鎖定版面寬度（使用不受 transform 縮放影響的 offsetWidth），避免縮放/切純圖示時擠壓按鈕
    if (!isIconOnly && element.offsetWidth > 0) {
        element.style.width = `${element.offsetWidth}px`;
    }

    const checkSvg = isIconOnly ? GLOBAL_SVGS.checkBold16 : GLOBAL_SVGS.checkBold14;

    navigator.clipboard.writeText(shareUrl).then(() => {
        element.classList.add('copied');

        if (isIconOnly) {
            element.innerHTML = checkSvg;
            if (originalTooltip) element.setAttribute('data-tooltip', '已複製！');
        } else {
            // 直接沿用按鈕本身的 flex 與 gap，避免額外包 div 造成圖文間距跳動
            element.innerHTML = `${checkSvg}<span class="btn-text-hideable">已複製</span>`;
        }

        setTimeout(() => {
            element.classList.remove('copied');
            element.innerHTML = originalContent;
            element.style.width = '';
            if (isIconOnly && originalTooltip) element.setAttribute('data-tooltip', originalTooltip);
            window.isCopying = false;
        }, 2000);
    }).catch(() => {
        element.style.width = '';
        window.isCopying = false;
    });
};

window.simulateHoverFlash = function(element, duration = 700) {
    if (!element) return;
    element.classList.add('simulate-hover');
    setTimeout(() => element.classList.remove('simulate-hover'), duration);
};

// 5. 統一系統錯誤畫面生成器
window.formatFetchErrorReason = function(fetchResult, fallback = '請確認網路連線後重試。') {
    if (!fetchResult) return fallback;
    if (fetchResult.error?.message === 'DEBUG_FORCE_FETCH_FAIL') return '已啟用本地模擬載入失敗（DEBUG_FORCE_FETCH_FAIL）。';
    if (fetchResult.isOffline) return '目前無網路連線，請確認連線後重試。';
    if (fetchResult.isTimeout) return '連線逾時，請稍後重試。';
    if (fetchResult.status) return `伺服器回應錯誤 (HTTP ${fetchResult.status})，請稍後重試。`;
    return fallback;
};

window.getSystemErrorHtml = function(title, msg, actionHtml = '') {
    return `
    <div class="sys-error-layout" style="padding: 3rem 0;">
        ${GLOBAL_SVGS.errorAlert.replace('<svg ', '<svg class="sys-error-icon" ')}
        <h2 style="margin:0; color:var(--error-color); font-size:1.5rem;">${title}</h2>
        <p class="sys-error-desc">${msg}</p>
        ${actionHtml}
    </div>`;
};

// ==========================================
// ✨ 8. 網格置中捲動演算法 (Grid Item Centering Engine)
// ==========================================
// 只改變指定容器的水平捲動位置，避免 scrollIntoView 捲動外層 Modal 或頁面。
window.getHorizontalScrollGeometry = function(container) {
    const rect = container.getBoundingClientRect();
    const scale = rect.width / (container.offsetWidth || container.clientWidth || 1) || 1;
    const center = rect.left + (container.clientLeft + container.clientWidth / 2) * scale;
    return { scale, center, max: Math.max(0, container.scrollWidth - container.clientWidth) };
};

window.centerHorizontalItem = function(container, item, geometry = window.getHorizontalScrollGeometry(container)) {
    if (!item) return;
    const rect = item.getBoundingClientRect();
    const left = container.scrollLeft + (rect.left + rect.width / 2 - geometry.center) / geometry.scale;
    container.scrollTo({ left: Math.max(0, Math.min(geometry.max, left)), behavior: 'smooth' });
};

window.scrollContainerByItem = function(container, itemSelector, direction) {
    if (!container || !direction) return;
    const items = Array.from(container.querySelectorAll(itemSelector)).filter(el => el.offsetWidth > 0);
    const geometry = window.getHorizontalScrollGeometry(container);
    if (!items.length || geometry.max <= 0) return;

    // 依水平座標排序，讓多列畫廊沿欄位而非 DOM 順序移動。
    const centers = items.map(item => {
        const rect = item.getBoundingClientRect();
        return { item, center: rect.left + rect.width / 2 };
    }).sort((a, b) => a.center - b.center);
    const tolerance = 20 * geometry.scale;
    const target = direction > 0
        ? centers.find(entry => entry.center > geometry.center + tolerance)
        : centers.reverse().find(entry => entry.center < geometry.center - tolerance);
    if (target) {
        window.centerHorizontalItem(container, target.item, geometry);
    } else {
        // 最後一欄已經接近中心時，仍可到達水平捲軸端點。
        container.scrollTo({ left: direction > 0 ? geometry.max : 0, behavior: 'smooth' });
    }
};

// ==========================================
// ✨ 全域智慧跳轉提示引擎 (Jump Toast Engine)
// ==========================================
window.cleanupJumpToast = function(container = null) {
    const targetContainer = container || window._jumpToastContainer || document.querySelector('.modal-content');
    if (window.indexScrollHandler && targetContainer) {
        targetContainer.removeEventListener('scroll', window.indexScrollHandler);
    }
    if (window._jumpToastTransitionEnd && targetContainer) {
        targetContainer.removeEventListener('transitionend', window._jumpToastTransitionEnd);
    }
    if (window._indexScrollRafId) {
        cancelAnimationFrame(window._indexScrollRafId);
        window._indexScrollRafId = null;
    }
    if (window._indexScrollSettleTimer) {
        clearTimeout(window._indexScrollSettleTimer);
        window._indexScrollSettleTimer = null;
    }
    if (window._jumpToastFlashTimer) {
        clearTimeout(window._jumpToastFlashTimer);
        window._jumpToastFlashTimer = null;
    }
    window.indexScrollHandler = null;
    window._jumpToastTransitionEnd = null;
    window._jumpToastContainer = null;

    const jumpToast = document.getElementById('new-jump-toast');
    if (jumpToast) jumpToast.classList.remove('is-visible');
};

window.initJumpToast = function(container, itemSelector) {
    if (!container) return;

    const modalOverlay = document.getElementById('md-modal');
    let jumpToast = document.getElementById('new-jump-toast');
    if (!jumpToast && modalOverlay) {
        jumpToast = document.createElement('button');
        jumpToast.id = 'new-jump-toast';
        jumpToast.className = 'new-jump-toast';
        modalOverlay.appendChild(jumpToast);
    }

    window.cleanupJumpToast(container);

    const newArticles = Array.from(container.querySelectorAll(itemSelector))
        .filter(el => el.querySelector('.status-badge[data-status="NEW"]'));

    if (newArticles.length > 0 && jumpToast) {
        let targetArticle = null;
        let lastToastHtml = '';
        const hideToast = () => {
            targetArticle = null;
            jumpToast.classList.remove('is-visible');
        };

        const evaluateJumpToast = () => {
            window._indexScrollRafId = null;
            if (window.indexScrollHandler !== throttledHandler) return;

            const viewIndex = document.getElementById('view-index');
            const modalBodyEl = document.getElementById('modal-body');
            if (
                !container.isConnected
                || (modalOverlay && !modalOverlay.classList.contains('active'))
                || (viewIndex && viewIndex.style.display === 'none')
                || modalBodyEl?.classList.contains('content-fade-out')
                || container.scrollHeight <= container.clientHeight + 2
            ) {
                hideToast();
                return;
            }

            const containerRect = container.getBoundingClientRect();
            if (containerRect.height <= 0) {
                hideToast();
                return;
            }

            // 以即時 getBoundingClientRect() 取得頂部列底緣，與縮放過場、換行及字級同步
            const topBar = container.querySelector('.modal-top-bar') || document.querySelector('.modal-top-bar');
            const topBarBottom = topBar ? topBar.getBoundingClientRect().bottom : containerRect.top;
            const vv = window.visualViewport;
            const vpBottom = vv ? (vv.offsetTop + vv.height) : window.innerHeight;
            const topEdge = Math.max(containerRect.top, topBarBottom, 0);
            const bottomEdge = Math.min(containerRect.bottom, vpBottom);
            if (bottomEdge <= topEdge) {
                hideToast();
                return;
            }

            const tolerance = 2;
            let countAbove = 0, countVisible = 0, countBelow = 0;
            let closestAbove = null, closestBelow = null;

            newArticles.forEach(article => {
                if (!article.isConnected) return;
                const cs = getComputedStyle(article);
                if (cs.display === 'none' || cs.visibility === 'hidden') return;
                // 量測內層連結本體，避免 .article-li 底部透明留白誤判為被切到
                const boxEl = article.querySelector('a.article-link') || article;
                const rect = boxEl.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) return;

                if (rect.top < topEdge - tolerance) {
                    countAbove++;
                    closestAbove = article;
                } else if (rect.bottom > bottomEdge + tolerance) {
                    countBelow++;
                    if (!closestBelow) closestBelow = article;
                } else {
                    countVisible++;
                }
            });

            if (countBelow > 0) {
                targetArticle = closestBelow;
                const nextHtml = `${GLOBAL_SVGS.jumpDown} ${countVisible > 0 ? '下方還有' : '發現'} ${countBelow} 篇新內容`;
                if (nextHtml !== lastToastHtml) {
                    jumpToast.innerHTML = nextHtml;
                    lastToastHtml = nextHtml;
                }
                jumpToast.classList.add('is-visible');
            } else if (countAbove > 0) {
                targetArticle = closestAbove;
                const nextHtml = `${GLOBAL_SVGS.jumpUp} ${countVisible > 0 ? '上方還有' : '發現'} ${countAbove} 篇新內容`;
                if (nextHtml !== lastToastHtml) {
                    jumpToast.innerHTML = nextHtml;
                    lastToastHtml = nextHtml;
                }
                jumpToast.classList.add('is-visible');
            } else {
                hideToast();
            }
        };

        const throttledHandler = () => {
            if (window._indexScrollRafId) return;
            window._indexScrollRafId = requestAnimationFrame(evaluateJumpToast);
        };

        window.indexScrollHandler = throttledHandler;
        window._jumpToastContainer = container;
        container.addEventListener('scroll', throttledHandler, { passive: true });

        // 首次開啟彈窗時等 transform 縮放過場落地後再評估；已開啟時立即排程並於 280ms 補算一次
        const onTransitionEnd = (e) => {
            if (e.target === container && e.propertyName === 'transform') {
                container.removeEventListener('transitionend', onTransitionEnd);
                if (window._jumpToastTransitionEnd === onTransitionEnd) {
                    window._jumpToastTransitionEnd = null;
                }
                throttledHandler();
            }
        };
        window._jumpToastTransitionEnd = onTransitionEnd;
        container.addEventListener('transitionend', onTransitionEnd);

        if (modalOverlay?.classList.contains('active')) {
            throttledHandler();
        }
        window._indexScrollSettleTimer = setTimeout(() => {
            window._indexScrollSettleTimer = null;
            throttledHandler();
        }, 280);

        jumpToast.onclick = () => {
            if (!targetArticle || !targetArticle.isConnected) return;
            const clickedTarget = targetArticle;
            clickedTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
            jumpToast.classList.remove('is-visible');
            if (window._jumpToastFlashTimer) clearTimeout(window._jumpToastFlashTimer);
            window._jumpToastFlashTimer = setTimeout(() => {
                window._jumpToastFlashTimer = null;
                if (modalOverlay && !modalOverlay.classList.contains('active')) return;
                newArticles.forEach(article => {
                    if (!article.isConnected) return;
                    const cs = getComputedStyle(article);
                    if (cs.display === 'none' || cs.visibility === 'hidden') return;
                    window.simulateHoverFlash(article, 1200);
                });
            }, 400);
        };
    } else if (jumpToast) {
        jumpToast.classList.remove('is-visible');
        jumpToast.onclick = null;
    }
};

// ==========================================
// ✨ 共用捲軸陰影提示系統 (Scroll Hints Engine - rAF 節流整合版)
// ==========================================
window.initScrollHints = function(container, hintLeft, hintRight, beforeMeasure = null) {
    if (!container || !hintLeft || !hintRight) return;
    if (container._scrollHintsCleanup) container._scrollHintsCleanup();
    let frame = null, needsLayout = false, disposed = false;
    const update = () => {
        frame = null;
        if (disposed) return;
        const measureLayout = needsLayout;
        needsLayout = false;
        if (measureLayout && beforeMeasure) beforeMeasure();
        const isScrollable = container.scrollWidth > container.clientWidth + 5;
        const atEnd = Math.ceil(container.scrollLeft + container.clientWidth) >= Math.floor(container.scrollWidth) - 10;
        const showRight = isScrollable && !atEnd;
        const showLeft = isScrollable && container.scrollLeft > 10;
        hintRight.classList.toggle('visible', showRight);
        hintLeft.classList.toggle('visible', showLeft);
        container.classList.toggle('has-scroll-right', showRight);
        container.classList.toggle('has-scroll-left', showLeft);
    };
    const schedule = (layout = false) => {
        if (disposed) return;
        needsLayout = needsLayout || layout;
        if (frame === null) frame = window.requestAnimationFrame(update);
    };
    const onScroll = () => schedule(false);
    const onImageLoad = () => schedule(true);
    const observer = new ResizeObserver(() => schedule(true));
    container.addEventListener('scroll', onScroll, { passive: true });
    const images = Array.from(container.querySelectorAll('img'));
    images.forEach(img => { if (!img.complete) img.addEventListener('load', onImageLoad); });
    observer.observe(container);
    const cleanup = () => {
        if (disposed) return;
        disposed = true;
        observer.disconnect();
        container.removeEventListener('scroll', onScroll);
        images.forEach(img => img.removeEventListener('load', onImageLoad));
        if (frame !== null) window.cancelAnimationFrame(frame);
        container.classList.remove('has-scroll-left', 'has-scroll-right');
        if (container._scrollHintsCleanup === cleanup) delete container._scrollHintsCleanup;
    };
    container._scrollHintsCleanup = cleanup;
    if (container.closest('#view-article')) window.registerArticleObserver({ disconnect: cleanup });
    schedule(true);
    return cleanup;
};

// Markdown 圖片 renderer 會輸出 figure；瀏覽器修復 <p><figure> 時產生的空 p
// 不應成為 Grid 的額外欄位。僅清理畫廊直屬的無屬性空段落，保留有效內容。
window.normalizeGalleryItems = function(gallery) {
    Array.from(gallery.children).forEach(child => {
        if (child.tagName === 'P' && !child.attributes.length &&
            !child.children.length && !child.textContent.trim()) child.remove();
    });
};

window.initArticleGalleries = function(activeView) {
    if (!activeView) return;
    activeView.querySelectorAll('.gallery').forEach(gallery => {
        window.normalizeGalleryItems(gallery);
        if (gallery.parentElement?.classList.contains('gallery-scroll-wrapper')) return;
        const wrapper = document.createElement('div');
        wrapper.className = 'scroll-wrapper gallery-scroll-wrapper';
        gallery.parentNode.insertBefore(wrapper, gallery);

        const hintLeft = document.createElement('div');
        hintLeft.className = 'scroll-hint hint-left';
        const hintRight = document.createElement('div');
        hintRight.className = 'scroll-hint hint-right';
        wrapper.append(hintLeft, gallery, hintRight);

        const manualRows = parseInt(gallery.style.getPropertyValue('--g-rows'), 10) > 0;
        window.initScrollHints(gallery, hintLeft, hintRight, () => {
            const figures = Array.from(gallery.children).filter(el => el.tagName === 'FIGURE');
            if (!figures.length || gallery.clientWidth <= 0) return;
            const style = getComputedStyle(gallery);
            const gap = parseFloat(style.columnGap) || 0;
            const available = gallery.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
            const required = figures.reduce((sum, fig) => sum + fig.offsetWidth, 0) + gap * (figures.length - 1);
            // 手動列數一律使用原始 Grid；自動模式沿用 1.5 倍門檻。
            const shouldWrap = !manualRows && figures.length > 1 && available > 0 && required >= available * 1.5;
            gallery.dataset.wrapped = String(shouldWrap);
        });
        hintRight.addEventListener('click', () => window.scrollContainerByItem(gallery, 'figure', 1));
        hintLeft.addEventListener('click', () => window.scrollContainerByItem(gallery, 'figure', -1));
    });
};

// ==========================================
// ✨ 全域漢堡目錄選單渲染引擎 (TOC Menu Engine)
// ==========================================
window.renderTocMenu = function(menuItems, tooltipText) {
    const tocMount = document.getElementById('toc-mount-point');
    if (!tocMount) return;

    let tocWrapper = tocMount.querySelector('.toc-wrapper');

    if (menuItems && menuItems.length > 0) {
        let tocBtn, tocDropdown, tocList;

        if (!tocWrapper) {
            // NO -> YES: 從無到有，建立並掛上初始透明隱形狀態
            tocWrapper = document.createElement('div');
            tocWrapper.className = 'toc-wrapper content-fade-out';
            
            tocBtn = document.createElement('div');
            tocBtn.className = 'toc-toggle-btn';
            tocBtn.innerHTML = '<span class="bar"></span><span class="bar"></span><span class="bar"></span>';
            
            tocDropdown = document.createElement('div');
            tocDropdown.className = 'toc-dropdown';
            tocDropdown.setAttribute('inert', '');
            tocDropdown.innerHTML = '<ul class="toc-list"></ul>';
            
            tocWrapper.appendChild(tocBtn);
            tocWrapper.appendChild(tocDropdown);
            tocMount.appendChild(tocWrapper);
            
            requestAnimationFrame(() => { requestAnimationFrame(() => { tocWrapper.classList.remove('content-fade-out'); }); });
        } else {
            // YES -> YES: 沿用舊的 DOM，絕對靜止不動！
            tocBtn = tocWrapper.querySelector('.toc-toggle-btn');
            tocDropdown = tocWrapper.querySelector('.toc-dropdown');
            tocWrapper.classList.remove('content-fade-out');
        }

        tocBtn.setAttribute('data-tooltip', tooltipText);
        tocList = tocDropdown.querySelector('.toc-list');
        tocList.innerHTML = ''; // 清空舊選項

        menuItems.forEach(item => {
            const li = document.createElement('li');
            li.className = item.className || 'toc-h1';
            const a = document.createElement('a');
            
            // ✨ 核心修復 1：改用 innerHTML，讓機密與高光特效能在目錄中渲染！
            a.innerHTML = item.label; 
            
            a.href = "javascript:void(0)";
            a.onclick = () => {
                window.executeAnchorScroll(item.targetHash, false);
                tocBtn.classList.remove('open');
                setInteractiveLayer(tocDropdown, false);
            };
            li.appendChild(a);
            tocList.appendChild(li);
        });

        tocBtn.onclick = () => { tocBtn.classList.toggle('open'); setInteractiveLayer(tocDropdown, !tocDropdown.classList.contains('active')); };
        tocBtn.classList.remove('open');
        setInteractiveLayer(tocDropdown, false);

    } else {
        // YES -> NO: 從有到無，瞬間移除無動畫，防止退場期間佔用 Flex 空間導致排版跳動！
        // (因為外層 switchModalContent 已經有全域淡出淡入保護，這裡直接拔除 DOM 視覺最完美)
        if (tocWrapper && tocWrapper.parentNode) {
            tocWrapper.remove();
        }
    }
};

// ==========================================
// ✨ 全域系統提示引擎 (Unified System Toast Engine)
// ==========================================
window.showSystemToast = function(title, msg, subMsg, duration = 12000, type = 'error') {
    // 1. 決定顏色主題 (未來可擴充 'success' 等)
    const themeClass = type === 'error' ? 'error' : 'success';

    // 2. 移除畫面上舊的提示 (避免重疊堆高)
    const oldToast = document.getElementById('sys-global-toast');
    if (oldToast) {
        clearTimeout(oldToast.autoRemoveTimer);
        oldToast.remove();
    }

    // 3. 建立新的提示
    const toast = document.createElement('div');
    toast.id = 'sys-global-toast';
    
    toast.innerHTML = `
        <div class="sys-toast-box ${themeClass}">
            <div class="toast-x-icon">
                ${GLOBAL_SVGS.closeX}
            </div>
            <strong class="toast-title">${title}</strong>
            <span class="toast-msg">${msg}</span>
            <span class="toast-sub">${subMsg}</span>
        </div>
    `;

    toast.setAttribute('inert', '');
    document.body.appendChild(toast);

    let closing = false;
    const enterTimer = setTimeout(() => {
        if (!toast.isConnected || closing) return;
        setInteractiveLayer(toast, true, 'is-active');
        toast.style.opacity = '1';
        toast.style.transform = 'translateY(0)';
    }, 50);

    const close = () => {
        if (closing || !toast.isConnected) return;
        closing = true;
        clearTimeout(enterTimer);
        clearTimeout(toast.autoRemoveTimer);
        setInteractiveLayer(toast, false, 'is-active');
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(-10px)';
        setTimeout(() => toast.remove(), 400);
    };
    const xIcon = toast.querySelector('.toast-x-icon');
    if (xIcon) xIcon.onclick = e => { e.stopPropagation(); close(); };
    if (duration > 0) toast.autoRemoveTimer = setTimeout(close, duration);
};

// ==========================================
// ✨ 全域載入中指示器 (Global Loading Engine)
// ==========================================
window.toggleLoading = function(show, text = 'FETCHING_DATA...', options = {}) {
    let loader = document.getElementById('sys-loader');
    if (!loader) {
        loader = document.createElement('div');
        loader.id = 'sys-loader';
        loader.innerHTML = `
            ${GLOBAL_SVGS.spinner}
            <span id="sys-loader-text"></span>
            <button type="button" id="sys-loader-cancel" class="sys-loader-cancel is-hidden" aria-label="取消載入" title="取消載入">${GLOBAL_SVGS.closeX}</button>
        `;
        document.body.appendChild(loader);
    }
    const cancelBtn = document.getElementById('sys-loader-cancel');
    if (show) {
        document.getElementById('sys-loader-text').innerText = text;
        if (cancelBtn) {
            if (typeof options?.onCancel === 'function') {
                cancelBtn.classList.remove('is-hidden');
                cancelBtn.onclick = (e) => {
                    e.stopPropagation();
                    options.onCancel();
                };
            } else {
                cancelBtn.classList.add('is-hidden');
                cancelBtn.onclick = null;
            }
        }
        if (!loader.classList.contains('is-active')) {
            void loader.offsetWidth; // 強制重繪，確保動畫順暢
            loader.classList.add('is-active');
        }
    } else {
        if (cancelBtn) cancelBtn.onclick = null;
        loader.classList.remove('is-active');
    }
};

// ==========================================
// ✨ 全域閱讀進度條引擎 (rAF 效能優化版)
// ==========================================
window.initProgressBar = function(mountEl, scrollEl, type, existingBarId = null) {
    if (!mountEl || !scrollEl) return;

    let bar = existingBarId ? document.getElementById(existingBarId) : null;
    if (!bar) {
        bar = document.createElement('div');
        if (existingBarId) bar.id = existingBarId;
        mountEl.appendChild(bar);
    }
    
    // ✨ 核心修改：一出生就自帶 is-start 呼吸燈狀態
    bar.className = `sys-progress-bar ${type === 'vertical' ? 'is-vertical-bar' : 'is-top-bar'} is-start`;
    bar.style.display = 'block';
    bar.style.width = '0%';
    bar.classList.remove('is-complete');

    let ticking = false; // ✨ 防抖鎖

    const updateProgress = () => {
        if (bar.style.display === 'none') {
            ticking = false;
            return;
        }
        
        let progress = 100, maxScroll = 0, currentScroll = 0;

        if (type === 'vertical') {
            maxScroll = scrollEl.scrollWidth - scrollEl.clientWidth;
            currentScroll = Math.abs(scrollEl.scrollLeft);
        } else {
            maxScroll = scrollEl.scrollHeight - scrollEl.clientHeight;
            currentScroll = Math.ceil(scrollEl.scrollTop);
        }

        if (maxScroll > 0) {
            progress = (maxScroll - currentScroll <= 5) ? 100 : (currentScroll / maxScroll) * 100;
        }

        bar.style.width = `${progress}%`;
        
        // ✨ 核心神修復：動態切換「起點呼吸」、「滑動中」、「終點發光」三種狀態
        if (progress >= 100) {
            bar.classList.add('is-complete');
            bar.classList.remove('is-start');
        } else if (progress <= 0 || currentScroll <= 5) {
            bar.classList.add('is-start');
            bar.classList.remove('is-complete');
        } else {
            // 滑動中：拔除所有特效，保持最乾淨流暢的實線
            bar.classList.remove('is-complete', 'is-start');
        }

        ticking = false; // ✨ 畫完一次畫面，解開防抖鎖
    };

    if (bar._scrollHandler) scrollEl.removeEventListener('scroll', bar._scrollHandler);
    
    // ✨ 只有在沒被鎖住時，才發送繪製請求給 GPU
    bar._scrollHandler = () => {
        if (!ticking) {
            window.requestAnimationFrame(updateProgress);
            ticking = true;
        }
    };
    
    scrollEl.addEventListener('scroll', bar._scrollHandler, { passive: true });
    setTimeout(updateProgress, 100);
    return bar;
};

// ==========================================
// ✨ 手機/PWA 專屬 PDF 安全互動選單 (強制下載與瀏覽器穿透版)
// ==========================================
function openActionSheet(markup) {
    const previous = document.getElementById('pdf-action-modal');
    const overlay = document.createElement('div');
    overlay.id = 'pdf-action-modal';
    overlay.setAttribute('inert', '');
    overlay.innerHTML = markup;
    const sheet = overlay.querySelector('.pdf-action-sheet');
    if (previous) previous.replaceWith(overlay);
    else document.body.appendChild(overlay);
    window.lockScroll();

    // 全螢幕選單保留原位；若選單或它的容器層級較高，僅提高這個面板。
    const menu = document.querySelector('#fullscreen-menu.active');
    if (menu) {
        const currentZ = Number.parseInt(getComputedStyle(overlay).zIndex, 10) || 0;
        let z = currentZ;
        for (let node = menu; node && node !== document.body; node = node.parentElement) {
            const menuZ = Number.parseInt(getComputedStyle(node).zIndex, 10);
            if (menuZ >= z) z = menuZ + 1;
        }
        if (z !== currentZ) overlay.style.zIndex = String(z);
    }

    const enterTimer = setTimeout(() => {
        if (!overlay.isConnected) return;
        setInteractiveLayer(overlay, true, 'is-active');
        overlay.style.opacity = '1';
        sheet.style.transform = 'translateY(0)';
    }, 10);

    let closing = false;
    const close = () => {
        if (closing || !overlay.isConnected) return;
        closing = true;
        clearTimeout(enterTimer);
        setInteractiveLayer(overlay, false, 'is-active');
        overlay.dataset.closing = 'true';
        sheet.querySelectorAll('button').forEach(button => { button.disabled = true; });
        overlay.style.opacity = '0';
        sheet.style.transform = 'translateY(100%)';
        setTimeout(() => {
            if (!overlay.isConnected) return; // 已被新的面板取代。
            overlay.remove();
            window.unlockScroll();
        }, 300);
    };

    overlay.querySelector('.cancel').onclick = close;
    overlay.onclick = (event) => { if (event.target === overlay) close(); };
    return { overlay, close };
}

// ==========================================
// ✨ 文章續讀進度追蹤與提示條 (Resume Reading Toast)
// ==========================================
window._resumeProgressState = null;

window.cleanupResumeToast = function(options = {}) {
    const state = window._resumeProgressState;
    if (state) {
        if (options && options.flush && typeof state.flush === 'function') {
            state.flush();
        }
        if (state.container && state.onScroll) {
            state.container.removeEventListener('scroll', state.onScroll);
        }
        if (state.onCancelSettle && state.container) {
            state.container.removeEventListener('wheel', state.onCancelSettle);
            state.container.removeEventListener('touchstart', state.onCancelSettle);
        }
        if (state.onSettleEnd && state.container) {
            state.container.removeEventListener('scrollend', state.onSettleEnd);
        }
        if (state.onPageHide) {
            window.removeEventListener('pagehide', state.onPageHide);
        }
        if (state.onVisChange) {
            document.removeEventListener('visibilitychange', state.onVisChange);
        }
        if (state.throttleTimer) clearTimeout(state.throttleTimer);
        if (state.promptTimer) clearTimeout(state.promptTimer);
        if (state.settleTimer) clearTimeout(state.settleTimer);
        window._resumeProgressState = null;
    }
    const toast = document.getElementById('resume-reading-toast');
    if (toast) toast.classList.remove('is-visible');
};

window.initArticleReadingProgress = function(container, proj, article, options = {}) {
    window.cleanupResumeToast({ flush: false });
    if (!container || !proj || !article || !window.ReadingProgress) return;
    if (!window.ReadingProgress.isEligible(proj, article, options)) return;

    const projectId = String(proj.id || '');
    const articleId = String(article.id ?? options.articleIndex ?? '');
    if (!projectId || !articleId) return;

    const cleanTitle = (raw, fallback) => {
        const text = typeof window.parseDynamicText === 'function'
            ? window.parseDynamicText(raw || fallback, 'TOOLTIP')
            : String(raw || fallback || '');
        return typeof window.stripHtml === 'function' ? window.stripHtml(text).trim() : text.trim();
    };
    const title = cleanTitle(article.title, articleId);
    const projectTitle = cleanTitle(proj.title, projectId);
    const saved = window.ReadingProgress.get(projectId, articleId);
    const navToken = options.navigation ?? window._modalNavigation;

    const state = {
        container,
        hasUserScrolled: false,
        promptVisible: false,
        throttleTimer: null,
        promptTimer: null,
        settleTimer: null,
        onScroll: null,
        onCancelSettle: null,
        onSettleEnd: null,
        onPageHide: null,
        onVisChange: null,
        flush: null,
    };

    const hideToast = () => {
        state.promptVisible = false;
        const el = document.getElementById('resume-reading-toast');
        if (el) el.classList.remove('is-visible');
    };

    const isArticleViewActive = () => {
        const modalOverlay = document.getElementById('md-modal');
        const viewArticle = document.getElementById('view-article');
        return Boolean(
            container.isConnected
            && (!modalOverlay || modalOverlay.classList.contains('active'))
            && (!viewArticle || viewArticle.style.display !== 'none')
        );
    };

    const saveNow = () => {
        if (!state.hasUserScrolled || !isArticleViewActive()) return;
        const maxScroll = container.scrollHeight - container.clientHeight;
        if (maxScroll < window.ReadingProgress.MIN_SCROLLABLE_PX) return;
        window.ReadingProgress.save({
            projectId,
            articleId,
            title,
            projectTitle,
            scrollTop: container.scrollTop,
            maxScroll,
        });
    };

    state.flush = () => {
        if (state.throttleTimer) {
            clearTimeout(state.throttleTimer);
            state.throttleTimer = null;
        }
        saveNow();
    };

    state.onScroll = () => {
        if (window._resumeProgressState !== state) return;
        const maxScroll = container.scrollHeight - container.clientHeight;
        if (container.scrollTop > 0) {
            state.hasUserScrolled = true;
        }
        // 使用者自行往下閱讀超過 15% 時自動收合續讀提示條
        if (state.promptVisible && maxScroll > 0 && (container.scrollTop / maxScroll) >= 0.15) {
            hideToast();
        }
        if (!state.hasUserScrolled) return;
        if (state.throttleTimer) return;
        state.throttleTimer = setTimeout(() => {
            state.throttleTimer = null;
            if (window._resumeProgressState === state) saveNow();
        }, 400);
    };

    state.onPageHide = () => {
        if (window._resumeProgressState === state) state.flush();
    };
    state.onVisChange = () => {
        if (document.visibilityState === 'hidden' && window._resumeProgressState === state) {
            state.flush();
        }
    };

    container.addEventListener('scroll', state.onScroll, { passive: true });
    window.addEventListener('pagehide', state.onPageHide);
    document.addEventListener('visibilitychange', state.onVisChange);
    window._resumeProgressState = state;

    if (saved && !options.skipPrompt) {
        const modalOverlay = document.getElementById('md-modal');
        state.promptTimer = setTimeout(() => {
            state.promptTimer = null;
            if (window._resumeProgressState !== state || navToken !== window._modalNavigation) return;
            if (!isArticleViewActive()) return;
            const maxScroll = container.scrollHeight - container.clientHeight;
            if (maxScroll < window.ReadingProgress.MIN_SCROLLABLE_PX) return;
            if (container.scrollTop / maxScroll >= 0.15) return;

            let toast = document.getElementById('resume-reading-toast');
            if (!toast && modalOverlay) {
                toast = document.createElement('div');
                toast.id = 'resume-reading-toast';
                toast.className = 'resume-reading-toast';
                toast.setAttribute('role', 'status');
                toast.setAttribute('aria-live', 'polite');

                const label = document.createElement('span');
                label.className = 'resume-toast-label';

                const jumpBtn = document.createElement('button');
                jumpBtn.type = 'button';
                jumpBtn.className = 'resume-toast-btn is-primary';
                jumpBtn.textContent = '跳轉';

                const dismissBtn = document.createElement('button');
                dismissBtn.type = 'button';
                dismissBtn.className = 'resume-toast-btn is-dismiss';
                dismissBtn.textContent = '略過';
                dismissBtn.setAttribute('aria-label', '略過續讀提示');

                toast.appendChild(label);
                toast.appendChild(jumpBtn);
                toast.appendChild(dismissBtn);
                modalOverlay.appendChild(toast);
            }
            if (!toast) return;

            const pct = Math.min(99, Math.max(1, Math.round(saved.scrollRatio * 100)));
            const labelEl = toast.querySelector('.resume-toast-label');
            const jumpBtn = toast.querySelector('.resume-toast-btn.is-primary');
            const dismissBtn = toast.querySelector('.resume-toast-btn.is-dismiss');
            if (labelEl) labelEl.textContent = `上次讀到 ${pct}%`;

            const clearSettle = () => {
                if (state.settleTimer) {
                    clearTimeout(state.settleTimer);
                    state.settleTimer = null;
                }
                if (state.onCancelSettle) {
                    container.removeEventListener('wheel', state.onCancelSettle);
                    container.removeEventListener('touchstart', state.onCancelSettle);
                    state.onCancelSettle = null;
                }
                if (state.onSettleEnd) {
                    container.removeEventListener('scrollend', state.onSettleEnd);
                    state.onSettleEnd = null;
                }
            };

            if (jumpBtn) {
                jumpBtn.onclick = () => {
                    hideToast();
                    clearSettle();
                    const curMax = Math.max(0, container.scrollHeight - container.clientHeight);
                    const targetTop = Math.round(saved.scrollRatio * curMax);
                    const reduced = Boolean(window.prefersReducedMotion?.());
                    state.hasUserScrolled = true;
                    container.scrollTo({ top: targetTop, behavior: reduced ? 'auto' : 'smooth' });

                    const settle = () => {
                        clearSettle();
                        if (window._resumeProgressState !== state || !isArticleViewActive()) return;
                        const nextMax = Math.max(0, container.scrollHeight - container.clientHeight);
                        const nextTop = Math.round(saved.scrollRatio * nextMax);
                        if (Math.abs(nextTop - container.scrollTop) > 24) {
                            container.scrollTo({ top: nextTop, behavior: 'auto' });
                        }
                    };
                    state.onCancelSettle = clearSettle;
                    state.onSettleEnd = settle;
                    container.addEventListener('wheel', clearSettle, { passive: true, once: true });
                    container.addEventListener('touchstart', clearSettle, { passive: true, once: true });
                    if ('onscrollend' in window) {
                        container.addEventListener('scrollend', settle, { once: true });
                        state.settleTimer = setTimeout(settle, 900);
                    } else {
                        state.settleTimer = setTimeout(settle, reduced ? 80 : 520);
                    }
                };
            }
            if (dismissBtn) {
                dismissBtn.onclick = () => {
                    hideToast();
                };
            }

            state.promptVisible = true;
            toast.classList.add('is-visible');
        }, 120);
    }
};
