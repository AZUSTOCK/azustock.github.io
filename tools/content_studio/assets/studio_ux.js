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
      const nextSens = {};
      for (const [k, v] of Object.entries(out.sensitive)) {
        if (typeof v === "string" && v.trim()) {
          nextSens[k] = v.split(",").map((s) => bumpTrailingNumber(s.trim())).join(", ");
        } else if (Array.isArray(v)) {
          nextSens[k] = v.map((s) => bumpTrailingNumber(String(s || "")));
        } else {
          nextSens[k] = v;
        }
      }
      out.sensitive = nextSens;
    }
    return out;
  }

  /* ---- 5. Pre-Save Sanity Checks ---- */
  function runPreSaveChecks(stagedDrafts, treeData, currentItem) {
    const warnings = [];
    const svgMap = (window.AZU_SVGS && typeof window.AZU_SVGS === "object") ? window.AZU_SVGS : null;
    const knownKeys = new Set(Array.isArray(treeData && treeData.known_keys) ? treeData.known_keys : []);

    // Collect newly granted keys in staged drafts so we don't false-positive on brand-new keys
    for (const st of stagedDrafts.values()) {
      const gk = st && st.detail && st.detail.key;
      const arr = Array.isArray(gk) ? gk : (typeof gk === "string" ? gk.split(",") : []);
      arr.forEach((x) => { const s = String(x || "").trim(); if (s) knownKeys.add(s); });
    }

    for (const [relPath, st] of stagedDrafts.entries()) {
      const md = String((st && st.md) || "");
      const detail = (st && st.detail) || {};
      const label = detail.title || relPath.split("/").pop() || relPath;

      // 5a. Check :svg[name...]: against AZU_SVGS
      if (svgMap && md) {
        const cleaned = md.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]+`/g, "");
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

      // 5c. Check sensitive bypass keys against known_keys (skip fragment expressions like KEY|10)
      if (detail.sensitive && typeof detail.sensitive === "object" && !Array.isArray(detail.sensitive) && knownKeys.size) {
        const unknownBypass = new Set();
        for (const v of Object.values(detail.sensitive)) {
          const arr = Array.isArray(v) ? v : (typeof v === "string" ? v.split(",") : []);
          arr.forEach((raw) => {
            const k = String(raw || "").trim();
            if (!k || k.includes("|")) return; // fragment threshold or modifier
            if (!knownKeys.has(k)) unknownBypass.add(k);
          });
        }
        if (unknownBypass.size) {
          warnings.push(`「${label}」敏感略過金鑰尚未出現在現有金鑰庫：${Array.from(unknownBypass).join(", ")}`);
        }
      }
    }
    return warnings;
  }

  /* ---- 6. Clipboard Image Paste Handler ---- */
  function attachClipboardImagePaste() {
    const handlePaste = async (e) => {
      const ta = e.target;
      if (!ta || ta.tagName !== "TEXTAREA") return;
      if (ta.id !== "f_md" && !ta.closest("#visualBlocksMount")) return;
      const items = e.clipboardData && e.clipboardData.items;
      if (!items || !items.length) return;
      const imgFiles = [];
      const ts = new Date();
      const stamp = `${ts.getFullYear()}${String(ts.getMonth() + 1).padStart(2, "0")}${String(ts.getDate()).padStart(2, "0")}_${String(ts.getHours()).padStart(2, "0")}${String(ts.getMinutes()).padStart(2, "0")}${String(ts.getSeconds()).padStart(2, "0")}`;
      let seq = 1;
      for (const item of Array.from(items)) {
        if (item.kind === "file" && item.type && item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (!blob) continue;
          const ext = (item.type.split("/")[1] || "png").replace("jpeg", "jpg").replace(/[^a-z0-9]/gi, "") || "png";
          const fname = (blob.name && blob.name !== "image.png") ? blob.name : `paste_${stamp}${seq > 1 ? "_" + seq : ""}.${ext}`;
          seq++;
          imgFiles.push(new File([blob], fname, { type: blob.type || "image/png" }));
        }
      }
      if (!imgFiles.length) return;
      e.preventDefault();
      if (typeof window.csUploadAndInsertImages === "function") {
        await window.csUploadAndInsertImages(imgFiles, ta);
      }
    };
    document.addEventListener("paste", handlePaste);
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

    attachClipboardImagePaste();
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
