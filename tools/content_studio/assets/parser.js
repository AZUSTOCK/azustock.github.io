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
      { type: "tabs", icon: "sysControl", title: "Tab 分頁區塊", desc: "自動補齊 .md-tab-end 區分內外部" },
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
  if (type === "tabs") return [{ type: "tabs", group: "tab-group-1", endClass: "md-tab-end", panels: [{ title: "分頁一", body: "分頁一內容..." }, { title: "分頁二", body: "分頁二內容..." }] }];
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

function renderPalette() {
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
    $("paletteList").innerHTML = groups.map((g) => {
      const col = collapsedPaletteCats.has("P:" + g.cat);
      return `
        <div>
          <button type="button" class="palette-cat-btn" data-pal-cat="P:${esc(g.cat)}">
            <span>${esc(g.cat)} (${g.items.length})</span><span>${col ? "▸" : "▾"}</span>
          </button>
          <div class="palette-cat-items${col ? " collapsed" : ""}">
            ${g.items.map((it) => `
              <div class="palette-item" draggable="true" data-palette-type="${esc(it.type)}">
                ${it.dot ? `<span class="color-dot" style="background:${esc(it.dot)};width:12px;height:12px;"></span>` : svgIcon(it.icon, "+")}
                <div style="min-width:0;"><div class="p-title">${esc(it.title)}</div><div class="p-desc">${esc(it.desc)}</div></div>
              </div>`).join("")}
          </div>
        </div>`;
    }).join("");
    return;
  }
  if (kind === "category") {
    $("paletteList").innerHTML = '<div style="font-size:12px;color:var(--muted);padding:12px;line-height:1.5;">目前檢視的是 <strong>分類 (category)</strong>，無須積木內容；請切換回「文章目錄」選擇專案或文章進行積木編輯。</div>';
    return;
  }
  const groups = customBlockList.length
    ? [...PALETTE_GROUPS, {
        cat: "自訂擴充積木",
        items: customBlockList.map((d) => ({ type: "custom:" + d.tag.toLowerCase(), icon: d.icon, title: d.label, desc: d.desc })),
      }]
    : PALETTE_GROUPS;
  $("paletteList").innerHTML = groups.map((g) => {
    const col = collapsedPaletteCats.has(g.cat);
    return `
      <div>
        <button type="button" class="palette-cat-btn" data-pal-cat="${esc(g.cat)}">
          <span>${esc(g.cat)} (${g.items.length})</span>
          <span>${col ? "▸" : "▾"}</span>
        </button>
        <div class="palette-cat-items${col ? " collapsed" : ""}">
          ${g.items.map((it) => `
            <div class="palette-item" draggable="true" data-palette-type="${esc(it.type)}">
              ${svgIcon(it.icon, "+")}
              <div style="min-width:0;">
                <div class="p-title">${esc(it.title)}</div>
                <div class="p-desc">${esc(it.desc)}</div>
              </div>
            </div>`).join("")}
        </div>
      </div>`;
  }).join("");
}

function insertPaletteTypeAt(type, insertIdx = -1) {
  if (!currentItem || currentItem.md_text === null) {
    toast("請先選擇含有 Markdown 內文的文章", true);
    return;
  }
  const newBlocks = createDefaultBlocksForType(type);
  if (mdEditorMode !== "blocks") setMdMode("blocks");
  let pos = insertIdx;
  if (pos < 0 || pos > parsedBlocks.length) {
    pos = (selectedBlockIdx >= 0 && selectedBlockIdx < parsedBlocks.length) ? selectedBlockIdx + 1 : parsedBlocks.length;
  }
  parsedBlocks.splice(pos, 0, ...newBlocks);
  selectedBlockIdx = pos;
  syncFromVisualBlocks(pos, `已新增：${BLOCK_META[newBlocks[0].type]?.[0] || "積木"} #${pos + 1}`, true);
  const addedCard = vbMount.querySelector(`[data-block-card="${pos}"]`);
  if (addedCard) scrollCardIntoViewSmart(addedCard);
  toast(`已插入至 #${pos + 1}`);
}

$("paletteList").addEventListener("dragstart", (e) => {
  const item = e.target.closest("[data-palette-type]");
  if (!item) return;
  e.dataTransfer.setData("text/azu-block-type", item.dataset.paletteType);
  e.dataTransfer.effectAllowed = "copy";
});
$("paletteList").addEventListener("click", (e) => {
  const catBtn = e.target.closest("[data-pal-cat]");
  if (catBtn) {
    const c = catBtn.dataset.palCat;
    if (collapsedPaletteCats.has(c)) collapsedPaletteCats.delete(c); else collapsedPaletteCats.add(c);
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
      const btnTitles = Array.from(raw.matchAll(/<button\b[^>]*class=["'][^"']*tab-btn[^"']*["'][^>]*>([\s\S]*?)<\/button>/gi)).map((x) => x[1].trim());
      const panelBodies = Array.from(raw.matchAll(/<div\b[^>]*class=["'][^"']*tab-panel[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi)).map((x) => x[1].trim());
      const count = Math.max(btnTitles.length, panelBodies.length, 1);
      const panels = [];
      for (let i = 0; i < count; i++) panels.push({ title: btnTitles[i] || `分頁 ${i + 1}`, body: panelBodies[i] || "" });
      blocks.push({ type: "tabs", group: grp, endClass: endCls, syncFalse, panels });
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
        blocks.push(...parseMdToBlocks(coverPart));
        blocks.push({ type: "stealth_mid" });
        blocks.push(...parseMdToBlocks(realPart));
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
        blocks.push(...parseMdToBlocks(bodyStr));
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
        blocks.push(...parseMdToBlocks(bodyStr));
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
    }
    pos = best.m.index + raw.length;
  }
  return blocks;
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
  if (b.type === "tabs") {
    const grp = b.group || "tab-group-1";
    const panels = b.panels || [{ title: "分頁一", body: "" }];
    const btns = panels.map((p, i) => `  <button type="button" class="tab-btn${i === 0 ? " active" : ""}" onclick="window.switchTabPanel('${grp}-${i + 1}', this, '${grp}')">${p.title}</button>`).join("\n");
    const syncAttr = b.syncFalse ? ' data-sync="false"' : "";
    const divs = panels.map((p, i) => `<div id="${grp}-${i + 1}" class="tab-panel" data-group="${grp}"${syncAttr}${i > 0 ? ' style="display:none;"' : ' style="display:block;"'}>\n\n${p.body}\n\n</div>`).join("\n\n");
    return `<div class="tab-buttons">\n${btns}\n</div>\n\n${divs}\n\n<div class="${b.endClass || "md-tab-end"}"></div>`;
  }
  if (b.type === "secret") return `:::secret[${b.key || "KEY_01"}] "${b.cover || "ENCRYPTED DATA"}"\n${b.body || ""}\n:::`;
  if (b.type === "stealth") return `:::stealth[${b.key || "KEY_01"}]\n${b.cover || ""}\n---\n${b.body || ""}\n:::`;
  if (b.type === "details") return `:::details[${b.title || "詳細說明"}]\n${b.body || ""}\n:::`;
  if (b.type === "lang") return `:::lang[${b.spec || "ja"}]\n${b.body || ""}\n:::`;
  if (b.type === "vertical_start") return `<div class="vertical-wrapper"${b.indent === false ? ' data-indent="false"' : ""}>`;
  if (b.type === "vertical_end") return `</div>`;
  return "";
}

function serializeBlocksToMd(blocks, withPreviewAnchors = false) {
  const out = [];
  let wrapDepth = 0;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const s = serializeBlock(b);
    if (!s) continue;
    const isStart = b.type === "highlight_start" || b.type === "lang_start" || b.type === "stealth_start" || b.type === "custom_start" || b.type === "vertical_start";
    const isEnd = b.type === "highlight_end" || b.type === "lang_end" || b.type === "stealth_end" || b.type === "custom_end" || b.type === "vertical_end";
    if (isEnd) wrapDepth = Math.max(0, wrapDepth - 1);
    if (withPreviewAnchors && wrapDepth === 0 && !isEnd && b.type !== "stealth_mid") {
      out.push(`<div class="pv-block-anchor" data-block-idx="${i}"></div>`);
    }
    out.push(s);
    if (isStart) wrapDepth++;
  }
  return out.join("\n\n") + "\n";
}

function syncFromVisualBlocks(activeIdx = -1, actionLabel = "", reparseUi = false) {
  draftMd = serializeBlocksToMd(parsedBlocks, false);
  $("f_md").value = draftMd; if ($("f_md")._csMdHl) $("f_md")._csMdHl.sync();
  if (reparseUi && mdEditorMode === "blocks") {
    parsedBlocks = parseMdToBlocks(draftMd);
    renderVisualBlocks();
  }
  renderPreviewKeyCheckboxes();
  markChanged(activeIdx, actionLabel);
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
  tabs: ["Tab 分頁（含 .md-tab-end）", "tabs", "sysControl"],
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
  { cat: "主站互動", label: "||防雷||", pre: "||", suf: "||", ph: "防雷文字" },
  { cat: "主站互動", label: "^^注音^^", pre: "^^", suf: "(かんじ)^^", ph: "漢字" },
  { cat: "主站互動", label: "++高光++", pre: "++[NEW]", suf: "++", ph: "高光文字" },
  { cat: "主站互動", label: "++KEY++", pre: "++[KEY:KEY_01]", suf: "++", ph: "解鎖文字" },
  { cat: "主站互動", label: "!!機密!!", pre: '!![KEY_01] "LOCKED" ', suf: " !!", ph: "機密文字" },
  { cat: "主站互動", label: "??偽裝??", pre: '??[KEY_01] "偽裝文字" ', suf: " ??", ph: "真實文字" },
];
const INLINE_CAT_ORDER = ["文字樣式", "排版結構", "主站互動"];
const textBlockUiState = new Map();
function renderInlineToolbarHtml(blockIdx) {
  return `<div class="inline-bar-grouped">${INLINE_CAT_ORDER.map((cat) => {
    const clsMap = {
      "粗體": "syn-style", "斜體": "syn-style", "刪除線": "syn-style", "行內碼": "syn-code", "連結": "syn-link",
      "<br />": "syn-layout", "分割線": "syn-layout", "引言": "syn-layout", "{#錨點}": "syn-anchor",
      "||防雷||": "syn-spoiler", "^^注音^^": "syn-ruby", "++高光++": "syn-hl",
      "++KEY++": "syn-key", "!!機密!!": "syn-secret", "??偽裝??": "syn-stealth",
    };
    const btns = INLINE_TOOLS.map((t, ti) => t.cat === cat
      ? `<button type="button" class="${clsMap[t.label] || ""}" data-inline-i="${blockIdx}" data-inline-ti="${ti}">${esc(t.label)}</button>`
      : "").join("");
    return `<div class="inline-group"><span class="inline-cat">${esc(cat)}</span>${btns}</div>`;
  }).join("")}</div>`;
}
