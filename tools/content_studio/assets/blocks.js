/* Azustock Content Studio — 文章積木、專案群組積木與共用拖曳排序模組 */

function applyVerticalDropIndicator(card, clientY) {
  const rect = card.getBoundingClientRect();
  const isTop = clientY < rect.top + rect.height / 2;
  card.classList.toggle("drop-before", isTop);
  card.classList.toggle("drop-after", !isTop);
  return !isTop;
}
function _collectGalShiftSession(galRow, bi, gi) {
  const container = galRow.parentElement;
  if (!container || !window.csLiveShift) return null;
  const rows = Array.from(container.querySelectorAll(`[data-gal-drag^="${bi}:"]`));
  const items = rows.map((el) => {
    const idx = Number(el.dataset.galDrag.split(":")[1]);
    return { el, startIdx: idx, endIdx: idx };
  });
  const fromIdx = items.findIndex((it) => it.startIdx === gi);
  return window.csLiveShift.create(container, items, fromIdx, {
    defaultGap: 6,
    pausedClass: "dragging-card",
    initialPreview: `拖曳中 · 圖庫 #${gi + 1}`,
  });
}

function _collectBlockShiftSession(head, card, lbl) {
  if (!card || head.hasAttribute("data-wrap-head-for") || !window.csLiveShift) return null;
  const container = card.parentElement;
  if (!container || (container !== vbMount && !container.classList.contains("vblock-group-inner"))) return null;
  const directEls = Array.from(container.children).filter(
    (el) => (el.matches(".vblock[data-block-card]") || el.matches(".vblock-group[data-group-start]")) && el.getBoundingClientRect().height > 0
  );
  const items = directEls.map((el) => {
    const isGrp = el.matches(".vblock-group[data-group-start]");
    return {
      el,
      startIdx: Number(isGrp ? el.dataset.groupStart : el.dataset.blockCard),
      endIdx: Number(isGrp ? el.dataset.groupEnd : el.dataset.blockCard),
    };
  });
  const fromIdx = items.findIndex((it) => it.el === card);
  return window.csLiveShift.create(container, items, fromIdx, {
    defaultGap: 8,
    pausedClass: "dragging-card",
    initialPreview: `拖曳中 · ${lbl}`,
  });
}

function clearDropIndicators(root = vbMount) {
  if (!root) return;
  root.classList.remove("drag-over-empty");
  root.querySelectorAll(".drop-before, .drop-after, .drop-split, .drop-wrap, .gal-drop-before, .gal-drop-after, .dragging-card")
    .forEach((el) => {
      el.classList.remove("drop-before", "drop-after", "drop-split", "drop-wrap", "gal-drop-before", "gal-drop-after", "dragging-card");
      el.removeAttribute("data-drop-hint");
    });
  root.querySelectorAll(".ta-drop-overlay").forEach((ov) => { if (ov.childElementCount) ov.innerHTML = ""; });
}

function renderInlineSyntaxChipsHtml(blockIdx, text) {
  if (typeof window.azuExtractInlineTokens !== "function") return "";
  const toks = window.azuExtractInlineTokens(text);
  if (!toks.length) return "";
  const shown = toks.slice(0, 12);
  const more = toks.length > 12 ? `<span class="ta-syn-more">+${toks.length - 12}</span>` : "";
  return shown.map((t) => {
    const tip = t.preview ? `${t.badge}：${t.preview}` : t.badge;
    return `<button type="button" class="ta-syn-chip kind-${esc(t.kind)}" data-syn-jump="${blockIdx}:${t.start}:${t.end}" title="點擊定位「${esc(tip)}」">${esc(t.badge)}</button>`;
  }).join("") + more;
}

function syncVisualTextSyntax(ta) {
  if (!ta || ta.tagName !== "TEXTAREA" || ta.dataset.vbK !== "text") return;
  const host = ta.closest(".ta-drop-host");
  const bd = host ? host.querySelector(".cs-vb-hl-backdrop") : null;
  if (bd && typeof window.azuHighlightMdText === "function") {
    bd.innerHTML = window.azuHighlightMdText(ta.value);
    bd.scrollTop = ta.scrollTop;
    bd.scrollLeft = ta.scrollLeft;
  }
  const bi = Number(ta.dataset.vbI);
  const card = ta.closest("[data-block-card]");
  const chipsEl = card ? card.querySelector(`[data-syn-chips="${bi}"]`) : null;
  if (chipsEl) {
    const nextHtml = renderInlineSyntaxChipsHtml(bi, ta.value);
    if (chipsEl._lastChipsHtml !== nextHtml) {
      chipsEl._lastChipsHtml = nextHtml;
      chipsEl.innerHTML = nextHtml;
    }
  }
}

const WRAP_PAIR_END = {
  highlight_start: "highlight_end",
  tabs_start: "tabs_end",
  vertical_start: "vertical_end",
  lang_start: "lang_end",
  stealth_start: "stealth_end",
  custom_start: "custom_end",
};
const WRAP_PAIR_KIND = {
  highlight_start: "hl",
  tabs_start: "tabs",
  vertical_start: "vert",
  lang_start: "lang",
  stealth_start: "st",
  custom_start: "lang",
};

function computePairedWrapRanges(blocks) {
  const pairByStart = new Map();
  const pairByEnd = new Map();
  const tabPanelByStart = new Map();
  const enclosingStartsByIdx = new Map();
  const stack = [];
  const tabPanelStack = [];
  const closeTabPanel = (endIdx) => {
    if (!tabPanelStack.length) return;
    const pStart = tabPanelStack[tabPanelStack.length - 1];
    if (pStart < 0) return;
    tabPanelStack[tabPanelStack.length - 1] = -1;
    const panelInfo = { start: pStart, end: endIdx, kind: "tab-panel", innerCount: Math.max(0, endIdx - pStart) };
    tabPanelByStart.set(pStart, panelInfo);
    for (let k = pStart + 1; k <= endIdx; k++) {
      if (!enclosingStartsByIdx.has(k)) enclosingStartsByIdx.set(k, []);
      enclosingStartsByIdx.get(k).push(pStart);
    }
  };
  for (let i = 0; i < blocks.length; i++) {
    const t = blocks[i]?.type;
    if (WRAP_PAIR_END[t]) {
      stack.push({ start: i, endType: WRAP_PAIR_END[t], kind: WRAP_PAIR_KIND[t] || "lang" });
      if (t === "tabs_start") tabPanelStack.push(-1);
    } else if (t === "tab_panel_head" && stack.length && stack[stack.length - 1].kind === "tabs") {
      closeTabPanel(i - 1);
      tabPanelStack[tabPanelStack.length - 1] = i;
    } else if (stack.length && t === stack[stack.length - 1].endType) {
      const top = stack.pop();
      if (top.kind === "tabs") {
        closeTabPanel(i - 1);
        tabPanelStack.pop();
      }
      const pair = { start: top.start, end: i, kind: top.kind, innerCount: Math.max(0, i - top.start - 1) };
      pairByStart.set(pair.start, pair);
      pairByEnd.set(pair.end, pair);
      for (let k = pair.start + 1; k <= pair.end; k++) {
        if (!enclosingStartsByIdx.has(k)) enclosingStartsByIdx.set(k, []);
        enclosingStartsByIdx.get(k).push(pair.start);
      }
    }
  }
  return { pairByStart, pairByEnd, tabPanelByStart, enclosingStartsByIdx };
}

function _resolveBlockCardEl(el) {
  if (!el || !el.closest) return null;
  const direct = el.closest("[data-block-card]");
  if (direct) return direct;
  const head = el.closest("[data-block-head]");
  if (head) {
    const idx = head.dataset.blockHead;
    const card = vbMount ? vbMount.querySelector(`[data-block-card="${idx}"]`) : null;
    if (card && card.offsetParent !== null) return card;
    return head;
  }
  return null;
}

const multiSelectedBlocks = new Set();

function _sanitizeMultiSelectedBlocks() {
  for (const idx of Array.from(multiSelectedBlocks)) {
    if (idx < 0 || idx >= parsedBlocks.length) multiSelectedBlocks.delete(idx);
  }
}

function _getBlockDupRange(i) {
  const { pairByStart, tabPanelByStart } = computePairedWrapRanges(parsedBlocks);
  const wp = pairByStart.get(i);
  if (wp && wp.end >= wp.start) return { start: wp.start, end: wp.end, isRange: true };
  const tp = tabPanelByStart.get(i);
  if (tp && tp.end >= tp.start) return { start: tp.start, end: tp.end, isRange: true };
  return { start: i, end: i, isRange: false };
}

function duplicateVisualBlock(i) {
  if (i < 0 || i >= parsedBlocks.length) return;
  const rng = _getBlockDupRange(i);
  const clones = parsedBlocks.slice(rng.start, rng.end + 1).map((blk) => deepClone(blk));
  if (clones[0] && clones[0].type === "tabs_start" && typeof _nextTabGroupName === "function") {
    clones[0].group = _nextTabGroupName();
  }
  const insertAt = rng.end + 1;
  parsedBlocks.splice(insertAt, 0, ...clones);
  if (typeof shiftBlockUiState === "function") shiftBlockUiState(insertAt, 0, clones.length);
  const lbl = BLOCK_META[clones[0]?.type]?.[0] || "積木";
  multiSelectedBlocks.clear();
  syncFromVisualBlocks(insertAt, `已複製${rng.isRange ? "群組" : ""}：${lbl} → #${insertAt + 1}`, true);
}

function _renderMultiBlockBatchBarHtml() {
  _sanitizeMultiSelectedBlocks();
  if (multiSelectedBlocks.size < 2) return "";
  const idxs = Array.from(multiSelectedBlocks).sort((a, b) => a - b);
  const canUp = idxs[0] > 0;
  const canDown = idxs[idxs.length - 1] < parsedBlocks.length - 1;
  return `
    <div class="vb-batch-bar" id="vbBatchBar">
      <span class="vb-batch-count">已多選 <strong>${idxs.length}</strong> 個積木 <span class="vb-batch-hint">（Ctrl／Shift 點擊標題列可加減選）</span></span>
      <div class="vb-batch-acts">
        <select class="sel vb-batch-wrap-sel" id="vbBatchWrapSel" title="選擇打包容器類型">
          <option value="highlight_pair">醒目亮點盒</option>
          <option value="tabs">分頁群組</option>
          <option value="lang">語言區塊</option>
          <option value="vertical">直書區塊</option>
          <option value="stealth">偽裝防雷盒</option>
        </select>
        <button type="button" class="btn small primary" data-vb-batch="wrap" title="將所選積木打包進指定容器">打包進容器</button>
        <button type="button" class="btn small" data-vb-batch="dup" title="複製所有已選積木並插入於後方">批次複製</button>
        <button type="button" class="btn small" data-vb-batch="up" ${canUp ? "" : "disabled"} title="將所選積木整體上移一格">上移</button>
        <button type="button" class="btn small" data-vb-batch="down" ${canDown ? "" : "disabled"} title="將所選積木整體下移一格">下移</button>
        <button type="button" class="btn small danger" data-vb-batch="del" title="刪除所有已選積木">批次刪除</button>
        <button type="button" class="btn small" data-vb-batch="clear" title="取消多選 (Esc)">取消</button>
      </div>
    </div>`;
}

function _expandBatchWithPairedRanges(idxs) {
  const { pairByStart, pairByEnd, tabPanelByStart } = computePairedWrapRanges(parsedBlocks);
  const expanded = new Set(idxs);
  let changed = true;
  while (changed) {
    changed = false;
    for (const idx of Array.from(expanded)) {
      const pStart = pairByStart.get(idx);
      if (pStart && pStart.end >= pStart.start) {
        for (let k = pStart.start; k <= pStart.end; k++) {
          if (!expanded.has(k)) { expanded.add(k); changed = true; }
        }
      }
      const pEnd = pairByEnd.get(idx);
      if (pEnd && pEnd.end >= pEnd.start) {
        for (let k = pEnd.start; k <= pEnd.end; k++) {
          if (!expanded.has(k)) { expanded.add(k); changed = true; }
        }
      }
      const tStart = tabPanelByStart.get(idx);
      if (tStart && tStart.end >= tStart.start) {
        for (let k = tStart.start; k <= tStart.end; k++) {
          if (!expanded.has(k)) { expanded.add(k); changed = true; }
        }
      }
    }
  }
  return Array.from(expanded).sort((a, b) => a - b);
}

function _renderBlockActionsHtml(i, extraBeforeHtml = "") {
  return `<div class="vblock-actions">
            ${extraBeforeHtml}
            <button type="button" class="btn small" data-vb-dup="${i}" title="複製此積木並插入下方">複製</button>
            <button type="button" class="btn small" data-vb-move="${i}:-1" ${i === 0 ? "disabled" : ""} title="上移">${svgIcon("jumpUp", "↑")}</button>
            <button type="button" class="btn small" data-vb-move="${i}:1" ${i === parsedBlocks.length - 1 ? "disabled" : ""} title="下移">${svgIcon("jumpDown", "↓")}</button>
            <button type="button" class="btn small danger" data-vb-del="${i}" title="刪除區塊">${svgIcon("trashLg", "")}</button>
          </div>`;
}

function runVisualBlockBatchAction(action) {
  _sanitizeMultiSelectedBlocks();
  const rawIdxs = Array.from(multiSelectedBlocks).sort((a, b) => a - b);
  if (!rawIdxs.length) return;
  const idxs = (action === "clear") ? rawIdxs : _expandBatchWithPairedRanges(rawIdxs);
  if (action === "clear") {
    multiSelectedBlocks.clear();
    renderVisualBlocks();
    return;
  }
  if (action === "del") {
    const cnt = idxs.length;
    for (let k = idxs.length - 1; k >= 0; k--) {
      parsedBlocks.splice(idxs[k], 1);
    }
    multiSelectedBlocks.clear();
    syncFromVisualBlocks(Math.max(0, idxs[0] - 1), `已批次刪除 ${cnt} 個積木`, true);
    return;
  }
  if (action === "dup") {
    const clones = idxs.map((idx) => deepClone(parsedBlocks[idx]));
    const insertAt = idxs[idxs.length - 1] + 1;
    parsedBlocks.splice(insertAt, 0, ...clones);
    multiSelectedBlocks.clear();
    for (let k = 0; k < clones.length; k++) multiSelectedBlocks.add(insertAt + k);
    syncFromVisualBlocks(insertAt, `已批次複製 ${clones.length} 個積木`, true);
    return;
  }
  if (action === "up" && idxs[0] > 0) {
    const nextSel = new Set();
    for (const idx of idxs) {
      [parsedBlocks[idx - 1], parsedBlocks[idx]] = [parsedBlocks[idx], parsedBlocks[idx - 1]];
      nextSel.add(idx - 1);
    }
    multiSelectedBlocks.clear();
    nextSel.forEach((x) => multiSelectedBlocks.add(x));
    syncFromVisualBlocks(idxs[0] - 1, `已整組上移 ${idxs.length} 個積木`, true);
    return;
  }
  if (action === "down" && idxs[idxs.length - 1] < parsedBlocks.length - 1) {
    const nextSel = new Set();
    for (let k = idxs.length - 1; k >= 0; k--) {
      const idx = idxs[k];
      [parsedBlocks[idx + 1], parsedBlocks[idx]] = [parsedBlocks[idx], parsedBlocks[idx + 1]];
      nextSel.add(idx + 1);
    }
    multiSelectedBlocks.clear();
    nextSel.forEach((x) => multiSelectedBlocks.add(x));
    syncFromVisualBlocks(idxs[0] + 1, `已整組下移 ${idxs.length} 個積木`, true);
    return;
  }
  if (action === "wrap") {
    const selEl = document.getElementById("vbBatchWrapSel");
    const wrapType = selEl ? selEl.value : "highlight_pair";
    const gathered = idxs.map((idx) => deepClone(parsedBlocks[idx]));
    const wrapped = typeof createWrappedBlocksAroundBlocks === "function"
      ? createWrappedBlocksAroundBlocks(wrapType, gathered)
      : gathered;
    const firstIdx = idxs[0];
    for (let k = idxs.length - 1; k >= 0; k--) {
      parsedBlocks.splice(idxs[k], 1);
    }
    parsedBlocks.splice(firstIdx, 0, ...wrapped);
    multiSelectedBlocks.clear();
    syncFromVisualBlocks(firstIdx, `已將 ${idxs.length} 個積木打包進容器`, true);
  }
}

function renderVisualBlocks() {
  const mount = $("visualBlocksMount");
  if (!parsedBlocks.length) {
    mount.innerHTML = '<div style="font-size:12px;color:var(--muted);padding:18px;text-align:center;">目前尚無內容區塊，請從左側「積木面板」拖曳或點擊加入。</div>';
    return;
  }
  const { pairByStart, pairByEnd, tabPanelByStart } = computePairedWrapRanges(parsedBlocks);
  const wrapStack = [];
  const tabPanelCounts = [];
  const tabPanelOpenStack = [];
  let groupDepth = 0;
  _sanitizeMultiSelectedBlocks();
  mount.innerHTML = _renderMultiBlockBatchBarHtml() + parsedBlocks.map((b, i) => {
    let [label, bCls, icoKey] = BLOCK_META[b.type] || ["區塊", "", "docIcon"];
    let wrapCls = "";
    let tabPanelOrdinal = 0;
    if (b.type === "highlight_start") { wrapCls = " hl-start"; wrapStack.push("hl"); }
    else if (b.type === "tabs_start") { wrapCls = " tabs-start"; wrapStack.push("tabs"); tabPanelCounts.push(0); }
    else if (b.type === "lang_start") { wrapCls = " lang-start"; wrapStack.push("lang"); }
    else if (b.type === "stealth_start") { wrapCls = " st-start"; wrapStack.push("st"); }
    else if (b.type === "custom_start") { wrapCls = " lang-start"; wrapStack.push("lang"); }
    else if (b.type === "vertical_start") { wrapCls = " vert-start"; wrapStack.push("vert"); }
    else if (b.type === "tab_panel_head") {
      wrapCls = " tabs-panel-head";
      if (tabPanelCounts.length) {
        tabPanelCounts[tabPanelCounts.length - 1] += 1;
        tabPanelOrdinal = tabPanelCounts[tabPanelCounts.length - 1];
        label = `內部分頁 ${tabPanelOrdinal}`;
      }
    }
    else if (b.type === "stealth_mid") { wrapCls = " st-mid"; }
    else if (b.type === "highlight_end") { if (wrapStack[wrapStack.length - 1] === "hl") wrapStack.pop(); wrapCls = " hl-end"; }
    else if (b.type === "tabs_end") { if (wrapStack[wrapStack.length - 1] === "tabs") wrapStack.pop(); if (tabPanelCounts.length) tabPanelCounts.pop(); wrapCls = " tabs-end"; }
    else if (b.type === "lang_end") { if (wrapStack[wrapStack.length - 1] === "lang") wrapStack.pop(); wrapCls = " lang-end"; }
    else if (b.type === "stealth_end") { if (wrapStack[wrapStack.length - 1] === "st") wrapStack.pop(); wrapCls = " st-end"; }
    else if (b.type === "custom_end") { if (wrapStack[wrapStack.length - 1] === "lang") wrapStack.pop(); wrapCls = " lang-end"; }
    else if (b.type === "vertical_end") { if (wrapStack[wrapStack.length - 1] === "vert") wrapStack.pop(); wrapCls = " vert-end"; }
    else if (wrapStack.length) {
      const top = wrapStack[wrapStack.length - 1];
      wrapCls = top === "hl" ? " in-highlight" : (top === "tabs" ? " in-tabs" : (top === "lang" ? " in-lang" : (top === "vert" ? " in-vert" : " in-stealth")));
    }

    const _uiSt = textBlockUiState.get(i);
    const _isTaExp = _uiSt ? Boolean(_uiSt.expanded) : Boolean(b._taExpanded);
    const _savedTaH = _uiSt && _uiSt.height ? _uiSt.height : b._taHeight;
    const _renderCompactTa = (key, val, extraCls = "") => {
      const hStyle = _isTaExp ? `height:${_savedTaH || 240}px;min-height:160px;` : (_savedTaH ? `height:${_savedTaH}px;` : "");
      const manualAttr = (!_isTaExp && _savedTaH) ? ' data-manual-h="1"' : "";
      const cls = `ta compact${extraCls ? " " + extraCls : ""}${_isTaExp ? " ta-expanded" : ""}`;
      return `<textarea rows="1" class="${cls}" data-vb-i="${i}" data-vb-k="${key}"${manualAttr} style="${hStyle}">${esc(val)}</textarea>`;
    };
    let bodyHtml = "";
    if (b.type === "highlight_start") {
      bodyHtml = `<div class="field"><label>高光標籤與到期（如 UPDATED:2026-11-28 或 NEW:2026-12-31|EXPIRE）</label><input class="inp" data-vb-i="${i}" data-vb-k="badge" value="${esc(b.badge)}" /></div>`;
    } else if (b.type === "lang_start") {
      bodyHtml = `<div class="field"><label>語系設定（如 ja、en、zh|no-format）</label><input class="inp" data-vb-i="${i}" data-vb-k="spec" value="${esc(b.spec)}" /></div>`;
    } else if (b.type === "stealth_start") {
      bodyHtml = `<div class="field"><label>解鎖金鑰 ID</label><input class="inp" list="knownKeysList" data-vb-i="${i}" data-vb-k="key" value="${esc(b.key)}" /></div>`;
    } else if (b.type === "custom_start") {
      const def = customBlockDefs.get(String(b.tag || "").toLowerCase());
      bodyHtml = `<div class="grid-2"><div class="field"><label>語法標籤 (:::tag)</label><input class="inp" data-vb-i="${i}" data-vb-k="tag" value="${esc(b.tag)}" /></div><div class="field"><label>${esc(def ? def.param_label : "參數 [param]")}</label><input class="inp" data-vb-i="${i}" data-vb-k="param" value="${esc(b.param)}" /></div></div>`;
    } else if (b.type === "custom_container") {
      const def = customBlockDefs.get(String(b.tag || "").toLowerCase());
      bodyHtml = `<div class="grid-2"><div class="field"><label>語法標籤 (:::tag)</label><input class="inp" data-vb-i="${i}" data-vb-k="tag" value="${esc(b.tag)}" /></div><div class="field"><label>${esc(def ? def.param_label : "參數 [param]")}</label><input class="inp" data-vb-i="${i}" data-vb-k="param" value="${esc(b.param)}" /></div></div>${_renderCompactTa("body", b.body)}`;
    } else if (b.type === "tabs_start") {
      bodyHtml = `
        <div class="tabs-start-bar">
          <div class="field" style="flex:1;min-width:150px;"><label>群組名稱 (data-group)</label><input class="inp" data-vb-i="${i}" data-vb-k="group" value="${esc(b.group || "tab-group-1")}" /></div>
          <label class="toggle tabs-sync-toggle"><input type="checkbox" data-vb-i="${i}" data-vb-k="syncFalse" ${b.syncFalse ? "checked" : ""} /> 關閉高度同步</label>
          <button type="button" class="btn small" data-vbt-add-panel="${i}">+ 新增內部分頁</button>
        </div>`;
    } else if (b.type === "vertical_start") {
      bodyHtml = `<label class="toggle"><input type="checkbox" data-vb-i="${i}" data-vb-k="indent" ${b.indent !== false ? "checked" : ""} /> 首行縮排 (data-indent)</label>`;
    } else if (b.type === "highlight_end" || b.type === "tabs_end" || b.type === "tab_panel_head" || b.type === "lang_end" || b.type === "stealth_mid" || b.type === "stealth_end" || b.type === "custom_end" || b.type === "vertical_end") {
      bodyHtml = "";
    } else if (b.type === "text") {
      const _hlHtml = typeof window.azuHighlightMdText === "function" ? window.azuHighlightMdText(b.text) : esc(b.text);
      const _chipsHtml = typeof renderInlineSyntaxChipsHtml === "function" ? renderInlineSyntaxChipsHtml(i, b.text) : "";
      bodyHtml = `${renderInlineToolbarHtml(i)}<div class="ta-drop-host${_isTaExp ? " is-ta-expanded" : ""}"><div class="cs-md-hl-backdrop cs-vb-hl-backdrop" aria-hidden="true">${_hlHtml}</div>${_renderCompactTa("text", b.text, "cs-vb-hl-ta")}<div class="ta-drop-overlay" aria-hidden="true"></div></div><div class="ta-syn-chips" data-syn-chips="${i}">${_chipsHtml}</div>`;
    } else if (b.type === "figure") {
      bodyHtml = `
        <div class="gal-row" style="grid-template-columns:44px 1fr;">
          <img class="gal-thumb" src="${esc(resolveMediaPreviewSrc(b.src))}" alt="" />
          <div class="gal-fields">
            <button type="button" class="btn small" data-open-picker="block:${i}">選圖／製圖</button>
            <input class="inp" data-vb-i="${i}" data-vb-k="src" value="${esc(b.src)}" placeholder="./basic.webp" />
            <select class="sel" data-vb-i="${i}" data-vb-k="cls">
              <option value="" ${!b.cls ? "selected" : ""}>一般置中</option>
              <option value="float-right" ${b.cls === "float-right" ? "selected" : ""}>float-right（右浮動）</option>
              <option value="float-left" ${b.cls === "float-left" ? "selected" : ""}>float-left（左浮動）</option>
              <option value="icon" ${b.cls === "icon" ? "selected" : ""}>icon</option>
              <option value="badge" ${b.cls === "badge" ? "selected" : ""}>badge</option>
            </select>
            <input class="inp" data-vb-i="${i}" data-vb-k="caption" value="${esc(b.caption)}" placeholder="圖說 (figcaption)" />
            <input class="inp" style="grid-column:span 2;" data-vb-i="${i}" data-vb-k="alt" value="${esc(b.alt)}" placeholder="替代文字 (alt)" />
          </div>
        </div>`;
    } else if (b.type === "image") {
      bodyHtml = `
        <div class="gal-row" style="grid-template-columns:44px 1fr;">
          <img class="gal-thumb" src="${esc(resolveMediaPreviewSrc(b.src))}" alt="" />
          <div class="gal-fields">
            <button type="button" class="btn small" data-open-picker="block:${i}">選圖／製圖</button>
            <input class="inp" data-vb-i="${i}" data-vb-k="src" value="${esc(b.src)}" placeholder="./image.webp" />
            <select class="sel" data-vb-i="${i}" data-vb-k="attr">
              <option value="" ${!b.attr ? "selected" : ""}>一般置中</option>
              <option value="float-right" ${b.attr === "float-right" ? "selected" : ""}>float-right</option>
              <option value="float-left" ${b.attr === "float-left" ? "selected" : ""}>float-left</option>
              <option value="icon" ${b.attr === "icon" ? "selected" : ""}>icon</option>
              <option value="badge" ${b.attr === "badge" ? "selected" : ""}>badge</option>
            </select>
            <input class="inp" data-vb-i="${i}" data-vb-k="caption" value="${esc(b.caption)}" placeholder="圖說" />
          </div>
        </div>`;
    } else if (b.type === "gallery") {
      const rows = (b.items || []).map((it, gi) => `
        <div class="gal-row" data-gal-drag="${i}:${gi}">
          <span class="drag-grip" title="拖曳調整圖庫順序">⠿</span>
          <img class="gal-thumb" src="${esc(resolveMediaPreviewSrc(it.src))}" alt="" />
          <div class="gal-fields">
            <button type="button" class="btn small" data-open-picker="gal:${i}:${gi}">選圖／製圖</button>
            <input class="inp" data-vb-i="${i}" data-vbg-i="${gi}" data-vbg-k="src" value="${esc(it.src)}" placeholder="./clothing/normal.webp" />
            <input class="inp" data-vb-i="${i}" data-vbg-i="${gi}" data-vbg-k="alt" value="${esc(it.alt)}" placeholder="alt" />
            <input class="inp" data-vb-i="${i}" data-vbg-i="${gi}" data-vbg-k="caption" value="${esc(it.caption)}" placeholder="figcaption" />
          </div>
          <button type="button" class="btn small danger" data-vbg-del="${i}:${gi}">×</button>
        </div>`).join("");
      bodyHtml = `
        <div class="grid-3">
          <div class="field"><label>--g-width</label><input class="inp" data-vb-i="${i}" data-vb-k="width" value="${esc(b.width)}" /></div>
          <div class="field"><label>--g-rows</label><input class="inp" data-vb-i="${i}" data-vb-k="rows" value="${esc(b.rows)}" /></div>
          <div class="field"><label>--g-ratio</label><input class="inp" data-vb-i="${i}" data-vb-k="ratio" value="${esc(b.ratio)}" /></div>
        </div>
        ${rows}
        <div><button type="button" class="btn small" data-vbg-add="${i}">+ 新增圖庫項目</button></div>`;
    } else if (b.type === "embed") {
      bodyHtml = `
        <div class="grid-3">
          <div class="field"><label>顯示標題</label><input class="inp" data-vb-i="${i}" data-vb-k="label" value="${esc(b.label)}" /></div>
          <div class="field"><label>檔案路徑（PDF/MP4/WAV）</label><input class="inp" data-vb-i="${i}" data-vb-k="src" value="${esc(b.src)}" /></div>
          <div class="field"><label>封面 #poster= (選填)</label><input class="inp" data-vb-i="${i}" data-vb-k="poster" value="${esc(b.poster)}" /></div>
        </div>`;
    } else if (b.type === "button") {
      bodyHtml = `
        <div class="grid-3">
          <div class="field"><label>按鈕文字</label><input class="inp" data-vb-i="${i}" data-vb-k="text" value="${esc(b.text)}" /></div>
          <div class="field"><label>連結 URL</label><input class="inp" data-vb-i="${i}" data-vb-k="href" value="${esc(b.href)}" /></div>
          <div class="field"><label>按鈕樣式</label>
            <select class="sel" data-vb-i="${i}" data-vb-k="style">
              <option value="btn" ${b.style === "btn" ? "selected" : ""}>btn（透明邊框）</option>
              <option value="btn btn-fill" ${b.style === "btn btn-fill" ? "selected" : ""}>btn btn-fill（實心高光）</option>
              <option value="btn btn-danger" ${b.style === "btn btn-danger" ? "selected" : ""}>btn btn-danger（紅色警告）</option>
            </select>
          </div>
        </div>`;
    } else if (b.type === "divider") {
      bodyHtml = `
        <select class="sel" data-vb-i="${i}" data-vb-k="cls">
          <option value="md-clear" ${b.cls === "md-clear" ? "selected" : ""}>md-clear（隱形清除浮動）</option>
          <option value="md-divider" ${b.cls === "md-divider" ? "selected" : ""}>md-divider（清除浮動＋分隔線）</option>
        </select>`;
    } else if (b.type === "code") {
      bodyHtml = `
        <div class="grid-2">
          <div class="field"><label>語言 (lang)</label><input class="inp" data-vb-i="${i}" data-vb-k="lang" value="${esc(b.lang)}" /></div>
          <div class="field"><label>檔名 [filename] (選填)</label><input class="inp" data-vb-i="${i}" data-vb-k="filename" value="${esc(b.filename)}" /></div>
        </div>
        ${_renderCompactTa("code", b.code)}`;
    } else if (b.type === "mermaid") {
      bodyHtml = `
        <div class="grid-2">
          <div class="field"><label>圖表標題 [title]</label><input class="inp" data-vb-i="${i}" data-vb-k="title" value="${esc(b.title)}" /></div>
          <div class="field"><label>自訂高度 ?h= (px，選填)</label><input class="inp" data-vb-i="${i}" data-vb-k="height" value="${esc(b.height)}" placeholder="如 320" /></div>
        </div>
        ${_renderCompactTa("code", b.code)}`;
    } else if (b.type === "secret" || b.type === "stealth") {
      bodyHtml = `
        <div class="grid-2">
          <div class="field"><label>金鑰 ID</label><input class="inp" list="knownKeysList" data-vb-i="${i}" data-vb-k="key" value="${esc(b.key)}" /></div>
          <div class="field"><label>${b.type === "stealth" ? "偽裝文字" : "封鎖覆蓋文字"}</label><input class="inp" data-vb-i="${i}" data-vb-k="cover" value="${esc(b.cover)}" /></div>
        </div>
        ${_renderCompactTa("body", b.body)}`;
    } else if (b.type === "details") {
      bodyHtml = `
        <div class="field"><label>摺疊標題</label><input class="inp" data-vb-i="${i}" data-vb-k="title" value="${esc(b.title)}" /></div>
        ${_renderCompactTa("body", b.body)}`;
    } else if (b.type === "lang") {
      bodyHtml = `
        <div class="field"><label>語系設定（如 ja 或 ja|no-format）</label><input class="inp" data-vb-i="${i}" data-vb-k="spec" value="${esc(b.spec)}" /></div>
        ${_renderCompactTa("body", b.body)}`;

    }

    const selCls = (i === selectedBlockIdx ? " selected-block" : "") + (multiSelectedBlocks.has(i) ? " vblock-multi-selected" : "");
    const foldCls = foldedBlockIndices.has(i) ? " vblock-folded" : "";
    const tbCollapsed = b.type === "text" && collapsedToolbarIndices.has(i);
    const tbFoldCls = tbCollapsed ? " vblock-tb-collapsed" : "";
    const selPill = i === selectedBlockIdx ? '<span class="sel-hint-pill">已選取・新積木插於下方</span>' : "";
    const rawSum = (b.text || b.body || b.caption || b.title || b.badge || b.group || b.src || b.code || "").split("\n")[0].trim();
    const sumHtml = (foldedBlockIndices.has(i) && rawSum) ? `<span class="vblock-summary">${esc(rawSum.slice(0, 42))}</span>` : "";
    const canFold = Boolean(bodyHtml);
    const _hasTa = bodyHtml.includes("<textarea");
    const _taTip = _isTaExp ? "收合文字區塊" : "展開文字區塊";
    const _taIco = typeof window.azuGetTaToggleSvg === "function" ? window.azuGetTaToggleSvg(_isTaExp) : (_isTaExp ? "收合" : "展開");
    const taToggleBtn = _hasTa ? `<button type="button" class="btn small azu-ta-inline-btn" data-vb-ta-toggle="${i}" data-tooltip="${_taTip}" aria-label="${_taTip}" aria-expanded="${_isTaExp}">${_taIco}</button>` : "";
    const mergePrevBtn = (b.type === "text" && i > 0 && parsedBlocks[i - 1]?.type === "text") ? `<button type="button" class="btn small" data-vb-merge-prev="${i}" title="與上方文字區塊合併為同一張卡片">合併上塊</button>` : "";
    const tbToggleBtn = b.type === "text"
      ? `<button type="button" class="btn small${tbCollapsed ? "" : " active-mode"}" data-vb-tb-toggle="${i}" title="${tbCollapsed ? "展開此區塊的語法工具列" : "收合此區塊的語法工具列"}" aria-pressed="${!tbCollapsed}">工具列 ${tbCollapsed ? "▸" : "▾"}</button>`
      : "";
    const startPair = pairByStart.get(i);
    const endPair = pairByEnd.get(i);
    if (startPair) {
      const isGrpCollapsed = typeof collapsedWrapGroups !== "undefined" && collapsedWrapGroups.has(i);
      const innerCount = startPair.innerCount;
      const headZ = Math.min(29, 26 + groupDepth);
      const grpBadgeTxt = isGrpCollapsed
        ? `${label.replace(/（開始）$/, "")} #${i + 1} … #${startPair.end + 1}`
        : `${label} #${i + 1}`;
      const grpPill = isGrpCollapsed
        ? `<span class="vblock-group-collapsed-pill">已收合內部 ${innerCount} 個積木</span>`
        : "";
      const grpSum = (isGrpCollapsed && rawSum) ? `<span class="vblock-summary">${esc(rawSum.slice(0, 36))}</span>` : sumHtml;
      const grpFoldBtn = `<button type="button" class="btn small${isGrpCollapsed ? " active-mode" : ""}" data-vb-group-fold="${i}" title="${isGrpCollapsed ? "展開此配對區塊與內部積木" : "將此配對區塊與內部積木收合為單一條"}">${isGrpCollapsed ? `展開內部 (${innerCount})` : "收合內部"}</button>`;
      const selfFoldBtn = (!isGrpCollapsed && canFold)
        ? `<button type="button" class="btn small" data-vb-fold="${i}" title="${foldedBlockIndices.has(i) ? "展開設定列" : "收合設定列"}">${foldedBlockIndices.has(i) ? "▸" : "▾"}</button>`
        : "";
      const curDepth = groupDepth;
      groupDepth++;
      if (b.type === "tabs_start") tabPanelOpenStack.push(false);
      return `
      <div class="vblock-group azu-sticky-group vblock-group-${startPair.kind}${isGrpCollapsed ? " is-group-collapsed" : ""}" data-group-start="${startPair.start}" data-group-end="${startPair.end}" data-group-kind="${startPair.kind}" data-group-depth="${curDepth}">
        <div class="vblock-head vblock-wrap-head azu-sticky-group-head${selCls}" data-block-head="${i}" data-wrap-head-for="${i}" style="z-index:${headZ};">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0;">
            <span class="drag-grip" title="拖曳標題列調整積木順序">⠿</span>
            <span class="vblock-badge ${bCls}">${svgIcon(icoKey)}<span>${esc(grpBadgeTxt)}</span></span>
            ${grpPill}
            ${grpSum}
            ${selPill}
          </div>
          ${_renderBlockActionsHtml(i, grpFoldBtn + selfFoldBtn)}
        </div>
        <div class="vblock${wrapCls} vblock-wrap-start${selCls}${foldCls}" data-block-card="${i}" data-wrap-start="${i}">
          ${bodyHtml}
        </div>
        <div class="vblock-group-inner azu-sticky-group-inner">`;
    }

    const tabTitleInpHtml = b.type === "tab_panel_head"
      ? `<span class="tabs-head-hint">頁籤名稱</span><input class="inp tabs-head-title-inp" data-vb-i="${i}" data-vb-k="title" value="${esc(b.title || "")}" placeholder="輸入顯示於上方頁籤的名稱..." title="此名稱會顯示在文章上方 Tab 切換按鈕上" />`
      : "";
    const panelPair = b.type === "tab_panel_head" ? tabPanelByStart.get(i) : null;
    if (panelPair && tabPanelOpenStack.length) {
      let closePrevHtml = "";
      if (tabPanelOpenStack[tabPanelOpenStack.length - 1]) {
        closePrevHtml = "</div></div>";
        groupDepth = Math.max(0, groupDepth - 1);
      }
      tabPanelOpenStack[tabPanelOpenStack.length - 1] = true;
      const isPanelCollapsed = typeof collapsedWrapGroups !== "undefined" && collapsedWrapGroups.has(i);
      const panelInnerCount = panelPair.innerCount;
      const panelHeadZ = Math.min(29, 26 + groupDepth);
      const panelPill = isPanelCollapsed
        ? `<span class="vblock-group-collapsed-pill">已收合 ${panelInnerCount} 個積木</span>`
        : "";
      const panelFoldBtn = `<button type="button" class="btn small${isPanelCollapsed ? " active-mode" : ""}" data-vb-group-fold="${i}" title="${isPanelCollapsed ? "展開此分頁內部積木" : "收合此分頁內部積木"}">${isPanelCollapsed ? `展開分頁 (${panelInnerCount})` : "收合分頁"}</button>`;
      const curDepth = groupDepth;
      groupDepth++;
      return `${closePrevHtml}
      <div class="vblock-group azu-sticky-group vblock-group-tab-panel${isPanelCollapsed ? " is-group-collapsed" : ""}" data-group-start="${panelPair.start}" data-group-end="${panelPair.end}" data-group-kind="tab-panel" data-group-depth="${curDepth}">
        <div class="vblock-head vblock-wrap-head azu-sticky-group-head tabs-panel-head-bar${selCls}" data-block-card="${i}" data-block-head="${i}" data-wrap-head-for="${i}" style="z-index:${panelHeadZ};">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0;flex:1;">
            <span class="drag-grip" title="拖曳標題列調整積木順序">⠿</span>
            <span class="vblock-badge ${bCls}">${svgIcon(icoKey)}<span>${esc(label)} #${i + 1}</span></span>
            ${tabTitleInpHtml}
            ${panelPill}
            ${selPill}
          </div>
          ${_renderBlockActionsHtml(i, panelFoldBtn)}
        </div>
        <div class="vblock-group-inner azu-sticky-group-inner">`;
    }

    const foldBtn = mergePrevBtn + tbToggleBtn + taToggleBtn + (canFold ? `<button type="button" class="btn small" data-vb-fold="${i}" title="${foldedBlockIndices.has(i) ? "展開積木" : "收合積木"}">${foldedBlockIndices.has(i) ? "▸" : "▾"}</button>` : "");
    const cardHtml = `
      <div class="vblock${wrapCls}${endPair ? " vblock-wrap-end" : ""}${selCls}${foldCls}${tbFoldCls}" data-block-card="${i}"${endPair ? ` data-wrap-end="${endPair.start}"` : ""}>
        <div class="vblock-head" data-block-head="${i}">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0;${b.type === "tab_panel_head" ? "flex:1;" : ""}">
            <span class="drag-grip" title="拖曳標題列調整積木順序">⠿</span>
            <span class="vblock-badge ${bCls}">${svgIcon(icoKey)}<span>${esc(label)} #${i + 1}</span></span>
            ${tabTitleInpHtml}
            ${sumHtml}
            ${selPill}
          </div>
          ${_renderBlockActionsHtml(i, foldBtn)}
        </div>
        ${bodyHtml}
      </div>`;
    if (endPair) {
      let closePanelHtml = "";
      if (b.type === "tabs_end" && tabPanelOpenStack.length) {
        if (tabPanelOpenStack[tabPanelOpenStack.length - 1]) {
          closePanelHtml = "</div></div>";
          groupDepth = Math.max(0, groupDepth - 1);
        }
        tabPanelOpenStack.pop();
      }
      groupDepth = Math.max(0, groupDepth - 1);
      return `${closePanelHtml}</div>${cardHtml}</div>`;
    }
    return cardHtml;
  }).join("");
  if (typeof _autoSizeBlockTa === "function") {
    vbMount.querySelectorAll("textarea.ta.compact").forEach(_autoSizeBlockTa);
  }
  if (typeof _syncStickyBarOffsets === "function") _syncStickyBarOffsets();
}

/* ---- Drag-and-Drop: Mirror-Div Line/Paragraph Hit-Test + 300ms Hover Auto-Expand ---- */
const vbMount = $("visualBlocksMount");
let dragState = null; // { kind: 'palette', type } | { kind: 'block', from } | { kind: 'gal', blockIdx, from }
let _taMirrorEl = null;
let _taMetricsCache = null;
let _hoverExpandTimer = null;
let _hoverPendingIdx = -1;
let _hoverExpanded = null;
let _lastDragPointerY = 0;
let _lastTextDropHit = null;
let _pendingWrapPick = null; // { type, label, startAnchor, fallbackPara }
let _wrapPickHudEl = null;

function _getTextareaSelectionRange(ta, blockIdx) {
  if (!ta) return null;
  const val = String(ta.value || "");
  if (typeof ta.selectionStart === "number" && ta.selectionEnd > ta.selectionStart && val.slice(ta.selectionStart, ta.selectionEnd).trim()) {
    return { start: ta.selectionStart, end: ta.selectionEnd };
  }
  if (
    window._lastTextCaret &&
    window._lastTextCaret.blockIdx === blockIdx &&
    window._lastTextCaret.end > window._lastTextCaret.start &&
    val.slice(window._lastTextCaret.start, window._lastTextCaret.end).trim()
  ) {
    return { start: window._lastTextCaret.start, end: window._lastTextCaret.end };
  }
  return null;
}

function _getYForTextOffset(ta, offset) {
  const m = measureTextareaMetrics(ta);
  if (!m || !m.lines.length) return 4;
  for (const ln of m.lines) {
    if (offset <= ln.start) return ln.top - ta.scrollTop + m.borderTop;
    if (offset <= ln.end) return ln.bottom - ta.scrollTop + m.borderTop;
  }
  const last = m.lines[m.lines.length - 1];
  return last.bottom - ta.scrollTop + m.borderTop;
}

function _clearWrapPickVisuals() {
  if (!vbMount) return;
  vbMount.querySelectorAll(".wrap-pick-in-range, .wrap-pick-start-before, .wrap-pick-start-after, .wrap-pick-end-before, .wrap-pick-end-after")
    .forEach((el) => el.classList.remove("wrap-pick-in-range", "wrap-pick-start-before", "wrap-pick-start-after", "wrap-pick-end-before", "wrap-pick-end-after"));
  vbMount.querySelectorAll(".ta-drop-overlay").forEach((ov) => { if (ov.childElementCount) ov.innerHTML = ""; });
}

const _wrapPickExpandedCards = new Map(); // blockIdx -> { card, ta, wasFolded, origHeight, origMinHeight }
let _wrapHoverTimer = null;
let _wrapHoverPendingIdx = -1;
let _lastWrapPointer = { target: null, y: 0 };

function _expandTextareaDom(card, ta, blockIdx = -1) {
  const wasFolded = card.classList.contains("vblock-folded");
  const snap = {
    blockIdx,
    card,
    ta,
    wasFolded,
    origHeight: ta.style.height || "",
    origMinHeight: ta.style.minHeight || "",
  };
  if (wasFolded) card.classList.remove("vblock-folded");
  ta.style.height = Math.min(420, Math.max(220, ta.scrollHeight + 18)) + "px";
  ta.style.minHeight = "200px";
  ta.classList.add("ta-hover-expanded");
  _taMetricsCache = null;
  return snap;
}

function _restoreTextareaDom(snap) {
  if (!snap) return;
  const { card, ta, wasFolded, origHeight, origMinHeight } = snap;
  if (card && card.isConnected && wasFolded) card.classList.add("vblock-folded");
  if (ta && ta.isConnected) {
    ta.style.height = origHeight;
    ta.style.minHeight = origMinHeight;
    ta.classList.remove("ta-hover-expanded");
  }
  _taMetricsCache = null;
}

function _getPaletteShortLabel(type, fallback = "積木") {
  const palItem = PALETTE_GROUPS.flatMap((g) => g.items).find((x) => x.type === type);
  const customDef = String(type).startsWith("custom:") ? customBlockDefs.get(String(type).slice(7)) : null;
  const rawTitle = palItem ? palItem.title : (customDef ? customDef.label : fallback);
  return rawTitle.split("（")[0].split(" ")[0];
}

function _findMidParagraphSplit(raw) {
  const mid = Math.floor(raw.length / 2);
  const prevP = raw.lastIndexOf("\n\n", mid);
  const nextP = raw.indexOf("\n\n", mid);
  return prevP > 0 ? prevP : (nextP > 0 ? nextP : raw.length);
}

function _expandTextCardTemporarily(card, ci) {
  if (!card || !card.isConnected || parsedBlocks[ci]?.type !== "text") return;
  if (_wrapPickExpandedCards.has(ci)) return;
  if (_hoverExpanded && _hoverExpanded.blockIdx === ci) {
    _wrapPickExpandedCards.set(ci, _hoverExpanded);
    _hoverExpanded = null;
    return;
  }
  const ta = card.querySelector('textarea[data-vb-k="text"]');
  if (!ta) return;
  const needsGrow = card.classList.contains("vblock-folded") || (ta.scrollHeight > ta.clientHeight + 4 && ta.clientHeight < 400);
  if (!needsGrow) return;
  _wrapPickExpandedCards.set(ci, _expandTextareaDom(card, ta, ci));
}

function _restoreWrapPickExpandedCards() {
  if (_wrapHoverTimer) { clearTimeout(_wrapHoverTimer); _wrapHoverTimer = null; }
  _wrapHoverPendingIdx = -1;
  _wrapPickExpandedCards.forEach(_restoreTextareaDom);
  _wrapPickExpandedCards.clear();
}

function cancelTwoStepWrapPick(silent = false, keepExpand = false) {
  const had = Boolean(_pendingWrapPick);
  _pendingWrapPick = null;
  if (_wrapPickHudEl && _wrapPickHudEl.parentNode) _wrapPickHudEl.parentNode.removeChild(_wrapPickHudEl);
  _wrapPickHudEl = null;
  if (vbMount) vbMount.classList.remove("is-wrap-picking");
  _clearWrapPickVisuals();
  if (!keepExpand) {
    _restoreWrapPickExpandedCards();
    resetTextHoverExpand(true);
  }
  if (had && !silent) toast("已取消包覆區間選取");
}

function _computeWrapAnchorFromPoint(targetEl, clientY) {
  const card = targetEl && targetEl.closest ? targetEl.closest("[data-block-card]") : null;
  if (!card) {
    if (!parsedBlocks.length) return null;
    const firstCard = vbMount.querySelector('[data-block-card="0"]');
    if (firstCard && clientY < firstCard.getBoundingClientRect().top) {
      return { kind: "gap", insertIdx: 0 };
    }
    return { kind: "gap", insertIdx: parsedBlocks.length };
  }
  const ci = Number(card.dataset.blockCard);
  const rect = card.getBoundingClientRect();
  const ratio = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
  if (parsedBlocks[ci]?.type === "text" && !card.classList.contains("vblock-folded")) {
    const ta = card.querySelector('textarea[data-vb-k="text"]');
    if (ta) {
      const taRect = ta.getBoundingClientRect();
      if (clientY >= taRect.top - 4 && clientY <= taRect.bottom + 4) {
        const hit = hitTestTextSplit(ta, clientY);
        if (hit) return { kind: "text", blockIdx: ci, offset: hit.offset };
      }
      return { kind: "gap", insertIdx: clientY < taRect.top ? ci : ci + 1 };
    }
  }
  return { kind: "gap", insertIdx: ratio < 0.5 ? ci : ci + 1 };
}

function _renderWrapPickPreview(hoverAnchor = null) {
  if (!_pendingWrapPick) return;
  _clearWrapPickVisuals();
  const sA = _pendingWrapPick.startAnchor;
  const eA = hoverAnchor || sA;
  let lo = sA, hi = eA;
  if (typeof compareWrapAnchors === "function" && compareWrapAnchors(lo, hi) > 0) { lo = eA; hi = sA; }

  // 1. 標記固定起點線
  if (sA.kind === "text") {
    const sc = vbMount.querySelector(`[data-block-card="${sA.blockIdx}"]`);
    const ta = sc && sc.querySelector('textarea[data-vb-k="text"]');
    const ov = sc && sc.querySelector(".ta-drop-overlay");
    if (ta && ov) {
      const yStart = Math.max(3, Math.min(ta.clientHeight - 3, _getYForTextOffset(ta, sA.offset)));
      ov.innerHTML += `<div class="ta-drop-cut-line is-wrap-start" style="top:${yStart}px;"><span class="ta-drop-cut-pill is-wrap-pill">起點</span></div>`;
    }
  } else {
    const targetCard = vbMount.querySelector(`[data-block-card="${sA.insertIdx}"]`) || vbMount.querySelector(`[data-block-card="${sA.insertIdx - 1}"]`);
    if (targetCard) {
      const isBefore = Number(targetCard.dataset.blockCard) === sA.insertIdx;
      targetCard.classList.add(isBefore ? "wrap-pick-start-before" : "wrap-pick-start-after");
    }
  }

  // 2. 繪製起點到目前指標之間的即時包覆範圍預覽
  if (lo.kind === "text" && hi.kind === "text" && lo.blockIdx === hi.blockIdx) {
    const card = vbMount.querySelector(`[data-block-card="${lo.blockIdx}"]`);
    const ta = card && card.querySelector('textarea[data-vb-k="text"]');
    const ov = card && card.querySelector(".ta-drop-overlay");
    if (ta && ov && hi.offset > lo.offset) {
      const y1 = Math.max(2, Math.min(ta.clientHeight - 2, _getYForTextOffset(ta, lo.offset)));
      const y2 = Math.max(y1 + 14, Math.min(ta.clientHeight - 2, _getYForTextOffset(ta, hi.offset)));
      ov.innerHTML += `<div class="ta-drop-wrap-box" style="top:${y1}px;height:${y2 - y1}px;"><span class="ta-drop-wrap-pill">${esc(_pendingWrapPick.label)}・點擊鎖定終點</span></div>`;
    }
    return;
  }

  const startBlk = lo.kind === "text" ? lo.blockIdx : lo.insertIdx;
  const endBlkExcl = hi.kind === "text" ? hi.blockIdx : hi.insertIdx;
  if (lo.kind === "text") {
    const cLo = vbMount.querySelector(`[data-block-card="${lo.blockIdx}"]`);
    const taLo = cLo && cLo.querySelector('textarea[data-vb-k="text"]');
    const ovLo = cLo && cLo.querySelector(".ta-drop-overlay");
    if (taLo && ovLo) {
      const y1 = Math.max(2, Math.min(taLo.clientHeight - 6, _getYForTextOffset(taLo, lo.offset)));
      const endPill = (hi.kind === "gap" && hi.insertIdx === parsedBlocks.length)
        ? `<span class="ta-drop-wrap-pill">${esc(_pendingWrapPick.label)}・點擊包至結尾</span>`
        : "";
      ovLo.innerHTML += `<div class="ta-drop-wrap-box" style="top:${y1}px;height:${Math.max(12, taLo.clientHeight - y1 - 2)}px;">${endPill}</div>`;
    }
  }
  const midStart = lo.kind === "text" ? lo.blockIdx + 1 : startBlk;
  for (let i = midStart; i < endBlkExcl; i++) {
    const midCard = vbMount.querySelector(`[data-block-card="${i}"]`);
    if (midCard) midCard.classList.add("wrap-pick-in-range");
  }
  if (hi.kind === "text") {
    const cHi = vbMount.querySelector(`[data-block-card="${hi.blockIdx}"]`);
    const taHi = cHi && cHi.querySelector('textarea[data-vb-k="text"]');
    const ovHi = cHi && cHi.querySelector(".ta-drop-overlay");
    if (taHi && ovHi) {
      const y2 = Math.max(16, Math.min(taHi.clientHeight - 2, _getYForTextOffset(taHi, hi.offset)));
      ovHi.innerHTML += `<div class="ta-drop-wrap-box" style="top:2px;height:${Math.max(12, y2 - 2)}px;"><span class="ta-drop-wrap-pill">${esc(_pendingWrapPick.label)}・點擊鎖定終點</span></div>`;
    }
  } else if (hoverAnchor) {
    const eCard = vbMount.querySelector(`[data-block-card="${hoverAnchor.insertIdx}"]`) || vbMount.querySelector(`[data-block-card="${hoverAnchor.insertIdx - 1}"]`);
    if (eCard) {
      const isBefore = Number(eCard.dataset.blockCard) === hoverAnchor.insertIdx;
      eCard.classList.add(isBefore ? "wrap-pick-end-before" : "wrap-pick-end-after");
    }
  }
}

function startTwoStepWrapPick(type, label, startAnchor, fallbackPara = null) {
  cancelTwoStepWrapPick(true, true);
  _pendingWrapPick = { type, label, startAnchor, fallbackPara };
  vbMount.classList.add("is-wrap-picking");

  const hud = document.createElement("div");
  hud.className = "wrap-pick-hud";
  if (startAnchor.kind === "text") {
    const startCard = vbMount.querySelector(`[data-block-card="${startAnchor.blockIdx}"]`);
    if (startCard) _expandTextCardTemporarily(startCard, startAnchor.blockIdx);
  }
  const quickBtn = startAnchor.kind === "text"
    ? '<button type="button" class="btn small" data-wrap-quick="para">僅包此段落</button>'
    : '<button type="button" class="btn small" data-wrap-quick="default">直接插入預設積木</button>';
  hud.innerHTML = `
    <span class="wrap-pick-hud-msg">已鎖定「<strong>${esc(label)}</strong>」起點 — 請點擊欲包覆的結束位置</span>
    <div class="wrap-pick-hud-actions">
      ${quickBtn}
      <button type="button" class="btn small" data-wrap-quick="to_end">包至結尾</button>
      <button type="button" class="btn small danger" data-wrap-quick="cancel">取消 (Esc)</button>
    </div>`;
  vbMount.parentNode.insertBefore(hud, vbMount);
  _wrapPickHudEl = hud;

  hud.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-wrap-quick]");
    if (!btn || !_pendingWrapPick) return;
    const act = btn.dataset.wrapQuick;
    const cur = _pendingWrapPick;
    cancelTwoStepWrapPick(true);
    if (act === "para" && cur.startAnchor.kind === "text") {
      applyTwoStepWrap(cur.type, cur.startAnchor, cur.startAnchor, cur.fallbackPara);
    } else if (act === "to_end") {
      applyTwoStepWrap(cur.type, cur.startAnchor, { kind: "gap", insertIdx: parsedBlocks.length }, cur.fallbackPara);
    } else if (act === "default") {
      const idx = cur.startAnchor.kind === "gap" ? cur.startAnchor.insertIdx : cur.startAnchor.blockIdx;
      insertPaletteTypeAt(cur.type, idx, null);
    }
  });

  _renderWrapPickPreview(startAnchor);
}

function _ensureTaMirror() {
  if (_taMirrorEl && _taMirrorEl.isConnected) return _taMirrorEl;
  _taMirrorEl = document.createElement("div");
  _taMirrorEl.className = "cs-ta-mirror";
  _taMirrorEl.setAttribute("aria-hidden", "true");
  document.body.appendChild(_taMirrorEl);
  return _taMirrorEl;
}

function measureTextareaMetrics(ta) {
  if (!ta) return null;
  const val = String(ta.value || "");
  const w = ta.clientWidth;
  if (_taMetricsCache && _taMetricsCache.ta === ta && _taMetricsCache.width === w && _taMetricsCache.value === val) {
    return _taMetricsCache;
  }
  const mirror = _ensureTaMirror();
  const cs = window.getComputedStyle(ta);
  mirror.style.width = w + "px";
  mirror.style.fontFamily = cs.fontFamily;
  mirror.style.fontSize = cs.fontSize;
  mirror.style.fontWeight = cs.fontWeight;
  mirror.style.fontStyle = cs.fontStyle;
  mirror.style.lineHeight = cs.lineHeight;
  mirror.style.letterSpacing = cs.letterSpacing;
  mirror.style.wordSpacing = cs.wordSpacing;
  mirror.style.tabSize = cs.tabSize || "2";
  mirror.style.paddingTop = cs.paddingTop;
  mirror.style.paddingRight = cs.paddingRight;
  mirror.style.paddingBottom = cs.paddingBottom;
  mirror.style.paddingLeft = cs.paddingLeft;
  mirror.style.textIndent = cs.textIndent;

  const rawLines = val.split("\n");
  const frag = document.createDocumentFragment();
  const meta = [];
  let offset = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const lineStr = rawLines[i];
    const start = offset;
    const end = offset + lineStr.length;
    const div = document.createElement("div");
    div.className = "cs-mirror-line";
    div.textContent = lineStr || "\u200b";
    frag.appendChild(div);
    meta.push({ start, end, isEmpty: !lineStr.trim() });
    offset = end + 1;
  }
  mirror.innerHTML = "";
  mirror.appendChild(frag);

  const kids = mirror.children;
  const lines = [];
  for (let i = 0; i < kids.length; i++) {
    const top = kids[i].offsetTop;
    const h = kids[i].offsetHeight;
    lines.push({ ...meta[i], top, bottom: top + h });
  }

  const paragraphs = [];
  let curPara = null;
  for (const ln of lines) {
    if (!ln.isEmpty) {
      if (!curPara) curPara = { start: ln.start, end: ln.end, top: ln.top, bottom: ln.bottom };
      else { curPara.end = ln.end; curPara.bottom = ln.bottom; }
    } else if (curPara) {
      paragraphs.push(curPara);
      curPara = null;
    }
  }
  if (curPara) paragraphs.push(curPara);

  const borderTop = parseFloat(cs.borderTopWidth) || 0;
  _taMetricsCache = { ta, width: w, value: val, lines, paragraphs, borderTop };
  return _taMetricsCache;
}

function hitTestTextSplit(ta, clientY) {
  const m = measureTextareaMetrics(ta);
  if (!m || !m.lines.length) return null;
  const rect = ta.getBoundingClientRect();
  const relY = clientY - rect.top - m.borderTop + ta.scrollTop;
  const cands = [{ y: m.lines[0].top, offset: 0, edge: "top" }];
  for (let k = 0; k < m.lines.length - 1; k++) {
    const ln = m.lines[k];
    if (ln.isEmpty && k > 0 && !m.lines[k - 1].isEmpty) {
      cands.push({ y: (ln.top + ln.bottom) / 2, offset: ln.start, edge: "mid" });
    } else {
      cands.push({ y: ln.bottom, offset: ln.end, edge: "mid" });
    }
  }
  const last = m.lines[m.lines.length - 1];
  cands.push({ y: last.bottom, offset: m.value.length, edge: "bottom" });

  let best = cands[0], bestDist = Math.abs(cands[0].y - relY);
  for (let i = 1; i < cands.length; i++) {
    const d = Math.abs(cands[i].y - relY);
    if (d < bestDist) { best = cands[i]; bestDist = d; }
  }
  return {
    mode: "split",
    offset: best.offset,
    yInTa: best.y - ta.scrollTop + m.borderTop,
    edge: best.edge,
  };
}

function hitTestTextWrap(ta, blockIdx, clientY) {
  const m = measureTextareaMetrics(ta);
  if (!m || !m.lines.length) return null;
  const sel = _getTextareaSelectionRange(ta, blockIdx);
  if (sel) {
    const selS = sel.start, selE = sel.end;
    let top = Infinity, bottom = -Infinity;
    for (const ln of m.lines) {
      if (ln.end >= selS && ln.start <= selE) {
        if (ln.top < top) top = ln.top;
        if (ln.bottom > bottom) bottom = ln.bottom;
      }
    }
    if (top < bottom) {
      return {
        mode: "wrap",
        start: selS,
        end: selE,
        top: top - ta.scrollTop + m.borderTop,
        bottom: bottom - ta.scrollTop + m.borderTop,
        isSelection: true,
      };
    }
  }
  if (!m.paragraphs.length) return null;
  const rect = ta.getBoundingClientRect();
  const relY = clientY - rect.top - m.borderTop + ta.scrollTop;
  let best = m.paragraphs[0], bestDist = Infinity;
  for (const p of m.paragraphs) {
    const d = relY < p.top ? (p.top - relY) : (relY > p.bottom ? (relY - p.bottom) : 0);
    if (d < bestDist) { best = p; bestDist = d; if (d === 0) break; }
  }
  return {
    mode: "wrap",
    start: best.start,
    end: best.end,
    top: best.top - ta.scrollTop + m.borderTop,
    bottom: best.bottom - ta.scrollTop + m.borderTop,
    isSelection: false,
  };
}

function resetTextHoverExpand(restoreDom = true) {
  if (_hoverExpandTimer) { clearTimeout(_hoverExpandTimer); _hoverExpandTimer = null; }
  _hoverPendingIdx = -1;
  _lastTextDropHit = null;
  if (restoreDom && _hoverExpanded) _restoreTextareaDom(_hoverExpanded);
  _hoverExpanded = null;
}

function _getActiveTextDropContext(isPalette, isBlockMove, targetCi) {
  if (parsedBlocks[targetCi]?.type !== "text") return null;
  if (isPalette && dragState && dragState.kind === "palette") {
    const mode = typeof getPaletteDropMode === "function" ? getPaletteDropMode(dragState.type) : "split";
    if (mode === "none") return null;
    return { mode, label: _getPaletteShortLabel(dragState.type, "積木") };
  }
  if (isBlockMove && dragState.from !== targetCi && typeof isStandaloneSplittableBlock === "function" && isStandaloneSplittableBlock(parsedBlocks[dragState.from])) {
    const lbl = BLOCK_META[parsedBlocks[dragState.from]?.type]?.[0]?.split(" ")[0] || "積木";
    return { mode: "split", label: lbl };
  }
  return null;
}

function _renderTextDropVisual(card, ci, clientY, ctx) {
  clearDropIndicators();
  const rect = card.getBoundingClientRect();
  const ratio = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
  const isFolded = card.classList.contains("vblock-folded");
  const ta = card.querySelector('textarea[data-vb-k="text"]');
  const ov = card.querySelector(".ta-drop-overlay");

  if (isFolded || !ta) {
    if (ratio < 0.2) { card.classList.add("drop-before"); _lastTextDropHit = null; return false; }
    if (ratio > 0.8) { card.classList.add("drop-after"); _lastTextDropHit = null; return false; }
    card.classList.add(ctx.mode === "wrap" ? "drop-wrap" : "drop-split");
    card.setAttribute("data-drop-hint", ctx.mode === "wrap" ? `懸停展開並以「${ctx.label}」包覆段落` : "懸停展開並精準定位插入處");
    _lastTextDropHit = { blockIdx: ci, mode: ctx.mode, foldedFallback: true };
    return true;
  }

  const taRect = ta.getBoundingClientRect();
  if (clientY < taRect.top - 4) {
    card.classList.add("drop-before");
    _lastTextDropHit = null;
    return false;
  }
  if (clientY > taRect.bottom + 4) {
    card.classList.add("drop-after");
    _lastTextDropHit = null;
    return false;
  }

  if (ctx.mode === "wrap") {
    const sel = _getTextareaSelectionRange(ta, ci);
    if (sel) {
      const hit = hitTestTextWrap(ta, ci, clientY);
      if (hit && hit.isSelection) {
        _lastTextDropHit = { blockIdx: ci, ...hit };
        if (ov) {
          const topPx = Math.max(2, Math.min(ta.clientHeight - 20, hit.top));
          const botPx = Math.max(topPx + 18, Math.min(ta.clientHeight - 2, hit.bottom));
          ov.innerHTML = `<div class="ta-drop-wrap-box" style="top:${topPx}px;height:${botPx - topPx}px;"><span class="ta-drop-wrap-pill">${esc(ctx.label)}・直接包覆已選取文字</span></div>`;
        }
        return true;
      }
    }
    const splitHit = hitTestTextSplit(ta, clientY);
    const paraHit = hitTestTextWrap(ta, ci, clientY);
    if (!splitHit) {
      card.classList.add(ratio < 0.5 ? "drop-before" : "drop-after");
      _lastTextDropHit = null;
      return false;
    }
    _lastTextDropHit = {
      blockIdx: ci,
      mode: "wrap_start",
      offset: splitHit.offset,
      yInTa: splitHit.yInTa,
      label: ctx.label,
      fallbackPara: paraHit ? { start: paraHit.start, end: paraHit.end } : null,
    };
    if (ov) {
      const yPx = Math.max(3, Math.min(ta.clientHeight - 3, splitHit.yInTa));
      ov.innerHTML = `<div class="ta-drop-cut-line is-wrap-start" style="top:${yPx}px;"><span class="ta-drop-cut-pill is-wrap-pill">${esc(ctx.label)}・放開鎖定起點</span></div>`;
    }
    return true;
  }

  const hit = hitTestTextSplit(ta, clientY);
  if (!hit) {
    card.classList.add(ratio < 0.5 ? "drop-before" : "drop-after");
    _lastTextDropHit = null;
    return false;
  }
  _lastTextDropHit = { blockIdx: ci, ...hit };
  if (ov) {
    const yPx = Math.max(3, Math.min(ta.clientHeight - 3, hit.yInTa));
    const pillTxt = hit.edge === "top" ? "插入於此處（區塊最前）" : (hit.edge === "bottom" ? "插入於此處（區塊最後）" : "於此行分割並插入");
    ov.innerHTML = `<div class="ta-drop-cut-line" style="top:${yPx}px;"><span class="ta-drop-cut-pill">${esc(pillTxt)}</span></div>`;
  }
  return true;
}

function scheduleTextHoverExpand(card, ci, ctx) {
  if (_hoverExpanded && _hoverExpanded.blockIdx !== ci) {
    resetTextHoverExpand(true);
  }
  if (_hoverExpanded && _hoverExpanded.blockIdx === ci) return;
  const isFolded = card.classList.contains("vblock-folded");
  const ta = card.querySelector('textarea[data-vb-k="text"]');
  const needsGrow = isFolded || (ta && ta.scrollHeight > ta.clientHeight + 4 && ta.clientHeight < 400);
  if (!needsGrow) return;
  if (_hoverPendingIdx === ci && _hoverExpandTimer) return;
  if (_hoverExpandTimer) { clearTimeout(_hoverExpandTimer); _hoverExpandTimer = null; }
  _hoverPendingIdx = ci;
  _hoverExpandTimer = setTimeout(() => {
    _hoverExpandTimer = null;
    _hoverPendingIdx = -1;
    if (!dragState || !card.isConnected) return;
    const curTa = card.querySelector('textarea[data-vb-k="text"]');
    if (!curTa) return;
    _hoverExpanded = _expandTextareaDom(card, curTa, ci);
    _renderTextDropVisual(card, ci, _lastDragPointerY, ctx);
  }, 300);
}

if (typeof window.azuBindPointerDrag === "function") {
  window.azuBindPointerDrag(vbMount, {
    ignoreSelector: "input, textarea, select, option, button, a",
    onStart: (downEv) => {
      const galRow = downEv.target.closest("[data-gal-drag]");
      if (galRow) {
        const [bi, gi] = galRow.dataset.galDrag.split(":").map(Number);
        const shift = _collectGalShiftSession(galRow, bi, gi);
        dragState = { kind: "gal", blockIdx: bi, from: gi, label: `圖庫項目 #${gi + 1}`, shift };
        return dragState;
      }
      const head = downEv.target.closest("[data-block-head]");
      if (head) {
        const idx = Number(head.dataset.blockHead);
        const card = _resolveBlockCardEl(head);
        const blk = parsedBlocks[idx];
        const lbl = blk ? `${BLOCK_META[blk.type]?.[0] || blk.type} #${idx + 1}` : `積木 #${idx + 1}`;
        const shift = _collectBlockShiftSession(head, card, lbl);
        if (!shift && card) card.classList.add("dragging-card");
        dragState = { kind: "block", from: idx, label: lbl, shift };
        return dragState;
      }
      return false;
    },
    onMove: (x, y, hitEl, session) => {
      _lastDragPointerY = y;
      const fmtPreview = (prefix) => (tIdx, fIdx, tItem) => {
        if (tIdx === fIdx) return `原位 · ${prefix} #${session.from + 1}`;
        const num = tIdx > fIdx ? tItem.endIdx + 1 : tItem.startIdx + 1;
        return `移至此處 · ${prefix} #${num}`;
      };
      if (session.kind === "gal") {
        clearDropIndicators();
        if (session.shift) window.csLiveShift.update(session.shift, y, fmtPreview("圖庫"));
        return;
      }
      const card = _resolveBlockCardEl(hitEl);
      if (card) {
        const ci = Number(card.dataset.blockCard ?? card.dataset.blockHead);
        const textCtx = _getActiveTextDropContext(false, true, ci);
        if (textCtx) {
          const insideTarget = _renderTextDropVisual(card, ci, y, textCtx);
          if (insideTarget) {
            window.csLiveShift?.pause(session.shift);
            scheduleTextHoverExpand(card, ci, textCtx);
            return;
          } else if (_hoverPendingIdx === ci && _hoverExpandTimer) {
            clearTimeout(_hoverExpandTimer);
            _hoverExpandTimer = null;
            _hoverPendingIdx = -1;
          }
        }
        if (_hoverExpanded && _hoverExpanded.blockIdx !== ci) resetTextHoverExpand(true);
        if (_hoverExpandTimer) { clearTimeout(_hoverExpandTimer); _hoverExpandTimer = null; _hoverPendingIdx = -1; }
        clearDropIndicators();
        _lastTextDropHit = null;
        if (session.shift && session.shift.container.contains(hitEl || card)) {
          window.csLiveShift.update(session.shift, y, fmtPreview("積木"));
        } else {
          window.csLiveShift?.pause(session.shift);
          applyVerticalDropIndicator(card, y);
        }
      } else if (session.shift) {
        const cRect = session.shift.container.getBoundingClientRect();
        if (x >= cRect.left - 24 && x <= cRect.right + 24 && y >= cRect.top - 24 && y <= cRect.bottom + 24) {
          clearDropIndicators();
          _lastTextDropHit = null;
          window.csLiveShift.update(session.shift, y, fmtPreview("積木"));
          return;
        }
        resetTextHoverExpand(true);
        window.csLiveShift.pause(session.shift);
        clearDropIndicators();
      } else {
        resetTextHoverExpand(true);
        clearDropIndicators();
      }
    },
    onDrop: (x, y, hitEl, session) => {
      const hitSnap = _lastTextDropHit ? { ..._lastTextDropHit } : null;
      const sh = session.shift;
      const usedShift = Boolean(sh && sh.active);
      const fromItemIdx = sh ? sh.fromIdx : -1;
      const targetItemIdx = sh ? sh.targetIdx : -1;
      const targetItem = (sh && targetItemIdx >= 0) ? sh.items[targetItemIdx] : null;
      dragState = null;
      window.csLiveShift?.clear(sh);
      clearDropIndicators();
      if (session.kind === "gal") {
        resetTextHoverExpand(true);
        if (usedShift && targetItem && targetItemIdx !== fromItemIdx) {
          const items = parsedBlocks[session.blockIdx].items;
          const [moved] = items.splice(session.from, 1);
          items.splice(targetItem.startIdx, 0, moved);
          syncFromVisualBlocks(session.blockIdx, `已調整圖庫順序 #${session.blockIdx + 1}`, true);
        }
        return;
      }
      if (hitSnap && hitSnap.mode === "split" && parsedBlocks[hitSnap.blockIdx]?.type === "text" && hitSnap.blockIdx !== session.from) {
        let splitOffset = hitSnap.offset;
        if (hitSnap.foldedFallback) splitOffset = _findMidParagraphSplit(String(parsedBlocks[hitSnap.blockIdx].text || ""));
        resetTextHoverExpand(false);
        moveBlockSplittingText(session.from, hitSnap.blockIdx, splitOffset);
        return;
      }
      if (usedShift && targetItem && targetItemIdx !== fromItemIdx) {
        resetTextHoverExpand(true);
        let target = targetItemIdx > fromItemIdx ? targetItem.endIdx + 1 : targetItem.startIdx;
        const [moved] = parsedBlocks.splice(session.from, 1);
        if (session.from < target) target--;
        parsedBlocks.splice(target, 0, moved);
        syncFromVisualBlocks(target, `已拖曳移動：${BLOCK_META[moved.type]?.[0] || "積木"} → #${target + 1}`, true);
        return;
      }
      const card = _resolveBlockCardEl(hitEl);
      if (!card) { resetTextHoverExpand(true); return; }
      const toIdx = Number(card.dataset.blockCard ?? card.dataset.blockHead);
      if (toIdx === session.from) { resetTextHoverExpand(true); return; }
      resetTextHoverExpand(true);
      const rect = card.getBoundingClientRect();
      const after = (y - rect.top) >= rect.height / 2;
      const [moved] = parsedBlocks.splice(session.from, 1);
      let target = toIdx + (after ? 1 : 0);
      if (session.from < target) target--;
      parsedBlocks.splice(target, 0, moved);
      syncFromVisualBlocks(target, `已拖曳移動：${BLOCK_META[moved.type]?.[0] || "積木"} → #${target + 1}`, true);
    },
    onCancel: (session) => {
      dragState = null;
      resetTextHoverExpand(true);
      window.csLiveShift?.clear(session?.shift);
      clearDropIndicators();
    },
  });
}

vbMount.addEventListener("dragleave", (e) => {
  if (!e.relatedTarget || !vbMount.contains(e.relatedTarget)) {
    resetTextHoverExpand(true);
    clearDropIndicators();
  }
});

vbMount.addEventListener("dragover", (e) => {
  const types = Array.from(e.dataTransfer.types || []);
  const isPalette = types.includes("text/azu-block-type");
  if (!isPalette) return;
  e.preventDefault();
  _lastDragPointerY = e.clientY;

  const card = e.target.closest("[data-block-card]");
  if (card) {
    const ci = Number(card.dataset.blockCard);
    const textCtx = _getActiveTextDropContext(true, false, ci);
    if (textCtx) {
      const insideTarget = _renderTextDropVisual(card, ci, e.clientY, textCtx);
      if (insideTarget) {
        scheduleTextHoverExpand(card, ci, textCtx);
      } else {
        if (_hoverPendingIdx === ci && _hoverExpandTimer) { clearTimeout(_hoverExpandTimer); _hoverExpandTimer = null; _hoverPendingIdx = -1; }
      }
      return;
    }
    if (_hoverExpanded && _hoverExpanded.blockIdx !== ci) resetTextHoverExpand(true);
    if (_hoverExpandTimer) { clearTimeout(_hoverExpandTimer); _hoverExpandTimer = null; _hoverPendingIdx = -1; }
    clearDropIndicators();
    _lastTextDropHit = null;
    applyVerticalDropIndicator(card, e.clientY);
  } else {
    resetTextHoverExpand(true);
    clearDropIndicators();
    if (isPalette) vbMount.classList.add("drag-over-empty");
  }
});

vbMount.addEventListener("drop", (e) => {
  const paletteType = e.dataTransfer.getData("text/azu-block-type");
  const hitSnap = _lastTextDropHit ? { ..._lastTextDropHit } : null;
  dragState = null;
  clearDropIndicators();

  if (paletteType) {
    e.preventDefault();
    const card = e.target.closest("[data-block-card]");
    const dropMode = typeof getPaletteDropMode === "function" ? getPaletteDropMode(paletteType) : "split";
    const shortLbl = _getPaletteShortLabel(paletteType, "包覆積木");
    let idx = parsedBlocks.length;
    let splitTarget = null;
    if (card) {
      const ci = Number(card.dataset.blockCard);
      if (dropMode !== "none" && parsedBlocks[ci]?.type === "text" && hitSnap && hitSnap.blockIdx === ci) {
        const raw = String(parsedBlocks[ci].text || "");
        if (hitSnap.mode === "wrap_start") {
          // 兩段式包覆：保持展開狀態並鎖定起點，等待下一次點擊決定終點
          startTwoStepWrapPick(
            paletteType,
            hitSnap.label || shortLbl,
            { kind: "text", blockIdx: ci, offset: hitSnap.offset },
            hitSnap.fallbackPara,
          );
          return;
        }
        if (hitSnap.foldedFallback) {
          if (dropMode === "wrap" && raw.trim()) {
            const firstBreak = raw.indexOf("\n\n");
            splitTarget = { blockIdx: ci, start: 0, end: firstBreak > 0 ? firstBreak : raw.length, wrap: true };
          } else {
            const pos = _findMidParagraphSplit(raw);
            splitTarget = { blockIdx: ci, start: pos, end: pos, wrap: false };
          }
        } else if (hitSnap.mode === "wrap") {
          splitTarget = { blockIdx: ci, start: hitSnap.start, end: hitSnap.end, wrap: true };
        } else if (hitSnap.mode === "split") {
          splitTarget = { blockIdx: ci, start: hitSnap.offset, end: hitSnap.offset, wrap: false };
        }
      } else {
        const rect = card.getBoundingClientRect();
        const ratio = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
        idx = ratio < 0.5 ? ci : ci + 1;
        if (dropMode === "wrap" && parsedBlocks.length > 0) {
          resetTextHoverExpand(true);
          startTwoStepWrapPick(paletteType, shortLbl, { kind: "gap", insertIdx: idx }, null);
          return;
        }
      }
    }
    resetTextHoverExpand(!splitTarget);
    insertPaletteTypeAt(paletteType, idx, splitTarget);
    return;
  }

  resetTextHoverExpand(true);
});


vbMount.addEventListener("mousemove", (e) => {
  if (!_pendingWrapPick) return;
  _lastWrapPointer = { target: e.target, y: e.clientY };
  const hoverCard = e.target.closest ? e.target.closest("[data-block-card]") : null;
  if (hoverCard) {
    const ci = Number(hoverCard.dataset.blockCard);
    if (parsedBlocks[ci]?.type === "text" && !_wrapPickExpandedCards.has(ci)) {
      if (_wrapHoverPendingIdx !== ci) {
        if (_wrapHoverTimer) clearTimeout(_wrapHoverTimer);
        _wrapHoverPendingIdx = ci;
        _wrapHoverTimer = setTimeout(() => {
          _wrapHoverTimer = null;
          _wrapHoverPendingIdx = -1;
          if (!_pendingWrapPick || !hoverCard.isConnected) return;
          _expandTextCardTemporarily(hoverCard, ci);
          const refreshed = _computeWrapAnchorFromPoint(_lastWrapPointer.target, _lastWrapPointer.y);
          if (refreshed) _renderWrapPickPreview(refreshed);
        }, 280);
      }
    } else if (_wrapHoverPendingIdx !== -1 && _wrapHoverPendingIdx !== ci) {
      if (_wrapHoverTimer) { clearTimeout(_wrapHoverTimer); _wrapHoverTimer = null; }
      _wrapHoverPendingIdx = -1;
    }
  }
  const anchor = _computeWrapAnchorFromPoint(e.target, e.clientY);
  if (anchor) _renderWrapPickPreview(anchor);
});

/* Sync sticky --ed-tabs-h, --zone-head-h, per-block --this-vb-head-h & --this-inline-bar-h offsets dynamically */
function _autoSizeBlockTa(ta) {
  if (!ta) return;
  const isExp = ta.classList.contains("ta-expanded");
  if (!isExp && ta.dataset.manualH === "1") return;
  const prevScroll = ta.scrollTop;
  ta.style.height = "0px";
  const sh = ta.scrollHeight;
  const targetH = isExp ? Math.max(160, sh + 8) : Math.min(180, Math.max(36, sh + 2));
  ta.style.height = targetH + "px";
  ta.dataset.autoH = String(targetH);
  if (prevScroll) ta.scrollTop = prevScroll;
  if (isExp) {
    const bi = Number(ta.dataset.vbI);
    if (Number.isInteger(bi) && parsedBlocks[bi]) {
      parsedBlocks[bi]._taHeight = targetH;
      const st = textBlockUiState.get(bi);
      if (st) st.height = targetH;
    }
  }
}
function _syncStickyBarOffsets() {
  const colMain = document.querySelector(".col-main");
  const edTabs = document.querySelector(".cs-editor-tabs");
  const edTabsH = (edTabs && edTabs.offsetParent !== null && getComputedStyle(edTabs).position === "sticky")
    ? Math.floor(edTabs.getBoundingClientRect().height)
    : 0;
  if (colMain) {
    colMain.style.setProperty("--ed-tabs-h", `${edTabsH}px`);
    colMain.style.setProperty("--azu-sticky-top", `${edTabsH}px`);
  }

  document.querySelectorAll(".zone-card").forEach((z) => {
    const zHead = z.querySelector(":scope > .zone-head");
    if (zHead && z.offsetParent !== null) {
      const isStickyHead = getComputedStyle(zHead).position === "sticky";
      const zh = isStickyHead ? Math.floor(zHead.getBoundingClientRect().height) : 0;
      z.style.setProperty("--zone-head-h", `${zh}px`);
      z.style.setProperty("--azu-sticky-top", `${edTabsH + zh}px`);
    }
  });

  if (!vbMount || vbMount.offsetParent === null) return;
  vbMount.querySelectorAll(".vblock").forEach((card) => {
    if (card.classList.contains("vblock-tb-collapsed") || card.classList.contains("vblock-folded")) {
      card.style.setProperty("--this-inline-bar-h", "0px");
      return;
    }
    const barEl = card.querySelector(":scope > .inline-bar-grouped");
    const bh = barEl ? Math.ceil(barEl.getBoundingClientRect().height) : 0;
    card.style.setProperty("--this-inline-bar-h", `${bh}px`);
  });
}
window.csSyncStickyOffsets = _syncStickyBarOffsets;
(function initStickyZoneHeadOffset() {
  const colMain = document.querySelector(".col-main");
  const tabs = document.getElementById("editorZoneTabs");
  _syncStickyBarOffsets();
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(_syncStickyBarOffsets);
    if (colMain) ro.observe(colMain);
    if (tabs) ro.observe(tabs);
    document.querySelectorAll(".zone-card > .zone-head").forEach((h) => ro.observe(h));
  }
  window.addEventListener("resize", _syncStickyBarOffsets);
})();

vbMount.addEventListener("mousedown", (e) => {
  if (!_pendingWrapPick) return;
  if (e.button !== 0) return;
  const anchor = _computeWrapAnchorFromPoint(e.target, e.clientY);
  if (!anchor) return;
  e.preventDefault();
  e.stopPropagation();
  const cur = _pendingWrapPick;
  cancelTwoStepWrapPick(true);
  applyTwoStepWrap(cur.type, cur.startAnchor, anchor, cur.fallbackPara);
}, true);

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && _pendingWrapPick) {
    e.preventDefault();
    cancelTwoStepWrapPick(false);
  }
});

function _recordTextCaret(ev) {
  const ta = ev.target;
  if (!ta || ta.tagName !== "TEXTAREA" || ta.dataset.vbK !== "text") return;
  const bi = Number(ta.dataset.vbI);
  if (!Number.isInteger(bi)) return;
  window._lastTextCaret = {
    blockIdx: bi,
    start: ta.selectionStart ?? ta.value.length,
    end: ta.selectionEnd ?? ta.value.length,
  };
}
["keyup", "mouseup", "select", "input", "focusin"].forEach((evName) => {
  vbMount.addEventListener(evName, _recordTextCaret);
});

/* ---- Visual Block Editing + Automatic Re-Parse ---- */
function syncRowThumbnail(el, srcVal) {
  const row = el && el.closest ? el.closest(".gal-row") : null;
  const img = row && row.querySelector(".gal-thumb");
  if (img) img.src = resolveMediaPreviewSrc(srcVal);
}

function scrollCardIntoViewSmart(card, alignTop = false) {
  const mainCol = document.querySelector(".col-main");
  if (!card || !mainCol) return;
  let targetEl = card;
  if (card.hasAttribute && card.hasAttribute("data-wrap-start")) {
    const grp = card.closest(".vblock-group");
    if (grp) targetEl = grp;
  }
  if (typeof window.azuScrollIntoViewSticky === "function") {
    window.azuScrollIntoViewSticky(targetEl, {
      container: mainCol,
      align: alignTop ? "top" : "nearest",
      extraGap: 12,
      behavior: "smooth",
    });
    return;
  }
  const cRect = targetEl.getBoundingClientRect();
  const mRect = mainCol.getBoundingClientRect();
  const relTop = cRect.top - mRect.top + mainCol.scrollTop;
  mainCol.scrollTo({ top: Math.max(0, relTop - 12), behavior: "smooth" });
}

function syncSelectedBlockDom() {
  vbMount.querySelectorAll("[data-block-card]").forEach((el) => {
    const bi = Number(el.dataset.blockCard);
    el.classList.toggle("selected-block", bi === selectedBlockIdx);
    el.classList.toggle("vblock-multi-selected", multiSelectedBlocks.has(bi));
  });
  vbMount.querySelectorAll("[data-wrap-head-for]").forEach((el) => {
    const bi = Number(el.dataset.wrapHeadFor);
    el.classList.toggle("selected-block", bi === selectedBlockIdx);
    el.classList.toggle("vblock-multi-selected", multiSelectedBlocks.has(bi));
  });
}
function selectVisualBlock(idx, scrollToCard = true, jumpPreview = true, allowToggleDeselect = false, alignTop = false) {
  if (idx < 0 || idx >= parsedBlocks.length) return;
  if (allowToggleDeselect && selectedBlockIdx === idx) {
    selectedBlockIdx = -1;
    syncSelectedBlockDom();
    return;
  }
  let needRerender = alignTop && foldedBlockIndices.has(idx);
  if (needRerender) foldedBlockIndices.delete(idx);
  if (typeof collapsedWrapGroups !== "undefined" && collapsedWrapGroups.size) {
    const { enclosingStartsByIdx } = computePairedWrapRanges(parsedBlocks);
    const enc = enclosingStartsByIdx.get(idx) || [];
    enc.forEach((sIdx) => {
      if (collapsedWrapGroups.has(sIdx)) {
        collapsedWrapGroups.delete(sIdx);
        needRerender = true;
      }
    });
  }
  if (selectedBlockIdx !== idx) {
    selectedBlockIdx = idx;
    if (!needRerender) syncSelectedBlockDom();
  }
  if (needRerender) renderVisualBlocks();
  if (typeof _syncStickyBarOffsets === "function") _syncStickyBarOffsets();
  const card = vbMount.querySelector(`[data-block-card="${idx}"]`);
  if (scrollToCard && card) scrollCardIntoViewSmart(card, alignTop);
  if (jumpPreview && previewReady) {
    const frame = $("previewFrame");
    const lbl = BLOCK_META[parsedBlocks[idx]?.type]?.[0] || "積木";
    if (frame && frame.contentWindow) {
      frame.contentWindow.postMessage({ type: "scroll-to-block", blockIdx: idx, label: `定位：${lbl} #${idx + 1}` }, window.location.origin);
    }
  }
}

function handleVisualBlockEdit(el, reparseUi = false) {
  const idx = Number(el.dataset.vbI);
  if (Number.isNaN(idx) || !parsedBlocks[idx]) return;
  selectedBlockIdx = idx;
  const label = BLOCK_META[parsedBlocks[idx].type]?.[0] || "積木";
  if (el.dataset.vbgK) {
    const gi = Number(el.dataset.vbgI);
    parsedBlocks[idx].items[gi][el.dataset.vbgK] = el.value;
    if (el.dataset.vbgK === "src") syncRowThumbnail(el, el.value);
    syncFromVisualBlocks(idx, `已更新：${label} #${idx + 1}`, reparseUi);
  } else if (el.dataset.vbK) {
    parsedBlocks[idx][el.dataset.vbK] = el.type === "checkbox" ? el.checked : el.value;
    if (el.dataset.vbK === "src") syncRowThumbnail(el, el.value);
    syncFromVisualBlocks(idx, `已更新：${label} #${idx + 1}`, reparseUi);
  }
}
vbMount.addEventListener("input", (e) => {
  if (e.target.tagName !== "SELECT") {
    handleVisualBlockEdit(e.target, false);
    if (e.target.tagName === "TEXTAREA") {
      if (e.target.dataset.vbK === "text") syncVisualTextSyntax(e.target);
      _autoSizeBlockTa(e.target);
    }
  }
});
vbMount.addEventListener("scroll", (e) => {
  const ta = e.target;
  if (ta && ta.tagName === "TEXTAREA" && ta.dataset.vbK === "text") {
    const bd = ta.closest(".ta-drop-host")?.querySelector(".cs-vb-hl-backdrop");
    if (bd) { bd.scrollTop = ta.scrollTop; bd.scrollLeft = ta.scrollLeft; }
  }
}, true);
vbMount.addEventListener("change", (e) => {
  // 僅針對 SELECT / checkbox 重新同步，避免文字區塊 blur 時重建 DOM 導致輸入框縮回或跳走！
  if (e.target.tagName === "SELECT" || e.target.type === "checkbox") {
    handleVisualBlockEdit(e.target, true);
  }
});
vbMount.addEventListener("mouseup", (e) => {
  if (e.target.tagName === "TEXTAREA" && e.target.dataset.vbI !== undefined) {
    const bi = Number(e.target.dataset.vbI);
    const autoH = Number(e.target.dataset.autoH || 0);
    if (parsedBlocks[bi] && e.target.offsetHeight > 0 && (!autoH || Math.abs(e.target.offsetHeight - autoH) > 4)) {
      e.target.dataset.manualH = "1";
      parsedBlocks[bi]._taHeight = e.target.offsetHeight;
      const prev = textBlockUiState.get(bi) || {};
      textBlockUiState.set(bi, { ...prev, height: e.target.offsetHeight });
    }
  }
});
vbMount.addEventListener("mousedown", (e) => {
  if (e.target.closest("[data-inline-ti]")) {
    e.preventDefault();
  }
});
vbMount.addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn) {
    const card = e.target.closest("[data-block-card]");
    const wrapHead = !card ? e.target.closest("[data-wrap-head-for]") : null;
    const hitIdx = card ? Number(card.dataset.blockCard) : (wrapHead ? Number(wrapHead.dataset.wrapHeadFor) : NaN);
    if (!Number.isNaN(hitIdx) && !["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) {
      if (e.ctrlKey || e.metaKey) {
        if (multiSelectedBlocks.size === 0 && selectedBlockIdx >= 0 && selectedBlockIdx !== hitIdx) {
          multiSelectedBlocks.add(selectedBlockIdx);
        }
        if (multiSelectedBlocks.has(hitIdx)) multiSelectedBlocks.delete(hitIdx);
        else multiSelectedBlocks.add(hitIdx);
        selectedBlockIdx = hitIdx;
        renderVisualBlocks();
        return;
      }
      if (e.shiftKey) {
        const anchorIdx = selectedBlockIdx >= 0 ? selectedBlockIdx : hitIdx;
        const lo = Math.min(anchorIdx, hitIdx);
        const hi = Math.max(anchorIdx, hitIdx);
        for (let k = lo; k <= hi; k++) multiSelectedBlocks.add(k);
        selectedBlockIdx = hitIdx;
        renderVisualBlocks();
        return;
      }
      if (multiSelectedBlocks.size) {
        multiSelectedBlocks.clear();
        renderVisualBlocks();
      }
      selectVisualBlock(hitIdx, true, true, true);
    }
    return;
  }
  if (btn.dataset.vbGroupFold !== undefined) {
    const gi = Number(btn.dataset.vbGroupFold);
    if (typeof collapsedWrapGroups !== "undefined" && !Number.isNaN(gi)) {
      if (collapsedWrapGroups.has(gi)) collapsedWrapGroups.delete(gi);
      else collapsedWrapGroups.add(gi);
      renderVisualBlocks();
    }
    return;
  }
  if (btn.dataset.synJump) {
    const [bi, st, en] = btn.dataset.synJump.split(":").map(Number);
    const card = vbMount.querySelector(`[data-block-card="${bi}"]`);
    const ta = card ? card.querySelector('textarea[data-vb-k="text"]') : null;
    if (ta && !Number.isNaN(st) && !Number.isNaN(en)) {
      try { ta.focus({ preventScroll: true }); } catch { ta.focus(); }
      ta.setSelectionRange(st, en);
      const beforeLines = ta.value.slice(0, st).split("\n").length - 1;
      const lh = parseFloat(getComputedStyle(ta).lineHeight) || 19;
      ta.scrollTop = Math.max(0, beforeLines * lh - ta.clientHeight / 3);
      const bd = ta.closest(".ta-drop-host")?.querySelector(".cs-vb-hl-backdrop");
      if (bd) { bd.scrollTop = ta.scrollTop; bd.scrollLeft = ta.scrollLeft; }
    }
    return;
  }
  if (btn.dataset.vbMergePrev !== undefined) {
    mergeTextBlockWithPrev(Number(btn.dataset.vbMergePrev));
    return;
  }
  if (btn.dataset.vbTbToggle !== undefined) {
    const ti = Number(btn.dataset.vbTbToggle);
    const nextCollapsed = !collapsedToolbarIndices.has(ti);
    if (nextCollapsed) collapsedToolbarIndices.add(ti); else collapsedToolbarIndices.delete(ti);
    const card = vbMount.querySelector(`[data-block-card="${ti}"]`);
    if (card) card.classList.toggle("vblock-tb-collapsed", nextCollapsed);
    btn.classList.toggle("active-mode", !nextCollapsed);
    btn.setAttribute("aria-pressed", String(!nextCollapsed));
    btn.textContent = nextCollapsed ? "工具列 ▸" : "工具列 ▾";
    const nextTip = nextCollapsed ? "展開此區塊的語法工具列" : "收合此區塊的語法工具列";
    if (btn.hasAttribute("data-azu-tip")) btn.setAttribute("data-azu-tip", nextTip);
    else btn.setAttribute("title", nextTip);
    if (typeof _syncStickyBarOffsets === "function") _syncStickyBarOffsets();
    return;
  }
  if (btn.dataset.vbFold !== undefined) {
    const fi = Number(btn.dataset.vbFold);
    if (foldedBlockIndices.has(fi)) foldedBlockIndices.delete(fi); else foldedBlockIndices.add(fi);
    renderVisualBlocks();
    return;
  }
  if (btn.dataset.openPicker) {
    openMediaPicker(btn.dataset.openPicker);
    return;
  }
  if (btn.dataset.vbTaToggle !== undefined) {
    const i = Number(btn.dataset.vbTaToggle);
    const card = vbMount.querySelector(`[data-block-card="${i}"]`);
    const tas = card ? Array.from(card.querySelectorAll("textarea")) : [];
    if (parsedBlocks[i] && tas.length) {
      const prev = textBlockUiState.get(i) || {};
      const nextExp = !(prev.expanded ?? parsedBlocks[i]._taExpanded);
      parsedBlocks[i]._taExpanded = nextExp;
      const hosts = card ? Array.from(card.querySelectorAll(".ta-drop-host")) : [];
      if (nextExp) {
        hosts.forEach((h) => h.classList.add("is-ta-expanded"));
        tas.forEach((t) => {
          delete t.dataset.manualH;
          t.classList.add("ta-expanded");
          t.style.minHeight = "160px";
          _autoSizeBlockTa(t);
        });
        const maxH = Math.max(160, ...tas.map((t) => parseInt(t.style.height, 10) || 160));
        parsedBlocks[i]._taHeight = maxH;
        textBlockUiState.set(i, { expanded: true, height: maxH });
      } else {
        delete parsedBlocks[i]._taHeight;
        textBlockUiState.delete(i);
        hosts.forEach((h) => h.classList.remove("is-ta-expanded"));
        tas.forEach((t) => {
          delete t.dataset.manualH;
          t.classList.remove("ta-expanded");
          t.style.minHeight = "";
          _autoSizeBlockTa(t);
        });
      }
      const toggleBtns = card ? Array.from(card.querySelectorAll(`[data-vb-ta-toggle="${i}"]`)) : [btn];
      if (typeof window.azuSyncTaToggleBtn === "function") {
        toggleBtns.forEach((tb) => window.azuSyncTaToggleBtn(tb, nextExp));
      }
    }
    return;
  }
  if (btn.hasAttribute("data-inline-drawer-btn")) {
    const wrap = btn.closest(".inline-drawer-wrap");
    if (wrap) {
      const willOpen = !wrap.classList.contains("open");
      closeAllInlineDrawers();
      if (willOpen) {
        wrap.classList.add("open");
        btn.setAttribute("aria-expanded", "true");
        const panel = wrap.querySelector("[data-inline-drawer-panel]");
        if (panel) {
          panel.classList.remove("align-right");
          const pr = panel.getBoundingClientRect();
          if (pr.right > window.innerWidth - 12) panel.classList.add("align-right");
        }
      }
    }
    return;
  }
  if (btn.dataset.inlineTi !== undefined) {
    closeAllInlineDrawers();
    const i = Number(btn.dataset.inlineI);
    const tool = INLINE_TOOLS[Number(btn.dataset.inlineTi)];
    const card = vbMount.querySelector(`[data-block-card="${i}"]`);
    const ta = card && card.querySelector("textarea");
    if (ta && tool) {
      const s = ta.selectionStart ?? ta.value.length;
      const en = ta.selectionEnd ?? ta.value.length;
      if (tool.action === "split_text") {
        splitTextBlockVisually(i, s, en);
        return;
      }
      if (tool.action === "split_figure") {
        const focusIdx = insertBlocksSplittingText(i, [{ type: "figure", src: "./", cls: "", caption: "" }], s, en, "已在游標處插入");
        if (focusIdx >= 0) openMediaPicker("block:" + focusIdx);
        return;
      }
      if (tool.action === "insert_svg") {
        if (typeof window.openSvgPickerForTarget === "function") window.openSvgPickerForTarget(ta);
        return;
      }
      if (tool.action === "insert_md_img") {
        window._pendingMdImgInsert = { blockIdx: i, start: s, end: en, selected: ta.value.slice(s, en).trim() };
        openMediaPicker("mdimg:" + i);
        return;
      }
      const mainCol = document.querySelector(".col-main");
      const prevMainScroll = mainCol ? mainCol.scrollTop : 0;
      const prevTaScroll = ta.scrollTop;
      const selected = ta.value.slice(s, en);
      const wrapped = tool.insertOnly
        ? tool.pre
        : (tool.pre + (selected || tool.ph) + tool.suf);
      commitHistory();
      ta.value = ta.value.slice(0, s) + wrapped + ta.value.slice(en);
      parsedBlocks[i].text = ta.value;
      syncVisualTextSyntax(ta);
      syncFromVisualBlocks(-1, `已套用：${tool.label} #${i + 1}`, false);
      commitHistory();
      try { ta.focus({ preventScroll: true }); } catch { ta.focus(); }
      const caretEnd = s + wrapped.length;
      ta.selectionStart = selected ? caretEnd : s + tool.pre.length;
      ta.selectionEnd = selected ? caretEnd : s + tool.pre.length + tool.ph.length;
      ta.scrollTop = prevTaScroll;
      if (mainCol) mainCol.scrollTop = prevMainScroll;
    }
  } else if (btn.dataset.vbBatch) {
    runVisualBlockBatchAction(btn.dataset.vbBatch);
  } else if (btn.dataset.vbDup !== undefined) {
    duplicateVisualBlock(Number(btn.dataset.vbDup));
  } else if (btn.dataset.vbMove) {
    const [i, d] = btn.dataset.vbMove.split(":").map(Number);
    const ni = i + d;
    if (ni >= 0 && ni < parsedBlocks.length) {
      [parsedBlocks[i], parsedBlocks[ni]] = [parsedBlocks[ni], parsedBlocks[i]];
      syncFromVisualBlocks(ni, `已移動：${BLOCK_META[parsedBlocks[ni].type]?.[0] || "積木"} → #${ni + 1}`, true);
    }
  } else if (btn.dataset.vbDel !== undefined) {
    const i = Number(btn.dataset.vbDel);
    const lbl = BLOCK_META[parsedBlocks[i]?.type]?.[0] || "積木";
    parsedBlocks.splice(i, 1);
    syncFromVisualBlocks(Math.max(0, i - 1), `已刪除：${lbl}`, true);
  } else if (btn.dataset.vbgAdd !== undefined) {
    const i = Number(btn.dataset.vbgAdd);
    const firstImg = (currentItem && currentItem.media && currentItem.media.find((m) => !m.is_ori))
      ? "./" + currentItem.media.find((m) => !m.is_ori).webp_name : "./image.webp";
    parsedBlocks[i].items.push({ src: firstImg, alt: "", caption: "" });
    syncFromVisualBlocks(i, `已新增圖庫圖片 #${i + 1}`, true);
  } else if (btn.dataset.vbgDel) {
    const [i, gi] = btn.dataset.vbgDel.split(":").map(Number);
    parsedBlocks[i].items.splice(gi, 1);
    syncFromVisualBlocks(i, `已移除圖庫圖片 #${i + 1}`, true);
  } else if (btn.dataset.vbtAddPanel !== undefined) {
    const startIdx = Number(btn.dataset.vbtAddPanel);
    const { endIdx, panelCount } = scanTabGroupRange(parsedBlocks, startIdx);
    const nextNum = panelCount + 1;
    parsedBlocks.splice(endIdx, 0,
      { type: "tab_panel_head", title: `分頁 ${nextNum}` },
      { type: "text", text: "" }
    );
    _shiftFoldedIndices(endIdx, 0, 2);
    syncFromVisualBlocks(endIdx, `已新增 Tab 內部分頁 ${nextNum}`, true);
  }
});

function setMdMode(mode) {
  mdEditorMode = mode;
  $("modeBlocksBtn").classList.toggle("active", mode === "blocks");
  $("modeRawBtn").classList.toggle("active", mode === "raw");
  $("blockFoldGroup").classList.toggle("fold-hidden", mode !== "blocks");
  if (mode === "blocks") {
    parsedBlocks = parseMdToBlocks(draftMd);
    renderVisualBlocks();
    $("visualBlocksMount").style.display = "flex";
    if ($("f_md")._csMdHl) $("f_md")._csMdHl.setVisible(false); else $("f_md").style.display = "none";
  } else {
    $("f_md").value = draftMd ?? "";
    $("visualBlocksMount").style.display = "none";
    if ($("f_md")._csMdHl) $("f_md")._csMdHl.setVisible(true); else $("f_md").style.display = "block";
  }
}

/* ---- Project Groups Visual Block Editor (kind === 'project') ---- */
let selectedProjGroupId = "";
const collapsedProjGroups = new Set();

function scrollPreviewToGroup(gid, label = "") {
  if (!previewReady || !gid) return;
  try {
    $("previewFrame").contentWindow.postMessage({ type: "scroll-to-group", groupId: gid, label }, window.location.origin);
  } catch {}
}

function selectProjectGroupBlock(gid, scrollEditor = false, scrollPreview = true) {
  selectedProjGroupId = gid || "";
  renderProjectGroupsEditor();
  const card = $("projectGroupsMount").querySelector(`.vblock[data-pg-key="${CSS.escape(selectedProjGroupId)}"]`);
  if (card && scrollEditor) {
    const mainCol = document.querySelector(".col-main");
    if (typeof window.azuScrollIntoViewSticky === "function") {
      window.azuScrollIntoViewSticky(card, { container: mainCol, align: "center", extraGap: 12, behavior: "smooth" });
    } else {
      card.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }
  if (scrollPreview && selectedProjGroupId) {
    scrollPreviewToGroup(selectedProjGroupId, `群組：${selectedProjGroupId}`);
  }
}

function renderProjectGroupsEditor() {
  const sec = $("projectGroupsSection");
  if (!currentItem || currentItem.kind !== "project") { sec.style.display = "none"; return; }
  sec.style.display = (typeof editorTab === "undefined" || editorTab === "content") ? "block" : "none";
  const groupsObj = (draftDetail && typeof draftDetail.groups === "object" && !Array.isArray(draftDetail.groups)) ? draftDetail.groups : {};
  const entries = Object.entries(groupsObj);
  const gColors = (treeData && treeData.group_colors) || {};
  const colorVars = Object.keys(gColors);
  const mount = $("projectGroupsMount");
  if (!entries.length) {
    mount.innerHTML = '<div style="font-size:12px;color:var(--muted);padding:12px;text-align:center;">目前尚未設定專案群組，可從左側「積木面板」點擊／拖曳，或點右上角「+ 新增群組」建立。</div>';
    return;
  }
  mount.innerHTML = entries.map(([gid, g], idx) => {
    const info = (g && typeof g === "object") ? g : {};
    const curCol = String(info.color || "");
    const resolvedHex = curCol.startsWith("var(") ? (gColors[curCol.slice(4, -1).trim()] || "#38bdf8") : (curCol || "#38bdf8");
    const colOpts = ['<option value="">預設主題色</option>']
      .concat(colorVars.map((cv) => `<option value="var(${cv})" ${curCol === `var(${cv})` ? "selected" : ""}>${cv} (${gColors[cv]})</option>`))
      .join("");
    const isFolded = collapsedProjGroups.has(gid);
    const isFocus = selectedProjGroupId === gid;
    return `
      <div class="vblock${isFocus ? " selected-block" : ""}${isFolded ? " vblock-folded" : ""}" data-pg-idx="${idx}" data-pg-key="${esc(gid)}" style="border-left:3px solid ${esc(resolvedHex)};">
        <div class="vblock-head" data-pg-head="${idx}" style="user-select:none;" title="拖曳標題列可調整群組順序，點擊可跳轉至右側預覽">
          <div style="display:flex;align-items:center;gap:6px;min-width:0;">
            <span class="drag-grip" title="拖曳調整群組順序">⠿</span>
            <button type="button" class="btn small" data-pg-fold="${esc(gid)}" style="padding:1px 6px;" title="${isFolded ? "展開積木" : "收合積木"}">${isFolded ? "▸" : "▾"}</button>
            <span class="color-dot" style="background:${esc(resolvedHex)};"></span>
            <span class="vblock-badge">${esc(info.title || gid)} (${esc(gid)})</span>
            ${info.default ? '<span class="mini staged">預設</span>' : ""}
            ${info.highlight ? '<span class="mini">高光</span>' : ""}
          </div>
          <div class="vblock-actions">
            <button type="button" class="btn small" data-pg-jump="${esc(gid)}" title="跳轉至預覽">${svgIcon("extLinkSm", "↗")}</button>
            <button type="button" class="btn small" data-pg-move="${idx}:-1" ${idx === 0 ? "disabled" : ""} title="上移">${svgIcon("jumpUp", "↑")}</button>
            <button type="button" class="btn small" data-pg-move="${idx}:1" ${idx === entries.length - 1 ? "disabled" : ""} title="下移">${svgIcon("jumpDown", "↓")}</button>
            <button type="button" class="btn small danger" data-pg-del="${esc(gid)}" title="刪除群組">${svgIcon("trashLg", "")}</button>
          </div>
        </div>
        <div class="vblock-body grid-2">
          <div class="field"><label>群組 ID (key)</label><input class="inp" data-pg-id="${esc(gid)}" data-pg-k="__id" value="${esc(gid)}" /></div>
          <div class="field"><label>顯示標題 (title)</label><input class="inp" data-pg-id="${esc(gid)}" data-pg-k="title" value="${esc(info.title || "")}" /></div>
          <div class="field" style="grid-column:span 2;"><label>群組摘要 (description)</label><input class="inp" data-pg-id="${esc(gid)}" data-pg-k="description" value="${esc(info.description || "")}" /></div>
          <div class="field" style="grid-column:span 2;">
            <label>群組縮圖／封面 (cover — 相對於專案資料夾)</label>
            <div style="display:flex;align-items:center;gap:8px;">
              ${info.cover ? `<img class="gal-thumb" src="${esc(resolveMediaPreviewSrc(info.cover))}" alt="" style="width:42px;height:42px;flex-shrink:0;" />` : ""}
              <input class="inp" data-pg-id="${esc(gid)}" data-pg-k="cover" value="${esc(info.cover || "")}" placeholder="如 group_cover.webp" style="flex:1;" />
              <button type="button" class="btn small" data-pg-pick="${esc(gid)}">選圖／製圖</button>
            </div>
          </div>
          <div class="field" style="grid-column:span 2;">
            <label>群組顏色變數 (color)</label>
            <div class="pg-color-row">
              <div class="azu-inline-pair pg-color-picker">
                <span class="color-swatch-preview" style="background:${esc(resolvedHex)};" title="目前套用色彩：${esc(resolvedHex)}"></span>
                <select class="sel" data-pg-id="${esc(gid)}" data-pg-k="color">${colOpts}</select>
              </div>
              <div class="pg-swatch-list">
                ${colorVars.map((cv) => `<button type="button" class="swatch-pick-btn${curCol === `var(${cv})` ? " active" : ""}" data-pg-set-col="${esc(gid)}|var(${esc(cv)})" style="background:${esc(gColors[cv])};" title="${esc(cv)} (${esc(gColors[cv])})"></button>`).join("")}
              </div>
            </div>
          </div>
          <div class="pg-toggles-row" style="grid-column:span 2;display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
            <label class="toggle"><input type="checkbox" data-pg-id="${esc(gid)}" data-pg-k="default" ${info.default ? "checked" : ""} /> 預設群組</label>
            <label class="toggle"><input type="checkbox" data-pg-id="${esc(gid)}" data-pg-k="highlight" ${info.highlight ? "checked" : ""} /> 高光</label>
          </div>
        </div>
      </div>`;
  }).join("");

  if (typeof window.azuEnhanceColorSelect === "function") {
    mount.querySelectorAll('select[data-pg-k="color"]').forEach((sel) => {
      window.azuEnhanceColorSelect(sel, {
        columns: 1,
        getColor: (v) => {
          const m = /^var\((--[^)]+)\)$/.exec(String(v || "").trim());
          return (m && gColors[m[1]]) || "var(--accent,#38bdf8)";
        },
      });
    });
  }
  mount.querySelectorAll(".vblock[data-pg-idx]").forEach((card) => {
    const idx = Number(card.dataset.pgIdx);
    const gid = card.dataset.pgKey;
    const head = card.querySelector(".vblock-head");
    if (head) {
      head.addEventListener("click", (e) => {
        if (e.target.closest("button, input, select, a")) return;
        selectedProjGroupId = gid;
        mount.querySelectorAll(".vblock").forEach((el) => el.classList.toggle("selected-block", el.dataset.pgKey === gid));
        scrollPreviewToGroup(gid, `群組：${gid}`);
      });

    }
    card.addEventListener("dragover", (e) => {
      e.preventDefault();
      applyVerticalDropIndicator(card, e.clientY);
    });
    card.addEventListener("dragleave", () => card.classList.remove("drop-before", "drop-after"));
    card.addEventListener("drop", (e) => {
      e.preventDefault(); e.stopPropagation();
      const rect = card.getBoundingClientRect();
      const insertAfter = e.clientY >= rect.top + rect.height / 2;
      card.classList.remove("drop-before", "drop-after");
      const palType = e.dataTransfer.getData("application/x-azu-palette");
      if (palType && palType.startsWith("proj_group:")) {
        addProjectGroupFromPreset(palType.slice("proj_group:".length), insertAfter ? idx + 1 : idx);
      }
    });
  });
}

$("projectGroupsMount").addEventListener("dragover", (e) => {
  if (e.dataTransfer.types.includes("application/x-azu-palette")) {
    e.preventDefault();
    if (!e.target.closest(".vblock[data-pg-idx]")) $("projectGroupsMount").classList.add("drag-over-empty");
  }
});
$("projectGroupsMount").addEventListener("dragleave", (e) => {
  if (e.target === $("projectGroupsMount")) $("projectGroupsMount").classList.remove("drag-over-empty");
});
if (typeof window.azuBindPointerDrag === "function") {
  const pgMount = $("projectGroupsMount");
  window.azuBindPointerDrag(pgMount, {
    ignoreSelector: "button, input, select, textarea, a",
    onStart: (downEv) => {
      const head = downEv.target.closest("[data-pg-head]");
      if (!head) return false;
      const idx = Number(head.dataset.pgHead);
      const card = head.closest(".vblock[data-pg-idx]");
      if (card) card.classList.add("dragging-card");
      const gid = card?.dataset.pgKey || `#${idx + 1}`;
      return { kind: "pg", fromIdx: idx, label: gid, collapseSelector: ".vblock[data-pg-idx] > .vblock-body" };
    },
    onMove: (x, y, hitEl) => {
      clearDropIndicators(pgMount);
      const card = hitEl && hitEl.closest ? hitEl.closest(".vblock[data-pg-idx]") : null;
      if (card) applyVerticalDropIndicator(card, y);
    },
    onDrop: (x, y, hitEl, session) => {
      clearDropIndicators(pgMount);
      pgMount.querySelectorAll(".dragging-card").forEach((el) => el.classList.remove("dragging-card"));
      const card = hitEl && hitEl.closest ? hitEl.closest(".vblock[data-pg-idx]") : null;
      if (!card || !draftDetail || !draftDetail.groups) return;
      const idx = Number(card.dataset.pgIdx);
      if (session.fromIdx < 0 || session.fromIdx === idx) return;
      const rect = card.getBoundingClientRect();
      const insertAfter = y >= rect.top + rect.height / 2;
      const list = Object.entries(draftDetail.groups);
      const [moved] = list.splice(session.fromIdx, 1);
      let dest = idx;
      if (session.fromIdx < idx) dest--;
      if (insertAfter) dest++;
      list.splice(dest, 0, moved);
      draftDetail.groups = Object.fromEntries(list);
      selectedProjGroupId = moved[0];
      renderProjectGroupsEditor();
      markChanged(-1, "已拖曳調整專案群組順序");
      scrollPreviewToGroup(moved[0], `已移動群組：${moved[0]}`);
    },
    onCancel: () => {
      clearDropIndicators(pgMount);
      pgMount.querySelectorAll(".dragging-card").forEach((el) => el.classList.remove("dragging-card"));
    },
  });
}

$("projectGroupsMount").addEventListener("drop", (e) => {
  $("projectGroupsMount").classList.remove("drag-over-empty");
  const palType = e.dataTransfer.getData("application/x-azu-palette");
  if (palType && palType.startsWith("proj_group:")) {
    e.preventDefault();
    addProjectGroupFromPreset(palType.slice("proj_group:".length), -1);
  }
});

$("expandAllProjGroupsBtn").addEventListener("click", () => {
  collapsedProjGroups.clear();
  renderProjectGroupsEditor();
});
$("collapseAllProjGroupsBtn").addEventListener("click", () => {
  if (draftDetail && draftDetail.groups) {
    Object.keys(draftDetail.groups).forEach((gid) => collapsedProjGroups.add(gid));
  }
  renderProjectGroupsEditor();
});

$("addProjectGroupBtn").addEventListener("click", () => {
  addProjectGroupFromPreset("normal", -1);
});

$("projectGroupsMount").addEventListener("input", (e) => {
  const el = e.target;
  const gid = el.dataset.pgId, k = el.dataset.pgK;
  if (!gid || !k || k === "__id" || el.tagName === "SELECT" || el.type === "checkbox") return;
  if (!draftDetail.groups || !draftDetail.groups[gid]) return;
  if (k === "cover" && !el.value.trim()) delete draftDetail.groups[gid].cover;
  else draftDetail.groups[gid][k] = el.value;
  selectedProjGroupId = gid;
  markChanged(-1, `已更新群組 ${gid}`);
});

$("projectGroupsMount").addEventListener("change", (e) => {
  const el = e.target;
  const gid = el.dataset.pgId, k = el.dataset.pgK;
  if (!gid || !k || !draftDetail.groups || !draftDetail.groups[gid]) return;
  if (k === "__id") {
    const nextId = el.value.trim();
    if (!nextId || nextId === gid || draftDetail.groups[nextId]) { el.value = gid; return; }
    const rebuilt = {};
    for (const [ok, ov] of Object.entries(draftDetail.groups)) rebuilt[ok === gid ? nextId : ok] = ov;
    draftDetail.groups = rebuilt;
    if (collapsedProjGroups.has(gid)) { collapsedProjGroups.delete(gid); collapsedProjGroups.add(nextId); }
    selectedProjGroupId = nextId;
    renderProjectGroupsEditor(); markChanged(-1, `已重新命名群組 ${nextId}`);
  } else if (el.type === "checkbox") {
    if (k === "default" && el.checked) {
      Object.values(draftDetail.groups).forEach((g) => { if (g && typeof g === "object") delete g.default; });
    }
    if (el.checked) draftDetail.groups[gid][k] = true; else delete draftDetail.groups[gid][k];
    selectedProjGroupId = gid;
    renderProjectGroupsEditor(); markChanged(-1, `已更新群組 ${gid}`);
  } else if (el.tagName === "SELECT") {
    if (el.value) draftDetail.groups[gid][k] = el.value; else delete draftDetail.groups[gid][k];
    selectedProjGroupId = gid;
    renderProjectGroupsEditor(); markChanged(-1, `已更新群組顏色 ${gid}`);
  }
});

$("projectGroupsMount").addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn || !draftDetail.groups) return;
  if (btn.dataset.pgSetCol) {
    const [gid, colVal] = btn.dataset.pgSetCol.split("|");
    if (draftDetail.groups[gid]) {
      draftDetail.groups[gid].color = colVal;
      selectedProjGroupId = gid;
      renderProjectGroupsEditor();
      markChanged(-1, `已套用群組顏色 ${colVal}`);
      scrollPreviewToGroup(gid, `已套用顏色 ${colVal}`);
    }
    return;
  }
  if (btn.dataset.pgFold) {
    const gid = btn.dataset.pgFold;
    if (collapsedProjGroups.has(gid)) collapsedProjGroups.delete(gid);
    else collapsedProjGroups.add(gid);
    renderProjectGroupsEditor();
  } else if (btn.dataset.pgPick) {
    openMediaPicker("pgroup:" + btn.dataset.pgPick);
  } else if (btn.dataset.pgJump) {
    selectProjectGroupBlock(btn.dataset.pgJump, false, true);
  } else if (btn.dataset.pgDel) {
    const gid = btn.dataset.pgDel;
    delete draftDetail.groups[gid];
    collapsedProjGroups.delete(gid);
    if (selectedProjGroupId === gid) selectedProjGroupId = "";
    if (!Object.keys(draftDetail.groups).length) delete draftDetail.groups;
    renderProjectGroupsEditor(); markChanged(-1, "已刪除專案群組");
  } else if (btn.dataset.pgMove) {
    const [idx, d] = btn.dataset.pgMove.split(":").map(Number);
    const entries = Object.entries(draftDetail.groups);
    const ni = idx + d;
    if (ni >= 0 && ni < entries.length) {
      [entries[idx], entries[ni]] = [entries[ni], entries[idx]];
      draftDetail.groups = Object.fromEntries(entries);
      selectedProjGroupId = entries[ni][0];
      renderProjectGroupsEditor(); markChanged(-1, "已調整群組順序");
      scrollPreviewToGroup(selectedProjGroupId, `已移動群組：${selectedProjGroupId}`);
    }
  }
});

function closeAllInlineDrawers() {
  document.querySelectorAll(".inline-drawer-wrap.open").forEach((w) => {
    w.classList.remove("open");
    const b = w.querySelector("[data-inline-drawer-btn]");
    if (b) b.setAttribute("aria-expanded", "false");
  });
}
(function initInlineDrawerDismiss() {
  if (window._azuInlineDrawerDismissBound) return;
  window._azuInlineDrawerDismissBound = true;
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".inline-drawer-wrap")) closeAllInlineDrawers();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAllInlineDrawers();
  });
})();

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && multiSelectedBlocks.size > 0) {
    multiSelectedBlocks.clear();
    renderVisualBlocks();
  }
});
