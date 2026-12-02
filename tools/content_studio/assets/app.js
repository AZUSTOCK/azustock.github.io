/* Azustock Content Studio — 核心狀態、樹狀目錄、Metadata/Tracker、暫存與預覽主控台 */

let CSRF = window.__AZU_CSRF_TOKEN__ || "";
const $ = (id) => document.getElementById(id);

let treeData = null;
let currentItem = null;
let draftDetail = null;
let draftMd = null;
let mdEditorMode = "blocks";
let parsedBlocks = [];
let selectedBlockIdx = -1;
let pvInspectOn = false;
let previewPwaMode = false;
let pendingRestoreScrollY = 0;
let foldedBlockIndices = new Set();
let selectedTreePath = "";
let selectedTagIdx = -1;
let collapsedPaletteCats = new Set();
const stagedDrafts = new Map(); // rel_path -> { detail, md, origDetail, origMd, title, autoCoverName }
let confirmDiffList = [];
let activeConfirmIdx = 0;
let activeFilter = "all";
let isDirty = false;
let previewReady = false;
let previewTheme = "dark";
let sidebarMode = "tree";
let sidebarCollapsed = false;
let collapsedPaths = new Set();
let unlockedCustomKeys = new Set();

let undoStack = [];
let redoStack = [];
let lastSnapshot = null;
let savedSnapshot = null;
let histTimer = null;
const MAX_HISTORY = 50;

/* ---- Unified Helpers ---- */
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
}
function svgIcon(key, fallback = "") {
  const raw = window.AZU_SVGS && window.AZU_SVGS[key];
  if (typeof raw === "string" && raw.trim().startsWith("<svg")) return `<span class="ico-svg">${raw}</span>`;
  return fallback;
}
function hydrateUserSvgs(root = document) {
  const map = window.AZU_SVGS || {};
  root.querySelectorAll("[data-svg]").forEach((el) => {
    const raw = map[el.dataset.svg];
    if (typeof raw === "string" && raw.trim().startsWith("<svg")) el.innerHTML = raw;
  });
}
function toast(msg, isErr = false) {
  const el = $("toast"); el.textContent = msg; el.className = "toast show" + (isErr ? " err" : "");
  clearTimeout(toast._t); toast._t = setTimeout(() => { el.className = "toast"; }, 2800);
}
async function refreshSessionToken() {
  try {
    const r = await fetch("/api/session", { cache: "no-store" });
    if (!r.ok) return false;
    const d = await r.json();
    if (d && d.csrf_token) { CSRF = d.csrf_token; return true; }
  } catch {}
  return false;
}
async function apiPost(path, payload = {}, _retried = false) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Content-Studio-Token": CSRF },
    body: JSON.stringify(payload),
  });
  if (res.status === 403 && !_retried && await refreshSessionToken()) return apiPost(path, payload, true);
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `請求失敗 (${res.status})`);
  return data;
}
function draftStoreKey(relPath) { return "azu_cs_draft:" + String(relPath || ""); }
function saveLocalDraft() {
  if (!currentItem || !isDirty) return;
  try { sessionStorage.setItem(draftStoreKey(currentItem.rel_path), JSON.stringify({ detail: draftDetail, md: draftMd, ts: Date.now() })); } catch {}
}
function clearLocalDraft(relPath) {
  try { sessionStorage.removeItem(draftStoreKey(relPath || (currentItem && currentItem.rel_path))); } catch {}
}
function snapshotStr() { return JSON.stringify({ detail: draftDetail, md: draftMd }); }
function updateUndoButtons() { $("undoBtn").disabled = !undoStack.length; $("redoBtn").disabled = !redoStack.length; }
function resetHistory() { undoStack = []; redoStack = []; lastSnapshot = snapshotStr(); savedSnapshot = lastSnapshot; updateUndoButtons(); }
function syncDirtyFromState() { setDirty(Boolean(currentItem && savedSnapshot !== null && snapshotStr() !== savedSnapshot)); }
function commitHistory() {
  clearTimeout(histTimer);
  if (!draftDetail) return;
  const cur = snapshotStr();
  if (lastSnapshot !== null && cur !== lastSnapshot) {
    undoStack.push(lastSnapshot);
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack = [];
    lastSnapshot = cur;
    updateUndoButtons();
  }
}
function scheduleHistory() { clearTimeout(histTimer); histTimer = setTimeout(commitHistory, 250); }
function updateStageButtons() {
  const count = stagedDrafts.size;
  const pill = $("dirtyPill");
  if (count > 0) {
    pill.textContent = `暫存變更 (${count})`;
    pill.className = "pill dirty";
  } else {
    pill.textContent = "已同步";
    pill.className = "pill saved";
  }
  $("saveBtn").disabled = count === 0;
  $("saveBtnLabel").textContent = count > 1 ? `檢查並套用 (${count})` : "檢查變更並套用";
  $("discardStageBtn").disabled = !(currentItem && stagedDrafts.has(currentItem.rel_path));
}

function setDirty(flag) {
  isDirty = flag;
  if (currentItem) {
    if (flag) {
      const existing = stagedDrafts.get(currentItem.rel_path);
      stagedDrafts.set(currentItem.rel_path, {
        detail: JSON.parse(JSON.stringify(draftDetail || {})),
        md: draftMd,
        origDetail: existing ? existing.origDetail : JSON.parse(JSON.stringify(currentItem.detail || {})),
        origMd: existing ? existing.origMd : currentItem.md_text,
        title: (draftDetail && draftDetail.title) || currentItem.folder,
        autoCoverName: currentItem.auto_cover_name || "",
      });
    } else {
      stagedDrafts.delete(currentItem.rel_path);
    }
  }
  updateStageButtons();
  renderTree();
}

function markChanged(activeIdx = -1, actionLabel = "") {
  syncDirtyFromState(); scheduleHistory(); checkDeprecatedSyntax(); if (isDirty) saveLocalDraft(); else clearLocalDraft(); pushPreview(activeIdx, actionLabel);
}

function resolveMediaPreviewSrc(rawSrc) {
  const s = String(rawSrc || "").trim();
  if (!s) return "";
  if (/^(https?:|data:|\/media\/)/i.test(s)) return s;
  const clean = s.split("#")[0].split("?")[0].replace(/^\.\//, "");
  if (clean.startsWith("projects/") || clean.startsWith("assets/")) return "/media/" + encodeURI(clean);
  const rel = currentItem ? currentItem.rel_path : "";
  return "/media/" + encodeURI((rel ? rel + "/" : "") + clean);
}


/* ---- Sidebar Collapse & Mode Switch ---- */
function setSidebarMode(mode) {
  sidebarMode = mode === "palette" ? "palette" : "tree";
  if (sidebarMode === "palette") renderPalette();
  $("tabTreeBtn").classList.toggle("active-mode", sidebarMode === "tree");
  $("tabPaletteBtn").classList.toggle("active-mode", sidebarMode === "palette");
  $("sidebarTreeView").style.display = sidebarMode === "tree" ? "flex" : "none";
  $("sidebarPaletteView").style.display = sidebarMode === "palette" ? "flex" : "none";
  $("switchSidebarModeLabel").textContent = sidebarMode === "tree" ? "積木面板" : "文章目錄";
}
function setSidebarCollapsed(flag) {
  sidebarCollapsed = Boolean(flag);
  $("leftSidebar").classList.toggle("collapsed", sidebarCollapsed);
  $("toggleSidebarLabel").textContent = sidebarCollapsed ? "展開側欄" : "收合側欄";
  const ico = $("toggleSidebarBtn").querySelector(".ico-svg");
  if (ico) ico.style.transform = sidebarCollapsed ? "rotate(180deg)" : "";
}
$("toggleSidebarBtn").addEventListener("click", () => setSidebarCollapsed(!sidebarCollapsed));
$("switchSidebarModeBtn").addEventListener("click", () => {
  if (sidebarCollapsed) setSidebarCollapsed(false);
  setSidebarMode(sidebarMode === "tree" ? "palette" : "tree");
});
$("tabTreeBtn").addEventListener("click", () => setSidebarMode("tree"));
$("tabPaletteBtn").addEventListener("click", () => setSidebarMode("palette"));

/* ---- Resizable Preview Column ---- */
(() => {
  try {
    const savedW = Number(localStorage.getItem("azu_cs_preview_w"));
    if (savedW >= 260 && savedW <= 1200) document.documentElement.style.setProperty("--preview-w", savedW + "px");
  } catch {}
  const resizer = $("previewResizer");
  let dragging = false;
  resizer.addEventListener("mousedown", (e) => {
    e.preventDefault(); dragging = true; resizer.classList.add("dragging"); document.body.classList.add("resizing-col");
  });
  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const w = Math.max(260, Math.min(window.innerWidth * 0.68, window.innerWidth - e.clientX));
    document.documentElement.style.setProperty("--preview-w", Math.round(w) + "px");
  });
  window.addEventListener("mouseup", () => {
    if (!dragging) return;
    dragging = false; resizer.classList.remove("dragging"); document.body.classList.remove("resizing-col");
    try {
      const w = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--preview-w"), 10);
      if (w) localStorage.setItem("azu_cs_preview_w", String(w));
    } catch {}
  });
})();

/* ---- Collapsible Zones & Sub-Sections ---- */
document.querySelectorAll(".zone-card > .zone-head").forEach((hdr) => {
  hdr.addEventListener("click", () => { const z = hdr.closest(".zone-card"); if (z) z.classList.toggle("collapsed"); });
});
document.querySelectorAll("#editorBody .sec > .sec-head").forEach((hdr) => {
  hdr.addEventListener("click", () => { const s = hdr.closest(".sec"); if (s) s.classList.toggle("collapsed"); });
});

/* ---- Tree (with User Folder & Doc SVGs) ---- */
function tagColor(rawTag) {
  const base = String(rawTag || "").split(":")[0].toUpperCase();
  const entry = ((treeData && treeData.status_tags) || {})[base];
  if (typeof entry === "string" && entry.startsWith("#")) return entry;
  if (entry && typeof entry.color === "string" && entry.color.startsWith("#")) return entry.color;
  return "#334155";
}
function matchesFilter(node) {
  const q = $("treeSearch").value.trim().toLowerCase();
  if (activeFilter === "pinned" && !node.pinned) return false;
  if (activeFilter === "hidden" && !node.hidden) return false;
  if (activeFilter === "locked" && !node.required_key) return false;
  if (activeFilter === "sensitive" && !node.sensitive) return false;
  if (!q) return true;
  return [node.title, node.folder, node.description, ...(node.tags || [])].join(" ").toLowerCase().includes(q);
}

function renderRowHtml(node, indentCls, hasChildren) {
  const active = currentItem && currentItem.rel_path === node.rel_path ? " active" : "";
  const selTree = selectedTreePath === node.rel_path ? " selected-tree" : "";
  const isCol = collapsedPaths.has(node.rel_path);
  const chev = hasChildren
    ? `<button type="button" class="tree-chev${isCol ? " collapsed" : ""}" data-chev-path="${esc(node.rel_path)}" title="展開／收合">▾</button>`
    : `<span style="width:18px;flex-shrink:0;"></span>`;
  const fallbackSvg = node.kind === "article" ? svgIcon("docIcon", "MD") : svgIcon("folderClosed", "DIR");
  const thumb = node.cover_url
    ? `<img class="tree-thumb" src="${esc(node.cover_url)}" alt="" />`
    : `<div class="tree-thumb">${fallbackSvg}</div>`;
  const badges = [];
  if (stagedDrafts.has(node.rel_path)) badges.push('<span class="mini staged">● 已暫存</span>');
  if (node.order !== undefined && node.order !== null && node.order !== "") badges.push(`<span class="mini">#${esc(node.order)}</span>`);
  if (node.group) { const gc = node.group_color || "#c4b5fd"; badges.push(`<span class="mini" style="color:${esc(gc)};border-color:${esc(gc)}88;background:${esc(gc)}1f;">${esc(node.group_title || node.group)}</span>`); }
  if (node.pinned) badges.push(`<span class="mini" title="置頂">${svgIcon("pinSmall", "📌")}置頂</span>`);
  if (node.hidden) badges.push('<span class="mini">隱藏</span>');
  if (node.required_key) badges.push(`<span class="mini" title="${esc(node.required_key)}">${svgIcon("lockSm", "🔑")} ${esc(node.required_key)}</span>`);
  if (node.sensitive) badges.push(`<span class="mini" style="color:#fbbf24;border-color:rgba(245,158,11,0.45);" title="敏感警告">${svgIcon("warning", "⚠")}敏感</span>`);
  if (node.pending_webp) badges.push('<span class="mini" style="color:#fbbf24;">待轉</span>');
  return `
    <div class="tree-row ${indentCls}${active}${selTree}" data-open-path="${esc(node.rel_path)}" role="button" tabindex="0">
      ${chev}${thumb}
      <div class="tree-meta">
        <div class="tree-title">${esc(node.title)}</div>
        ${badges.length ? `<div class="tree-badges">${badges.join("")}</div>` : ""}
      </div>
      <button type="button" class="tree-open-btn" data-launch-path="${esc(node.rel_path)}" title="開啟並切換至積木面板">開啟</button>
    </div>`;
}

function renderTree() {
  if (!treeData) return;
  const chunks = [];
  for (const cat of treeData.categories || []) {
    const projBlocks = [];
    for (const p of cat.projects || []) {
      const arts = (p.articles || []).filter(matchesFilter);
      const pCol = collapsedPaths.has(p.rel_path);
      if (matchesFilter(p) || arts.length) {
        const artHtml = arts.map((a) => renderRowHtml(a, "indent-2", false)).join("");
        projBlocks.push(
          renderRowHtml(p, "indent-1", (p.articles || []).length > 0) +
          (artHtml ? `<div class="tree-children${pCol ? " collapsed" : ""}">${artHtml}</div>` : "")
        );
      }
    }
    if (activeFilter === "all" || projBlocks.length) {
      const cCol = collapsedPaths.has(cat.rel_path);
      chunks.push(
        `<div class="tree-group">` +
        renderRowHtml(cat, "", (cat.projects || []).length > 0) +
        `<div class="tree-children${cCol ? " collapsed" : ""}">${projBlocks.join("")}</div>` +
        `</div>`
      );
    }
  }
  $("treeContainer").innerHTML = chunks.join("") || '<div style="color:var(--muted);font-size:12px;">找不到符合條件的項目。</div>';
}

$("treeContainer").addEventListener("click", (e) => {
  const chev = e.target.closest("[data-chev-path]");
  if (chev) {
    e.stopPropagation();
    const p = chev.dataset.chevPath;
    if (collapsedPaths.has(p)) collapsedPaths.delete(p); else collapsedPaths.add(p);
    renderTree();
    return;
  }
  const launch = e.target.closest("[data-launch-path]");
  if (launch) {
    e.stopPropagation();
    selectedTreePath = launch.dataset.launchPath;
    selectItem(launch.dataset.launchPath, true);
    return;
  }
  const row = e.target.closest("[data-open-path]");
  if (row && row.dataset.openPath) {
    const p = row.dataset.openPath;
    if (selectedTreePath === p) {
      selectedTreePath = "";
      renderTree();
    } else {
      selectedTreePath = p;
      selectItem(p, false);
    }
  }
});
$("treeContainer").addEventListener("dblclick", (e) => {
  const row = e.target.closest("[data-open-path]");
  if (row && row.dataset.openPath) {
    selectedTreePath = row.dataset.openPath;
    selectItem(row.dataset.openPath, true);
  }
});

/* ---- Sensitive, Tags, Keys, Media ---- */
function normalizeSensitiveMap(raw) {
  if (!raw) return {};
  if (typeof raw === "object" && !Array.isArray(raw)) {
    const out = {};
    for (const [k, v] of Object.entries(raw)) if (v !== false) out[k.trim().toUpperCase()] = v;
    return out;
  }
  if (Array.isArray(raw)) {
    const out = {};
    raw.forEach((v) => { if (String(v).trim()) out[String(v).trim().toUpperCase()] = true; });
    return out;
  }
  if (raw === true) return { DEFAULT: true };
  const out = {};
  String(raw).split(/[,+&]|\|\|/).forEach((v) => { if (v.trim()) out[v.trim().toUpperCase()] = true; });
  return out;
}
function writeSensitiveMap(mapObj) {
  if (!Object.keys(mapObj).length) delete draftDetail.sensitive;
  else draftDetail.sensitive = mapObj;
  renderSensitiveList(); markChanged(-1, "已更新敏感規則");
}
function parseSensitiveBypass(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return true;
  if (s.includes(",") && !s.includes("&&") && !s.includes("||")) {
    const arr = s.split(",").map((x) => x.trim()).filter(Boolean);
    return arr.length > 1 ? arr : (arr[0] || true);
  }
  return s;
}
function formatSensitiveBypass(v) {
  if (v === true || v === null || v === undefined) return "";
  if (Array.isArray(v)) return v.join(", ");
  return String(v);
}
function buildSensitiveBypassOptions(currentSel) {
  const keys = collectKnownKeys();
  const opts = [`<option value="" ${currentSel === "" ? "selected" : ""}>一律警告（無略過條件）</option>`];
  for (const k of keys) {
    opts.push(`<option value="${esc(k)}" ${currentSel === k ? "selected" : ""}>金鑰：${esc(k)}</option>`);
  }
  opts.push(`<option value="__CUSTOM__" ${currentSel === "__CUSTOM__" ? "selected" : ""}>自訂條件...</option>`);
  return opts.join("");
}
function syncSensBypassAddUI() {
  const sel = $("sensBypassSelect");
  const inp = $("sensBypassInput");
  if (!sel || !inp) return;
  const cur = sel.value || "";
  sel.innerHTML = buildSensitiveBypassOptions(cur);
  const isCustom = sel.value === "__CUSTOM__";
  inp.style.display = isCustom ? "block" : "none";
  if (!isCustom) inp.value = "";
}
function renderSensitiveList() {
  const keys = collectKnownKeys();
  const entries = Object.entries(normalizeSensitiveMap(draftDetail.sensitive));
  $("sensList").innerHTML = entries.map(([k, v]) => {
    const formatted = formatSensitiveBypass(v);
    const selVal = !formatted ? "" : (keys.includes(formatted) ? formatted : "__CUSTOM__");
    const isCustom = selVal === "__CUSTOM__";
    return `
    <div class="sens-row" style="flex-wrap:wrap;">
      <strong style="color:#fbbf24;min-width:74px;">${svgIcon("warning", "⚠")} ${esc(k)}</strong>
      <select class="sel" data-edit-sens-sel="${esc(k)}" style="min-width:145px;padding:4px 8px;font-size:11.5px;">${buildSensitiveBypassOptions(selVal)}</select>
      <input class="inp" list="knownKeysList" data-edit-sens-custom="${esc(k)}" value="${esc(isCustom ? formatted : "")}" placeholder="自訂金鑰（逗號=OR 或 && / ||）" style="flex:1;min-width:140px;padding:4px 8px;font-size:11.5px;display:${isCustom ? "block" : "none"};" />
      <button type="button" class="btn small danger" data-del-sens="${esc(k)}">刪除</button>
    </div>`;
  }).join("") || '<div style="font-size:11.5px;color:var(--muted);">未設定敏感頁面警告</div>';
  $("sensList").querySelectorAll("[data-edit-sens-sel]").forEach((sel) => {
    sel.addEventListener("change", () => {
      const k = sel.dataset.editSensSel;
      const customInp = $("sensList").querySelector(`[data-edit-sens-custom="${CSS.escape(k)}"]`);
      if (sel.value === "__CUSTOM__") {
        if (customInp) { customInp.style.display = "block"; customInp.focus(); }
        return;
      }
      if (customInp) { customInp.style.display = "none"; customInp.value = ""; }
      const m = normalizeSensitiveMap(draftDetail.sensitive);
      m[k] = parseSensitiveBypass(sel.value);
      writeSensitiveMap(m);
    });
  });
  $("sensList").querySelectorAll("[data-edit-sens-custom]").forEach((inp) => {
    inp.addEventListener("change", () => {
      const m = normalizeSensitiveMap(draftDetail.sensitive);
      m[inp.dataset.editSensCustom] = parseSensitiveBypass(inp.value);
      writeSensitiveMap(m);
    });
  });
  $("sensList").querySelectorAll("[data-del-sens]").forEach((b) => {
    b.addEventListener("click", () => {
      const m = normalizeSensitiveMap(draftDetail.sensitive);
      delete m[b.dataset.delSens];
      writeSensitiveMap(m);
    });
  });
  syncSensBypassAddUI();
}

function populateMetadataDropdowns() {
  if (treeData) {
    const tvi = treeData.tool_version_info || window.AZU_VERSION;
    if (tvi && tvi.version) {
      $("siteVersionPill").textContent = tvi.version;
      $("siteVersionPill").title = `Content Studio 版本：${tvi.version}｜主站版號：${treeData.site_version || tvi.site_version || "-"}（${tvi.status}）`;
    } else if (treeData.site_version) {
      $("siteVersionPill").textContent = treeData.site_version;
    }
  }
  const tags = Object.keys((treeData && treeData.status_tags) || {});
  $("tagSelect").innerHTML = tags.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join("") + '<option value="__CUSTOM__">自訂標籤...</option>';
  syncTagInputState();
  const keys = (treeData && treeData.known_keys) || [];
  $("knownKeysList").innerHTML = keys.map((k) => `<option value="${esc(k)}"></option>`).join("");
  const sensTpls = (treeData && treeData.sensitive_templates) || ["DEFAULT"];
  $("sensSelect").innerHTML = sensTpls.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
  renderPreviewKeyCheckboxes();
}

function collectKnownKeys() {
  const keys = new Set((treeData && treeData.known_keys) || []);
  const scanText = (txt) => {
    if (typeof txt !== "string") return;
    for (const m of txt.matchAll(/(?:::secret|::stealth|!!|\?\?)\[([^\]]+)\]/gi)) {
      if (m[1].trim()) keys.add(m[1].trim());
    }
  };
  if (draftDetail) {
    const rk = draftDetail.required_key || draftDetail.key;
    if (rk) String(rk).split(/\|\||[+&]/).forEach((k) => { if (k.trim()) keys.add(k.trim()); });
    scanText(draftDetail.title);
    scanText(draftDetail.description);
  }
  scanText(draftMd);
  return Array.from(keys).sort();
}

function renderPreviewKeyCheckboxes() {
  const arr = collectKnownKeys();
  $("pvKeyChecks").innerHTML = arr.map((k) =>
    `<label class="toggle" style="padding:2px 7px;font-size:11px;"><input type="checkbox" data-pv-key="${esc(k)}" ${unlockedCustomKeys.has(k) ? "checked" : ""}/> ${svgIcon("lockSm", "🔑")} ${esc(k)}</label>`
  ).join("") || '<span style="font-size:11px;color:var(--muted);">目前無偵測到金鑰</span>';
  $("pvKeyChecks").querySelectorAll("[data-pv-key]").forEach((cb) => {
    cb.addEventListener("change", () => {
      if (cb.checked) unlockedCustomKeys.add(cb.dataset.pvKey);
      else unlockedCustomKeys.delete(cb.dataset.pvKey);
      pushPreview(-1, `金鑰預覽：${cb.dataset.pvKey}`);
    });
  });
}

function syncTagInputState() {
  const val = $("tagSelect").value;
  const isCustom = val === "__CUSTOM__";
  const expList = (treeData && treeData.expirable_tags) || [];
  const canDate = !isCustom && expList.includes(val);
  $("tagCustomInput").style.display = isCustom ? "block" : "none";
  $("tagDateInput").disabled = !canDate;
  $("tagDateInput").placeholder = canDate ? "到期日 YYYY-MM-DD" : "此標籤不支援日期";
  if (!canDate) $("tagDateInput").value = "";
  $("addTagBtn").textContent = selectedTagIdx >= 0 ? "✓ 更新標籤" : "+ 新增標籤";
}

function renderTagPills() {
  const tags = Array.isArray(draftDetail.tags) ? draftDetail.tags : [];
  if (selectedTagIdx >= tags.length) selectedTagIdx = -1;
  $("tagPills").innerHTML = tags.map((t, i) => `
    <span class="tag-pill${i === selectedTagIdx ? " selected-pill" : ""}" style="background:${tagColor(t)}" data-sel-tag="${i}" title="點擊選取並在下方修改">
      ${esc(t)} <button type="button" data-del-tag="${i}">×</button>
    </span>`).join("") || '<span style="font-size:11.5px;color:var(--muted);">尚未設定狀態標籤</span>';
  $("tagPills").querySelectorAll("[data-del-tag]").forEach((b) => {
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const di = Number(b.dataset.delTag);
      draftDetail.tags.splice(di, 1);
      if (!draftDetail.tags.length) delete draftDetail.tags;
      if (selectedTagIdx === di) selectedTagIdx = -1;
      else if (selectedTagIdx > di) selectedTagIdx--;
      renderTagPills(); syncTagInputState(); markChanged(-1, "已更新狀態標籤");
    });
  });
  $("tagPills").querySelectorAll("[data-sel-tag]").forEach((pill) => {
    pill.addEventListener("click", () => {
      const idx = Number(pill.dataset.selTag);
      if (selectedTagIdx === idx) {
        selectedTagIdx = -1;
        $("tagCustomInput").value = ""; $("tagDateInput").value = "";
      } else {
        selectedTagIdx = idx;
        const raw = String(tags[idx] || "");
        const colon = raw.indexOf(":");
        const base = colon >= 0 ? raw.slice(0, colon) : raw;
        const dt = colon >= 0 ? raw.slice(colon + 1) : "";
        const knownTags = Object.keys((treeData && treeData.status_tags) || {});
        if (knownTags.includes(base)) {
          $("tagSelect").value = base;
          $("tagCustomInput").value = "";
        } else {
          $("tagSelect").value = "__CUSTOM__";
          $("tagCustomInput").value = raw;
        }
        syncTagInputState();
        if (!$("tagDateInput").disabled) $("tagDateInput").value = dt;
      }
      renderTagPills(); syncTagInputState();
    });
  });
}

function renderMediaGrid() {
  const media = (currentItem && currentItem.media) || [];
  $("mediaCountPill").textContent = `${media.length} 張`;
  $("mediaGrid").innerHTML = media.map((m) => {
    const isSel = (draftDetail.cover || "") === m.webp_name || (draftDetail.cover || "") === m.name;
    const badge = m.is_ori
      ? '<span class="media-badge ori">ORI 原圖</span>'
      : (m.pending_webp ? '<span class="media-badge">待轉 WebP</span>' : '');
    return `
      <div class="media-card${isSel ? " selected" : ""}${m.is_ori ? " is-ori" : ""}" data-media-webp="${esc(m.webp_name)}" data-media-ori="${m.is_ori ? "1" : "0"}">
        ${badge}
        <button type="button" class="media-del" title="刪除圖片" data-del-media="${esc(m.name)}" data-del-ori="${m.is_ori ? "1" : "0"}">×</button>
        <img src="${esc(m.url)}" alt="" loading="lazy" />
        <div class="media-cap" title="${esc(m.name)}">${esc(m.name)}</div>
      </div>`;
  }).join("") || '<div style="font-size:12px;color:var(--muted);">此資料夾內目前沒有圖片。</div>';

  $("mediaGrid").querySelectorAll(".media-card").forEach((card) => {
    card.addEventListener("click", () => {
      if (card.dataset.mediaOri === "1") { toast("含 _ori 的原圖受保護，不可設為公開封面", true); return; }
      draftDetail.cover = card.dataset.mediaWebp;
      $("f_cover").value = card.dataset.mediaWebp;
      renderMediaGrid(); markChanged(-1, "已更換封面圖片");
    });
  });
  $("mediaGrid").querySelectorAll("[data-del-media]").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const fname = btn.dataset.delMedia;
      const warn = btn.dataset.delOri === "1" ? "⚠️ 警告：這是 _ori 保留原圖！確定要永久刪除 " : "確定要刪除圖片 ";
      if (!confirm(warn + fname + " 嗎？")) return;
      try {
        const data = await apiPost("/api/media/delete", { rel_path: currentItem.rel_path, filename: fname });
        currentItem.media = data.item.media; treeData = data.tree;
        renderMediaGrid(); renderTree(); if (mdEditorMode === "blocks") renderVisualBlocks(); pushPreview(-1, "已刪除圖片");
        toast("已刪除 " + fname);
      } catch (err) { toast(err.message, true); }
    });
  });
}

async function handleUploadFiles(fileList) {
  if (!currentItem || !fileList || !fileList.length) return;
  const asOri = $("uploadAsOri").checked;
  for (const file of Array.from(fileList)) {
    try {
      const b64 = await new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result);
        fr.onerror = reject;
        fr.readAsDataURL(file);
      });
      const data = await apiPost("/api/media/upload", {
        rel_path: currentItem.rel_path, filename: file.name, data_b64: b64, as_ori: asOri,
      });
      currentItem.media = data.item.media; treeData = data.tree;
      toast("已加入圖片：" + data.filename);
    } catch (err) { toast(err.message, true); }
  }
  renderMediaGrid(); renderTree(); if (mdEditorMode === "blocks") renderVisualBlocks(); pushPreview(-1, "已上傳新圖片");
}

/* ---- Editor Population & Preview Sync ---- */
function applyLoadedItem(item, newTree = null, autoOpenPalette = false) {
  if (newTree) treeData = newTree;
  currentItem = item;
  foldedBlockIndices.clear();
  textBlockUiState.clear();
  selectedBlockIdx = -1;
  // Establish disk baseline first, then restore any staged edits for this item!
  draftDetail = JSON.parse(JSON.stringify(item.detail || {}));
  draftMd = item.md_text;
  resetHistory();
  const staged = stagedDrafts.get(item.rel_path);
  if (staged) {
    draftDetail = JSON.parse(JSON.stringify(staged.detail));
    draftMd = staged.md;
    lastSnapshot = snapshotStr();
    isDirty = (lastSnapshot !== savedSnapshot);
  } else {
    isDirty = false;
  }
  updateStageButtons();
  if (newTree) populateMetadataDropdowns();
  populateEditor();
  renderTree();
  pushPreview();
  if (autoOpenPalette && (item.md_text !== null || item.kind === "project")) {
    if (sidebarCollapsed) setSidebarCollapsed(false);
    setSidebarMode("palette");
  }
}

function populateEditor() {
  if (!currentItem || !draftDetail) return;
  $("editorEmpty").style.display = "none";
  $("editorBody").style.display = "block";
  const _segs = String(currentItem.rel_path || "").split("/").filter((s) => s && s !== "projects" && s !== "articles");
  const _shortPath = _segs.length > 2 ? "…/" + _segs.slice(-2).join("/") : _segs.join("/");
  $("activePathPill").textContent = _shortPath || currentItem.rel_path;
  $("activePathPill").title = currentItem.rel_path;
  $("kindPill").textContent = currentItem.kind;

  $("f_title").value = draftDetail.title ?? "";
  $("f_order").value = draftDetail.order ?? "";
  $("f_desc").value = draftDetail.description ?? "";
  $("f_date").value = draftDetail.date ?? "";
  $("f_version").value = draftDetail.version ?? "";
  const grpWrap = $("f_group_wrap");
  const grpSel = $("f_group");
  const availGrps = currentItem.available_groups || {};
  const grpKeys = Object.keys(availGrps);
  if (currentItem.kind === "article" && (grpKeys.length || draftDetail.group)) {
    grpWrap.style.display = "flex";
    const defG = currentItem.default_group;
    const defTitle = defG && availGrps[defG] ? (availGrps[defG].title || defG) : "";
    const opts = [defG ? `<option value="">-- 沿用專案預設 (${esc(defTitle)}) --</option>` : '<option value="">-- 未指定群組 --</option>'];
    grpKeys.forEach((gk) => {
      const g = availGrps[gk] || {};
      opts.push(`<option value="${esc(gk)}">${esc(g.title || gk)} (${esc(gk)})</option>`);
    });
    if (draftDetail.group && !availGrps[draftDetail.group]) {
      opts.push(`<option value="${esc(draftDetail.group)}">${esc(draftDetail.group)} (未定義)</option>`);
    }
    grpSel.innerHTML = opts.join("");
    grpSel.value = draftDetail.group || "";
  } else {
    grpWrap.style.display = "none";
  }
  $("f_meta").value = draftDetail.meta ?? "";
  $("f_link").value = draftDetail.link ?? "";
  $("f_hide_link_wrap").style.display = currentItem.kind === "project" ? "inline-flex" : "none";
  $("f_hide_link").checked = Boolean(draftDetail.hide_link);
  $("f_cover").value = draftDetail.cover ?? "";
  $("f_cover").placeholder = currentItem.auto_cover_name ? `自動偵測：${currentItem.auto_cover_name}（留空沿用）` : "cover.webp";
  $("f_watermark_wrap").style.display = currentItem.kind === "category" ? "flex" : "none";
  $("f_watermark_url").value = draftDetail.watermark_url ?? "";
  $("f_github_wrap").style.display = currentItem.kind === "project" ? "flex" : "none";
  const ghVal = draftDetail.github;
  $("f_github").value = ghVal ? (typeof ghVal === "string" ? ghVal : JSON.stringify(ghVal, null, 2)) : "";
  $("f_lang").value = draftDetail.lang ?? "";
  $("f_min_sys").value = draftDetail.min_sys_version ?? "";
  $("f_default_sort_wrap").style.display = (currentItem.kind === "project" || currentItem.kind === "category") ? "flex" : "none";
  $("f_default_sort").value = draftDetail.default_sort ?? "";
  $("f_key").value = draftDetail.required_key ?? "";
  $("f_lock_mode").value = draftDetail.lock_mode ?? "";
  const rawGrant = draftDetail.key;
  $("f_grant_key").value = Array.isArray(rawGrant) ? rawGrant.join(", ") : (rawGrant ?? "");
  const pVal = draftDetail.pinned;
  $("f_pinned").checked = Boolean(pVal);
  $("f_pinned_date").disabled = !pVal;
  $("f_pinned_date").value = typeof pVal === "string" ? pVal : "";
  const hVal = draftDetail.hidden;
  $("f_hidden").checked = Boolean(hVal);
  $("f_hidden_date").disabled = !hVal;
  $("f_hidden_date").value = typeof hVal === "string" ? hVal : "";
  $("f_skip_exp").checked = Boolean(draftDetail.skip_expiration_reminders);
  renderMetaFlagTags();
  selectedTagIdx = -1;

  renderTagPills();
  renderSensitiveList();
  renderMediaGrid();
  renderPreviewKeyCheckboxes();
  renderProjectGroupsEditor();
  renderPalette();

  const hasMd = currentItem.md_text !== null;
  $("mdSection").style.display = hasMd ? "block" : "none";
  if (hasMd) {
    $("mdFileTitle").textContent = `文章積木編輯區（${currentItem.md_name}）`;
    $("f_md").value = draftMd ?? "";
    setMdMode(mdEditorMode);
    checkDeprecatedSyntax();
  }

  const backups = currentItem.backups || [];
  $("backupSelect").innerHTML = `<option value="">備份 (${backups.length})</option>` +
    backups.map((b) => `<option value="${esc(b.name)}">${esc(b.modified)}</option>`).join("");
  $("restoreBtn").disabled = backups.length === 0;
}

function pushPreview(activeBlockIdx = -1, activeActionLabel = "") {
  if (!previewReady || !currentItem || !draftDetail) return;
  const frame = $("previewFrame");
  if (!frame || !frame.contentWindow) return;
  const previewMdText = (typeof draftMd === "string" && mdEditorMode === "blocks")
    ? serializeBlocksToMd(parsedBlocks, true)
    : draftMd;
  frame.contentWindow.postMessage({
    type: "render-preview",
    theme: previewTheme,
    pwaMode: previewPwaMode,
    restoreScrollY: pendingRestoreScrollY,
    keyMode: $("pvKeyMode").value,
    unlockedKeys: Array.from(unlockedCustomKeys),
    relPath: currentItem.rel_path,
    folder: currentItem.folder,
    detail: draftDetail,
    autoCoverName: currentItem.auto_cover_name || "",
    mdText: draftMd,
    previewMdText,
    activeBlockIdx,
    activeActionLabel,
    statusTags: (treeData && treeData.status_tags) || {},
  }, window.location.origin);
  pendingRestoreScrollY = 0;
}

window.addEventListener("message", async (ev) => {
  if (ev.origin === window.location.origin && ev.data && ev.data.type === "preview-ready") {
    previewReady = true;
    pushPreview();
    if (pvInspectOn) {
      $("previewFrame").contentWindow.postMessage({ type: "set-inspect-mode", enabled: true }, window.location.origin);
    }
  } else if (ev.origin === window.location.origin && ev.data && ev.data.type === "select-block") {
    const idx = Number(ev.data.blockIdx);
    if (!Number.isNaN(idx) && idx >= 0) {
      if (mdEditorMode !== "blocks") setMdMode("blocks");
      $("mdSection").classList.remove("collapsed");
      selectVisualBlock(idx, true, false);
      toast(`已跳轉並選取積木 #${idx + 1}`);
    }
  } else if (ev.origin === window.location.origin && ev.data && ev.data.type === "select-group") {
    const gid = String(ev.data.groupId || "");
    if (gid && currentItem && currentItem.kind === "project") {
      $("projectGroupsSection").classList.remove("collapsed");
      collapsedProjGroups.delete(gid);
      selectProjectGroupBlock(gid, true, false);
      toast(`已跳轉並選取專案群組：${gid}`);
    }
  } else if (ev.data && ev.data.type === "azu-reconnected") {
    await refreshSessionToken(); toast("已重新連線至本機服務，原有編輯進度已保留");
  }
});
window.addEventListener("azu:reconnected", async () => {
  await refreshSessionToken(); toast("已重新連線至本機服務，原有編輯進度已保留");
});

async function fetchTree() {
  try {
    const res = await fetch("/api/tree", { cache: "no-store" });
    if (!res.ok) throw new Error(`載入目錄失敗 (HTTP ${res.status})`);
    treeData = await res.json();
    populateMetadataDropdowns();
    renderTree();
  } catch (err) {
    $("treeContainer").innerHTML = `<div style="color:#f87171;font-size:12px;">目錄載入錯誤：${esc(err.message)}</div>`;
    toast(err.message, true);
  }
}

async function selectItem(relPath, jumpToPalette = false) {
  commitHistory();
  try {
    const res = await fetch("/api/item?path=" + encodeURIComponent(relPath), { cache: "no-store" });
    const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    if (!res.ok) throw new Error(data.error || "載入失敗");
    applyLoadedItem(data, null, jumpToPalette);
  } catch (err) { toast(err.message, true); }
}

function setFieldVal(key, val, isNum = false) {
  if (val === "" || val === null || val === undefined) delete draftDetail[key];
  else draftDetail[key] = isNum ? Number(val) : val;
  markChanged(-1, `已更新：${key}`);
}

function renderColorDiff(diffText) {
  if (!diffText) return "";
  const html = diffText.split("\n").map((line) => {
    if (line.startsWith("+") && !line.startsWith("+++")) return `<span class="diff-add">${esc(line)}</span>`;
    if (line.startsWith("-") && !line.startsWith("---")) return `<span class="diff-del">${esc(line)}</span>`;
    if (line.startsWith("@@") || line.startsWith("---") || line.startsWith("+++")) return `<span class="diff-hdr">${esc(line)}</span>`;
    return esc(line);
  }).join("\n");
  return `<pre class="diff-pre">${html}</pre>`;
}

function _restoreAfterHistory(focusVbIdx, prevMainScroll, prevTaScroll, prevSelEnd) {
  const mainCol = document.querySelector(".col-main");
  if (mainCol) mainCol.scrollTop = prevMainScroll;
  if (focusVbIdx !== null && focusVbIdx >= 0) {
    const ta = vbMount.querySelector(`textarea[data-vb-i="${focusVbIdx}"]`);
    if (ta) {
      try { ta.focus({ preventScroll: true }); } catch { ta.focus(); }
      const pos = Math.min(ta.value.length, prevSelEnd ?? ta.value.length);
      try { ta.setSelectionRange(pos, pos); } catch {}
      ta.scrollTop = prevTaScroll || 0;
    }
  }
}
function performUndo(focusVbIdx = null, prevTaScroll = 0, prevSelEnd = null) {
  commitHistory();
  if (!undoStack.length) return;
  const mainCol = document.querySelector(".col-main");
  const prevMainScroll = mainCol ? mainCol.scrollTop : 0;
  const prev = undoStack.pop(); redoStack.push(lastSnapshot); lastSnapshot = prev;
  const parsed = JSON.parse(prev); draftDetail = parsed.detail; draftMd = parsed.md;
  populateEditor();
  _restoreAfterHistory(focusVbIdx, prevMainScroll, prevTaScroll, prevSelEnd);
  syncDirtyFromState(); if (isDirty) saveLocalDraft(); else clearLocalDraft(); updateUndoButtons(); pushPreview(-1, "已復原上一步"); toast("已復原上一步");
}
function performRedo(focusVbIdx = null, prevTaScroll = 0, prevSelEnd = null) {
  if (!redoStack.length) return;
  const mainCol = document.querySelector(".col-main");
  const prevMainScroll = mainCol ? mainCol.scrollTop : 0;
  const next = redoStack.pop(); undoStack.push(lastSnapshot); lastSnapshot = next;
  const parsed = JSON.parse(next); draftDetail = parsed.detail; draftMd = parsed.md;
  populateEditor();
  _restoreAfterHistory(focusVbIdx, prevMainScroll, prevTaScroll, prevSelEnd);
  syncDirtyFromState(); if (isDirty) saveLocalDraft(); else clearLocalDraft(); updateUndoButtons(); pushPreview(-1, "已重做"); toast("已重做");
}

/* ---- Unified Detail Field Bindings ---- */
[
  ["f_title", "title", false, false, renderPreviewKeyCheckboxes],
  ["f_order", "order", true, false, null],
  ["f_desc", "description", false, false, renderPreviewKeyCheckboxes],
  ["f_date", "date", false, true, null],
  ["f_version", "version", false, true, null],
  ["f_meta", "meta", false, false, null],
  ["f_link", "link", false, true, null],
  ["f_cover", "cover", false, true, renderMediaGrid],
  ["f_watermark_url", "watermark_url", false, true, null],
  ["f_lang", "lang", false, true, null],
  ["f_min_sys", "min_sys_version", false, true, null],
  ["f_key", "required_key", false, true, renderPreviewKeyCheckboxes],
].forEach(([id, key, isNum, doTrim, hook]) => {
  $(id).addEventListener("input", (e) => {
    setFieldVal(key, doTrim ? e.target.value.trim() : e.target.value, isNum);
    if (hook) hook();
  });
});
$("f_lock_mode").addEventListener("change", (e) => setFieldVal("lock_mode", e.target.value));
$("f_default_sort").addEventListener("change", (e) => setFieldVal("default_sort", e.target.value));
$("f_hide_link").addEventListener("change", (e) => {
  if (e.target.checked) draftDetail.hide_link = true; else delete draftDetail.hide_link;
  markChanged(-1, "已切換 hide_link");
});
$("f_github").addEventListener("change", (e) => {
  const raw = e.target.value.trim();
  if (!raw) { delete draftDetail.github; markChanged(-1, "已清除 github 設定"); return; }
  if (raw.startsWith("{")) {
    try { draftDetail.github = JSON.parse(raw); } catch { toast("github JSON 格式錯誤，請檢查括號或引號", true); return; }
  } else {
    draftDetail.github = raw;
  }
  markChanged(-1, "已更新 github 同步設定");
});
$("f_grant_key").addEventListener("input", (e) => {
  const parts = e.target.value.split(",").map((s) => s.trim()).filter(Boolean);
  if (!parts.length) delete draftDetail.key;
  else draftDetail.key = parts.length === 1 ? parts[0] : parts;
  markChanged(-1, "已更新授予金鑰");
});
[["f_pinned", "f_pinned_date", "pinned", "置頂"], ["f_hidden", "f_hidden_date", "hidden", "隱藏"]].forEach(([cbId, dtId, key, lbl]) => {
  const syncFlag = () => {
    const on = $(cbId).checked;
    $(dtId).disabled = !on;
    if (!on) { $(dtId).value = ""; delete draftDetail[key]; }
    else { const dt = $(dtId).value.trim(); draftDetail[key] = dt || true; }
    markChanged(-1, "已更新" + lbl);
  };
  $(cbId).addEventListener("change", syncFlag);
  $(dtId).addEventListener("input", syncFlag);
});
function renderMetaFlagTags() {
  const mount = $("metaFlagTagsMount");
  if (!mount || !draftDetail) return;
  const flagKeys = (treeData && treeData.metadata_flag_tags && treeData.metadata_flag_tags.length)
    ? treeData.metadata_flag_tags : ["new", "updated", "wip", "archived"];
  mount.innerHTML = `<div style="font-size:11px;color:var(--muted);margin-bottom:2px;">獨立狀態旗標（對齊 site_config.json metadata_flag_tags，可選填限期 YYYY-MM-DD）</div>` +
    flagKeys.map((fk) => {
      const val = draftDetail[fk] !== undefined ? draftDetail[fk] : draftDetail[fk.toUpperCase()];
      const on = Boolean(val);
      const dt = typeof val === "string" ? val : "";
      return `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <label class="toggle" style="min-width:128px;"><input type="checkbox" data-mft-cb="${esc(fk)}" ${on ? "checked" : ""} /> ${esc(fk.toUpperCase())} (${esc(fk)})</label>
        <input class="inp" data-mft-dt="${esc(fk)}" value="${esc(dt)}" style="width:175px;" placeholder="選填限期 YYYY-MM-DD" ${on ? "" : "disabled"} />
      </div>`;
    }).join("");
}
$("metaFlagTagsMount").addEventListener("change", (e) => {
  const cb = e.target.closest("[data-mft-cb]");
  if (!cb || !draftDetail) return;
  const fk = cb.dataset.mftCb;
  const dtInp = $("metaFlagTagsMount").querySelector(`[data-mft-dt="${CSS.escape(fk)}"]`);
  delete draftDetail[fk.toUpperCase()];
  if (!cb.checked) {
    if (dtInp) { dtInp.value = ""; dtInp.disabled = true; }
    delete draftDetail[fk];
  } else {
    if (dtInp) dtInp.disabled = false;
    const dt = dtInp ? dtInp.value.trim() : "";
    draftDetail[fk] = dt || true;
  }
  markChanged(-1, `已更新狀態旗標 ${fk}`);
});
$("metaFlagTagsMount").addEventListener("input", (e) => {
  const inp = e.target.closest("[data-mft-dt]");
  if (!inp || !draftDetail) return;
  const fk = inp.dataset.mftDt;
  const cb = $("metaFlagTagsMount").querySelector(`[data-mft-cb="${CSS.escape(fk)}"]`);
  if (!cb || !cb.checked) return;
  delete draftDetail[fk.toUpperCase()];
  draftDetail[fk] = inp.value.trim() || true;
  markChanged(-1, `已更新狀態旗標日期 ${fk}`);
});
$("f_skip_exp").addEventListener("change", (e) => {
  if (e.target.checked) draftDetail.skip_expiration_reminders = true; else delete draftDetail.skip_expiration_reminders;
  markChanged(-1, "已切換過期提醒設定");
});
document.querySelectorAll("[data-field-inline]").forEach((bar) => {
  bar.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-fi-pre]");
    if (!btn) return;
    const inp = $(bar.dataset.fieldInline);
    if (!inp) return;
    const s = inp.selectionStart ?? inp.value.length;
    const en = inp.selectionEnd ?? inp.value.length;
    const sel = inp.value.slice(s, en);
    const wrapped = btn.dataset.fiPre + (sel || btn.dataset.fiPh) + btn.dataset.fiSuf;
    inp.value = inp.value.slice(0, s) + wrapped + inp.value.slice(en);
    inp.dispatchEvent(new Event("input", { bubbles: true }));
    inp.focus();
  });
});
$("f_group").addEventListener("change", (e) => setFieldVal("group", e.target.value));
$("f_md").addEventListener("input", (e) => { draftMd = e.target.value; renderPreviewKeyCheckboxes(); markChanged(-1, "已編輯 Markdown"); });

$("modeBlocksBtn").addEventListener("click", () => setMdMode("blocks"));
$("modeRawBtn").addEventListener("click", () => setMdMode("raw"));

$("tagSelect").addEventListener("change", syncTagInputState);
$("addTagBtn").addEventListener("click", () => {
  const sel = $("tagSelect").value;
  let tag = "";
  if (sel === "__CUSTOM__") {
    tag = $("tagCustomInput").value.trim();
    if (!tag) { toast("請輸入自訂標籤文字", true); return; }
  } else {
    if (!sel) return;
    const dt = !$("tagDateInput").disabled ? $("tagDateInput").value.trim() : "";
    tag = dt ? `${sel}:${dt}` : sel;
  }
  draftDetail.tags = Array.isArray(draftDetail.tags) ? draftDetail.tags : [];
  if (selectedTagIdx >= 0 && selectedTagIdx < draftDetail.tags.length) {
    draftDetail.tags[selectedTagIdx] = tag;
    selectedTagIdx = -1;
  } else if (!draftDetail.tags.includes(tag)) {
    draftDetail.tags.push(tag);
  }
  $("tagCustomInput").value = ""; $("tagDateInput").value = "";
  renderTagPills(); syncTagInputState(); markChanged(-1, "已更新狀態標籤");
});

$("sensBypassSelect").addEventListener("change", () => {
  const isCustom = $("sensBypassSelect").value === "__CUSTOM__";
  $("sensBypassInput").style.display = isCustom ? "block" : "none";
  if (isCustom) $("sensBypassInput").focus();
  else $("sensBypassInput").value = "";
});
$("addSensBtn").addEventListener("click", () => {
  const st = $("sensSelect").value;
  if (!st) return;
  const selVal = $("sensBypassSelect").value;
  const rawBypass = selVal === "__CUSTOM__" ? $("sensBypassInput").value : selVal;
  const m = normalizeSensitiveMap(draftDetail.sensitive);
  m[st] = parseSensitiveBypass(rawBypass);
  $("sensBypassSelect").value = "";
  $("sensBypassInput").value = "";
  $("sensBypassInput").style.display = "none";
  writeSensitiveMap(m);
});

$("uploadMediaBtn").addEventListener("click", () => $("mediaFileInput").click());
$("mediaFileInput").addEventListener("change", (e) => { handleUploadFiles(e.target.files); e.target.value = ""; });
const dz = $("mediaDropzone");
dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("dragover"); handleUploadFiles(e.dataTransfer.files); });

$("pvKeyMode").addEventListener("change", () => {
  $("pvKeyChecks").style.display = $("pvKeyMode").value === "custom" ? "flex" : "none";
  pushPreview(-1, "切換金鑰預覽模式");
});
$("pvReloadBtn").addEventListener("click", () => {
  try { pendingRestoreScrollY = $("previewFrame").contentWindow.scrollY || 0; } catch { pendingRestoreScrollY = 0; }
  previewReady = false;
  $("previewFrame").src = "/preview-frame?t=" + Date.now();
  toast("已重新載入預覽並保持捲動位置");
});
$("pvPwaBtn").addEventListener("click", () => {
  previewPwaMode = !previewPwaMode;
  $("pvPwaBtn").classList.toggle("active-mode", previewPwaMode);
  $("pvFrameStage").classList.toggle("pwa-sim", previewPwaMode);
  pushPreview(-1, previewPwaMode ? "已切換為 PWA 行動測試模式" : "已切回桌面預覽模式");
});
$("pvThemeBtn").addEventListener("click", () => { previewTheme = previewTheme === "dark" ? "light" : "dark"; pushPreview(-1, "切換預覽主題"); });

$("expandTreeBtn").addEventListener("click", () => { collapsedPaths.clear(); renderTree(); });
$("collapseTreeBtn").addEventListener("click", () => {
  if (!treeData) return;
  for (const c of treeData.categories || []) {
    collapsedPaths.add(c.rel_path);
    for (const p of c.projects || []) collapsedPaths.add(p.rel_path);
  }
  renderTree();
});

function renderConfirmActiveItem() {
  const entry = confirmDiffList[activeConfirmIdx];
  if (!entry) return;
  $("diffItemTabs").innerHTML = confirmDiffList.map((d, idx) =>
    `<button type="button" class="btn small${idx === activeConfirmIdx ? " active-mode" : ""}" data-diff-idx="${idx}">${esc(d.title || d.rel_path)}</button>`
  ).join("");
  const diff = entry.diff;
  $("diffSummary").innerHTML = `將修改 <strong>${diff.changed_files.length}</strong> 個檔案：<code>${esc(diff.changed_files.join(", "))}</code>` +
    (diff.md_diff ? `（Markdown +${diff.md_added} / -${diff.md_removed} 行）` : "");
  $("diffFieldsMount").innerHTML = (diff.field_changes && diff.field_changes.length)
    ? `<table class="diff-table"><thead><tr><th>欄位</th><th>修改前</th><th>修改後</th></tr></thead><tbody>` +
      diff.field_changes.map((c) => `<tr><td><strong>${esc(c.field)}</strong></td><td>${esc(JSON.stringify(c.before))}</td><td>${esc(JSON.stringify(c.after))}</td></tr>`).join("") + `</tbody></table>`
    : "";
  $("diffRawMount").innerHTML = renderColorDiff(diff.detail_diff) + renderColorDiff(diff.md_diff);
}

function pushDiffSideBySidePreviews() {
  const entry = confirmDiffList[activeConfirmIdx];
  if (!entry) return;
  const st = entry.staged;
  const sendTo = (frameEl, det, md) => {
    const payload = {
      type: "render-preview", theme: previewTheme, keyMode: $("pvKeyMode").value,
      unlockedKeys: Array.from(unlockedCustomKeys), relPath: entry.rel_path,
      folder: entry.rel_path.split("/").pop() || "", detail: det, autoCoverName: st.autoCoverName || "",
      mdText: md, previewMdText: md, statusTags: (treeData && treeData.status_tags) || {},
    };
    const push = () => { try { frameEl.contentWindow.postMessage(payload, window.location.origin); } catch {} };
    frameEl.onload = () => setTimeout(push, 180);
    frameEl.src = "/preview-frame?cmp=" + Date.now();
  };
  sendTo($("diffBeforeFrame"), st.origDetail || {}, st.origMd);
  sendTo($("diffAfterFrame"), st.detail || {}, st.md);
}

function setDiffModalTab(mode) {
  const isCode = mode === "code";
  $("diffTabCodeBtn").classList.toggle("active-mode", isCode);
  $("diffTabPreviewBtn").classList.toggle("active-mode", !isCode);
  $("diffCodePane").style.display = isCode ? "block" : "none";
  $("diffPreviewPane").style.display = isCode ? "none" : "block";
  if (!isCode) pushDiffSideBySidePreviews();
}

$("diffTabCodeBtn").addEventListener("click", () => setDiffModalTab("code"));
$("diffTabPreviewBtn").addEventListener("click", () => setDiffModalTab("preview"));
$("diffItemTabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-diff-idx]");
  if (!b) return;
  activeConfirmIdx = Number(b.dataset.diffIdx);
  renderConfirmActiveItem();
  if ($("diffPreviewPane").style.display !== "none") pushDiffSideBySidePreviews();
});

$("discardStageBtn").addEventListener("click", () => {
  if (!currentItem || !stagedDrafts.has(currentItem.rel_path)) return;
  if (!confirm("確定要放棄目前項目的暫存變更並還原成磁碟內容嗎？")) return;
  stagedDrafts.delete(currentItem.rel_path);
  clearLocalDraft(currentItem.rel_path);
  applyLoadedItem(currentItem, null, false);
  toast("已放棄目前項目暫存變更");
});

$("saveBtn").addEventListener("click", async () => {
  commitHistory();
  if (!stagedDrafts.size) { toast("目前沒有任何暫存變更"); return; }
  try {
    confirmDiffList = [];
    for (const [relPath, st] of stagedDrafts.entries()) {
      const diff = await apiPost("/api/diff", { rel_path: relPath, detail: st.detail, md_text: st.md });
      if (diff.has_changes) confirmDiffList.push({ rel_path: relPath, title: st.title, staged: st, diff });
    }
    if (!confirmDiffList.length) {
      stagedDrafts.clear(); updateStageButtons(); renderTree();
      toast("所有暫存項目皆與磁碟內容相同");
      return;
    }
    activeConfirmIdx = 0;
    setDiffModalTab("code");
    renderConfirmActiveItem();
    $("confirmModal").classList.add("open");
  } catch (err) { toast(err.message, true); }
});

$("cancelConfirmBtn").addEventListener("click", () => $("confirmModal").classList.remove("open"));
$("applyConfirmBtn").addEventListener("click", async () => {
  $("confirmModal").classList.remove("open");
  let lastTree = null;
  let updatedCurrent = null;
  let savedCount = 0;
  try {
    for (const entry of confirmDiffList) {
      const data = await apiPost("/api/save", { rel_path: entry.rel_path, detail: entry.staged.detail, md_text: entry.staged.md });
      stagedDrafts.delete(entry.rel_path);
      clearLocalDraft(entry.rel_path);
      lastTree = data.tree;
      if (currentItem && currentItem.rel_path === entry.rel_path) updatedCurrent = data.item;
      savedCount++;
    }
    if (updatedCurrent) applyLoadedItem(updatedCurrent, lastTree, false);
    else if (lastTree) { treeData = lastTree; populateMetadataDropdowns(); renderTree(); updateStageButtons(); }
    toast(`已套用 ${savedCount} 個項目的修改並自動建立備份`);
  } catch (err) { toast(err.message, true); }
});

/* ---- Expand All / Collapse All Visual Blocks ---- */
$("expandAllBlocksBtn").addEventListener("click", () => { foldedBlockIndices.clear(); renderVisualBlocks(); });
$("collapseAllBlocksBtn").addEventListener("click", () => {
  foldedBlockIndices.clear();
  parsedBlocks.forEach((_, idx) => foldedBlockIndices.add(idx));
  renderVisualBlocks();
});

/* ---- Create Category / Project / Article Wizard ---- */
function refreshCreateGroupOptions() {
  const kind = $("newKind").value;
  const gField = $("newGroupField");
  const gSel = $("newGroup");
  if (kind !== "article") { gField.style.display = "none"; return; }
  const pRel = $("newParent").value;
  let proj = null;
  for (const c of treeData?.categories || []) {
    for (const p of c.projects || []) if (p.rel_path === pRel) proj = p;
  }
  const grps = (proj && proj.groups) || {};
  const keys = Object.keys(grps);
  if (!keys.length) { gField.style.display = "none"; gSel.innerHTML = '<option value="">-- 未指定群組 --</option>'; return; }
  gField.style.display = "flex";
  gSel.innerHTML = '<option value="">-- 未指定群組 --</option>' + keys.map((k) => `<option value="${esc(k)}">${esc(grps[k].title || k)} (${esc(k)})</option>`).join("");
}
function refreshCreateParentOptions() {
  const kind = $("newKind").value;
  const field = $("newParentField");
  const sel = $("newParent");
  $("newOrder").value = ""; // 預設留空 = 排在最後
  if (kind === "category") {
    field.style.display = "none";
    $("newGroupField").style.display = "none";
    return;
  }
  field.style.display = "flex";
  if (kind === "project") {
    $("newParentLabel").textContent = "上層分類 (category)";
    sel.innerHTML = (treeData?.categories || []).map((c) => `<option value="${esc(c.rel_path)}">${esc(c.title)} (${esc(c.folder)})</option>`).join("");
  } else {
    $("newParentLabel").textContent = "上層專案 (project)";
    const opts = [];
    for (const c of treeData?.categories || []) {
      for (const p of c.projects || []) opts.push(`<option value="${esc(p.rel_path)}">${esc(c.title)} / ${esc(p.title)}</option>`);
    }
    sel.innerHTML = opts.join("");
  }
  const refPath = selectedTreePath || (currentItem && currentItem.rel_path) || "";
  if (refPath) {
    const match = Array.from(sel.options).find((o) => refPath === o.value || refPath.startsWith(o.value + "/"));
    if (match) sel.value = match.value;
  }
  refreshCreateGroupOptions();
}
$("newItemBtn").addEventListener("click", () => {
  $("newFolderSlug").value = ""; $("newTitle").value = ""; $("newDesc").value = "";
  refreshCreateParentOptions();
  $("createItemModal").classList.add("open");
});
$("newKind").addEventListener("change", refreshCreateParentOptions);
$("newParent").addEventListener("change", refreshCreateGroupOptions);
$("cancelCreateBtn").addEventListener("click", () => $("createItemModal").classList.remove("open"));
$("confirmCreateBtn").addEventListener("click", async () => {
  try {
    const res = await apiPost("/api/create", {
      kind: $("newKind").value,
      parent_rel: $("newParent").value,
      folder_slug: $("newFolderSlug").value.trim(),
      title: $("newTitle").value.trim(),
      order: $("newOrder").value.trim(),
      description: $("newDesc").value.trim(),
      group: $("newKind").value === "article" ? $("newGroup").value : "",
    });
    $("createItemModal").classList.remove("open");
    applyLoadedItem(res.item, res.tree, true);
    toast(`已建立：${res.rel_path}`);
  } catch (err) { toast(err.message, true); }
});

/* ---- Guide & Version Help Modal ---- */
function renderGuideMarkdown(md) {
  const lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  const toc = [];
  let hIdx = 0, listTag = "";
  const fmtInline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/`([^`]+)`/g, "<code>$1</code>");
  const closeList = () => { if (listTag) { out.push(`</${listTag}>`); listTag = ""; } };
  for (const raw of lines) {
    const t = raw.trim();
    if (!t) { closeList(); continue; }
    if (t.startsWith("### ")) {
      closeList();
      const title = t.slice(4).trim();
      const id = "help-h-" + (++hIdx);
      out.push(`<h3 id="${id}">${fmtInline(title)}</h3>`);
    } else if (t.startsWith("## ")) {
      closeList();
      const title = t.slice(3).trim();
      const id = "help-h-" + (++hIdx);
      toc.push({ id, title });
      out.push(`<h2 id="${id}">${fmtInline(title)}</h2>`);
    } else if (t.startsWith("# ")) {
      closeList();
      out.push(`<h1 id="help-top">${fmtInline(t.slice(2).trim())}</h1>`);
    } else if (/^[-*] /.test(t)) {
      if (listTag !== "ul") { closeList(); out.push("<ul>"); listTag = "ul"; }
      out.push(`<li>${fmtInline(t.slice(2).trim())}</li>`);
    } else if (/^\d+\.\s+/.test(t)) {
      if (listTag !== "ol") { closeList(); out.push("<ol>"); listTag = "ol"; }
      out.push(`<li>${fmtInline(t.replace(/^\d+\.\s+/, ""))}</li>`);
    } else {
      closeList();
      out.push(`<p>${fmtInline(t)}</p>`);
    }
  }
  closeList();
  return { html: out.join("\n"), toc };
}

$("helpBtn").addEventListener("click", async () => {
  $("helpModal").classList.add("open");
  try {
    const r = await fetch("/api/guide", { cache: "no-store" });
    const d = await r.json();
    $("helpModalTitle").textContent = `Azustock Content Studio 使用說明${d.version ? `（主站版本 ${d.version}）` : ""}`;
    const { html, toc } = renderGuideMarkdown(d.markdown || "");
    $("helpModalBody").innerHTML = html;
    const tocEl = $("helpTocMount");
    if (toc.length) {
      tocEl.style.display = "flex";
      tocEl.innerHTML = toc.map((x) => `<button type="button" data-help-jump="${x.id}">${esc(x.title)}</button>`).join("");
    } else {
      tocEl.style.display = "none";
    }
  } catch (err) {
    $("helpModalBody").textContent = "載入說明失敗：" + err.message;
  }
});
$("helpTocMount").addEventListener("click", (e) => {
  const b = e.target.closest("[data-help-jump]");
  if (!b) return;
  const target = document.getElementById(b.dataset.helpJump);
  if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
});
$("closeHelpBtn").addEventListener("click", () => $("helpModal").classList.remove("open"));

$("restoreBtn").addEventListener("click", async () => {
  const bname = $("backupSelect").value;
  if (!bname || !confirm(`確定要還原備份 ${bname} 嗎？`)) return;
  try {
    const data = await apiPost("/api/restore", { rel_path: currentItem.rel_path, backup_name: bname });
    clearLocalDraft(data.item.rel_path);
    applyLoadedItem(data.item, data.tree, false);
    toast("已還原備份並重新整理");
  } catch (err) { toast(err.message, true); }
});

$("rebuildBtn").addEventListener("click", async () => {
  $("rebuildBtn").disabled = true;
  toast("正在執行 generate_projects.py --skip-github...");
  try {
    const data = await apiPost("/api/rebuild", {});
    if (data.tree) { treeData = data.tree; renderTree(); }
    if (currentItem) await selectItem(currentItem.rel_path);
    toast(data.ok ? "快取與縮圖重建完成並已重新整理！" : "重建失敗", !data.ok);
  } catch (err) { toast(err.message, true); }
  finally { $("rebuildBtn").disabled = false; }
});

$("refreshBtn").addEventListener("click", async () => {
  await fetchTree();
  if (currentItem && !isDirty) await selectItem(currentItem.rel_path);
  toast("已重新整理最新狀態");
});

$("undoBtn").addEventListener("click", performUndo);
$("redoBtn").addEventListener("click", performRedo);
document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k !== "z" && k !== "y") return;
  const active = document.activeElement;
  const tag = (active && active.tagName || "").toLowerCase();
  if (tag === "textarea" && active.closest && active.closest("#visualBlocksMount") && active.dataset.vbI !== undefined) {
    e.preventDefault();
    const bi = Number(active.dataset.vbI);
    const sc = active.scrollTop;
    const sel = active.selectionEnd;
    if (k === "z" && !e.shiftKey) performUndo(bi, sc, sel);
    else performRedo(bi, sc, sel);
    return;
  }
  if (tag === "input" || tag === "textarea") return;
  if (k === "z" && !e.shiftKey) { e.preventDefault(); performUndo(); }
  else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); performRedo(); }
});

$("treeSearch").addEventListener("input", renderTree);
$("filterBar").querySelectorAll("[data-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeFilter = btn.dataset.filter;
    $("filterBar").querySelectorAll("[data-filter]").forEach((b) => b.classList.toggle("active", b === btn));
    renderTree();
  });
});


/* ---- Preview Inspect Mode ---- */
$("pvInspectBtn").addEventListener("click", () => {
  pvInspectOn = !pvInspectOn;
  $("pvInspectBtn").classList.toggle("active-mode", pvInspectOn);
  const frame = $("previewFrame");
  if (frame && frame.contentWindow) {
    frame.contentWindow.postMessage({ type: "set-inspect-mode", enabled: pvInspectOn }, window.location.origin);
  }
  toast(pvInspectOn ? "已開啟預覽選取模式：點擊右側預覽區塊即可跳轉積木" : "已關閉預覽選取模式");
});
