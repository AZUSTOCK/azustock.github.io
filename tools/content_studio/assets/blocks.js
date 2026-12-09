/* Azustock Content Studio — 文章積木、專案群組積木與共用拖曳排序模組 */

function applyVerticalDropIndicator(card, clientY) {
  const rect = card.getBoundingClientRect();
  const isTop = clientY < rect.top + rect.height / 2;
  card.classList.toggle("drop-before", isTop);
  card.classList.toggle("drop-after", !isTop);
  return !isTop;
}
function clearDropIndicators(root = vbMount) {
  if (!root) return;
  root.classList.remove("drag-over-empty");
  root.querySelectorAll(".drop-before, .drop-after, .gal-drop-before, .gal-drop-after, .dragging-card")
    .forEach((el) => el.classList.remove("drop-before", "drop-after", "gal-drop-before", "gal-drop-after", "dragging-card"));
}

function renderVisualBlocks() {
  const mount = $("visualBlocksMount");
  if (!parsedBlocks.length) {
    mount.innerHTML = '<div style="font-size:12px;color:var(--muted);padding:18px;text-align:center;">目前尚無內容區塊，請從左側「積木面板」拖曳或點擊加入。</div>';
    return;
  }
  const wrapStack = [];
  mount.innerHTML = parsedBlocks.map((b, i) => {
    const [label, bCls, icoKey] = BLOCK_META[b.type] || ["區塊", "", "docIcon"];
    let wrapCls = "";
    if (b.type === "highlight_start") { wrapCls = " hl-start"; wrapStack.push("hl"); }
    else if (b.type === "lang_start") { wrapCls = " lang-start"; wrapStack.push("lang"); }
    else if (b.type === "stealth_start") { wrapCls = " st-start"; wrapStack.push("st"); }
    else if (b.type === "custom_start") { wrapCls = " lang-start"; wrapStack.push("lang"); }
    else if (b.type === "vertical_start") { wrapCls = " vert-start"; wrapStack.push("vert"); }
    else if (b.type === "stealth_mid") { wrapCls = " st-mid"; }
    else if (b.type === "highlight_end") { if (wrapStack[wrapStack.length - 1] === "hl") wrapStack.pop(); wrapCls = " hl-end"; }
    else if (b.type === "lang_end") { if (wrapStack[wrapStack.length - 1] === "lang") wrapStack.pop(); wrapCls = " lang-end"; }
    else if (b.type === "stealth_end") { if (wrapStack[wrapStack.length - 1] === "st") wrapStack.pop(); wrapCls = " st-end"; }
    else if (b.type === "custom_end") { if (wrapStack[wrapStack.length - 1] === "lang") wrapStack.pop(); wrapCls = " lang-end"; }
    else if (b.type === "vertical_end") { if (wrapStack[wrapStack.length - 1] === "vert") wrapStack.pop(); wrapCls = " vert-end"; }
    else if (wrapStack.length) {
      const top = wrapStack[wrapStack.length - 1];
      wrapCls = top === "hl" ? " in-highlight" : (top === "lang" ? " in-lang" : (top === "vert" ? " in-vert" : " in-stealth"));
    }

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
      bodyHtml = `<div class="grid-2"><div class="field"><label>語法標籤 (:::tag)</label><input class="inp" data-vb-i="${i}" data-vb-k="tag" value="${esc(b.tag)}" /></div><div class="field"><label>${esc(def ? def.param_label : "參數 [param]")}</label><input class="inp" data-vb-i="${i}" data-vb-k="param" value="${esc(b.param)}" /></div></div><textarea class="ta compact" data-vb-i="${i}" data-vb-k="body">${esc(b.body)}</textarea>`;
    } else if (b.type === "vertical_start") {
      bodyHtml = `<label class="toggle"><input type="checkbox" data-vb-i="${i}" data-vb-k="indent" ${b.indent !== false ? "checked" : ""} /> 首行縮排 (data-indent)</label>`;
    } else if (b.type === "highlight_end" || b.type === "lang_end" || b.type === "stealth_mid" || b.type === "stealth_end" || b.type === "custom_end" || b.type === "vertical_end") {
      bodyHtml = "";
    } else if (b.type === "text") {
      const uiSt = textBlockUiState.get(i);
      const isExp = uiSt ? Boolean(uiSt.expanded) : Boolean(b._taExpanded);
      const savedH = uiSt && uiSt.height ? uiSt.height : b._taHeight;
      const hStyle = isExp ? `height:${savedH || 360}px;min-height:260px;` : (savedH ? `height:${savedH}px;` : "");
      bodyHtml = `${renderInlineToolbarHtml(i)}<textarea class="ta compact" data-vb-i="${i}" data-vb-k="text" style="${hStyle}">${esc(b.text)}</textarea>`;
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
        <div class="gal-row" draggable="true" data-gal-drag="${i}:${gi}">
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
        <textarea class="ta compact" data-vb-i="${i}" data-vb-k="code">${esc(b.code)}</textarea>`;
    } else if (b.type === "mermaid") {
      bodyHtml = `
        <div class="grid-2">
          <div class="field"><label>圖表標題 [title]</label><input class="inp" data-vb-i="${i}" data-vb-k="title" value="${esc(b.title)}" /></div>
          <div class="field"><label>自訂高度 ?h= (px，選填)</label><input class="inp" data-vb-i="${i}" data-vb-k="height" value="${esc(b.height)}" placeholder="如 320" /></div>
        </div>
        <textarea class="ta compact" data-vb-i="${i}" data-vb-k="code">${esc(b.code)}</textarea>`;
    } else if (b.type === "tabs") {
      const panelsHtml = (b.panels || []).map((p, pi) => `
        <div style="border:1px solid var(--border);border-radius:7px;padding:7px;display:flex;flex-direction:column;gap:5px;">
          <div style="display:flex;gap:6px;align-items:center;">
            <span class="mini">內部分頁 ${pi + 1}</span>
            <input class="inp" style="flex:1;" data-vb-i="${i}" data-vbt-i="${pi}" data-vbt-k="title" value="${esc(p.title)}" placeholder="分頁標題" />
            <button type="button" class="btn small" data-vbt-move="${i}:${pi}:-1" ${pi === 0 ? "disabled" : ""} title="分頁上移">${svgIcon("jumpUp", "↑")}</button>
            <button type="button" class="btn small" data-vbt-move="${i}:${pi}:1" ${pi === (b.panels.length - 1) ? "disabled" : ""} title="分頁下移">${svgIcon("jumpDown", "↓")}</button>
            <button type="button" class="btn small danger" data-vbt-del="${i}:${pi}">×</button>
          </div>
          <textarea class="ta compact" data-vb-i="${i}" data-vbt-i="${pi}" data-vbt-k="body">${esc(p.body)}</textarea>
        </div>`).join("");
      bodyHtml = `
        <div class="field"><label>群組名稱 (data-group)</label><input class="inp" data-vb-i="${i}" data-vb-k="group" value="${esc(b.group)}" /></div>
        ${panelsHtml}
        <div><button type="button" class="btn small" data-vbt-add="${i}">+ 新增內部分頁</button></div>`;
    } else if (b.type === "secret" || b.type === "stealth") {
      bodyHtml = `
        <div class="grid-2">
          <div class="field"><label>金鑰 ID</label><input class="inp" list="knownKeysList" data-vb-i="${i}" data-vb-k="key" value="${esc(b.key)}" /></div>
          <div class="field"><label>${b.type === "stealth" ? "偽裝文字" : "封鎖覆蓋文字"}</label><input class="inp" data-vb-i="${i}" data-vb-k="cover" value="${esc(b.cover)}" /></div>
        </div>
        <textarea class="ta compact" data-vb-i="${i}" data-vb-k="body">${esc(b.body)}</textarea>`;
    } else if (b.type === "details") {
      bodyHtml = `
        <div class="field"><label>摺疊標題</label><input class="inp" data-vb-i="${i}" data-vb-k="title" value="${esc(b.title)}" /></div>
        <textarea class="ta compact" data-vb-i="${i}" data-vb-k="body">${esc(b.body)}</textarea>`;
    } else if (b.type === "lang") {
      bodyHtml = `
        <div class="field"><label>語系設定（如 ja 或 ja|no-format）</label><input class="inp" data-vb-i="${i}" data-vb-k="spec" value="${esc(b.spec)}" /></div>
        <textarea class="ta compact" data-vb-i="${i}" data-vb-k="body">${esc(b.body)}</textarea>`;

    }

    const selCls = i === selectedBlockIdx ? " selected-block" : "";
    const foldCls = foldedBlockIndices.has(i) ? " vblock-folded" : "";
    const selPill = i === selectedBlockIdx ? '<span class="sel-hint-pill">已選取・新積木插於下方</span>' : "";
    const rawSum = (b.text || b.body || b.caption || b.title || b.badge || b.src || b.code || "").split("\n")[0].trim();
    const sumHtml = (foldedBlockIndices.has(i) && rawSum) ? `<span class="vblock-summary">${esc(rawSum.slice(0, 42))}</span>` : "";
    const canFold = Boolean(bodyHtml);
    const _uiSt = textBlockUiState.get(i); const _isTaExp = _uiSt ? Boolean(_uiSt.expanded) : Boolean(b._taExpanded);
    const _hasTa = bodyHtml.includes("<textarea");
    const _taTip = _isTaExp ? "收合文字區塊" : "展開文字區塊";
    const _taIco = typeof window.azuGetTaToggleSvg === "function" ? window.azuGetTaToggleSvg(_isTaExp) : (_isTaExp ? "收合" : "展開");
    const taToggleBtn = _hasTa ? `<button type="button" class="btn small azu-ta-inline-btn" data-vb-ta-toggle="${i}" data-tooltip="${_taTip}" aria-label="${_taTip}" aria-expanded="${_isTaExp}">${_taIco}</button>` : "";
    const foldBtn = taToggleBtn + (canFold ? `<button type="button" class="btn small" data-vb-fold="${i}" title="${foldedBlockIndices.has(i) ? "展開積木" : "收合積木"}">${foldedBlockIndices.has(i) ? "▸" : "▾"}</button>` : "");
    return `
      <div class="vblock${wrapCls}${selCls}${foldCls}" data-block-card="${i}">
        <div class="vblock-head" draggable="true" data-block-head="${i}">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0;">
            <span class="drag-grip" title="拖曳標題列調整積木順序">⠿</span>
            <span class="vblock-badge ${bCls}">${svgIcon(icoKey)}<span>${esc(label)} #${i + 1}</span></span>
            ${sumHtml}
            ${selPill}
          </div>
          <div class="vblock-actions">
            ${foldBtn}
            <button type="button" class="btn small" data-vb-move="${i}:-1" ${i === 0 ? "disabled" : ""} title="上移">${svgIcon("jumpUp", "↑")}</button>
            <button type="button" class="btn small" data-vb-move="${i}:1" ${i === parsedBlocks.length - 1 ? "disabled" : ""} title="下移">${svgIcon("jumpDown", "↓")}</button>
            <button type="button" class="btn small danger" data-vb-del="${i}" title="刪除區塊">${svgIcon("trashLg", "")}</button>
          </div>
        </div>
        ${bodyHtml}
      </div>`;
  }).join("");
}

/* ---- Drag-and-Drop: Palette Insert + Block Card Reorder + Gallery Row Reorder ---- */
const vbMount = $("visualBlocksMount");
let dragState = null; // { kind: 'block', from } | { kind: 'gal', blockIdx, from }



vbMount.addEventListener("dragstart", (e) => {
  const galRow = e.target.closest("[data-gal-drag]");
  if (galRow) {
    if (["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(e.target.tagName)) { e.preventDefault(); return; }
    e.stopPropagation();
    const [bi, gi] = galRow.dataset.galDrag.split(":").map(Number);
    dragState = { kind: "gal", blockIdx: bi, from: gi };
    e.dataTransfer.setData("text/azu-gal-reorder", galRow.dataset.galDrag);
    e.dataTransfer.effectAllowed = "move";
    return;
  }
  const head = e.target.closest("[data-block-head]");
  if (head) {
    if (e.target.closest("button")) { e.preventDefault(); return; }
    const idx = Number(head.dataset.blockHead);
    const card = head.closest("[data-block-card]");
    dragState = { kind: "block", from: idx };
    if (card) card.classList.add("dragging-card");
    e.dataTransfer.setData("text/azu-block-reorder", String(idx));
    e.dataTransfer.effectAllowed = "move";
  }
});

vbMount.addEventListener("dragend", () => { dragState = null; clearDropIndicators(); });

vbMount.addEventListener("dragover", (e) => {
  const types = Array.from(e.dataTransfer.types || []);
  const isPalette = types.includes("text/azu-block-type");
  const isBlockMove = dragState && dragState.kind === "block";
  const isGalMove = dragState && dragState.kind === "gal";
  if (!isPalette && !isBlockMove && !isGalMove) return;
  e.preventDefault();
  clearDropIndicators();

  if (isGalMove) {
    const row = e.target.closest("[data-gal-drag]");
    if (row) {
      const [bi] = row.dataset.galDrag.split(":").map(Number);
      if (bi === dragState.blockIdx) {
        const rect = row.getBoundingClientRect();
        row.classList.add((e.clientY - rect.top) < rect.height / 2 ? "gal-drop-before" : "gal-drop-after");
      }
    }
    return;
  }
  const card = e.target.closest("[data-block-card]");
  if (card) {
    const rect = card.getBoundingClientRect();
    card.classList.add((e.clientY - rect.top) < rect.height / 2 ? "drop-before" : "drop-after");
  } else if (isPalette) {
    vbMount.classList.add("drag-over-empty");
  }
});

vbMount.addEventListener("drop", (e) => {
  const paletteType = e.dataTransfer.getData("text/azu-block-type");
  const st = dragState;
  dragState = null;
  clearDropIndicators();

  if (st && st.kind === "gal") {
    const row = e.target.closest("[data-gal-drag]");
    if (!row) return;
    e.preventDefault();
    const [bi, toGi] = row.dataset.galDrag.split(":").map(Number);
    if (bi !== st.blockIdx || toGi === st.from) return;
    const rect = row.getBoundingClientRect();
    const after = (e.clientY - rect.top) >= rect.height / 2;
    const items = parsedBlocks[bi].items;
    const [moved] = items.splice(st.from, 1);
    let target = toGi + (after ? 1 : 0);
    if (st.from < target) target--;
    items.splice(target, 0, moved);
    syncFromVisualBlocks(bi, `已調整圖庫順序 #${bi + 1}`, true);
    return;
  }

  if (st && st.kind === "block") {
    const card = e.target.closest("[data-block-card]");
    if (!card) return;
    e.preventDefault();
    const toIdx = Number(card.dataset.blockCard);
    if (toIdx === st.from) return;
    const rect = card.getBoundingClientRect();
    const after = (e.clientY - rect.top) >= rect.height / 2;
    const [moved] = parsedBlocks.splice(st.from, 1);
    let target = toIdx + (after ? 1 : 0);
    if (st.from < target) target--;
    parsedBlocks.splice(target, 0, moved);
    syncFromVisualBlocks(target, `已拖曳移動：${BLOCK_META[moved.type]?.[0] || "積木"} → #${target + 1}`, true);
    return;
  }

  if (paletteType) {
    e.preventDefault();
    const card = e.target.closest("[data-block-card]");
    let idx = parsedBlocks.length;
    if (card) {
      const ci = Number(card.dataset.blockCard);
      const rect = card.getBoundingClientRect();
      idx = (e.clientY - rect.top) < rect.height / 2 ? ci : ci + 1;
    }
    insertPaletteTypeAt(paletteType, idx);
  }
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
  const cRect = card.getBoundingClientRect();
  const mRect = mainCol.getBoundingClientRect();
  const relTop = cRect.top - mRect.top + mainCol.scrollTop;
  if (alignTop || cRect.height > mRect.height - 28) {
    mainCol.scrollTo({ top: Math.max(0, relTop - 12), behavior: "smooth" });
  } else if (cRect.top < mRect.top + 12) {
    mainCol.scrollTo({ top: Math.max(0, relTop - 16), behavior: "smooth" });
  } else if (cRect.bottom > mRect.bottom - 16) {
    mainCol.scrollTo({ top: Math.max(0, relTop - (mRect.height - cRect.height) + 16), behavior: "smooth" });
  }
}

function syncSelectedBlockDom() {
  vbMount.querySelectorAll("[data-block-card]").forEach((el) => {
    el.classList.toggle("selected-block", Number(el.dataset.blockCard) === selectedBlockIdx);
  });
}
function selectVisualBlock(idx, scrollToCard = true, jumpPreview = true, allowToggleDeselect = false, alignTop = false) {
  if (idx < 0 || idx >= parsedBlocks.length) return;
  if (allowToggleDeselect && selectedBlockIdx === idx) {
    selectedBlockIdx = -1;
    syncSelectedBlockDom();
    return;
  }
  const needUnfold = alignTop && foldedBlockIndices.has(idx);
  if (needUnfold) foldedBlockIndices.delete(idx);
  if (selectedBlockIdx !== idx) {
    selectedBlockIdx = idx;
    if (!needUnfold) syncSelectedBlockDom();
  }
  if (needUnfold) renderVisualBlocks();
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
  } else if (el.dataset.vbtK) {
    parsedBlocks[idx].panels[Number(el.dataset.vbtI)][el.dataset.vbtK] = el.value;
    syncFromVisualBlocks(idx, `已更新：${label} #${idx + 1}`, reparseUi);
  } else if (el.dataset.vbK) {
    parsedBlocks[idx][el.dataset.vbK] = el.type === "checkbox" ? el.checked : el.value;
    if (el.dataset.vbK === "src") syncRowThumbnail(el, el.value);
    syncFromVisualBlocks(idx, `已更新：${label} #${idx + 1}`, reparseUi);
  }
}
vbMount.addEventListener("input", (e) => { if (e.target.tagName !== "SELECT") handleVisualBlockEdit(e.target, false); });
vbMount.addEventListener("change", (e) => {
  // 僅針對 SELECT / checkbox 重新同步，避免文字區塊 blur 時重建 DOM 導致輸入框縮回或跳走！
  if (e.target.tagName === "SELECT" || e.target.type === "checkbox") {
    handleVisualBlockEdit(e.target, true);
  }
});
vbMount.addEventListener("mouseup", (e) => {
  if (e.target.tagName === "TEXTAREA" && e.target.dataset.vbI !== undefined) {
    const bi = Number(e.target.dataset.vbI);
    if (parsedBlocks[bi] && e.target.offsetHeight > 0) {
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
    if (card && !["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) {
      selectVisualBlock(Number(card.dataset.blockCard), true, true, true);
    }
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
      if (nextExp) {
        const maxH = Math.max(360, ...tas.map((t) => t.scrollHeight + 16));
        parsedBlocks[i]._taHeight = maxH;
        textBlockUiState.set(i, { expanded: true, height: maxH });
        tas.forEach((t) => { t.style.height = Math.max(320, t.scrollHeight + 16) + "px"; t.style.minHeight = "240px"; });
      } else {
        delete parsedBlocks[i]._taHeight;
        textBlockUiState.delete(i);
        tas.forEach((t) => { t.style.height = ""; t.style.minHeight = ""; });
      }
      if (typeof window.azuSyncTaToggleBtn === "function") window.azuSyncTaToggleBtn(btn, nextExp);
    }
    return;
  }
  if (btn.dataset.inlineTi !== undefined) {
    const i = Number(btn.dataset.inlineI);
    const tool = INLINE_TOOLS[Number(btn.dataset.inlineTi)];
    const card = vbMount.querySelector(`[data-block-card="${i}"]`);
    const ta = card && card.querySelector("textarea");
    if (ta && tool) {
      const mainCol = document.querySelector(".col-main");
      const prevMainScroll = mainCol ? mainCol.scrollTop : 0;
      const prevTaScroll = ta.scrollTop;
      const s = ta.selectionStart ?? ta.value.length;
      const en = ta.selectionEnd ?? ta.value.length;
      const selected = ta.value.slice(s, en);
      const wrapped = tool.insertOnly
        ? tool.pre
        : (tool.pre + (selected || tool.ph) + tool.suf);
      commitHistory();
      ta.value = ta.value.slice(0, s) + wrapped + ta.value.slice(en);
      parsedBlocks[i].text = ta.value;
      syncFromVisualBlocks(-1, `已套用：${tool.label} #${i + 1}`, false);
      commitHistory();
      try { ta.focus({ preventScroll: true }); } catch { ta.focus(); }
      const caretEnd = s + wrapped.length;
      ta.selectionStart = selected ? caretEnd : s + tool.pre.length;
      ta.selectionEnd = selected ? caretEnd : s + tool.pre.length + tool.ph.length;
      ta.scrollTop = prevTaScroll;
      if (mainCol) mainCol.scrollTop = prevMainScroll;
    }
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
  } else if (btn.dataset.vbtAdd !== undefined) {
    const i = Number(btn.dataset.vbtAdd);
    parsedBlocks[i].panels.push({ title: `分頁 ${parsedBlocks[i].panels.length + 1}`, body: "" });
    syncFromVisualBlocks(i, `已新增 Tab 內部分頁 #${i + 1}`, true);
  } else if (btn.dataset.vbtMove) {
    const [i, pi, d] = btn.dataset.vbtMove.split(":").map(Number);
    const np = pi + d;
    const panels = parsedBlocks[i] && parsedBlocks[i].panels;
    if (panels && np >= 0 && np < panels.length) {
      [panels[pi], panels[np]] = [panels[np], panels[pi]];
      syncFromVisualBlocks(i, `已調整內部分頁順序 #${i + 1}`, true);
    }
  } else if (btn.dataset.vbtDel) {
    const [i, pi] = btn.dataset.vbtDel.split(":").map(Number);
    if (parsedBlocks[i].panels.length > 1) {
      parsedBlocks[i].panels.splice(pi, 1);
      syncFromVisualBlocks(i, `已移除 Tab 分頁 #${i + 1}`, true);
    }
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
let pgDragIdx = -1;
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
    card.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  if (scrollPreview && selectedProjGroupId) {
    scrollPreviewToGroup(selectedProjGroupId, `群組：${selectedProjGroupId}`);
  }
}

function renderProjectGroupsEditor() {
  const sec = $("projectGroupsSection");
  if (!currentItem || currentItem.kind !== "project") { sec.style.display = "none"; return; }
  sec.style.display = "block";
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
        <div class="vblock-head" draggable="true" data-pg-head="${idx}" style="user-select:none;" title="拖曳標題列可調整群組順序，點擊可跳轉至右側預覽">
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
          <div class="field">
            <label>群組顏色變數 (color)</label>
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="color-swatch-preview" style="background:${esc(resolvedHex)};" title="目前套用色彩：${esc(resolvedHex)}"></span>
              <select class="sel" data-pg-id="${esc(gid)}" data-pg-k="color" style="flex:1;">${colOpts}</select>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:5px;">
              ${colorVars.map((cv) => `<button type="button" class="swatch-pick-btn${curCol === `var(${cv})` ? " active" : ""}" data-pg-set-col="${esc(gid)}|var(${esc(cv)})" style="background:${esc(gColors[cv])};" title="${esc(cv)} (${esc(gColors[cv])})"></button>`).join("")}
            </div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding-top:16px;">
            <label class="toggle"><input type="checkbox" data-pg-id="${esc(gid)}" data-pg-k="default" ${info.default ? "checked" : ""} /> 預設群組</label>
            <label class="toggle"><input type="checkbox" data-pg-id="${esc(gid)}" data-pg-k="highlight" ${info.highlight ? "checked" : ""} /> 高光</label>
          </div>
        </div>
      </div>`;
  }).join("");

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
      head.addEventListener("dragstart", (e) => {
        if (e.target.closest("button, input, select, a")) { e.preventDefault(); return; }
        pgDragIdx = idx;
        card.classList.add("dragging-card");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(idx));
        try { e.dataTransfer.setDragImage(card, 24, 20); } catch {}
      });
      head.addEventListener("dragend", () => {
        pgDragIdx = -1;
        card.classList.remove("dragging-card");
        clearDropIndicators(mount);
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
        return;
      }
      if (pgDragIdx < 0 || pgDragIdx === idx || !draftDetail || !draftDetail.groups) return;
      const list = Object.entries(draftDetail.groups);
      const [moved] = list.splice(pgDragIdx, 1);
      let dest = idx;
      if (pgDragIdx < idx) dest--;
      if (insertAfter) dest++;
      list.splice(dest, 0, moved);
      draftDetail.groups = Object.fromEntries(list);
      selectedProjGroupId = moved[0];
      renderProjectGroupsEditor();
      markChanged(-1, "已拖曳調整專案群組順序");
      scrollPreviewToGroup(moved[0], `已移動群組：${moved[0]}`);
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
