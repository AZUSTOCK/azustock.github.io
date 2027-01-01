/* ========================================================================== */
/* 7. 首頁視圖、跑馬燈與標籤篩選 (Homepage, Marquee & Filter)                            */
/* ========================================================================== */

// ==========================================
// ✨ Header 社群與分享圖示列渲染引擎 (純 SVG 圖示)
// ==========================================
window.renderSocialLinks = function() {
    const container = document.getElementById('header-social-icons');
    if (!container || !Array.isArray(CONFIG.SOCIAL_LINKS)) return;

    if (CONFIG.SOCIAL_LINKS.length === 0) {
        container.style.display = 'none';
        return;
    }

    container.style.display = '';
    container.innerHTML = CONFIG.SOCIAL_LINKS.map((item, idx) => {
        const rawIcon = typeof item.icon === 'string' ? item.icon.trim() : '';
        const iconSvg = /^<svg[\s>]/i.test(rawIcon) ? rawIcon : (GLOBAL_SVGS[rawIcon] || GLOBAL_SVGS.linkLg);
        const safeName = window.escapeHtml(item.name || '');
        if (item.copyUrl) {
            return `<button type="button" class="header-social-link icon-only-copy" data-social-copy-idx="${idx}" aria-label="${safeName}" data-tooltip="${safeName}">${iconSvg}</button>`;
        }
        const rawUrl = typeof item.url === 'string' ? item.url.trim() : '';
        if (!rawUrl) {
            return `<span class="header-social-link is-disabled" aria-label="${safeName}" aria-disabled="true">${iconSvg}</span>`;
        }
        const safeUrl = window.escapeHtml(rawUrl);
        return `<a class="header-social-link" href="${safeUrl}" target="_blank" rel="noopener noreferrer" aria-label="${safeName}">${iconSvg}</a>`;
    }).join('');

    container.querySelectorAll('button[data-social-copy-idx]').forEach(btn => {
        const item = CONFIG.SOCIAL_LINKS[Number(btn.dataset.socialCopyIdx)];
        if (!item || !item.copyUrl) return;
        btn.addEventListener('click', () => window.handleCopy(btn, item.copyUrl, { title: document.title || 'Azustock' }));
    });

    window.requestAnimationFrame(() => window.syncSocialIconsLayout());
};

// ==========================================
// ✨ Header 社群圖示平衡換行計算 (避免單顆落單，例如 7 顆自動折為 4+3)
// ==========================================
window.syncSocialIconsLayout = function() {
    const container = document.getElementById('header-social-icons');
    if (!container) return;

    const items = Array.from(container.children);
    const total = items.length;
    if (total <= 1) {
        container.style.maxWidth = '';
        return;
    }

    container.style.maxWidth = '';
    const availableWidth = container.clientWidth;
    if (availableWidth <= 0) return;

    const styles = window.getComputedStyle(container);
    const gap = parseFloat(styles.columnGap || styles.gap) || 16;
    const itemWidth = items[0].getBoundingClientRect().width || 36;
    const maxPerRow = Math.max(1, Math.floor((availableWidth + gap + 0.5) / (itemWidth + gap)));

    if (maxPerRow >= total) return;

    const rows = Math.ceil(total / maxPerRow);
    const balancedCols = Math.ceil(total / rows);
    const targetMaxWidth = Math.ceil(balancedCols * itemWidth + (balancedCols - 1) * gap) + 1;
    container.style.maxWidth = `${targetMaxWidth}px`;
};

window.syncProjectCardUI = function(card, proj) {
    if (!card || !proj) return;
    const pid = proj.id;
    const isLocked = proj.required_key && !window.isSecretUnlocked(proj.required_key);
    const isHiddenLock = (proj.lock_mode || 'visible') === 'hidden';
    const lockPrompt = window.getLockPromptText(proj);

    card.classList.toggle('sys-hidden-card', !!proj.is_hidden);
    card.classList.toggle('is-key-locked', !!(isLocked && !isHiddenLock));
    card.classList.toggle('key-hidden-card', !!(isLocked && isHiddenLock));

    let pin = card.querySelector('.card-secret-pin');
    if (isLocked || proj.is_hidden || proj.required_key) {
        if (!pin) {
            card.insertAdjacentHTML('afterbegin', `<div class="card-secret-pin">${GLOBAL_SVGS.secretPin}</div>`);
            pin = card.querySelector('.card-secret-pin');
        }
        pin.classList.toggle('key-lock-pin', !!isLocked);
    } else if (pin) {
        pin.remove();
    }

    const titleH3 = card.querySelector('.card-text h3');
    if (titleH3) {
        const cardTitleHtml = `<span class="card-title-text">${window.parseDynamicText(proj.title, 'CARD_TITLE')}</span>`;
        const cardMetaHtml = proj.meta ? ` <span class="card-meta-text">${window.parseDynamicText(proj.meta, 'CARD_META')}</span>` : '';
        titleH3.innerHTML = `${cardTitleHtml}${cardMetaHtml}`;
        titleH3.classList.remove('is-meta-wrapped');
        if (card.isConnected && window.syncCardMetaLayout) {
            window.requestAnimationFrame(() => window.syncCardMetaLayout(card));
        }
    }

    const descP = card.querySelector('.card-desc-text');
    if (descP) descP.innerHTML = window.parseDynamicText(proj.description, 'CARD_DESC');

    window.syncProjectCardTags(card, proj);

    const prevOverlay = card.querySelector('.card-link-overlay');
    if (prevOverlay) prevOverlay.remove();
    const actionBtn = card.querySelector('.card-action-btn');
    if (isLocked) {
        card.onclick = (e) => {
            e.stopPropagation();
            window.showAccessDeniedToast(proj);
        };
        if (actionBtn) {
            if (!isHiddenLock && proj.articles?.length) {
                actionBtn.style.color = 'var(--error-color)';
                actionBtn.innerHTML = `<div class="card-action-icon-wrap">${GLOBAL_SVGS.secretPinSmall}</div>${window.escapeHtml(lockPrompt)}解鎖`;
            } else if (proj.link) {
                actionBtn.style.color = '';
                actionBtn.innerHTML = `前往外部專案 <span class="action-arrow card-action-arrow" data-dir="up-right">${GLOBAL_SVGS.arrowUpRight}</span>`;
            }
        }
    } else {
        const mountCardOverlay = (href, onClick, isExternal = false) => {
            card.onclick = null;
            const overlay = document.createElement('a');
            overlay.className = 'card-link-overlay';
            overlay.href = href;
            if (isExternal) {
                overlay.target = '_blank';
                overlay.rel = 'noopener noreferrer';
            }
            const plainTitle = typeof window.stripHtml === 'function'
                ? window.stripHtml(window.parseDynamicText(proj.title || pid, 'TOOLTIP')).trim()
                : String(proj.title || pid);
            overlay.setAttribute('aria-label', plainTitle);
            overlay.onclick = onClick;
            card.appendChild(overlay);
        };
        if (proj.articles && proj.articles.length > 0) {
            card.style.cursor = 'pointer';
            mountCardOverlay(`?p=${encodeURIComponent(pid)}`, (e) => {
                if (!window.isPlainLeftClick(e)) return;
                e.preventDefault();
                if (window.currentActiveTag) window.clearFilter();
                window.openProjectIndex(pid);
            });
            if (actionBtn) {
                actionBtn.style.color = '';
                const visibleCount = window.getVisibleArticleCount(proj);
                actionBtn.innerHTML = `<div class="card-action-icon-wrap">${GLOBAL_SVGS.folderClosed}${GLOBAL_SVGS.folderOpen}</div>展開系列 (${visibleCount})`;
            }
        } else if (proj.link) {
            card.style.cursor = 'pointer';
            if (typeof window.isSafeHref !== 'function' || window.isSafeHref(proj.link)) {
                mountCardOverlay(proj.link, () => {
                    if (window.currentActiveTag) window.clearFilter();
                    window.grantDetailKeys(proj.key);
                }, true);
            } else {
                card.onclick = () => { if (window.currentActiveTag) window.clearFilter(); };
            }
            if (actionBtn) {
                actionBtn.style.color = '';
                actionBtn.innerHTML = `前往外部專案 <span class="action-arrow card-action-arrow" data-dir="up-right">${GLOBAL_SVGS.arrowUpRight}</span>`;
            }
        } else {
            card.onclick = () => { if (window.currentActiveTag) window.clearFilter(); };
        }
    }
};

window.syncCardMetaLayout = function(root = document) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    const headings = root.matches && root.matches('.card-text h3')
        ? [root]
        : Array.from(root.querySelectorAll('.card-text h3'));

    headings.forEach(h3 => {
        const metaEl = h3.querySelector('.card-meta-text');
        if (!metaEl) {
            h3.classList.remove('is-meta-wrapped');
            return;
        }
        if (h3.offsetWidth === 0) return;

        // 先恢復為同行狀態量測實際可用寬度（會自動計入右側縮圖寬度）
        h3.classList.remove('is-meta-wrapped');

        const titleEl = h3.querySelector('.card-title-text');
        const metaRects = Array.from(metaEl.getClientRects()).filter(r => r.width > 0 && r.height > 0);
        if (metaRects.length === 0) return;

        const metaMinTop = Math.min(...metaRects.map(r => r.top));
        const metaMaxTop = Math.max(...metaRects.map(r => r.top));
        const metaLineHeight = metaRects[0].height || 16;
        let shouldWrap = (metaMaxTop - metaMinTop) > Math.max(4, metaLineHeight * 0.5);

        if (!shouldWrap && titleEl) {
            const titleRects = Array.from(titleEl.getClientRects()).filter(r => r.width > 0 && r.height > 0);
            if (titleRects.length > 0) {
                const titleLastRect = titleRects.reduce((acc, r) => (r.top > acc.top ? r : acc), titleRects[0]);
                const titleLineHeight = titleLastRect.height || 18;
                if ((metaMinTop - titleLastRect.top) > Math.max(4, titleLineHeight * 0.45)) {
                    shouldWrap = true;
                }
            }
        }

        h3.classList.toggle('is-meta-wrapped', shouldWrap);
    });
};

window.syncProjectCardTags = function(card, proj) {
    const tags = window.getProjectDisplayTags(proj);
    const container = card.querySelector('.tags-container');
    if (!container) return;
    const signature = JSON.stringify(tags);
    if (card.dataset.tagSignature === signature) return;
    card.dataset.tagSignature = signature;
    card.setAttribute('data-tags', tags.join(','));
    const statuses = _getStatusTagSet();
    container.replaceChildren(...tags.map(tag => {
        const el = document.createElement('span');
        el.className = statuses.has(tag) ? 'tag status-tag' : 'tag';
        if (statuses.has(tag)) el.dataset.status = tag;
        el.dataset.tag = tag;
        el.textContent = tag;
        el.onclick = event => window.filterByTag(tag, event, el);
        return el;
    }));
};

let _cachedStatusListRef = null;
let _cachedStatusTagSet = new Set();
function _getStatusTagSet() {
    if (_cachedStatusListRef !== window.STATUS_LIST) {
        _cachedStatusListRef = window.STATUS_LIST;
        _cachedStatusTagSet = new Set(Array.isArray(window.STATUS_LIST) ? window.STATUS_LIST.flat() : []);
    }
    return _cachedStatusTagSet;
}

function _shuffleArray(items) {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function _createMarqueeSeparator() {
    const separator = document.createElement('span');
    separator.className = 'marquee-sep';
    separator.textContent = '|';
    return separator;
}

function _stopMarqueeTrack(track, resetStyle = false) {
    if (track.marqueePlayer) {
        track.marqueePlayer.cancel();
        track.marqueePlayer = null;
    }
    if (resetStyle) {
        track.style.animation = '';
        track.style.transform = '';
        track.style.transition = '';
        track.style.filter = '';
    }
}

window.syncMarqueeDuration = function(captureBase = false) {
    const first = document.querySelector('.marquee-content');
    const baseSec = Number(CONFIG.MARQUEE_SPEED) > 0 ? Number(CONFIG.MARQUEE_SPEED) : 120;
    const width = first ? first.offsetWidth : 0;
    if (width <= 0) {
        window._marqueeDurationSec = baseSec;
        return baseSec;
    }
    if (captureBase || !window._marqueeBaseWidth) {
        window._marqueeBaseWidth = width;
    }
    const scaled = Math.max(12, Number(((width / window._marqueeBaseWidth) * baseSec).toFixed(2)));
    window._marqueeDurationSec = scaled;
    document.documentElement.style.setProperty('--marquee-speed', `${scaled}s`);
    return scaled;
};

function _startMarqueeFromX(tracks, sharedX, baseWidth, durationSec) {
    const remainingTime = Math.max(0, (durationSec * 1000) * (1 - (Math.abs(sharedX) / baseWidth)));
    tracks.forEach(m => {
        const width = m.offsetWidth || baseWidth;
        const startX = width === baseWidth ? sharedX : -((Math.abs(sharedX) / baseWidth) * width);
        _stopMarqueeTrack(m);
        if (remainingTime <= 16) {
            _stopMarqueeTrack(m, true);
            return;
        }
        m.style.transition = 'none';
        m.style.animation = 'none';
        m.style.transform = `translate3d(${startX}px, 0, 0)`;
        const player = m.animate(
            [
                { transform: `translate3d(${startX}px, 0, 0)` },
                { transform: `translate3d(-${width}px, 0, 0)` }
            ],
            { duration: remainingTime, easing: 'linear' }
        );
        m.marqueePlayer = player;
        player.onfinish = () => {
            if (m.marqueePlayer !== player) return;
            _stopMarqueeTrack(m, true);
        };
        if (window.shouldPauseMarqueeTrack?.(m)) {
            player.pause();
        }
    });
}

window.resumeMarquee = function() {
    const tracks = Array.from(document.querySelectorAll('.marquee-content'));
    if (!tracks.length) return;
    const durationSec = window.syncMarqueeDuration();
    const baseWidth = tracks[0].offsetWidth;
    if (baseWidth <= 0) {
        tracks.forEach(m => _stopMarqueeTrack(m, true));
        return;
    }
    // 必須先讀取當前動畫座標再 cancel()，避免 Web Animation 取消瞬間跳回舊靜態位置
    const sharedX = window.getMarqueeCurrentX(tracks[0], baseWidth);
    _startMarqueeFromX(tracks, sharedX, baseWidth, durationSec);
};

// 彈窗／文章解除捲動鎖定時，依暫停經過秒數往前補償跑馬燈座標，保留背景省電同時維持持續流動感
window.advanceMarqueeByElapsed = function(elapsedMs) {
    if (!elapsedMs || elapsedMs < 150) return;
    if (window.prefersReducedMotion?.() || document.hidden) return;
    if (window.currentActiveTag || window.isKotobaActive) return;
    const tracks = Array.from(document.querySelectorAll('.marquee-content'));
    if (!tracks.length) return;
    const durationSec = window.syncMarqueeDuration();
    const baseWidth = tracks[0].offsetWidth;
    if (baseWidth <= 0 || durationSec <= 0) return;
    const currentX = window.getMarqueeCurrentX(tracks[0], baseWidth);
    const deltaPx = ((elapsedMs / (durationSec * 1000)) * baseWidth) % baseWidth;
    const nextX = -((Math.abs(currentX) + deltaPx) % baseWidth);
    _startMarqueeFromX(tracks, nextX, baseWidth, durationSec);
};

window.getVisibleMarqueeTags = function() {
    return [...new Set(window.siteProjects.filter(window.isListingVisible).flatMap(window.getProjectDisplayTags))];
};

window.createTickerTag = function(tag, index) {
    const wrapper = document.createElement('span');
    wrapper.className = 'marquee-tag-wrapper';
    const ticker = document.createElement('span');
    ticker.className = 'clickable-ticker-tag';
    ticker.dataset.tag = tag;
    if (_getStatusTagSet().has(tag)) ticker.dataset.status = tag;
    ticker.onclick = event => window.filterByTag(tag, event);
    const name = document.createElement('span');
    name.className = 'ticker-name';
    name.textContent = tag;
    const change = document.createElement('span');
    const up = index % 2 !== 0;
    change.className = up ? 'stock-up' : 'stock-down';
    change.textContent = `${up ? '▲ +' : '▼ -'}${(Math.random() * 3 + 0.1).toFixed(2)}%`;
    ticker.append(name, ' ', change);
    wrapper.append(ticker, _createMarqueeSeparator());
    return wrapper;
};

// Preserve the current Kotoba and existing ticker order/quotes. Both tracks stay in sync.
window.syncVisibleMarqueeTags = function() {
    const tracks = [...document.querySelectorAll('.marquee-content')];
    if (!tracks.length) return false;
    const wanted = new Set(window.getVisibleMarqueeTags());
    const current = [...tracks[0].querySelectorAll('.clickable-ticker-tag')].map(el => el.dataset.tag);
    if (current.length === wanted.size && current.every(tag => wanted.has(tag))) return false;
    const old = new Set(current);
    const added = [...wanted].filter(tag => !old.has(tag));
    const additions = added.map((tag, i) => window.createTickerTag(tag, current.length + i));
    tracks.forEach(track => {
        _stopMarqueeTrack(track, true);
        for (const ticker of track.querySelectorAll('.clickable-ticker-tag')) {
            if (!wanted.has(ticker.dataset.tag)) ticker.closest('.marquee-tag-wrapper').remove();
        }
        additions.forEach(template => {
            const node = template.cloneNode(true);
            const ticker = node.querySelector('.clickable-ticker-tag');
            ticker.onclick = event => window.filterByTag(ticker.dataset.tag, event);
            node.classList.add('ticker-unlock-flash');
            track.append(node);
            node.addEventListener('animationend', () => node.classList.remove('ticker-unlock-flash'), { once: true });
        });
    });
    window.syncMarqueeDuration();
    return true;
};

// Keep the active filter valid without toggling it off or jumping the page.
window.syncActiveTagFilter = function() {
    const tag = window.currentActiveTag;
    if (!tag) return;
    const previous = window.highlightedCards[window.currentCardIndex];
    const matches = [];
    document.querySelectorAll('[data-tag]').forEach(el => el.classList.toggle('active-tag', el.dataset.tag === tag));
    document.querySelectorAll('.card[data-project-id]').forEach(card => {
        const match = window.cardMatchesTag(card, tag);
        card.classList.toggle('highlighted', match);
        if (!match) card.classList.remove('jump-bump');
        if (match) matches.push(card);
    });
    window.highlightedCards = matches;
    window.currentCardIndex = Math.max(0, matches.indexOf(previous));
    if (!matches.length) window.clearFilter();
    else window.updateFilterToast();
};

window.cardMatchesTag = function(card, tag) {
    const proj = window.siteProjects.find(p => p.id === card.dataset.projectId);
    return !!proj && window.isListingVisible(proj) && window.getProjectDisplayTags(proj).includes(tag);
};

window.refreshHomeKeysUI = function() {
    document.querySelectorAll('.card[data-project-id]').forEach(card => {
        const proj = window.siteProjects.find(p => p.id === card.dataset.projectId);
        if (proj) window.syncProjectCardUI(card, proj);
    });
    const marqueeChanged = window.syncVisibleMarqueeTags();
    window.syncActiveTagFilter();
    if (marqueeChanged && (window.currentActiveTag || window.isKotobaActive)) {
        const track = document.querySelector('.marquee-content');
        const target = window.isKotobaActive ? track?.querySelector('.kotoba-whisper')
            : [...(track?.querySelectorAll('.clickable-ticker-tag') || [])].find(el => el.dataset.tag === window.currentActiveTag);
        if (target && track.offsetWidth > 0) window.centerMarqueeTarget(target, track);
    }
    window.revealUnlockedSecretNodes(document);
    window._refreshOpenProjectIndex?.();
    document.querySelectorAll('.grid').forEach(el => el.dispatchEvent(new Event('scroll')));
    return marqueeChanged;
};

window.focusAndBumpCard = function(targetCard) {
    if (!targetCard) return;
    const cardRect = targetCard.getBoundingClientRect();
    const grid = targetCard.closest('.grid');
    const gridRect = grid ? grid.getBoundingClientRect() : null;

    // 垂直可視區：避開頂部空間與底部啟用中的篩選提示膠囊 (.filter-toast)
    const toastEl = document.getElementById('filter-toast');
    const toastTop = (toastEl && toastEl.classList.contains('active'))
        ? toastEl.getBoundingClientRect().top
        : window.innerHeight;
    const topSafe = 80;
    const bottomSafe = Math.max(topSafe + 40, Math.min(window.innerHeight - 16, toastTop - 16));
    const isVisibleY = cardRect.top >= topSafe && cardRect.bottom <= bottomSafe;

    // 水平可視區：以所屬 .grid 容器與視窗的交集為準，避免卡片在 .grid 內被左右裁切
    const visLeft = gridRect ? Math.max(0, gridRect.left) : 0;
    const visRight = gridRect ? Math.min(window.innerWidth, gridRect.right) : window.innerWidth;
    const availWidth = Math.max(0, visRight - visLeft);
    const padX = Math.min(16, Math.max(0, (availWidth - cardRect.width) / 2));
    const isVisibleX = cardRect.left >= visLeft + padX && cardRect.right <= visRight - padX;

    let distanceX = 0;
    let distanceY = 0;

    if (!isVisibleX && grid && grid.scrollWidth > grid.clientWidth) {
        const cardLeftInGrid = (cardRect.left - gridRect.left) + grid.scrollLeft;
        const idealLeft = cardLeftInGrid - (grid.clientWidth - cardRect.width) / 2;
        const targetLeft = Math.max(0, Math.min(idealLeft, grid.scrollWidth - grid.clientWidth));
        distanceX = Math.abs(targetLeft - grid.scrollLeft);
        grid.scrollTo({ left: targetLeft, behavior: 'smooth' });
    }

    if (!isVisibleY) {
        const usableCenterY = (topSafe + bottomSafe) / 2;
        const cardCenterY = cardRect.top + cardRect.height / 2;
        const deltaY = cardCenterY - usableCenterY;
        const currentScrollY = window.scrollY || document.documentElement.scrollTop || 0;
        const targetTop = Math.max(0, currentScrollY + deltaY);
        distanceY = Math.abs(targetTop - currentScrollY);
        window.scrollTo({ top: targetTop, behavior: 'smooth' });
    }

    const needsScroll = distanceX > 2 || distanceY > 2;
    const dynamicDelay = needsScroll
        ? Math.min(800, Math.max(300, 200 + Math.max(distanceX, distanceY) * 0.4))
        : 50;

    clearTimeout(targetCard._bumpDelayTimer);
    clearTimeout(targetCard._bumpEndTimer);
    targetCard._bumpDelayTimer = setTimeout(() => {
        targetCard.classList.remove('jump-bump');
        void targetCard.offsetWidth;
        targetCard.classList.add('jump-bump');
        targetCard._bumpEndTimer = setTimeout(() => targetCard.classList.remove('jump-bump'), 600);
    }, dynamicDelay);
};

// 7. 取得跑馬燈當前的 X 軸偏移量
window.getMarqueeCurrentX = function(marqueeEl, customWidth = null) {
    const width = customWidth || marqueeEl.offsetWidth;
    if (width <= 0) return 0;
    let currentX = new DOMMatrix(window.getComputedStyle(marqueeEl).transform).m41 % width;
    return currentX > 0 ? currentX - width : currentX;
};

// === 5. 標籤點擊聚焦邏輯 ===
window.currentActiveTag = null; 
window.highlightedCards = []; 
window.currentCardIndex = 0;  

// ==========================================
// ✨ 言の箱專屬：置中閱讀與點擊切換引擎
// ==========================================
window.isKotobaActive = false;
window.currentKotobaNote = null;

// 共用篩選膠囊：言葉不跳轉；一般標籤維持原本的卡片序號。
window.updateFilterToast = function() {
    const toast = document.getElementById('filter-toast');
    if (!toast) return;
    const kotoba = window.isKotobaActive;
    const total = window.highlightedCards.length;
    const active = kotoba || (!!window.currentActiveTag && total > 0);
    setInteractiveLayer(toast, active);
    if (!active) return;
    const next = toast.querySelector('.next-btn');
    if (next) next.disabled = kotoba || total <= 1;
    toast.classList.toggle('is-kotoba', kotoba);
    let count;
    if (kotoba) {
        // 跑馬燈有兩份相同的 DOM，但每則言葉只計一次；移除的舊言葉不算入現有總數。
        const { unlocked, total: noteTotal } = window.getKotobaProgress(window.cachedKotobaList);
        count = `(${unlocked}/${noteTotal})`;
    } else {
        count = `(${window.currentCardIndex + 1}/${total})`;
    }
    const name = document.createElement('span');
    name.className = 'toast-tag-name';
    name.textContent = kotoba ? '言葉' : window.currentActiveTag;
    const text = toast.querySelector('#toast-text');
    if (text) text.replaceChildren(name);
    const counter = toast.querySelector('#toast-count');
    if (counter) counter.textContent = count;
};

window.centerMarqueeTarget = function(targetTagEl, firstContent) {
    const contentWidth = firstContent.offsetWidth;
    void firstContent.offsetWidth;

    // 使用標籤本身的左側座標，避免 wrapper 位移干擾。
    let absoluteLeft = targetTagEl.offsetLeft;
    if (absoluteLeft === 0) {
        absoluteLeft = targetTagEl.getBoundingClientRect().left - firstContent.getBoundingClientRect().left + firstContent.scrollLeft;
    }

    let targetX = ((firstContent.parentElement.clientWidth / 2) - (absoluteLeft + (targetTagEl.offsetWidth / 2))) % contentWidth;
    if (targetX > 0) targetX -= contentWidth;
    window.scrollMarqueeTo(targetX, contentWidth);
};

window.centerKotobaTag = function(event) {
    if (event) event.stopPropagation();
    
    if (window.isKotobaActive) {
        window.clearFilter();
        return;
    }
    
    window.clearFilter(null, { resume: false });
    
    // ✨ 鎖定使用者實際點擊的那一顆言の箱元素
    const targetTagEl = event ? event.target.closest('.kotoba-whisper') : document.querySelector('.kotoba-whisper');
    const firstContent = targetTagEl ? targetTagEl.closest('.marquee-content') : document.querySelector('.marquee-content');
    
    if (targetTagEl && firstContent) {
        window.isKotobaActive = true;
        if (typeof window.currentKotobaNote === 'string' && window.currentKotobaNote.trim()) {
            window.SysStorage.add('sys_clicked_kotoba', window.currentKotobaNote);
        }
        document.querySelectorAll('.kotoba-whisper').forEach(t => {
            t.classList.add('is-active');
        });

        window.centerMarqueeTarget(targetTagEl, firstContent);
        window.updateFilterToast();
    }
};

window.clearFilter = function(event, options = {}) {
    if (event) event.stopPropagation();
    const shouldResume = options.resume !== false;
    window.currentActiveTag = null;
    window.highlightedCards = [];
    window.currentCardIndex = 0;
    window.isKotobaActive = false; // ✨ 重置言の箱狀態
    
    document.querySelectorAll('.card').forEach(c => c.classList.remove('highlighted', 'jump-bump'));
    document.querySelectorAll('.active-tag').forEach(t => t.classList.remove('active-tag'));
    
    // ✨ 清除言の箱的專屬高光特效
    document.querySelectorAll('.kotoba-whisper').forEach(t => {
        t.classList.remove('is-active');
    });

    window.updateFilterToast();
    if (shouldResume) window.resumeMarquee();
};

window.filterByTag = function(targetTag, event, clickedElement) {
    if (event) event.stopPropagation();
    if (window.currentActiveTag === targetTag) return window.clearFilter();

    window.clearFilter(null, { resume: false });
    window.currentActiveTag = targetTag;
    window.highlightedCards = []; 
    
    // ✨ 鎖定使用者實際點擊的那一顆標籤元素
    let targetTagEl = null;
    if (event && event.target) {
        targetTagEl = event.target.closest('.clickable-ticker-tag');
    }
    if (!targetTagEl && clickedElement) {
        targetTagEl = clickedElement.closest('.clickable-ticker-tag');
    }
    
    const firstContent = targetTagEl ? targetTagEl.closest('.marquee-content') : document.querySelector('.marquee-content');
    if (!targetTagEl && firstContent) {
        targetTagEl = [...firstContent.querySelectorAll('.clickable-ticker-tag')].find(el => el.dataset.tag === targetTag);
    }
    
    if (targetTagEl && firstContent) {
        window.centerMarqueeTarget(targetTagEl, firstContent);
    }

    document.querySelectorAll('[data-tag]').forEach(t => {
        if (t.dataset.tag === targetTag) t.classList.add('active-tag');
    });
    document.querySelectorAll('.card[data-project-id]').forEach(card => {
        if (window.cardMatchesTag(card, targetTag)) {
            card.classList.add('highlighted');
            window.highlightedCards.push(card);
        }
    });

    if (window.highlightedCards.length === 0) {
        window.clearFilter(); 
        return;
    }

    let clickedCard = clickedElement ? clickedElement.closest('.card') : null;
    window.currentCardIndex = clickedCard ? Math.max(0, window.highlightedCards.indexOf(clickedCard)) : 0;

    window.updateFilterToast();

    if (window.highlightedCards.length > 0) window.focusAndBumpCard(window.highlightedCards[window.currentCardIndex]);
};

// ✨ 抽出共用引擎：跑馬燈平滑定位動畫
window.scrollMarqueeTo = function(targetX, contentWidth) {
    const tracks = Array.from(document.querySelectorAll('.marquee-content'));
    if (!tracks.length || !contentWidth || contentWidth <= 0) return;
    const reduced = Boolean(window.prefersReducedMotion?.());
    // 先讀取當前座標再 cancel()，避免從 Web Animation 切入定位時瞬移
    const items = tracks.map(m => {
        const currentX = window.getMarqueeCurrentX(m, contentWidth);
        _stopMarqueeTrack(m);
        const duration = reduced ? 0.01 : (0.8 + ((Math.abs(targetX - currentX) / contentWidth) * 0.7));
        return { m, currentX, duration };
    });
    items.forEach(({ m, currentX }) => {
        m.style.transition = 'none';
        m.style.transform = `translate3d(${currentX}px, 0, 0)`;
        m.style.animation = 'none';
    });
    void tracks[0].offsetWidth;
    items.forEach(({ m, duration }) => {
        m.style.transition = `transform ${duration}s cubic-bezier(0.22, 1, 0.36, 1)`;
        m.style.transform = `translate3d(${targetX}px, 0, 0)`;
    });
};

window.scrollToNextCard = function(event) {
    if (event) event.stopPropagation();
    if (window.isKotobaActive || !window.currentActiveTag || window.highlightedCards.length <= 1) return;

    window.currentCardIndex = (window.currentCardIndex + 1) % window.highlightedCards.length;
    window.updateFilterToast();
    
    if (window.highlightedCards.length > 0) window.focusAndBumpCard(window.highlightedCards[window.currentCardIndex]);
};

// ==========================================
// ✨ 系統權限切換重刷引擎 (System Override UI Updater)
// ==========================================
window.refreshUIAfterOverrideToggle = function() {
    const tracks = [...document.querySelectorAll('.marquee-content')];
    const starts = tracks.map(track => window.getMarqueeCurrentX(track));
    window._listingRevision++;
    const changed = window.refreshHomeKeysUI();
    // 保留 Override 的光速注入動畫；不再依賴尚未顯示的機密 DOM 量測。
    if (changed && !window.prefersReducedMotion?.() && window.isSystemOverrideActive() && !window.currentActiveTag && !window.isKotobaActive) {
        tracks.forEach((track, i) => {
            const width = track.offsetWidth;
            if (!width) return;
            const start = Math.min(0, starts[i]) % width;
            const distance = Math.abs(-width - start);
            const duration = Math.max(600, Math.min(1600, distance / width * 2000));
            track.style.animation = 'none';
            const player = track.animate([
                { transform: `translate3d(${start}px, 0, 0)`, filter: 'blur(0px)' },
                { transform: `translate3d(${start - distance * 0.5}px, 0, 0)`, filter: 'blur(3px)' },
                { transform: `translate3d(-${width}px, 0, 0)`, filter: 'blur(0px)' }
            ], { duration, easing: 'ease-in-out' });
            track.marqueePlayer = player;
            player.onfinish = () => {
                if (track.marqueePlayer !== player) return;
                _stopMarqueeTrack(track, true);
            };
        });
        window.syncMarqueePlayback?.();
    }
    window.dispatchEvent(new Event('resize'));
};

// === 3. JSON 資料載入與卡片動態生成 ===
async function loadProjects() {
    const dynamicNav = document.getElementById('dynamic-nav');
    const portfolioSections = document.getElementById('portfolio-sections');
    const marquee = document.getElementById('marquee-text');

    try {
        // ✨ 核心資料載入：從記憶體快取取得 projects 的專屬 Hash 版號
        const projVersion = window.getResVersion('projects');
        const response = await fetch(`${CONFIG.DATA_SOURCE}?v=${projVersion}`);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status} (${CONFIG.DATA_SOURCE})`);
        }
        const db = await response.json();
        
        const categories = db.categories;
        const projects = db.projects;

        // ✨ 建立狀態時間驗證引擎
        const nowMs = new Date().getTime();
        const expireMs = CONFIG.TAG_EXPIRE_DAYS * 24 * 60 * 60 * 1000;
        // 1. 共用過期驗證函式 (您目前已經有的)
        const evaluateExpiration = (val, type = 'status') => {
            if (val === true || String(val).toLowerCase() === 'true') return true; 
            if (typeof val === 'string') {
                const cleanVal = val.trim(); 
                if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(cleanVal)) {
                    const targetDate = new Date(cleanVal.replace(/-/g, '/')).getTime();
                    if (isNaN(targetDate)) return !!val;
                    return type === 'hidden' ? nowMs < targetDate : (nowMs - targetDate) <= expireMs;
                }
            }
            return !!val; 
        };

        // ✨ 請將這整段補回來：處理「標籤陣列」的過期過濾器
        const parseAndFilterTags = (tags) => {
            if (!tags || !Array.isArray(tags)) return [];
            let validTags = [];
            tags.forEach(tag => {
                const strTag = String(tag).trim(); 
                const match = strTag.match(/^([A-Za-z0-9_-]+):\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2})$/i);
                const isExpirable = match && CONFIG.EXPIRABLE_TAGS.includes(match[1].toUpperCase());
                
                if (isExpirable) {
                    const baseTag = match[1].toUpperCase();
                    const tagDate = new Date(match[2].replace(/-/g, '/')).getTime();
                    if (!isNaN(tagDate) && (nowMs - tagDate <= expireMs)) {
                        validTags.push(baseTag);
                    }
                } else {
                    validTags.push(strTag); 
                }
            });
            return validTags;
        };

        const normalizeItem = item => {
            [...CONFIG.STATUS_FLAG_KEYS, 'pinned'].forEach(k => {
                if (item[k] !== undefined) item[k] = evaluateExpiration(item[k], 'status');
            });
            if (item.is_hidden !== undefined) item.is_hidden = evaluateExpiration(item.is_hidden, 'hidden');
            item.tags = parseAndFilterTags(item.tags);
        };
        projects.forEach(p => {
            normalizeItem(p);
            (p.articles || []).forEach(normalizeItem);
        });
        window.siteProjects = projects;
        window._listingRevision++;

        // 1. 只渲染當前可見的標籤；初始無標籤時也保留雙軌供之後解鎖使用。
        if (marquee) {
            const kotobaList = await window.getKotobaList();
            const tags = _shuffleArray(window.getVisibleMarqueeTags());
            const nodes = tags.map(window.createTickerTag);
            window.currentKotobaNote = null;
            if (kotobaList.length) {
                let lastMarqueeKotoba = null;
                try { lastMarqueeKotoba = sessionStorage.getItem('sys_last_marquee_kotoba'); } catch (_) {}
                const note = window.pickKotoba(kotobaList, { exclude: lastMarqueeKotoba });
                if (note) {
                    window.currentKotobaNote = note;
                    try { sessionStorage.setItem('sys_last_marquee_kotoba', note); } catch (_) {}
                    const wrapper = document.createElement('span');
                    wrapper.className = 'marquee-tag-wrapper';
                    const whisper = document.createElement('span');
                    whisper.className = 'kotoba-whisper';
                    whisper.textContent = `『${note.replace(/\n/g, ' ').replace(/> /g, '').trim()}』`;
                    wrapper.append(whisper, _createMarqueeSeparator());
                    nodes.splice(Math.floor(Math.random() * (nodes.length + 1)), 0, wrapper);
                }
            }
            const container = marquee.parentElement;
            const tracks = [0, 1].map(() => {
                const track = document.createElement('div');
                track.className = 'marquee-content';
                nodes.forEach(node => {
                    const copy = node.cloneNode(true);
                    const ticker = copy.querySelector('.clickable-ticker-tag');
                    if (ticker) ticker.onclick = event => window.filterByTag(ticker.dataset.tag, event);
                    const whisper = copy.querySelector('.kotoba-whisper');
                    if (whisper) whisper.onclick = event => window.centerKotobaTag(event);
                    track.append(copy);
                });
                return track;
            });
            container.replaceChildren(...tracks);
            window.syncMarqueeDuration(true);
            container.onclick = e => {
                if ((window.currentActiveTag || window.isKotobaActive) && !e.target.closest('.clickable-ticker-tag') && !e.target.closest('.kotoba-whisper')) window.clearFilter();
            };
            container.onmouseenter = () => {
                if (document.body.classList.contains('is-touch-device')) return;
                document.querySelectorAll('.marquee-content').forEach(m => { if (m.marqueePlayer) m.marqueePlayer.pause(); });
            };
            container.onmouseleave = () => window.syncMarqueePlayback?.();
        } else {
            window.syncVisibleMarqueeTags();
        }

        // 2. 動態生成分類區塊 (批次串接後一次寫入 DOM，避免迴圈內反覆觸發 HTML 解析器)
        let navHtmlBuffer = '';
        let sectionsHtmlBuffer = '';

        categories.forEach((cat, idx) => {
            const navNum = String(idx + 1).padStart(2, '0');
            const menuDescHtml = cat.meta ? `<span class="nav-item-desc">${cat.meta}</span>` : '';
            const navItemStyle = `--nav-delay: ${idx * 45}ms;${cat.watermark_url ? ` --custom-watermark: url('${cat.watermark_url}');` : ''}`;
            navHtmlBuffer += `
            <li style="${navItemStyle}">
                <a href="#${cat.id}-section" class="nav-item">
                    <div class="nav-item-top">
                        <span class="nav-item-index">${navNum}</span>
                        <span class="nav-item-arrow" aria-hidden="true">${GLOBAL_SVGS.navPlane}</span>
                    </div>
                    <span class="nav-item-title">${cat.title}</span>
                    ${menuDescHtml}
                </a>
            </li>`;

            const sectionMetaHtml = cat.meta ? `<span class="section-meta">- ${cat.meta}</span>` : '';
            const sectionDescHtml = cat.description ? `<p class="section-desc">${cat.description}</p>` : '';
            const sectionImageHtml = cat.cover_image ? `<img src="${cat.cover_image}" alt="icon" loading="lazy" class="section-icon is-loading" onload="this.classList.remove('is-loading')" onerror="window.handleImageError(this)">` : '';
            const watermarkStyle = cat.watermark_url ? ` style="--custom-watermark: url('${cat.watermark_url}');"` : '';

            sectionsHtmlBuffer += `
            <section id="${cat.id}-section"${watermarkStyle}>
                <div class="section-header-layout">
                <div class="section-header-left">
                    <h2>${cat.title}${sectionMetaHtml}</h2>
                    ${sectionDescHtml}
                </div>
                ${sectionImageHtml}
                </div>
                
                <div class="scroll-wrapper">
                <div class="scroll-hint hint-left" id="${cat.id}-hint-left"></div>
                <div class="grid" id="${cat.id}-grid"></div>
                <div class="scroll-hint hint-right" id="${cat.id}-hint-right"></div>
                </div>
            </section>`;
        });

        dynamicNav.innerHTML = navHtmlBuffer;
        portfolioSections.innerHTML = sectionsHtmlBuffer;

        // 3. 填入專案卡片
        projects.forEach(data => {
            const targetGrid = document.getElementById(`${data.category}-grid`); 
            if (!targetGrid) return;

            const card = document.createElement('div');
            card.className = 'card';
            
            card.setAttribute('data-required-key', typeof data.required_key === 'string' ? data.required_key : JSON.stringify(data.required_key || ''));
            card.setAttribute('data-project-id', data.id);
            const hasAction = (data.articles && data.articles.length > 0) || data.link;
            if (!hasAction) {
                card.addEventListener('mouseenter', () => { card.style.cursor = window.currentActiveTag ? 'pointer' : 'default'; });
            }

            const cardImageHtml = data.cover_image ? `<img src="${data.cover_image}" alt="cover" loading="lazy" class="card-thumb-img is-loading" onload="this.classList.remove('is-loading')" onerror="window.handleImageError(this)">` : '';
            const cardDescHtml = data.description ? `<p class="card-desc-text"></p>` : '';
            const absolutePinHtml = data.pinned ? `<div class="card-pin">${GLOBAL_SVGS.pin}</div>` : '';

            const metaParts = [];
            if (data.date) metaParts.push(data.date);
            if (data.version) metaParts.push(String(data.version).trim().replace(/^\d/, 'v$&')); 
            const cardDateHtml = metaParts.length > 0 ? `<div class="card-date-badge">[${metaParts.join(' • ')}]</div>` : '';

            card.innerHTML = `
                ${absolutePinHtml}${cardDateHtml} 
                <div class="card-content-wrapper">
                    <div class="card-text"><h3 style="margin-top: 0; margin-bottom: 0.4rem;"></h3>${cardDescHtml}</div>
                    ${cardImageHtml ? `<div class="card-image">${cardImageHtml}</div>` : ''}
                </div>
                <div class="tags-container"></div>${hasAction ? '<div class="card-action-btn"></div>' : ''}`;
            window.syncProjectCardUI(card, data);
            
            targetGrid.appendChild(card);
        });

        if (window.syncCardMetaLayout) {
            window.syncCardMetaLayout(portfolioSections);
            if (document.fonts && document.fonts.ready) {
                document.fonts.ready.then(() => window.syncCardMetaLayout(portfolioSections));
            }
        }

        // 綁定捲軸與 Intersection Observer
        categories.forEach(cat => {
            const grid = document.getElementById(`${cat.id}-grid`);
            const hintRight = document.getElementById(`${cat.id}-hint-right`);
            const hintLeft = document.getElementById(`${cat.id}-hint-left`); 
            
            if (grid && hintRight && hintLeft) {
                window.initScrollHints(grid, hintLeft, hintRight);
                // ==========================================
                // ✨ 將向右與向左按鈕的點擊行為，升級為「畫廊置中模式」(過濾隱藏卡片)
                // ==========================================
                hintRight.addEventListener('click', () => window.scrollContainerByItem(grid, '.card', 1));
                hintLeft.addEventListener('click', () => window.scrollContainerByItem(grid, '.card', -1));
            }
            if (grid && grid.children.length === 0) document.getElementById(`${cat.id}-section`).style.display = 'none';
        });

        const cardObserver = new IntersectionObserver((entries, observer) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) { entry.target.classList.add('show'); observer.unobserve(entry.target); }
            });
        }, { root: null, rootMargin: '0px 0px -50px 0px', threshold: 0.1 });
        document.querySelectorAll('.card').forEach(card => cardObserver.observe(card));
        window.observeNotificationCards?.();

        // 路由解析 (支援系統彈窗 ?sys=... 與文章 ?p=...&a=... + hash)
        const urlParams = new URLSearchParams(window.location.search);
        setTimeout(() => {
            if (!window.handleSystemModalRouting?.(urlParams)) {
                window.handleAppRouting(urlParams.get('p'), urlParams.get('a'), window.location.hash || null);
            }
        }, 300);

    } catch (err) {
        console.error("載入失敗:", err);
        
        // ✨ 判斷是否為網路斷線或無法連線
        const isOffline = !navigator.onLine || (err.message && err.message.includes('Failed to fetch'));
        const errorTitle = isOffline ? "ERR: NO INTERNET CONNECTION" : "ERR: FAILED TO FETCH DATA";
        const errorDetail = err.message ? err.message.toUpperCase() : "UNKNOWN_SYSTEM_ERROR";
        const errorSub = isOffline ? "請檢查您的網路設定，連線恢復後請重新整理。" : `[SYS_DUMP] ${errorDetail}`;
        
        portfolioSections.innerHTML = `
            <div class="error-container" style="flex-direction: column; gap: 0.8rem;">
                <span class="error-text" onclick="this.style.opacity='0.5'; this.innerHTML='>_ REBOOTING...'; window.location.reload();">
                    ${GLOBAL_SVGS.retry} ${errorTitle}
                </span>
                <span style="font-family: 'Courier New', monospace; font-size: 0.8rem; color: var(--muted); opacity: 0.6; letter-spacing: 0.05em;">
                    ${errorSub}
                </span>
            </div>
        `;
        
        // 確保萬一卡在啟動畫面時，強制關閉重開機遮罩
        if (window.hideSystemRebootScreen) window.hideSystemRebootScreen(false);

        if (marquee) { 
            const marqueeMsg = isOffline ? "NETWORK OFFLINE • PLEASE CHECK CONNECTION • " : "SYSTEM OFFLINE • ERROR • ";
            marquee.innerHTML = `<span>${marqueeMsg}</span>`.repeat(6); 
            marquee.style.color = "var(--error-color)"; 
        }
    }
}

