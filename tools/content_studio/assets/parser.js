/* Azustock Content Studio — Markdown 雙向解析、語法擴充註冊與積木面板定義 */

/* ---- Declarative Syntax Extension Registry (tools/config/markdown_blocks.json + JS API) ---- */
const customBlockDefs = new Map(); // tagLower -> def
const customBlockList = [];
const syntaxMigrations = [];
function parseVerTuple(v) {
  return String(v || "").replace(/^[^0-9]*/, "").split(".").map((n) => parseInt(n, 10) || 0);
}
function isVersionAtLeast(cur, minVer) {
  if (!minVer) return true;
  if (!cur) return false;
  const a = parseVerTuple(cur), b = parseVerTuple(minVer);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return true;
}
function checkDeprecatedSyntax() {
  const banner = $("syntaxMigrateBanner");
  if (typeof draftMd !== "string" || !syntaxMigrations.length) { banner.style.display = "none"; return; }
  const curVer = (treeData && treeData.site_version) || "";
  const hits = [];
  for (const r of syntaxMigrations) {
    if (!r.pattern || !isVersionAtLeast(curVer, r.deprecated_in)) continue;
    try {
      const re = new RegExp(r.pattern, r.flags || "g");
      const m = draftMd.match(re);
      if (m && m.length) hits.push({ rule: r, count: m.length });
    } catch {}
  }
  if (!hits.length) { banner.style.display = "none"; return; }
  const total = hits.reduce((s, h) => s + h.count, 0);
  const labels = hits.map((h) => `${h.rule.label} (${h.count})`).join("、");
  $("syntaxMigrateText").textContent = `偵測到 ${total} 處過時語法（目前版本 ${curVer}）：${labels}`;
  banner.style.display = "flex";
}
$("runSyntaxMigrateBtn").addEventListener("click", () => {
  if (typeof draftMd !== "string") return;
  const curVer = (treeData && treeData.site_version) || "";
  let nextMd = draftMd;
  let changed = 0;
  for (const r of syntaxMigrations) {
    if (!r.pattern || !isVersionAtLeast(curVer, r.deprecated_in)) continue;
    try {
      const re = new RegExp(r.pattern, r.flags || "g");
      const m = nextMd.match(re);
      if (m && m.length) {
        nextMd = nextMd.replace(re, r.replacement ?? "");
        changed += m.length;
      }
    } catch {}
  }
  if (!changed) return;
  draftMd = nextMd;
  $("f_md").value = draftMd; if ($("f_md")._csMdHl) $("f_md")._csMdHl.sync();
  if (mdEditorMode === "blocks") { parsedBlocks = parseMdToBlocks(draftMd); renderVisualBlocks(); }
  checkDeprecatedSyntax();
  markChanged(-1, `已升級 ${changed} 處過時語法`);
  toast(`已自動升級 ${changed} 處過時語法（可於儲存前檢視 Diff）`);
});
const BUILTIN_CONTAINER_TAGS = new Set(["highlight", "secret", "stealth", "details", "lang"]);

function registerCustomBlock(def) {
  if (!def || !def.tag) return;
  const tag = String(def.tag).trim();
  const tagLower = tag.toLowerCase();
  if (!tag || BUILTIN_CONTAINER_TAGS.has(tagLower)) return;
  const norm = {
    id: String(def.id || ("custom_" + tagLower)),
    tag,
    mode: def.mode === "wrapper_pair" ? "wrapper_pair" : "container",
    label: String(def.label || `自訂區塊 :::${tag}`),
    desc: String(def.desc || `自訂 :::${tag} 語法`),
    icon: String(def.icon || "sysControl"),
    badge_class: String(def.badge_class || "tabs"),
    param_label: String(def.param_label || "參數 [param]（選填）"),
    default_param: String(def.default_param ?? ""),
    default_body: String(def.default_body ?? "內容..."),
  };
  customBlockDefs.set(tagLower, norm);
  const idx = customBlockList.findIndex((x) => x.tag.toLowerCase() === tagLower);
  if (idx >= 0) customBlockList[idx] = norm; else customBlockList.push(norm);
}

function registerCustomInline(def) {
  if (!def || !def.label || !def.pre) return;
  if (INLINE_TOOLS.some((t) => t.label === def.label)) return;
  INLINE_TOOLS.push({
    label: String(def.label),
    pre: String(def.pre),
    suf: String(def.suf ?? ""),
    ph: String(def.ph ?? ""),
    insertOnly: Boolean(def.insertOnly),
  });
}

window.ContentStudioBlocks = {
  registerBlock(def) { registerCustomBlock(def); renderPalette(); },
  registerInline(def) { registerCustomInline(def); if (mdEditorMode === "blocks") renderVisualBlocks(); },
  getSchema() { return { custom_blocks: [...customBlockList], inline_tools: [...INLINE_TOOLS] }; },
};

async function fetchBlocksSchema() {
  try {
    const r = await fetch("/api/blocks-schema", { cache: "no-store" });
    if (!r.ok) return;
    const data = await r.json();
    (data.custom_blocks || []).forEach(registerCustomBlock);
    (data.custom_inline || []).forEach(registerCustomInline);
    syntaxMigrations.length = 0;
    (data.migrations || []).forEach((m) => syntaxMigrations.push(m));
    renderPalette();
    checkDeprecatedSyntax();
  } catch {}
}

/* ---- Left Draggable Block Palette (Full Site Syntax Coverage) ---- */
const PALETTE_GROUPS = [
  {
    cat: "文字與媒體",
    items: [
      { type: "text", icon: "docIcon", title: "文字段落區塊", desc: "標題、正文、防雷 ||...||、注音、行內高光" },
      { type: "figure", icon: "zoomIcon", title: "圖片區塊 (figure)", desc: "支援 float-right / float-left 與圖說" },
      { type: "gallery", icon: "folderOpen", title: "Gallery 圖庫", desc: "縮圖下拉選單＋拖曳排序＋比例參數" },
      { type: "image", icon: "zoomIcon", title: "Markdown 圖片", desc: "![attr](src) 行內／浮動／圖示語法" },
      { type: "embed", icon: "videoIcon", title: "檔案嵌入（PDF／影音）", desc: "PDF ?h=450、MP4 #poster=、WAV 音訊" },
      { type: "button", icon: "linkLg", title: "原生按鈕連結", desc: "btn / btn-fill / btn-danger 實體按鈕" },
    ],
  },
  {
    cat: "容器與排版",
    items: [
      { type: "highlight_pair", icon: "pinSmall", title: "高光包覆（開始＋結束）", desc: "以開始/結束積木包覆任意區塊" },
      { type: "tabs", icon: "sysControl", title: "Tab 分頁包覆（開始＋結束）", desc: "以包覆積木管理分頁，內部分頁支援任意積木" },
      { type: "tab_panel_head", icon: "sysControl", title: "Tab 內部分頁（標題）", desc: "在 Tab 包覆內新增分頁區段（僅標題列）" },
      { type: "details", icon: "detailsArrow", title: "摺疊區塊 :::details", desc: "可展開收合的說明區塊" },
      { type: "lang", icon: "textScale", title: "語系區塊 :::lang", desc: "日文／外語排版，支援 |no-format" },
      { type: "vertical", icon: "textScale", title: "直書容器", desc: "vertical-wrapper 直排文字" },
      { type: "divider", icon: "endMarker", title: "排版結界（清除浮動）", desc: ".md-clear 隱形清除 / .md-divider 分隔線" },
    ],
  },
  {
    cat: "程式碼與圖表",
    items: [
      { type: "code", icon: "copy", title: "程式碼區塊", desc: "支援語言與 [檔名] 顯示" },
      { type: "mermaid", icon: "sysControl", title: "Mermaid 圖表", desc: "支援 [自訂標題] 與 ?h=高度" },
    ],
  },
  {
    cat: "金鑰與機密",
    items: [
      { type: "secret", icon: "lockSm", title: "區塊機密 :::secret", desc: "需指定金鑰解鎖顯示（支援 && / ||）" },
      { type: "stealth", icon: "secretPinSmall", title: "無痕偽裝 :::stealth", desc: "未解鎖前顯示表面偽裝文字" },
    ],
  },
];

function _sanitizeTabGroup(raw) {
  const s = String(raw || "").trim().replace(/['"\\<>&\s]+/g, "-").replace(/^-+|-+$/g, "");
  return s || "tab-group-1";
}

function _nextTabGroupName(blocks) {
  const list = Array.isArray(blocks) ? blocks : (typeof parsedBlocks !== "undefined" && Array.isArray(parsedBlocks) ? parsedBlocks : []);
  let maxNum = 0;
  for (const b of list) {
    if (b && b.type === "tabs_start" && typeof b.group === "string") {
      const m = b.group.trim().match(/^tab-group-(\d+)$/);
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
  }
  return `tab-group-${maxNum + 1}`;
}

function createDefaultBlocksForType(type) {
  const firstImg = (currentItem && currentItem.media && currentItem.media.find((m) => !m.is_ori))
    ? "./" + currentItem.media.find((m) => !m.is_ori).webp_name : "./image.webp";
  if (type === "text") return [{ type: "text", text: "在此輸入文章內容..." }];
  if (type === "figure") return [{ type: "figure", cls: "", src: firstImg, alt: "主視覺", caption: "圖片說明" }];
  if (type === "image") return [{ type: "image", attr: "", src: firstImg, caption: "" }];
  if (type === "gallery") return [{ type: "gallery", width: "200px", rows: "1", ratio: "1/1", items: [{ src: firstImg, alt: "img", caption: "圖說" }] }];
  if (type === "embed") return [{ type: "embed", label: "文件.pdf", src: "./file.pdf?h=450", poster: "" }];
  if (type === "button") return [{ type: "button", text: "前往連結", href: "https://github.com/AZUSTOCK", style: "btn btn-fill" }];
  if (type === "divider") return [{ type: "divider", cls: "md-clear" }];
  if (type === "code") return [{ type: "code", lang: "javascript", filename: "main.js", code: "console.log('Hello');" }];
  if (type === "mermaid") return [{ type: "mermaid", title: "流程圖", height: "", code: "graph TD\n  A[Start] --> B[End]" }];
  if (type === "highlight_pair") return [
    { type: "highlight_start", badge: "UPDATED:" + new Date().toISOString().slice(0, 10) },
    { type: "text", text: "高光區內容..." },
    { type: "highlight_end" },
  ];
  if (type === "tabs") return [
    { type: "tabs_start", group: _nextTabGroupName(), syncFalse: false },
    { type: "tab_panel_head", title: "分頁一" },
    { type: "text", text: "分頁一內容..." },
    { type: "tab_panel_head", title: "分頁二" },
    { type: "text", text: "分頁二內容..." },
    { type: "tabs_end", endClass: "md-tab-end" },
  ];
  if (type === "tab_panel_head") return [
    { type: "tab_panel_head", title: "新分頁" },
    { type: "text", text: "分頁內容..." },
  ];
  if (type === "details") return [{ type: "details", title: "點擊展開詳細說明", body: "詳細內容..." }];
  if (type === "lang") return [{ type: "lang_start", spec: "ja" }, { type: "text", text: "日本語テキスト" }, { type: "lang_end" }];
  if (type === "vertical") return [{ type: "vertical_start", indent: true }, { type: "text", text: "直書內容..." }, { type: "vertical_end" }];
  if (type === "secret") return [{ type: "secret", key: "KEY_01", cover: "ENCRYPTED DATA", body: "機密內容...", indent: "" }];
  if (type === "stealth") return [{ type: "stealth_start", key: "KEY_01" }, { type: "text", text: "表面偽裝文字" }, { type: "stealth_mid" }, { type: "text", text: "真實內容..." }, { type: "stealth_end" }];
  if (String(type).startsWith("custom:")) {
    const def = customBlockDefs.get(String(type).slice(7));
    if (def) {
      if (def.mode === "wrapper_pair") {
        return [
          { type: "custom_start", tag: def.tag, param: def.default_param },
          { type: "text", text: def.default_body },
          { type: "custom_end", tag: def.tag },
        ];
      }
      return [{ type: "custom_container", tag: def.tag, param: def.default_param, body: def.default_body }];
    }
  }
  return [{ type: "text", text: "" }];
}

const PROJECT_PALETTE_GROUPS = [
  {
    cat: "專案群組積木 (groups)",
    items: [
      { type: "proj_group:normal", icon: "folderOpen", title: "一般文章群組", desc: "新增標準文章分類群組" },
      { type: "proj_group:default", icon: "pinSmall", title: "預設文章群組 (default)", desc: "未指定 group 的文章自動歸入此組" },
      { type: "proj_group:highlight", icon: "sysControl", title: "高光重點群組 (highlight)", desc: "帶有高光樣式的專案群組" },
    ],
  },
];

function addProjectGroupFromPreset(preset, insertIdx = -1) {
  if (!currentItem || currentItem.kind !== "project" || !draftDetail) return;
  draftDetail.groups = (draftDetail.groups && typeof draftDetail.groups === "object" && !Array.isArray(draftDetail.groups)) ? draftDetail.groups : {};
  let n = Object.keys(draftDetail.groups).length + 1;
  while (draftDetail.groups["group_" + n]) n++;
  const gid = "group_" + n;
  const gColors = Object.keys((treeData && treeData.group_colors) || {});
  const colorVar = gColors.length ? `var(${gColors[(n - 1) % gColors.length]})` : `var(--group-c${((n - 1) % 5) + 1})`;
  const obj = { title: "新群組 " + n, description: "", color: colorVar };
  if (preset === "default") {
    Object.values(draftDetail.groups).forEach((g) => { if (g && typeof g === "object") delete g.default; });
    obj.default = true;
    obj.title = "預設群組";
  } else if (preset === "highlight") {
    obj.highlight = true;
    obj.title = "重點群組 " + n;
  } else if (preset.startsWith("color:")) {
    obj.color = `var(${preset.slice(6)})`;
  }
  const entries = Object.entries(draftDetail.groups);
  if (insertIdx >= 0 && insertIdx <= entries.length) entries.splice(insertIdx, 0, [gid, obj]);
  else entries.push([gid, obj]);
  draftDetail.groups = Object.fromEntries(entries);
  selectedProjGroupId = gid;
  $("projectGroupsSection").classList.remove("collapsed");
  renderProjectGroupsEditor();
  renderPalette();
  markChanged(-1, `已新增專案群組：${obj.title}`);
  scrollPreviewToGroup(gid, `已新增專案群組：${obj.title}`);
  toast(`已加入專案群組：${obj.title}`);
}

function _getCurrentPaletteGroups() {
  const kind = currentItem ? currentItem.kind : "";
  if (kind === "project") {
    const gColors = (treeData && treeData.group_colors) || {};
    const colorItems = Object.entries(gColors).map(([cv, hex]) => ({
      type: "proj_group:color:" + cv,
      icon: "folderOpen",
      title: `群組 (${cv})`,
      desc: `套用主題色 ${hex}`,
      dot: hex,
    }));
    const groups = colorItems.length
      ? [...PROJECT_PALETTE_GROUPS, { cat: "依主題色快速新增群組", items: colorItems }]
      : PROJECT_PALETTE_GROUPS;
    return { kind, prefix: "P:", groups };
  }
  if (kind === "category") return { kind, prefix: "", groups: [] };
  const groups = customBlockList.length
    ? [...PALETTE_GROUPS, {
        cat: "自訂擴充積木",
        items: customBlockList.map((d) => ({ type: "custom:" + d.tag.toLowerCase(), icon: d.icon, title: d.label, desc: d.desc })),
      }]
    : PALETTE_GROUPS;
  return { kind, prefix: "", groups };
}
function renderPalette() {
  const { kind, prefix, groups } = _getCurrentPaletteGroups();
  if (kind === "category") {
    $("paletteList").innerHTML = '<div style="font-size:12px;color:var(--muted);padding:12px;line-height:1.5;">目前檢視的是 <strong>分類 (category)</strong>，無須積木內容；請切換回「文章目錄」選擇專案或文章進行積木編輯。</div>';
    return;
  }
  const q = ($("paletteSearch") ? $("paletteSearch").value : "").trim().toLowerCase();
  const rendered = groups.map((g) => {
    const catMatch = q && g.cat.toLowerCase().includes(q);
    const items = q
      ? g.items.filter((it) => catMatch || [it.title, it.desc, it.type].join(" ").toLowerCase().includes(q))
      : g.items;
    if (!items.length) return "";
    const catKey = prefix + g.cat;
    const col = !q && collapsedPaletteCats.has(catKey);
    return `
      <div>
        <button type="button" class="palette-cat-btn" data-pal-cat="${esc(catKey)}">
          <span>${esc(g.cat)} (${items.length})</span>
          <span>${col ? "▸" : "▾"}</span>
        </button>
        <div class="palette-cat-items${col ? " collapsed" : ""}">
          ${items.map((it) => `
            <div class="palette-item" draggable="true" data-palette-type="${esc(it.type)}">
              ${it.dot ? `<span class="color-dot" style="background:${esc(it.dot)};width:12px;height:12px;"></span>` : svgIcon(it.icon, "+")}
              <div style="min-width:0;">
                <div class="p-title">${esc(it.title)}</div>
                <div class="p-desc">${esc(it.desc)}</div>
              </div>
            </div>`).join("")}
        </div>
      </div>`;
  }).filter(Boolean).join("");
  $("paletteList").innerHTML = rendered || '<div style="font-size:12px;color:var(--muted);padding:12px;">找不到符合條件的積木。</div>';
}

const WRAPPER_PALETTE_TYPES = new Set(["highlight_pair", "tabs", "lang", "vertical", "details", "secret", "stealth"]);
const NON_SPLITTABLE_BLOCK_TYPES = new Set([
  "text", "highlight_start", "highlight_end", "tabs_start", "tab_panel_head", "tabs_end",
  "lang_start", "lang_end", "stealth_start", "stealth_mid", "stealth_end",
  "vertical_start", "vertical_end", "custom_start", "custom_end",
]);

function getPaletteDropMode(type) {
  if (!type || type === "text" || String(type).startsWith("proj_group:")) return "none";
  if (WRAPPER_PALETTE_TYPES.has(type) || String(type).startsWith("custom:")) return "wrap";
  return "split";
}

function isStandaloneSplittableBlock(blk) {
  return Boolean(blk && blk.type && !NON_SPLITTABLE_BLOCK_TYPES.has(blk.type));
}

function _splitTextAtRange(raw, start, end = start) {
  const s = Math.max(0, Math.min(Number(start ?? raw.length), raw.length));
  const en = Math.max(s, Math.min(Number(end ?? s), raw.length));
  return {
    before: raw.slice(0, s).replace(/[ \t]*\n+$/, "").trimEnd(),
    after: raw.slice(en).replace(/^\n+[ \t]*/, "").trimStart(),
  };
}

function _shiftIndexSet(setObj, spliceIdx, deleteCount, insertCount) {
  if (!setObj || typeof setObj.forEach !== "function") return;
  const delta = insertCount - deleteCount;
  const endDel = spliceIdx + deleteCount;
  const next = new Set();
  setObj.forEach((fi) => {
    if (fi < spliceIdx) next.add(fi);
    else if (fi >= endDel) next.add(fi + delta);
  });
  setObj.clear();
  next.forEach((fi) => setObj.add(fi));
}
function _shiftFoldedIndices(spliceIdx, deleteCount, insertCount) {
  _shiftIndexSet(foldedBlockIndices, spliceIdx, deleteCount, insertCount);
  if (typeof collapsedToolbarIndices !== "undefined") _shiftIndexSet(collapsedToolbarIndices, spliceIdx, deleteCount, insertCount);
  if (typeof collapsedWrapGroups !== "undefined") _shiftIndexSet(collapsedWrapGroups, spliceIdx, deleteCount, insertCount);
}

function createWrappedBlocksAroundBlocks(type, innerBlocks) {
  if (!Array.isArray(innerBlocks) || !innerBlocks.length) return createDefaultBlocksForType(type);
  if (type === "highlight_pair") {
    return [
      { type: "highlight_start", badge: "UPDATED:" + new Date().toISOString().slice(0, 10) },
      ...innerBlocks,
      { type: "highlight_end" },
    ];
  }
  if (type === "tabs") {
    return [
      { type: "tabs_start", group: _nextTabGroupName(), syncFalse: false },
      { type: "tab_panel_head", title: "分頁一" },
      ...innerBlocks,
      { type: "tab_panel_head", title: "分頁二" },
      { type: "text", text: "分頁二內容..." },
      { type: "tabs_end", endClass: "md-tab-end" },
    ];
  }
  if (type === "lang") return [{ type: "lang_start", spec: "ja" }, ...innerBlocks, { type: "lang_end" }];
  if (type === "vertical") return [{ type: "vertical_start", indent: true }, ...innerBlocks, { type: "vertical_end" }];
  if (type === "stealth") {
    return [
      { type: "stealth_start", key: "KEY_01" },
      { type: "text", text: "表面偽裝文字" },
      { type: "stealth_mid" },
      ...innerBlocks,
      { type: "stealth_end" },
    ];
  }
  if (String(type).startsWith("custom:")) {
    const def = customBlockDefs.get(String(type).slice(7));
    if (def && def.mode === "wrapper_pair") {
      return [
        { type: "custom_start", tag: def.tag, param: def.default_param },
        ...innerBlocks,
        { type: "custom_end", tag: def.tag },
      ];
    }
  }
  const mergedMd = serializeBlocksToMd(innerBlocks, false).trim();
  return createWrappedBlocksForType(type, mergedMd);
}

function createWrappedBlocksForType(type, innerText) {
  const body = String(innerText || "").trim();
  if (!body) return createDefaultBlocksForType(type);
  if (type === "details") return [{ type: "details", title: "點擊展開詳細說明", body }];
  if (type === "secret") return [{ type: "secret", key: "KEY_01", cover: "ENCRYPTED DATA", body, indent: "" }];
  if (String(type).startsWith("custom:")) {
    const def = customBlockDefs.get(String(type).slice(7));
    if (def && def.mode !== "wrapper_pair") {
      return [{ type: "custom_container", tag: def.tag, param: def.default_param, body }];
    }
  }
  return createWrappedBlocksAroundBlocks(type, [{ type: "text", text: body }]);
}

function compareWrapAnchors(a, b) {
  const aBlock = a.kind === "text" ? a.blockIdx : a.insertIdx;
  const bBlock = b.kind === "text" ? b.blockIdx : b.insertIdx;
  if (aBlock !== bBlock) return aBlock - bBlock;
  const aOff = a.kind === "text" ? a.offset : -1;
  const bOff = b.kind === "text" ? b.offset : -1;
  return aOff - bOff;
}

function applyTwoStepWrap(type, rawA, rawB, fallbackPara = null) {
  if (!currentItem || currentItem.md_text === null) return -1;
  let a = rawA, b = rawB;
  const cmp = compareWrapAnchors(a, b);
  if (cmp > 0) { const tmp = a; a = b; b = tmp; }

  // 若起終點完全相同：文字內自動退回包覆該段落，積木間隙則直接插入預設積木
  if (cmp === 0) {
    if (a.kind === "text" && parsedBlocks[a.blockIdx]?.type === "text") {
      const raw = String(parsedBlocks[a.blockIdx].text || "");
      const pStart = fallbackPara ? fallbackPara.start : 0;
      const pEnd = fallbackPara ? fallbackPara.end : raw.length;
      if (raw.slice(pStart, pEnd).trim()) {
        const wrapped = createWrappedBlocksForType(type, raw.slice(pStart, pEnd));
        const pos = insertBlocksSplittingText(a.blockIdx, wrapped, pStart, pEnd, "已包覆段落");
        if (pos >= 0) toast(`已包覆段落並插入至 #${pos + 1}`);
        return pos;
      }
    }
    const insIdx = a.kind === "gap" ? a.insertIdx : a.blockIdx;
    insertPaletteTypeAt(type, insIdx, null);
    return insIdx;
  }

  // 同一個文字區塊內：精準切出 [a.offset, b.offset] 並包覆
  if (a.kind === "text" && b.kind === "text" && a.blockIdx === b.blockIdx && parsedBlocks[a.blockIdx]?.type === "text") {
    const raw = String(parsedBlocks[a.blockIdx].text || "");
    const inner = raw.slice(a.offset, b.offset).trim();
    if (!inner) {
      toast("選取的範圍內沒有可包覆的文字", true);
      return -1;
    }
    const wrapped = createWrappedBlocksForType(type, inner);
    const pos = insertBlocksSplittingText(a.blockIdx, wrapped, a.offset, b.offset, "已包覆選定區間");
    if (pos >= 0) toast(`已包覆選定區間並插入至 #${pos + 1}`);
    return pos;
  }

  // 跨多個積木（或從文字中途跨到其他積木／另一文字區塊）
  const prefixHead = parsedBlocks.slice(0, a.kind === "text" ? a.blockIdx : a.insertIdx);
  let prefixTail = [], midHead = [], startIdx = a.insertIdx;
  if (a.kind === "text" && parsedBlocks[a.blockIdx]?.type === "text") {
    const { before: beforeA, after: afterA } = _splitTextAtRange(String(parsedBlocks[a.blockIdx].text || ""), a.offset);
    if (beforeA) prefixTail = [{ type: "text", text: beforeA }];
    if (afterA) midHead = [{ type: "text", text: afterA }];
    startIdx = a.blockIdx + 1;
  }

  let midTail = [], suffixHead = [], endIdx = b.insertIdx;
  if (b.kind === "text" && parsedBlocks[b.blockIdx]?.type === "text") {
    const { before: beforeB, after: afterB } = _splitTextAtRange(String(parsedBlocks[b.blockIdx].text || ""), b.offset);
    if (beforeB) midTail = [{ type: "text", text: beforeB }];
    if (afterB) suffixHead = [{ type: "text", text: afterB }];
    endIdx = b.blockIdx;
  }

  const suffixTail = parsedBlocks.slice(b.kind === "text" ? b.blockIdx + 1 : b.insertIdx);
  const middle = [...midHead, ...parsedBlocks.slice(startIdx, Math.max(startIdx, endIdx)), ...midTail];
  const wrapped = createWrappedBlocksAroundBlocks(type, middle);
  const nextBlocks = [...prefixHead, ...prefixTail, ...wrapped, ...suffixHead, ...suffixTail];
  const insertedIdx = prefixHead.length + prefixTail.length;

  foldedBlockIndices.clear();
  if (typeof collapsedWrapGroups !== "undefined") collapsedWrapGroups.clear();
  textBlockUiState.clear();
  if (typeof commitHistory === "function") commitHistory();
  parsedBlocks = nextBlocks;
  selectedBlockIdx = insertedIdx;
  const lbl = BLOCK_META[wrapped[0]?.type]?.[0] || "包覆積木";
  syncFromVisualBlocks(insertedIdx, `已跨區包覆：${lbl} #${insertedIdx + 1}`, true);
  if (typeof commitHistory === "function") commitHistory();
  window._lastTextCaret = null;
  const addedCard = vbMount.querySelector(`[data-block-card="${insertedIdx}"]`);
  if (addedCard) scrollCardIntoViewSmart(addedCard);
  toast(`已完成區間包覆（#${insertedIdx + 1}）`);
  return insertedIdx;
}

/* ---- Pure-Frontend Visual Text Block Split / Merge + localStorage Persistence ---- */
function _getVisualSplitsKey() {
  if (typeof currentItem === "undefined" || !currentItem || !currentItem.rel_path) return "";
  return "cs_text_splits:" + currentItem.rel_path;
}

function saveVisualTextSplits(blocks = parsedBlocks) {
  const key = _getVisualSplitsKey();
  if (!key || !Array.isArray(blocks)) return;
  const splits = [];
  for (let i = 0; i < blocks.length - 1; i++) {
    if (blocks[i]?.type === "text" && blocks[i + 1]?.type === "text") {
      const left = String(blocks[i].text || "").trimEnd();
      const right = String(blocks[i + 1].text || "").trimStart();
      if (left && right) {
        splits.push({
          beforeTail: left.slice(-28),
          afterHead: right.slice(0, 28),
        });
      }
    }
  }
  try {
    if (splits.length) localStorage.setItem(key, JSON.stringify(splits));
    else localStorage.removeItem(key);
  } catch {}
}

function applySavedVisualTextSplits(blocks) {
  const key = _getVisualSplitsKey();
  if (!key || !Array.isArray(blocks) || !blocks.length) return blocks;
  let saved = null;
  try {
    const raw = localStorage.getItem(key);
    if (raw) saved = JSON.parse(raw);
  } catch {}
  if (!Array.isArray(saved) || !saved.length) return blocks;

  const out = [...blocks];
  for (const sp of saved) {
    const tail = String(sp?.beforeTail || "");
    const head = String(sp?.afterHead || "");
    if (!tail || !head) continue;
    for (let i = 0; i < out.length; i++) {
      if (out[i]?.type !== "text") continue;
      const txt = String(out[i].text || "");
      let searchFrom = 0;
      let splitAt = -1, afterAt = -1;
      while (searchFrom < txt.length) {
        const ti = txt.indexOf(tail, searchFrom);
        if (ti < 0) break;
        const afterTail = ti + tail.length;
        const rest = txt.slice(afterTail);
        const m = rest.match(/^[ \t]*\n+[ \t]*/);
        if (m && rest.slice(m[0].length).startsWith(head)) {
          splitAt = afterTail;
          afterAt = afterTail + m[0].length;
          break;
        }
        searchFrom = ti + 1;
      }
      if (splitAt > 0 && afterAt > splitAt) {
        const left = txt.slice(0, splitAt).trimEnd();
        const right = txt.slice(afterAt).trimStart();
        if (left && right) {
          out.splice(i, 1, { type: "text", text: left }, { type: "text", text: right });
          break;
        }
      }
    }
  }
  return out;
}

function splitTextBlockVisually(blockIdx, caretStart, caretEnd) {
  const blk = parsedBlocks[blockIdx];
  if (!blk || blk.type !== "text") return -1;
  const { before, after } = _splitTextAtRange(String(blk.text || ""), caretStart, caretEnd);
  if (!before || !after) {
    toast("請先將游標移至文字段落中間再進行切割", true);
    return -1;
  }
  const prevMd = draftMd;
  _shiftFoldedIndices(blockIdx, 1, 2);
  textBlockUiState.clear();

  parsedBlocks.splice(blockIdx, 1, { type: "text", text: before }, { type: "text", text: after });
  saveVisualTextSplits(parsedBlocks);
  selectedBlockIdx = blockIdx + 1;

  const nextMd = serializeBlocksToMd(parsedBlocks, false);
  if (nextMd !== prevMd) {
    // 若游標落在同行或單換行處，切割會新增段落空行，屬實質 Markdown 變動
    if (typeof commitHistory === "function") commitHistory();
    draftMd = nextMd;
    $("f_md").value = draftMd; if ($("f_md")._csMdHl) $("f_md")._csMdHl.sync();
    renderVisualBlocks();
    renderPreviewKeyCheckboxes();
    markChanged(blockIdx + 1, `已切割並分段：文字區塊 #${blockIdx + 1} / #${blockIdx + 2}`);
    if (typeof commitHistory === "function") commitHistory();
    toast(`已於游標處切割並分段（#${blockIdx + 1} / #${blockIdx + 2}）`);
  } else {
    // 原本就是段落空行：純視覺分塊，不改動 draftMd、不觸發未儲存狀態！
    renderVisualBlocks();
    if (typeof pushPreview === "function") pushPreview(blockIdx + 1, `已視覺切割：文字區塊 #${blockIdx + 1} / #${blockIdx + 2}`);
    toast("已視覺切割為兩張文字卡片（不影響原始 Markdown 與 Diff）");
  }
  window._lastTextCaret = null;
  const secondCard = vbMount.querySelector(`[data-block-card="${blockIdx + 1}"]`);
  if (secondCard) scrollCardIntoViewSmart(secondCard);
  return blockIdx + 1;
}

function mergeTextBlockWithPrev(blockIdx) {
  if (blockIdx <= 0 || parsedBlocks[blockIdx]?.type !== "text" || parsedBlocks[blockIdx - 1]?.type !== "text") return -1;
  const merged = String(parsedBlocks[blockIdx - 1].text || "").trimEnd() + "\n\n" + String(parsedBlocks[blockIdx].text || "").trimStart();
  _shiftFoldedIndices(blockIdx - 1, 2, 1);
  textBlockUiState.clear();

  parsedBlocks.splice(blockIdx - 1, 2, { type: "text", text: merged });
  saveVisualTextSplits(parsedBlocks);
  selectedBlockIdx = blockIdx - 1;
  const nextMd = serializeBlocksToMd(parsedBlocks, false);
  if (nextMd !== draftMd) {
    syncFromVisualBlocks(blockIdx - 1, `已合併文字區塊 #${blockIdx}`, false);
  }
  renderVisualBlocks();
  if (typeof pushPreview === "function") pushPreview(blockIdx - 1, `已合併文字區塊 #${blockIdx}`);
  toast(`已與上方文字區塊合併（#${blockIdx}）`);
  return blockIdx - 1;
}

function insertBlocksSplittingText(blockIdx, newBlocks, caretStart, caretEnd, actionPrefix = "已分割並插入") {
  const blk = parsedBlocks[blockIdx];
  if (!blk || blk.type !== "text" || !Array.isArray(newBlocks) || !newBlocks.length) return -1;
  const { before, after } = _splitTextAtRange(String(blk.text || ""), caretStart, caretEnd);
  const repl = [];
  if (before) repl.push({ type: "text", text: before });
  const insertedIdx = blockIdx + repl.length;
  repl.push(...newBlocks);
  if (after) repl.push({ type: "text", text: after });

  _shiftFoldedIndices(blockIdx, 1, repl.length);
  textBlockUiState.clear();

  if (typeof commitHistory === "function") commitHistory();
  parsedBlocks.splice(blockIdx, 1, ...repl);
  selectedBlockIdx = insertedIdx;
  const lbl = BLOCK_META[newBlocks[0].type]?.[0] || "積木";
  syncFromVisualBlocks(insertedIdx, `${actionPrefix}：${lbl} #${insertedIdx + 1}`, true);
  if (typeof commitHistory === "function") commitHistory();
  window._lastTextCaret = null;
  const addedCard = vbMount.querySelector(`[data-block-card="${insertedIdx}"]`);
  if (addedCard) scrollCardIntoViewSmart(addedCard);
  return insertedIdx;
}

function moveBlockSplittingText(fromIdx, targetTextIdx, splitOffset) {
  if (fromIdx === targetTextIdx) return -1;
  const moving = parsedBlocks[fromIdx];
  const target = parsedBlocks[targetTextIdx];
  if (!isStandaloneSplittableBlock(moving) || !target || target.type !== "text") return -1;
  if (typeof commitHistory === "function") commitHistory();
  const [moved] = parsedBlocks.splice(fromIdx, 1);
  const adjustedIdx = fromIdx < targetTextIdx ? targetTextIdx - 1 : targetTextIdx;
  _shiftFoldedIndices(fromIdx, 1, 0);
  const pos = insertBlocksSplittingText(adjustedIdx, [moved], splitOffset, splitOffset, "已拖曳分割並移入");
  if (pos >= 0) toast(`已將積木分割移入至 #${pos + 1}`);
  return pos;
}

function insertPaletteTypeAt(type, insertIdx = -1, splitTarget = null) {
  if (!currentItem || currentItem.md_text === null) {
    toast("請先選擇含有 Markdown 內文的文章", true);
    return;
  }
  const dropMode = getPaletteDropMode(type);
  const newBlocks = createDefaultBlocksForType(type);
  if (mdEditorMode !== "blocks") setMdMode("blocks");

  // 偵測：拖曳進文字區塊（分割／包覆），或點擊積木時游標／選取停留在文字區塊內部
  if (type !== "text") {
    let splitIdx = -1, cStart = null, cEnd = null, doWrap = false;
    if (splitTarget && Number.isInteger(splitTarget.blockIdx) && parsedBlocks[splitTarget.blockIdx]?.type === "text") {
      splitIdx = splitTarget.blockIdx;
      cStart = splitTarget.start;
      cEnd = splitTarget.end;
      doWrap = Boolean(splitTarget.wrap);
    } else if (
      insertIdx < 0 &&
      selectedBlockIdx >= 0 &&
      parsedBlocks[selectedBlockIdx]?.type === "text" &&
      window._lastTextCaret &&
      window._lastTextCaret.blockIdx === selectedBlockIdx
    ) {
      const raw = String(parsedBlocks[selectedBlockIdx].text || "");
      const s = window._lastTextCaret.start;
      const en = window._lastTextCaret.end;
      if (dropMode === "wrap" && en > s && raw.slice(s, en).trim()) {
        splitIdx = selectedBlockIdx;
        cStart = s;
        cEnd = en;
        doWrap = true;
      } else if (s > 0 && en < raw.length && raw.slice(0, s).trim() && raw.slice(en).trim()) {
        splitIdx = selectedBlockIdx;
        cStart = s;
        cEnd = en;
      }
    }
    if (splitIdx >= 0) {
      const raw = String(parsedBlocks[splitIdx].text || "");
      const blocksToInsert = (doWrap && dropMode === "wrap")
        ? createWrappedBlocksForType(type, raw.slice(cStart, cEnd))
        : newBlocks;
      const prefix = (doWrap && dropMode === "wrap") ? "已包覆段落" : "已分割並插入";
      const pos = insertBlocksSplittingText(splitIdx, blocksToInsert, cStart, cEnd, prefix);
      if (pos >= 0) {
        toast((doWrap && dropMode === "wrap") ? `已包覆指定段落並插入至 #${pos + 1}` : `已於指定位置分割文字並插入至 #${pos + 1}`);
        return;
      }
    }
  }

  let pos = insertIdx;
  if (pos < 0 || pos > parsedBlocks.length) {
    pos = (selectedBlockIdx >= 0 && selectedBlockIdx < parsedBlocks.length) ? selectedBlockIdx + 1 : parsedBlocks.length;
  }
  if (typeof commitHistory === "function") commitHistory();
  parsedBlocks.splice(pos, 0, ...newBlocks);
  selectedBlockIdx = pos;
  syncFromVisualBlocks(pos, `已新增：${BLOCK_META[newBlocks[0].type]?.[0] || "積木"} #${pos + 1}`, true);
  if (typeof commitHistory === "function") commitHistory();
  const addedCard = vbMount.querySelector(`[data-block-card="${pos}"]`);
  if (addedCard) scrollCardIntoViewSmart(addedCard);
  toast(`已插入至 #${pos + 1}`);
}

$("paletteList").addEventListener("dragstart", (e) => {
  const item = e.target.closest("[data-palette-type]");
  if (!item) return;
  const pType = item.dataset.paletteType;
  if (typeof dragState !== "undefined") dragState = { kind: "palette", type: pType };
  e.dataTransfer.setData("text/azu-block-type", pType);
  e.dataTransfer.effectAllowed = "copy";
});
if ($("paletteSearch")) $("paletteSearch").addEventListener("input", renderPalette);
if ($("expandPaletteBtn")) $("expandPaletteBtn").addEventListener("click", () => {
  const { prefix, groups } = _getCurrentPaletteGroups();
  for (const g of groups) collapsedPaletteCats.delete(prefix + g.cat);
  if (typeof saveCollapsedPaletteCats === "function") saveCollapsedPaletteCats();
  renderPalette();
});
if ($("collapsePaletteBtn")) $("collapsePaletteBtn").addEventListener("click", () => {
  const { prefix, groups } = _getCurrentPaletteGroups();
  for (const g of groups) collapsedPaletteCats.add(prefix + g.cat);
  if (typeof saveCollapsedPaletteCats === "function") saveCollapsedPaletteCats();
  renderPalette();
});
$("paletteList").addEventListener("dragend", () => {
  if (typeof dragState !== "undefined") dragState = null;
  if (typeof resetTextHoverExpand === "function") resetTextHoverExpand(true);
  if (typeof clearDropIndicators === "function") clearDropIndicators();
});
$("paletteList").addEventListener("click", (e) => {
  const catBtn = e.target.closest("[data-pal-cat]");
  if (catBtn) {
    const c = catBtn.dataset.palCat;
    if (collapsedPaletteCats.has(c)) collapsedPaletteCats.delete(c); else collapsedPaletteCats.add(c);
    if (typeof saveCollapsedPaletteCats === "function") saveCollapsedPaletteCats();
    renderPalette();
    return;
  }
  const item = e.target.closest("[data-palette-type]");
  if (item) {
    const t = item.dataset.paletteType;
    if (t.startsWith("proj_group:")) addProjectGroupFromPreset(t.slice(11));
    else insertPaletteTypeAt(t, -1);
  }
});

/* ---- Robust Universal Markdown <-> Visual Blocks Parser & Serializer ---- */
function findBalancedDivEnd(src, afterOpenIdx) {
  const re = /<(\/?)div\b[^>]*>/gi;
  re.lastIndex = afterOpenIdx;
  let depth = 1, m;
  while ((m = re.exec(src))) {
    if (m[1] === "/") depth--;
    else depth++;
    if (depth === 0) return { innerEnd: m.index, outerEnd: m.index + m[0].length };
  }
  // 容錯：若使用者誤將結尾 `</div>` 打成單獨一行的 `<div>`，且後方無對應 `</div>`，視為閉合標籤並回報
  const rest = src.slice(afterOpenIdx);
  const typoMatch = rest.match(/^[ \t]*<div>[ \t]*$/m);
  if (typoMatch) {
    return {
      innerEnd: afterOpenIdx + typoMatch.index,
      outerEnd: afterOpenIdx + typoMatch.index + typoMatch[0].length,
      repairedTypo: typoMatch[0],
      typoStart: afterOpenIdx + typoMatch.index,
      typoEnd: afterOpenIdx + typoMatch.index + typoMatch[0].length,
    };
  }
  return null;
}

function parseAttrs(tagStr) {
  const attrs = {};
  for (const m of tagStr.matchAll(/([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? "";
  }
  return attrs;
}

let lastSyntaxRepairs = [];
function parseMdToBlocks(mdText, _isNested = false) {
  if (!_isNested) lastSyntaxRepairs = [];
  const src = String(mdText || "").replace(/\r\n/g, "\n");
  if (!src.trim()) return [];
  const blocks = [];
  // Order matters: fenced code blocks MUST be matched first so code examples inside ```markdown are never misparsed!
  const patterns = [
    { type: "fence", re: /^```([^\n]*)\n([\s\S]*?)^```[ \t]*$/gm },
    { type: "highlight", re: /^([ \t]*):::highlight(?:\[([^\]]*)\])?[ \t]*\n([\s\S]*?)^\1:::[ \t]*$/gm },
    { type: "gallery", re: /<div\b[^>]*class=["'][^"']*\bgallery\b[^"']*["'][^>]*>[\s\S]*?<\/div>/gi },
    { type: "tabs", re: /<div\b[^>]*class=["'][^"']*\btab-buttons\b[^"']*["'][^>]*>[\s\S]*?<div\b[^>]*class=["'][^"']*\bmd-tab-end\b[^"']*["'][^>]*><\/div>/gi },
    { type: "figure", re: /<figure\b[^>]*>[\s\S]*?<\/figure>/gi },
    { type: "vertical", re: /<div\b[^>]*class=["'][^"']*\bvertical-wrapper\b[^"']*["'][^>]*>/gi },
    { type: "lang_div", re: /<div\b[^>]*\bid=["']lang-(zh|en|ja)["'][^>]*>/gi },
    { type: "divider", re: /<div\b[^>]*class=["'][^"']*\b(md-clear|md-divider)\b[^"']*["'][^>]*><\/div>/gi },
    { type: "secret", re: /^([ \t]*):::secret\[([^\]]*)\](?:[ \t]*"([^"]*)")?[ \t]*\n([\s\S]*?)^\1:::[ \t]*$/gm },
    { type: "stealth", re: /^([ \t]*):::stealth\[([^\]]*)\][ \t]*\n([\s\S]*?)^\1:::[ \t]*$/gm },
    { type: "details", re: /^([ \t]*):::details\[([^\]]*)\][ \t]*\n([\s\S]*?)^\1:::[ \t]*$/gm },
    { type: "lang", re: /^([ \t]*):::lang\[([^\]]*)\][ \t]*\n([\s\S]*?)^\1:::[ \t]*$/gm },
    { type: "custom_any", re: /^([ \t]*):::([a-zA-Z0-9_-]+)(?:\[([^\]]*)\])?[ \t]*\n([\s\S]*?)^\1:::[ \t]*$/gm },
    { type: "button", re: /^\[([^\]]+)\]\(([^)\s]+)\s+"(btn[^"]*)"\)[ \t]*$/gm },
    { type: "image", re: /^!\[([^\]]*)\]\(([^)\n]+)\)[ \t]*$/gm },
  ];

  let pos = 0;
  const pushText = (chunk) => {
    const cleaned = chunk.replace(/^\n+|\n+$/g, "");
    if (cleaned) blocks.push({ type: "text", text: cleaned });
  };

  while (pos < src.length) {
    let best = null;
    for (const p of patterns) {
      p.re.lastIndex = pos;
      const m = p.re.exec(src);
      if (m && (!best || m.index < best.m.index)) best = { type: p.type, m };
    }
    if (!best) { pushText(src.slice(pos)); break; }
    if (best.m.index > pos) pushText(src.slice(pos, best.m.index));
    const raw = best.m[0];
    const t = best.type;

    if (t === "fence") {
      const info = best.m[1].trim();
      const body = best.m[2].replace(/\n$/, "");
      if (info.toLowerCase().startsWith("mermaid")) {
        const tm = info.match(/\[(.*?)\]/);
        const hm = info.match(/[?&]h=(\d+)/i);
        blocks.push({ type: "mermaid", title: tm ? tm[1] : "", height: hm ? hm[1] : "", code: body });
      } else {
        const fm = info.match(/\[(.*?)\]/);
        const lang = info.split("[")[0].trim();
        blocks.push({ type: "code", lang, filename: fm ? fm[1].trim() : "", code: body });
      }
    } else if (t === "highlight") {
      blocks.push({ type: "highlight_start", badge: (best.m[2] || "").trim() });
      const hInd = best.m[1] || "";
      const hBody = hInd ? best.m[3].split("\n").map((l) => l.startsWith(hInd) ? l.slice(hInd.length) : l).join("\n") : best.m[3];
      blocks.push(...parseMdToBlocks(hBody, true));
      blocks.push({ type: "highlight_end" });
    } else if (t === "figure") {
      const fa = parseAttrs(raw.match(/<figure\b([^>]*)>/i)?.[1] || "");
      const ia = parseAttrs(raw.match(/<img\b([^>]*)>/i)?.[1] || "");
      const cap = raw.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i)?.[1]?.trim() || "";
      blocks.push({ type: "figure", cls: fa.class || "", src: ia.src || "./image.webp", alt: ia.alt || "", caption: cap });
    } else if (t === "gallery") {
      const style = parseAttrs(raw.match(/<div\b([^>]*)>/i)?.[1] || "").style || "";
      const gw = style.match(/--g-width:\s*([^;]+)/i)?.[1]?.trim() || "200px";
      const gr = style.match(/--g-rows:\s*([^;]+)/i)?.[1]?.trim() || "1";
      const grat = style.match(/--g-ratio:\s*([^;]+)/i)?.[1]?.trim() || "1/1";
      const inner = raw.replace(/^<div\b[^>]*>/i, "").replace(/<\/div>$/i, "");
      const items = [];
      // Support BOTH <figure><img ...><figcaption>...</figcaption></figure> AND Markdown ![alt](src "cap") inside .gallery!
      for (const fm of inner.matchAll(/<figure\b[^>]*>[\s\S]*?<\/figure>/gi)) {
        const ia = parseAttrs(fm[0].match(/<img\b([^>]*)>/i)?.[1] || "");
        const cap = fm[0].match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i)?.[1]?.trim() || "";
        items.push({ src: ia.src || "./image.webp", alt: ia.alt || "", caption: cap });
      }
      if (!items.length) {
        for (const mm of inner.matchAll(/!\[([^\]]*)\]\(([^)\n]+)\)/g)) {
          const mt = mm[2].trim().match(/^(.*?)\s+["']([^"']*)["']$/);
          items.push({ src: mt ? mt[1].trim() : mm[2].trim(), alt: mm[1].trim(), caption: mt ? mt[2] : "" });
        }
      }
      blocks.push({ type: "gallery", width: gw, rows: gr, ratio: grat, items: items.length ? items : [{ src: "./image.webp", alt: "", caption: "" }] });
    } else if (t === "image") {
      const inner = best.m[2].trim();
      const mt = inner.match(/^(.*?)\s+["']([^"']*)["']$/);
      const srcUrl = mt ? mt[1].trim() : inner;
      const cleanExt = srcUrl.split("#")[0].split("?")[0].toLowerCase();
      if (/\.(pdf|mp4|webm|ogg|mp3|wav)$/i.test(cleanExt)) {
        const pm = srcUrl.match(/#poster=([^#\s]+)/i);
        blocks.push({ type: "embed", label: best.m[1].trim(), src: srcUrl.replace(/#poster=[^#\s]+/i, ""), poster: pm ? pm[1] : "" });
      } else {
        blocks.push({ type: "image", attr: best.m[1].trim(), src: srcUrl, caption: mt ? mt[2] : "" });
      }
    } else if (t === "button") {
      blocks.push({ type: "button", text: best.m[1], href: best.m[2], style: best.m[3] });
    } else if (t === "divider") {
      blocks.push({ type: "divider", cls: best.m[1] });
    } else if (t === "tabs") {
      const grp = raw.match(/data-group=["']([^"']+)["']/i)?.[1] || "tab-group-1";
      const endCls = raw.match(/class=["']([^"']*\bmd-tab-end\b[^"']*)["']/i)?.[1] || "md-tab-end";
      const syncFalse = /data-sync=["']false["']/i.test(raw);
      // Extract buttons strictly from the opening .tab-buttons container
      const openBtnEnd = raw.indexOf(">") + 1;
      const btnBal = openBtnEnd > 0 ? findBalancedDivEnd(raw, openBtnEnd) : null;
      const btnRegion = btnBal ? raw.slice(openBtnEnd, btnBal.innerEnd) : raw;
      const btnTitles = Array.from(btnRegion.matchAll(/<button\b[^>]*class=["'][^"']*\btab-btn\b[^"']*["'][^>]*>([\s\S]*?)<\/button>/gi)).map((x) => x[1].trim());
      // Extract each .tab-panel using balanced <div> depth scanning so nested <div>s (gallery, vertical-wrapper, etc.) are preserved intact
      const panelBodies = [];
      const panelRe = /<div\b[^>]*class=["'][^"']*\btab-panel\b[^"']*["'][^>]*>/gi;
      let scanPos = btnBal ? btnBal.outerEnd : 0;
      while (scanPos < raw.length) {
        panelRe.lastIndex = scanPos;
        const pm = panelRe.exec(raw);
        if (!pm) break;
        const pAfter = pm.index + pm[0].length;
        const pBal = findBalancedDivEnd(raw, pAfter);
        if (!pBal) break;
        panelBodies.push(raw.slice(pAfter, pBal.innerEnd).trim());
        scanPos = pBal.outerEnd;
      }
      const count = Math.max(btnTitles.length, panelBodies.length, 1);
      blocks.push({ type: "tabs_start", group: grp, syncFalse });
      for (let i = 0; i < count; i++) {
        blocks.push({ type: "tab_panel_head", title: btnTitles[i] || `分頁 ${i + 1}` });
        const bodyMd = panelBodies[i] || "";
        if (bodyMd) blocks.push(...parseMdToBlocks(bodyMd, true));
      }
      blocks.push({ type: "tabs_end", endClass: endCls });
    } else if (t === "secret") {
      const ind = best.m[1] || "";
      const ded = (s) => ind ? s.split("\n").map((l) => l.startsWith(ind) ? l.slice(ind.length) : l).join("\n") : s;
      blocks.push({ type: "secret", key: best.m[2].trim(), cover: best.m[3] || "ENCRYPTED DATA", body: ded(best.m[4].replace(/\n$/, "")) });
    } else if (t === "stealth") {
      const ind = best.m[1] || "";
      const ded = (s) => ind ? s.split("\n").map((l) => l.startsWith(ind) ? l.slice(ind.length) : l).join("\n") : s;
      const cleanInner = ded(best.m[3].replace(/\n$/, ""));
      const parts = cleanInner.split(/\n[ \t]*---[ \t]*\n/);
      const coverPart = (parts[0] || "").trim();
      const realPart = (parts.slice(1).join("\n---\n") || "").trim();
      if (!coverPart.includes("\n") && !realPart.includes("\n")) {
        blocks.push({ type: "stealth", key: best.m[2].trim(), cover: coverPart, body: realPart });
      } else {
        blocks.push({ type: "stealth_start", key: best.m[2].trim() });
        blocks.push(...parseMdToBlocks(coverPart, true));
        blocks.push({ type: "stealth_mid" });
        blocks.push(...parseMdToBlocks(realPart, true));
        blocks.push({ type: "stealth_end" });
      }
    } else if (t === "details") {
      const ind = best.m[1] || "";
      const ded = (s) => ind ? s.split("\n").map((l) => l.startsWith(ind) ? l.slice(ind.length) : l).join("\n") : s;
      blocks.push({ type: "details", title: best.m[2].trim(), body: ded(best.m[3].replace(/\n$/, "")) });
    } else if (t === "lang") {
      const ind = best.m[1] || "";
      const ded = (s) => ind ? s.split("\n").map((l) => l.startsWith(ind) ? l.slice(ind.length) : l).join("\n") : s;
      const bodyStr = ded(best.m[3].replace(/\n$/, "")).trim();
      if (!bodyStr.includes("\n")) {
        blocks.push({ type: "lang", spec: best.m[2].trim(), body: bodyStr });
      } else {
        blocks.push({ type: "lang_start", spec: best.m[2].trim() });
        blocks.push(...parseMdToBlocks(bodyStr, true));
        blocks.push({ type: "lang_end" });
      }
    } else if (t === "custom_any") {
      const ind = best.m[1] || "";
      const tag = best.m[2].trim();
      const param = (best.m[3] || "").trim();
      const ded = (s) => ind ? s.split("\n").map((l) => l.startsWith(ind) ? l.slice(ind.length) : l).join("\n") : s;
      const bodyStr = ded(best.m[4].replace(/\n$/, "")).trim();
      const def = customBlockDefs.get(tag.toLowerCase());
      if (def && def.mode === "wrapper_pair") {
        blocks.push({ type: "custom_start", tag, param });
        blocks.push(...parseMdToBlocks(bodyStr, true));
        blocks.push({ type: "custom_end", tag });
      } else {
        blocks.push({ type: "custom_container", tag, param, body: bodyStr });
      }
    } else if (t === "vertical") {
      const openAttrs = parseAttrs(raw.match(/<div\b([^>]*)>/i)?.[1] || "");
      const openEnd = best.m.index + raw.length;
      const closeInfo = findBalancedDivEnd(src, openEnd);
      if (closeInfo) {
        if (closeInfo.repairedTypo) {
          const lineNo = src.slice(0, closeInfo.typoStart).split("\n").length;
          lastSyntaxRepairs.push({
            id: "vertical-typo-" + lineNo,
            label: `第 ${lineNo} 行直書結尾容錯（<div> → </div>）`,
            before: closeInfo.repairedTypo.trim(),
            after: "</div>",
            start: closeInfo.typoStart,
            end: closeInfo.typoEnd,
          });
        }
        const body = src.slice(openEnd, closeInfo.innerEnd).trim();
        blocks.push({ type: "vertical_start", indent: openAttrs["data-indent"] !== "false" });
        if (body) blocks.push(...parseMdToBlocks(body, true));
        blocks.push({ type: "vertical_end" });
        pos = closeInfo.outerEnd;
        continue;
      } else {
        pushText(raw);
      }
    } else if (t === "lang_div") {
      const openAttrs = parseAttrs(raw.match(/<div\b([^>]*)>/i)?.[1] || "");
      const langCode = String(best.m[1] || "en").toLowerCase();
      const noFmt = openAttrs["data-no-format"] === "true" || /\bno-format\b/i.test(openAttrs.class || "");
      const spec = noFmt ? `${langCode}|no-format` : langCode;
      const openEnd = best.m.index + raw.length;
      const closeInfo = findBalancedDivEnd(src, openEnd);
      if (closeInfo) {
        const bodyStr = src.slice(openEnd, closeInfo.innerEnd).trim();
        if (!bodyStr.includes("\n")) {
          blocks.push({ type: "lang", spec, body: bodyStr });
        } else {
          blocks.push({ type: "lang_start", spec });
          blocks.push(...parseMdToBlocks(bodyStr, true));
          blocks.push({ type: "lang_end" });
        }
        pos = closeInfo.outerEnd;
        continue;
      } else {
        pushText(raw);
      }
    }
    pos = best.m.index + raw.length;
  }
  return _isNested ? blocks : applySavedVisualTextSplits(blocks);
}

function serializeBlock(b) {
  const ind = b.indent || "";
  if (b.type === "highlight_start") return `:::highlight${b.badge ? `[${b.badge}]` : ""}`;
  if (b.type === "lang_start") return `:::lang[${b.spec || "ja"}]`;
  if (b.type === "stealth_start") return `:::stealth[${b.key || "KEY_01"}]`;
  if (b.type === "stealth_mid") return `---`;
  if (b.type === "custom_start") return `:::${b.tag || "custom"}${b.param ? `[${b.param}]` : ""}`;
  if (b.type === "custom_container") return `:::${b.tag || "custom"}${b.param ? `[${b.param}]` : ""}\n${b.body || ""}\n:::`;
  if (b.type === "highlight_end" || b.type === "lang_end" || b.type === "stealth_end" || b.type === "custom_end") return `:::`;
  if (b.type === "text") return b.text || "";
  if (b.type === "figure") {
    const clsAttr = b.cls ? ` class="${b.cls}"` : "";
    const capLine = b.caption ? `\n  <figcaption>${b.caption}</figcaption>` : "";
    return `<figure${clsAttr}>\n  <img src="${b.src || "./image.webp"}" alt="${b.alt || ""}" loading="lazy" decoding="async">${capLine}\n</figure>`;
  }
  if (b.type === "image") return `![${b.attr || ""}](${b.src || "./image.webp"}${b.caption ? ` "${b.caption}"` : ""})`;
  if (b.type === "embed") return `![${b.label || "檔案"}](${b.src || "./file.pdf"}${b.poster ? `#poster=${b.poster}` : ""})`;
  if (b.type === "button") return `[${b.text || "按鈕"}](${b.href || "#"} "${b.style || "btn"}")`;
  if (b.type === "divider") return `<div class="${b.cls || "md-clear"}"></div>`;
  if (b.type === "code") {
    const hdr = (b.lang || "") + (b.filename ? ` [${b.filename}]` : "");
    return "```" + hdr + "\n" + (b.code || "") + "\n```";
  }
  if (b.type === "mermaid") {
    const hdr = "mermaid" + (b.title ? `[${b.title}]` : "") + (b.height ? `?h=${b.height}` : "");
    return "```" + hdr + "\n" + (b.code || "") + "\n```";
  }
  if (b.type === "gallery") {
    const figs = (b.items || []).map((it) => {
      const cap = it.caption ? `<figcaption>${it.caption}</figcaption>` : "";
      return `<figure><img src="${it.src}" alt="${it.alt}" loading="lazy" decoding="async">${cap}</figure>`;
    }).join("\n");
    return `<div class="gallery" style="--g-width: ${b.width || "200px"}; --g-rows: ${b.rows || "1"}; --g-ratio: ${b.ratio || "1/1"};">\n${figs}\n</div>`;
  }
  if (b.type === "secret") return `:::secret[${b.key || "KEY_01"}] "${b.cover || "ENCRYPTED DATA"}"\n${b.body || ""}\n:::`;
  if (b.type === "stealth") return `:::stealth[${b.key || "KEY_01"}]\n${b.cover || ""}\n---\n${b.body || ""}\n:::`;
  if (b.type === "details") return `:::details[${b.title || "詳細說明"}]\n${b.body || ""}\n:::`;
  if (b.type === "lang") return `:::lang[${b.spec || "ja"}]\n${b.body || ""}\n:::`;
  if (b.type === "vertical_start") return `<div class="vertical-wrapper"${b.indent === false ? ' data-indent="false"' : ""}>`;
  if (b.type === "vertical_end") return `</div>`;
  return "";
}

function scanTabGroupRange(blocks, startIdx) {
  const titles = [];
  let endIdx = blocks.length;
  let depth = 0;
  for (let j = startIdx + 1; j < blocks.length; j++) {
    const t = blocks[j]?.type;
    if (t === "tabs_start") { depth++; continue; }
    if (t === "tabs_end") {
      if (depth === 0) { endIdx = j; break; }
      depth--;
      continue;
    }
    if (depth === 0 && t === "tab_panel_head") {
      titles.push(String(blocks[j].title || `分頁 ${titles.length + 1}`));
    }
  }
  return { endIdx, titles, panelCount: titles.length };
}

function serializeBlocksToMd(blocks, withPreviewAnchors = false) {
  const out = [];
  let wrapDepth = 0;
  const tabStack = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    let s = "";
    if (b.type === "tabs_start") {
      const grp = _sanitizeTabGroup(b.group);
      const { titles } = scanTabGroupRange(blocks, i);
      const btns = titles.map((title, pi) =>
        `  <button type="button" class="tab-btn${pi === 0 ? " active" : ""}" onclick="window.switchTabPanel('${grp}-${pi + 1}', this, '${grp}')">${title}</button>`
      ).join("\n");
      s = `<div class="tab-buttons">\n${btns}\n</div>`;
      tabStack.push({ group: grp, syncFalse: Boolean(b.syncFalse), panelCount: 0 });
    } else if (b.type === "tab_panel_head") {
      const ctx = tabStack[tabStack.length - 1];
      if (ctx) {
        ctx.panelCount += 1;
        const pi = ctx.panelCount;
        const syncAttr = ctx.syncFalse ? ' data-sync="false"' : "";
        const panelId = `${ctx.group}-${pi}`;
        const openTag = `<div id="${panelId}" class="tab-panel" data-group="${ctx.group}"${syncAttr}${pi > 1 ? ' style="display:none;"' : ' style="display:block;"'}>`;
        const headAnchor = withPreviewAnchors ? `\n\n<div class="pv-block-anchor" data-block-idx="${i}" data-tab-group="${ctx.group}" data-tab-panel="${panelId}"></div>` : "";
        s = (pi > 1 ? `</div>\n\n${openTag}` : openTag) + headAnchor;
      } else {
        s = `<div class="tab-panel" style="display:block;">`;
      }
    } else if (b.type === "tabs_end") {
      const ctx = tabStack.pop();
      const closePanel = (ctx && ctx.panelCount > 0) ? "</div>\n\n" : "";
      s = `${closePanel}<div class="${b.endClass || "md-tab-end"}"></div>`;
    } else {
      s = serializeBlock(b);
    }
    if (!s) continue;
    const isStart = b.type === "highlight_start" || b.type === "tabs_start" || b.type === "lang_start" || b.type === "stealth_start" || b.type === "custom_start" || b.type === "vertical_start";
    const isEnd = b.type === "highlight_end" || b.type === "tabs_end" || b.type === "lang_end" || b.type === "stealth_end" || b.type === "custom_end" || b.type === "vertical_end";
    if (isEnd) wrapDepth = Math.max(0, wrapDepth - 1);
    const activeTabCtx = tabStack.length ? tabStack[tabStack.length - 1] : null;
    const isDirectInTabPanel = Boolean(activeTabCtx && activeTabCtx.panelCount > 0 && wrapDepth === tabStack.length);
    if (withPreviewAnchors && !isEnd && b.type !== "stealth_mid" && b.type !== "tab_panel_head") {
      if (wrapDepth === 0) {
        out.push(`<div class="pv-block-anchor" data-block-idx="${i}"></div>`);
      } else if (isDirectInTabPanel) {
        out.push(`<div class="pv-block-anchor" data-block-idx="${i}" data-tab-group="${activeTabCtx.group}" data-tab-panel="${activeTabCtx.group}-${activeTabCtx.panelCount}"></div>`);
      }
    }
    out.push(s);
    if (isStart) wrapDepth++;
  }
  return out.join("\n\n") + "\n";
}

function syncFromVisualBlocks(activeIdx = -1, actionLabel = "", reparseUi = false) {
  if (reparseUi && typeof commitHistory === "function") commitHistory();
  draftMd = serializeBlocksToMd(parsedBlocks, false);
  $("f_md").value = draftMd; if ($("f_md")._csMdHl) $("f_md")._csMdHl.sync();
  if (reparseUi && mdEditorMode === "blocks") {
    parsedBlocks = parseMdToBlocks(draftMd);
    renderVisualBlocks();
  }
  renderPreviewKeyCheckboxes();
  markChanged(activeIdx, actionLabel);
  if (reparseUi && typeof commitHistory === "function") commitHistory();
}

const BLOCK_META = {
  text: ["文字區塊", "", "docIcon"],
  figure: ["圖片區塊 (figure)", "media", "zoomIcon"],
  image: ["Markdown 圖片", "media", "zoomIcon"],
  gallery: ["Gallery 圖庫", "media", "folderOpen"],
  embed: ["檔案嵌入（PDF／影音）", "media", "videoIcon"],
  button: ["原生按鈕", "", "linkLg"],
  divider: ["排版結界", "", "endMarker"],
  code: ["程式碼區塊", "code", "copy"],
  mermaid: ["Mermaid 圖表", "code", "sysControl"],
  tabs_start: ["Tab 分頁・開始", "tabs", "sysControl"],
  tab_panel_head: ["內部分頁・標題", "tabs", "sysControl"],
  tabs_end: ["Tab 分頁・結束 (.md-tab-end)", "tabs", "endMarker"],
  highlight_start: ["高光區塊・開始", "hl", "pinSmall"],
  highlight_end: ["高光區塊・結束 (:::)", "hl", "endMarker"],
  lang_start: ["語系區塊・開始", "tabs", "textScale"],
  lang_end: ["語系區塊・結束 (:::)", "tabs", "endMarker"],
  stealth_start: ["無痕偽裝・開始（偽裝區）", "secret", "secretPinSmall"],
  stealth_mid: ["無痕偽裝・分隔線 (---) 以下為真實內容", "secret", "endMarker"],
  stealth_end: ["無痕偽裝・結束 (:::)", "secret", "endMarker"],
  secret: ["機密區塊", "secret", "lockSm"],
  stealth: ["無痕偽裝區塊", "secret", "secretPinSmall"],
  details: ["摺疊區塊", "", "detailsArrow"],
  lang: ["語系區塊", "", "textScale"],
  vertical_start: ["直書排版（開始）", "", "textScale"],
  vertical_end: ["直書排版（結束）", "", "textScale"],
  vertical: ["直書容器", "", "textScale"],
  custom_container: ["自訂容器區塊", "tabs", "sysControl"],
  custom_start: ["自訂包覆・開始", "tabs", "sysControl"],
  custom_end: ["自訂包覆・結束 (:::)", "tabs", "endMarker"],
};

const INLINE_TOOLS = [
  { cat: "文字樣式", label: "粗體", pre: "**", suf: "**", ph: "粗體文字" },
  { cat: "文字樣式", label: "斜體", pre: "*", suf: "*", ph: "斜體文字" },
  { cat: "文字樣式", label: "刪除線", pre: "~~", suf: "~~", ph: "刪除文字" },
  { cat: "文字樣式", label: "行內碼", pre: "`", suf: "`", ph: "code" },
  { cat: "文字樣式", label: "連結", pre: "[", suf: "](https://)", ph: "連結文字" },
  { cat: "排版結構", label: "<br />", pre: "<br />", suf: "", ph: "", insertOnly: true },
  { cat: "排版結構", label: "分割線", pre: "\n\n---\n\n", suf: "", ph: "", insertOnly: true },
  { cat: "排版結構", label: "引言", pre: "> ", suf: "", ph: "引言內容" },
  { cat: "排版結構", label: "{#錨點}", pre: " {#", suf: "}", ph: "custom-anchor" },
  { cat: "排版結構", label: "游標處切割", action: "split_text" },
  { cat: "排版結構", label: "游標處插圖", action: "split_figure" },
  { cat: "排版結構", label: "插 MD 圖", action: "insert_md_img" },
  { cat: "主站互動", label: "||防雷||", pre: "||", suf: "||", ph: "防雷文字" },
  { cat: "主站互動", label: "^^注音^^", pre: "^^", suf: "(かんじ)^^", ph: "漢字" },
  { cat: "主站互動", label: "++高光++", pre: "++[NEW]", suf: "++", ph: "高光文字" },
  { cat: "主站互動", label: "++KEY++", pre: "++[KEY:KEY_01]", suf: "++", ph: "解鎖文字" },
  { cat: "主站互動", label: "!!機密!!", pre: '!![KEY_01] "LOCKED" ', suf: " !!", ph: "機密文字" },
  { cat: "主站互動", label: "??偽裝??", pre: '??[KEY_01] "偽裝文字" ', suf: " ??", ph: "真實文字" },
  { cat: "主站互動", label: ":svg圖示:", action: "insert_svg" },
];
const INLINE_CAT_ORDER = ["文字樣式", "排版結構", "主站互動"];
const textBlockUiState = new Map();
function renderInlineToolbarHtml(blockIdx) {
  return `<div class="inline-bar-grouped">${INLINE_CAT_ORDER.map((cat, ci) => {
    const btns = INLINE_TOOLS.map((t, ti) => t.cat === cat
      ? `<button type="button" data-inline-i="${blockIdx}" data-inline-ti="${ti}" role="menuitem">${esc(t.label)}</button>`
      : "").join("");
    return `<div class="inline-drawer-wrap" data-inline-drawer="${blockIdx}:${ci}">` +
      `<button type="button" class="inline-drawer-btn" data-inline-drawer-btn aria-expanded="false" aria-haspopup="menu">${esc(cat)}<span class="inline-drawer-chev" aria-hidden="true">▾</span></button>` +
      `<div class="inline-drawer-panel" data-inline-drawer-panel role="menu">${btns}</div>` +
    `</div>`;
  }).join("")}</div>`;
}
