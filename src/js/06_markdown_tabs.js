/* ========================================================================== */
/* 6. Markdown 渲染器、語系與分頁引擎 (Markdown, i18n, Tabs & Anchors)                 */
/* ========================================================================== */

// ==========================================
// ✨ 攔截 Markdown 渲染，讓圖片一出生就自帶載入中特效，0毫秒延遲！
// ==========================================
const renderer = new marked.Renderer();

// ==========================================
// ✨ 輔助函數：渲染影音標籤 (Video / Audio)
// ==========================================
function renderMediaTag(cleanMediaUrl, ext, isVideo, posterUrl, altText, imgTitle, ar = '') {
    const esc = window.escapeHtml;
    const displayTitle = esc(altText || imgTitle || (isVideo ? '影片播放' : '音樂播放'));
    const iconSvg = isVideo ? GLOBAL_SVGS.videoIcon : GLOBAL_SVGS.audioIcon;
    const styleBody = ar ? `aspect-ratio: ${ar}; width: 100%;` : (isVideo ? 'aspect-ratio: 16/9; width: 100%;' : '');
    const mediaTag = window.buildMediaElementHtml({
        src: cleanMediaUrl,
        ext,
        isVideo,
        poster: (isVideo && posterUrl) ? posterUrl : '',
        aspectStyle: styleBody,
    });

    // ✨ 注入重新整理按鈕（破圖時自動委派 retryMedia），並在有全螢幕按鈕時加入分隔線
    const actionBtns = `
        <div style="display: flex; gap: 0.5rem; align-items: center;">
            <button class="mermaid-btn" data-tooltip="重新整理" onclick="event.stopPropagation(); window.reloadMediaContainer(this);">${GLOBAL_SVGS.mermaidReload}</button>
            ${isVideo ? `
            <div style="width: 1px; height: 16px; background: var(--card-border); margin: 0 2px; align-self: center;"></div>
            <button class="mermaid-btn" data-tooltip="全螢幕檢視" onclick="window.toggleWebFullscreen(this.closest('.media-container-wrapper').querySelector('video'))">${GLOBAL_SVGS.mermaidFull}</button>
            ` : ''}
        </div>
    `;

    return `
    <div class="media-container-wrapper">
        <div class="media-container-header" onclick="event.stopPropagation();">
            <div class="media-container-title">
                ${iconSvg}<span style="transform: translateY(1px);">${displayTitle}</span>
            </div>
            ${actionBtns}
        </div>
        ${mediaTag}
    </div>`;
}

// ==========================================
// 1. ✨ 核心主圖片渲染器 (經過重構，極度乾淨！)
// ==========================================
renderer.image = function(token_or_href, title, text) {
    const href = typeof token_or_href === 'object' ? token_or_href.href : token_or_href;
    const altText = typeof token_or_href === 'object' ? token_or_href.text : text;
    const imgTitle = typeof token_or_href === 'object' ? token_or_href.title : title; 
    
    // ✨ 加上這行：將 alt 轉為小寫並去除空白，防止大小寫判定失敗
    const cleanAlt = (altText || '').trim().toLowerCase();

    if (!href) return '';
    
    let decodedHref = href.replace(/%23/g, '#');
    
    // 🔥 擷取並分離真實寬高參數
    let w = '', h = '';
    const wMatch = decodedHref.match(/&w=(\d+)/);
    const hMatch = decodedHref.match(/&h=(\d+)/);
    if (wMatch && hMatch) {
        w = wMatch[1];
        h = hMatch[1];
        // 從原本的網址中剔除這兩個參數
        decodedHref = decodedHref.replace(/&w=\d+/, '').replace(/&h=\d+/, '');
    }
    
    // 給 PDF 或影音使用的比例字串 (利用原生 CSS 支援的 W/H 寫法)
    let ar = (w && h) ? `${w}/${h}` : '';

    // ✨ 為了相容之前的舊版 &ar= 參數，我們還是要保留這個檢查
    const arMatch = decodedHref.match(/&ar=([0-9.]+)/);
    if (arMatch) { 
        ar = arMatch[1];
        // 從原本的網址中剔除這個參數
        decodedHref = decodedHref.replace(/&ar=[0-9.]+/, '');
    }

    let cleanMediaUrl = decodedHref;
    let posterUrl = '';
    if (decodedHref.includes('#poster=')) {
        const parts = decodedHref.split('#poster=');
        cleanMediaUrl = parts[0]; posterUrl = parts[1];
    }
    
    const pureUrlForExt = cleanMediaUrl.split('?')[0];

    // 1. 攔截 PDF (🔥 補上 ar 參數)
    if (pureUrlForExt.match(/\.pdf$/i)) return renderPDFIframe(cleanMediaUrl, altText, posterUrl, ar);

    // 2. 攔截影音 (🔥 補上 ar 參數)
    const isVideo = pureUrlForExt.match(/\.(mp4|webm|ogg)$/i);
    const isAudio = pureUrlForExt.match(/\.(mp3|wav)$/i);
    if (isVideo || isAudio) {
        const ext = pureUrlForExt.split('.').pop().toLowerCase();
        return renderMediaTag(cleanMediaUrl, ext, isVideo, posterUrl, altText, imgTitle, ar);
    }

    // 3. 一般圖片
    let srcUrl = decodedHref, fullUrl = decodedHref;
    if (decodedHref.includes('#full=')) {
        const parts = decodedHref.split('#full=');
        srcUrl = parts[0]; fullUrl = parts[1];
    }

    // 🔥 改用原生 HTML width / height 屬性，並強制鎖死 aspect-ratio，徹底防止透明 SVG 替換造成的高度塌陷！
    const sizeAttr = (w && h) ? `width="${w}" height="${h}" style="aspect-ratio: ${w}/${h};" ` : '';

    // 🔥 替換 imgTag，注入真實尺寸
    const escImg = window.escapeHtml;
    const safeSrcUrl = window.isSafeHref(srcUrl) ? escImg(srcUrl) : '';
    const safeFullUrl = window.isSafeHref(fullUrl) ? escImg(fullUrl) : safeSrcUrl;
    const imgTag = `<img src="${safeSrcUrl}" data-full="${safeFullUrl}" alt="${escImg(altText || '')}" class="is-loading" ${sizeAttr}loading="lazy" onload="this.classList.remove('is-loading')" onerror="window.handleImageError(this)">`;
    const zoomBtnHtml = `<button class="zoom-btn" data-tooltip="放大檢視" onclick="window.openLightbox(this, event)">${GLOBAL_SVGS.zoomIcon}</button>`;
    const floatingZoomBtnHtml = `<button class="zoom-btn floating" data-tooltip="放大檢視" onclick="window.openLightbox(this, event)">${GLOBAL_SVGS.zoomIcon}</button>`;

    if (imgTitle) {
        let figureClass = (cleanAlt === 'float-right' || cleanAlt === 'float-left') ? ` class="${cleanAlt}"` : '';
        return `<figure${figureClass}>${imgTag}<figcaption>${imgTitle}${zoomBtnHtml}</figcaption></figure>`;
    } else {
        if (cleanAlt === 'icon' || cleanAlt === 'badge') return imgTag;
        let figureClass = 'no-caption' + ((cleanAlt === 'float-right' || cleanAlt === 'float-left') ? ` ${cleanAlt}` : '');
        return `<figure class="${figureClass}">${imgTag}${floatingZoomBtnHtml}</figure>`;
    }
};

// 2. ✨ 攔截 Mermaid 程式碼區塊與一般程式碼區塊
renderer.code = function(token_or_code, language, isEscaped) {
    const lang = typeof token_or_code === 'object' ? token_or_code.lang : language;
    
    let rawText = typeof token_or_code === 'object' ? token_or_code.text : token_or_code;

    if (lang && lang.startsWith('mermaid')) {
        const globalMermaidClasses = window.cachedMermaidStyles || '';
        if (globalMermaidClasses) {
            rawText = rawText.replace(/^(graph\s+[A-Za-z]+|flowchart\s+[A-Za-z]+)/im, `$1\n${globalMermaidClasses}\n`);
        }

        const encodedText = encodeURIComponent(rawText);
        const processedText = window.processMermaidCssVars(rawText);

        let chartTitle = "流程圖 (Flowchart)";
        const fullLang = typeof token_or_code === 'object' ? (token_or_code.lang || language) : (language || '');
        const titleMatch = fullLang.match(/\[(.*?)\]/);
        
        if (titleMatch && titleMatch[1]) {
            chartTitle = titleMatch[1];
        } else if (window._lastMarkdownHeadings && window._lastMarkdownHeadings.length > 0) {
            chartTitle = window._lastMarkdownHeadings[window._lastMarkdownHeadings.length - 1];
        }

        // 🔥 解析自訂高度 (例如：?h=800) 並塞入 data 屬性，交給渲染後端計算
        let customHeightAttr = "";
        const hMatch = fullLang.match(/[?&]h=(\d+)/i);
        if (hMatch) {
            customHeightAttr = ` data-custom-height="${hMatch[1]}"`;
        }

        // ✨ 完整歸還你的工具列與按鈕 HTML！請完整覆蓋原本 return 的這整段：
        return `
        <div class="mermaid-container" data-zoom="1" data-x="0" data-y="0">
            <div class="mermaid-toolbar" onclick="event.stopPropagation();">
                <span class="mermaid-title">${chartTitle}</span>
                <div class="mermaid-btns">
                    <button class="mermaid-btn" onclick="window.zoomMermaid(this, 'zoom-in')" data-tooltip="放大">${GLOBAL_SVGS.mermaidZoomIn}</button>
                    <button class="mermaid-btn" onclick="window.zoomMermaid(this, 'zoom-out')" data-tooltip="縮小">${GLOBAL_SVGS.mermaidZoomOut}</button>
                    <button class="mermaid-btn" onclick="window.zoomMermaid(this, 'center')" data-tooltip="置中">
                        ${GLOBAL_SVGS.crosshair}
                    </button>
                    <button class="mermaid-btn" onclick="window.zoomMermaid(this, 'reset')" data-tooltip="初始狀態">${GLOBAL_SVGS.mermaidReset}</button>
                    
                    <div class="action-btn-divider desktop-only"></div>
                    
                    <button class="mermaid-btn" onclick="window.reloadMermaid(this)" data-tooltip="重新整理">${GLOBAL_SVGS.mermaidReload}</button>
                    <button class="mermaid-btn desktop-only" data-tooltip="下載" onclick="window.downloadMermaidPNG(this)">${GLOBAL_SVGS.download}</button>
                    
                    <div style="width: 1px; height: 16px; background: var(--card-border); margin: 0 2px; align-self: center;"></div>
                    
                    <button class="mermaid-btn" onclick="window.fullscreenMermaid(this)" data-tooltip="放大檢視">${GLOBAL_SVGS.mermaidFull}</button>
                </div>
            </div>
            <!-- 🔥 帶有等比縮放引擎的 Wrapper，並加入內距與 normal 行高防止文字撐破畫布 -->
            <div class="mermaid-wrapper" style="padding: 1.5rem; line-height: normal;"${customHeightAttr}>
                <div class="mermaid" data-original-text="${encodedText}">${processedText}</div>
            </div>
        </div>`;
    }

    // ✨ 非 Mermaid 的普通程式碼區塊：加上複製按鈕、語言標籤與「檔案名稱」
    const fullLang = typeof token_or_code === 'object' ? (token_or_code.lang || language) : (language || '');
    
    // 解析自訂檔案名稱，例如 `javascript [main.js]`
    let fileName = '';
    const titleMatch = fullLang.match(/\[(.*?)\]/);
    if (titleMatch && titleMatch[1]) {
        fileName = titleMatch[1].trim();
    }
    
    const cleanLang = (fullLang ? fullLang.split('[')[0].trim() : '') || 'text'; // 容錯處理，預設為 text
    const safeLang = window.escapeHtml(cleanLang);
    const safeFileName = fileName ? window.escapeHtml(fileName) : '';
    const codeClassLang = window.escapeHtml(cleanLang.replace(/[^a-zA-Z0-9_+-]/g, '') || 'text');
    const escapedText = window.escapeHtml(rawText);

    const copyIcon = GLOBAL_SVGS.copy;

    // ✨ 核心修復：將語言與檔案名稱合併，中間加個分隔線，徹底解決重疊！
    const labelContent = safeFileName 
        ? `${safeLang} <span style="opacity: 0.3; margin: 0 6px;">|</span> <span style="text-transform: none; color: var(--accent-2);">${safeFileName}</span>` 
        : safeLang;

    return `
    <div class="code-block-wrapper" style="position: relative;">
        <!-- ✨ 拔除 title 屬性，就不會有系統預設的 tooltip 跑出來了 -->
        <div class="code-lang-label">${labelContent}</div>
        <button class="code-copy-btn" onclick="window.copyCodeBlock(this)">
            ${copyIcon} <span class="copy-text">Copy</span>
        </button>
        <pre><code class="language-${codeClassLang}">${escapedText}</code></pre>
    </div>`;
};

// ==========================================
// ✨ 新增：程式碼區塊一鍵複製引擎
// ==========================================
window.copyCodeBlock = function(btn) {
    // 防止重複點擊
    if (btn.classList.contains('copied')) return;
    
    // 往上找到外層容器，再往下精準抓取 code 裡面的文字
    const wrapper = btn.closest('.code-block-wrapper');
    const codeEl = wrapper.querySelector('code');
    if (!codeEl) return;

    // innerText 會自動處理好換行與跳脫字元，拿來複製最精準
    const textToCopy = codeEl.innerText;

    // 儲存原本的按鈕內容
    const originalHtml = btn.innerHTML;
    const checkIcon = GLOBAL_SVGS.check;

    navigator.clipboard.writeText(textToCopy).then(() => {
        // 成功時切換狀態與文字
        btn.classList.add('copied');
        btn.innerHTML = `${checkIcon} <span class="copy-text">Copied!</span>`;

        // 2 秒後恢復原狀
        setTimeout(() => {
            btn.classList.remove('copied');
            btn.innerHTML = originalHtml;
        }, 2000);
    }).catch(err => {
        console.error('程式碼複製失敗:', err);
        btn.innerHTML = `<span class="copy-text" style="color: var(--error-color);">Error</span>`;
        setTimeout(() => btn.innerHTML = originalHtml, 2000);
    });
};

// 3. ✨ 攔截 Markdown 連結
renderer.link = function(token_or_href, title, text) {
    const href = typeof token_or_href === 'object' ? token_or_href.href : token_or_href;
    const linkTitle = typeof token_or_href === 'object' ? token_or_href.title : title;
    
    // ✨ 核心修復：加入 try-catch 保護，防止 marked.js 核心找不到解析器導致全頁崩潰
    let linkText = text;
    if (typeof token_or_href === 'object') {
        try {
            linkText = (token_or_href.tokens && this.parser) ? this.parser.parseInline(token_or_href.tokens) : (token_or_href.text || text);
        } catch (e) {
            linkText = token_or_href.text || text;
        }
    }

    const esc = window.escapeHtml;
    const titleAttr = linkTitle ? ` title="${esc(linkTitle)}"` : '';
    if (!href || !window.isSafeHref(href)) {
        return `<a${titleAttr} style="font-weight: 600;">${linkText}</a>`;
    }
    const escHref = esc(href);

    // ✨ 魔法 1：支援多重樣式按鈕！只要 title 是以 btn 開頭，就直接把它當作 class 塞入
    if (linkTitle && linkTitle.toLowerCase().startsWith('btn')) {
        const btnClasses = esc(linkTitle.toLowerCase().replace(/[^a-z0-9_\s-]/g, '').trim() || 'btn');
        return `<a href="${escHref}" target="_blank" rel="noopener noreferrer" class="${btnClasses}" style="margin: 0.5rem 0.5rem 0.5rem 0; text-decoration: none; display: inline-flex;">${linkText}</a>`;
    }

    // ✨ 魔法 2：智慧判斷如果連結裡面包的是圖片 (例如 GitHub 小徽章 Badge)，拔除外部箭頭與文字粗體
    const isImageLink = linkText.includes('<img');
    const baseStyle = isImageLink ? 'display: inline-block; vertical-align: middle; transition: transform 0.2s ease;' : 'font-weight: 600;';
    const hoverFx = isImageLink ? ' onmouseover="this.style.transform=\'scale(1.05)\'" onmouseout="this.style.transform=\'none\'"' : '';

    // 攔截內部 SPA 跳轉（透過 this.getAttribute 避免 inline JS 引號與反斜線注入）
    if (href.includes('?p=') && !/^https?:/i.test(href)) {
        return `<a href="${escHref}" onclick="window.handleSpaLink(event, this.getAttribute('href'))"${titleAttr} style="${baseStyle}"${hoverFx}>${linkText}</a>`;
    }

    // 攔截內部錨點跳轉
    if (href.startsWith('#')) {
        return `<a href="${escHref}" onclick="window.scrollToAnchor(event, this.getAttribute('href'))"${titleAttr} style="${baseStyle}"${hoverFx}>${linkText}</a>`;
    }

    // 外部連結 (替換小圖示)
    if (/^https?:/i.test(href)) {
        const extIcon = isImageLink ? '' : GLOBAL_SVGS.extLinkSm;
        return `<a href="${escHref}" target="_blank" rel="noopener noreferrer"${titleAttr} style="${baseStyle}"${hoverFx}>${linkText}${extIcon}</a>`;
    }

    return `<a href="${escHref}"${titleAttr} style="${baseStyle}"${hoverFx}>${linkText}</a>`;
};

// 4. ✨ 攔截 Markdown 標題，同時用全域陣列記住最新出現的標題文字
window._lastMarkdownHeadings = [];
renderer.heading = function(token_or_text, level, raw) {
    // 1. 抓取原始文字與層級
    let rawText = typeof token_or_text === 'object' ? token_or_text.text : token_or_text;
    const depth = typeof token_or_text === 'object' ? token_or_text.depth : level;
    
    // 2. ✨ 核心修復：優先解析標題內的 Inline 元素 (加上 Error 防崩潰保護，解決內文變空白的問題！)
    let parsedText = rawText;
    try {
        if (typeof token_or_text === 'object' && token_or_text.tokens && this.parser) {
            parsedText = this.parser.parseInline(token_or_text.tokens);
        } else if (typeof marked !== 'undefined' && marked.parseInline) {
            parsedText = marked.parseInline(rawText);
        }
    } catch(e) {
        parsedText = rawText; // 解析失敗時，安全退回原始文字，保證網頁絕不崩潰
    }
    
    // 3. 偵測並拔除 {#自訂ID}
    let customId = null;
    const idMatch = rawText.match(/\s+\{#([^}]+)\}$/);
    
    if (idMatch) {
        customId = idMatch[1].trim();
        // 分別從 rawText 與解析後的 HTML 字串尾端剔除 ID
        rawText = rawText.replace(/\s+\{#[^}]+\}$/, '').trim(); 
        parsedText = parsedText.replace(/\s+\{#[^}]+\}$/, '').trim();
    }

    // 將最乾淨的標題文字存入全域，給 Mermaid 抓取當作圖表預設標題
    window._lastMarkdownHeadings.push(window.stripHtml(rawText)); 
    
    const id = customId || window.stripHtml(rawText).toLowerCase().replace(/\s+/g, '-');
    
    // ✨ 輸出時，畫面上的內容使用已渲染的 parsedText！
    return `<h${depth} id="md-sys-${id}" data-raw-title="${encodeURIComponent(rawText)}">${parsedText}</h${depth}>`;
};

// ==========================================
// ✨ 修正：Discord 風格防雷/機密文字擴充 (完美同步與逆向撕紙版)
// ==========================================
const spoilerExtension = {
    name: 'spoiler',
    level: 'inline', 
    start(src) { return src.match(/\|\|/)?.index; }, 
    tokenizer(src, tokens) {
        const rule = /^\|\|(.*?)\|\|/; 
        const match = rule.exec(src);
        if (match) {
            return {
                type: 'spoiler',
                raw: match[0],
                text: match[1],
                tokens: this.lexer.inlineTokens(match[1]) 
            };
        }
    },
    renderer(token) {
        // ✨ 加入 event.stopPropagation() 以及追蹤容器 (spoiler-fold-wrapper)
        return `<span class="spoiler-text" onclick="event.stopPropagation(); this.classList.toggle('revealed')"><span class="spoiler-content">${this.parser.parseInline(token.tokens)}</span><span class="spoiler-cover"></span><span class="spoiler-fold-wrapper"><span class="spoiler-fold"></span></span></span>`;
    }
};

// ✨ 自動偵測跨行或長句防雷文字：短詞保留撕紙貼紙，跨行／跨欄自動降級為純 inline 淡化遮擋
window.syncSpoilerLayout = function(rootEl = document) {
    if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return;
    const spoilers = Array.from(rootEl.querySelectorAll('.spoiler-text')).filter(el => el.isConnected);
    if (spoilers.length === 0) return;

    // 階段 1（批次寫）：統一暫切為純 inline 以便單次 layout 量測自然斷行
    const states = spoilers.map(el => {
        const wasInline = el.classList.contains('is-inline-fade');
        if (!wasInline) el.classList.add('is-inline-fade');
        return { el, wasInline, nextInline: wasInline };
    });

    // 階段 2（批次讀）：集中讀取全部 rect 與書寫方向，將多次強制 reflow 合併為 1 次
    for (let i = 0; i < states.length; i++) {
        const item = states[i];
        const rects = Array.from(item.el.getClientRects()).filter(r => r.width > 0.5 && r.height > 0.5);
        if (rects.length === 0) {
            item.nextInline = item.wasInline;
            continue;
        }
        let wrapsAcrossLines = false;
        if (rects.length > 1) {
            const isVertical = window.getComputedStyle(item.el).writingMode.startsWith('vertical');
            if (isVertical) {
                const lefts = rects.map(r => r.left);
                const refWidth = Math.max(...rects.map(r => r.width), 12);
                wrapsAcrossLines = (Math.max(...lefts) - Math.min(...lefts)) > Math.max(6, refWidth * 0.5);
            } else {
                const tops = rects.map(r => r.top);
                const refHeight = Math.max(...rects.map(r => r.height), 12);
                wrapsAcrossLines = (Math.max(...tops) - Math.min(...tops)) > Math.max(6, refHeight * 0.5);
            }
        }
        item.nextInline = wrapsAcrossLines;
    }

    // 階段 3（批次寫）：一次寫回最終狀態
    for (let i = 0; i < states.length; i++) {
        states[i].el.classList.toggle('is-inline-fade', states[i].nextInline);
    }
};

// ==========================================
// ✨ 機密隱藏區塊 (Secret Block)
// ==========================================
window.getSecretRenderState = function(secretId) {
    const isUnlocked = window.isSecretUnlocked(secretId);
    const placeId = window._currentRenderPlace + '_' + secretId;
    const hasAnimatedHere = window.SysStorage.has('sys_animated_secrets', placeId);
    let statusClass = 'is-locked';
    if (isUnlocked) {
        statusClass = hasAnimatedHere ? 'is-unlocked already-unlocked' : 'is-locked pending-auto-unlock';
    }
    return { placeId, statusClass };
};

const secretBlockExtension = {
    name: 'secretBlock',
    level: 'block',
    start(src) { return src.match(/^:::\s*secret/i)?.index; },
    tokenizer(src, tokens) {
        const rule = /^:::\s*secret(?:\[(.*?)\])?(?:[ \t]*"([^"]+)")?\n([\s\S]*?)\n:::/i;
        const match = rule.exec(src);
        if (match) {
            return {
                type: 'secretBlock',
                raw: match[0],
                secretId: match[1] || 'DEFAULT_KEY',
                coverText: match[2] || 'ENCRYPTED DATA',
                tokens: this.lexer.blockTokens(match[3])
            };
        }
    },
    renderer(token) {
        const { placeId, statusClass } = window.getSecretRenderState(token.secretId);

        const lockIcon = GLOBAL_SVGS.lockLg;
        
        return `
        <div class="md-secret-block ${statusClass}" data-secret-id="${token.secretId}" data-place-id="${placeId}">
            <div class="secret-overlay">
                ${lockIcon}
                <span class="secret-cover-text">${token.coverText}</span>
                <span style="font-size: 0.7rem; font-weight: normal; opacity: 0.7; margin-top: 4px;">${window.escapeHtml(window.getLockPromptText({ required_key: token.secretId }))}</span>
            </div>
            <div class="secret-content markdown-body">
                ${this.parser.parse(token.tokens)}
            </div>
        </div>`;
    }
};

// ==========================================
// ✨ 行內機密文字 (Inline Secret) 
// ==========================================
const inlineSecretExtension = {
    name: 'inlineSecret',
    level: 'inline',
    start(src) { return src.match(/!!\[/)?.index; },
    tokenizer(src, tokens) {
        const rule = /^!!\[(.*?)\](?:[ \t]*"([^"]+)")?\s*([\s\S]*?)!!/;
        const match = rule.exec(src);
        if (match) {
            return {
                type: 'inlineSecret',
                raw: match[0],
                secretId: match[1] || 'DEFAULT_KEY',
                coverText: match[2] || 'LOCKED',
                tokens: this.lexer.inlineTokens(match[3])
            };
        }
    },
    renderer(token) {
        const { placeId, statusClass } = window.getSecretRenderState(token.secretId);
        
        const lockIcon = GLOBAL_SVGS.lockSm;

        return `<span class="md-inline-secret ${statusClass}" data-secret-id="${token.secretId}" data-place-id="${placeId}"><span class="secret-overlay">${lockIcon}<span class="secret-cover-text">${token.coverText}</span></span><span class="secret-content">${this.parser.parseInline(token.tokens)}</span></span>`;
    }
};

// ==========================================
// ✨ 無痕偽裝機密 (Stealth Secret)
// ==========================================
const stealthSecretExtension = {
    name: 'stealthSecret',
    level: 'inline',
    start(src) { return src.match(/\?\?\[/)?.index; },
    tokenizer(src, tokens) {
        const rule = /^\?\?\[(.*?)\](?:[ \t]*"([^"]+)")?\s*([\s\S]*?)\s*\?\?/;
        const match = rule.exec(src);
        if (match) {
            const coverStr = match[2] || '***'; 
            return {
                type: 'stealthSecret',
                raw: match[0],
                secretId: match[1] || 'DEFAULT_KEY',
                coverTokens: this.lexer.inlineTokens(coverStr.trim()), 
                tokens: this.lexer.inlineTokens(match[3].trim())
            };
        }
    },
    renderer(token) {
        const { placeId, statusClass } = window.getSecretRenderState(token.secretId);

        const parsedCover = this.parser.parseInline(token.coverTokens);
        const parsedReal = this.parser.parseInline(token.tokens);

        return `<span class="md-stealth-secret ${statusClass}" data-secret-id="${token.secretId}" data-place-id="${placeId}"><span class="stealth-cover">${parsedCover}</span><span class="stealth-real">${parsedReal}</span></span>`;
    }
};

// ==========================================
// ✨ 區塊級無痕偽裝 (Stealth Block)
// ==========================================
const stealthBlockExtension = {
    name: 'stealthBlock',
    level: 'block',
    start(src) { return src.match(/^:::\s*stealth/i)?.index; },
    tokenizer(src, tokens) {
        const rule = /^:::\s*stealth(?:\[(.*?)\])?\n([\s\S]*?)\n:::/i;
        const match = rule.exec(src);
        if (match) {
            const innerContent = match[2];
            let coverStr = '***';
            let realStr = innerContent;
            
            const parts = innerContent.split(/\n---\n/);
            if (parts.length > 1) {
                coverStr = parts[0];
                realStr = parts.slice(1).join('\n---\n');
            }

            return {
                type: 'stealthBlock',
                raw: match[0],
                secretId: match[1] || 'DEFAULT_KEY',
                coverTokens: this.lexer.blockTokens(coverStr.trim()), 
                tokens: this.lexer.blockTokens(realStr.trim())
            };
        }
    },
    renderer(token) {
        const { placeId, statusClass } = window.getSecretRenderState(token.secretId);

        const parsedCover = this.parser.parse(token.coverTokens);
        const parsedReal = this.parser.parse(token.tokens);

        return `<div class="md-stealth-block ${statusClass}" data-secret-id="${token.secretId}" data-place-id="${placeId}"><div class="stealth-cover">${parsedCover}</div><div class="stealth-real">${parsedReal}</div></div>`;
    }
};

// ==========================================
// ✨ 共用：高光標籤日期與過期判斷解析器
// 支援格式：[NEW:2026-11-26]、[2026-11-26]、[公告:2026/11/26]
// 過期行為：預設降級為純內文；加上 |EXPIRE (亦相容 |EXPIRED) 時整塊隱藏
// ==========================================
function parseHighlightMeta(rawBadge) {
    const trimmed = String(rawBadge || '').trim();
    if (!trimmed) {
        return { badge: '', dateStr: null, isExpired: false, hideOnExpire: false };
    }

    let hideOnExpire = false;
    const keptSegments = [];
    trimmed.split('|').forEach(seg => {
        const cleanSeg = seg.trim();
        if (!cleanSeg) return;
        if (/^EXPIRED?$/i.test(cleanSeg)) {
            hideOnExpire = true;
        } else {
            keptSegments.push(cleanSeg);
        }
    });

    const core = keptSegments.join('|').trim();
    let badge = core;
    let dateParts = null;

    const pureDateMatch = core.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (pureDateMatch) {
        badge = '';
        dateParts = [Number(pureDateMatch[1]), Number(pureDateMatch[2]), Number(pureDateMatch[3])];
    } else {
        const suffixDateMatch = core.match(/^(.*?):\s*(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
        if (suffixDateMatch) {
            badge = suffixDateMatch[1].trim();
            dateParts = [Number(suffixDateMatch[2]), Number(suffixDateMatch[3]), Number(suffixDateMatch[4])];
        }
    }

    let dateStr = null;
    let isExpired = false;
    if (dateParts) {
        const [y, m, d] = dateParts;
        const dt = new Date(y, m - 1, d);
        if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
            dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
            const expireDays = CONFIG.TAG_EXPIRE_DAYS;
            const expireMs = expireDays * 24 * 60 * 60 * 1000;
            if ((Date.now() - dt.getTime()) > expireMs) {
                isExpired = true;
            }
        }
    }

    return { badge, dateStr, isExpired, hideOnExpire };
}

// ==========================================
// ✨ 修改：讓高光螢光筆支援 KEY 觸發與日期過期判斷
// ==========================================
const highlightExtension = {
    name: 'updateHighlight',
    level: 'inline',
    start(src) { return src.match(/\+\+/)?.index; },
    tokenizer(src, tokens) {
        const rule = /^\+\+(?:\[(.*?)\])?([\s\S]*?)\+\+/; 
        const match = rule.exec(src);
        if (match) {
            return {
                type: 'updateHighlight',
                raw: match[0],
                badgeText: match[1] || '',  
                content: match[2],          
                tokens: this.lexer.inlineTokens(match[2])
            };
        }
    },
    renderer(token) {
        const rawBadge = token.badgeText.trim();
        
        // ✨ 強化版靜音標記偵測 (支援大小寫、自動過濾)
        const isKey = rawBadge.startsWith('KEY:');
        const isSilent = /\|SILENT/i.test(rawBadge); 
        const secretId = isKey ? rawBadge.replace('KEY:', '').replace(/\|SILENT/i, '').trim() : '';
        const safeSecretId = isKey ? window.escapeHtml(secretId) : '';
        const keyAttr = isKey ? ` data-secret-key="${safeSecretId}" data-silent="${isSilent}"` : '';
        
        if (isKey && isSilent && (!token.content || token.content.trim() === '')) {
            // 輸出一個沒有體積的隱形節點，完全不佔用任何版面，但依然能觸發滾動解鎖！
            return `<span class="md-silent-key-trigger"${keyAttr} style="display: inline-block; width: 0px; height: 0px; opacity: 0; pointer-events: none; overflow: hidden; margin: 0; padding: 0;"></span>`;
        }

        let badge = rawBadge;
        if (!isKey) {
            const meta = parseHighlightMeta(rawBadge);
            if (meta.isExpired) {
                return meta.hideOnExpire ? '' : this.parser.parseInline(token.tokens);
            }
            badge = meta.badge;
        }

        const displayText = isKey ? 'KEY FOUND' : (badge ? badge : 'HIGHLIGHT');
        const safeStatus = (badge && !isKey) ? window.escapeHtml(badge.toUpperCase()) : '';
        const statusAttr = safeStatus ? ` data-status="${safeStatus}"` : '';
        const defaultStyle = safeStatus ? '' : ' style="--dynamic-glow: var(--accent-2);"';
        const bgHtml = buildHighlightTrackHtml('span', displayText, 20);
        
        return `<span class="md-highlight-text"${statusAttr}${defaultStyle}${keyAttr}>${bgHtml}<span class="text-content">${this.parser.parseInline(token.tokens)}</span></span>`;
    }
};

function buildHighlightTrackHtml(tagName, displayText, repeatCount) {
    const rawText = String(displayText);
    const safeText = typeof window.escapeHtml === 'function' ? window.escapeHtml(rawText) : rawText;
    const repeatedText = `${safeText} • `.repeat(repeatCount);
    const duration = Math.max(20, (rawText.length + 3) * repeatCount * 0.4);
    return `<${tagName} class="marquee-text-track" style="--marquee-duration: ${duration}s;" aria-hidden="true"><span class="marquee-part">${repeatedText}</span><span class="marquee-part">${repeatedText}</span></${tagName}>`;
}

// ==========================================
// ✨ 區塊型高光透視框 (Block Highlight)
// ==========================================
const highlightBlockExtension = {
    name: 'highlightBlock',
    level: 'block',
    start(src) { return src.match(/^:::\s*highlight/i)?.index; },
    tokenizer(src, tokens) {
        const rule = /^:::\s*highlight(?:\[(.*?)\])?\r?\n([\s\S]*?)\r?\n:::/i;
        const match = rule.exec(src);
        if (match) {
            return {
                type: 'highlightBlock',
                raw: match[0],
                badgeText: match[1] || '',
                text: match[2],
                tokens: this.lexer.blockTokens(match[2])
            };
        }
    },
    renderer(token) {
        const meta = parseHighlightMeta(token.badgeText);
        if (meta.isExpired) {
            return meta.hideOnExpire ? '' : this.parser.parse(token.tokens);
        }

        const badge = meta.badge;
        const safeStatus = badge ? window.escapeHtml(badge.toUpperCase()) : '';
        const statusAttr = safeStatus ? ` data-status="${safeStatus}"` : '';
        const defaultStyle = safeStatus ? '' : ' style="--dynamic-glow: var(--accent);"';
        const displayText = badge ? badge : 'HIGHLIGHT';
        const bgHtml = buildHighlightTrackHtml('div', displayText, 50);
        
        return `<div class="md-highlight-text is-block"${statusAttr}${defaultStyle}>${bgHtml}<div class="text-content">${this.parser.parse(token.tokens)}</div></div>`;
    }
};

// ==========================================
// ✨ 日文漢字注音擴充 (Ruby Furigana)
// 語法：^^漢字(かんじ)^^ (預設日文) 或 ^^Word(Pronunciation)[en]^^ (自訂語言)
// ==========================================
const rubyExtension = {
    name: 'ruby',
    level: 'inline',
    start(src) { return src.match(/\^\^/)?.index; },
    tokenizer(src, tokens) {
        const rule = /^\^\^([^()]+)\(([^()]+)\)(?:\[([a-zA-Z\-]+)\])?\^\^/;
        const match = rule.exec(src);
        if (match) {
            return {
                type: 'ruby',
                raw: match[0],
                kanji: match[1],
                furigana: match[2],
                lang: match[3] || 'ja' // 預設自動套用日文
            };
        }
    },
    renderer(token) {
        return `<ruby lang="${token.lang}">${token.kanji}<rt>${token.furigana}</rt></ruby>`;
    }
};

// 文章語言：單篇優先，未設定時沿用專案；只接受安全的語言標記。
window.resolveArticleLanguage = function(article, project) {
    const candidates = [article && article.lang, project && project.lang];
    for (const candidate of candidates) {
        if (typeof candidate !== 'string') continue;
        const tag = candidate.trim();
        if (/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(tag)) {
            return { tag, className: `lang-${tag.split('-')[0].toLowerCase()}` };
        }
    }
    return null;
};

// 用於目錄及上一篇／下一篇的文章標題，不改動旁邊的介面文字或狀態標籤。
window.formatArticleTitleLanguage = function(titleHtml, article, project) {
    const language = window.resolveArticleLanguage(article, project);
    return language ? `<span lang="${language.tag}" class="${language.className}">${titleHtml}</span>` : titleHtml;
};

// 直接標記既有文字節點的元素，不新增整篇文章容器，避免影響標題位置、頁籤與捲動。
window.applyArticleDefaultLanguage = function(root, article, project) {
    const language = window.resolveArticleLanguage(article, project);
    if (!root || !language) return;

    const skipSubtreeTags = new Set(['PRE', 'CODE', 'BUTTON', 'TEXTAREA', 'SELECT', 'SCRIPT', 'STYLE', 'SVG']);
    const targetTags = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'LI', 'BLOCKQUOTE', 'DT', 'DD', 'TH', 'TD', 'FIGCAPTION', 'DIV', 'SPAN', 'A']);
    const inlineContainers = new Set(['DIV', 'SPAN', 'A']);

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
        acceptNode(el) {
            if (skipSubtreeTags.has(el.tagName) || el.classList.contains('tab-buttons') || el.classList.contains('tab-bar-shell')) {
                return NodeFilter.FILTER_REJECT; // 直接跳過整顆子樹
            }
            if (el.hasAttribute('lang') || el.classList.contains('lang-wrapper') ||
                el.classList.contains('lang-zh') || el.classList.contains('lang-en') || el.classList.contains('lang-ja')) {
                return NodeFilter.FILTER_REJECT; // 尊重已手動指定語言的區塊及其子樹
            }
            return targetTags.has(el.tagName) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        }
    });

    let currentNode = walker.nextNode();
    while (currentNode) {
        if (!inlineContainers.has(currentNode.tagName) ||
            Array.from(currentNode.childNodes).some(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim())) {
            currentNode.setAttribute('lang', language.tag);
            currentNode.classList.add(language.className);
        }
        currentNode = walker.nextNode();
    }
};

// ==========================================
// ✨ 多語系段落區塊 (Language Block)
// 語法：:::lang[ja] 或 :::lang[ja|no-format]
// ==========================================
const langBlockExtension = {
    name: 'langBlock',
    level: 'block',
    // ✨ 加上 m (multiline) 旗標並容許空白字元，確保在 div 內部也能精準觸發
    start(src) { return src.match(/^:::[ \t\u00A0]*lang/im)?.index; },
    tokenizer(src, tokens) {
        // ✨ 容許行尾有一般空白、全形/不換行空白 (\u00A0) 或 \r\n
        const rule = /^:::[ \t\u00A0]*lang(?:\[([^\]]+)\])?[ \t\u00A0]*\r?\n([\s\S]*?)\r?\n[ \t\u00A0]*:::[ \t\u00A0]*(?:\r?\n|$)/i;
        const match = rule.exec(src);
        if (match) {
            const rawParams = (match[1] || 'ja').split('|').map(s => s.trim());
            const lang = rawParams[0] || 'ja';
            const noFormat = rawParams.slice(1).some(p => p.toLowerCase() === 'no-format');
            return {
                type: 'langBlock',
                raw: match[0],
                lang: lang,
                noFormat: noFormat,
                tokens: this.lexer.blockTokens(match[2].trim())
            };
        }
    },
    renderer(token) {
        const formatClass = token.noFormat ? ' no-format' : '';
        const formatAttr = token.noFormat ? ' data-no-format="true"' : '';
        return `<div id="lang-${token.lang}" lang="${token.lang}" class="lang-wrapper lang-${token.lang}${formatClass}"${formatAttr}>${this.parser.parse(token.tokens)}</div>`;
    }
};

// ==========================================
// ✨ 摺疊區塊 (Collapsible Details)
// ==========================================
const detailsBlockExtension = {
    name: 'detailsBlock',
    level: 'block',
    start(src) { return src.match(/^:::\s*details/i)?.index; },
    tokenizer(src, tokens) {
        const rule = /^:::\s*details(?:\[(.*?)\])?\n([\s\S]*?)\n:::/i;
        const match = rule.exec(src);
        if (match) {
            return {
                type: 'detailsBlock',
                raw: match[0],
                summaryText: match[1] || '點擊展開查看',
                tokens: this.lexer.blockTokens(match[2])
            };
        }
    },
    renderer(token) {
        return `
        <details class="md-details">
            <summary>
                ${GLOBAL_SVGS.detailsArrow}
                <span style="flex-grow: 1;">${token.summaryText}</span>
            </summary>
            <div class="md-details-content">
                ${this.parser.parse(token.tokens)}
            </div>
        </details>
        `;
    }
};

// ✨ 行內 SVG 圖示擴充 (語法：:svg[name]:、:svg[name|color]:、:svg[name|color|size]:)
// 尺寸預設 1em，強制採用相對單位 (em/rem/%) 以完整跟隨 --sys-base-font-size 字體縮放
const INLINE_SVG_COLOR_ALIASES = {
    accent: 'var(--accent)',
    accent2: 'var(--accent-2)',
    ok: 'var(--group-c2)',
    success: 'var(--group-c2)',
    green: 'var(--group-c2)',
    warn: 'var(--group-c3)',
    warning: 'var(--group-c3)',
    amber: 'var(--group-c3)',
    danger: 'var(--error-color)',
    error: 'var(--error-color)',
    red: 'var(--error-color)',
    purple: 'var(--group-c4)',
    cyan: 'var(--group-c5)',
    info: 'var(--group-c5)',
    pink: 'var(--group-c1)',
    muted: 'var(--muted)',
    text: 'currentColor',
    current: 'currentColor',
    transparent: 'transparent',
    inherit: 'currentColor',
};

function _hasBalancedParens(str) {
    let depth = 0;
    for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (ch === '(') depth++;
        else if (ch === ')') { depth--; if (depth < 0) return false; }
    }
    return depth === 0;
}

function resolveInlineSvgColor(rawColor) {
    const c = String(rawColor || '').trim();
    if (!c || c.length > 200) return '';
    // 防注入：禁止跳出 style 屬性、括號失衡或引入外部資源
    if (/[;"'<>\\{}\r\n]/.test(c) || /(?:url|expression|@import)\s*\(?/i.test(c) || !_hasBalancedParens(c)) return '';
    const lower = c.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(INLINE_SVG_COLOR_ALIASES, lower)) {
        return INLINE_SVG_COLOR_ALIASES[lower];
    }
    if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
        return CSS.supports('color', c) ? c : '';
    }
    // 非瀏覽器環境 fallback
    if (/^(?:#[0-9a-fA-F]{3,8}|[a-zA-Z]+|(?:var|rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\(.+\))$/.test(c)) {
        return c;
    }
    return '';
}

function resolveInlineSvgSize(rawSize) {
    const s = String(rawSize || '').trim().toLowerCase();
    if (!s) return '';
    // 純數字倍率（如 1.2）一律轉為 em，確保跟隨字體大小變換
    if (/^\d+(?:\.\d+)?$/.test(s)) {
        const n = Math.min(Math.max(parseFloat(s), 0.5), 3);
        return `${n}em`;
    }
    const mRel = s.match(/^(\d+(?:\.\d+)?)(em|rem)$/);
    if (mRel) {
        const n = Math.min(Math.max(parseFloat(mRel[1]), 0.5), 3);
        return `${n}${mRel[2]}`;
    }
    const mPct = s.match(/^(\d+(?:\.\d+)?)%$/);
    if (mPct) {
        const n = Math.min(Math.max(parseFloat(mPct[1]), 50), 300);
        return `${+(n / 100).toFixed(3)}em`;
    }
    return '';
}

const inlineSvgExtension = {
    name: 'inlineSvg',
    level: 'inline',
    start(src) { return src.match(/:svg\[/)?.index; },
    tokenizer(src) {
        const rule = /^:svg\[([a-zA-Z0-9_-]+)(?:\|([^|\]]*))?(?:\|([^|\]]*))?\]:/;
        const match = rule.exec(src);
        if (match) {
            return {
                type: 'inlineSvg',
                raw: match[0],
                iconName: match[1],
                colorRaw: (match[2] || '').trim(),
                sizeRaw: (match[3] || '').trim(),
            };
        }
    },
    renderer(token) {
        const svgs = (typeof GLOBAL_SVGS !== 'undefined' && GLOBAL_SVGS) ? GLOBAL_SVGS : {};
        const rawEntry = Object.prototype.hasOwnProperty.call(svgs, token.iconName) ? svgs[token.iconName] : '';
        const rawSvg = typeof rawEntry === 'string'
            ? rawEntry
            : (Array.isArray(rawEntry) && typeof rawEntry[0] === 'string' ? rawEntry[0] : '');
        if (!rawSvg) {
            return (typeof window.escapeHtml === 'function') ? window.escapeHtml(token.raw) : token.raw;
        }
        const color = resolveInlineSvgColor(token.colorRaw);
        const size = resolveInlineSvgSize(token.sizeRaw);
        const styles = [];
        if (color) styles.push(`--svg-color:${color}`);
        if (size) styles.push(`--svg-size:${size}`);
        const styleAttr = styles.length ? ` style="${styles.join(';')}"` : '';
        const safeName = (typeof window.escapeHtml === 'function') ? window.escapeHtml(token.iconName) : token.iconName;
        return `<span class="md-inline-svg" data-svg-name="${safeName}" aria-hidden="true"${styleAttr}>${rawSvg}</span>`;
    }
};

// ⚠️ 註冊擴充元件
marked.use({ 
    // ✨ 確保 langBlockExtension 有加進去
    extensions: [spoilerExtension, highlightExtension, secretBlockExtension, inlineSecretExtension, stealthSecretExtension, stealthBlockExtension, highlightBlockExtension, rubyExtension, inlineSvgExtension, langBlockExtension, detailsBlockExtension], 
    renderer: renderer,
    breaks: false, 
    gfm: true      
});

// ==========================================

// ==========================================
// ✨ 專為 JSON/Markdown 轉 HTML 後的中文排版處理器 (支援 <br> 狀態機遞迴版)
// ==========================================
window.applyIndentToVerticalWrapper = function(container) {
    if (!container || container.getAttribute('data-indent') === 'false') return;

    const indent = '\u3000\u3000'; // 兩個全形空白

    function processNode(node, state) {
        for (let i = 0; i < node.childNodes.length; i++) {
            let child = node.childNodes[i];
            
            if (child.nodeName === 'BR') {
                // ✨ 遇到 <br> 換行標籤，舉起旗子：接下來的文字是新的一行！
                state.isNewLine = true;
            } else if (child.nodeType === Node.TEXT_NODE) {
                // 忽略純換行符號或無意義的空白節點
                if (child.textContent.trim().length > 0) {
                    // 如果旗子舉著 (代表這是新行的開頭)
                    if (state.isNewLine) {
                        if (!child.textContent.startsWith(indent)) {
                            child.textContent = indent + child.textContent.replace(/^\s+/, '');
                        }
                        // 縮排完畢，放下旗子
                        state.isNewLine = false;
                    }
                }
            } else if (child.nodeType === Node.ELEMENT_NODE) {
                // 遇到大型區塊元素，它們本身就自成一區，所以後面的文字又算新的一行
                if (['IMG', 'VIDEO', 'AUDIO', 'TABLE', 'UL', 'OL', 'FIGURE', 'DIV'].includes(child.tagName)) {
                    state.isNewLine = true; 
                } else if (['SCRIPT', 'STYLE'].includes(child.tagName)) {
                    // 系統標籤，直接略過
                } else {
                    // ✨ 遇到 span, a, strong, ruby 等行內元素，帶著「目前的旗子狀態」鑽進去繼續找！
                    processNode(child, state);
                }
            }
        }
    }

    // 針對所有 <p> 段落執行狀態機掃描
    container.querySelectorAll('p').forEach(p => {
        let state = { isNewLine: true }; // 進入新段落，預設舉起新行旗子
        processNode(p, state);
    });
};

// ==========================================
// ✨ 多語系切換引擎 (支援無限擴充語言)
// ==========================================
window.switchBilingualTab = function(lang, btn) {
    const normalizedLang = ['zh', 'en', 'ja'].includes(String(lang || '').toLowerCase())
        ? String(lang).toLowerCase()
        : 'zh';
    // 1. 隱藏所有語言區塊，只顯示選中的語言
    ['zh', 'en', 'ja'].forEach(l => {
        const el = document.getElementById('lang-' + l);
        if (el) el.style.display = (l === normalizedLang) ? 'block' : 'none';
    });
    // 2. 更新按鈕的 active 狀態
    const targetBtn = btn || document.querySelector(`#bilingual-switcher .lang-btn[data-lang="${window.escapeCssAttrValue(normalizedLang)}"]`);
    if (targetBtn) {
        const tabs = targetBtn.closest('.lang-tabs');
        if (tabs) {
            tabs.querySelectorAll('.lang-btn').forEach(b => b.classList.remove('active'));
        }
        targetBtn.classList.add('active');
    }
    // 3. 若目前在 License 系統彈窗內，將語系分頁同步至網址參數
    const currentSys = (new URLSearchParams(window.location.search).get('sys') || '').toLowerCase();
    if (currentSys === 'license' || currentSys === 'licence') {
        window.updateSystemModalUrl?.('license', normalizedLang !== 'zh' ? { lang: normalizedLang } : {});
    }
};

// ==========================================
// ✨ 共用可捲動頁籤列增強（邊緣羽化 ＋ 溢位左側固定跳轉選單 ＋ 選中滑至最左）
// ==========================================
window._activeTabPickerClose = null;
if (!window._tabPickerGlobalBound && typeof document !== 'undefined') {
    window._tabPickerGlobalBound = true;
    document.addEventListener('click', (e) => {
        if (typeof window._activeTabPickerClose === 'function' && !e.target?.closest?.('.tab-picker-wrap')) {
            window._activeTabPickerClose();
        }
    });
}

window.scrollTabButtonToStart = function(tabBar, btn, behavior = 'smooth') {
    if (!tabBar || !btn) return;
    const maxScroll = Math.max(0, tabBar.scrollWidth - tabBar.clientWidth);
    if (maxScroll <= 1) return;
    const padLeft = parseFloat(window.getComputedStyle?.(tabBar)?.paddingLeft || '0') || 0;
    // tab-bar-shell 左側有 28px 漸層淡出遮罩，預留 32px 讓跳轉目標頁籤完整避開陰影
    const leadOffset = tabBar.parentElement?.classList?.contains('tab-bar-shell') ? 32 : 4;
    const target = Math.max(0, Math.min(btn.offsetLeft - padLeft - leadOffset, maxScroll));
    tabBar.scrollTo({ left: target, behavior: window.prefersReducedMotion?.() ? 'auto' : behavior });
};

window.enhanceScrollableTabBar = function(tabBar) {
    if (!tabBar || !tabBar.parentNode) return null;
    if (tabBar.parentElement?.classList?.contains('tab-bar-shell')) {
        tabBar._syncTabBarShell?.();
        return tabBar.parentElement;
    }

    const shell = document.createElement('div');
    shell.className = 'tab-bar-shell';

    const pickerWrap = document.createElement('div');
    pickerWrap.className = 'tab-picker-wrap';

    const pickerBtn = document.createElement('button');
    pickerBtn.type = 'button';
    pickerBtn.className = 'tab-picker-btn';
    pickerBtn.setAttribute('aria-haspopup', 'menu');
    pickerBtn.setAttribute('aria-expanded', 'false');
    pickerBtn.setAttribute('aria-label', 'All tabs');
    pickerBtn.setAttribute('data-tooltip', '切換分頁');
    pickerBtn.setAttribute('data-tooltip-pos', 'bottom');
    pickerBtn.setAttribute('data-tooltip-align', 'left');
    const iconMap = typeof GLOBAL_SVGS !== 'undefined' ? GLOBAL_SVGS : {};
    pickerBtn.innerHTML = `${iconMap.tabPickerList || ''}${iconMap.tabPickerCaret || ''}`;

    const pickerMenu = document.createElement('div');
    pickerMenu.className = 'tab-picker-menu';
    pickerMenu.setAttribute('role', 'menu');
    pickerMenu.setAttribute('aria-label', '分頁清單');

    pickerWrap.appendChild(pickerBtn);
    pickerWrap.appendChild(pickerMenu);

    tabBar.parentNode.insertBefore(shell, tabBar);
    shell.appendChild(pickerWrap);
    shell.appendChild(tabBar);

    let menuOpen = false;
    const closeMenu = (restoreFocus = false) => {
        if (!menuOpen) return;
        menuOpen = false;
        shell.classList.remove('is-picker-open');
        pickerMenu.classList.remove('is-open');
        pickerBtn.setAttribute('aria-expanded', 'false');
        if (window._activeTabPickerClose === closeMenu) {
            window._activeTabPickerClose = null;
        }
        if (restoreFocus && typeof pickerBtn.focus === 'function') pickerBtn.focus();
    };

    const rebuildMenuItems = () => {
        const tabBtns = Array.from(tabBar.querySelectorAll('.tab-btn'));
        pickerBtn.setAttribute('data-tooltip', `切換分頁 (${tabBtns.length})`);
        pickerMenu.replaceChildren();
        tabBtns.forEach(tb => {
            const isActive = tb.classList.contains('active');
            const item = document.createElement('button');
            item.type = 'button';
            item.className = isActive ? 'tab-picker-item is-active' : 'tab-picker-item';
            item.setAttribute('role', 'menuitemradio');
            item.setAttribute('aria-checked', isActive ? 'true' : 'false');
            const label = document.createElement('span');
            label.className = 'tab-picker-item-label';
            label.textContent = (tb.textContent || '').trim();
            item.appendChild(label);
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                closeMenu();
                tb.click();
            });
            pickerMenu.appendChild(item);
        });
    };

    pickerBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (menuOpen) {
            closeMenu();
            return;
        }
        if (typeof window._activeTabPickerClose === 'function') {
            window._activeTabPickerClose();
        }
        rebuildMenuItems();
        menuOpen = true;
        shell.classList.add('is-picker-open');
        pickerMenu.classList.add('is-open');
        pickerBtn.setAttribute('aria-expanded', 'true');
        window._activeTabPickerClose = closeMenu;
    });

    const syncState = () => {
        if (!tabBar.isConnected) return;
        const tabCount = tabBar.querySelectorAll('.tab-btn').length;
        pickerBtn.setAttribute('data-tooltip', `切換分頁 (${tabCount})`);
        // 直接量測外殼內可用寬度（扣除左右 padding），精準計入 picker 寬度與 margin-right 且不震盪
        const shellCs = window.getComputedStyle?.(shell);
        const shellPadX = shellCs
            ? ((parseFloat(shellCs.paddingLeft) || 0) + (parseFloat(shellCs.paddingRight) || 0))
            : 0;
        const availableWithoutPicker = shell.clientWidth > 0
            ? Math.max(0, shell.clientWidth - shellPadX)
            : tabBar.clientWidth;
        const isOverflowing = tabCount > 1 && availableWithoutPicker > 0 && tabBar.scrollWidth > availableWithoutPicker + 2;
        shell.classList.toggle('is-overflowing', isOverflowing);
        if (!isOverflowing) {
            closeMenu();
            tabBar.classList.remove('has-scroll-left', 'has-scroll-right');
            return;
        }
        const maxScroll = Math.max(0, tabBar.scrollWidth - tabBar.clientWidth);
        tabBar.classList.toggle('has-scroll-left', tabBar.scrollLeft > 4);
        tabBar.classList.toggle('has-scroll-right', tabBar.scrollLeft < maxScroll - 4);
    };

    let rafId = 0;
    const scheduleSync = () => {
        if (rafId) return;
        rafId = requestAnimationFrame(() => {
            rafId = 0;
            syncState();
        });
    };

    tabBar.addEventListener('scroll', scheduleSync, { passive: true });
    tabBar._syncTabBarShell = syncState;

    if (typeof ResizeObserver === 'function') {
        const ro = new ResizeObserver(scheduleSync);
        ro.observe(shell);
        ro.observe(tabBar);
        window.registerArticleObserver?.(ro);
    }
    window.registerArticleObserver?.({
        disconnect() {
            if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
            closeMenu();
        }
    });

    syncState();
    requestAnimationFrame(syncState);
    return shell;
};

// ==========================================
// ✨ 通用分頁/視角切換引擎 (Tabbed Content Switcher)
// ==========================================
window.switchTabPanel = function(panelId, btn, groupName) {
    const container = btn.closest('.markdown-body') || document;
    container.querySelectorAll(`.tab-panel[data-group="${window.escapeCssAttrValue(groupName)}"]`).forEach(el => {
        el.style.display = 'none';
    });

    const targetPanel = document.getElementById(panelId);
    if (targetPanel) {
        targetPanel.style.display = 'block';
        window.requestAnimationFrame(() => window.syncSpoilerLayout?.(targetPanel));
    }

    const tabs = btn.closest('.tab-buttons') || btn.parentElement;
    if (tabs) {
        tabs.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    }
    btn.classList.add('active');
    if (tabs) {
        window.scrollTabButtonToStart(tabs, btn, 'smooth');
        tabs._syncTabBarShell?.();
    }
};

// ==========================================
// ✨ 分頁區塊自動封裝與高度同步引擎
// ==========================================
window.initTabSections = function(rootEl = document) {
    if (!rootEl) return;

    // 1. 將每組 .tab-buttons 一路包覆到 .md-tab-end (若未設置，預設包覆至 .article-nav-cards 或下一組 .tab-buttons 強制結束)
    const tabBars = Array.from(rootEl.querySelectorAll('.tab-buttons'));
    tabBars.forEach(bar => {
        if (!bar.closest('.tab-section-wrapper')) {
            const barRoot = bar.parentElement?.classList?.contains('tab-bar-shell') ? bar.parentElement : bar;
            let scan = barRoot.nextElementSibling;
            let lastNode = null;

            while (scan) {
                // ✨ 只有在遇到明確設置的 .md-tab-end、下一組 .tab-buttons／.tab-bar-shell、或文章底部的 .article-nav-cards 時才停止！
                if (
                    scan.classList.contains('md-tab-end') ||
                    scan.classList.contains('tab-buttons') ||
                    scan.classList.contains('tab-bar-shell') ||
                    scan.classList.contains('article-nav-cards')
                ) {
                    break;
                }
                lastNode = scan;
                scan = scan.nextElementSibling;
            }

            if (lastNode) {
                const wrapper = document.createElement('div');
                wrapper.className = 'tab-section-wrapper';
                barRoot.parentNode.insertBefore(wrapper, barRoot);

                let curr = barRoot;
                while (curr) {
                    const next = curr.nextElementSibling;
                    wrapper.appendChild(curr);
                    if (curr === lastNode) break;
                    curr = next;
                }
            }
        }
        window.enhanceScrollableTabBar(bar);
    });

    // 2. 初始載入時自動校正 .tab-btn.active 的顯示狀態
    rootEl.querySelectorAll('.tab-buttons .tab-btn.active').forEach(btn => {
        if (typeof btn.onclick === 'function') btn.onclick();
    });
};

// ==========================================
// ✨ 分頁高度強制同步引擎 (鎖定同群組最高高度，防止切換時視窗與下方分割線跳動)
// ==========================================
window.syncTabPanelsHeight = function(rootEl = document) {
    if (!rootEl) return;
    const panels = Array.from(rootEl.querySelectorAll('.tab-panel[data-group]'));
    if (panels.length === 0) return;

    const scroller = window.getActiveScrollContainer();
    const savedScrollTop = scroller ? scroller.scrollTop : 0;

    const groups = {};
    panels.forEach(p => {
        if (p.getAttribute('data-sync') === 'false') return;
        const g = p.getAttribute('data-group');
        if (!groups[g]) groups[g] = [];
        groups[g].push(p);
    });

    Object.values(groups).forEach(groupPanels => {
        if (groupPanels.length <= 1) return;

        // 記錄原本哪個面板是顯示的
        const origDisplays = groupPanels.map(p => p.style.display);
        const activeIdx = groupPanels.findIndex(p => window.getComputedStyle(p).display !== 'none');
        if (activeIdx !== -1 && groupPanels[activeIdx].offsetWidth === 0) return;

        // 1. 先歸零 min-height，改用不受 transform:scale 影響的 offsetHeight 精準量測自然高度，避免過場動畫前後進位差造成彈窗微抖
        groupPanels.forEach(p => { p.style.minHeight = ''; });

        let maxHeight = 0;
        groupPanels.forEach(p => { p.style.display = 'none'; });
        try {
            groupPanels.forEach(p => {
                p.style.display = 'block';
                const height = p.offsetHeight;
                maxHeight = Math.max(maxHeight, height);
                p.style.display = 'none';
            });
        } finally {
            const targetMinH = maxHeight > 0 ? `${maxHeight}px` : '';
            groupPanels.forEach((p, idx) => {
                p.style.display = origDisplays[idx];
                if (targetMinH) {
                    p.style.minHeight = targetMinH;
                    p.style.boxSizing = 'border-box';
                }
            });
        }
    });

    // 確保量測過程不會影響外層捲軸位置
    if (scroller && scroller.scrollTop !== savedScrollTop) {
        scroller.scrollTop = savedScrollTop;
    }
};

// ==========================================
// ✨ 文章內部錨點平滑跳轉引擎 (強化模糊比對與防呆)
// ==========================================
window.findAnchorElement = function(hash) {
    if (!hash) return null;
    const targetId = hash.substring(1);
    let decodedId = targetId;
    try { decodedId = decodeURIComponent(targetId); } catch(e) {}
    
    const lowerId = targetId.toLowerCase();
    const lowerDecoded = decodedId.toLowerCase();
    // 將空格與特殊符號轉為減號，模擬 GitHub 轉換規則
    const dashedId = lowerDecoded.replace(/[\s&]+/g, '-').replace(/-+/g, '-'); 

    // 1. 標準精確比對
    // ✨ 核心修復：優先搜尋「精確符合」的 HTML 元素 (使用者手寫的 div)，找不到才去搜尋系統產生的 md-sys- 標題！
    let el = document.getElementById(targetId) || 
             document.getElementById(decodedId) || 
             document.getElementById(`md-sys-${targetId}`) || 
             document.getElementById(`md-sys-${decodedId}`) || 
             document.getElementById(`md-sys-${lowerId}`) || 
             document.getElementById(`md-sys-${lowerDecoded}`) ||
             document.getElementById(`md-sys-${dashedId}`);
    
    // 2. 🚀 終極殺手鐧：模糊比對與文字掃描！
    if (!el) {
        const allHeadings = document.querySelectorAll('.modal-content h1, .modal-content h2, .modal-content h3');
        el = Array.from(allHeadings).find(h => 
            h.id.includes(lowerDecoded) || 
            h.id.includes(dashedId) || 
            lowerDecoded.includes(h.id) ||
            h.innerText.toLowerCase().includes(lowerDecoded)
        );
    }
    return el;
};

// ==========================================
// ✨ 文章內部錨點平滑跳轉 (Anchor Scroll)
// ==========================================
window.scrollToAnchor = function(event, hash) {
    if (event) event.preventDefault();
    
    // 呼叫共用引擎 (同頁面點擊，預設使用平滑捲動)
    const success = window.executeAnchorScroll(hash, false);
    if (!success) {
        console.warn("找不到目標錨點:", hash);
    }
};

// ==========================================
// ✨ 獨立打包：終極精準捲動引擎 (物理座標版)
// ==========================================
window.executeAnchorScroll = function(hash, forceInstantFirst = false) {
    const activeContainer = window.getActiveScrollContainer(); 
    if (!activeContainer) return false;

    const targetEl = window.findAnchorElement(hash);
    if (!targetEl) return null;

    window._cancelAnchorScrollSettle?.();

    const getStickyTabOffset = () => {
        const scopeWrapper = targetEl.closest?.('.tab-section-wrapper')
            || targetEl.closest?.('.changelog-scope-panel')?.parentElement;
        if (!scopeWrapper || !scopeWrapper.children) return 0;
        const bar = Array.from(scopeWrapper.children).find(
            el => el.classList?.contains('tab-bar-shell') || el.classList?.contains('tab-buttons')
        );
        if (!bar || bar.offsetHeight <= 0) return 0;
        const cs = window.getComputedStyle?.(bar);
        if (cs && cs.position !== 'sticky') return 0;
        return bar.offsetHeight;
    };

    const computeDesiredTop = () => {
        const topBar = document.querySelector('.modal-top-bar');
        const topBarHeight = topBar ? topBar.offsetHeight : 80;
        const stickyTabHeight = getStickyTabOffset();
        const itemTop = window.getRelativeOffsetTop(targetEl, activeContainer);
        const maxTop = Math.max(0, activeContainer.scrollHeight - activeContainer.clientHeight);
        return Math.max(0, Math.min(itemTop - topBarHeight - stickyTabHeight - 7, maxTop));
    };

    const targetScrollTop = computeDesiredTop();
    const needsScroll = Math.abs(activeContainer.scrollTop - targetScrollTop) > 2;
    if (needsScroll) {
        activeContainer.scrollTo({ 
            top: targetScrollTop, 
            behavior: forceInstantFirst ? 'auto' : 'smooth' 
        });
    }

    // 若捲動途中經過尚未渲染的懶載入 Mermaid／圖片導致高度變動，於停止捲動後做一次靜默校正（使用者手動操作立即取消）
    const navToken = window._modalNavigation;
    let settled = false;
    let scrollEndHandled = false;
    let fallbackTimer = null;
    let finalTimer = null;
    const cancelOnUser = () => cleanup();
    const onScrollEnd = () => {
        if (settled || scrollEndHandled) return;
        scrollEndHandled = true;
        if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
        activeContainer.removeEventListener('scrollend', onScrollEnd);
        correctOnce();
        if (window._mermaidRenderQueue && typeof window._mermaidRenderQueue.then === 'function') {
            window._mermaidRenderQueue.then(() => {
                if (!settled) requestAnimationFrame(correctOnce);
            });
        }
    };
    const correctOnce = () => {
        if (settled) return;
        if (navToken !== window._modalNavigation || !targetEl.isConnected) {
            cleanup();
            return;
        }
        const desired = computeDesiredTop();
        if (Math.abs(activeContainer.scrollTop - desired) > 4) {
            activeContainer.scrollTo({ top: desired, behavior: 'auto' });
        }
    };
    const cleanup = () => {
        if (settled) return;
        settled = true;
        window._isAnchorScrollActive = false;
        if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }
        if (finalTimer) { clearTimeout(finalTimer); finalTimer = null; }
        activeContainer.removeEventListener('wheel', cancelOnUser);
        activeContainer.removeEventListener('touchstart', cancelOnUser);
        activeContainer.removeEventListener('pointerdown', cancelOnUser);
        activeContainer.removeEventListener('scrollend', onScrollEnd);
        window.removeEventListener('keydown', cancelOnUser);
        if (window._cancelAnchorScrollSettle === cleanup) {
            window._cancelAnchorScrollSettle = null;
        }
    };

    window._isAnchorScrollActive = true;
    window._cancelAnchorScrollSettle = cleanup;
    activeContainer.addEventListener('wheel', cancelOnUser, { passive: true, once: true });
    activeContainer.addEventListener('touchstart', cancelOnUser, { passive: true, once: true });
    activeContainer.addEventListener('pointerdown', cancelOnUser, { passive: true, once: true });
    activeContainer.addEventListener('scrollend', onScrollEnd, { once: true });
    window.addEventListener('keydown', cancelOnUser, { once: true });
    const supportsScrollEnd = 'onscrollend' in window || 'onscrollend' in activeContainer;
    const fallbackMs = (!needsScroll || forceInstantFirst) ? 120 : (supportsScrollEnd ? 950 : 520);
    fallbackTimer = setTimeout(onScrollEnd, fallbackMs);
    finalTimer = setTimeout(() => { correctOnce(); cleanup(); }, forceInstantFirst ? 450 : 1200);

    let highlightEl = targetEl;
    if (highlightEl.textContent.trim() === '') {
        highlightEl = highlightEl.nextElementSibling || targetEl;
    }

    highlightEl.classList.add('highlight-flash');
    setTimeout(() => highlightEl.classList.remove('highlight-flash'), 1500);
    
    return true;
};

