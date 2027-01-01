/**
 * Azustock Content Studio - Typing Syntax IntelliSense & Parameter Hints
 * Zero-dependency caret-following autocomplete + signature help for raw & visual textareas.
 */
(function () {
  "use strict";

  const STORAGE_KEY = "azu_cs_intellisense_v1";
  const SNIPPETS_KEY = "azu_cs_snippets_v1";

  const COLOR_ALIASES = [
    { label: "accent", desc: "主題強調色", swatch: "var(--accent, #38bdf8)" },
    { label: "gold", desc: "金色／重點色", swatch: "var(--gold, #f5d547)" },
    { label: "ok", desc: "成功／通過綠", swatch: "var(--ok, #22c55e)" },
    { label: "warn", desc: "警告橘黃", swatch: "var(--warn, #f59e0b)" },
    { label: "danger", desc: "警示紅", swatch: "var(--danger, #ef4444)" },
    { label: "muted", desc: "次要灰", swatch: "var(--muted, #94a3b8)" },
    { label: "text", desc: "內文預設色", swatch: "var(--text, #e2e8f0)" },
    { label: "currentColor", desc: "跟隨文字色", swatch: "currentColor" },
    { label: "var(--accent)", desc: "原生 CSS 變數", swatch: "var(--accent, #38bdf8)" },
  ];

  const SIZE_PRESETS = [
    { label: "0.9em", desc: "略小於字高" },
    { label: "1em", desc: "與字高齊平" },
    { label: "1.1em", desc: "標準行內圖示" },
    { label: "1.25em", desc: "微放大強調" },
    { label: "1.5em", desc: "標題／醒目圖示" },
    { label: "1.8em", desc: "大型裝飾圖示" },
  ];

  const BLOCK_TEMPLATES = [
    { label: "secret", desc: "機密鎖定區塊 :::secret[KEY]", insert: ':::secret[KEY] "已鎖定內容"\n\n:::', caretOffset: 10, caretLen: 3 },
    { label: "stealth", desc: "偽裝替換區塊 :::stealth[KEY]", insert: ":::stealth[KEY]\n表面內容\n---\n真實內容\n:::", caretOffset: 11, caretLen: 3 },
    { label: "highlight", desc: "重點高光框 :::highlight", insert: ":::highlight UPDATED\n重點內容\n:::", caretOffset: 21, caretLen: 4 },
    { label: "details", desc: "折疊詳細區塊 :::details", insert: ":::details 點擊展開說明\n詳細內容\n:::", caretOffset: 11, caretLen: 6 },
    { label: "callout", desc: "提示框 :::callout", insert: ":::callout info\n提示內容\n:::", caretOffset: 16, caretLen: 4 },
  ];

  const SLASH_BUILTINS = [
    { label: "/vertical", badge: "容器", desc: "直書容器（預設縮排）", insert: '<div class="vertical-wrapper">\n\n</div>', caretOffset: 31 },
    { label: "/vertical-flat", badge: "容器", desc: "直書容器（不縮排 data-indent=false）", insert: '<div class="vertical-wrapper" data-indent="false">\n\n</div>', caretOffset: 51 },
    { label: "/svg", badge: "圖示", desc: "插入行內 SVG 圖示 :svg[]:", insert: ":svg[]:", caretOffset: 5, retrigger: true },
    { label: "/br", badge: "排版", desc: "強制換行 <br />", insert: "<br />" },
    { label: "/secret", badge: "互動", desc: "機密鎖定區塊 :::secret[KEY]", insert: ':::secret[KEY] "已鎖定內容"\n\n:::', caretOffset: 10, caretLen: 3 },
    { label: "/stealth", badge: "互動", desc: "偽裝替換區塊 :::stealth[KEY]", insert: ":::stealth[KEY]\n表面內容\n---\n真實內容\n:::", caretOffset: 11, caretLen: 3 },
    { label: "/ruby", badge: "互動", desc: "注音標註 ^^文字|注音|ja^^", insert: "^^文字|注音|ja^^", caretOffset: 2, caretLen: 2 },
    { label: "/spoiler", badge: "互動", desc: "防雷黑幕 ||文字||", insert: "||防雷內容||", caretOffset: 2, caretLen: 4 },
    { label: "/key", badge: "互動", desc: "授與金鑰 ++[KEY:名稱]高光文字++", insert: "++[KEY:名稱]高光文字++", caretOffset: 7, caretLen: 2, retrigger: true },
    { label: "/btn", badge: "連結", desc: '實體按鈕 [文字](網址 "btn btn-fill")', insert: '[按鈕文字](https:// "btn btn-fill")', caretOffset: 1, caretLen: 4 },
  ];

  let enabled = true;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "0") enabled = false;
  } catch {}

  let isComposing = false;
  let activeEl = null;
  let activeState = null; // { items, activeIndex, sigHtml, replaceStart, replaceEnd }
  let dismissedPosKey = "";
  let popupEl = null;
  let mirrorEl = null;

  function escHtml(s) { return window.azuEsc(s); }

  function isMarkdownEditor(el) {
    if (!el || el.readOnly || el.disabled) return false;
    if (el.id === "f_md") return true;
    if (el.tagName === "TEXTAREA") {
      const k = el.getAttribute("data-vb-k") || el.getAttribute("data-vbt-k") || "";
      if (k === "text" || k === "body") return true;
    }
    return false;
  }

  function isSvgOnlyField(el) {
    return !!(el && !el.readOnly && !el.disabled && (el.id === "f_title" || el.id === "f_desc"));
  }

  function getKnownKeys() {
    try {
      const raw = (typeof treeData !== "undefined" && treeData && Array.isArray(treeData.known_keys))
        ? treeData.known_keys
        : [];
      const sorted = (typeof sortKeysNewestFirst === "function") ? sortKeysNewestFirst(raw) : raw.slice();
      return sorted.filter((k) => !/^READ:/i.test(String(k || "").trim()));
    } catch {
      return [];
    }
  }

  function extractLastConditionToken(inner) {
    const s = String(inner || "");
    let splitAt = 0;
    const re = /&&|\|\||[+(]/g;
    let m;
    while ((m = re.exec(s)) !== null) {
      splitAt = m.index + m[0].length;
    }
    const tail = s.slice(splitAt);
    const leadingWs = tail.length - tail.trimStart().length;
    return {
      token: tail.trimStart(),
      tokenStartOffset: splitAt + leadingWs,
    };
  }

  function getConditionKeyCompletions(query, closeBracket) {
    const rawItems = typeof window.azuQueryConditionKeyItems === "function"
      ? window.azuQueryConditionKeyItems(query)
      : rankFilter(getKnownKeys(), query, (k) => k, 20).map((k) => ({ value: k, label: k, meta: "專案既有金鑰", kind: "key" }));
    return rawItems.slice(0, 28).map((it) => {
      const isTierStep = Boolean(it.keepOpen);
      const badge = it.isBack ? "返回" : (it.kind && it.kind.startsWith("read_") ? "READ" : "KEY");
      return {
        label: it.label || it.value,
        badge,
        desc: it.meta || "",
        insert: isTierStep ? it.value : (it.value + closeBracket),
        retrigger: isTierStep,
      };
    });
  }

  function getLocalMedia() {
    try {
      const media = (typeof currentItem !== "undefined" && currentItem && Array.isArray(currentItem.media))
        ? currentItem.media
        : [];
      return media
        .map((m) => (typeof m === "string" ? m : String((m && m.name) || "")))
        .filter(Boolean);
    } catch {
      return [];
    }
  }

  function getCustomSnippets() {
    try {
      const arr = typeof window.csLoadSnippets === "function"
        ? window.csLoadSnippets()
        : JSON.parse(localStorage.getItem(SNIPPETS_KEY) || "[]");
      return Array.isArray(arr) ? arr.filter((s) => s && s.name && s.body) : [];
    } catch {
      return [];
    }
  }

  function mediaBadge(name) {
    const ext = String(name).split(".").pop().toLowerCase();
    if (/^(png|jpe?g|gif|webp|avif|svg)$/.test(ext)) return "IMG";
    if (ext === "pdf") return "PDF";
    if (/^(mp4|webm|mov)$/.test(ext)) return "VIDEO";
    if (/^(mp3|wav|ogg|m4a|flac)$/.test(ext)) return "AUDIO";
    return "FILE";
  }

  function rankFilter(list, query, getKey, limit) {
    const q = String(query || "").trim().toLowerCase();
    const out = [];
    const prefix = [];
    const sub = [];
    for (const item of list) {
      const key = String(getKey(item) || "").toLowerCase();
      if (!q) {
        out.push(item);
      } else if (key.startsWith(q)) {
        prefix.push(item);
      } else if (key.includes(q)) {
        sub.push(item);
      }
    }
    const merged = q ? prefix.concat(sub) : out;
    return limit ? merged.slice(0, limit) : merged;
  }

  function buildContext(el) {
    const fullMode = isMarkdownEditor(el);
    const svgOnly = isSvgOnlyField(el);
    if (!fullMode && !svgOnly) return null;

    const val = el.value || "";
    const pos = el.selectionStart;
    if (pos == null || el.selectionEnd !== pos) return null;

    const before = val.slice(0, pos);
    const after = val.slice(pos);
    const lineStart = before.lastIndexOf("\n") + 1;
    const lineBefore = before.slice(lineStart);

    // 1. :svg[name|color|size]:
    const svgMatch = before.match(/:svg\[([^\]\n]*)$/);
    if (svgMatch) {
      const inner = svgMatch[1];
      const parts = inner.split("|");
      const hasClose = /^[^\]\n]*\]:/.test(after);
      const closeTail = hasClose ? "" : "]:";

      if (parts.length === 1) {
        const q = parts[0];
        const svgMap = (window.AZU_SVGS && typeof window.AZU_SVGS === "object") ? window.AZU_SVGS : {};
        const keys = rankFilter(Object.keys(svgMap), q, (k) => k, 32);
        return {
          sigHtml: ':svg[<b>name</b> | color | size]:',
          replaceStart: pos - q.length,
          replaceEnd: pos,
          items: keys.map((k) => ({
            label: k,
            desc: "站內圖示",
            svg: svgMap[k],
            insert: k + closeTail,
            caretOffset: k.length + closeTail.length,
          })),
        };
      }
      if (parts.length === 2) {
        const q = parts[1];
        const items = rankFilter(COLOR_ALIASES, q, (c) => c.label + " " + c.desc, 12).map((c) => ({
          label: c.label,
          desc: c.desc,
          swatch: c.swatch,
          insert: c.label + closeTail,
          caretOffset: c.label.length + closeTail.length,
        }));
        return {
          sigHtml: ':svg[name | <b>color</b> <span class="cs-is-dim">(別名或任意 CSS 色值)</span> | size]:',
          replaceStart: pos - q.length,
          replaceEnd: pos,
          items,
        };
      }
      if (parts.length === 3) {
        const q = parts[2];
        const items = rankFilter(SIZE_PRESETS, q, (s) => s.label, 10).map((s) => ({
          label: s.label,
          desc: s.desc,
          insert: s.label + closeTail,
          caretOffset: s.label.length + closeTail.length,
        }));
        return {
          sigHtml: ':svg[name | color | <b>size</b> <span class="cs-is-dim">(em / rem / px)</span>]:',
          replaceStart: pos - q.length,
          replaceEnd: pos,
          items,
        };
      }
      return null;
    }

    if (!fullMode) return null;

    // 2a. :::secret[KEY] or :::stealth[KEY]
    const blockKeyMatch = lineBefore.match(/^:::\s*(secret|stealth)\[([^\]\n]*)$/i);
    if (blockKeyMatch) {
      const kind = blockKeyMatch[1].toLowerCase();
      const inner = blockKeyMatch[2];
      const { token, tokenStartOffset } = extractLastConditionToken(inner);
      const innerStart = pos - inner.length;
      const closeBracket = after.startsWith("]") ? "" : "]";
      return {
        sigHtml: `:::${escHtml(kind)}[<b>KEY / READ:專案:文章</b>] ${kind === "secret" ? '"遮罩文字"' : ""}`,
        replaceStart: innerStart + tokenStartOffset,
        replaceEnd: pos,
        items: getConditionKeyCompletions(token, closeBracket),
      };
    }

    // 2b. Line-start ::: block syntax
    const blockMatch = lineBefore.match(/^:::\s*([a-zA-Z]*)$/);
    if (blockMatch) {
      const q = blockMatch[1];
      const items = rankFilter(BLOCK_TEMPLATES, q, (b) => b.label + " " + b.desc, 10).map((b) => ({
        label: ":::" + b.label,
        badge: "區塊",
        desc: b.desc,
        insert: b.insert,
        caretOffset: b.caretOffset,
        caretLen: b.caretLen || 0,
      }));
      return {
        sigHtml: ':::<b>區塊類型</b> <span class="cs-is-dim">(secret / stealth / highlight / details / callout)</span>',
        replaceStart: lineStart,
        replaceEnd: pos,
        items,
      };
    }

    // 3a. ++[KEY:name|SILENT]文字++
    const keySilentMatch = before.match(/\+\+\[\s*KEY:([^\]\|\n]+)\|([^\]\n]*)$/i);
    if (keySilentMatch) {
      const q = keySilentMatch[2];
      const closeTail = after.startsWith("]") ? "" : "]";
      const items = rankFilter([{ label: "SILENT", desc: "靜默授與金鑰（不顯示解鎖通知）" }], q, (x) => x.label, 5).map((x) => ({
        label: x.label,
        badge: "旗標",
        desc: x.desc,
        insert: x.label + closeTail,
      }));
      return {
        sigHtml: '++[KEY:名稱 | <b>SILENT</b>]高光文字++',
        replaceStart: pos - q.length,
        replaceEnd: pos,
        items,
      };
    }

    const keyMatch = before.match(/\+\+\[\s*KEY:([^\]\|\n]*)$/i);
    if (keyMatch) {
      const q = keyMatch[1];
      const closeTail = after.startsWith("]") ? "" : "]";
      const keys = rankFilter(getKnownKeys(), q, (k) => k, 20);
      return {
        sigHtml: '++[KEY:<b>金鑰名稱</b> <span class="cs-is-dim">| SILENT</span>]高光文字++',
        replaceStart: pos - q.length,
        replaceEnd: pos,
        items: keys.map((k) => ({
          label: k,
          badge: "KEY",
          desc: "專案既有金鑰",
          insert: k + closeTail,
        })),
      };
    }

    if (/(?:^|[^\+])\+\+$/.test(before) && !after.startsWith("++")) {
      return {
        sigHtml: '++<b>文字</b>++ <span class="cs-is-dim">或</span> ++[KEY:<b>名稱</b>|SILENT]高光文字++',
        replaceStart: pos - 2,
        replaceEnd: pos,
        items: [
          { label: "++高光文字++", badge: "高光", desc: "螢光標記", insert: "++高光文字++", caretOffset: 2, caretLen: 4 },
          { label: "++[KEY:名稱]高光文字++", badge: "金鑰", desc: "閱讀後授與金鑰", insert: "++[KEY:]高光文字++", caretOffset: 7, retrigger: true },
          { label: "++[KEY:名稱|SILENT]高光文字++", badge: "金鑰", desc: "靜默授與金鑰", insert: "++[KEY:|SILENT]高光文字++", caretOffset: 7, retrigger: true },
        ],
      };
    }

    // 3b. !![KEY] "cover" content !! or ??[KEY] "cover" content ??
    const inlineSecKey = before.match(/(\!\!|\?\?)\[([^\]\n]*)$/);
    if (inlineSecKey) {
      const isStealth = inlineSecKey[1] === "??";
      const inner = inlineSecKey[2];
      const { token, tokenStartOffset } = extractLastConditionToken(inner);
      const innerStart = pos - inner.length;
      const closeBracket = after.startsWith("]") ? "" : "]";
      return {
        sigHtml: isStealth
          ? '??[<b>KEY / READ:專案:文章</b>] "表面文字" 真實內容 ??'
          : '!![<b>KEY / READ:專案:文章</b>] "遮罩文字" 機密內容 !!',
        replaceStart: innerStart + tokenStartOffset,
        replaceEnd: pos,
        items: getConditionKeyCompletions(token, closeBracket),
      };
    }

    if (/(?:^|[^!])!!$/.test(before) && !after.startsWith("!!")) {
      return {
        sigHtml: '!![<b>KEY / READ:專案:文章</b>] "遮罩文字" 機密內容 !!',
        replaceStart: pos - 2,
        replaceEnd: pos,
        items: [
          { label: '!![KEY] "已鎖定" 機密內容 !!', badge: "機密", desc: "行內鎖定文字", insert: '!![] "已鎖定" 機密內容 !!', caretOffset: 3, retrigger: true },
        ],
      };
    }

    if (/(?:^|[^?])\?\?$/.test(before) && !after.startsWith("??")) {
      return {
        sigHtml: '??[<b>KEY / READ:專案:文章</b>] "表面文字" 真實內容 ??',
        replaceStart: pos - 2,
        replaceEnd: pos,
        items: [
          { label: '??[KEY] "表面文字" 真實內容 ??', badge: "偽裝", desc: "解鎖前後顯示不同文字", insert: '??[] "表面文字" 真實內容 ??', caretOffset: 3, retrigger: true },
        ],
      };
    }

    // 3c. ^^文字|注音|lang^^
    const rubyMatch = before.match(/\^\^([^\^\n]*)$/);
    if (rubyMatch) {
      const parts = rubyMatch[1].split("|");
      const closeTail = after.startsWith("^^") ? "" : "^^";
      if (parts.length === 1) {
        return {
          sigHtml: '^^<b>文字</b> | 注音 | lang^^',
          replaceStart: pos,
          replaceEnd: pos,
          items: [],
        };
      }
      if (parts.length === 2) {
        return {
          sigHtml: '^^文字 | <b>注音</b> | lang^^',
          replaceStart: pos,
          replaceEnd: pos,
          items: [],
        };
      }
      if (parts.length === 3) {
        const q = parts[2];
        const langs = [
          { label: "ja", desc: "日文假名注音" },
          { label: "zh", desc: "中文注音／拼音" },
        ];
        return {
          sigHtml: '^^文字 | 注音 | <b>lang</b> <span class="cs-is-dim">(ja / zh)</span>^^',
          replaceStart: pos - q.length,
          replaceEnd: pos,
          items: rankFilter(langs, q, (x) => x.label, 5).map((x) => ({
            label: x.label,
            badge: "語系",
            desc: x.desc,
            insert: x.label + closeTail,
          })),
        };
      }
    }

    // 3d. ||防雷||
    if (/(?:^|[^|])\|\|$/.test(before) && !after.startsWith("||")) {
      return {
        sigHtml: '||<b>防雷遮罩文字</b>||',
        replaceStart: pos - 2,
        replaceEnd: pos,
        items: [
          { label: "||防雷文字||", badge: "防雷", desc: "點擊顯示黑幕內容", insert: "||防雷內容||", caretOffset: 2, caretLen: 4 },
        ],
      };
    }

    // 4a. Button link title: [text](url "btn ...")
    const btnTitleMatch = before.match(/(?:^|[^!])\[[^\]\n]*\]\([^)\s\n]+\s+"([^"\n]*)$/);
    if (btnTitleMatch) {
      const q = btnTitleMatch[1];
      const btns = [
        { label: "btn", desc: "外框實體按鈕" },
        { label: "btn btn-fill", desc: "主色填滿按鈕" },
        { label: "btn btn-danger", desc: "警示紅按鈕" },
      ];
      return {
        sigHtml: '[文字](網址 "<b>按鈕樣式</b>")',
        replaceStart: pos - q.length,
        replaceEnd: pos,
        items: rankFilter(btns, q, (b) => b.label + " " + b.desc, 6).map((b) => ({
          label: b.label,
          badge: "按鈕",
          desc: b.desc,
          insert: b.label + (after.startsWith('"') ? "" : '"'),
        })),
      };
    }

    // 4b. Media URL params ? / #
    const mediaParamMatch = before.match(/!?\[[^\]\n]*\]\([^)\s\n]+([?#][^)\s\n]*)$/);
    if (mediaParamMatch) {
      const q = mediaParamMatch[1];
      const presets = [
        { label: "?h=450", desc: "PDF 內嵌高度 (px)" },
        { label: "?w=600&h=400", desc: "指定寬高 (px)" },
        { label: "?ar=16/9", desc: "指定畫面比例" },
        { label: "#poster=", desc: "影片封面圖路徑" },
      ];
      return {
        sigHtml: '媒體參數：<span class="cs-is-dim">?h=450 / ?w=&h= / ?ar= / #poster=</span>',
        replaceStart: pos - q.length,
        replaceEnd: pos,
        items: rankFilter(presets, q, (p) => p.label + " " + p.desc, 8).map((p) => ({
          label: p.label,
          badge: "參數",
          desc: p.desc,
          insert: p.label,
        })),
      };
    }

    // 4c. Local media filename inside ![...](...) or [...](...)
    const mediaFileMatch = before.match(/!?\[[^\]\n]*\]\(([^)\s?#\n]*)$/);
    if (mediaFileMatch) {
      const q = mediaFileMatch[1];
      const files = rankFilter(getLocalMedia(), q, (f) => f, 20);
      if (files.length) {
        return {
          sigHtml: '本地媒體檔案 <span class="cs-is-dim">(目前文章資料夾)</span>',
          replaceStart: pos - q.length,
          replaceEnd: pos,
          items: files.map((f) => ({
            label: f,
            badge: mediaBadge(f),
            desc: "目前資料夾檔案",
            insert: f,
          })),
        };
      }
    }

    // 4d. Image alt layout keywords ![float-...]
    const imgAltMatch = before.match(/!\[([^\]\|\n]*)$/);
    if (imgAltMatch) {
      const q = imgAltMatch[1];
      const opts = [
        { label: "float-right", desc: "右浮動文繞圖（無圖說）", insert: "float-right" },
        { label: "float-left", desc: "左浮動文繞圖（無圖說）", insert: "float-left" },
        { label: "float-right|圖說", desc: "右浮動文繞圖＋圖說", insert: "float-right|圖說", caretOffset: 12, caretLen: 2 },
        { label: "float-left|圖說", desc: "左浮動文繞圖＋圖說", insert: "float-left|圖說", caretOffset: 11, caretLen: 2 },
      ];
      const items = rankFilter(opts, q, (o) => o.label + " " + o.desc, 6);
      if (items.length || !q) {
        return {
          sigHtml: '![<b>float-left / float-right | 圖說</b>](檔名)',
          replaceStart: pos - q.length,
          replaceEnd: pos,
          items,
        };
      }
    }

    // 5. Line-start / slash commands (+ user Snippets)
    const slashMatch = lineBefore.match(/^\s*(\/[^\s\n]*)$/);
    if (slashMatch) {
      const token = slashMatch[1];
      const snippetItems = getCustomSnippets().map((sn) => ({
        label: "/" + sn.name,
        badge: "片段",
        desc: String(sn.body).replace(/\s+/g, " ").slice(0, 42),
        insert: sn.body,
      }));
      const all = SLASH_BUILTINS.concat(snippetItems);
      const items = rankFilter(all, token, (x) => x.label + " " + x.desc, 16);
      if (items.length) {
        return {
          sigHtml: '斜線指令 <span class="cs-is-dim">（輸入關鍵字篩選，Enter / Tab 插入）</span>',
          replaceStart: pos - token.length,
          replaceEnd: pos,
          items,
        };
      }
    }

    return null;
  }

  function ensurePopup() {
    if (popupEl) return popupEl;
    popupEl = document.createElement("div");
    popupEl.id = "csIntellisensePopup";
    popupEl.className = "cs-is-popup";
    popupEl.setAttribute("role", "listbox");
    popupEl.hidden = true;
    popupEl.addEventListener("mousedown", (e) => {
      // Keep focus on textarea and prevent document-level dismiss before retrigger
      e.preventDefault();
      e.stopPropagation();
      const row = e.target.closest(".cs-is-item");
      if (!row || !activeState) return;
      const idx = Number(row.dataset.idx);
      if (Number.isFinite(idx)) {
        activeState.activeIndex = idx;
        acceptCurrent();
      }
    });
    document.body.appendChild(popupEl);
    return popupEl;
  }

  function getCaretViewportRect(el, pos) {
    if (!mirrorEl) {
      mirrorEl = document.createElement("div");
      mirrorEl.className = "cs-is-mirror";
      document.body.appendChild(mirrorEl);
    }
    const cs = window.getComputedStyle(el);
    const props = [
      "boxSizing", "width", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
      "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
      "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight",
      "tabSize", "textTransform", "textIndent", "wordBreak", "overflowWrap",
    ];
    for (const p of props) mirrorEl.style[p] = cs[p];
    mirrorEl.style.whiteSpace = el.tagName === "INPUT" ? "pre" : "pre-wrap";

    const textBefore = (el.value || "").slice(0, pos);
    mirrorEl.textContent = textBefore;
    const span = document.createElement("span");
    span.textContent = "\u200b";
    mirrorEl.appendChild(span);

    const elRect = el.getBoundingClientRect();
    const spanTop = span.offsetTop - (el.scrollTop || 0);
    const spanLeft = span.offsetLeft - (el.scrollLeft || 0);
    const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 14) * 1.45;
    return {
      left: elRect.left + Math.max(0, Math.min(elRect.width - 16, spanLeft)),
      top: elRect.top + Math.max(0, Math.min(elRect.height, spanTop)),
      lineHeight: lh,
    };
  }

  function positionPopup(el, pos) {
    const pop = ensurePopup();
    const caret = getCaretViewportRect(el, pos);
    const popW = Math.min(340, window.innerWidth - 16);
    const left = Math.max(8, Math.min(window.innerWidth - popW - 8, Math.round(caret.left)));
    pop.style.left = left + "px";

    const popH = pop.offsetHeight || 180;
    const belowTop = Math.round(caret.top + caret.lineHeight + 6);
    if (belowTop + popH <= window.innerHeight - 8 || caret.top - popH - 6 < 8) {
      pop.style.top = Math.min(window.innerHeight - 40, Math.max(8, belowTop)) + "px";
    } else {
      pop.style.top = Math.max(8, Math.round(caret.top - popH - 6)) + "px";
    }
  }

  function renderPopup() {
    const pop = ensurePopup();
    if (!activeEl || !activeState) {
      pop.hidden = true;
      return;
    }
    const { sigHtml, items, activeIndex } = activeState;
    if (!sigHtml && !items.length) {
      pop.hidden = true;
      return;
    }
    const sigPart = sigHtml ? `<div class="cs-is-sig">${sigHtml}</div>` : "";
    const listPart = items.length
      ? `<div class="cs-is-list">${items.map((it, idx) => {
          const ico = it.svg
            ? `<span class="cs-is-ico">${it.svg}</span>`
            : it.swatch
              ? `<span class="cs-is-swatch" style="background:${escHtml(it.swatch)};"></span>`
              : it.badge
                ? `<span class="cs-is-badge">${escHtml(it.badge)}</span>`
                : "";
          return `<div class="cs-is-item${idx === activeIndex ? " active" : ""}" role="option" aria-selected="${idx === activeIndex}" data-idx="${idx}">${ico}<span class="cs-is-lbl">${escHtml(it.label)}</span><span class="cs-is-desc">${escHtml(it.desc || "")}</span></div>`;
        }).join("")}</div>`
      : "";
    pop.innerHTML = sigPart + listPart;
    pop.hidden = false;
    positionPopup(activeEl, activeEl.selectionStart || 0);
    const listEl = pop.querySelector(".cs-is-list");
    const activeRow = listEl && listEl.querySelector(".cs-is-item.active");
    if (listEl && activeRow) {
      const top = activeRow.offsetTop;
      const bottom = top + activeRow.offsetHeight;
      if (top < listEl.scrollTop) listEl.scrollTop = top;
      else if (bottom > listEl.scrollTop + listEl.clientHeight) listEl.scrollTop = bottom - listEl.clientHeight;
    }
  }

  function hidePopup(rememberPos) {
    if (rememberPos && activeEl) {
      dismissedPosKey = (activeEl.id || activeEl.getAttribute("data-vb-i") || "") + ":" + (activeEl.selectionStart || 0);
    }
    activeState = null;
    if (popupEl) popupEl.hidden = true;
  }

  function updateFor(el, force) {
    if (!enabled || isComposing || !el) {
      hidePopup(false);
      return;
    }
    const posKey = (el.id || el.getAttribute("data-vb-i") || "") + ":" + (el.selectionStart || 0);
    if (!force && dismissedPosKey && dismissedPosKey === posKey) return;
    dismissedPosKey = "";

    const ctx = buildContext(el);
    if (!ctx) {
      hidePopup(false);
      return;
    }
    activeEl = el;
    activeState = {
      sigHtml: ctx.sigHtml,
      items: ctx.items || [],
      activeIndex: 0,
      replaceStart: ctx.replaceStart,
      replaceEnd: ctx.replaceEnd,
    };
    renderPopup();
  }

  function acceptCurrent() {
    if (!activeEl || !activeState || !activeState.items.length) return false;
    const item = activeState.items[activeState.activeIndex];
    if (!item) return false;

    const el = activeEl;
    const start = activeState.replaceStart;
    const end = activeState.replaceEnd;
    const text = String(item.insert || "");
    const caretStart = typeof item.caretOffset === "number" ? start + item.caretOffset : start + text.length;
    const caretEnd = caretStart + (item.caretLen || 0);

    hidePopup(false);
    if (typeof window.azuSpliceTextareaKeepScroll === "function") {
      window.azuSpliceTextareaKeepScroll(el, text, {
        focus: true,
        replaceStart: start,
        replaceEnd: end,
        caretStart,
        caretEnd,
      });
    } else {
      el.value = el.value.slice(0, start) + text + el.value.slice(end);
      try { el.setSelectionRange(caretStart, caretEnd); } catch {}
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }

    if (item.retrigger) {
      requestAnimationFrame(() => updateFor(el, true));
    }
    return true;
  }

  document.addEventListener("compositionstart", () => {
    isComposing = true;
    hidePopup(false);
  });
  document.addEventListener("compositionend", (e) => {
    isComposing = false;
    if (isMarkdownEditor(e.target) || isSvgOnlyField(e.target)) {
      updateFor(e.target, true);
    }
  });

  document.addEventListener("input", (e) => {
    if (e.isComposing) return;
    if (isMarkdownEditor(e.target) || isSvgOnlyField(e.target)) {
      updateFor(e.target, false);
    }
  });

  document.addEventListener("click", (e) => {
    if (popupEl && popupEl.contains(e.target)) return;
    if (isMarkdownEditor(e.target) || isSvgOnlyField(e.target)) {
      updateFor(e.target, false);
    } else {
      hidePopup(false);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (isComposing || e.isComposing || e.keyCode === 229) return;
    if (!activeEl || !activeState || !popupEl || popupEl.hidden) return;
    if (e.target !== activeEl) return;

    const hasItems = activeState.items.length > 0;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      hidePopup(true);
      return;
    }
    if (hasItems && e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      activeState.activeIndex = (activeState.activeIndex + 1) % activeState.items.length;
      renderPopup();
      return;
    }
    if (hasItems && e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      activeState.activeIndex = (activeState.activeIndex - 1 + activeState.items.length) % activeState.items.length;
      renderPopup();
      return;
    }
    if (hasItems && (e.key === "Enter" || e.key === "Tab") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      acceptCurrent();
    }
  }, true);

  document.addEventListener("keyup", (e) => {
    if (isComposing || e.isComposing) return;
    if (!isMarkdownEditor(e.target) && !isSvgOnlyField(e.target)) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") {
      updateFor(e.target, false);
    }
  });

  document.addEventListener("focusout", (e) => {
    if (e.target === activeEl) {
      setTimeout(() => {
        if (document.activeElement !== activeEl) hidePopup(false);
      }, 80);
    }
  });

  window.addEventListener("resize", () => {
    if (activeEl && activeState && popupEl && !popupEl.hidden) {
      positionPopup(activeEl, activeEl.selectionStart || 0);
    }
  });

  document.addEventListener("scroll", (e) => {
    if (!popupEl || popupEl.hidden || !activeEl) return;
    const t = e.target;
    if (!t || popupEl.contains(t)) return;
    const affectsActive = t === activeEl || t === document || (typeof t.contains === "function" && t.contains(activeEl));
    if (affectsActive) hidePopup(false);
  }, { capture: true, passive: true });

  // Bind toggle checkbox in topbar More drawer
  function bindToggle() {
    const chk = document.getElementById("intellisenseChk");
    if (!chk) return;
    chk.checked = enabled;
    chk.addEventListener("change", () => {
      enabled = !!chk.checked;
      try { localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0"); } catch {}
      if (!enabled) hidePopup(false);
    });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindToggle);
  } else {
    bindToggle();
  }

  window.csIntellisense = {
    isEnabled: () => enabled,
    setEnabled: (v) => {
      enabled = !!v;
      try { localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0"); } catch {}
      const chk = document.getElementById("intellisenseChk");
      if (chk) chk.checked = enabled;
      if (!enabled) hidePopup(false);
    },
    close: () => hidePopup(false),
  };
})();
