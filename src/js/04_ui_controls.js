/* ========================================================================== */
/* 4. 共用 UI 元件與互動控制 (Shared UI & Viewport Controls)                         */
/* ========================================================================== */

// ==========================================
// ✨ 全域字體縮放引擎 (Text Scaling Engine)
// ==========================================
window.currentTextScale = parseInt(localStorage.getItem('sys_text_scale')) || 0; 

window.applyTextScale = function() {
    // ✨ 全站縮放：100% (標準) -> 110% (微放) -> 125% (大字)
    const sizes = window.TEXT_SCALE_SIZES || ['100%', '110%', '125%'];
    const rawIdx = Number.isInteger(window.currentTextScale) ? window.currentTextScale : 0;
    window.currentTextScale = Math.min(Math.max(rawIdx, 0), sizes.length - 1);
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
    const triggerBtn = event?.target?.closest?.('#fullscreen-menu .menu-sys-btn') || null;
    const menu = triggerBtn?.closest?.('#fullscreen-menu') || null;
    const beforeTop = triggerBtn ? triggerBtn.getBoundingClientRect().top : null;

    const scaleCount = (window.TEXT_SCALE_SIZES || ['100%', '110%', '125%']).length;
    window.currentTextScale = (window.currentTextScale + 1) % scaleCount;
    localStorage.setItem('sys_text_scale', window.currentTextScale);
    window.applyTextScale();

    // 在全螢幕選單內切換字體大小時，補償捲動位移讓按鈕留在原位／可視範圍內，方便連續點擊
    if (menu && triggerBtn && beforeTop !== null) {
        const keepButtonAnchored = () => {
            const delta = triggerBtn.getBoundingClientRect().top - beforeTop;
            if (Math.abs(delta) > 0.5) menu.scrollTop += delta;
            const afterRect = triggerBtn.getBoundingClientRect();
            const menuRect = menu.getBoundingClientRect();
            const margin = 12;
            if (afterRect.bottom > menuRect.bottom - margin) {
                menu.scrollTop += afterRect.bottom - (menuRect.bottom - margin);
            } else if (afterRect.top < menuRect.top + margin) {
                menu.scrollTop -= (menuRect.top + margin) - afterRect.top;
            }
        };
        keepButtonAnchored();
        requestAnimationFrame(keepButtonAnchored);
    }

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

let _marqueeLockPausedAt = 0;
let _marqueePauseTimer = null;
const MARQUEE_PAUSE_DELAY_MS = 260;

function _clearMarqueePauseTimer() {
    if (_marqueePauseTimer) {
        clearTimeout(_marqueePauseTimer);
        _marqueePauseTimer = null;
    }
}

function _applyMarqueeLockPauseNow() {
    _marqueePauseTimer = null;
    if (!hasActiveScrollLock()) return;
    if (!_marqueeLockPausedAt) {
        _marqueeLockPausedAt = performance.now();
    }
    document.body.classList.add('has-scroll-lock');
    window.syncMarqueePlayback();
}

function resumeMarqueeFromLockPause() {
    _clearMarqueePauseTimer();
    const elapsedMs = _marqueeLockPausedAt ? Math.max(0, performance.now() - _marqueeLockPausedAt) : 0;
    _marqueeLockPausedAt = 0;
    document.body.classList.remove('has-scroll-lock');
    if (elapsedMs > 0 && typeof window.advanceMarqueeByElapsed === 'function') {
        window.advanceMarqueeByElapsed(elapsedMs);
    }
    window.syncMarqueePlayback();
}

function syncMarqueePauseForLock(paused) {
    if (paused) {
        if (document.body.classList.contains('has-scroll-lock') || _marqueePauseTimer) return;
        _marqueePauseTimer = setTimeout(_applyMarqueeLockPauseNow, MARQUEE_PAUSE_DELAY_MS);
        return;
    }
    resumeMarqueeFromLockPause();
}

document.addEventListener('visibilitychange', () => {
    document.body.classList.toggle('is-page-hidden', document.hidden);
    window.syncMarqueePlayback();
});
_reducedMotionQuery?.addEventListener?.('change', () => window.syncMarqueePlayback());

window.lockScroll = function() {
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.documentElement.classList.add('is-scroll-locked');
    syncMarqueePauseForLock(true);
};

// 浮動層的視覺狀態與互動狀態同步：inert 同時阻止鍵盤焦點及滑鼠事件。
// 關閉遮罩啟動退場時即補償座標並恢復跑馬燈播放，避免背景靜止或解鎖瞬間跳位。
function setInteractiveLayer(element, active, stateClass = 'active') {
    if (!element) return;
    const wasActive = element.classList.contains(stateClass);
    element.toggleAttribute('inert', !active);
    element.classList.toggle(stateClass, active);
    if (!active && wasActive && !hasActiveScrollLock()) {
        resumeMarqueeFromLockPause();
    }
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
        '#fullscreen-menu.active, #pdf-action-modal:not([data-closing]), #md-modal.active, .modal-overlay.active, ' +
        '#lightbox-modal.is-active, #sensitive-modal-overlay, video.is-web-fullscreen, #sys-reboot-screen'
    );
}

window.unlockScroll = function(overflow = '') {
    if (!hasActiveScrollLock()) {
        document.documentElement.style.overflow = '';
        document.body.style.overflow = overflow;
        document.documentElement.classList.remove('is-scroll-locked');
        syncMarqueePauseForLock(false);
    }
};

function isScrollableContainer(node, checkX = false) {
    const cs = window.getComputedStyle(node);
    if (/^(auto|scroll|overlay)$/.test(cs.overflowY) && node.scrollHeight > node.clientHeight + 1) return true;
    return checkX && /^(auto|scroll|overlay)$/.test(cs.overflowX) && node.scrollWidth > node.clientWidth + 1;
}

// iOS Safari / SFSafariViewController 彈窗防穿透：無可捲動容器時阻擋背景捲動與工具列縮合，避免固定層按鈕命中偏移。
if (!window.__iosModalTouchGuardInitialized) {
    window.__iosModalTouchGuardInitialized = true;
    document.addEventListener('touchmove', (e) => {
        if (!hasActiveScrollLock() || e.touches.length !== 1 || !e.cancelable || e.defaultPrevented) return;
        if (document.getElementById('lightbox-modal')?.classList.contains('is-active')) return;
        const target = e.target && e.target.nodeType === 1 ? e.target : e.target?.parentElement;
        if (!target) return;
        if (window.isPWAEnvironment && window.isPWAEnvironment() && target.closest('.modal-content, #fullscreen-menu')) return;
        const activeLayer = target.closest('#md-modal.active, #fullscreen-menu.active, #pdf-action-modal.is-active, #sensitive-modal-overlay');
        if (!activeLayer) {
            e.preventDefault();
            return;
        }
        for (let node = target; node; node = node.parentElement) {
            if (isScrollableContainer(node, true)) return;
            if (node === activeLayer) break;
        }
        e.preventDefault();
    }, { passive: false });
}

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
            if (isScrollableContainer(node)) result.push(node);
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

window.copyTextToClipboard = function(text) {
    const fallbackCopy = () => new Promise((resolve, reject) => {
        try {
            const ta = document.createElement('textarea');
            ta.value = String(text ?? '');
            ta.setAttribute('readonly', '');
            ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand && document.execCommand('copy');
            ta.remove();
            if (ok) resolve();
            else reject(new Error('execCommand copy failed'));
        } catch (err) {
            reject(err);
        }
    });
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        return navigator.clipboard.writeText(String(text ?? '')).catch(fallbackCopy);
    }
    return fallbackCopy();
};

window.shouldUseNativeShare = function() {
    return Boolean(
        typeof navigator !== 'undefined'
        && typeof navigator.share === 'function'
        && (window.matchMedia?.('(pointer: coarse)').matches || window.DEBUG_FORCE_TOUCH)
    );
};

window.getShareButtonConfig = function() {
    const nativeShare = window.shouldUseNativeShare();
    return {
        label: nativeShare ? '分享網頁' : '複製連結',
        icon: nativeShare ? (GLOBAL_SVGS.shareSm || GLOBAL_SVGS.socialShare) : GLOBAL_SVGS.link,
    };
};

window.handleCopy = function(element, shareUrl, shareMeta = null) {
    if (!element || element.classList.contains('copied') || window.isCopying) return;
    window.isCopying = true;

    const originalContent = element.innerHTML;
    const originalTooltip = element.getAttribute('data-tooltip');
    const isIconOnly = element.classList.contains('icon-only-copy') || Boolean(element.closest('.is-icon-only'));
    const checkSvg = isIconOnly ? GLOBAL_SVGS.checkBold16 : GLOBAL_SVGS.checkBold14;

    const runClipboardCopy = () => {
        // 僅在文字模式鎖定版面寬度（使用不受 transform 縮放影響的 offsetWidth），避免縮放/切純圖示時擠壓按鈕
        if (!isIconOnly && element.offsetWidth > 0) {
            element.style.width = `${element.offsetWidth}px`;
        }
        window.copyTextToClipboard(shareUrl).then(() => {
            element.classList.add('copied');
            window.triggerHaptic?.('selection');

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

    const prefersNativeShare = Boolean(shareMeta && window.shouldUseNativeShare());

    if (prefersNativeShare) {
        const sanitize = (val) => {
            if (!val) return '';
            const raw = typeof window.parseDynamicText === 'function'
                ? window.parseDynamicText(String(val), 'TOOLTIP')
                : String(val);
            return (typeof window.stripHtml === 'function' ? window.stripHtml(raw) : raw).trim();
        };
        const payload = { url: shareUrl };
        const cleanTitle = sanitize(shareMeta.title);
        const cleanText = sanitize(shareMeta.text);
        if (cleanTitle) payload.title = cleanTitle;
        if (cleanText) payload.text = cleanText;

        Promise.resolve(navigator.share(payload)).then(() => {
            window.triggerHaptic?.('selection');
            window.isCopying = false;
        }).catch((err) => {
            if (err && err.name === 'AbortError') {
                window.isCopying = false;
                return;
            }
            runClipboardCopy();
        });
        return;
    }

    runClipboardCopy();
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
            <button type="button" id="sys-loader-cancel" class="sys-loader-cancel is-hidden" aria-label="取消載入" data-tooltip="取消載入" data-tooltip-pos="bottom">${GLOBAL_SVGS.closeX}</button>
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
    
    // ✨ 核心修改：一出生就自帶 is-start 呼吸燈狀態，改以 clip-path inset 裁切進度，避免 scaleX 單軸壓扁 box-shadow 造成邊緣光塊畸變
    const minPx = type === 'vertical' ? 15 : 10;
    let cachedMinScale = null;
    const measureMinScale = () => {
        const trackWidth = mountEl.clientWidth || bar.offsetWidth || 0;
        cachedMinScale = trackWidth > 0 ? Math.min(1, minPx / trackWidth) : null;
        return cachedMinScale !== null ? cachedMinScale : 0.02;
    };
    const getMinScale = () => (cachedMinScale !== null ? cachedMinScale : measureMinScale());
    const applyClip = (scale) => {
        const remainPct = Math.max(0, Math.min(100, (1 - scale) * 100)).toFixed(2);
        bar.style.clipPath = type === 'vertical'
            ? `inset(-4px 0 -4px ${remainPct}%)`
            : `inset(-4px ${remainPct}% -4px 0)`;
    };

    bar.className = `sys-progress-bar ${type === 'vertical' ? 'is-vertical-bar' : 'is-top-bar'} is-start`;
    bar.style.display = 'block';
    bar.style.width = '';
    bar.style.transform = '';
    applyClip(measureMinScale());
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

        const ratio = Math.max(0, Math.min(1, progress / 100));
        const scale = Math.max(getMinScale(), ratio);
        applyClip(scale);
        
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
    if (bar._resizeHandler) window.removeEventListener('resize', bar._resizeHandler);
    
    // ✨ 只有在沒被鎖住時，才發送繪製請求給 GPU
    bar._scrollHandler = () => {
        if (!ticking) {
            window.requestAnimationFrame(updateProgress);
            ticking = true;
        }
    };
    bar._resizeHandler = () => {
        measureMinScale();
        bar._scrollHandler();
    };
    
    scrollEl.addEventListener('scroll', bar._scrollHandler, { passive: true });
    window.addEventListener('resize', bar._resizeHandler, { passive: true });
    setTimeout(updateProgress, 100);
    return bar;
};

// ==========================================
// ✨ 手機/PWA 專屬 PDF 安全互動選單 (強制下載與瀏覽器穿透版)
// ==========================================
function openActionSheet(markup) {
    const previous = document.getElementById('pdf-action-modal');
    const keepBackdrop = Boolean(previous && !previous.dataset.closing);
    const overlay = document.createElement('div');
    overlay.id = 'pdf-action-modal';
    overlay.setAttribute('inert', '');
    overlay.innerHTML = markup;
    const sheet = overlay.querySelector('.pdf-action-sheet');
    if (keepBackdrop) {
        overlay.style.transition = 'none';
        overlay.style.opacity = '1';
    }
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
        if (keepBackdrop) overlay.style.transition = '';
        overlay.style.opacity = '1';
        sheet.style.transform = 'translateY(0)';
    }, 10);

    let closing = false;
    const close = () => {
        if (closing || !overlay.isConnected) return;
        closing = true;
        clearTimeout(enterTimer);
        overlay.dataset.closing = 'true';
        setInteractiveLayer(overlay, false, 'is-active');
        sheet.querySelectorAll('button').forEach(button => { button.disabled = true; });
        overlay.style.transition = '';
        overlay.style.opacity = '0';
        sheet.style.transform = 'translateY(100%)';
        setTimeout(() => {
            if (!overlay.isConnected) return; // 已被新的面板取代。
            overlay.remove();
            window.unlockScroll();
        }, 300);
    };

    const cancelBtn = overlay.querySelector('.cancel');
    if (cancelBtn) cancelBtn.onclick = close;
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
        if (state.container && state.onScrollFlush) {
            state.container.removeEventListener('touchend', state.onScrollFlush);
            state.container.removeEventListener('scrollend', state.onScrollFlush);
        }
        if (Array.isArray(state.verticalBindings)) {
            state.verticalBindings.forEach(({ el, onScroll }) => {
                if (!el) return;
                if (onScroll) el.removeEventListener('scroll', onScroll);
                if (state.onScrollFlush) {
                    el.removeEventListener('touchend', state.onScrollFlush);
                    el.removeEventListener('scrollend', state.onScrollFlush);
                }
            });
            state.verticalBindings = [];
        }
        if (state.clearSettle) {
            state.clearSettle();
        }
        if (state.onPageHide) {
            window.removeEventListener('pagehide', state.onPageHide);
        }
        if (state.onVisChange) {
            document.removeEventListener('visibilitychange', state.onVisChange);
        }
        if (state.throttleTimer) clearTimeout(state.throttleTimer);
        if (state.promptTimer) clearTimeout(state.promptTimer);
        if (state.autoHideTimer) clearTimeout(state.autoHideTimer);
        window._resumeProgressState = null;
    }
    const toast = document.getElementById('resume-reading-toast');
    if (toast) {
        toast.classList.remove('is-visible');
        toast.onmouseenter = null;
        toast.onmouseleave = null;
        toast.onfocusin = null;
        toast.onfocusout = null;
        const jumpBtn = toast.querySelector('.resume-toast-btn.is-primary');
        const dismissBtn = toast.querySelector('.resume-toast-btn.is-dismiss');
        if (jumpBtn) jumpBtn.onclick = null;
        if (dismissBtn) dismissBtn.onclick = null;
    }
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

    const AUTO_HIDE_MS = 5500;
    const AUTO_HIDE_RESUME_MS = 2500;
    const THROTTLE_MS = 200;
    const MIN_PROMPT_RATIO = window.ReadingProgress.MIN_PROMPT_RATIO ?? 0.15;

    const getVerticalWrappers = () => {
        const viewArticle = document.getElementById('view-article');
        return viewArticle ? Array.from(viewArticle.querySelectorAll('.vertical-wrapper')) : [];
    };

    const getMinPageScrollable = () => Math.max(
        window.ReadingProgress.MIN_SCROLLABLE_PX,
        Math.round((container.clientHeight || 0) * 0.8)
    );

    const getMinVerticalScrollable = (wrapper) => Math.max(
        window.ReadingProgress.MIN_VERTICAL_SCROLLABLE_PX || 400,
        Math.round((wrapper?.clientWidth || 0) * 0.6)
    );

    const getVerticalMetrics = (wrapper) => {
        if (!wrapper || !wrapper.isConnected) return { max: 0, pos: 0, ratio: 0, min: 400 };
        const max = Math.max(0, wrapper.scrollWidth - wrapper.clientWidth);
        const pos = Math.min(max, Math.abs(wrapper.scrollLeft));
        const ratio = max > 0 ? pos / max : 0;
        return { max, pos, ratio, min: getMinVerticalScrollable(wrapper) };
    };

    const state = {
        container,
        hasUserScrolled: false,
        activeVerticalIndex: null,
        isJumping: false,
        promptVisible: false,
        throttleTimer: null,
        promptTimer: null,
        autoHideTimer: null,
        settleTimer: null,
        onScroll: null,
        onScrollFlush: null,
        verticalBindings: [],
        clearSettle: null,
        onPageHide: null,
        onVisChange: null,
        flush: null,
    };

    const clearAutoHide = () => {
        if (state.autoHideTimer) {
            clearTimeout(state.autoHideTimer);
            state.autoHideTimer = null;
        }
    };

    const hideToast = () => {
        clearAutoHide();
        state.promptVisible = false;
        const el = document.getElementById('resume-reading-toast');
        if (el) el.classList.remove('is-visible');
    };

    const scheduleAutoHide = (delayMs = AUTO_HIDE_MS) => {
        clearAutoHide();
        state.autoHideTimer = setTimeout(() => {
            state.autoHideTimer = null;
            if (window._resumeProgressState === state && state.promptVisible) {
                hideToast();
            }
        }, delayMs);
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

    const persistProgress = (scrollTop, maxScroll, minScrollable, verticalIndex = null) => {
        const entry = { projectId, articleId, title, projectTitle, scrollTop, maxScroll, minScrollable };
        if (Number.isInteger(verticalIndex) && verticalIndex >= 0) {
            entry.verticalIndex = verticalIndex;
            entry.pageScrollTop = container.scrollTop;
        }
        window.ReadingProgress.save(entry);
    };

    const saveNow = () => {
        if (!state.hasUserScrolled || !isArticleViewActive()) return;

        const wrappers = getVerticalWrappers();
        if (state.activeVerticalIndex !== null && wrappers[state.activeVerticalIndex]) {
            const vm = getVerticalMetrics(wrappers[state.activeVerticalIndex]);
            if (vm.max >= vm.min) {
                persistProgress(vm.pos, vm.max, vm.min, state.activeVerticalIndex);
                return;
            }
        }

        const pageMax = container.scrollHeight - container.clientHeight;
        const minPage = getMinPageScrollable();
        if (pageMax >= minPage) {
            persistProgress(container.scrollTop, pageMax, minPage);
            return;
        }

        // 外層頁面不夠長時，若文章內有可捲動的直書區塊則改以直書進度為主
        for (let i = 0; i < wrappers.length; i++) {
            const vm = getVerticalMetrics(wrappers[i]);
            if (vm.max >= vm.min) {
                persistProgress(vm.pos, vm.max, vm.min, i);
                return;
            }
        }
    };

    const scheduleSave = () => {
        if (!state.hasUserScrolled || state.throttleTimer) return;
        state.throttleTimer = setTimeout(() => {
            state.throttleTimer = null;
            if (window._resumeProgressState === state) saveNow();
        }, THROTTLE_MS);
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
        const pageMax = container.scrollHeight - container.clientHeight;
        if (container.scrollTop > 0) {
            state.hasUserScrolled = true;
            // 外層主動捲動且非跳轉過場中，若原直書進度已歸零或外層已滑到底則切回頁面進度
            if (!state.isJumping && state.activeVerticalIndex !== null) {
                const wrappers = getVerticalWrappers();
                const curWrapper = wrappers[state.activeVerticalIndex];
                const vm = getVerticalMetrics(curWrapper);
                if (!curWrapper || vm.ratio < window.ReadingProgress.MIN_RATIO || (pageMax >= getMinPageScrollable() && (container.scrollTop / pageMax) >= window.ReadingProgress.COMPLETE_RATIO)) {
                    state.activeVerticalIndex = null;
                }
            }
        }
        if (state.promptVisible && pageMax > 0 && (container.scrollTop / pageMax) >= MIN_PROMPT_RATIO) {
            hideToast();
        }
        scheduleSave();
    };

    state.onScrollFlush = () => {
        if (window._resumeProgressState === state && state.hasUserScrolled) {
            state.flush();
        }
    };

    getVerticalWrappers().forEach((wrapper, idx) => {
        const onVScroll = () => {
            if (window._resumeProgressState !== state) return;
            const vm = getVerticalMetrics(wrapper);
            if (vm.pos > 0) {
                state.hasUserScrolled = true;
                state.activeVerticalIndex = idx;
            }
            if (state.promptVisible && vm.max > 0 && vm.ratio >= MIN_PROMPT_RATIO) {
                hideToast();
            }
            scheduleSave();
        };
        wrapper.addEventListener('scroll', onVScroll, { passive: true });
        wrapper.addEventListener('touchend', state.onScrollFlush, { passive: true });
        wrapper.addEventListener('scrollend', state.onScrollFlush, { passive: true });
        state.verticalBindings.push({ el: wrapper, onScroll: onVScroll });
    });

    state.onPageHide = () => {
        if (window._resumeProgressState === state) state.flush();
    };
    state.onVisChange = () => {
        if (document.visibilityState === 'hidden' && window._resumeProgressState === state) {
            state.flush();
        }
    };

    container.addEventListener('scroll', state.onScroll, { passive: true });
    container.addEventListener('touchend', state.onScrollFlush, { passive: true });
    container.addEventListener('scrollend', state.onScrollFlush, { passive: true });
    window.addEventListener('pagehide', state.onPageHide);
    document.addEventListener('visibilitychange', state.onVisChange);
    window._resumeProgressState = state;

    if (saved && !options.skipPrompt) {
        const modalOverlay = document.getElementById('md-modal');
        state.promptTimer = setTimeout(() => {
            state.promptTimer = null;
            if (window._resumeProgressState !== state || navToken !== window._modalNavigation) return;
            if (!isArticleViewActive()) return;

            const wrappers = getVerticalWrappers();
            const isSavedVertical = Number.isInteger(saved.verticalIndex) && saved.verticalIndex >= 0;
            const targetWrapper = isSavedVertical ? wrappers[saved.verticalIndex] : null;
            const targetInHiddenTab = Boolean(
                targetWrapper
                && targetWrapper.clientWidth === 0
                && targetWrapper.closest('.tab-panel')
            );
            const targetVm = targetWrapper && !targetInHiddenTab ? getVerticalMetrics(targetWrapper) : null;
            const pageMax = container.scrollHeight - container.clientHeight;
            const minPage = getMinPageScrollable();

            const canResumeVertical = Boolean(
                (targetVm && targetVm.max >= targetVm.min)
                || targetInHiddenTab
            );
            const canResumePage = !isSavedVertical && pageMax >= minPage;

            if (!canResumeVertical && !canResumePage) {
                window.ReadingProgress.remove(projectId, articleId);
                return;
            }
            if (saved.scrollRatio < MIN_PROMPT_RATIO) return;
            if (targetVm && targetVm.ratio >= MIN_PROMPT_RATIO) return;
            if (canResumePage && (container.scrollTop / pageMax) >= MIN_PROMPT_RATIO) return;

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
                dismissBtn.setAttribute('aria-label', '略過並清除續讀進度');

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

            let activeSettleTarget = null;
            let activeSettleEnd = null;

            const clearSettle = () => {
                state.isJumping = false;
                if (state.settleTimer) {
                    clearTimeout(state.settleTimer);
                    state.settleTimer = null;
                }
                if (activeSettleTarget) {
                    activeSettleTarget.removeEventListener('wheel', clearSettle);
                    activeSettleTarget.removeEventListener('touchstart', clearSettle);
                    if (activeSettleEnd) {
                        activeSettleTarget.removeEventListener('scrollend', activeSettleEnd);
                    }
                }
                activeSettleTarget = null;
                activeSettleEnd = null;
            };
            state.clearSettle = clearSettle;

            const bindJumpSettle = (targetEl, reduced, applyCorrection) => {
                const settle = () => {
                    clearSettle();
                    if (window._resumeProgressState !== state || !isArticleViewActive() || !targetEl.isConnected) return;
                    applyCorrection();
                    state.flush();
                };
                activeSettleTarget = targetEl;
                activeSettleEnd = settle;
                targetEl.addEventListener('wheel', clearSettle, { passive: true, once: true });
                targetEl.addEventListener('touchstart', clearSettle, { passive: true, once: true });
                if ('onscrollend' in window) {
                    targetEl.addEventListener('scrollend', settle, { once: true });
                    state.settleTimer = setTimeout(settle, 900);
                } else {
                    state.settleTimer = setTimeout(settle, reduced ? 80 : 520);
                }
            };

            if (jumpBtn) {
                jumpBtn.onclick = () => {
                    hideToast();
                    clearSettle();
                    const reduced = Boolean(window.prefersReducedMotion?.());
                    state.hasUserScrolled = true;
                    state.isJumping = true;

                    if (canResumeVertical && targetWrapper) {
                        state.activeVerticalIndex = saved.verticalIndex;
                        // 若直書位於未展開的分頁內，先自動切換至所屬分頁再計算座標
                        const viewArticle = document.getElementById('view-article');
                        let panel = targetWrapper.closest('.tab-panel');
                        while (panel && viewArticle) {
                            if (panel.id && window.getComputedStyle(panel).display === 'none') {
                                const btn = viewArticle.querySelector(`.tab-btn[onclick*="'${panel.id}'"]`);
                                if (btn) btn.click();
                            }
                            panel = panel.parentElement?.closest('.tab-panel') || null;
                        }
                        // 直書還原以區塊內水平進度為主；僅在直書區塊超出可視區時才捲動外層頁面，並依頂部列實測高度預留間距
                        const curPageMax = Math.max(0, container.scrollHeight - container.clientHeight);
                        if (curPageMax > 0) {
                            const topBar = container.querySelector('.modal-top-bar');
                            const topInset = Math.ceil((topBar ? topBar.getBoundingClientRect().height : 72) + 16);
                            const cRect = container.getBoundingClientRect();
                            const wRect = targetWrapper.getBoundingClientRect();
                            const isFullyVisible = wRect.top >= (cRect.top + topInset - 2) && wRect.bottom <= (cRect.bottom + 2);
                            if (!isFullyVisible) {
                                const relTop = container.scrollTop + (wRect.top - cRect.top) - topInset;
                                const outerTop = Math.max(0, Math.min(curPageMax, Math.round(relTop)));
                                if (Math.abs(outerTop - container.scrollTop) > 4) {
                                    container.scrollTo({ top: outerTop, behavior: reduced ? 'auto' : 'smooth' });
                                }
                            }
                        }
                        const curVm = getVerticalMetrics(targetWrapper);
                        if (curVm.max < curVm.min) {
                            window.ReadingProgress.remove(projectId, articleId);
                            clearSettle();
                            return;
                        }
                        targetWrapper.scrollTo({ left: -Math.round(saved.scrollRatio * curVm.max), behavior: reduced ? 'auto' : 'smooth' });
                        bindJumpSettle(targetWrapper, reduced, () => {
                            const nextVm = getVerticalMetrics(targetWrapper);
                            const nextLeft = -Math.round(saved.scrollRatio * nextVm.max);
                            if (Math.abs(nextLeft - targetWrapper.scrollLeft) > 24) {
                                targetWrapper.scrollTo({ left: nextLeft, behavior: 'auto' });
                            }
                        });
                        return;
                    }

                    const curMax = Math.max(0, container.scrollHeight - container.clientHeight);
                    container.scrollTo({ top: Math.round(saved.scrollRatio * curMax), behavior: reduced ? 'auto' : 'smooth' });
                    bindJumpSettle(container, reduced, () => {
                        const nextMax = Math.max(0, container.scrollHeight - container.clientHeight);
                        const nextTop = Math.round(saved.scrollRatio * nextMax);
                        if (Math.abs(nextTop - container.scrollTop) > 24) {
                            container.scrollTo({ top: nextTop, behavior: 'auto' });
                        }
                    });
                };
            }
            if (dismissBtn) {
                dismissBtn.onclick = () => {
                    hideToast();
                    window.ReadingProgress.remove(projectId, articleId);
                };
            }

            toast.onmouseenter = clearAutoHide;
            toast.onfocusin = clearAutoHide;
            toast.onmouseleave = () => {
                if (state.promptVisible) scheduleAutoHide(AUTO_HIDE_RESUME_MS);
            };
            toast.onfocusout = () => {
                if (state.promptVisible) scheduleAutoHide(AUTO_HIDE_RESUME_MS);
            };

            state.promptVisible = true;
            toast.classList.add('is-visible');
            scheduleAutoHide(AUTO_HIDE_MS);
        }, 120);
    }
};
