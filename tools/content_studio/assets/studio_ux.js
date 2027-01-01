/* AZUSTOCK Content Studio — Authoring UX Module
 * - Single-article Find/Replace (Ctrl+H)
 * - Live Word Count & Estimated Reading Time
 * - Heading TOC Quick Jump (Blocks + Raw + Preview sync)
 * - Clipboard Image Paste Upload (Ctrl+V)
 * - Pre-Save Sanity Checks (missing :svg[], missing local images, unknown keys)
 * - Series "Next Episode" smart field incrementer
 * - Sidebar Multi-Select Batch Metadata Staging
 */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  /* ---- 1. Word Count & Reading Time ---- */
  function computeMdStats(mdText) {
    const raw = String(mdText || "");
    const stripped = raw
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/`[^`\n]+`/g, " ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/:svg\[[^\]]+\]:/g, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/[#>*_~`|\\-]/g, " ");
    const cjk = (stripped.match(/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
    const latin = (stripped.replace(/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/g, " ").match(/[A-Za-z0-9_]+/g) || []).length;
    const total = cjk + latin;
    const lines = raw ? raw.split(/\r?\n/).length : 0;
    const minutes = total > 0 ? Math.max(1, Math.ceil(cjk / 380 + latin / 200)) : 0;
    const lv = total >= 1500 ? "LV5" : total >= 1000 ? "LV4" : total >= 100 ? "LV3" : total >= 30 ? "LV2" : "LV1";
    return { total, cjk, latin, lines, minutes, lv };
  }

  /* ---- 2. Heading TOC Extractor ---- */
  function extractHeadings(mdText) {
    const out = [];
    const lines = String(mdText || "").split(/\r?\n/);
    let inFence = false;
    lines.forEach((line, idx) => {
      if (/^\s*(?:```|~~~)/.test(line)) { inFence = !inFence; return; }
      if (inFence) return;
      const m = line.match(/^(#{1,4})\s+(.+?)\s*#*$/);
      if (m) {
        const clean = m[2].replace(/:svg\[[^\]]+\]:/g, "").replace(/[*_`~]/g, "").trim();
        out.push({ level: m[1].length, text: clean || m[2].trim(), line: idx });
      }
    });
    return out;
  }

  function refreshEditorUxBar(mdText) {
    const statsEl = $("csWordStats");
    if (statsEl) {
      const s = computeMdStats(mdText);
      statsEl.textContent = `${s.total.toLocaleString()} 字 (${s.lv}) · ${s.lines} 行 · 約 ${s.minutes} 分鐘`;
      statsEl.title = `中文／日韓字元 ${s.cjk} + 英數詞彙 ${s.latin}`;
    }
    const tocSel = $("csTocJumpSelect");
    if (tocSel) {
      const hs = extractHeadings(mdText);
      const prev = tocSel.value;
      tocSel.innerHTML = `<option value="">大綱跳轉 (${hs.length})</option>` + hs.map((h, i) => {
        const indent = "\u00A0".repeat((h.level - 1) * 2);
        const label = h.text.length > 28 ? h.text.slice(0, 27) + "…" : h.text;
        return `<option value="${i}:${h.line}">${indent}H${h.level} ${label.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</option>`;
      }).join("");
      if (prev && Array.from(tocSel.options).some((o) => o.value === prev)) tocSel.value = "";
    }
  }

  /* ---- 3. Single-Article Find & Replace ---- */
  let findCursor = 0;

  function openFindBar(focusReplace) {
    const bar = $("csFindBar");
    if (!bar) return;
    let selText = "";
    const active = document.activeElement;
    if (active && (active.tagName === "TEXTAREA" || active.tagName === "INPUT") && active.id !== "csFindInput" && active.id !== "csReplaceInput") {
      const s = active.selectionStart ?? 0;
      const e = active.selectionEnd ?? 0;
      if (e > s) selText = String(active.value || "").slice(s, e);
    } else if (window.getSelection) {
      selText = String(window.getSelection().toString() || "");
    }
    selText = selText.trim();
    if (selText && !selText.includes("\n") && selText.length <= 80 && $("csFindInput")) {
      $("csFindInput").value = selText;
      findCursor = 0;
    }
    bar.style.display = "flex";
    const inp = $(focusReplace && selText ? "csReplaceInput" : (focusReplace && $("csFindInput") && $("csFindInput").value ? "csReplaceInput" : "csFindInput"));
    if (inp) { inp.focus(); inp.select(); }
    updateFindCount();
  }

  function closeFindBar() {
    const bar = $("csFindBar");
    if (bar) bar.style.display = "none";
  }

  function getFindMatches(text, needle, caseSensitive) {
    if (!needle) return [];
    const src = caseSensitive ? text : text.toLowerCase();
    const q = caseSensitive ? needle : needle.toLowerCase();
    const hits = [];
    let pos = 0;
    while (pos <= src.length) {
      const i = src.indexOf(q, pos);
      if (i < 0) break;
      hits.push(i);
      pos = i + Math.max(1, q.length);
    }
    return hits;
  }

  function updateFindCount() {
    const cntEl = $("csFindCount");
    const needle = ($("csFindInput") && $("csFindInput").value) || "";
    const cs = Boolean($("csFindCase") && $("csFindCase").checked);
    const md = typeof window.csGetDraftMd === "function" ? window.csGetDraftMd() : "";
    const hits = getFindMatches(md, needle, cs);
    if (cntEl) cntEl.textContent = needle ? `${hits.length} 處` : "";
    return hits;
  }

  function findNextInArticle() {
    const needle = ($("csFindInput") && $("csFindInput").value) || "";
    if (!needle) return;
    const cs = Boolean($("csFindCase") && $("csFindCase").checked);
    const md = typeof window.csGetDraftMd === "function" ? window.csGetDraftMd() : "";
    const hits = getFindMatches(md, needle, cs);
    if (!hits.length) { if (window.csToast) window.csToast("找不到符合的文字", true); return; }
    let idx = hits.findIndex((p) => p >= findCursor);
    if (idx < 0) idx = 0;
    const start = hits[idx];
    const end = start + needle.length;
    findCursor = end;
    if (typeof window.csRevealMdRange === "function") window.csRevealMdRange(start, end);
    const cntEl = $("csFindCount");
    if (cntEl) cntEl.textContent = `${idx + 1} / ${hits.length}`;
  }

  function replaceInArticle(all) {
    const needle = ($("csFindInput") && $("csFindInput").value) || "";
    if (!needle) return;
    const rep = ($("csReplaceInput") && $("csReplaceInput").value) ?? "";
    const cs = Boolean($("csFindCase") && $("csFindCase").checked);
    const md = typeof window.csGetDraftMd === "function" ? window.csGetDraftMd() : "";
    const hits = getFindMatches(md, needle, cs);
    if (!hits.length) { if (window.csToast) window.csToast("沒有可取代的項目", true); return; }
    let nextMd = md;
    let count = 0;
    if (all) {
      let out = "";
      let last = 0;
      for (const h of hits) {
        out += md.slice(last, h) + rep;
        last = h + needle.length;
        count++;
      }
      out += md.slice(last);
      nextMd = out;
    } else {
      let idx = hits.findIndex((p) => p >= Math.max(0, findCursor - needle.length));
      if (idx < 0) idx = 0;
      const start = hits[idx];
      nextMd = md.slice(0, start) + rep + md.slice(start + needle.length);
      findCursor = start + rep.length;
      count = 1;
    }
    if (typeof window.csApplyDraftMd === "function") window.csApplyDraftMd(nextMd, `單篇取代 (${count} 處)`);
    updateFindCount();
    if (window.csToast) window.csToast(`已取代 ${count} 處`);
  }

  /* ---- 4. Series "Next Episode" Smart Incrementer ---- */
  function bumpTrailingNumber(str) {
    if (typeof str !== "string" || !str) return str;
    // Match #11 (e.g. "#11 一個人", "StoryOFDiary#11|SILENT") or |10 (e.g. "StoryOFDiary|10")
    if (/#\d+/.test(str)) {
      return str.replace(/#(\d+)/, (_, n) => "#" + String(Number(n) + 1));
    }
    if (/\|\d+(?=$|[\s,|&])/.test(str)) {
      return str.replace(/\|(\d+)(?=$|[\s,|&])/, (_, n) => "|" + String(Number(n) + 1));
    }
    if (/\d+$/.test(str)) {
      return str.replace(/(\d+)$/, (_, n) => String(Number(n) + 1).padStart(n.length, "0"));
    }
    return str;
  }

  function buildNextEpisodeDetail(srcDetail, nextOrder, fallbackTitle) {
    const out = JSON.parse(JSON.stringify(srcDetail || {}));
    const origTitle = String(out.title || fallbackTitle || "").trim();
    if (/^#\d+/.test(origTitle)) {
      out.title = origTitle.replace(/^#(\d+).*$/, (_, n) => `#${Number(n) + 1} `);
    } else {
      out.title = `#${nextOrder} `;
    }
    delete out.order;
    delete out.date;
    if (typeof out.key === "string" && out.key.trim()) {
      out.key = out.key.split(",").map((s) => bumpTrailingNumber(s.trim())).join(", ");
    } else if (Array.isArray(out.key)) {
      out.key = out.key.map((s) => bumpTrailingNumber(String(s || "")));
    }
    if (typeof out.required_key === "string" && out.required_key.trim()) {
      out.required_key = out.required_key.replace(/[^|&\s]+(?:\|\d+)?/g, (tok) => bumpTrailingNumber(tok));
    } else if (Array.isArray(out.required_key)) {
      out.required_key = out.required_key.map((s) => bumpTrailingNumber(String(s || "")));
    }
    if (out.sensitive && typeof out.sensitive === "object" && !Array.isArray(out.sensitive)) {
      const bumpSensToken = (raw) => {
        const s = String(raw || "").trim();
        return /^READ:/i.test(s) ? s : bumpTrailingNumber(s);
      };
      const nextSens = {};
      for (const [k, v] of Object.entries(out.sensitive)) {
        if (typeof v === "string" && v.trim()) {
          nextSens[k] = v.split(",").map(bumpSensToken).join(", ");
        } else if (Array.isArray(v)) {
          nextSens[k] = v.map(bumpSensToken);
        } else {
          nextSens[k] = v;
        }
      }
      out.sensitive = nextSens;
    }
    return out;
  }

  /* ---- 5. Pre-Save Sanity Checks ---- */
  function buildProjectArticleIndex(treeData) {
    const map = new Map(); // lowerProjId -> { exact: string, articles: Map<lowerArtId, exactArtId>, groups: Map<lowerGrpId, exactGrpId> }
    if (!treeData || !Array.isArray(treeData.categories)) return map;
    for (const c of treeData.categories) {
      for (const p of c.projects || []) {
        const pExact = String(p.id || p.folder || "").trim();
        const pLow = pExact.toLowerCase();
        if (!pLow) continue;
        if (!map.has(pLow)) map.set(pLow, { exact: pExact, articles: new Map(), groups: new Map() });
        const rec = map.get(pLow);
        if (p.groups && typeof p.groups === "object") {
          for (const gExact of Object.keys(p.groups)) {
            const gLow = String(gExact || "").trim().toLowerCase();
            if (gLow && !rec.groups.has(gLow)) rec.groups.set(gLow, String(gExact).trim());
          }
        }
        for (const a of p.articles || []) {
          const aExact = String(a.id || a.folder || "").trim();
          const aLow = aExact.toLowerCase();
          if (aLow && !rec.articles.has(aLow)) rec.articles.set(aLow, aExact);
          const ag = String(a.group || "").trim();
          if (ag && !rec.groups.has(ag.toLowerCase())) rec.groups.set(ag.toLowerCase(), ag);
        }
      }
    }
    return map;
  }

  function stripMdCode(md) {
    return String(md || "").replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]+`/g, "");
  }

  function flattenKeyConditionTokens(val, allowComma = false) {
    const out = [];
    const sepRe = allowComma ? /,|\|\||[+&]/ : /\|\||[+&]/;
    const walk = (item) => {
      if (Array.isArray(item)) { item.forEach(walk); return; }
      if (typeof item !== "string") return;
      item.split(sepRe).forEach((part) => {
        const tok = part.trim().replace(/^\(+|\)+$/g, "").trim();
        if (tok) out.push(tok);
      });
    };
    walk(val);
    return out;
  }

  function validateReadVirtualKey(rawToken, projArticleMap) {
    const clean = String(rawToken || "").trim().replace(/\|\s*SILENT\s*$/i, "").trim();
    if (!/^READ:/i.test(clean)) return null;
    const body = clean.slice(5).trim();
    if (!body) return "缺少專案與文章目標";
    const splitProjTarget = (s) => {
      const atIdx = s.indexOf("@");
      if (atIdx === -1) return { pId: s.trim(), gId: null, valid: Boolean(s.trim()) };
      const pId = s.slice(0, atIdx).trim();
      const gId = s.slice(atIdx + 1).trim();
      return { pId, gId, valid: Boolean(pId && gId && !gId.includes("@")) };
    };
    const checkProjAndGroup = (pId, gId, tail) => {
      if (!projArticleMap.size) return null;
      const entry = projArticleMap.get(pId.toLowerCase());
      if (!entry) return `找不到專案 "${pId}"`;
      if (entry.exact !== pId) return `大小寫不符，正確為 "READ:${entry.exact}${gId ? "@" + gId : ""}${tail}"`;
      if (gId) {
        const exactGrp = entry.groups && entry.groups.get(gId.toLowerCase());
        if (!exactGrp) return `專案 "${pId}" 找不到群組 "${gId}"`;
        if (exactGrp !== gId) return `大小寫不符，正確為 "READ:${entry.exact}@${exactGrp}${tail}"`;
      }
      return null;
    };
    const threshMatch = body.match(/^([^:|]+)\|(\d+)$/);
    if (threshMatch) {
      const target = splitProjTarget(threshMatch[1]);
      const count = parseInt(threshMatch[2], 10);
      if (!target.valid) return "專案或群組名稱格式無效";
      if (count < 1) return "篇數門檻須 >= 1";
      return checkProjAndGroup(target.pId, target.gId, `|${count}`);
    }
    const colonIdx = body.indexOf(":");
    if (colonIdx === -1) return "格式應為 READ:<proj>:<art>、READ:<proj>[@<group>]|<N> 或 READ:<proj>[@<group>]:*";
    const target = splitProjTarget(body.slice(0, colonIdx));
    const aId = body.slice(colonIdx + 1).trim();
    if (!target.valid || !aId) return "缺少專案、群組或文章 ID";
    if (target.gId && aId !== "*") return "指定 @群組 時僅支援 :* 或 |<N>";
    const pgErr = checkProjAndGroup(target.pId, target.gId, `:${aId}`);
    if (pgErr) return pgErr;
    if (projArticleMap.size && aId !== "*") {
      const entry = projArticleMap.get(target.pId.toLowerCase());
      const exactArt = entry.articles.get(aId.toLowerCase());
      if (!exactArt) return `專案 "${target.pId}" 找不到文章 "${aId}"`;
      if (exactArt !== aId) return `大小寫不符，正確為 "READ:${entry.exact}:${exactArt}"`;
    }
    return null;
  }

  function runPreSaveChecks(stagedDrafts, treeData, currentItem) {
    const warnings = [];
    const svgMap = (window.AZU_SVGS && typeof window.AZU_SVGS === "object") ? window.AZU_SVGS : null;
    const knownKeys = new Set();
    const addKnownKey = (raw) => {
      const s = String(raw || "").trim().replace(/\|\s*SILENT\s*$/i, "").trim();
      if (!s || /^READ:/i.test(s)) return;
      knownKeys.add(s);
      const base = s.split("#")[0].trim();
      if (base) knownKeys.add(base);
    };
    if (Array.isArray(treeData && treeData.known_keys)) {
      treeData.known_keys.forEach(addKnownKey);
    }
    const projArticleMap = buildProjectArticleIndex(treeData);

    // Collect newly granted keys in staged drafts (detail.key + inline ++[KEY:...] / ++KEY:... in index.md)
    for (const st of stagedDrafts.values()) {
      const gk = st && st.detail && st.detail.key;
      const arr = Array.isArray(gk) ? gk : (typeof gk === "string" ? gk.split(",") : []);
      arr.forEach(addKnownKey);
      const stMd = String((st && st.md) || "");
      if (stMd) {
        const cleanedMd = stripMdCode(stMd);
        const inlineKeyRe = /\+\+(?:\[\s*KEY:([^\]\n]+)\]|KEY:([^+\n]+))/gi;
        let km;
        while ((km = inlineKeyRe.exec(cleanedMd)) !== null) {
          addKnownKey(km[1] || km[2]);
        }
      }
    }

    for (const [relPath, st] of stagedDrafts.entries()) {
      const md = String((st && st.md) || "");
      const detail = (st && st.detail) || {};
      const label = detail.title || relPath.split("/").pop() || relPath;

      // 5a. Check :svg[name...]: against AZU_SVGS
      if (svgMap && md) {
        const cleaned = stripMdCode(md);
        const badSvgs = new Set();
        const re = /:svg\[([A-Za-z_][A-Za-z0-9_-]*)(?:\|[^\]]*)?\]:/g;
        let m;
        while ((m = re.exec(cleaned)) !== null) {
          if (!Object.prototype.hasOwnProperty.call(svgMap, m[1])) badSvgs.add(m[1]);
        }
        if (badSvgs.size) {
          warnings.push(`「${label}」引用了不存在的 SVG 圖示：${Array.from(badSvgs).join(", ")}`);
        }
      }

      // 5b. Check local image references for currently loaded item (where media list is known)
      if (currentItem && currentItem.rel_path === relPath && Array.isArray(currentItem.media) && md) {
        const mediaSet = new Set(currentItem.media.map((x) => String(x.name || x || "").toLowerCase()));
        const missingImgs = new Set();
        const imgRe = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
        let m;
        while ((m = imgRe.exec(md)) !== null) {
          const src = m[1].trim();
          if (!src || /^(?:https?:|data:|\/|\.\.)/i.test(src)) continue;
          const base = src.split("?")[0].split("#")[0].replace(/^\.\//, "");
          if (base && !mediaSet.has(base.toLowerCase())) {
            // Also accept .webp <-> .png fallback pair
            const altPng = base.replace(/\.webp$/i, ".png").toLowerCase();
            const altWebp = base.replace(/\.(png|jpe?g)$/i, ".webp").toLowerCase();
            if (!mediaSet.has(altPng) && !mediaSet.has(altWebp)) missingImgs.add(base);
          }
        }
        if (missingImgs.size) {
          warnings.push(`「${label}」引用了資料夾內找不到的圖片：${Array.from(missingImgs).join(", ")}`);
        }
      }

      const inspectConditionTokens = (tokens, unknownSet, badReadArr) => {
        tokens.forEach((tok) => {
          if (/^READ:/i.test(tok)) {
            const err = validateReadVirtualKey(tok, projArticleMap);
            if (err) badReadArr.push(`${tok}（${err}）`);
            return;
          }
          const base = tok.replace(/\|\s*SILENT\s*$/i, "").replace(/\|\d+$/, "").split("#")[0].trim();
          if (base && knownKeys.size && !knownKeys.has(base)) unknownSet.add(tok);
        });
      };

      // 5c. Check sensitive bypass keys (physical & READ:)
      if (detail.sensitive && typeof detail.sensitive === "object" && !Array.isArray(detail.sensitive)) {
        const unknownBypass = new Set();
        const badSensRead = [];
        for (const v of Object.values(detail.sensitive)) {
          inspectConditionTokens(flattenKeyConditionTokens(v, true), unknownBypass, badSensRead);
        }
        if (unknownBypass.size) {
          warnings.push(`「${label}」敏感略過金鑰尚未出現在現有金鑰庫：${Array.from(unknownBypass).join(", ")}`);
        }
        if (badSensRead.length) {
          warnings.push(`「${label}」敏感略過條件中的 READ: 虛擬金鑰無效：${badSensRead.join("、")}`);
        }
      }

      // 5d. Validate required_key (physical & READ: with strict case check)
      if (detail.required_key) {
        const unknownReq = new Set();
        const badReqRead = [];
        inspectConditionTokens(flattenKeyConditionTokens(detail.required_key), unknownReq, badReqRead);
        if (unknownReq.size) {
          warnings.push(`「${label}」解鎖條件 (required_key) 的金鑰尚未出現在現有金鑰庫：${Array.from(unknownReq).join(", ")}`);
        }
        if (badReqRead.length) {
          warnings.push(`「${label}」解鎖條件 (required_key) 中的 READ: 虛擬金鑰無效：${badReqRead.join("、")}`);
        }
      }

      // 5d-2. Validate inline & block Markdown secret conditions (!![...] / ??[...] / :::secret[...] / :::stealth[...])
      if (md) {
        const cleanedForSec = stripMdCode(md);
        const secTokens = [];
        const secRe = /(?:::secret|::stealth|!!|\?\?)\[([^\]\n]+)\]/gi;
        let sm;
        while ((sm = secRe.exec(cleanedForSec)) !== null) {
          secTokens.push(...flattenKeyConditionTokens(sm[1]));
        }
        if (secTokens.length) {
          const unknownMd = new Set();
          const badMdRead = [];
          inspectConditionTokens(secTokens, unknownMd, badMdRead);
          if (unknownMd.size) {
            warnings.push(`「${label}」內文機密語法的金鑰尚未出現在現有金鑰庫：${Array.from(unknownMd).join(", ")}`);
          }
          if (badMdRead.length) {
            warnings.push(`「${label}」內文機密語法中的 READ: 虛擬金鑰無效：${badMdRead.join("、")}`);
          }
        }
      }

      // 5e. Guardrail: READ: virtual keys must not be placed in detail.key (grant field)
      if (detail.key) {
        const grantArr = Array.isArray(detail.key) ? detail.key : (typeof detail.key === "string" ? detail.key.split(",") : []);
        const badGrantRead = grantArr.map((x) => String(x || "").trim()).filter((x) => /^READ:/i.test(x));
        if (badGrantRead.length) {
          warnings.push(`「${label}」的授予金鑰 (key) 不應包含 READ: 虛擬金鑰（${badGrantRead.join(", ")}），請改填於解鎖條件 (required_key) 或敏感略過條件。`);
        }
      }
    }
    return warnings;
  }

  /* ---- 7. Wire UI Controls ---- */
  function bindUxControls() {
    const findBtn = $("csFindReplaceBtn");
    if (findBtn) findBtn.addEventListener("click", () => {
      const bar = $("csFindBar");
      if (bar && bar.style.display !== "none") closeFindBar();
      else openFindBar(false);
    });
    const closeBtn = $("csFindCloseBtn");
    if (closeBtn) closeBtn.addEventListener("click", closeFindBar);
    const findInp = $("csFindInput");
    if (findInp) {
      findInp.addEventListener("input", () => { findCursor = 0; updateFindCount(); });
      findInp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); findNextInArticle(); }
        else if (e.key === "Escape") { e.preventDefault(); closeFindBar(); }
      });
    }
    const repInp = $("csReplaceInput");
    if (repInp) {
      repInp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); replaceInArticle(false); }
        else if (e.key === "Escape") { e.preventDefault(); closeFindBar(); }
      });
    }
    const caseCb = $("csFindCase");
    if (caseCb) caseCb.addEventListener("change", updateFindCount);
    const nextBtn = $("csFindNextBtn");
    if (nextBtn) nextBtn.addEventListener("click", findNextInArticle);
    const repOneBtn = $("csReplaceOneBtn");
    if (repOneBtn) repOneBtn.addEventListener("click", () => replaceInArticle(false));
    const repAllBtn = $("csReplaceAllBtn");
    if (repAllBtn) repAllBtn.addEventListener("click", () => replaceInArticle(true));

    const tocSel = $("csTocJumpSelect");
    if (tocSel) {
      tocSel.addEventListener("change", () => {
        const val = tocSel.value;
        if (!val) return;
        const [hIdxStr, lineStr] = val.split(":");
        if (typeof window.csJumpToHeading === "function") {
          window.csJumpToHeading(Number(hIdxStr), Number(lineStr));
        }
        tocSel.value = "";
      });
    }

    const prevArtBtn = $("csPrevArtBtn");
    if (prevArtBtn) prevArtBtn.addEventListener("click", () => {
      if (typeof window.csNavigateSibling === "function") window.csNavigateSibling(-1);
    });
    const nextArtBtn = $("csNextArtBtn");
    if (nextArtBtn) nextArtBtn.addEventListener("click", () => {
      if (typeof window.csNavigateSibling === "function") window.csNavigateSibling(1);
    });

    function openQuickOpenModal() {
      const existing = document.getElementById("csQuickOpenBg");
      if (existing) { existing.remove(); return; }
      const td = typeof window.csGetTreeData === "function" ? window.csGetTreeData() : null;
      if (!td) return;
      const items = [];
      for (const c of td.categories || []) {
        items.push({ kind: "分類", title: c.title || c.folder, crumb: c.rel_path, rel: c.rel_path, tags: (c.tags || []).join(" ") });
        for (const p of c.projects || []) {
          items.push({ kind: "專案", title: p.title || p.folder, crumb: `${c.title || c.folder} / ${p.folder}`, rel: p.rel_path, tags: (p.tags || []).join(" ") });
          for (const a of p.articles || []) {
            items.push({ kind: "文章", title: a.title || a.folder, crumb: `${c.title || c.folder} / ${p.title || p.folder}`, rel: a.rel_path, tags: (a.tags || []).join(" ") });
          }
        }
      }
      const bg = document.createElement("div");
      bg.id = "csQuickOpenBg";
      bg.className = "cs-qo-bg";
      bg.innerHTML = `
        <div class="cs-qo-box" role="dialog" aria-label="快速跳轉項目">
          <input class="inp cs-qo-inp" id="csQoInput" placeholder="輸入關鍵字快速跳轉分類、專案、文章或標籤… (↑↓ 選擇・Enter 開啟・Esc 關閉)" autocomplete="off" />
          <div class="cs-qo-list" id="csQoList"></div>
        </div>`;
      document.body.appendChild(bg);
      const inp = bg.querySelector("#csQoInput");
      const listEl = bg.querySelector("#csQoList");
      let activeIdx = 0;
      let filtered = items.slice(0, 60);
      const close = () => { document.removeEventListener("keydown", onKey, true); bg.remove(); };
      const pick = (it) => {
        if (!it) return;
        close();
        if (typeof selectItem === "function") selectItem(it.rel);
      };
      const render = () => {
        const q = inp.value.trim().toLowerCase();
        const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
        filtered = items.filter((it) => {
          if (!tokens.length) return true;
          const hay = `${it.title} ${it.crumb} ${it.rel} ${it.tags} ${it.kind}`.toLowerCase();
          return tokens.every((tk) => hay.includes(tk));
        }).slice(0, 60);
        if (activeIdx >= filtered.length) activeIdx = Math.max(0, filtered.length - 1);
        if (!filtered.length) {
          listEl.innerHTML = `<div class="cs-qo-empty">找不到符合條件的項目</div>`;
          return;
        }
        listEl.innerHTML = filtered.map((it, i) => `
          <button type="button" class="cs-qo-item${i === activeIdx ? " active" : ""}" data-qo-idx="${i}">
            <span class="cs-qo-kind">${esc(it.kind)}</span>
            <span class="cs-qo-main">
              <span class="cs-qo-title">${esc(it.title)}</span>
              <span class="cs-qo-crumb">${esc(it.crumb)}</span>
            </span>
          </button>`).join("");
        const act = listEl.querySelector(".cs-qo-item.active");
        if (act) act.scrollIntoView({ block: "nearest" });
      };
      const onKey = (ev) => {
        if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); close(); return; }
        if (ev.key === "ArrowDown") { ev.preventDefault(); if (filtered.length) { activeIdx = (activeIdx + 1) % filtered.length; render(); } return; }
        if (ev.key === "ArrowUp") { ev.preventDefault(); if (filtered.length) { activeIdx = (activeIdx - 1 + filtered.length) % filtered.length; render(); } return; }
        if (ev.key === "Enter") { ev.preventDefault(); pick(filtered[activeIdx]); }
      };
      inp.addEventListener("input", () => { activeIdx = 0; render(); });
      listEl.addEventListener("click", (ev) => {
        const btn = ev.target.closest("[data-qo-idx]");
        if (btn) pick(filtered[Number(btn.dataset.qoIdx)]);
      });
      bg.addEventListener("click", (ev) => { if (ev.target === bg) close(); });
      document.addEventListener("keydown", onKey, true);
      render();
      inp.focus();
    }

    document.addEventListener("keydown", (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const ae = document.activeElement;
        const tag = (ae && ae.tagName || "").toLowerCase();
        const inField = tag === "input" || tag === "textarea" || tag === "select" || (ae && ae.isContentEditable);
        const anyModal = document.querySelector(".modal-bg.open, .st-modal-backdrop, #csQuickOpenBg");
        if (!inField && !anyModal && e.key.toLowerCase() === "n" && typeof window.csQuickAddAfterCurrent === "function") {
          e.preventDefault();
          window.csQuickAddAfterCurrent();
          return;
        }
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          if (inField) return;
          if (!anyModal && typeof window.csReorderCurrentSibling === "function") {
            e.preventDefault();
            window.csReorderCurrentSibling(e.key === "ArrowUp" ? -1 : 1);
          }
          return;
        }
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          if (inField) return;
          if (!anyModal && $("editorBody") && $("editorBody").style.display !== "none" && typeof window.csNavigateSibling === "function") {
            e.preventDefault();
            window.csNavigateSibling(e.key === "ArrowLeft" ? -1 : 1);
          }
        }
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "k" && !e.shiftKey) {
        e.preventDefault();
        openQuickOpenModal();
        return;
      }
      if (k === "h") {
        if ($("editorBody") && $("editorBody").style.display !== "none") {
          e.preventDefault();
          if (typeof window.csSetEditorTab === "function") window.csSetEditorTab("content");
          openFindBar(true);
        }
      }
    });

  }

  window.StudioUX = {
    computeMdStats,
    extractHeadings,
    refreshEditorUxBar,
    openFindBar,
    closeFindBar,
    buildNextEpisodeDetail,
    runPreSaveChecks,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindUxControls);
  } else {
    bindUxControls();
  }
})();
