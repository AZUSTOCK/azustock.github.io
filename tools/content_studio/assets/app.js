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
let previewOgMode = false;
let pendingRestoreScrollY = 0;
let foldedBlockIndices = new Set();
let collapsedToolbarIndices = new Set();
let collapsedWrapGroups = new Set();
let selectedTreePath = "";
let selectedTagIdx = -1;
function _loadStoredSet(key) {
  try {
    const arr = JSON.parse(localStorage.getItem(key) || "[]");
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch { return new Set(); }
}
function _saveStoredSet(key, setObj) {
  try { localStorage.setItem(key, JSON.stringify(Array.from(setObj))); } catch {}
}
const COLLAPSED_PATHS_KEY = "azu_cs_collapsed_paths_v1";
const COLLAPSED_PALETTE_KEY = "azu_cs_collapsed_palette_v1";
let collapsedPaletteCats = _loadStoredSet(COLLAPSED_PALETTE_KEY);
function saveCollapsedPaletteCats() { _saveStoredSet(COLLAPSED_PALETTE_KEY, collapsedPaletteCats); }
const stagedDrafts = new Map(); // rel_path -> { detail, md, origDetail, origMd, title, autoCoverName }
const stagedOps = new Map(); // opId -> { id, op: 'create'|'duplicate'|'delete', rel_path, title, kind, payload, summary }
let pendingDeleteNode = null;
let activeFilter = "all";
let isDirty = false;
let previewReady = false;
let previewTheme = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
let sidebarMode = "tree";
let sidebarCollapsed = false;
let previewCollapsed = false;
let _focusSavedState = null;
let collapsedPaths = _loadStoredSet(COLLAPSED_PATHS_KEY);
function saveCollapsedPaths() { _saveStoredSet(COLLAPSED_PATHS_KEY, collapsedPaths); }
let unlockedCustomKeys = new Set();

let undoStack = [];
let redoStack = [];
let lastSnapshot = null;
let savedSnapshot = null;
let histTimer = null;
const MAX_HISTORY = 50;

/* ---- Unified Helpers ---- */
function esc(s) { return window.azuEsc(s); }
function svgIcon(key, fallback = "") {
  const raw = window.AZU_SVGS && window.AZU_SVGS[key];
  if (typeof raw === "string" && raw.trim().startsWith("<svg")) return `<span class="ico-svg">${raw.replace(/\s(?:id|style)="[^"]*"/g, "")}</span>`;
  return fallback;
}
function toast(msg, isErr = false) {
  if (typeof window.azuToast === "function") { window.azuToast(msg, isErr, 2800); return; }
  const el = $("toast"); if (!el) return;
  el.textContent = msg; el.className = "toast show" + (isErr ? " err" : "");
  clearTimeout(toast._t); toast._t = setTimeout(() => { el.className = "toast"; }, 2800);
}
function apiGet(path, cfg = {}) {
  return window.azuFetchJson(path, { cache: "no-store" }, cfg);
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
  try { localStorage.setItem(draftStoreKey(currentItem.rel_path), JSON.stringify({ detail: draftDetail, md: draftMd, ts: Date.now() })); } catch {}
}
function readLocalDraft(relPath) {
  if (!relPath) return null;
  try {
    const raw = localStorage.getItem(draftStoreKey(relPath));
    if (!raw) return null;
    const obj = JSON.parse(raw);
    return (obj && typeof obj === "object" && obj.detail) ? obj : null;
  } catch { return null; }
}
function clearLocalDraft(relPath) {
  try { localStorage.removeItem(draftStoreKey(relPath || (currentItem && currentItem.rel_path))); } catch {}
  try { sessionStorage.removeItem(draftStoreKey(relPath || (currentItem && currentItem.rel_path))); } catch {}
}
const DETAIL_KEY_ORDER = [
  "title", "category", "order", "meta", "description", "date", "version",
  "lang", "min_sys_version", "default_sort", "group", "groups",
  "link", "hide_link", "cover", "watermark_url", "github",
  "tags", "pinned", "hidden", "new", "updated", "wip", "archived",
  "skip_expiration_reminders", "required_key", "lock_mode", "lock_prompt", "key", "sensitive",
];
function _canonicalizeNested(val) {
  if (Array.isArray(val)) return val.map(_canonicalizeNested);
  if (val && typeof val === "object") {
    const o = {};
    Object.keys(val).sort().forEach((k) => {
      if (val[k] !== undefined) o[k] = _canonicalizeNested(val[k]);
    });
    return o;
  }
  return val;
}
function canonicalizeDetail(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
  const out = {};
  DETAIL_KEY_ORDER.forEach((k) => {
    if (Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined) out[k] = _canonicalizeNested(obj[k]);
  });
  Object.keys(obj).sort().forEach((k) => {
    if (!Object.prototype.hasOwnProperty.call(out, k) && obj[k] !== undefined) out[k] = _canonicalizeNested(obj[k]);
  });
  return out;
}
function canonicalJson(val, isDetail = false) { return JSON.stringify(isDetail ? canonicalizeDetail(val) : _canonicalizeNested(val)); }
function _normMdForSnapshot(md) { return typeof md === "string" ? md.replace(/\r\n/g, "\n") : md; }
function snapshotStr() { return JSON.stringify({ detail: canonicalizeDetail(draftDetail), md: _normMdForSnapshot(draftMd) }); }
function updateUndoButtons() { $("undoBtn").disabled = !undoStack.length; $("redoBtn").disabled = !redoStack.length; }
function resetHistory(clearBatch = false) {
  if (clearBatch) {
    undoStack = [];
    redoStack = [];
  } else {
    undoStack = undoStack.filter((x) => x && typeof x === "object" && x.__batchOrder);
    redoStack = redoStack.filter((x) => x && typeof x === "object" && x.__batchOrder);
  }
  lastSnapshot = snapshotStr();
  savedSnapshot = lastSnapshot;
  updateUndoButtons();
}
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
let _saveDiffLoading = false;
let _isSaving = false;
let _saveProgress = { done: 0, total: 0 };

function updateStageButtons() {
  let standaloneDraftCount = 0;
  for (const k of stagedDrafts.keys()) {
    if (!stagedOps.has(k)) standaloneDraftCount++;
  }
  const count = standaloneDraftCount + stagedOps.size + countStagedMediaEntries();
  const pill = $("dirtyPill");
  const saveBtn = $("saveBtn");
  const saveLbl = $("saveBtnLabel");
  if (_isSaving) {
    const prog = _saveProgress.total > 1 ? ` (${_saveProgress.done}/${_saveProgress.total})` : "";
    pill.textContent = count > 0 ? `儲存中${prog}・暫存 (${count})` : `儲存中${prog}…`;
    pill.className = "pill saving";
    saveBtn.disabled = true;
    saveBtn.classList.add("is-saving");
    saveLbl.textContent = `儲存中${prog}…`;
  } else if (_saveDiffLoading) {
    pill.textContent = count > 0 ? `比對中・暫存 (${count})` : "比對中…";
    pill.className = "pill saving";
    saveBtn.disabled = true;
    saveBtn.classList.add("is-saving");
    saveLbl.textContent = "比對中…";
  } else {
    if (count > 0) {
      pill.textContent = `暫存變更 (${count})`;
      pill.className = "pill dirty";
    } else {
      pill.textContent = "已同步";
      pill.className = "pill saved";
    }
    saveBtn.classList.remove("is-saving");
    saveBtn.disabled = count === 0;
    saveLbl.textContent = count > 1 ? `儲存 (${count})` : "儲存";
  }
  const curHasStage = Boolean(
    currentItem && (stagedDrafts.has(currentItem.rel_path) || stagedOps.has("del:" + currentItem.rel_path) || hasStagedMediaFor(currentItem.rel_path))
  );
  $("discardStageBtn").disabled = _isSaving || (!curHasStage && stagedOps.size === 0 && countStagedMediaEntries() === 0);
  const dirtyChip = $("filterDirtyChip");
  if (dirtyChip) {
    dirtyChip.textContent = count > 0 ? `暫存 (${count})` : "暫存";
    dirtyChip.classList.toggle("has-dirty", count > 0);
  }
  persistStagedOps();
}

const STAGED_OPS_STORAGE_KEY = "azu_cs_staged_ops_v1";
let _stagedOpsRestored = false;

function persistStagedOps() {
  try {
    if (!stagedOps.size) {
      localStorage.removeItem(STAGED_OPS_STORAGE_KEY);
      return;
    }
    localStorage.setItem(STAGED_OPS_STORAGE_KEY, JSON.stringify({
      ts: Date.now(),
      entries: Array.from(stagedOps.entries()),
    }));
  } catch {}
}

function restoreStagedOpsOnce() {
  if (_stagedOpsRestored) return;
  _stagedOpsRestored = true;
  if (stagedOps.size > 0) return;
  try {
    const raw = localStorage.getItem(STAGED_OPS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];
    let restoredCnt = 0;
    for (const pair of entries) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [id, op] = pair;
      if (!id || !op || !op.op) continue;
      if ((op.op === "delete" || op.op === "rename") && op.rel_path && !findTreeNodeByPath(op.rel_path)) {
        continue;
      }
      stagedOps.set(id, op);
      restoredCnt++;
      if (op.op === "create" || op.op === "duplicate") {
        const savedDraft = loadLocalDraft(id);
        if (savedDraft && savedDraft.detail) {
          stagedDrafts.set(id, {
            detail: savedDraft.detail,
            md: savedDraft.md ?? null,
            title: savedDraft.detail.title || op.title || id,
          });
        }
      }
    }
    if (restoredCnt > 0) {
      updateStageButtons();
      renderTree();
      toast(`已自動還原上次未寫入的 ${restoredCnt} 項暫存操作`);
    } else {
      localStorage.removeItem(STAGED_OPS_STORAGE_KEY);
    }
  } catch {}
}

if (typeof window.azuBindSaveGuard !== "function") {
  window.addEventListener("beforeunload", (e) => {
    if (window.CSState ? window.CSState.hasUnsavedChanges() : (isDirty || stagedDrafts.size > 0 || stagedOps.size > 0)) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
}

function setDirty(flag) {
  const wasDirty = isDirty;
  const prevSize = stagedDrafts.size;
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
  if (wasDirty !== flag || stagedDrafts.size !== prevSize) renderTree();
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
  const stagedUp = rel ? stagedMedia.get(rel)?.uploads.get(clean) : null;
  if (stagedUp && stagedUp.blobUrl) return stagedUp.blobUrl;
  return "/media/" + encodeURI((rel ? rel + "/" : "") + clean);
}


/* ---- Editor Zone Tabs (detail.json vs index.md / groups) ---- */
let editorTab = "meta";
try {
  const savedTab = localStorage.getItem("azu_cs_editor_tab_v1");
  if (savedTab === "meta" || savedTab === "content") editorTab = savedTab;
} catch {}
function setEditorTab(tab, persist = true) {
  const hasMd = Boolean(currentItem && currentItem.md_text !== null);
  const isProj = Boolean(currentItem && currentItem.kind === "project");
  const hasContent = hasMd || isProj;
  const next = (tab === "content" && hasContent) ? "content" : "meta";
  editorTab = next;
  if (persist && hasContent) {
    try { localStorage.setItem("azu_cs_editor_tab_v1", next); } catch {}
  }
  const metaBtn = $("edTabMetaBtn");
  const contentBtn = $("edTabContentBtn");
  const contentLbl = $("edTabContentLabel");
  if (contentBtn) contentBtn.style.display = hasContent ? "" : "none";
  if (contentLbl) {
    contentLbl.textContent = isProj ? "專案群組 (groups)" : `內文編輯 (${(currentItem && currentItem.md_name) || "index.md"})`;
  }
  if (metaBtn) {
    metaBtn.classList.toggle("active", next === "meta");
    metaBtn.setAttribute("aria-selected", String(next === "meta"));
  }
  if (contentBtn) {
    contentBtn.classList.toggle("active", next === "content");
    contentBtn.setAttribute("aria-selected", String(next === "content"));
  }
  const zCommon = $("zoneCommon");
  const zMd = $("mdSection");
  const zProj = $("projectGroupsSection");
  if (zCommon) zCommon.style.display = next === "meta" ? "block" : "none";
  if (zMd) {
    zMd.style.display = (next === "content" && hasMd) ? "block" : "none";
    if (next === "content" && hasMd) {
      zMd.classList.remove("collapsed");
      if ($("f_md") && $("f_md")._csMdHl) $("f_md")._csMdHl.sync();
    }
  }
  if (zProj) {
    zProj.style.display = (next === "content" && isProj) ? "block" : "none";
    if (next === "content" && isProj) zProj.classList.remove("collapsed");
  }
  if (typeof window.csSyncStickyOffsets === "function") {
    requestAnimationFrame(() => window.csSyncStickyOffsets());
  }
}
if ($("edTabMetaBtn")) $("edTabMetaBtn").addEventListener("click", () => setEditorTab("meta"));
if ($("edTabContentBtn")) $("edTabContentBtn").addEventListener("click", () => setEditorTab("content"));

/* ---- Sidebar Collapse & Mode Switch ---- */
function setSidebarMode(mode) {
  sidebarMode = mode === "palette" ? "palette" : "tree";
  if (sidebarMode === "palette") {
    renderPalette();
    if (currentItem && (currentItem.md_text !== null || currentItem.kind === "project")) {
      setEditorTab("content");
    }
  }
  const isTree = sidebarMode === "tree";
  $("tabTreeBtn").classList.toggle("active-mode", isTree);
  $("tabPaletteBtn").classList.toggle("active-mode", !isTree);
  $("sidebarTreeView").style.display = isTree ? "flex" : "none";
  $("sidebarPaletteView").style.display = isTree ? "none" : "flex";
}
function setSidebarCollapsed(flag) {
  sidebarCollapsed = Boolean(flag);
  $("leftSidebar").classList.toggle("collapsed", sidebarCollapsed);
  $("toggleSidebarLabel").textContent = sidebarCollapsed ? "展開側欄" : "收合側欄";
  $("toggleSidebarBtn").setAttribute("aria-expanded", String(!sidebarCollapsed));
  const ico = $("toggleSidebarBtn").querySelector(".ico-svg");
  if (ico) ico.style.transform = sidebarCollapsed ? "rotate(180deg)" : "";
}
function syncFocusModeBtn() {
  const btn = $("focusModeBtn");
  if (btn) btn.classList.toggle("active-mode", sidebarCollapsed && previewCollapsed);
}
function setPreviewCollapsed(flag, persist = true) {
  previewCollapsed = Boolean(flag);
  const pv = $("previewCol");
  const rz = $("previewResizer");
  if (pv) pv.classList.toggle("collapsed", previewCollapsed);
  if (rz) rz.classList.toggle("collapsed", previewCollapsed);
  const btn = $("togglePreviewBtn");
  if (btn) {
    btn.textContent = previewCollapsed ? "展開預覽" : "隱藏預覽";
    btn.setAttribute("aria-expanded", String(!previewCollapsed));
    btn.classList.toggle("active-mode", previewCollapsed);
  }
  if (persist) { try { localStorage.setItem("azu_cs_preview_collapsed", previewCollapsed ? "1" : "0"); } catch {} }
  syncFocusModeBtn();
}
try { if (localStorage.getItem("azu_cs_preview_collapsed") === "1") setPreviewCollapsed(true, false); } catch {}
$("toggleSidebarBtn").addEventListener("click", () => { _focusSavedState = null; setSidebarCollapsed(!sidebarCollapsed); syncFocusModeBtn(); });
if ($("togglePreviewBtn")) $("togglePreviewBtn").addEventListener("click", () => { _focusSavedState = null; setPreviewCollapsed(!previewCollapsed); });
if ($("focusModeBtn")) $("focusModeBtn").addEventListener("click", () => {
  if (sidebarCollapsed && previewCollapsed) {
    const prev = _focusSavedState || { left: false, right: false };
    _focusSavedState = null;
    setSidebarCollapsed(prev.left);
    setPreviewCollapsed(prev.right);
    toast("已結束專注模式");
  } else {
    _focusSavedState = { left: sidebarCollapsed, right: previewCollapsed };
    setSidebarCollapsed(true);
    setPreviewCollapsed(true);
    toast("已進入專注寫作模式");
  }
});
$("tabTreeBtn").addEventListener("click", () => setSidebarMode("tree"));
$("tabPaletteBtn").addEventListener("click", () => setSidebarMode("palette"));

/* ---- Resizable Preview Column ---- */
if (typeof window.azuBindSplitResizer === "function") {
  window.azuBindSplitResizer({
    resizer: $("previewResizer"),
    cssVar: "--preview-w",
    storageKey: "azu_cs_preview_w",
    min: 260,
    max: () => Math.min(1200, window.innerWidth * 0.68),
    direction: "right",
    bodyClass: "resizing-col",
  });
}

/* ---- Collapsible Zones & Sub-Sections ---- */
document.querySelectorAll(".zone-card > .zone-head").forEach((hdr) => {
  hdr.addEventListener("click", () => { const z = hdr.closest(".zone-card"); if (z) z.classList.toggle("collapsed"); });
});
document.querySelectorAll("#editorBody .sec > .sec-head").forEach((hdr) => {
  hdr.addEventListener("click", () => { const s = hdr.closest(".sec"); if (s) s.classList.toggle("collapsed"); });
});

/* ---- Tree (with User Folder & Doc SVGs) ---- */
const CSS_VAR_COLOR_MAP = {
  "var(--error-color)": "#EF4444",
  "var(--accent)": "var(--accent, #38BDF8)",
  "var(--muted)": "#64748B",
};
function resolveTagColorValue(val) {
  if (typeof val !== "string") return "";
  const s = val.trim();
  if (!s) return "";
  if (CSS_VAR_COLOR_MAP[s]) return CSS_VAR_COLOR_MAP[s];
  if (/^(#[0-9a-f]{3,8}|rgb[a]?\(|hsl[a]?\(|var\(--[a-z0-9_-]+)/i.test(s)) return s;
  return "";
}
function tagColor(rawTag) {
  const base = String(rawTag || "").split(":")[0].toUpperCase();
  const entry = ((treeData && treeData.status_tags) || {})[base];
  const raw = typeof entry === "string" ? entry : (entry && entry.color);
  return resolveTagColorValue(raw) || "#334155";
}
function isNodeDirty(node) {
  if (!node || !node.rel_path) return false;
  return stagedDrafts.has(node.rel_path) || stagedOps.has("del:" + node.rel_path) || stagedOps.has("ren:" + node.rel_path);
}
function parseTreeSearchQuery(rawQuery) {
  const raw = String(rawQuery || "").trim();
  if (!raw) return { hasQuery: false, terms: [] };
  const terms = [];
  for (const part of raw.split(/\s+/)) {
    if (!part) continue;
    let tok = part;
    let negate = false;
    if (tok.startsWith("-") && tok.length > 1) {
      negate = true;
      tok = tok.slice(1);
    }
    let scope = "all";
    const pref = tok.match(/^(dir|folder|path|key|tag|group):(.*)$/i);
    if (pref) {
      const k = pref[1].toLowerCase();
      scope = (k === "folder" || k === "path") ? "dir" : k;
      tok = pref[2];
    }
    const text = tok.trim().toLowerCase();
    if (text) terms.push({ negate, scope, text });
  }
  return { hasQuery: terms.length > 0, terms };
}

function flattenValToSearchStr(v) {
  if (!v) return "";
  if (Array.isArray(v)) return v.map(flattenValToSearchStr).filter(Boolean).join(" ");
  if (typeof v === "object") return Object.values(v).map(flattenValToSearchStr).filter(Boolean).join(" ");
  return String(v);
}

function buildNodeSearchFields(node) {
  const st = (typeof stagedDrafts !== "undefined" && node && node.rel_path) ? stagedDrafts.get(node.rel_path) : null;
  const det = st && st.detail;
  const ren = (typeof stagedOps !== "undefined" && node && node.rel_path) ? stagedOps.get("ren:" + node.rel_path) : null;
  const renFolder = ren && ren.payload && ren.payload.new_folder_name ? ren.payload.new_folder_name : "";
  const title = (det && det.title != null ? det.title : node.title) || "";
  const desc = (det && det.description != null ? det.description : node.description) || "";
  const tags = (det && Array.isArray(det.tags) ? det.tags : (node.tags || [])).join(" ");
  const dir = [node.folder, node.id, node.rel_path, renFolder].filter(Boolean).join(" ");
  const key = [
    det ? flattenValToSearchStr(det.required_key) : "",
    det ? flattenValToSearchStr(det.key) : "",
    det ? flattenValToSearchStr(det.sensitive) : "",
    node.required_key || "",
    node.search_keys || "",
  ].filter(Boolean).join(" ");
  const group = [(det && det.group) || node.group || "", node.group_title || ""].filter(Boolean).join(" ");
  return {
    dir: dir.toLowerCase(),
    key: key.toLowerCase(),
    tag: tags.toLowerCase(),
    group: group.toLowerCase(),
    all: [title, desc, dir, key, tags, group].filter(Boolean).join(" ").toLowerCase(),
  };
}

function matchesSearchQuery(fields, parsedQuery) {
  if (!parsedQuery || !parsedQuery.hasQuery) return true;
  for (const term of parsedQuery.terms) {
    const hay = fields[term.scope] !== undefined ? fields[term.scope] : fields.all;
    const hit = hay.includes(term.text);
    if (term.negate ? hit : !hit) return false;
  }
  return true;
}

function matchesActiveFilterFlags(flags) {
  if (activeFilter === "dirty" && !flags.dirty) return false;
  if (activeFilter === "pinned" && !flags.pinned) return false;
  if (activeFilter === "hidden" && !flags.hidden) return false;
  if (activeFilter === "locked" && !flags.locked) return false;
  if (activeFilter === "sensitive" && !flags.sensitive) return false;
  return true;
}

function matchesFilter(node, parsedQuery) {
  const pq = parsedQuery || parseTreeSearchQuery($("treeSearch") ? $("treeSearch").value : "");
  const st = (typeof stagedDrafts !== "undefined" && node && node.rel_path) ? stagedDrafts.get(node.rel_path) : null;
  const det = st && st.detail;
  const flags = {
    dirty: isNodeDirty(node),
    pinned: det && det.pinned !== undefined ? Boolean(det.pinned) : Boolean(node.pinned),
    hidden: det && det.hidden !== undefined ? Boolean(det.hidden) : Boolean(node.hidden),
    locked: det
      ? Boolean(flattenValToSearchStr(det.required_key).trim() || flattenValToSearchStr(det.key).trim())
      : Boolean(node.required_key),
    sensitive: det && det.sensitive !== undefined
      ? Boolean(det.sensitive && (typeof det.sensitive !== "object" || Object.keys(det.sensitive).length > 0))
      : Boolean(node.sensitive),
  };
  return matchesActiveFilterFlags(flags) && matchesSearchQuery(buildNodeSearchFields(node), pq);
}

function parseFolderMetaJS(folderName) {
  const s = String(folderName || "").trim();
  const m = s.match(/^(-?\d+)_+(.*)$/);
  if (m) return { hasPrefix: true, order: Number(m[1]), slug: m[2] || s };
  return { hasPrefix: false, order: 999, slug: s };
}

function formatOrderPrefix(n) {
  const i = Math.floor(Number(n));
  if (!Number.isFinite(i)) return "01";
  return i >= 0 ? String(i).padStart(2, "0") : String(i);
}

function getEffectiveNodeOrder(node) {
  if (!node) return 999;
  const st = stagedDrafts.get(node.rel_path);
  if (st && st.detail && st.detail.order !== undefined && st.detail.order !== null && st.detail.order !== "") {
    const n = Number(st.detail.order);
    if (Number.isFinite(n)) return n;
  }
  const ren = stagedOps.get("ren:" + node.rel_path);
  if (ren && ren.payload && ren.payload.new_folder_name) {
    const pm = parseFolderMetaJS(ren.payload.new_folder_name);
    if (!(st && st.detail && st.detail.order !== undefined)) return pm.order;
  }
  if (st && st.detail && !("order" in st.detail)) {
    return parseFolderMetaJS(node.folder || node.rel_path.split("/").pop()).order;
  }
  const raw = node.order;
  if (raw !== undefined && raw !== null && raw !== "") {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return 999;
}

function renderRowHtml(node, indentCls, hasChildren, sortBucket = "") {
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
  const isStagedDel = stagedOps.has("del:" + node.rel_path);
  const renOp = stagedOps.get("ren:" + node.rel_path);
  if (isStagedDel) badges.push('<span class="mini del-tag">● 待刪除</span>');
  else if (stagedDrafts.has(node.rel_path)) badges.push('<span class="mini staged">● 已暫存</span>');
  if (renOp) badges.push(`<span class="mini ren-tag" title="套用時重新命名為 ${esc(renOp.payload.new_folder_name)}">● 待改名</span>`);
  const effOrd = getEffectiveNodeOrder(node);
  const ordInline = effOrd !== 999 ? `<span class="tree-ord">#${esc(effOrd)}</span>` : "";
  if (node.group) { const gc = node.group_color || "#c4b5fd"; badges.push(`<span class="mini" style="color:${esc(gc)};border-color:${esc(gc)}88;background:${esc(gc)}1f;" title="群組：${esc(node.group_title || node.group)}">${esc(node.group_title || node.group)}</span>`); }
  if (node.pinned) badges.push(`<span class="mini" title="置頂">${svgIcon("pinSmall", "")}置頂</span>`);
  if (node.hidden) badges.push('<span class="mini" title="已隱藏">隱藏</span>');
  if (node.required_key) badges.push(`<span class="mini mini-key" title="解鎖金鑰：${esc(node.required_key)}">${svgIcon("lockSm", "")}${esc(node.required_key)}</span>`);
  if (node.sensitive) badges.push(`<span class="mini" style="color:#fbbf24;border-color:rgba(245,158,11,0.45);" title="敏感內容警告">${svgIcon("warning", "")}敏感</span>`);
  if (node.pending_webp) badges.push('<span class="mini" style="color:#fbbf24;" title="尚有圖片待轉 WebP">待轉</span>');
  const delCls = isStagedDel ? " staged-delete" : "";
  const batchCb = (typeof batchSelectMode !== "undefined" && batchSelectMode && node.kind === "article")
    ? `<input type="checkbox" class="tree-batch-cb" data-batch-sel="${esc(node.rel_path)}" ${batchSelectedPaths.has(node.rel_path) ? "checked" : ""} />`
    : "";
  const rowHtml = `
    <div class="tree-row ${indentCls}${active}${selTree}${delCls}" data-open-path="${esc(node.rel_path)}" data-sort-bucket="${esc(sortBucket)}" role="button" tabindex="0" title="拖曳或按 Alt+↑／↓ 調整同層排序；雙擊開啟積木面板；右鍵開啟快速選單">
      ${batchCb}<span class="tree-grip" aria-hidden="true">⋮⋮</span>${chev}${thumb}
      <div class="tree-meta">
        <div class="tree-title-row">${ordInline}<div class="tree-title">${esc(node.title)}</div></div>
        ${badges.length ? `<div class="tree-badges">${badges.join("")}</div>` : ""}
      </div>
      <div class="tree-row-actions">
        <button type="button" class="tree-more-btn" data-tree-more="${esc(node.rel_path)}" data-tree-kind="${esc(node.kind)}" data-tree-del="${isStagedDel ? "1" : "0"}" title="更多操作（快速新增／下一話／複製／刪除）" aria-haspopup="menu" aria-expanded="false">⋯</button>
      </div>
    </div>`;
  const stagedDups = Array.from(stagedOps.values()).filter(o => o.op === "duplicate" && o.rel_path === node.rel_path);
  const dupRowsHtml = stagedDups.map(op => renderStagedOpRowHtml(op, indentCls)).join("");
  return rowHtml + dupRowsHtml;
}

function getStagedOpEffectiveOrder(op) {
  if (!op) return 999;
  const draftDet = stagedDrafts.get(op.id)?.detail;
  const raw = (draftDet && draftDet.order !== undefined && draftDet.order !== null && draftDet.order !== "")
    ? draftDet.order
    : (op.payload?.order !== undefined && op.payload?.order !== "" ? op.payload.order : op.defaultOrder);
  if (raw !== undefined && raw !== null && raw !== "" && typeof raw !== "boolean") {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return 999;
}

function getStagedOpEffectiveGroup(op) {
  if (!op || op.kind !== "article") return "";
  const draftDet = stagedDrafts.get(op.id)?.detail;
  if (draftDet && draftDet.group !== undefined) return String(draftDet.group || "");
  return String(op.payload?.group || "");
}

function renderStagedOpRowHtml(op, indentCls = "", groupMeta = null) {
  const isAct = currentItem && currentItem.rel_path === op.id ? " active" : "";
  const isDup = op.op === "duplicate";
  const ico = svgIcon(op.kind === "article" ? "docIcon" : "folderClosed", "+");
  const edited = stagedDrafts.has(op.id);
  const draftDet = edited ? stagedDrafts.get(op.id)?.detail : null;
  const displayTitle = (draftDet && draftDet.title) || op.title;
  const effOrd = getStagedOpEffectiveOrder(op);
  const ordInline = effOrd !== 999 ? `<span class="tree-ord">#${esc(effOrd)}</span>` : "";
  const effGrp = getStagedOpEffectiveGroup(op);
  let grpBadge = "";
  if (effGrp) {
    const gm = groupMeta && groupMeta[effGrp];
    const gc = (gm && gm.color) || "#c4b5fd";
    const gt = (gm && gm.title) || effGrp;
    grpBadge = `<span class="mini" style="color:${esc(gc)};border-color:${esc(gc)}88;background:${esc(gc)}1f;">${esc(gt)}</span>`;
  }
  return `
    <div class="tree-row ${indentCls} staged-new${isAct}" data-open-staged="${esc(op.id)}" role="button" tabindex="0" title="點擊即可編輯此暫存項目（雙擊切換至積木面板，Alt+N 可在下方快速新增）">
      <span style="width:18px;flex-shrink:0;"></span>
      <div class="tree-thumb">${ico}</div>
      <div class="tree-meta">
        <div class="tree-title-row">${ordInline}<div class="tree-title">${esc(displayTitle)}</div></div>
        <div class="tree-badges">
          <span class="mini ${isDup ? "copy-tag" : "new-tag"}">● ${isDup ? "暫存複製" : "暫存新增"}${edited ? " · 已編輯" : ""}</span>${grpBadge}
        </div>
      </div>
      <div class="tree-row-actions">
        <button type="button" class="tree-del-btn" data-unstage-op="${esc(op.id)}" style="opacity:1;" title="移除此暫存項目">刪除</button>
      </div>
    </div>`;
}

function _sortCombinedEntries(entries, opts = {}) {
  return sortByLiveOrder(entries, { ...opts, getOrder: (e) => e._effOrd, getTieKey: (e) => e._tieKey });
}

function renderTree() {
  if (!treeData) return;
  const parsedQuery = parseTreeSearchQuery($("treeSearch") ? $("treeSearch").value : "");
  const clearBtn = $("treeSearchClear");
  if (clearBtn) clearBtn.style.display = parsedQuery.hasQuery ? "inline-flex" : "none";
  const forceExpand = parsedQuery.hasQuery || activeFilter !== "all";
  const chunks = [];
  const allCreates = Array.from(stagedOps.values()).filter(o => o.op === "create");
  const placedCreateIds = new Set();
  const stagedMatchesFilter = (op) => {
    const draftDet = stagedDrafts.get(op.id)?.detail || op.payload || {};
    const flags = {
      dirty: true,
      pinned: Boolean(draftDet.pinned),
      hidden: Boolean(draftDet.hidden),
      locked: Boolean(flattenValToSearchStr(draftDet.required_key).trim() || flattenValToSearchStr(draftDet.key).trim()),
      sensitive: Boolean(draftDet.sensitive && (typeof draftDet.sensitive !== "object" || Object.keys(draftDet.sensitive).length > 0)),
    };
    if (!matchesActiveFilterFlags(flags)) return false;
    if (!parsedQuery.hasQuery) return true;
    const dir = [op.customFolderName, op.parent_rel, op.id].filter(Boolean).join(" ");
    const key = [flattenValToSearchStr(draftDet.required_key), flattenValToSearchStr(draftDet.key), flattenValToSearchStr(draftDet.sensitive)].filter(Boolean).join(" ");
    const tag = Array.isArray(draftDet.tags) ? draftDet.tags.join(" ") : "";
    const group = String(draftDet.group || "");
    const title = String(draftDet.title || op.title || "");
    const desc = String(draftDet.description || "");
    return matchesSearchQuery({
      dir: dir.toLowerCase(),
      key: key.toLowerCase(),
      tag: tag.toLowerCase(),
      group: group.toLowerCase(),
      all: [title, desc, dir, key, tag, group].filter(Boolean).join(" ").toLowerCase(),
    }, parsedQuery);
  };

  const catEntries = [
    ...(treeData.categories || []).map(cat => ({ isStaged: false, node: cat, _effOrd: getEffectiveNodeOrder(cat), _tieKey: cat.folder || cat.rel_path })),
    ...allCreates.filter(o => o.kind === "category").map(op => ({ isStaged: true, op, _effOrd: getStagedOpEffectiveOrder(op), _tieKey: op.customFolderName || op.id })),
  ];
  const sortedCatEntries = _sortCombinedEntries(catEntries, { includePinned: false, desc: false });

  for (const ce of sortedCatEntries) {
    if (ce.isStaged) {
      placedCreateIds.add(ce.op.id);
      if (stagedMatchesFilter(ce.op)) {
        chunks.push(`<div class="tree-group">${renderStagedOpRowHtml(ce.op, "")}</div>`);
      }
      continue;
    }
    const cat = ce.node;
    const projBlocks = [];
    const catStagedProjs = allCreates.filter(o => o.kind === "project" && o.parent_rel === cat.rel_path);
    const projEntries = [
      ...(cat.projects || []).map(p => ({ isStaged: false, node: p, pinned: Boolean(p.pinned), _effOrd: getEffectiveNodeOrder(p), _tieKey: p.folder || p.rel_path })),
      ...catStagedProjs.map(op => ({ isStaged: true, op, pinned: false, _effOrd: getStagedOpEffectiveOrder(op), _tieKey: op.customFolderName || op.id })),
    ];
    const sortedProjEntries = _sortCombinedEntries(projEntries, { includePinned: true, desc: false });

    for (const pe of sortedProjEntries) {
      if (pe.isStaged) {
        placedCreateIds.add(pe.op.id);
        if (stagedMatchesFilter(pe.op)) {
          projBlocks.push(renderStagedOpRowHtml(pe.op, "indent-1"));
        }
        continue;
      }
      const p = pe.node;
      const isArtDesc = String(p.default_sort || "").trim().toLowerCase() === "desc";
      const grpKeys = Object.keys(p.groups || {});
      const pStagedArts = allCreates.filter(o => o.kind === "article" && o.parent_rel === p.rel_path);
      const artEntries = [
        ...(p.articles || []).map(a => ({ isStaged: false, node: a, pinned: Boolean(a.pinned), _group_rank: a._group_rank ?? 9999, _effOrd: getEffectiveNodeOrder(a), _tieKey: a.folder || a.rel_path })),
        ...pStagedArts.map(op => {
          const g = getStagedOpEffectiveGroup(op);
          const gr = g && grpKeys.includes(g) ? grpKeys.indexOf(g) : (grpKeys.length ? grpKeys.length : 9999);
          return { isStaged: true, op, pinned: false, _group_rank: gr, _effOrd: getStagedOpEffectiveOrder(op), _tieKey: op.customFolderName || op.id };
        }),
      ];
      const sortedArtEntries = _sortCombinedEntries(artEntries, { includePinned: true, desc: isArtDesc, byGroup: true });
      const pMatches = matchesFilter(p, parsedQuery);
      let visibleArtEntries = sortedArtEntries.filter(ae => {
        if (ae.isStaged) {
          placedCreateIds.add(ae.op.id);
          return stagedMatchesFilter(ae.op);
        }
        return matchesFilter(ae.node, parsedQuery);
      });
      if (parsedQuery.hasQuery && pMatches && !visibleArtEntries.length) {
        visibleArtEntries = sortedArtEntries.filter(ae => ae.isStaged ? activeFilter === "all" || activeFilter === "dirty" : matchesFilter(ae.node, { hasQuery: false, terms: [] }));
      }
      const pCol = !forceExpand && collapsedPaths.has(p.rel_path);
      if (pMatches || visibleArtEntries.length) {
        const artHtml = visibleArtEntries.map((ae) => {
          if (ae.isStaged) return renderStagedOpRowHtml(ae.op, "indent-2", p.groups || null);
          const a = ae.node;
          const bKey = `art:${p.rel_path}:${a._group_rank ?? 9999}:${a.pinned ? 1 : 0}`;
          return renderRowHtml(a, "indent-2", false, bKey);
        }).join("");
        const pBucket = `proj:${cat.rel_path}:${p.pinned ? 1 : 0}`;
        const hasChildItems = (p.articles || []).length > 0 || pStagedArts.length > 0;
        projBlocks.push(
          renderRowHtml(p, "indent-1", hasChildItems, pBucket) +
          (artHtml ? `<div class="tree-children${pCol ? " collapsed" : ""}">${artHtml}</div>` : "")
        );
      }
    }
    if ((!parsedQuery.hasQuery && activeFilter === "all") || projBlocks.length || matchesFilter(cat, parsedQuery)) {
      const cCol = !forceExpand && collapsedPaths.has(cat.rel_path);
      const hasCatChildren = (cat.projects || []).length > 0 || catStagedProjs.length > 0;
      chunks.push(
        `<div class="tree-group">` +
        renderRowHtml(cat, "", hasCatChildren, "cat:root") +
        `<div class="tree-children${cCol ? " collapsed" : ""}">${projBlocks.join("")}</div>` +
        `</div>`
      );
    }
  }
  const orphanCreates = allCreates.filter(o => !placedCreateIds.has(o.id));
  if (orphanCreates.length) {
    chunks.push(`<div class="tree-group" style="margin-top:8px;padding-top:6px;border-top:1px dashed var(--border);">` +
      orphanCreates.map(op => renderStagedOpRowHtml(op, op.kind === "article" ? "indent-2" : (op.kind === "project" ? "indent-1" : ""))).join("") +
      `</div>`);
  }
  $("treeContainer").innerHTML = chunks.join("") || '<div style="color:var(--muted);font-size:12px;">找不到符合條件的項目。</div>';
}

$("treeContainer").addEventListener("contextmenu", (e) => {
  const row = e.target.closest(".tree-row[data-open-path]");
  if (!row || e.target.closest(".tree-quick-add")) return;
  const moreBtn = row.querySelector("[data-tree-more]");
  if (!moreBtn) return;
  e.preventDefault();
  e.stopPropagation();
  openTreeRowMoreMenu(moreBtn, { x: e.clientX, y: e.clientY });
});

$("treeContainer").addEventListener("click", (e) => {
  if (e.target.closest(".tree-quick-add")) return;
  const chev = e.target.closest("[data-chev-path]");
  if (chev) {
    e.stopPropagation();
    const p = chev.dataset.chevPath;
    if (collapsedPaths.has(p)) collapsedPaths.delete(p); else collapsedPaths.add(p);
    saveCollapsedPaths();
    renderTree();
    return;
  }
  const batchCbEl = e.target.closest("[data-batch-sel]");
  if (batchCbEl) {
    e.stopPropagation();
    const p = batchCbEl.dataset.batchSel;
    if (batchCbEl.checked) batchSelectedPaths.add(p); else batchSelectedPaths.delete(p);
    updateTreeBatchBar();
    return;
  }
  const moreBtn = e.target.closest("[data-tree-more]");
  if (moreBtn) {
    e.stopPropagation();
    openTreeRowMoreMenu(moreBtn);
    return;
  }
  const unstageBtn = e.target.closest("[data-unstage-op]");
  if (unstageBtn) {
    e.stopPropagation();
    const oid = unstageBtn.dataset.unstageOp;
    stagedOps.delete(oid);
    stagedDrafts.delete(oid);
    if (currentItem && currentItem.rel_path === oid) currentItem = null;
    updateStageButtons();
    renderTree();
    toast("已移除暫存項目");
    return;
  }
  const stagedRow = e.target.closest("[data-open-staged]");
  if (stagedRow) {
    openStagedOp(stagedRow.dataset.openStaged, false);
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

if (typeof window.azuBindPointerDrag === "function") {
  const tc = $("treeContainer");
  const clearTreeHints = (session) => {
    if (session && session.shift) window.csLiveShift.clear(session.shift);
    tc.classList.remove("is-tree-dragging");
    tc.querySelectorAll(".drag-over-blocked").forEach((el) => el.classList.remove("drag-over-blocked"));
  };
  const explainBucketMismatch = (srcBucket, dstBucket) => {
    const sp = String(srcBucket || "").split(":");
    const dp = String(dstBucket || "").split(":");
    if (sp[0] === dp[0] && sp[1] === dp[1]) {
      if (sp[0] === "proj") return "置頂與一般項目分開排序";
      if (sp[0] === "art") return sp[2] === dp[2] ? "置頂與一般文章分開排序" : "僅限同群組內排序";
    }
    return "僅限同層內排序";
  };
  const ensureTreeShiftSession = (session) => {
    if (session._shiftReady) return;
    session._shiftReady = true;
    const isCat = session.bucket === "cat:root";
    const rows = Array.from(tc.querySelectorAll(".tree-row[data-open-path]")).filter(
      (r) => r.dataset.sortBucket === session.bucket && r.getBoundingClientRect().height > 0
    );
    const items = rows.map((row) => {
      const info = findTreeNodeByPath(row.dataset.openPath);
      return {
        el: isCat ? (row.closest(".tree-group") || row) : row,
        slotEl: row,
        path: row.dataset.openPath,
        effOrd: info ? getEffectiveNodeOrder(info.node) : 999,
      };
    });
    const fromIdx = items.findIndex((it) => it.path === session.srcPath);
    session.shift = window.csLiveShift.create(tc, items, fromIdx, {
      useScrollTop: true,
      defaultGap: 4,
      shiftClass: "drag-shifting",
      slotClass: "drag-source-slot",
      previewAttr: "data-drop-preview",
      inBucketClass: "drag-in-bucket",
      activeContainerClass: "is-tree-dragging",
      initialPreview: `拖曳中 · ${session.label}`,
    });
  };
  window.azuBindPointerDrag(tc, {
    ignoreSelector: "button, input, select, textarea, a",
    scrollTarget: tc,
    onStart: (downEv) => {
      const row = downEv.target.closest(".tree-row[data-open-path]");
      if (!row || !row.dataset.sortBucket || downEv.target.closest(".tree-quick-add")) return false;
      const bucket = row.dataset.sortBucket;
      const collapseSelector = bucket === "cat:root"
        ? ".tree-group > .tree-children"
        : (bucket.startsWith("proj:") ? ".tree-children .tree-children" : "");
      const title = (row.querySelector(".tree-title")?.textContent || row.dataset.openPath).trim();
      return { srcPath: row.dataset.openPath, bucket, label: title, collapseSelector };
    },
    onMove: (x, y, hitEl, session) => {
      ensureTreeShiftSession(session);
      tc.querySelectorAll(".drag-over-blocked").forEach((el) => el.classList.remove("drag-over-blocked"));
      const hitRow = hitEl && hitEl.closest ? hitEl.closest(".tree-row[data-open-path]") : null;
      if (hitRow && tc.contains(hitRow) && hitRow.dataset.sortBucket !== session.bucket) {
        hitRow.classList.add("drag-over-blocked");
        session.setGhostHint?.(explainBucketMismatch(session.bucket, hitRow.dataset.sortBucket), true);
        return;
      }
      session.setGhostHint?.("", false);
      if (session.shift) {
        window.csLiveShift.update(session.shift, y, (targetIdx, fromIdx, targetItem) => {
          const ordText = (targetItem && targetItem.effOrd !== 999) ? ` · #${targetItem.effOrd}` : "";
          return targetIdx === fromIdx ? `原位${ordText}` : `移至此處${ordText}`;
        });
      }
    },
    onDrop: (x, y, hitEl, session) => {
      const delta = session.shift ? (session.shift.targetIdx - session.shift.fromIdx) : 0;
      clearTreeHints(session);
      if (delta !== 0) reorderSiblingNode(session.srcPath, delta, false);
    },
    onCancel: (session) => clearTreeHints(session),
  });
}

window.csReorderCurrentSibling = (delta) => {
  const ref = selectedTreePath || (currentItem && !currentItem.is_staged_op ? currentItem.rel_path : "");
  if (!ref) return;
  reorderSiblingNode(ref, delta, false);
};

function _isDraftSameAsDisk(st) {
  if (!st) return true;
  return canonicalJson(st.detail, true) === canonicalJson(st.origDetail, true) && st.md === st.origMd;
}

function _applyOrderToDetail(detailObj, origDetailObj, relPath, newOrder) {
  const folder = relPath.split("/").pop() || "";
  const pm = parseFolderMetaJS(folder);
  const origHadOrder = origDetailObj && Object.prototype.hasOwnProperty.call(origDetailObj, "order");
  // 若原本 detail.json 沒寫 order 且目標序號剛好等於資料夾前綴，移除 order 以還原乾淨狀態
  if (!origHadOrder && pm.hasPrefix && pm.order === newOrder) {
    delete detailObj.order;
  } else {
    detailObj.order = newOrder;
  }
}

function _snapshotDraftStateForPaths(paths) {
  return paths.map((rp) => {
    const st = stagedDrafts.get(rp);
    return {
      relPath: rp,
      draft: st ? JSON.parse(JSON.stringify(st)) : null,
    };
  });
}

function _restoreBatchDraftSnapshot(entries) {
  let touchedCurrent = false;
  for (const e of entries) {
    if (e.draft) {
      stagedDrafts.set(e.relPath, JSON.parse(JSON.stringify(e.draft)));
      saveLocalDraft(e.relPath, e.draft);
    } else {
      stagedDrafts.delete(e.relPath);
      clearLocalDraft(e.relPath);
    }
    if (currentItem && !currentItem.is_staged_op && currentItem.rel_path === e.relPath) {
      touchedCurrent = true;
      draftDetail = e.draft
        ? JSON.parse(JSON.stringify(e.draft.detail || {}))
        : JSON.parse(JSON.stringify(currentItem.detail || {}));
      lastSnapshot = snapshotStr();
    }
  }
  if (touchedCurrent) {
    populateEditor();
    syncDirtyFromState();
    if (isDirty) saveLocalDraft(); else clearLocalDraft();
    pushPreview(-1, "已還原排序");
  }
  updateStageButtons();
  updateUndoButtons();
  renderTree();
}

async function stageNodeOrderChange(relPath, newOrder) {
  if (currentItem && !currentItem.is_staged_op && currentItem.rel_path === relPath) {
    const existing = stagedDrafts.get(relPath);
    const origDet = existing ? existing.origDetail : (currentItem.detail || {});
    _applyOrderToDetail(draftDetail, origDet, relPath, newOrder);
    $("f_order").value = draftDetail.order ?? "";
    syncDirtyFromState();
    lastSnapshot = snapshotStr();
    if (isDirty) saveLocalDraft(); else clearLocalDraft();
    pushPreview(-1, `已調整排序：#${newOrder}`);
    return;
  }
  let st = stagedDrafts.get(relPath);
  if (!st) {
    const item = await apiGet("/api/item?path=" + encodeURIComponent(relPath), { defaultError: "讀取項目資料失敗" });
    const det = JSON.parse(JSON.stringify(item.detail || {}));
    st = {
      title: det.title || relPath.split("/").pop(),
      detail: det,
      md: item.md_text,
      origDetail: JSON.parse(JSON.stringify(item.detail || {})),
      origMd: item.md_text,
      autoCoverName: item.auto_cover_name || "",
    };
  }
  _applyOrderToDetail(st.detail, st.origDetail, relPath, newOrder);
  if (_isDraftSameAsDisk(st)) {
    stagedDrafts.delete(relPath);
    clearLocalDraft(relPath);
  } else {
    stagedDrafts.set(relPath, st);
    saveLocalDraft(relPath, st);
  }
}

async function reorderSiblingNode(relPath, targetOrDelta, isDrop = false) {
  const info = findTreeNodeByPath(relPath);
  if (!info) return;
  let isDesc = false;
  let bucket = [];
  if (info.kind === "category") {
    bucket = sortByLiveOrder(info.siblings, { includePinned: false, desc: false });
  } else if (info.kind === "project") {
    const samePin = info.siblings.filter((p) => Boolean(p.pinned) === Boolean(info.node.pinned));
    bucket = sortByLiveOrder(samePin, { includePinned: true, desc: false });
  } else {
    isDesc = String(info.parentNode?.default_sort || "").trim().toLowerCase() === "desc";
    const grpRank = info.node._group_rank ?? 9999;
    const sameBucket = info.siblings.filter((a) => (a._group_rank ?? 9999) === grpRank && Boolean(a.pinned) === Boolean(info.node.pinned));
    bucket = sortByLiveOrder(sameBucket, { includePinned: true, desc: isDesc, byGroup: true });
  }
  const fromIdx = bucket.findIndex((n) => n.rel_path === relPath);
  if (fromIdx < 0 || bucket.length < 2) return;

  let toIdx = fromIdx;
  if (isDrop) {
    const dstIdx = bucket.findIndex((n) => n.rel_path === targetOrDelta.targetPath);
    if (dstIdx < 0) return;
    toIdx = targetOrDelta.insertAfter ? dstIdx + 1 : dstIdx;
    if (fromIdx < toIdx) toIdx--;
  } else {
    toIdx = fromIdx + targetOrDelta;
  }
  if (toIdx < 0 || toIdx >= bucket.length || toIdx === fromIdx) return;

  let slots = bucket.map((n) => getEffectiveNodeOrder(n));
  const hasTieOrUnordered = slots.some((v, idx) => idx > 0 && (isDesc ? v >= slots[idx - 1] : v <= slots[idx - 1])) || slots.some((v) => v === 999);
  if (hasTieOrUnordered) {
    slots = isDesc
      ? bucket.map((_, idx) => bucket.length - idx)
      : bucket.map((_, idx) => idx + 1);
  }

  const reordered = [...bucket];
  const [moved] = reordered.splice(fromIdx, 1);
  reordered.splice(toIdx, 0, moved);

  const changes = [];
  for (let i = 0; i < reordered.length; i++) {
    const node = reordered[i];
    const nextOrd = slots[i];
    if (getEffectiveNodeOrder(node) !== nextOrd) {
      changes.push({ relPath: node.rel_path, nextOrd });
    }
  }
  if (!changes.length) return;

  try {
    commitHistory();
    const affectedPaths = changes.map((c) => c.relPath);
    const beforeSnap = _snapshotDraftStateForPaths(affectedPaths);
    for (const c of changes) {
      await stageNodeOrderChange(c.relPath, c.nextOrd);
    }
    const afterSnap = _snapshotDraftStateForPaths(affectedPaths);
    undoStack.push({ __batchOrder: true, before: beforeSnap, after: afterSnap });
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack = [];
    updateUndoButtons();
    updateStageButtons();
    renderTree();
    toast(`已暫存排序調整（影響 ${changes.length} 筆，可 Ctrl+Z 完整復原）`);
  } catch (err) {
    toast(err.message || "調整排序失敗", true);
  }
}

function findTreeNodeByPath(relPath) {
  const cats = (treeData && treeData.categories) || [];
  for (const c of cats) {
    if (c.rel_path === relPath) return { node: c, kind: "category", parentRel: "", siblings: cats, projCount: (c.projects || []).length, artCount: (c.projects || []).reduce((n, p) => n + (p.articles || []).length, 0) };
    const projs = c.projects || [];
    for (const p of projs) {
      if (p.rel_path === relPath) return { node: p, kind: "project", parentRel: c.rel_path, siblings: projs, projCount: 0, artCount: (p.articles || []).length };
      const arts = p.articles || [];
      for (const a of arts) {
        if (a.rel_path === relPath) return { node: a, kind: "article", parentRel: p.rel_path, parentNode: p, siblings: arts, projCount: 0, artCount: 0 };
      }
    }
  }
  return null;
}

function getSiblingsInfo(kind, parentRel = "") {
  let siblings = (treeData && treeData.categories) || [];
  if (kind === "project") {
    const c = siblings.find((x) => x.rel_path === parentRel);
    siblings = (c && c.projects) || [];
  } else if (kind === "article") {
    for (const c of siblings) {
      const p = (c.projects || []).find((x) => x.rel_path === parentRel);
      if (p) { siblings = p.articles || []; break; }
    }
  }
  return { kind, parentRel, siblings };
}

function getNextSiblingOrder(info, excludeRelPath = null) {
  let maxOrd = 0;
  const pushOrd = (val) => {
    if (val === undefined || val === null || val === "" || typeof val === "boolean") return;
    const n = Number(val);
    if (Number.isFinite(n) && n !== 999 && n > maxOrd) maxOrd = Math.floor(n);
  };
  if (info && Array.isArray(info.siblings)) {
    for (const sib of info.siblings) {
      if (excludeRelPath && sib.rel_path === excludeRelPath) continue;
      const renOp = stagedOps.get(`ren:${sib.rel_path}`);
      if (renOp && renOp.payload && renOp.payload.new_folder_name) {
        const rm = parseFolderMetaJS(renOp.payload.new_folder_name);
        if (rm.order !== null) { pushOrd(rm.order); continue; }
      }
      pushOrd(sib.order);
    }
  }
  const parentRel = info ? (info.parentRel || "") : "";
  const kind = info ? info.kind : "";
  for (const op of stagedOps.values()) {
    if (op.op !== "duplicate" && op.op !== "create") continue;
    if (excludeRelPath && (op.id === excludeRelPath || op.rel_path === excludeRelPath)) continue;
    if (kind && op.kind !== kind) continue;
    const opParent = getStagedOpParentRel(op);
    if (opParent !== parentRel) continue;
    const draftOrd = stagedDrafts.get(op.id)?.detail?.order;
    pushOrd(draftOrd !== undefined ? draftOrd : (op.defaultOrder ?? op.payload?.order));
  }
  return maxOrd + 1;
}

function duplicateTreeItem(relPath) {
  if (!relPath) return;
  const info = findTreeNodeByPath(relPath);
  const title = info ? info.node.title : relPath.split("/").pop();
  const kind = info ? info.kind : "article";
  const parentRel = info ? (info.parentRel || "") : "";
  const nextOrder = getNextSiblingOrder(info);
  const srcFolder = relPath.split("/").pop() || "item";
  const srcMeta = parseFolderMetaJS(srcFolder);
  const defaultFolderName = `${formatOrderPrefix(nextOrder)}_${srcMeta.slug}_copy`;
  const opId = `dup:${relPath}:${Date.now()}`;
  stagedOps.set(opId, {
    id: opId,
    op: "duplicate",
    kind,
    parent_rel: parentRel,
    defaultOrder: nextOrder,
    customFolderName: defaultFolderName,
    rel_path: relPath,
    title: `${title} (複製)`,
    payload: { rel_path: relPath, folder_name_override: defaultFolderName },
    summary: `以末位前綴 ${defaultFolderName} 複製「${title}」（${kind === "article" ? "含 detail.json 與 Markdown 模板" : "複製 detail.json 與內容／積木，不附帶內部子項目"}）`,
  });
  selectedTreePath = "";
  updateStageButtons();
  renderTree();
  openStagedOp(opId, false).then(() => {
    const rowEl = document.querySelector(`[data-open-staged="${CSS.escape(opId)}"]`);
    if (rowEl) rowEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  toast(`已暫存複製「${title}」（序號 #${nextOrder}），已切換至複製項目`);
}

function createNextEpisodeItem(relPath) {
  if (!relPath) return;
  const info = findTreeNodeByPath(relPath);
  const title = info ? info.node.title : relPath.split("/").pop();
  const kind = info ? info.kind : "article";
  const parentRel = info ? (info.parentRel || "") : "";
  const nextOrder = getNextSiblingOrder(info);
  const defaultFolderName = `${formatOrderPrefix(nextOrder)}_ep${nextOrder}`;
  const nextTitle = /^#(\d+)/.test(title) ? title.replace(/^#(\d+).*$/, (_, n) => `#${Number(n) + 1} `) : `#${nextOrder} `;
  const opId = `dup:${relPath}:next:${Date.now()}`;
  stagedOps.set(opId, {
    id: opId,
    op: "duplicate",
    is_next_episode: true,
    kind,
    parent_rel: parentRel,
    defaultOrder: nextOrder,
    customFolderName: defaultFolderName,
    rel_path: relPath,
    title: nextTitle,
    payload: { rel_path: relPath, folder_name_override: defaultFolderName },
    summary: `延續「${title}」建立下一話 ${defaultFolderName}（自動遞增編號並清空內文）`,
  });
  selectedTreePath = "";
  updateStageButtons();
  renderTree();
  openStagedOp(opId, false).then(() => {
    const rowEl = document.querySelector(`[data-open-staged="${CSS.escape(opId)}"]`);
    if (rowEl) rowEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
    if ($("f_title")) { $("f_title").focus(); $("f_title").setSelectionRange($("f_title").value.length, $("f_title").value.length); }
  });
  toast(`已建立下一話草稿「${nextTitle.trim()}」（序號 #${nextOrder}）`);
}

let _treeMoreMenuEl = null;
let _treeMoreAnchorBtn = null;
function closeTreeRowMoreMenu() {
  if (_treeMoreMenuEl) { _treeMoreMenuEl.remove(); _treeMoreMenuEl = null; }
  if (_treeMoreAnchorBtn) { _treeMoreAnchorBtn.setAttribute("aria-expanded", "false"); _treeMoreAnchorBtn = null; }
}
function openTreeRowMoreMenu(btn, coords = null) {
  if (!coords && _treeMoreAnchorBtn === btn) { closeTreeRowMoreMenu(); return; }
  closeTreeRowMoreMenu();
  const relPath = btn.dataset.treeMore || "";
  const kind = btn.dataset.treeKind || "";
  const isDel = btn.dataset.treeDel === "1";
  const kindLabel = kind === "category" ? "分類" : (kind === "project" ? "專案" : "文章");
  const hasDecimalSib = hasDecimalOrdersInBucket(relPath);
  const menu = document.createElement("div");
  menu.className = "tree-more-menu";
  menu.setAttribute("role", "menu");
  const items = [];
  items.push(`<button type="button" class="tree-more-item is-accent" data-act="quick_after" role="menuitem">在下方快速新增${kindLabel}</button>`);
  if (kind === "category") {
    items.push(`<button type="button" class="tree-more-item" data-act="quick_child" role="menuitem">在此新增專案</button>`);
  } else if (kind === "project") {
    items.push(`<button type="button" class="tree-more-item" data-act="quick_child" role="menuitem">在此新增文章</button>`);
  }
  items.push(`<button type="button" class="tree-more-item" data-act="modal_after" role="menuitem">在下方新增${kindLabel}（詳設）…</button>`);
  items.push(`<div class="tree-more-sep" role="separator"></div>`);
  if (kind === "article") {
    items.push(`<button type="button" class="tree-more-item is-ok" data-act="next" role="menuitem">下一話</button>`);
  }
  items.push(`<button type="button" class="tree-more-item" data-act="dup" role="menuitem">複製</button>`);
  if (hasDecimalSib) {
    items.push(`<button type="button" class="tree-more-item is-warn" data-act="norm_ord" role="menuitem">重整同層序號為整數</button>`);
  }
  items.push(`<button type="button" class="tree-more-item is-danger" data-act="del" role="menuitem">${isDel ? "復原刪除" : "刪除"}</button>`);
  menu.innerHTML = items.join("");
  document.body.appendChild(menu);
  const mw = menu.offsetWidth || 168;
  const mh = menu.offsetHeight || 180;
  let left, top;
  if (coords && Number.isFinite(coords.x) && Number.isFinite(coords.y)) {
    left = Math.min(window.innerWidth - mw - 8, Math.max(8, coords.x));
    top = (coords.y + mh > window.innerHeight - 8) ? Math.max(8, coords.y - mh) : coords.y;
  } else {
    const r = btn.getBoundingClientRect();
    left = Math.min(window.innerWidth - mw - 8, Math.max(8, r.right - mw));
    top = (r.bottom + 4 + mh > window.innerHeight - 8) ? Math.max(8, r.top - mh - 4) : (r.bottom + 4);
  }
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  _treeMoreMenuEl = menu;
  _treeMoreAnchorBtn = btn;
  btn.setAttribute("aria-expanded", "true");
  menu.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const actBtn = ev.target.closest("[data-act]");
    if (!actBtn) return;
    const act = actBtn.dataset.act;
    closeTreeRowMoreMenu();
    if (act === "quick_after") openInlineQuickAddAfter(relPath);
    else if (act === "quick_child") openInlineQuickAddChild(relPath);
    else if (act === "modal_after") {
      const info = findTreeNodeByPath(relPath);
      if (info) {
        openCreateItemModal({
          kind: info.kind,
          parentRel: info.parentRel || "",
          group: info.kind === "article" ? (info.node.group || "") : "",
          anchorPath: relPath,
          insertMode: "after",
        });
      }
    } else if (act === "norm_ord") normalizeSiblingOrders(relPath);
    else if (act === "next") createNextEpisodeItem(relPath);
    else if (act === "dup") duplicateTreeItem(relPath, btn);
    else if (act === "del") requestDeleteTreeItem(relPath);
  });
}
document.addEventListener("click", (e) => {
  if (_treeMoreMenuEl && !_treeMoreMenuEl.contains(e.target) && e.target !== _treeMoreAnchorBtn) closeTreeRowMoreMenu();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeTreeRowMoreMenu(); });
window.addEventListener("scroll", closeTreeRowMoreMenu, true);

function requestDeleteTreeItem(relPath) {
  if (!relPath) return;
  const delKey = "del:" + relPath;
  if (stagedOps.has(delKey)) {
    stagedOps.delete(delKey);
    updateStageButtons();
    renderTree();
    toast("已取消暫存刪除");
    return;
  }
  const info = findTreeNodeByPath(relPath);
  pendingDeleteNode = { relPath, info };
  const title = info ? info.node.title : relPath;
  const kindLabel = info ? ({ category: "分類", project: "專案", article: "文章" }[info.kind] || info.kind) : "項目";
  $("deleteItemDesc").textContent = `確定要刪除${kindLabel}「${title}」嗎？`;
  $("deleteItemPath").textContent = relPath;
  let impact = "將連同該目錄內的檔案一併移除（套用前系統會先自動 ZIP 備份）。";
  if (info && info.kind === "category") impact = `影響範圍：包含 ${info.projCount} 個專案、${info.artCount} 篇文章（套用前將自動 ZIP 備份）。`;
  else if (info && info.kind === "project") impact = `影響範圍：包含 ${info.artCount} 篇文章（套用前將自動 ZIP 備份）。`;
  $("deleteItemImpact").textContent = impact;
  $("deleteItemModal").classList.add("open");
}

$("cancelDeleteBtn").addEventListener("click", () => {
  pendingDeleteNode = null;
  $("deleteItemModal").classList.remove("open");
});
$("deleteItemModal").addEventListener("click", (e) => {
  if (e.target.id === "deleteItemModal") { pendingDeleteNode = null; $("deleteItemModal").classList.remove("open"); }
});
$("confirmDeleteBtn").addEventListener("click", () => {
  if (!pendingDeleteNode) return;
  const { relPath, info } = pendingDeleteNode;
  const title = info ? info.node.title : relPath;
  const kind = info ? info.kind : "article";
  const delKey = "del:" + relPath;
  stagedOps.set(delKey, {
    id: delKey,
    op: "delete",
    kind,
    rel_path: relPath,
    title,
    payload: { rel_path: relPath },
    summary: `刪除 ${kind} 目錄「${relPath}」（正式套用前自動壓縮備份至 .backups/）`,
  });
  pendingDeleteNode = null;
  $("deleteItemModal").classList.remove("open");
  updateStageButtons();
  renderTree();
  toast(`已將「${title}」加入暫存刪除`);
});

$("treeContainer").addEventListener("dblclick", (e) => {
  if (e.target.closest(".tree-quick-add") || e.target.closest(".tree-row-actions") || e.target.closest("[data-chev-path]")) return;
  const stagedRow = e.target.closest("[data-open-staged]");
  if (stagedRow && stagedRow.dataset.openStaged) {
    openStagedOp(stagedRow.dataset.openStaged, true);
    return;
  }
  const row = e.target.closest("[data-open-path]");
  if (row && row.dataset.openPath) {
    selectedTreePath = row.dataset.openPath;
    selectItem(row.dataset.openPath, true);
  }
});

/* ---- Sensitive, Tags, Keys, Media ---- */
function _splitLegacySensitiveEntry(rawStr) {
  const s = String(rawStr ?? "").trim();
  if (!s) return null;
  const m = s.match(/^(.*?)\s+\|\s+(.*)$/);
  if (m) {
    const left = m[1].trim();
    const bypass = m[2].trim();
    if (left) return { types: left.split(/[,+&]|\|\|/).map((x) => x.trim().toUpperCase()).filter(Boolean), bypass: parseSensitiveBypass(bypass) };
  }
  return { types: s.split(/[,+&]|\|\|/).map((x) => x.trim().toUpperCase()).filter(Boolean), bypass: true };
}
function normalizeSensitiveMap(raw) {
  if (!raw) return {};
  if (typeof raw === "object" && !Array.isArray(raw)) {
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (v === false) continue;
      const parsed = _splitLegacySensitiveEntry(k);
      if (parsed && parsed.bypass !== true && v === true) {
        parsed.types.forEach((t) => { out[t] = parsed.bypass; });
      } else {
        out[k.trim().toUpperCase()] = v;
      }
    }
    return out;
  }
  if (Array.isArray(raw)) {
    const out = {};
    raw.forEach((v) => {
      const parsed = _splitLegacySensitiveEntry(v);
      if (parsed) parsed.types.forEach((t) => { out[t] = parsed.bypass; });
    });
    return out;
  }
  if (raw === true) return { DEFAULT: true };
  const out = {};
  const parsed = _splitLegacySensitiveEntry(raw);
  if (parsed) parsed.types.forEach((t) => { out[t] = parsed.bypass; });
  return out;
}
function assignSensitiveMap(targetDetail, mapObj) {
  if (!Object.keys(mapObj).length) delete targetDetail.sensitive;
  else targetDetail.sensitive = mapObj;
}
function writeSensitiveMap(mapObj) {
  assignSensitiveMap(draftDetail, mapObj);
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
function setSensCustomVisible(inp, widget, visible) {
  if (widget && widget.box) {
    widget.box.style.display = visible ? "flex" : "none";
    widget.box.style.flex = "1 1 220px";
    widget.box.style.minWidth = "180px";
  } else if (inp) {
    inp.style.display = visible ? "block" : "none";
  }
}
function syncSensBypassAddUI() {
  const sel = $("sensBypassSelect");
  const inp = $("sensBypassInput");
  if (!sel || !inp) return;
  const cur = sel.value || "";
  sel.innerHTML = buildSensitiveBypassOptions(cur);
  const isCustom = sel.value === "__CUSTOM__";
  setSensCustomVisible(inp, sensBypassTagInput, isCustom);
  if (!isCustom) {
    inp.value = "";
    if (sensBypassTagInput) sensBypassTagInput.sync();
  }
}
function mutateSensitiveMap(mutator) {
  const m = normalizeSensitiveMap(draftDetail.sensitive);
  mutator(m);
  writeSensitiveMap(m);
}
function renderSensitiveList() {
  for (const w of sensRowWidgets) { try { if (w && typeof w.destroy === "function") w.destroy(); } catch {} }
  sensRowWidgets = [];
  const keys = collectKnownKeys();
  const entries = Object.entries(normalizeSensitiveMap(draftDetail.sensitive));
  $("sensList").innerHTML = entries.map(([k, v]) => {
    const formatted = formatSensitiveBypass(v);
    const selVal = !formatted ? "" : (keys.includes(formatted) ? formatted : "__CUSTOM__");
    const isCustom = selVal === "__CUSTOM__";
    return `
    <div class="sens-row" style="flex-wrap:wrap;">
      <strong style="color:#fbbf24;min-width:74px;">${svgIcon("warning", "")} ${esc(k)}</strong>
      <select class="sel" data-edit-sens-sel="${esc(k)}" style="min-width:145px;padding:4px 8px;font-size:11.5px;">${buildSensitiveBypassOptions(selVal)}</select>
      <input class="inp" data-edit-sens-custom="${esc(k)}" value="${esc(isCustom ? formatted : "")}" placeholder="輸入金鑰按 Enter 或逗號新增（逗號=OR）" style="flex:1;min-width:140px;padding:4px 8px;font-size:11.5px;display:${isCustom ? "block" : "none"};" />
      <button type="button" class="btn small danger" data-del-sens="${esc(k)}">刪除</button>
    </div>`;
  }).join("") || '<div class="sens-empty-state">目前未設定敏感頁面警告（訪客可直接瀏覽）</div>';
  const sensBox = $("subSensBox");
  const sensPill = $("sensStatusPill");
  if (sensBox) sensBox.classList.toggle("is-configured", entries.length > 0);
  if (sensPill) {
    sensPill.textContent = entries.length ? `已啟用・${entries.length} 條規則` : "未設定";
    sensPill.classList.toggle("is-active", entries.length > 0);
  }
  const rowWidgets = new Map();
  $("sensList").querySelectorAll("[data-edit-sens-custom]").forEach((inp) => {
    const k = inp.dataset.editSensCustom;
    const isVis = inp.style.display !== "none";
    let w = null;
    if (typeof window.azuCreateTagInput === "function") {
      w = attachConditionKeyCombobox(window.azuCreateTagInput(inp, {
        suggestions: [],
        placeholder: "輸入金鑰按 Enter 或逗號新增（逗號=OR）",
        caseInsensitive: false,
        onChange: () => mutateSensitiveMap((m) => { m[k] = parseSensitiveBypass(inp.value); }),
      }));
      setSensCustomVisible(inp, w, isVis);
      rowWidgets.set(k, w);
      sensRowWidgets.push(w);
    } else {
      inp.addEventListener("change", () => mutateSensitiveMap((m) => { m[k] = parseSensitiveBypass(inp.value); }));
    }
  });
  $("sensList").querySelectorAll("[data-edit-sens-sel]").forEach((sel) => {
    sel.addEventListener("change", () => {
      const k = sel.dataset.editSensSel;
      const customInp = $("sensList").querySelector(`[data-edit-sens-custom="${CSS.escape(k)}"]`);
      const w = rowWidgets.get(k);
      if (sel.value === "__CUSTOM__") {
        setSensCustomVisible(customInp, w, true);
        if (w && w.entry) w.entry.focus();
        else if (customInp) customInp.focus();
        return;
      }
      setSensCustomVisible(customInp, w, false);
      if (customInp) customInp.value = "";
      if (w) w.sync();
      mutateSensitiveMap((m) => { m[k] = parseSensitiveBypass(sel.value); });
    });
  });
  $("sensList").querySelectorAll("[data-del-sens]").forEach((b) => {
    b.addEventListener("click", () => mutateSensitiveMap((m) => { delete m[b.dataset.delSens]; }));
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
  refreshTagSuggestions();
  renderTagQuickBar();
  syncTagInputState();
  refreshKeySuggestions();
  const sensTpls = (treeData && treeData.sensitive_templates) || ["DEFAULT"];
  $("sensSelect").innerHTML = sensTpls.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
  if ($("sensSelect")._azuColorSelect) $("sensSelect")._azuColorSelect.sync();
  renderPreviewKeyCheckboxes();
}

function collectKnownKeys() {
  const keys = new Set();
  const addPhysKey = (raw) => {
    if (Array.isArray(raw)) { raw.forEach(addPhysKey); return; }
    if (typeof raw !== "string") return;
    raw.split(/\|\||&&|[+,]/).forEach((part) => {
      const tok = part.trim().replace(/^\(+|\)+$/g, "").trim();
      if (!tok || /^READ:/i.test(tok)) return;
      const clean = tok.replace(/\|\s*SILENT\s*$/i, "").replace(/\|\d+$/, "").trim();
      if (clean) keys.add(clean);
    });
  };
  ((treeData && treeData.known_keys) || []).forEach(addPhysKey);
  const scanText = (txt) => {
    if (typeof txt !== "string") return;
    const cleaned = txt.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]+`/g, "");
    for (const m of cleaned.matchAll(/(?:::secret|::stealth|!!|\?\?)\[([^\]]+)\]/gi)) {
      addPhysKey(m[1]);
    }
    for (const m of cleaned.matchAll(/\+\+(?:\[\s*KEY:([^\]\n]+)\]|KEY:([^+\n]+))/gi)) {
      addPhysKey(m[1] || m[2]);
    }
  };
  if (draftDetail) {
    addPhysKey(draftDetail.required_key);
    addPhysKey(draftDetail.key);
    scanText(draftDetail.title);
    scanText(draftDetail.description);
  }
  scanText(draftMd);
  return sortKeysNewestFirst(Array.from(keys));
}
function getSortedKnownKeys() {
  return sortKeysNewestFirst((treeData && treeData.known_keys) || []);
}
function getGrantKeySuggestions() {
  return getSortedKnownKeys().filter((k) => !/^READ:/i.test(String(k || "").trim()));
}
function getActiveProjectIdForSuggestions() {
  const rel = currentItem && currentItem.rel_path;
  if (!rel || !treeData) return "";
  for (const c of treeData.categories || []) {
    for (const p of c.projects || []) {
      if (p.rel_path === rel || (p.articles || []).some((a) => a.rel_path === rel)) {
        return String(p.id || p.folder || "").trim();
      }
    }
  }
  return "";
}
function queryConditionKeyItems(query) {
  const raw = String(query || "").trim();
  const needle = raw.toLowerCase();
  const activeProjId = getActiveProjectIdForSuggestions();

  // Build project index from treeData (only projects with articles)
  const projects = [];
  if (treeData && Array.isArray(treeData.categories)) {
    for (const c of treeData.categories) {
      for (const p of c.projects || []) {
        const pId = String(p.id || p.folder || "").trim();
        const arts = Array.isArray(p.articles) ? p.articles : [];
        if (!pId || !arts.length) continue;
        projects.push({ id: pId, title: String(p.title || pId).trim(), articles: arts, groups: (p.groups && typeof p.groups === "object") ? p.groups : {} });
      }
    }
  }

  // Tier 2: READ:<proj>[@<group>][:|]<subQuery> or READ:<proj>@<groupQuery>
  const tier2 = raw.match(/^READ:([^:|@]+)(?:@([^:|]*))?([:|])(.*)$/i) || raw.match(/^READ:([^:|@]+)@([^:|]*)$/i);
  if (tier2) {
    const projNeedle = tier2[1].trim().toLowerCase();
    const grpRaw = (tier2[2] || "").trim();
    const sep = tier2[3] || "@";
    const subRaw = (tier2[4] || "").trim();
    const subNeedle = subRaw.toLowerCase();
    const proj = projects.find((p) => p.id.toLowerCase() === projNeedle);
    if (proj) {
      const out = [];
      const groupEntries = Object.entries(proj.groups || {}).map(([gid, ginfo]) => {
        const gTitle = String((ginfo && ginfo.title) || gid).trim();
        const cnt = proj.articles.filter((a) => String(a.group || "").trim() === gid).length;
        return { id: gid, title: gTitle, count: cnt };
      });
      const matchedGrp = grpRaw ? groupEntries.find((g) => g.id.toLowerCase() === grpRaw.toLowerCase()) : null;
      const scopeId = matchedGrp ? `${proj.id}@${matchedGrp.id}` : proj.id;
      const scopeTitle = matchedGrp ? `${proj.title}・${matchedGrp.title}` : proj.title;
      const scopeTotal = matchedGrp ? matchedGrp.count : proj.articles.length;

      if (!subNeedle && sep !== "@") {
        out.push({ value: "READ:", label: "← 返回專案清單", meta: scopeTitle, keepOpen: true, isBack: true });
      }
      const buildGroupReadItems = (g) => [
        { value: `READ:${proj.id}@${g.id}|1`, label: `READ:${proj.id}@${g.id}|1`, meta: `${proj.title}・${g.title} · 群組讀滿篇數 (${g.count} 篇)`, kind: "read_threshold" },
        { value: `READ:${proj.id}@${g.id}:*`, label: `READ:${proj.id}@${g.id}:*`, meta: `${proj.title}・${g.title} · 群組全部讀完 (${g.count} 篇)`, kind: "read_all" },
      ];
      if (sep === "@") {
        const gq = grpRaw.toLowerCase();
        if (!gq) out.push({ value: `READ:${proj.id}:`, label: "← 返回專案文章清單", meta: proj.title, keepOpen: true, isBack: true });
        for (const g of groupEntries) {
          if (gq && !g.id.toLowerCase().includes(gq) && !g.title.toLowerCase().includes(gq)) continue;
          out.push(...buildGroupReadItems(g));
        }
        return out;
      }
      if (sep === "|") {
        const seen = new Set();
        const pushThresh = (v, meta) => {
          if (seen.has(v)) return;
          seen.add(v);
          out.push({ value: v, label: v, meta, kind: "read_threshold" });
        };
        if (/^\d+$/.test(subRaw) && parseInt(subRaw, 10) >= 1) {
          pushThresh(`READ:${scopeId}|${subRaw}`, `${scopeTitle} · 讀滿 ${subRaw} 篇`);
          pushThresh(`READ:${scopeId}|${subRaw}|SILENT`, `${scopeTitle} · 讀滿 ${subRaw} 篇（靜音）`);
        } else if (/^\d+\|/i.test(subRaw)) {
          const num = subRaw.split("|")[0];
          if (parseInt(num, 10) >= 1) {
            pushThresh(`READ:${scopeId}|${num}|SILENT`, `${scopeTitle} · 讀滿 ${num} 篇（靜音）`);
          }
        }
        const presets = [1, Math.min(3, scopeTotal), scopeTotal].filter((n, i, arr) => n >= 1 && arr.indexOf(n) === i);
        for (const n of presets) {
          const cand = `READ:${scopeId}|${n}`;
          if (!subNeedle || String(n).startsWith(subNeedle) || cand.toLowerCase().includes(needle)) {
            pushThresh(cand, `${scopeTitle} · 讀滿 ${n} 篇`);
          }
        }
        return out;
      }
      // sep === ":" -> wildcard, count shortcuts (project + groups), and article list (search by ID or title)
      if (matchedGrp) {
        const sp = { value: `READ:${scopeId}:*`, label: `READ:${scopeId}:*`, meta: `${scopeTitle} · 群組全部讀完 (${scopeTotal} 篇)`, kind: "read_all" };
        if (!subNeedle || sp.value.toLowerCase().includes(subNeedle) || "*".includes(subNeedle)) out.push(sp);
        return out;
      }
      const specials = [
        { value: `READ:${proj.id}:*`, label: `READ:${proj.id}:*`, meta: `${proj.title} · 全部讀完 (${proj.articles.length} 篇)`, kind: "read_all" },
        { value: `READ:${proj.id}|1`, label: `READ:${proj.id}|1`, meta: `${proj.title} · 讀滿指定篇數（可改數字）`, kind: "read_threshold" },
        ...groupEntries.flatMap(buildGroupReadItems),
      ];
      for (const sp of specials) {
        if (!subNeedle || sp.value.toLowerCase().includes(subNeedle) || sp.meta.toLowerCase().includes(subNeedle)) {
          out.push(sp);
        }
      }
      for (const a of proj.articles) {
        const aId = String(a.id || a.folder || "").trim();
        if (!aId) continue;
        const aTitle = String(a.title || aId).trim();
        const val = `READ:${proj.id}:${aId}`;
        if (!subNeedle || aId.toLowerCase().includes(subNeedle) || aTitle.toLowerCase().includes(subNeedle) || val.toLowerCase().includes(needle)) {
          out.push({ value: val, label: val, meta: aTitle, kind: "read_article" });
        }
      }
      return out;
    }
  }

  // Tier 1: Physical keys + 1 entry per Project (active project first)
  const physItems = getGrantKeySuggestions()
    .filter((k) => !needle || k.toLowerCase().includes(needle))
    .map((k) => ({ value: k, label: k, meta: "既有金鑰", kind: "key" }));

  const activeProjs = [];
  const otherProjs = [];
  const projNeedle = needle.startsWith("read:") ? needle.slice(5) : needle;
  const isReadIntent = needle.startsWith("read");
  for (const p of projects) {
    const val = `READ:${p.id}:`;
    const matches = !needle
      || (isReadIntent && (!projNeedle || p.id.toLowerCase().includes(projNeedle) || p.title.toLowerCase().includes(projNeedle)))
      || val.toLowerCase().includes(needle)
      || p.id.toLowerCase().includes(needle)
      || p.title.toLowerCase().includes(needle);
    if (!matches) continue;
    const item = {
      value: val,
      label: val,
      meta: `${p.title} · ${p.articles.length} 篇 ▸`,
      keepOpen: true,
      kind: "read_project",
    };
    if (activeProjId && p.id === activeProjId) activeProjs.push(item);
    else otherProjs.push(item);
  }
  const projItems = [...activeProjs, ...otherProjs];
  return isReadIntent ? [...projItems, ...physItems] : [...physItems, ...projItems];
}
window.azuQueryConditionKeyItems = queryConditionKeyItems;

function attachConditionKeyCombobox(widget) {
  if (!widget || !widget.entry || widget._csCondComboBound) return widget;
  widget._csCondComboBound = true;
  const inp = widget.entry;
  const wrap = document.createElement("span");
  wrap.className = "azu-combo-wrap";
  wrap.style.flex = "1 1 120px";
  wrap.style.minWidth = "100px";
  if (inp.parentNode) {
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);
  }
  const caret = document.createElement("span");
  caret.className = "azu-combo-caret";
  caret.textContent = "▾";
  wrap.appendChild(caret);

  const menu = document.createElement("div");
  menu.className = "azu-combo-menu";
  document.body.appendChild(menu);

  let filtered = [];
  let activeIdx = -1;

  const positionMenu = () => {
    const anchor = widget.box || inp;
    const r = anchor.getBoundingClientRect();
    const w = Math.max(r.width, 240);
    menu.style.left = Math.max(6, Math.min(r.left, window.innerWidth - w - 8)) + "px";
    menu.style.width = w + "px";
    const spaceBelow = window.innerHeight - r.bottom - 10;
    if (spaceBelow < 160 && r.top > spaceBelow) {
      menu.style.top = "auto";
      menu.style.bottom = (window.innerHeight - r.top + 4) + "px";
      menu.style.maxHeight = Math.min(280, r.top - 12) + "px";
    } else {
      menu.style.bottom = "auto";
      menu.style.top = (r.bottom + 4) + "px";
      menu.style.maxHeight = Math.min(280, Math.max(120, spaceBelow)) + "px";
    }
  };

  const close = () => { menu.classList.remove("open"); activeIdx = -1; };

  const renderMenu = (q) => {
    if (inp.disabled || inp.readOnly) { close(); return; }
    const existing = new Set((typeof widget.getValues === "function" ? widget.getValues() : []).map((t) => String(t).toLowerCase()));
    const dyn = queryConditionKeyItems(String(q || "")) || [];
    filtered = dyn.filter((it) => {
      if (!it) return false;
      if (!it.keepOpen) {
        const vk = String(it.value != null ? it.value : it.label || "").toLowerCase();
        if (existing.has(vk)) return false;
      }
      return true;
    });
    if (!filtered.length) { close(); return; }
    if (activeIdx >= filtered.length) activeIdx = filtered.length - 1;
    menu.innerHTML = filtered.slice(0, 120).map((it, idx) =>
      `<div class="azu-combo-item${idx === activeIdx ? " is-active" : ""}" data-cidx="${idx}"><span>${esc(it.label || it.value)}</span>${it.meta ? `<span class="azu-combo-meta">${esc(it.meta)}</span>` : ""}</div>`
    ).join("");
    positionMenu();
    menu.classList.add("open");
  };

  const choose = (it) => {
    if (!it || inp.disabled || inp.readOnly) return;
    if (it.keepOpen) {
      inp.value = it.value != null ? it.value : (it.label || "");
      activeIdx = -1;
      inp.focus();
      try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch {}
      renderMenu(inp.value);
      return;
    }
    const val = it.value || it.label || "";
    inp.value = "";
    close();
    if (val && typeof widget.add === "function") widget.add(val);
    if (inp.isConnected) inp.focus();
  };

  const onFocus = () => renderMenu(inp.value);
  const onBlur = () => {
    if (/^READ:[^:|@]+[:@]$/i.test(String(inp.value || "").trim())) {
      inp.value = "";
    }
    close();
  };
  const onInput = () => { activeIdx = -1; renderMenu(inp.value); };
  const onKeydown = (e) => {
    if (!menu.classList.contains("open")) {
      if (e.key === "ArrowDown") { e.preventDefault(); e.stopImmediatePropagation(); renderMenu(inp.value); }
      return;
    }
    const syncActiveRow = () => {
      const rows = menu.querySelectorAll("[data-cidx]");
      rows.forEach((r, i) => {
        const on = i === activeIdx;
        r.classList.toggle("is-active", on);
        if (on && typeof r.scrollIntoView === "function") r.scrollIntoView({ block: "nearest" });
      });
    };
    if (e.key === "ArrowDown") {
      e.preventDefault(); e.stopImmediatePropagation();
      activeIdx = Math.min(filtered.length - 1, activeIdx + 1);
      syncActiveRow();
    } else if (e.key === "ArrowUp") {
      e.preventDefault(); e.stopImmediatePropagation();
      activeIdx = Math.max(0, activeIdx - 1);
      syncActiveRow();
    } else if (e.key === "Enter" && activeIdx >= 0 && filtered[activeIdx]) {
      e.preventDefault(); e.stopImmediatePropagation();
      choose(filtered[activeIdx]);
    } else if (e.key === "Escape") {
      e.preventDefault(); e.stopImmediatePropagation();
      close();
    }
  };
  const onMenuDown = (e) => {
    const row = e.target && e.target.closest("[data-cidx]");
    if (!row) return;
    e.preventDefault();
    e.stopPropagation();
    const idx = Number(row.dataset.cidx);
    if (filtered[idx]) choose(filtered[idx]);
  };
  const onDocDown = (e) => {
    if (!wrap.isConnected) { cleanup(); return; }
    const path = typeof e.composedPath === "function" ? e.composedPath() : null;
    const inside = path ? (path.includes(wrap) || path.includes(menu)) : (wrap.contains(e.target) || menu.contains(e.target));
    if (!inside) close();
  };
  const onWinScroll = () => {
    if (!wrap.isConnected) { cleanup(); return; }
    if (menu.classList.contains("open")) positionMenu();
  };

  inp.addEventListener("focus", onFocus);
  inp.addEventListener("blur", onBlur, true);
  inp.addEventListener("input", onInput);
  inp.addEventListener("keydown", onKeydown, true);
  menu.addEventListener("mousedown", onMenuDown);
  document.addEventListener("mousedown", onDocDown);
  window.addEventListener("scroll", onWinScroll, true);

  const cleanup = () => {
    close();
    inp.removeEventListener("focus", onFocus);
    inp.removeEventListener("blur", onBlur, true);
    inp.removeEventListener("input", onInput);
    inp.removeEventListener("keydown", onKeydown, true);
    menu.removeEventListener("mousedown", onMenuDown);
    document.removeEventListener("mousedown", onDocDown);
    window.removeEventListener("scroll", onWinScroll, true);
    if (menu.parentNode) menu.parentNode.removeChild(menu);
  };
  const origDestroy = widget.destroy;
  widget.destroy = () => {
    cleanup();
    if (typeof origDestroy === "function") origDestroy();
  };
  return widget;
}

function refreshKeySuggestions() {
  const grantKeys = getGrantKeySuggestions();
  if (grantKeyTagInput) grantKeyTagInput.setSuggestions(grantKeys);
}
function sortKeysNewestFirst(arr) {
  const splitParts = (s) => String(s || "").split(/(\d+)/);
  return [...arr].sort((a, b) => {
    const pa = splitParts(a);
    const pb = splitParts(b);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const sa = pa[i] ?? "";
      const sb = pb[i] ?? "";
      if (sa === sb) continue;
      const na = /^\d+$/.test(sa);
      const nb = /^\d+$/.test(sb);
      if (na && nb) {
        const diff = Number(sb) - Number(sa);
        if (diff !== 0) return diff;
      } else {
        const cmp = sa.toLowerCase().localeCompare(sb.toLowerCase());
        if (cmp !== 0) return cmp;
      }
    }
    return String(a).localeCompare(String(b));
  });
}

function renderPreviewKeyCheckboxes() {
  const arr = collectKnownKeys();
  $("pvKeyChecks").innerHTML = arr.map((k) =>
    `<label class="toggle" style="padding:2px 7px;font-size:11px;"><input type="checkbox" data-pv-key="${esc(k)}" ${unlockedCustomKeys.has(k) ? "checked" : ""}/> ${svgIcon("lockSm", "")} ${esc(k)}</label>`
  ).join("") || '<span style="font-size:11px;color:var(--muted);">目前無偵測到金鑰</span>';
  $("pvKeyChecks").querySelectorAll("[data-pv-key]").forEach((cb) => {
    cb.addEventListener("change", () => {
      if (cb.checked) unlockedCustomKeys.add(cb.dataset.pvKey);
      else unlockedCustomKeys.delete(cb.dataset.pvKey);
      pushPreview(-1, `金鑰預覽：${cb.dataset.pvKey}`);
    });
  });
}

let selectedFlagKey = "";
let tagEntryCombo = null;
let ghSyncTagInput = null;
let grantKeyTagInput = null;
let sensBypassTagInput = null;
let sensRowWidgets = [];

function isExpirableTag(baseUpper) {
  const expList = (treeData && treeData.expirable_tags) || [];
  return expList.includes(String(baseUpper || "").toUpperCase());
}

function refreshTagSuggestions() {
  if (!tagEntryCombo) return;
  const sysTags = (treeData && treeData.status_tags) || {};
  const seen = new Set();
  const items = [];
  Object.keys(sysTags).forEach((name) => {
    seen.add(name.toLowerCase());
    items.push({ value: name, label: name, meta: "系統", color: tagColor(name) });
  });
  (window.azuStudioTagsCatalog || []).forEach((t) => {
    const key = String(t.name || "").toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    items.push({ value: t.name, label: t.name, meta: `${t.count}` });
  });
  tagEntryCombo.setItems(items);
}

function syncTagInputState() {
  const row = $("tagDateRow");
  const targetEl = $("tagDateTarget");
  const dateInp = $("tagDateInput");
  if (!row || !targetEl || !dateInp) return;
  const tags = (draftDetail && Array.isArray(draftDetail.tags)) ? draftDetail.tags : [];
  if (selectedFlagKey && draftDetail) {
    const upper = String(selectedFlagKey).toUpperCase();
    if (isExpirableTag(upper)) {
      const val = draftDetail[selectedFlagKey] !== undefined ? draftDetail[selectedFlagKey] : draftDetail[upper];
      row.style.display = "flex";
      targetEl.textContent = `${upper} 到期日：`;
      dateInp.disabled = false;
      dateInp.value = typeof val === "string" ? val.trim() : "";
      return;
    }
    selectedFlagKey = "";
  }
  if (selectedTagIdx >= 0 && selectedTagIdx < tags.length) {
    const raw = String(tags[selectedTagIdx] || "");
    const colon = raw.indexOf(":");
    const base = (colon >= 0 ? raw.slice(0, colon) : raw).trim().toUpperCase();
    if (isExpirableTag(base)) {
      row.style.display = "flex";
      targetEl.textContent = `${base} 到期日：`;
      dateInp.disabled = false;
      dateInp.value = colon >= 0 ? raw.slice(colon + 1).trim() : "";
      return;
    }
    selectedTagIdx = -1;
  }
  row.style.display = "none";
  dateInp.value = "";
}

function addTagValues(rawText) {
  if (!draftDetail) return false;
  const parts = String(rawText || "").split(/[,，\n]+/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return false;
  const knownSys = new Map(Object.keys((treeData && treeData.status_tags) || {}).map((k) => [k.toUpperCase(), k]));
  const flagKeys = getMetaFlagKeys();
  let changed = false;
  parts.forEach((raw) => {
    const colon = raw.indexOf(":");
    const rawBase = (colon >= 0 ? raw.slice(0, colon) : raw).trim();
    const rawDt = colon >= 0 ? raw.slice(colon + 1).trim() : "";
    const upperBase = rawBase.toUpperCase();
    const canonicalBase = knownSys.get(upperBase) || rawBase;
    const tag = rawDt ? `${canonicalBase}:${rawDt}` : canonicalBase;

    const matchFlagKey = flagKeys.find((k) => String(k).toUpperCase() === upperBase);
    if (matchFlagKey) {
      selectedTagIdx = -1;
      selectedFlagKey = isExpirableTag(upperBase) ? matchFlagKey : "";
      applyMetaFlagValue(matchFlagKey, rawDt || true, `已更新狀態旗標 ${matchFlagKey}`);
      renderMetaFlagTags();
      changed = true;
      return;
    }
    draftDetail.tags = Array.isArray(draftDetail.tags) ? draftDetail.tags : [];
    const existingIdx = draftDetail.tags.findIndex((t) => String(t).split(":")[0].trim().toUpperCase() === upperBase);
    if (existingIdx >= 0) {
      if (rawDt || draftDetail.tags[existingIdx] !== tag) {
        draftDetail.tags[existingIdx] = tag;
        changed = true;
      }
      selectedFlagKey = "";
      selectedTagIdx = isExpirableTag(upperBase) ? existingIdx : -1;
    } else {
      draftDetail.tags.push(tag);
      changed = true;
      selectedFlagKey = "";
      selectedTagIdx = isExpirableTag(upperBase) ? draftDetail.tags.length - 1 : -1;
    }
  });
  if (changed) {
    renderTagPills();
    syncTagInputState();
    markChanged(-1, "已更新狀態標籤");
  } else {
    renderTagPills();
    syncTagInputState();
  }
  return changed;
}

function renderTagQuickBar() {
  const bar = $("tagQuickBar");
  if (!bar) return;
  const sysTags = Object.keys((treeData && treeData.status_tags) || {});
  if (!sysTags.length) { bar.innerHTML = ""; return; }
  const activeBases = new Set();
  getMetaFlagKeys().forEach((fk) => {
    const val = draftDetail && (draftDetail[fk] !== undefined ? draftDetail[fk] : draftDetail[fk.toUpperCase()]);
    if (val) activeBases.add(String(fk).toUpperCase());
  });
  ((draftDetail && Array.isArray(draftDetail.tags)) ? draftDetail.tags : []).forEach((t) => {
    activeBases.add(String(t).split(":")[0].trim().toUpperCase());
  });
  bar.innerHTML = '<span class="tag-quick-label">系統狀態快選：</span>' + sysTags.map((t) => {
    const on = activeBases.has(t.toUpperCase());
    const col = tagColor(t);
    const style = on ? `background:${col};` : "";
    const dot = on ? "" : `<span class="tag-quick-dot" style="background:${col}"></span>`;
    return `<button type="button" class="tag-quick-pill${on ? " is-active" : ""}" data-quick-tag="${esc(t)}" style="${style}" title="${on ? "點擊編輯或移除" : "點擊加入"} ${esc(t)}">${dot}${esc(t)}</button>`;
  }).join("");
  bar.querySelectorAll("[data-quick-tag]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!draftDetail) return;
      const name = btn.dataset.quickTag;
      const upper = name.toUpperCase();
      const matchFlag = getMetaFlagKeys().find((k) => String(k).toUpperCase() === upper);
      if (matchFlag) {
        const cur = draftDetail[matchFlag] !== undefined ? draftDetail[matchFlag] : draftDetail[upper];
        if (cur) {
          if (isExpirableTag(upper) && selectedFlagKey !== matchFlag) {
            selectedTagIdx = -1;
            selectedFlagKey = matchFlag;
            renderTagPills(); syncTagInputState();
            $("tagDateInput").focus();
          } else {
            selectedFlagKey = "";
            applyMetaFlagValue(matchFlag, false, `已移除狀態旗標 ${matchFlag}`);
            renderMetaFlagTags();
          }
        } else {
          addTagValues(name);
        }
        return;
      }
      const tags = Array.isArray(draftDetail.tags) ? draftDetail.tags : [];
      const idx = tags.findIndex((t) => String(t).split(":")[0].trim().toUpperCase() === upper);
      if (idx >= 0) {
        if (isExpirableTag(upper) && selectedTagIdx !== idx) {
          selectedFlagKey = "";
          selectedTagIdx = idx;
          renderTagPills(); syncTagInputState();
          $("tagDateInput").focus();
        } else {
          const removedTag = draftDetail.tags[idx];
          draftDetail.tags.splice(idx, 1);
          if (!draftDetail.tags.length) delete draftDetail.tags;
          if (selectedTagIdx === idx) selectedTagIdx = -1;
          else if (selectedTagIdx > idx) selectedTagIdx--;
          clearFlagForRemovedTag(removedTag);
          renderTagPills(); syncTagInputState(); markChanged(-1, "已更新狀態標籤");
        }
      } else {
        addTagValues(name);
      }
    });
  });
}

function renderTagPills() {
  const tags = (draftDetail && Array.isArray(draftDetail.tags)) ? draftDetail.tags : [];
  if (selectedTagIdx >= tags.length) selectedTagIdx = -1;
  const flagKeys = getMetaFlagKeys();
  const activeFlagPills = [];
  const activeFlagBases = new Set();
  flagKeys.forEach((fk) => {
    if (!draftDetail) return;
    const val = draftDetail[fk] !== undefined ? draftDetail[fk] : draftDetail[fk.toUpperCase()];
    if (!val) return;
    const upper = String(fk).toUpperCase();
    const dt = typeof val === "string" ? val.trim() : "";
    activeFlagBases.add(upper);
    activeFlagPills.push({ fk, label: dt ? `${upper}:${dt}` : upper, base: upper, dt });
  });
  if (selectedFlagKey && !activeFlagBases.has(String(selectedFlagKey).toUpperCase())) selectedFlagKey = "";
  const flagHtml = activeFlagPills.map((fp) => `
    <span class="tag-pill${selectedFlagKey === fp.fk ? " selected-pill" : ""}" style="background:${tagColor(fp.label)}" data-sel-flag="${esc(fp.fk)}" title="獨立狀態旗標（寫入頂層 ${esc(fp.fk)} 欄位，點此可設定到期日或點 × 關閉）">
      ${esc(fp.label)} <button type="button" data-del-flag="${esc(fp.fk)}">×</button>
    </span>`).join("");
  const customHtml = tags.map((t, i) => {
    const base = String(t).split(":")[0].trim().toUpperCase();
    if (activeFlagBases.has(base)) return "";
    const expHint = isExpirableTag(base) ? "點擊設定到期日或點 × 移除" : "點 × 移除";
    return `
    <span class="tag-pill${i === selectedTagIdx ? " selected-pill" : ""}" style="background:${tagColor(t)}" data-sel-tag="${i}" title="${expHint}">
      ${esc(t)} <button type="button" data-del-tag="${i}">×</button>
    </span>`;
  }).join("");
  $("tagPills").innerHTML = flagHtml + customHtml;
  $("tagPills").querySelectorAll("[data-del-flag]").forEach((b) => {
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const fk = b.dataset.delFlag;
      if (selectedFlagKey === fk) selectedFlagKey = "";
      applyMetaFlagValue(fk, false, `已移除狀態旗標 ${fk}`);
      renderMetaFlagTags();
    });
  });
  $("tagPills").querySelectorAll("[data-sel-flag]").forEach((pill) => {
    pill.addEventListener("click", () => {
      const fp = activeFlagPills.find((x) => x.fk === pill.dataset.selFlag);
      if (!fp || !isExpirableTag(fp.base)) return;
      selectedTagIdx = -1;
      selectedFlagKey = selectedFlagKey === fp.fk ? "" : fp.fk;
      renderTagPills(); syncTagInputState();
      if (selectedFlagKey) $("tagDateInput").focus();
    });
  });
  $("tagPills").querySelectorAll("[data-del-tag]").forEach((b) => {
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const di = Number(b.dataset.delTag);
      const removedTag = draftDetail.tags[di];
      draftDetail.tags.splice(di, 1);
      if (!draftDetail.tags.length) delete draftDetail.tags;
      if (selectedTagIdx === di) selectedTagIdx = -1;
      else if (selectedTagIdx > di) selectedTagIdx--;
      clearFlagForRemovedTag(removedTag);
      renderTagPills(); syncTagInputState(); markChanged(-1, "已更新狀態標籤");
    });
  });
  $("tagPills").querySelectorAll("[data-sel-tag]").forEach((pill) => {
    pill.addEventListener("click", () => {
      const idx = Number(pill.dataset.selTag);
      const raw = String(tags[idx] || "");
      const base = raw.split(":")[0].trim().toUpperCase();
      if (!isExpirableTag(base)) return;
      selectedFlagKey = "";
      selectedTagIdx = selectedTagIdx === idx ? -1 : idx;
      renderTagPills(); syncTagInputState();
      if (selectedTagIdx >= 0) $("tagDateInput").focus();
    });
  });
  renderTagQuickBar();
}

function renderMediaGrid() {
  const media = getEffectiveMediaList(currentItem);
  const activeCount = media.filter((m) => !m._stagedDelete).length;
  $("mediaCountPill").textContent = `${activeCount} 張`;
  $("mediaGrid").innerHTML = media.map((m) => {
    const isSel = !m._stagedDelete && ((draftDetail.cover || "") === m.webp_name || (draftDetail.cover || "") === m.name);
    let badge = "";
    if (m._stagedDelete) badge = '<span class="media-badge is-staged-del">待刪除</span>';
    else if (m._stagedUpload) badge = '<span class="media-badge is-staged-up">待上傳</span>';
    else if (m.is_ori) badge = '<span class="media-badge ori">ORI 原圖</span>';
    else if (m.pending_webp) badge = '<span class="media-badge">待轉 WebP</span>';
    const actBtn = m._stagedDelete
      ? `<button type="button" class="media-del is-undo" title="取消刪除" data-undo-del-media="${esc(m.name)}">↺</button>`
      : `<button type="button" class="media-del" title="${m._stagedUpload ? "移除暫存圖片" : "暫存刪除圖片"}" data-del-media="${esc(m.name)}" data-del-ori="${m.is_ori ? "1" : "0"}">×</button>`;
    return `
      <div class="media-card${isSel ? " selected" : ""}${m.is_ori ? " is-ori" : ""}${m._stagedUpload ? " is-staged-up" : ""}${m._stagedDelete ? " is-staged-del" : ""}" data-media-webp="${esc(m.webp_name)}" data-media-ori="${m.is_ori ? "1" : "0"}">
        ${badge}
        ${actBtn}
        <img src="${esc(m.url)}" alt="" loading="lazy" />
        <div class="media-cap" title="${esc(m.name)}">${esc(m.name)}</div>
      </div>`;
  }).join("") || '<div style="font-size:12px;color:var(--muted);">此資料夾內目前沒有圖片。</div>';

  $("mediaGrid").querySelectorAll(".media-card").forEach((card, idx) => {
    card.addEventListener("click", () => {
      const m = media[idx];
      if (!m || m._stagedDelete) return;
      openMediaActionSheet(m);
    });
  });
  $("mediaGrid").querySelectorAll("[data-del-media]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      deleteMediaItem(btn.dataset.delMedia, btn.dataset.delOri === "1");
    });
  });
  $("mediaGrid").querySelectorAll("[data-undo-del-media]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const b = currentItem ? stagedMedia.get(currentItem.rel_path) : null;
      if (b) {
        b.deletes.delete(btn.dataset.undoDelMedia);
        cleanupEmptyStagedMediaBucket(currentItem.rel_path);
        updateStageButtons();
        renderMediaGrid();
        toast("已取消刪除 " + btn.dataset.undoDelMedia);
      }
    });
  });
}

let _activeMediaActionItem = null;

async function deleteMediaItem(fname, isOri) {
  if (!currentItem || !fname) return false;
  const rel = currentItem.rel_path;
  const b = getStagedMediaBucket(rel, false);
  if (b && b.uploads.has(fname)) {
    const up = b.uploads.get(fname);
    if (up && up.blobUrl) { try { URL.revokeObjectURL(up.blobUrl); } catch {} }
    b.uploads.delete(fname);
    cleanupEmptyStagedMediaBucket(rel);
    updateStageButtons();
    renderMediaGrid();
    if (mdEditorMode === "blocks") renderVisualBlocks();
    toast("已移除暫存上傳圖片：" + fname);
    return true;
  }
  const warn = isOri ? "警告：這是 _ori 保留原圖！要將其標記為待刪除嗎：" : "要將圖片標記為待刪除（儲存時才正式刪除）：";
  if (!(await window.azuConfirm(warn + fname + "？", { danger: true }))) return false;
  const bucket = getStagedMediaBucket(rel, true);
  bucket.deletes.add(fname);
  updateStageButtons();
  renderMediaGrid();
  if (mdEditorMode === "blocks") renderVisualBlocks();
  toast("已暫存刪除圖片：" + fname + "（按儲存後正式刪除）");
  return true;
}

function openMediaActionSheet(m) {
  if (!currentItem || !m) return;
  _activeMediaActionItem = m;
  const modal = $("mediaActionModal");
  if (!modal) return;
  const isCover = (draftDetail.cover || "") === m.webp_name || (draftDetail.cover || "") === m.name;
  const ext = (m.name.split(".").pop() || "").toLowerCase();
  const canConvertWebp = !m.is_ori && ext !== "webp" && ext !== "svg";

  $("maName").textContent = m.name;
  $("maDim").textContent = "讀取尺寸中...";
  const thumb = $("maThumb");
  thumb.onload = () => {
    $("maDim").textContent = `${thumb.naturalWidth} × ${thumb.naturalHeight} px（.${ext || "?"}）`;
  };
  thumb.onerror = () => { $("maDim").textContent = `格式：.${ext || "?"}`; };
  thumb.src = m.url;

  const badges = [];
  if (isCover) badges.push('<span class="ma-pill is-cover">目前封面</span>');
  if (m.is_ori) badges.push('<span class="ma-pill is-ori">ORI 受保護原圖</span>');
  if (m.pending_webp) badges.push('<span class="ma-pill is-warn">待轉 WebP</span>');
  $("maBadges").innerHTML = badges.join("");

  const setCoverBtn = $("maSetCoverBtn");
  setCoverBtn.disabled = Boolean(m.is_ori || isCover);
  setCoverBtn.textContent = m.is_ori ? "ORI 原圖不可設為封面" : (isCover ? "目前已是封面圖片" : "設為封面圖片 (cover)");

  const convBtn = $("maConvertWebpBtn");
  convBtn.style.display = canConvertWebp ? "" : "none";
  convBtn.disabled = false;

  const editBtn = $("maEditCropBtn");
  editBtn.disabled = ext === "svg";
  editBtn.textContent = ext === "svg" ? "SVG 向量圖不適用像素裁切" : "裁切／縮放／另存編輯";

  modal.classList.add("open");
}

(function initMediaActionModal() {
  const modal = $("mediaActionModal");
  if (!modal) return;
  const close = () => { modal.classList.remove("open"); _activeMediaActionItem = null; };
  $("closeMediaActionBtn")?.addEventListener("click", close);
  modal.addEventListener("click", (e) => { if (e.target === modal) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && modal.classList.contains("open")) close(); });

  $("maSetCoverBtn")?.addEventListener("click", () => {
    const m = _activeMediaActionItem;
    if (!m || m.is_ori) return;
    draftDetail.cover = m.webp_name;
    $("f_cover").value = m.webp_name;
    renderMediaGrid();
    markChanged(-1, "已更換封面圖片");
    toast(`已將 ${m.webp_name} 設為封面`);
    close();
  });

  $("maEditCropBtn")?.addEventListener("click", () => {
    const m = _activeMediaActionItem;
    close();
    if (m && typeof openCropForExistingMedia === "function") openCropForExistingMedia(m);
  });

  $("maConvertWebpBtn")?.addEventListener("click", async () => {
    const m = _activeMediaActionItem;
    if (!m || !currentItem) return;
    const btn = $("maConvertWebpBtn");
    btn.disabled = true;
    try {
      const res = await apiPost("/api/media/convert_webp", { rel_path: currentItem.rel_path, filename: m.name });
      currentItem.media = res.item.media; treeData = res.tree;
      renderMediaGrid(); renderTree(); if (mdEditorMode === "blocks") renderVisualBlocks(); pushPreview(-1, "已轉為 WebP");
      toast(res.converted ? `已轉檔為 ${res.webp_rel}` : `${m.name} 已是 WebP`);
      close();
    } catch (err) {
      toast(err.message, true);
      btn.disabled = false;
    }
  });

  $("maCopyPathBtn")?.addEventListener("click", async () => {
    const m = _activeMediaActionItem;
    if (!m) return;
    const refPath = "./" + (m.is_ori ? m.name : m.webp_name);
    const ok = typeof window.azuCopyText === 'function' ? await window.azuCopyText(refPath) : false;
    toast(ok ? `已複製 ${refPath}` : `引用路徑：${refPath}`);
  });

  $("maDeleteBtn")?.addEventListener("click", async () => {
    const m = _activeMediaActionItem;
    if (!m) return;
    const ok = await deleteMediaItem(m.name, Boolean(m.is_ori));
    if (ok) close();
  });
})();

async function uploadMediaFiles(fileList, toastPrefix = "已暫存圖片：") {
  if (!currentItem || !fileList || !fileList.length) return [];
  const asOri = Boolean($("uploadAsOri") && $("uploadAsOri").checked);
  const rel = currentItem.rel_path;
  const bucket = getStagedMediaBucket(rel, true);
  const stagedNames = [];
  for (const file of Array.from(fileList)) {
    try {
      const b64 = await new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result);
        fr.onerror = reject;
        fr.readAsDataURL(file);
      });
      const safeName = String(file.name || "image.png").replace(/[\\/:*?"<>|]/g, "_").trim() || "image.png";
      const prev = bucket.uploads.get(safeName);
      if (prev && prev.blobUrl) { try { URL.revokeObjectURL(prev.blobUrl); } catch {} }
      const blobUrl = URL.createObjectURL(file);
      bucket.uploads.set(safeName, { filename: safeName, data_b64: b64, as_ori: asOri, blobUrl });
      bucket.deletes.delete(safeName);
      stagedNames.push(safeName);
      toast(toastPrefix + safeName + "（儲存時寫入硬碟）");
    } catch (err) { toast(err.message, true); }
  }
  if (stagedNames.length) updateStageButtons();
  else cleanupEmptyStagedMediaBucket(rel);
  return stagedNames;
}
async function handleUploadFiles(fileList) {
  const uploaded = await uploadMediaFiles(fileList, "已加入圖片：");
  if (!uploaded.length) return;
  renderMediaGrid(); renderTree(); if (mdEditorMode === "blocks") renderVisualBlocks(); pushPreview(-1, "已上傳新圖片");
}

/* ---- Editor Population & Preview Sync ---- */
function applyLoadedItem(item, newTree = null, autoOpenPalette = false) {
  if (newTree) treeData = newTree;
  currentItem = item;
  foldedBlockIndices.clear();
  collapsedToolbarIndices.clear();
  collapsedWrapGroups.clear();
  textBlockUiState.clear();
  if (typeof multiSelectedBlocks !== "undefined" && multiSelectedBlocks) multiSelectedBlocks.clear();
  selectedBlockIdx = -1;
  // Establish disk baseline first, then restore any staged edits for this item!
  draftDetail = JSON.parse(JSON.stringify(item.detail || {}));
  draftMd = _normMdForSnapshot(item.md_text);
  resetHistory();
  const recBanner = $("draftRecoveryBanner");
  if (recBanner) recBanner.style.display = "none";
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
  if (!staged && !item.is_staged_op) {
    const savedLocal = readLocalDraft(item.rel_path);
    if (savedLocal) {
      const sameDetail = canonicalJson(savedLocal.detail || {}, true) === canonicalJson(draftDetail || {}, true);
      const sameMd = _normMdForSnapshot(savedLocal.md) === _normMdForSnapshot(draftMd);
      if (!sameDetail || !sameMd) {
        const dt = savedLocal.ts ? new Date(savedLocal.ts).toLocaleString("zh-TW", { hour12: false }) : "先前";
        if ($("draftRecoveryText")) $("draftRecoveryText").textContent = `偵測到 ${dt} 尚未套用的本機草稿，是否還原？`;
        if ($("draftRecoveryBanner")) {
          $("draftRecoveryBanner").style.display = "flex";
          $("draftRecoveryBanner").dataset.relPath = item.rel_path;
        }
      } else {
        clearLocalDraft(item.rel_path);
      }
    }
  }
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
  const _stagedOp = currentItem.is_staged_op ? stagedOps.get(currentItem.rel_path) : null;
  const _displayPath = (_stagedOp && _stagedOp.rel_path) || currentItem.rel_path || "";
  const _segs = String(_displayPath).split("/").filter((s) => s && s !== "projects" && s !== "articles");
  const _shortPath = _segs.length > 2 ? "…/" + _segs.slice(-2).join("/") : _segs.join("/");
  $("activePathPill").textContent = (_shortPath || _displayPath) + (_stagedOp ? "（暫存）" : "");
  $("activePathPill").title = _displayPath;
  $("kindPill").textContent = currentItem.kind;

  $("f_title").value = draftDetail.title ?? "";
  $("f_order").value = draftDetail.order ?? "";
  const curOrigFolder = currentItem.is_staged_op
    ? (stagedOps.get(currentItem.rel_path)?.customFolderName || currentItem.folder_name || "")
    : (currentItem.rel_path.split("/").pop() || "");
  const curRenOp = !currentItem.is_staged_op ? stagedOps.get("ren:" + currentItem.rel_path) : null;
  const curFolderVal = curRenOp ? curRenOp.payload.new_folder_name : curOrigFolder;
  $("f_folder_name").value = curFolderVal;
  updateFolderAndOrderHints(curFolderVal, Boolean(curRenOp));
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
  syncGithubControlsFromDraft();
  $("f_lang").value = draftDetail.lang ?? "";
  $("f_min_sys").value = draftDetail.min_sys_version ?? "";
  $("f_default_sort_wrap").style.display = (currentItem.kind === "project" || currentItem.kind === "category") ? "flex" : "none";
  $("f_default_sort").value = draftDetail.default_sort ?? "";
  $("f_key").value = Array.isArray(draftDetail.required_key) ? draftDetail.required_key.join(" || ") : (draftDetail.required_key ?? "");
  syncReqKeyBuilderFromInput();
  $("f_lock_mode").value = draftDetail.lock_mode ?? "";
  if ($("f_lock_mode")._azuColorSelect) $("f_lock_mode")._azuColorSelect.sync();
  if ($("f_lock_prompt")) $("f_lock_prompt").value = draftDetail.lock_prompt ?? "";
  const rawGrant = draftDetail.key;
  $("f_grant_key").value = Array.isArray(rawGrant) ? rawGrant.join(", ") : (rawGrant ?? "");
  syncKeySubboxStatus();
  if (grantKeyTagInput) grantKeyTagInput.sync();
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
    $("mdFileTitle").textContent = `文章積木編輯區（${currentItem.md_name || currentItem.md_file || "index.md"}）`;
    $("f_md").value = draftMd ?? "";
    if ($("f_md")._csMdHl) $("f_md")._csMdHl.sync();
    setMdMode(mdEditorMode);
    checkDeprecatedSyntax();
  }

  renderBackupSelect(currentItem.backups || []);
  updateSiblingNavButtons();
  setEditorTab(editorTab, false);
}

function buildPreviewFramePayload(relPath, detail, md, autoCoverName, extra = {}) {
  return Object.assign({
    type: "render-preview",
    theme: previewTheme,
    keyMode: $("pvKeyMode").value,
    unlockedKeys: Array.from(unlockedCustomKeys),
    relPath,
    folder: String(relPath || "").split("/").pop() || "",
    detail,
    autoCoverName: autoCoverName || "",
    mdText: md,
    previewMdText: md,
    statusTags: (treeData && treeData.status_tags) || {},
    metadataFlagTags: (treeData && treeData.metadata_flag_tags) || ["new", "updated", "wip", "archived"],
  }, extra);
}

function pushPreview(activeBlockIdx = -1, activeActionLabel = "") {
  if (window.StudioUX && typeof window.StudioUX.refreshEditorUxBar === "function") {
    window.StudioUX.refreshEditorUxBar(draftMd);
  }
  if (previewOgMode) renderOgPreview();
  if (!previewReady || !currentItem || !draftDetail) return;
  const frame = $("previewFrame");
  if (!frame || !frame.contentWindow) return;
  const previewMdText = (typeof draftMd === "string" && mdEditorMode === "blocks")
    ? serializeBlocksToMd(parsedBlocks, true)
    : draftMd;
  frame.contentWindow.postMessage(buildPreviewFramePayload(
    currentItem.rel_path, draftDetail, draftMd, currentItem.auto_cover_name || "", {
      pwaMode: previewPwaMode,
      restoreScrollY: pendingRestoreScrollY,
      folder: currentItem.folder,
      previewMdText,
      activeBlockIdx,
      activeActionLabel,
    }
  ), window.location.origin);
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
      setEditorTab("content");
      if (mdEditorMode !== "blocks") setMdMode("blocks");
      $("mdSection").classList.remove("collapsed");
      if (typeof window.csSyncStickyOffsets === "function") window.csSyncStickyOffsets();
      selectVisualBlock(idx, true, false, false, true);
      toast(`已跳轉並選取積木 #${idx + 1}`);
    }
  } else if (ev.origin === window.location.origin && ev.data && ev.data.type === "select-group") {
    const gid = String(ev.data.groupId || "");
    if (gid && currentItem && currentItem.kind === "project") {
      setEditorTab("content");
      $("projectGroupsSection").classList.remove("collapsed");
      collapsedProjGroups.delete(gid);
      if (typeof window.csSyncStickyOffsets === "function") window.csSyncStickyOffsets();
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

async function fetchTree(retry = 1) {
  try {
    treeData = await apiGet("/api/tree", { defaultError: "載入目錄失敗" });
    populateMetadataDropdowns();
    restoreStagedOpsOnce();
    renderTree();
  } catch (err) {
    if (retry > 0) {
      await new Promise((r) => setTimeout(r, 450));
      return fetchTree(retry - 1);
    }
    $("treeContainer").innerHTML = `<div style="color:#f87171;font-size:12px;">目錄載入錯誤：${esc(err.message)}</div>`;
    toast(err.message, true);
  }
}

async function selectItem(relPath, jumpToPalette = false) {
  commitHistory();
  try {
    const data = await apiGet("/api/item?path=" + encodeURIComponent(relPath), { defaultError: "載入失敗" });
    applyLoadedItem(data, null, jumpToPalette);
  } catch (err) { toast(err.message, true); }
}

function setFieldVal(key, val, isNum = false) {
  if (val === "" || val === null || val === undefined) delete draftDetail[key];
  else draftDetail[key] = isNum ? Number(val) : val;
  markChanged(-1, `已更新：${key}`);
}

function updateFolderAndOrderHints(folderName, isRenameStaged = false) {
  const pm = parseFolderMetaJS(folderName);
  const orderEl = $("f_order");
  if (orderEl) {
    orderEl.placeholder = pm.hasPrefix ? `跟隨資料夾：${pm.order}` : "未指定 (999)";
  }
  const hintEl = $("f_folder_hint");
  if (hintEl) {
    const base = pm.hasPrefix
      ? `解析前綴 #${pm.order} · 識別名 ${pm.slug}`
      : `無序號前綴 · 預設排序 999`;
    hintEl.textContent = isRenameStaged ? `${base}（待改名）` : base;
    hintEl.style.color = isRenameStaged ? "#fbbf24" : "var(--muted)";
  }
}

$("f_folder_name").addEventListener("input", () => {
  if (!currentItem) return;
  const raw = $("f_folder_name").value.trim();
  const pm = parseFolderMetaJS(raw);
  if (currentItem.is_staged_op) {
    const op = stagedOps.get(currentItem.rel_path);
    if (op) {
      op.customFolderName = raw;
      op.defaultOrder = pm.hasPrefix ? pm.order : undefined;
      if (op.op === "duplicate") {
        op.payload = { ...op.payload, folder_name_override: raw };
      } else if (op.op === "create") {
        op.payload = { ...op.payload, folder_slug: raw, exact_folder_name: true };
      }
      updateFolderAndOrderHints(raw, false);
      renderTree();
    }
    return;
  }
  const origFolder = currentItem.rel_path.split("/").pop() || "";
  const renKey = "ren:" + currentItem.rel_path;
  if (!raw || raw === origFolder) {
    stagedOps.delete(renKey);
    updateFolderAndOrderHints(origFolder, false);
  } else {
    const affectedReadRefs = findReadKeyRefsForRename(currentItem, origFolder, raw);
    const refWarn = affectedReadRefs.length
      ? `；⚠️ 注意：有 ${affectedReadRefs.length} 個項目引用舊 READ: ID（${affectedReadRefs.slice(0, 4).join("、")}${affectedReadRefs.length > 4 ? "…" : ""}）`
      : "";
    stagedOps.set(renKey, {
      id: renKey,
      op: "rename",
      kind: currentItem.kind,
      rel_path: currentItem.rel_path,
      title: `${origFolder} → ${raw}`,
      payload: { rel_path: currentItem.rel_path, new_folder_name: raw },
      summary: `重新命名資料夾：${origFolder} → ${raw}（套用後建議執行一次建置更新 all_projects.json${refWarn}）`,
    });
    updateFolderAndOrderHints(raw, true);
  }
  updateStageButtons();
  renderTree();
});

function findReadKeyRefsForRename(item, origFolder, newFolder) {
  if (!item || !origFolder || !newFolder || (item.kind !== "project" && item.kind !== "article")) return [];
  const oldSlug = parseFolderMetaJS(origFolder).slug;
  const newSlug = parseFolderMetaJS(newFolder).slug;
  if (!oldSlug || oldSlug === newSlug) return [];
  const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let re;
  if (item.kind === "project") {
    re = new RegExp(`\\bREAD:${escRe(oldSlug)}(?:[:|@]|$)`, "i");
  } else {
    const projId = getActiveProjectIdForSuggestions();
    if (!projId) return [];
    re = new RegExp(`\\bREAD:${escRe(projId)}:${escRe(oldSlug)}(?:\\||$|[^A-Za-z0-9_-])`, "i");
  }
  const hits = new Set();
  const checkText = (txt, label) => {
    if (typeof txt === "string" && re.test(txt)) hits.add(label);
  };
  if (treeData && Array.isArray(treeData.categories)) {
    for (const c of treeData.categories) {
      for (const p of c.projects || []) {
        if (p.rel_path !== item.rel_path) {
          checkText(`${p.required_key || ""} ${p.search_keys || ""}`, p.title || p.folder);
        }
        for (const a of p.articles || []) {
          if (a.rel_path !== item.rel_path) {
            checkText(`${a.required_key || ""} ${a.search_keys || ""}`, a.title || a.folder);
          }
        }
      }
    }
  }
  if (typeof stagedDrafts !== "undefined") {
    for (const [rp, st] of stagedDrafts.entries()) {
      if (rp === item.rel_path || !st) continue;
      const lbl = (st.detail && st.detail.title) || rp.split("/").pop();
      checkText(flattenValToSearchStr(st.detail && st.detail.required_key), lbl);
      checkText(flattenValToSearchStr(st.detail && st.detail.sensitive), lbl);
      checkText(st.md || "", lbl);
    }
  }
  return Array.from(hits);
}

$("f_folder_name").addEventListener("change", () => {
  if (!currentItem || currentItem.is_staged_op) return;
  const origFolder = currentItem.rel_path.split("/").pop() || "";
  const raw = $("f_folder_name").value.trim();
  const hits = findReadKeyRefsForRename(currentItem, origFolder, raw);
  if (hits.length) {
    toast(`⚠️ 改動英文名稱會影響 ${hits.length} 個引用 READ: 的項目：${hits.slice(0, 4).join("、")}${hits.length > 4 ? "…" : ""}`, true);
  }
});

$("padFolderPrefixBtn").addEventListener("click", () => {
  if (!currentItem) return;
  const curVal = $("f_folder_name").value.trim();
  const pm = parseFolderMetaJS(curVal);
  const slug = pm.slug || "item";
  let info = null;
  if (currentItem.is_staged_op) {
    const op = stagedOps.get(currentItem.rel_path);
    if (op && op.op === "duplicate") info = findTreeNodeByPath(op.rel_path);
    else if (op && op.op === "create") info = getSiblingsInfo(op.kind, op.payload?.parent_rel || "");
  } else {
    info = findTreeNodeByPath(currentItem.rel_path);
  }
  const nextOrd = getNextSiblingOrder(info, currentItem.rel_path);
  const padded = `${formatOrderPrefix(nextOrd)}_${slug}`;
  if (curVal === padded) {
    toast(`已經是末位前綴：${padded}`);
    return;
  }
  $("f_folder_name").value = padded;
  $("f_folder_name").dispatchEvent(new Event("input", { bubbles: true }));
  toast(`已補上兩位數末位前綴：${padded}`);
});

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
  const top = undoStack[undoStack.length - 1];
  if (top && typeof top === "object" && top.__batchOrder) {
    undoStack.pop();
    redoStack.push(top);
    _restoreBatchDraftSnapshot(top.before);
    toast("已復原排序調整");
    return;
  }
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
  const top = redoStack[redoStack.length - 1];
  if (top && typeof top === "object" && top.__batchOrder) {
    redoStack.pop();
    undoStack.push(top);
    _restoreBatchDraftSnapshot(top.after);
    toast("已重做排序調整");
    return;
  }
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
  ["f_order", "order", true, false, () => renderTree()],
  ["f_desc", "description", false, false, renderPreviewKeyCheckboxes],
  ["f_date", "date", false, true, null],
  ["f_version", "version", false, true, null],
  ["f_meta", "meta", false, false, null],
  ["f_link", "link", false, true, updateGithubRepoPlaceholder],
  ["f_cover", "cover", false, true, renderMediaGrid],
  ["f_watermark_url", "watermark_url", false, true, null],
  ["f_lang", "lang", false, true, null],
  ["f_min_sys", "min_sys_version", false, true, null],
  ["f_key", "required_key", false, true, renderPreviewKeyCheckboxes],
  ["f_lock_prompt", "lock_prompt", false, true, null],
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
const GH_SYNC_KNOWN_FIELDS = ["version", "date", "updated", "description", "tags"];
const GH_KNOWN_OBJ_KEYS = new Set(["repo", "sync", "date_source", "tags_mode", "branch", "source_file", "file"]);
let ghRawMode = false;

function parseGithubSlugFromLink(url) {
  const m = String(url || "").trim().match(/^https?:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i);
  return m ? `${m[1]}/${m[2]}` : "";
}

function updateGithubRepoPlaceholder() {
  const inp = $("f_gh_repo");
  if (!inp) return;
  const slug = parseGithubSlugFromLink(draftDetail?.link || $("f_link")?.value || "");
  inp.placeholder = slug ? `留空自動沿用外部連結：${slug}` : "例如 AZUSTOCK/my-repo（留空沿用外部連結）";
}

function updateGithubPanelVisibility() {
  const enabled = $("f_gh_enabled")?.checked;
  const vis = $("f_gh_visual");
  const rawWrap = $("f_gh_raw_wrap");
  const btn = $("f_gh_mode_btn");
  if (vis) vis.style.display = (!ghRawMode && enabled) ? "block" : "none";
  if (rawWrap) rawWrap.style.display = ghRawMode ? "block" : "none";
  if (btn) btn.textContent = ghRawMode ? "視覺設定" : "原始 JSON";
}

function syncGithubControlsFromDraft() {
  updateGithubRepoPlaceholder();
  const gh = draftDetail?.github;
  $("f_github").value = gh ? (typeof gh === "string" ? gh : JSON.stringify(gh, null, 2)) : "";
  const isEnabled = Boolean(gh && (typeof gh === "string" ? gh.trim() : (typeof gh === "object" && !Array.isArray(gh) && Object.keys(gh).length > 0)));
  $("f_gh_enabled").checked = isEnabled;
  const obj = typeof gh === "string" ? { repo: gh.trim() } : (gh && typeof gh === "object" && !Array.isArray(gh) ? gh : {});
  $("f_gh_repo").value = obj.repo ?? "";
  let syncFields;
  if (!isEnabled) {
    syncFields = ["version", "date"];
  } else if (Array.isArray(obj.sync)) {
    syncFields = obj.sync.map((s) => String(s).trim()).filter(Boolean);
  } else if (obj.source_file) {
    syncFields = [];
  } else {
    syncFields = ["version", "date"];
  }
  GH_SYNC_KNOWN_FIELDS.forEach((f) => {
    const cb = $("f_gh_sync_" + f);
    if (cb) cb.checked = syncFields.includes(f);
  });
  $("f_gh_sync_custom").value = syncFields.filter((f) => !GH_SYNC_KNOWN_FIELDS.includes(f)).join(", ");
  if (ghSyncTagInput) ghSyncTagInput.sync();
  const dateSource = String(obj.date_source || "release").trim().toLowerCase() === "push" ? "push" : "release";
  const tagsMode = String(obj.tags_mode || "merge").trim().toLowerCase() === "replace" ? "replace" : "merge";
  const branch = obj.branch ?? "";
  const sourceFile = obj.source_file ?? "";
  const targetFile = obj.file ?? "";
  $("f_gh_date_source").value = dateSource;
  $("f_gh_tags_mode").value = tagsMode;
  $("f_gh_branch").value = branch;
  $("f_gh_source_file").value = sourceFile;
  $("f_gh_file").value = targetFile;
  const hasAdv = isEnabled && (dateSource !== "release" || tagsMode !== "merge" || Boolean(branch || sourceFile || targetFile));
  if ($("f_gh_adv")) $("f_gh_adv").open = hasAdv;
  updateGithubPanelVisibility();
}

function commitGithubFromVisual(reason) {
  if (!$("f_gh_enabled").checked) {
    delete draftDetail.github;
    $("f_github").value = "";
    updateGithubPanelVisibility();
    markChanged(-1, reason || "已停用 GitHub 同步");
    return;
  }
  const obj = {};
  if (draftDetail.github && typeof draftDetail.github === "object" && !Array.isArray(draftDetail.github)) {
    Object.keys(draftDetail.github).forEach((k) => {
      if (!GH_KNOWN_OBJ_KEYS.has(k)) obj[k] = draftDetail.github[k];
    });
  }
  const repo = $("f_gh_repo").value.trim();
  const knownChecked = GH_SYNC_KNOWN_FIELDS.filter((f) => $("f_gh_sync_" + f).checked);
  const customFields = $("f_gh_sync_custom").value.split(",").map((s) => s.trim()).filter((s) => s && !GH_SYNC_KNOWN_FIELDS.includes(s));
  const syncList = [...knownChecked, ...customFields];
  const dateSource = $("f_gh_date_source").value;
  const tagsMode = $("f_gh_tags_mode").value;
  const branch = $("f_gh_branch").value.trim();
  const sourceFile = $("f_gh_source_file").value.trim();
  const targetFile = $("f_gh_file").value.trim();

  if (repo) obj.repo = repo;
  const isDefaultSync = syncList.length === 2 && syncList[0] === "version" && syncList[1] === "date";
  if (sourceFile) {
    if (syncList.length > 0) obj.sync = syncList;
  } else if (!isDefaultSync) {
    obj.sync = syncList;
  }
  if (dateSource !== "release") obj.date_source = dateSource;
  if (tagsMode !== "merge") obj.tags_mode = tagsMode;
  if (branch) obj.branch = branch;
  if (sourceFile) obj.source_file = sourceFile;
  if (targetFile) obj.file = targetFile;

  const keys = Object.keys(obj);
  if (keys.length === 1 && keys[0] === "repo") {
    draftDetail.github = obj.repo;
  } else if (keys.length === 0) {
    draftDetail.github = { sync: ["version", "date"] };
  } else {
    draftDetail.github = obj;
  }
  $("f_github").value = typeof draftDetail.github === "string" ? draftDetail.github : JSON.stringify(draftDetail.github, null, 2);
  updateGithubPanelVisibility();
  markChanged(-1, reason || "已更新 GitHub 同步設定");
}

$("f_gh_mode_btn").addEventListener("click", () => {
  ghRawMode = !ghRawMode;
  updateGithubPanelVisibility();
});
$("f_gh_enabled").addEventListener("change", () => {
  if ($("f_gh_enabled").checked) {
    const anyChecked = GH_SYNC_KNOWN_FIELDS.some((f) => $("f_gh_sync_" + f).checked) || $("f_gh_sync_custom").value.trim();
    if (!anyChecked && !$("f_gh_source_file").value.trim()) {
      $("f_gh_sync_version").checked = true;
      $("f_gh_sync_date").checked = true;
    }
    commitGithubFromVisual("已啟用 GitHub 同步");
  } else {
    commitGithubFromVisual("已停用 GitHub 同步");
  }
});
GH_SYNC_KNOWN_FIELDS.forEach((f) => {
  $("f_gh_sync_" + f).addEventListener("change", () => commitGithubFromVisual(`已更新 GitHub 同步欄位 (${f})`));
});
["f_gh_repo", "f_gh_sync_custom", "f_gh_branch", "f_gh_file", "f_gh_source_file"].forEach((id) => {
  $(id).addEventListener("input", () => commitGithubFromVisual("已更新 GitHub 同步設定"));
});
["f_gh_date_source", "f_gh_tags_mode"].forEach((id) => {
  $(id).addEventListener("change", () => commitGithubFromVisual("已更新 GitHub 同步設定"));
});
$("f_github").addEventListener("change", (e) => {
  const raw = e.target.value.trim();
  if (!raw) {
    delete draftDetail.github;
    syncGithubControlsFromDraft();
    markChanged(-1, "已清除 github 設定");
    return;
  }
  if (raw.startsWith("{") || raw.startsWith("[")) {
    let parsed;
    try { parsed = JSON.parse(raw); } catch { toast("github JSON 格式錯誤，請檢查括號或引號", true); return; }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      toast("github JSON 必須為物件格式 {...}", true);
      return;
    }
    if (!Object.keys(parsed).length) {
      delete draftDetail.github;
      syncGithubControlsFromDraft();
      markChanged(-1, "已清除空的 github 設定");
      return;
    }
    draftDetail.github = parsed;
  } else {
    draftDetail.github = raw;
  }
  syncGithubControlsFromDraft();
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
function getMetaFlagKeys() {
  return (treeData && treeData.metadata_flag_tags && treeData.metadata_flag_tags.length)
    ? treeData.metadata_flag_tags : ["new", "updated", "wip", "archived"];
}

function syncTagFromFlag(flagKey) {
  if (!draftDetail) return;
  const upper = String(flagKey || "").toUpperCase();
  if (!upper) return;
  if (Array.isArray(draftDetail.tags)) {
    const filtered = draftDetail.tags.filter((t) => String(t).split(":")[0].trim().toUpperCase() !== upper);
    if (filtered.length) draftDetail.tags = filtered;
    else delete draftDetail.tags;
  }
  renderTagPills();
  syncTagInputState();
}

function clearFlagForRemovedTag(tagStr) {
  if (!draftDetail || !tagStr) return;
  const baseLower = String(tagStr).split(":")[0].trim().toLowerCase();
  const matchKey = getMetaFlagKeys().find((k) => String(k).toLowerCase() === baseLower);
  if (!matchKey) return;
  delete draftDetail[matchKey.toUpperCase()];
  delete draftDetail[matchKey];
  renderMetaFlagTags();
}

function getLocalTodayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getItemReleaseDate() {
  const fDate = $("f_date") ? $("f_date").value.trim() : "";
  if (fDate) return fDate;
  if (draftDetail && typeof draftDetail.date === "string" && draftDetail.date.trim()) return draftDetail.date.trim();
  return getLocalTodayIso();
}

function isAutoFillFlagDateEnabled() {
  try { return localStorage.getItem("azu_cs_mft_auto_date") === "1"; } catch { return false; }
}

function applyMetaFlagValue(fk, val, reason) {
  if (!draftDetail) return;
  delete draftDetail[fk.toUpperCase()];
  if (val) draftDetail[fk] = val;
  else delete draftDetail[fk];
  syncTagFromFlag(fk);
  markChanged(-1, reason);
}

function renderMetaFlagTags() {
  const mount = $("metaFlagTagsMount");
  if (!mount || !draftDetail) return;
  const flagKeys = getMetaFlagKeys();
  const curTags = Array.isArray(draftDetail.tags) ? draftDetail.tags : [];
  const autoOn = isAutoFillFlagDateEnabled();
  mount.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:2px;">
      <span style="font-size:11px;color:var(--muted);">獨立狀態旗標（與上方 tags 雙向連動，可選填限期 YYYY-MM-DD）</span>
      <label class="toggle" style="font-size:11px;padding:2px 8px;" title="勾選任一狀態旗標時，自動填入基本資料的日期 (date)（若留空則填今日）"><input type="checkbox" id="mftAutoDateCb" ${autoOn ? "checked" : ""} /> 勾選時自動帶入上方日期</label>
    </div>` +
    flagKeys.map((fk) => {
      let val = draftDetail[fk] !== undefined ? draftDetail[fk] : draftDetail[fk.toUpperCase()];
      if (val === undefined) {
        const hit = curTags.find((t) => String(t).split(":")[0].toLowerCase() === String(fk).toLowerCase());
        if (hit) {
          const ci = String(hit).indexOf(":");
          val = ci >= 0 ? (String(hit).slice(ci + 1).trim() || true) : true;
        }
      }
      const on = Boolean(val);
      const dt = typeof val === "string" ? val : "";
      return `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <label class="toggle" style="min-width:128px;"><input type="checkbox" data-mft-cb="${esc(fk)}" ${on ? "checked" : ""} /> ${esc(fk.toUpperCase())} (${esc(fk)})</label>
        <input class="inp" data-mft-dt="${esc(fk)}" value="${esc(dt)}" style="width:165px;" placeholder="選填限期 YYYY-MM-DD" ${on ? "" : "disabled"} />
        <button type="button" class="btn small" data-mft-fill-dt="${esc(fk)}" ${on ? "" : "disabled"} title="填入上方基本資料的日期 (date)">帶入日期</button>
      </div>`;
    }).join("");
  if (typeof window.azuEnhanceDateInput === "function") {
    mount.querySelectorAll("[data-mft-dt]").forEach((el) => window.azuEnhanceDateInput(el));
  }
}
$("metaFlagTagsMount").addEventListener("change", (e) => {
  if (e.target && e.target.id === "mftAutoDateCb") {
    try { localStorage.setItem("azu_cs_mft_auto_date", e.target.checked ? "1" : "0"); } catch {}
    return;
  }
  const cb = e.target.closest("[data-mft-cb]");
  if (!cb || !draftDetail) return;
  const fk = cb.dataset.mftCb;
  const dtInp = $("metaFlagTagsMount").querySelector(`[data-mft-dt="${CSS.escape(fk)}"]`);
  const fillBtn = $("metaFlagTagsMount").querySelector(`[data-mft-fill-dt="${CSS.escape(fk)}"]`);
  if (!cb.checked) {
    if (dtInp) { dtInp.value = ""; dtInp.disabled = true; }
    if (fillBtn) fillBtn.disabled = true;
    applyMetaFlagValue(fk, false, `已更新狀態旗標 ${fk}`);
  } else {
    if (dtInp) dtInp.disabled = false;
    if (fillBtn) fillBtn.disabled = false;
    let dt = dtInp ? dtInp.value.trim() : "";
    if (!dt && isAutoFillFlagDateEnabled()) {
      dt = getItemReleaseDate();
      if (dtInp) dtInp.value = dt;
    }
    applyMetaFlagValue(fk, dt || true, `已更新狀態旗標 ${fk}`);
  }
});
$("metaFlagTagsMount").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-mft-fill-dt]");
  if (!btn || !draftDetail) return;
  const fk = btn.dataset.mftFillDt;
  const dtInp = $("metaFlagTagsMount").querySelector(`[data-mft-dt="${CSS.escape(fk)}"]`);
  const dt = getItemReleaseDate();
  if (dtInp) dtInp.value = dt;
  applyMetaFlagValue(fk, dt, `已帶入狀態旗標日期 ${fk}`);
});
$("metaFlagTagsMount").addEventListener("input", (e) => {
  const inp = e.target.closest("[data-mft-dt]");
  if (!inp || !draftDetail) return;
  const fk = inp.dataset.mftDt;
  const cb = $("metaFlagTagsMount").querySelector(`[data-mft-cb="${CSS.escape(fk)}"]`);
  if (!cb || !cb.checked) return;
  applyMetaFlagValue(fk, inp.value.trim() || true, `已更新狀態旗標日期 ${fk}`);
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

function initStudioTagWidgets() {
  if (typeof window.azuCreateCombobox === "function" && $("tagCustomInput")) {
    tagEntryCombo = window.azuCreateCombobox($("tagCustomInput"), {
      items: [],
      hideOnEmpty: true,
      autoSelectFirst: false,
      getExcludeSet: () => {
        const s = new Set();
        getMetaFlagKeys().forEach((fk) => {
          const val = draftDetail && (draftDetail[fk] !== undefined ? draftDetail[fk] : draftDetail[fk.toUpperCase()]);
          if (val) s.add(String(fk).toLowerCase());
        });
        ((draftDetail && Array.isArray(draftDetail.tags)) ? draftDetail.tags : []).forEach((t) => {
          s.add(String(t).split(":")[0].trim().toLowerCase());
        });
        return s;
      },
      onSelect: (it) => {
        addTagValues(it.value);
        $("tagCustomInput").value = "";
        $("tagCustomInput").focus();
      },
    });
    refreshTagSuggestions();
  }
  if (typeof window.azuCreateTagInput === "function") {
    if ($("f_gh_sync_custom")) {
      ghSyncTagInput = window.azuCreateTagInput($("f_gh_sync_custom"), {
        placeholder: "輸入欄位按 Enter 或逗號新增（如 license, homepage）",
        morePlaceholder: "繼續新增欄位…",
        suggestions: ["license", "homepage", "language", "topics", "stargazers_count"],
      });
    }
    if ($("f_grant_key")) {
      grantKeyTagInput = window.azuCreateTagInput($("f_grant_key"), {
        placeholder: "輸入金鑰按 Enter 或逗號新增（如 KEY_A）",
        morePlaceholder: "繼續新增金鑰…",
        suggestions: getGrantKeySuggestions(),
        suggestMode: "menu",
        suggestMenuLabel: "常用金鑰",
        caseInsensitive: false,
        onChange: () => syncKeySubboxStatus(),
      });
    }
    if ($("sensBypassInput")) {
      sensBypassTagInput = attachConditionKeyCombobox(window.azuCreateTagInput($("sensBypassInput"), {
        placeholder: "輸入金鑰按 Enter 或逗號新增（逗號=OR）",
        morePlaceholder: "繼續新增金鑰…",
        suggestions: [],
        caseInsensitive: false,
      }));
      setSensCustomVisible($("sensBypassInput"), sensBypassTagInput, $("sensBypassSelect") && $("sensBypassSelect").value === "__CUSTOM__");
    }
  }
}
let reqKeyGroups = [[]];
let reqKeyGroupWidgets = [];

function parseReqKeyGroups(raw) {
  const str = Array.isArray(raw) ? raw.join(" || ") : String(raw || "");
  if (!str.trim()) return [[]];
  const groups = str.split("||").map((g) => g.split("&&").map((k) => k.trim()).filter(Boolean)).filter((g) => g.length);
  return groups.length ? groups : [[]];
}

function serializeReqKeyGroups() {
  return reqKeyGroups.map((g) => g.filter(Boolean).join(" && ")).filter(Boolean).join(" || ");
}

function syncKeySubboxStatus() {
  const box = $("subKeyBox");
  const pill = $("keyStatusPill");
  const hasReq = Boolean(($("f_key") && $("f_key").value || "").trim());
  const hasGrant = Boolean(($("f_grant_key") && $("f_grant_key").value || "").trim());
  const configured = hasReq || hasGrant;
  if (box) box.classList.toggle("is-configured", configured);
  if (pill) {
    pill.textContent = (hasReq && hasGrant) ? "已鎖定＋授予金鑰" : (hasReq ? "已設定鎖定" : (hasGrant ? "已設授予金鑰" : "公開・未鎖定"));
    pill.classList.toggle("is-active", configured);
  }
}
function commitReqKeyFromBuilder() {
  const nextVal = serializeReqKeyGroups();
  if ($("f_key").value !== nextVal) {
    $("f_key").value = nextVal;
    $("f_key").dispatchEvent(new Event("input", { bubbles: true }));
  }
  syncKeySubboxStatus();
}

function renderReqKeyBuilder() {
  const host = $("reqKeyBuilder");
  if (!host) return;
  reqKeyGroupWidgets.forEach((w) => { try { if (w) w.destroy(); } catch {} });
  reqKeyGroupWidgets = [];
  host.innerHTML = "";
  // reqKeyBuilder & sensBypassTagInput dynamically query queryConditionKeyItems()
  reqKeyGroups.forEach((grp, gIdx) => {
    if (gIdx > 0) {
      const sep = document.createElement("div");
      sep.className = "req-key-or-sep";
      sep.textContent = "OR (||)";
      host.appendChild(sep);
    }
    const row = document.createElement("div");
    row.className = "req-key-group-row";
    const backing = document.createElement("input");
    backing.type = "text";
    backing.value = grp.join(" && ");
    row.appendChild(backing);
    host.appendChild(row);
    if (typeof window.azuCreateTagInput === "function") {
      const widget = attachConditionKeyCombobox(window.azuCreateTagInput(backing, {
        separator: " && ",
        splitRegex: /(?:\s*&&\s*|[,，\n]+)/,
        placeholder: gIdx === 0 ? "留空表示公開；輸入金鑰按 Enter 新增（同組為 &&）" : "輸入替代解鎖金鑰按 Enter 新增（同組為 &&）",
        morePlaceholder: "再加 && 金鑰…",
        suggestions: [],
        caseInsensitive: false,
        onChange: (nextTags) => {
          reqKeyGroups[gIdx] = nextTags;
          commitReqKeyFromBuilder();
        },
      }));
      reqKeyGroupWidgets.push(widget);
    }
    if (reqKeyGroups.length > 1) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn small danger";
      delBtn.title = "移除此 OR 條件組";
      delBtn.textContent = "×";
      delBtn.addEventListener("click", () => {
        reqKeyGroups.splice(gIdx, 1);
        if (!reqKeyGroups.length) reqKeyGroups = [[]];
        renderReqKeyBuilder();
        commitReqKeyFromBuilder();
      });
      row.appendChild(delBtn);
    }
  });
}

function syncReqKeyBuilderFromInput() {
  reqKeyGroups = parseReqKeyGroups($("f_key") ? $("f_key").value : "");
  renderReqKeyBuilder();
  syncKeySubboxStatus();
}

initStudioTagWidgets();
syncReqKeyBuilderFromInput();
$("addReqKeyOrBtn").addEventListener("click", () => {
  reqKeyGroups.push([]);
  renderReqKeyBuilder();
  const last = reqKeyGroupWidgets[reqKeyGroupWidgets.length - 1];
  if (last) last.focus();
});
window.addEventListener("azu:studio-tags-loaded", refreshTagSuggestions);

$("tagPixivBox").addEventListener("click", (e) => {
  if (e.target === $("tagPixivBox")) $("tagCustomInput").focus();
});
$("tagCustomInput").addEventListener("keydown", (e) => {
  if (e.isComposing) return;
  if (e.key === "Enter" || e.key === "," || e.key === "，") {
    if (tagEntryCombo && tagEntryCombo.hasActive() && e.key === "Enter") return;
    const raw = $("tagCustomInput").value.trim();
    if (raw) {
      e.preventDefault();
      addTagValues(raw);
      $("tagCustomInput").value = "";
      if (tagEntryCombo) tagEntryCombo.close();
    } else if (e.key === "," || e.key === "，") {
      e.preventDefault();
    }
  } else if (e.key === "Backspace" && !$("tagCustomInput").value) {
    if (!draftDetail) return;
    const tags = Array.isArray(draftDetail.tags) ? draftDetail.tags : [];
    if (tags.length) {
      const removedTag = tags.pop();
      if (!tags.length) delete draftDetail.tags;
      if (selectedTagIdx >= tags.length) selectedTagIdx = -1;
      clearFlagForRemovedTag(removedTag);
      renderTagPills(); syncTagInputState(); markChanged(-1, "已更新狀態標籤");
    }
  }
});
$("tagCustomInput").addEventListener("paste", (e) => {
  const txt = (e.clipboardData || window.clipboardData).getData("text");
  if (txt && /[,，\n]/.test(txt)) {
    e.preventDefault();
    addTagValues(txt);
    $("tagCustomInput").value = "";
  }
});

function applySelectedTagDate(dtStr) {
  if (!draftDetail) return;
  const dt = String(dtStr || "").trim();
  if (selectedFlagKey) {
    applyMetaFlagValue(selectedFlagKey, dt || true, `已更新狀態旗標 ${selectedFlagKey}`);
    renderMetaFlagTags();
    selectedFlagKey = "";
    renderTagPills(); syncTagInputState();
    return;
  }
  if (selectedTagIdx >= 0 && Array.isArray(draftDetail.tags) && selectedTagIdx < draftDetail.tags.length) {
    const base = String(draftDetail.tags[selectedTagIdx]).split(":")[0].trim();
    draftDetail.tags[selectedTagIdx] = dt ? `${base}:${dt}` : base;
    selectedTagIdx = -1;
    renderTagPills(); syncTagInputState(); markChanged(-1, "已更新標籤到期日");
  }
}
$("applyTagDateBtn").addEventListener("click", () => applySelectedTagDate($("tagDateInput").value));
$("clearTagDateBtn").addEventListener("click", () => applySelectedTagDate(""));
$("tagDateInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); applySelectedTagDate($("tagDateInput").value); }
});

$("sensBypassSelect").addEventListener("change", () => {
  const isCustom = $("sensBypassSelect").value === "__CUSTOM__";
  setSensCustomVisible($("sensBypassInput"), sensBypassTagInput, isCustom);
  if (isCustom) {
    if (sensBypassTagInput && sensBypassTagInput.entry) sensBypassTagInput.entry.focus();
    else $("sensBypassInput").focus();
  } else {
    $("sensBypassInput").value = "";
    if (sensBypassTagInput) sensBypassTagInput.sync();
  }
});
$("addSensBtn").addEventListener("click", () => {
  const st = $("sensSelect").value;
  if (!st) return;
  const selVal = $("sensBypassSelect").value;
  if (selVal === "__CUSTOM__" && sensBypassTagInput && typeof sensBypassTagInput.flush === "function") {
    sensBypassTagInput.flush();
  }
  const rawBypass = selVal === "__CUSTOM__" ? $("sensBypassInput").value : selVal;
  $("sensBypassSelect").value = "";
  $("sensBypassInput").value = "";
  if (sensBypassTagInput) sensBypassTagInput.sync();
  setSensCustomVisible($("sensBypassInput"), sensBypassTagInput, false);
  mutateSensitiveMap((m) => { m[st] = parseSensitiveBypass(rawBypass); });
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

function _cleanOgDynamicText(str) {
  return String(str || "")
    .replace(/\?\?\[(.*?)\](?:[ \t]*"([^"]+)")?\s*([\s\S]*?)\s*\?\?/g, (_, _k, fallback) => fallback || "")
    .replace(/\s+/g, " ")
    .trim();
}

function _encodeRelUrl(rel) {
  return String(rel || "").split("/").filter(Boolean).map(encodeURIComponent).join("/");
}

function _computeOgPreviewData() {
  if (!currentItem || !draftDetail) return null;
  if (currentItem.kind === "category") return { unsupported: true };
  const ctx = currentItem.og_context || {};
  const siteUrl = String(ctx.site_url || "https://azustock.com").replace(/\/+$/, "");
  const siteBanner = String(ctx.site_banner || "assets/og.png").replace(/^\/+/, "");
  const isArt = currentItem.kind === "article";
  const parentProj = ctx.parent_project || null;
  const _stripOrder = (s) => String(s || "").replace(/^\d+[_.-]+/, "");
  const ogBaseUrl = String(ctx.og_base_url || "/media/assets/og_base.png");
  const projId = String(ctx.proj_id || (parentProj && (parentProj.id || _stripOrder(parentProj.folder))) || _stripOrder(currentItem.folder) || "");
  const artId = isArt ? String(ctx.art_id || _stripOrder(currentItem.folder) || "") : "";

  const rawTitle = _cleanOgDynamicText(draftDetail.title || currentItem.folder || "");
  const projTitle = isArt ? _cleanOgDynamicText((parentProj && parentProj.title) || projId) : "";
  const ogTitle = isArt && projTitle ? `${rawTitle} | ${projTitle}` : rawTitle;
  const rawDesc = _cleanOgDynamicText(draftDetail.description || "");
  const ogDesc = rawDesc || (isArt ? _cleanOgDynamicText((parentProj && parentProj.description) || "") : "查看專案內容");

  const apiSegs = isArt ? ["api", projId, artId] : ["api", projId];
  const apiUrlPath = _encodeRelUrl(apiSegs.join("/"));
  const shareUrl = `${siteUrl}/${apiUrlPath}/index.html`;
  const targetUrl = isArt
    ? `/?p=${encodeURIComponent(projId)}&a=${encodeURIComponent(artId)}`
    : `/?p=${encodeURIComponent(projId)}`;

  const ownCover = String(draftDetail.cover !== undefined ? draftDetail.cover : (currentItem.auto_cover_name || "")).trim();
  const savedCover = String(ctx.saved_cover || "").trim();
  const groupId = isArt ? String(draftDetail.group || currentItem.default_group || "").trim() : "";
  const groupInfo = (isArt && groupId && currentItem.available_groups) ? currentItem.available_groups[groupId] : null;
  const groupCover = groupInfo && typeof groupInfo.cover === "string" ? groupInfo.cover.trim() : "";

  let imgSrc = `/media/${_encodeRelUrl(siteBanner)}`;
  let ogImageUrl = `${siteUrl}/${_encodeRelUrl(siteBanner)}`;
  let imgSourceLabel = `全站預設橫幅 (${siteBanner})`;
  let compositeWithBase = false;

  if (ownCover) {
    if (/^https?:\/\//i.test(ownCover)) {
      imgSrc = ownCover;
      ogImageUrl = ownCover;
      imgSourceLabel = `外部封面 (${ownCover})`;
    } else {
      ogImageUrl = `${siteUrl}/${apiUrlPath}/og.jpg`;
      if (ctx.built_og_url && ownCover === savedCover) {
        imgSrc = ctx.built_og_url;
        imgSourceLabel = `已建置 OG 圖 (${apiSegs.join("/")}/og.jpg)`;
      } else {
        const relImg = ownCover.startsWith("projects/") || ownCover.startsWith("assets/")
          ? ownCover
          : `${currentItem.rel_path}/${ownCover.replace(/^\.\//, "")}`;
        imgSrc = `/media/${_encodeRelUrl(relImg)}`;
        compositeWithBase = true;
        imgSourceLabel = `即時模擬合成 (og_base + ${ownCover})`;
      }
    }
  } else if (groupCover && parentProj) {
    if (/^https?:\/\//i.test(groupCover)) {
      imgSrc = groupCover;
      ogImageUrl = groupCover;
      imgSourceLabel = `分組外部封面 (${groupId})`;
    } else {
      const relImg = `${parentProj.rel_path}/${groupCover.replace(/^\.\//, "")}`;
      imgSrc = `/media/${_encodeRelUrl(relImg)}`;
      ogImageUrl = `${siteUrl}/${_encodeRelUrl(relImg)}`;
      compositeWithBase = true;
      imgSourceLabel = `即時模擬合成 (og_base + 分組 ${groupId})`;
    }
  } else if (isArt && parentProj && (parentProj.built_og_url || parentProj.cover_url)) {
    ogImageUrl = `${siteUrl}/${_encodeRelUrl(["api", projId].join("/"))}/og.jpg`;
    if (parentProj.built_og_url) {
      imgSrc = parentProj.built_og_url;
      imgSourceLabel = `父專案 OG 圖 (api/${projId}/og.jpg)`;
    } else {
      imgSrc = parentProj.cover_url;
      compositeWithBase = true;
      imgSourceLabel = `即時模擬合成 (og_base + 父專案封面)`;
    }
  }

  const noindexReasons = [];
  if (draftDetail.hidden) noindexReasons.push("hidden");
  if (String(draftDetail.required_key || draftDetail.key || "").trim()) noindexReasons.push("required_key");
  if (String(draftDetail.lock_mode || "").trim().toLowerCase() === "hidden") noindexReasons.push("lock_mode: hidden");
  if (draftDetail.sensitive) noindexReasons.push("sensitive");
  if (isArt && parentProj && parentProj.noindex) noindexReasons.push("父專案非公開");
  const noindex = noindexReasons.length > 0;

  const imgExt = ogImageUrl.split("?")[0].toLowerCase();
  const imageType = imgExt.endsWith(".jpg") || imgExt.endsWith(".jpeg") ? "image/jpeg"
    : imgExt.endsWith(".png") ? "image/png"
    : imgExt.endsWith(".gif") ? "image/gif"
    : "image/webp";

  const warnings = [];
  if (!rawTitle) warnings.push("標題為空");
  if (!rawDesc) warnings.push("尚未填寫本頁摘要（已套用預設值）");
  else if (ogDesc.length > 160) warnings.push(`摘要較長（${ogDesc.length} 字，建議 ≤ 160）`);

  let host = "azustock.com";
  try { host = new URL(siteUrl).host; } catch {}

  const metaLines = [
    ...(noindex ? ['<meta name="robots" content="noindex, nofollow">'] : []),
    `<title>${esc(ogTitle)}</title>`,
    '<meta property="og:type" content="article">',
    `<meta property="og:url" content="${esc(shareUrl)}">`,
    `<meta property="og:title" content="${esc(ogTitle)}">`,
    `<meta property="og:description" content="${esc(ogDesc)}">`,
    `<meta property="og:image" content="${esc(ogImageUrl)}">`,
    `<meta property="og:image:type" content="${imageType}">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${esc(ogTitle)}">`,
    `<meta name="twitter:description" content="${esc(ogDesc)}">`,
    `<meta name="twitter:image" content="${esc(ogImageUrl)}">`,
  ].join("\n");

  return {
    host, ogTitle, ogDesc, shareUrl, targetUrl, imgSrc, ogImageUrl,
    ogBaseUrl, compositeWithBase,
    imgSourceLabel, noindex, noindexReasons, warnings, metaLines,
  };
}

function _renderOgImgHtml(d, extraClass = "") {
  const cls = extraClass ? ` ${extraClass}` : "";
  if (d.compositeWithBase) {
    const bgAttr = (d.ogBaseUrl && d.ogBaseUrl !== "/media/assets/og_base.png") ? ` style="background-image:url('${esc(d.ogBaseUrl)}')"` : "";
    return `<div class="og-img-frame og-img-composite${cls}"${bgAttr}><div class="og-img-content"><img src="${esc(d.imgSrc)}" alt="OG Preview Image" /></div></div>`;
  }
  return `<div class="og-img-frame${cls}"><img class="og-img-full" src="${esc(d.imgSrc)}" alt="OG Preview Image" /></div>`;
}

function renderOgPreview() {
  const stage = $("pvOgStage");
  if (!stage) return;
  const prevDetails = stage.querySelector(".og-meta-details");
  const metaOpen = !!(prevDetails && prevDetails.open);
  stage.classList.toggle("is-light", previewTheme === "light");
  const d = _computeOgPreviewData();
  if (!d) {
    stage.innerHTML = '<div class="og-empty">請先從左側選擇任一專案或文章以預覽 OG 分享頁。</div>';
    return;
  }
  if (d.unsupported) {
    stage.innerHTML = '<div class="og-empty">分類目錄本身不會產生獨立 OG 分享頁；請選擇底下的專案或文章。</div>';
    return;
  }
  const idxPill = d.noindex
    ? `<span class="og-pill warn" title="${esc(d.noindexReasons.join("、"))}">禁止索引 · noindex (${esc(d.noindexReasons.join(" / "))})</span>`
    : '<span class="og-pill ok">公開可索引 · index</span>';
  const warnPills = d.warnings.map((w) => `<span class="og-pill warn">${esc(w)}</span>`).join("");

  stage.innerHTML = `
    <div class="og-head-bar">
      <div class="og-pills">
        ${idxPill}
        <span class="og-pill accent">${esc(d.imgSourceLabel)}</span>
        ${warnPills}
      </div>
      <div class="og-url-row">
        <span class="og-url-code" title="${esc(d.shareUrl)}">${esc(d.shareUrl)}</span>
        <button type="button" class="btn small" data-og-copy-url="1">複製分享網址</button>
      </div>
    </div>

    <div>
      <div class="og-sec-label">Discord Embed 預覽</div>
      <div class="og-discord-card">
        <div class="og-dc-site">${esc(d.host)}</div>
        <div class="og-dc-title">${esc(d.ogTitle || "（未命名標題）")}</div>
        ${d.ogDesc ? `<div class="og-dc-desc">${esc(d.ogDesc)}</div>` : ""}
        ${_renderOgImgHtml(d, "is-dc")}
      </div>
    </div>

    <div>
      <div class="og-sec-label">X (Twitter) / LINE 大圖卡片（summary_large_image · 1200×630）</div>
      <div class="og-social-card">
        ${_renderOgImgHtml(d)}
        <div class="og-social-body">
          <div class="og-social-host">${esc(d.host)}</div>
          <div class="og-social-title">${esc(d.ogTitle || "（未命名標題）")}</div>
          ${d.ogDesc ? `<div class="og-social-desc">${esc(d.ogDesc)}</div>` : ""}
        </div>
      </div>
    </div>

    <div>
      <div class="og-sec-label">跳轉中繼頁預覽（api/.../index.html）</div>
      <div class="og-redirect-card">
        <div class="og-redirect-brand">梓本投資控股</div>
        <div class="og-redirect-sub">System is routing to:</div>
        <div class="og-redirect-title">${esc(d.ogTitle || "（未命名標題）")}</div>
        <div class="og-redirect-div"></div>
        <p class="og-redirect-hint">
          若系統未自動跳轉，請 <span class="og-redirect-link" title="${esc(d.targetUrl)}">點擊此處前往</span>。<br />
          If not redirected, click the link above.
        </p>
        <p class="og-redirect-sign">— 風川梓 | Azustock —</p>
        <div class="og-redirect-route">自動導向目標：<code>${esc(d.targetUrl)}</code></div>
      </div>
    </div>

    <details class="og-meta-details"${metaOpen ? " open" : ""}>
      <summary>檢視產生的 &lt;meta&gt; 標籤原碼</summary>
      <pre class="og-meta-pre">${esc(d.metaLines)}</pre>
    </details>
  `;
  const copyBtn = stage.querySelector("[data-og-copy-url]");
  if (copyBtn) {
    copyBtn.addEventListener("click", () => {
      if (typeof window.azuCopyWithReset === "function") {
        window.azuCopyWithReset(copyBtn, d.shareUrl, { resetText: "複製分享網址", copiedText: "已複製" });
      }
    });
  }
}

if ($("pvOgBtn")) {
  $("pvOgBtn").addEventListener("click", () => {
    previewOgMode = !previewOgMode;
    $("pvOgBtn").classList.toggle("active-mode", previewOgMode);
    $("pvFrameStage").hidden = previewOgMode;
    $("pvOgStage").hidden = !previewOgMode;
    if (previewOgMode) renderOgPreview();
    toast(previewOgMode ? "已切換至 OG 分享頁預覽" : "已切回真實主站即時預覽");
  });
}
function syncPvThemeBtn() {
  const b = $("pvThemeBtn");
  if (!b) return;
  b.textContent = previewTheme === "light" ? "預覽：淺色" : "預覽：深色";
  if (previewOgMode) renderOgPreview();
  b.classList.toggle("active-mode", previewTheme === "light");
}
syncPvThemeBtn();
$("pvThemeBtn").addEventListener("click", () => {
  previewTheme = previewTheme === "dark" ? "light" : "dark";
  syncPvThemeBtn();
  pushPreview(-1, previewTheme === "light" ? "預覽：淺色" : "預覽：深色");
});

$("expandTreeBtn").addEventListener("click", () => { collapsedPaths.clear(); saveCollapsedPaths(); renderTree(); });
$("collapseTreeBtn").addEventListener("click", () => {
  if (!treeData) return;
  for (const c of treeData.categories || []) {
    collapsedPaths.add(c.rel_path);
    for (const p of c.projects || []) collapsedPaths.add(p.rel_path);
  }
  saveCollapsedPaths();
  renderTree();
});
if ($("locateTreeBtn")) $("locateTreeBtn").addEventListener("click", () => {
  if (!currentItem || !currentItem.rel_path) { toast("請先開啟任一項目"); return; }
  const targetRel = currentItem.rel_path;
  for (const c of (treeData && treeData.categories) || []) {
    for (const p of c.projects || []) {
      if (p.rel_path === targetRel) { collapsedPaths.delete(c.rel_path); }
      for (const a of p.articles || []) {
        if (a.rel_path === targetRel) {
          collapsedPaths.delete(c.rel_path);
          collapsedPaths.delete(p.rel_path);
        }
      }
    }
  }
  saveCollapsedPaths();
  setSidebarMode("tree");
  if (sidebarCollapsed) { setSidebarCollapsed(false); syncFocusModeBtn(); }
  if ($("treeSearch") && $("treeSearch").value) $("treeSearch").value = "";
  if (activeFilter !== "all") {
    activeFilter = "all";
    $("filterBar").querySelectorAll("[data-filter]").forEach((b) => b.classList.toggle("active", b.dataset.filter === "all"));
  }
  renderTree();
  const row = Array.from($("treeContainer").querySelectorAll(".tree-row[data-open-path], .tree-row[data-open-staged]")).find(
    (el) => el.dataset.openPath === targetRel || el.dataset.openStaged === targetRel
  );
  if (row) {
    row.scrollIntoView({ behavior: "smooth", block: "center" });
    row.classList.remove("tree-locate-flash");
    void row.offsetWidth;
    row.classList.add("tree-locate-flash");
  }
});
function getAdjacentArticles() {
  if (!currentItem || currentItem.kind !== "article" || !treeData) return { prev: null, next: null };
  for (const c of treeData.categories || []) {
    for (const p of c.projects || []) {
      const isArtDesc = String(p.default_sort || "").trim().toLowerCase() === "desc";
      const sortedArts = sortByLiveOrder(p.articles || [], { includePinned: true, desc: isArtDesc, byGroup: true });
      const idx = sortedArts.findIndex((a) => a.rel_path === currentItem.rel_path);
      if (idx !== -1) {
        return { prev: idx > 0 ? sortedArts[idx - 1] : null, next: idx < sortedArts.length - 1 ? sortedArts[idx + 1] : null };
      }
    }
  }
  return { prev: null, next: null };
}
function updateSiblingNavButtons() {
  const prevBtn = $("csPrevArtBtn");
  const nextBtn = $("csNextArtBtn");
  if (!prevBtn || !nextBtn) return;
  const isArt = Boolean(currentItem && currentItem.kind === "article" && !currentItem.is_staged_op);
  prevBtn.style.display = isArt ? "" : "none";
  nextBtn.style.display = isArt ? "" : "none";
  if (!isArt) return;
  const { prev, next } = getAdjacentArticles();
  prevBtn.disabled = !prev;
  nextBtn.disabled = !next;
  prevBtn.title = prev ? `上一篇：${prev.title} (Alt+←)` : "已是最前面一篇文章";
  nextBtn.title = next ? `下一篇：${next.title} (Alt+→)` : "已是最後一篇文章";
}
function navigateSiblingArticle(delta) {
  const { prev, next } = getAdjacentArticles();
  const target = delta < 0 ? prev : next;
  if (!target) { toast(delta < 0 ? "已是最前面一篇文章" : "已是最後一篇文章"); return; }
  selectItem(target.rel_path);
}
window.csGetTreeData = () => treeData;
window.csNavigateSibling = navigateSiblingArticle;
window.csUpdateSiblingNav = updateSiblingNavButtons;

$("discardStageBtn").addEventListener("click", async () => {
  const hasCur = Boolean(currentItem && (stagedDrafts.has(currentItem.rel_path) || hasStagedMediaFor(currentItem.rel_path)));
  if (hasCur) {
    if (!(await window.azuConfirm("確定要捨棄目前項目的暫存變更（含暫存圖片）並還原成磁碟內容嗎？", { danger: true }))) return;
    stagedDrafts.delete(currentItem.rel_path);
    clearLocalDraft(currentItem.rel_path);
    clearStagedMediaFor(currentItem.rel_path);
    applyLoadedItem(currentItem, null, false);
    updateStageButtons();
    toast("已捨棄目前項目暫存變更");
    return;
  }
  if (stagedOps.size > 0) {
    if (!(await window.azuConfirm(`確定要清空所有暫存的新增／複製／刪除操作（共 ${stagedOps.size} 項）嗎？`, { danger: true }))) return;
    const wasStagedOpen = Boolean(currentItem && currentItem.is_staged_op && stagedOps.has(currentItem.rel_path));
    for (const opId of stagedOps.keys()) {
      stagedDrafts.delete(opId);
      clearLocalDraft(opId);
      clearStagedMediaFor(opId);
    }
    stagedOps.clear();
    if (wasStagedOpen) {
      currentItem = null;
      draftDetail = null;
      draftMd = "";
      isDirty = false;
      $("editorBody").style.display = "none";
      $("editorEmpty").style.display = "flex";
    }
    updateStageButtons();
    renderTree();
    toast("已清空暫存操作");
    return;
  }
  if (stagedMedia.size > 0) {
    const cnt = countStagedMediaEntries();
    if (!(await window.azuConfirm(`確定要清空所有暫存的圖片上傳／刪除變更（共 ${cnt} 個項目）嗎？`, { danger: true }))) return;
    for (const rel of Array.from(stagedMedia.keys())) clearStagedMediaFor(rel);
    updateStageButtons();
    if (currentItem) renderMediaGrid();
    renderTree();
    toast("已清空所有暫存圖片變更");
  }
});


function buildAzuReviewPreviewNode(it) {
  const entry = it && it._entry;
  if (!entry || entry.op !== "edit") {
    const box = document.createElement("div");
    box.style.cssText = "padding:16px;color:var(--muted,#94a3b8);font-size:13px;";
    box.textContent = (entry && entry.summary) || "此操作不支援前後頁面預覽，請切換回程式碼差異檢視。";
    return box;
  }
  const st = entry.staged;
  let effDetail = st.detail || {};
  let effMd = st.md;
  const fds = Array.isArray(it.fileDiffs) ? it.fileDiffs : [];
  for (const fd of fds) {
    if (fd._kind === "detail" && typeof fd.new_text === "string") {
      try { effDetail = JSON.parse(fd.new_text); } catch {}
    } else if (fd._kind === "md" && typeof fd.new_text === "string") {
      effMd = fd.new_text;
    }
  }
  const wrap = document.createElement("div");
  wrap.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:10px;height:100%;min-height:460px;padding:0;";
  const makeCol = (label, det, md) => {
    const col = document.createElement("div");
    col.style.cssText = "display:flex;flex-direction:column;min-height:0;border:1px solid var(--border,rgba(148,163,184,0.22));border-radius:8px;overflow:hidden;background:var(--panel,#0b1220);";
    const hdr = document.createElement("div");
    hdr.style.cssText = "padding:6px 10px;font-size:11.5px;font-weight:700;color:var(--muted,#94a3b8);border-bottom:1px solid var(--border,rgba(148,163,184,0.2));";
    hdr.textContent = label;
    const frame = document.createElement("iframe");
    frame.style.cssText = "flex:1;width:100%;min-height:420px;border:0;background:var(--bg,#0f172a);";
    const payload = buildPreviewFramePayload(entry.rel_path, det, md, st.autoCoverName || "");
    const push = () => { try { frame.contentWindow.postMessage(payload, window.location.origin); } catch {} };
    frame.onload = () => setTimeout(push, 180);
    frame.src = "/preview-frame?cmp=" + Date.now();
    col.appendChild(hdr);
    col.appendChild(frame);
    return col;
  };
  wrap.appendChild(makeCol("修改前（磁碟原版）", st.origDetail || {}, st.origMd));
  wrap.appendChild(makeCol("修改後（目前審查內容）", effDetail, effMd));
  return wrap;
}

function _reconcileSavedDraftAfterWrite(relPath, savedDetail, savedMd, serverItem, migrateFromKey = null) {
  const savedDetCanon = canonicalJson(savedDetail || {}, true);
  const savedMdNorm = _normMdForSnapshot(savedMd);
  const lookupKey = migrateFromKey || relPath;
  const curDraft = stagedDrafts.get(lookupKey);
  if (!curDraft) {
    clearLocalDraft(lookupKey);
    return false;
  }
  const modifiedDuringSave = (
    canonicalJson(curDraft.detail || {}, true) !== savedDetCanon ||
    _normMdForSnapshot(curDraft.md) !== savedMdNorm
  );
  if (!modifiedDuringSave) {
    stagedDrafts.delete(lookupKey);
    clearLocalDraft(lookupKey);
    return false;
  }
  const nextDraft = {
    ...curDraft,
    origDetail: serverItem ? JSON.parse(JSON.stringify(serverItem.detail || {})) : curDraft.origDetail,
    origMd: serverItem ? serverItem.md_text : curDraft.origMd,
  };
  if (migrateFromKey && migrateFromKey !== relPath) {
    stagedDrafts.delete(migrateFromKey);
    clearLocalDraft(migrateFromKey);
  }
  if (_isDraftSameAsDisk(nextDraft)) {
    stagedDrafts.delete(relPath);
    clearLocalDraft(relPath);
    return false;
  }
  stagedDrafts.set(relPath, nextDraft);
  saveLocalDraft(relPath, nextDraft);
  return true;
}

async function applyConfirmDiffDecisions(entries) {
  let lastTree = null;
  let updatedCurrent = null;
  let updatedCurrentPrevPath = null;
  let updatedCurrentNeedsReload = false;
  let appliedCount = 0;
  let revertedCount = 0;
  let curDeleted = false;
  let anyPreservedConcurrentEdit = false;
  const execOrder = (op) => ({ media: 1, edit: 2, rename: 3, create: 4, duplicate: 5, delete: 6 }[op] || 9);
  const orderedDiffList = [...entries].sort((a, b) => execOrder(a.op) - execOrder(b.op));
  _isSaving = true;
  _saveProgress = { done: 0, total: orderedDiffList.length };
  updateStageButtons();
  try {
    let anyRenamed = false;
    for (const entry of orderedDiffList) {
      if (entry.accept === false) {
        if (entry.op === "media") {
          clearStagedMediaFor(entry.rel_path);
        } else if (entry.op === "edit") {
          const keptNew = _reconcileSavedDraftAfterWrite(entry.rel_path, entry.staged && entry.staged.detail, entry.staged && entry.staged.md, null);
          if (keptNew) {
            anyPreservedConcurrentEdit = true;
          } else if (currentItem && currentItem.rel_path === entry.rel_path) {
            updatedCurrent = currentItem;
            updatedCurrentPrevPath = entry.rel_path;
            updatedCurrentNeedsReload = true;
          }
        } else if (entry.opId) {
          stagedOps.delete(entry.opId);
          stagedDrafts.delete(entry.opId);
          clearLocalDraft(entry.opId);
          clearStagedMediaFor(entry.opId);
        }
        revertedCount++;
        _saveProgress.done++;
        updateStageButtons();
        continue;
      }
      if (entry.op === "media") {
        const mRes = await flushStagedMediaBucket(entry.rel_path, entry.rel_path);
        if (mRes) {
          if (mRes.tree) lastTree = mRes.tree;
          if (currentItem && currentItem.rel_path === entry.rel_path && mRes.item) {
            currentItem.media = mRes.item.media;
            updatedCurrent = mRes.item;
            updatedCurrentPrevPath = entry.rel_path;
          }
          appliedCount++;
        }
        _saveProgress.done++;
        updateStageButtons();
        continue;
      }
      if (entry.op === "edit") {
        const effDetail = entry.overrideDetail !== undefined ? entry.overrideDetail : entry.staged.detail;
        const effMd = entry.overrideMd !== undefined ? entry.overrideMd : entry.staged.md;
        const data = await apiPost("/api/save", { rel_path: entry.rel_path, detail: effDetail, md_text: effMd });
        const keptNew = _reconcileSavedDraftAfterWrite(entry.rel_path, effDetail, effMd, data.item);
        if (keptNew) anyPreservedConcurrentEdit = true;
        lastTree = data.tree;
        if (currentItem && currentItem.rel_path === entry.rel_path) {
          updatedCurrent = data.item;
          updatedCurrentPrevPath = entry.rel_path;
        }
        appliedCount++;
      } else if (entry.op === "create" || entry.op === "duplicate") {
        const isCreate = entry.op === "create";
        const opPayload = { ...entry.payload };
        if (isCreate) {
          if (entry.stagedDraft && entry.stagedDraft.detail) {
            if (entry.stagedDraft.detail.title) opPayload.title = entry.stagedDraft.detail.title;
            if (entry.stagedDraft.detail.order !== undefined && entry.stagedDraft.detail.order !== "") opPayload.order = entry.stagedDraft.detail.order;
          }
        } else if (entry.stagedDraft) {
          if (entry.stagedDraft.detail) {
            opPayload.detail_override = entry.stagedDraft.detail;
            if (entry.stagedDraft.detail.order !== undefined && entry.stagedDraft.detail.order !== "") opPayload.order = entry.stagedDraft.detail.order;
            else delete opPayload.order;
          }
          if (typeof entry.stagedDraft.md === "string") opPayload.md_text_override = entry.stagedDraft.md;
        }
        let data = await apiPost(isCreate ? "/api/create" : "/api/duplicate", opPayload);
        if (data.item && data.item.rel_path && hasStagedMediaFor(entry.opId)) {
          const mRes = await flushStagedMediaBucket(entry.opId, data.item.rel_path);
          if (mRes && mRes.item) data = mRes;
        }
        if (isCreate && entry.stagedDraft && data.item && data.item.rel_path) {
          data = await apiPost("/api/save", { rel_path: data.item.rel_path, detail: entry.stagedDraft.detail, md_text: entry.stagedDraft.md });
        }
        stagedOps.delete(entry.opId);
        const keptNew = data.item && data.item.rel_path
          ? _reconcileSavedDraftAfterWrite(data.item.rel_path, entry.stagedDraft && entry.stagedDraft.detail, entry.stagedDraft && entry.stagedDraft.md, data.item, entry.opId)
          : (stagedDrafts.delete(entry.opId), clearLocalDraft(entry.opId), false);
        if (keptNew) anyPreservedConcurrentEdit = true;
        lastTree = data.tree;
        if (!currentItem || currentItem.rel_path === entry.opId) {
          updatedCurrent = data.item;
          updatedCurrentPrevPath = entry.opId;
          updatedCurrentNeedsReload = true;
        }
        appliedCount++;
      } else if (entry.op === "rename") {
        const data = await apiPost("/api/rename", entry.payload);
        stagedOps.delete(entry.opId);
        lastTree = data.tree;
        if (currentItem && currentItem.rel_path === entry.rel_path) {
          updatedCurrent = data.item;
          updatedCurrentPrevPath = entry.rel_path;
          updatedCurrentNeedsReload = true;
        }
        anyRenamed = true;
        appliedCount++;
      } else if (entry.op === "delete") {
        const data = await apiPost("/api/delete", entry.payload);
        stagedOps.delete(entry.opId);
        stagedDrafts.delete(entry.rel_path);
        clearLocalDraft(entry.rel_path);
        lastTree = data.tree;
        if (currentItem && (currentItem.rel_path === entry.rel_path || currentItem.rel_path.startsWith(entry.rel_path + "/"))) {
          curDeleted = true;
        }
        appliedCount++;
      }
      _saveProgress.done++;
      updateStageButtons();
    }
    if (curDeleted) {
      currentItem = null;
      if (lastTree) { treeData = lastTree; populateMetadataDropdowns(); }
      renderTree();
    } else if (updatedCurrent && (!currentItem || currentItem.rel_path === updatedCurrent.rel_path || currentItem.rel_path === updatedCurrentPrevPath)) {
      const nextSavedSnap = JSON.stringify({
        detail: canonicalizeDetail(updatedCurrent.detail || {}),
        md: _normMdForSnapshot(updatedCurrent.md_text),
      });
      const syncCurrentReferenceSilently = (preserveDirty) => {
        currentItem = updatedCurrent;
        savedSnapshot = nextSavedSnap;
        if (lastTree) { treeData = lastTree; populateMetadataDropdowns(); }
        renderBackupSelect(updatedCurrent.backups || []);
        renderMediaGrid();
        if (preserveDirty) syncDirtyFromState();
        else isDirty = false;
        renderTree();
      };
      if (stagedDrafts.has(updatedCurrent.rel_path)) {
        syncCurrentReferenceSilently(true);
      } else if (updatedCurrentNeedsReload || !currentItem || snapshotStr() !== nextSavedSnap) {
        applyLoadedItem(updatedCurrent, lastTree, false);
      } else {
        syncCurrentReferenceSilently(false);
      }
    } else if (lastTree) {
      treeData = lastTree; populateMetadataDropdowns(); renderTree();
    } else {
      renderTree();
    }
    const parts = [];
    if (appliedCount) {
      undoStack = undoStack.filter((x) => !(x && typeof x === "object" && x.__batchOrder));
      redoStack = redoStack.filter((x) => !(x && typeof x === "object" && x.__batchOrder));
      updateUndoButtons();
      parts.push(`已套用 ${appliedCount} 項變更`);
    }
    if (revertedCount) parts.push(`保留原版 ${revertedCount} 項`);
    const extraNotes = [];
    if (anyPreservedConcurrentEdit) extraNotes.push("儲存期間的新編輯已保留於暫存區並更新最新參照");
    if (anyRenamed) extraNotes.push("資料夾已改名，請記得重新建置以更新索引");
    toast((parts.join("、") || "完成") + (extraNotes.length ? `（${extraNotes.join("；")}）` : ""));
  } catch (err) {
    toast(err.message, true);
  } finally {
    _isSaving = false;
    _saveProgress = { done: 0, total: 0 };
    updateStageButtons();
  }
}

$("saveBtn").addEventListener("click", async () => {
  if (_saveDiffLoading || _isSaving) return;
  commitHistory();
  if (!stagedDrafts.size && !stagedOps.size && !stagedMedia.size) { toast("目前沒有任何暫存變更"); return; }
  _saveDiffLoading = true;
  updateStageButtons();
  try {
    const nextDiffList = [];
    for (const [relPath, st] of stagedDrafts.entries()) {
      if (stagedOps.has(relPath)) continue;
      const diff = await apiPost("/api/diff", { rel_path: relPath, detail: st.detail, md_text: st.md });
      if (diff.has_changes) {
        nextDiffList.push({ op: "edit", accept: true, rel_path: relPath, title: st.title, staged: st, diff });
      }
    }
    for (const opEntry of stagedOps.values()) {
      const opDraft = stagedDrafts.get(opEntry.id) || null;
      const effTitle = (opDraft && opDraft.detail && opDraft.detail.title) || opEntry.title;
      const effOrder = (opDraft && opDraft.detail && opDraft.detail.order !== undefined && opDraft.detail.order !== "")
        ? opDraft.detail.order
        : (opEntry.defaultOrder ?? opEntry.payload?.order);
      const effSummary = opDraft
        ? `${opEntry.summary}（已包含暫存編輯內容${effOrder !== undefined ? `，序號 #${effOrder}` : ""}）`
        : opEntry.summary;
      const opMedia = stagedMedia.get(opEntry.id);
      const mediaNote = opMedia && (opMedia.uploads.size || opMedia.deletes.size)
        ? `（含暫存圖片：上傳 ${opMedia.uploads.size} 張${opMedia.deletes.size ? `／刪除 ${opMedia.deletes.size} 張` : ""}）`
        : "";
      nextDiffList.push({
        op: opEntry.op,
        opId: opEntry.id,
        accept: true,
        rel_path: opEntry.rel_path,
        title: effTitle,
        payload: opEntry.payload,
        stagedDraft: opDraft,
        summary: effSummary + mediaNote,
      });
    }
    for (const [mRel, mb] of stagedMedia.entries()) {
      if (stagedOps.has(mRel)) continue;
      if (mb.uploads.size === 0 && mb.deletes.size === 0) continue;
      const parts = [];
      if (mb.uploads.size) parts.push(`上傳 ${mb.uploads.size} 張：${Array.from(mb.uploads.keys()).join("、")}`);
      if (mb.deletes.size) parts.push(`刪除 ${mb.deletes.size} 張：${Array.from(mb.deletes.values()).join("、")}`);
      const info = findTreeNodeByPath(mRel);
      nextDiffList.push({
        op: "media",
        accept: true,
        rel_path: mRel,
        title: (info && info.node && info.node.title) || mRel,
        summary: `圖片資源變更（${parts.join("；")}）`,
      });
    }
    if (!nextDiffList.length) {
      stagedDrafts.clear(); stagedOps.clear(); updateStageButtons(); renderTree();
      toast("所有暫存項目皆與磁碟內容相同");
      return;
    }
    const warns = (window.StudioUX && typeof window.StudioUX.runPreSaveChecks === "function")
      ? window.StudioUX.runPreSaveChecks(stagedDrafts, treeData, currentItem)
      : [];

    // Plan B: Use unified AzuDiffUI.openReviewModal (Unified/Split + per-hunk revert + Accept/Keep + Before/After preview)
    if (window.AzuDiffUI && typeof window.AzuDiffUI.openReviewModal === "function") {
      const reviewItems = nextDiffList.map((entry, idx) => {
        const fileDiffs = [];
        if (entry.op === "edit" && entry.diff) {
          const d = entry.diff;
          if (d.detail_diff) {
            fileDiffs.push({
              rel_path: `${entry.rel_path}/detail.json`,
              path: `${entry.rel_path}/detail.json`,
              status: "modified",
              diff_text: d.detail_diff,
              diff: d.detail_diff,
              added: Number(d.detail_added || 0),
              removed: Number(d.detail_removed || 0),
              has_changes: true,
              old_text: d.old_detail_text,
              new_text: d.new_detail_text,
              _kind: "detail",
            });
          }
          if (d.md_diff) {
            const mdName = d.md_name || "index.md";
            fileDiffs.push({
              rel_path: `${entry.rel_path}/${mdName}`,
              path: `${entry.rel_path}/${mdName}`,
              status: "modified",
              diff_text: d.md_diff,
              diff: d.md_diff,
              added: Number(d.md_added || 0),
              removed: Number(d.md_removed || 0),
              has_changes: true,
              old_text: d.old_md,
              new_text: d.new_md,
              _kind: "md",
            });
          }
        }
        return {
          id: entry.opId || `${entry.op}:${entry.rel_path}:${idx}`,
          op: entry.op,
          title: entry.title || entry.rel_path,
          relPath: entry.rel_path,
          fileDiffs,
          _entry: entry,
        };
      });

      const reviewPromise = window.AzuDiffUI.openReviewModal({
        title: "確認套用暫存修改（自動建立備份）",
        items: reviewItems,
        renderPreview: buildAzuReviewPreviewNode,
        confirmText: "確認套用所選變更",
        cancelText: "取消",
      });

      // Inject non-blocking pre-save sanity warning banner & optional fractional-order normalization toggle
      let normalizeFracAfterSave = false;
      const fracBuckets = collectFractionalOrderBuckets();
      const dlg = document.querySelector(".azu-diff-backdrop:last-of-type .azu-diff-dialog");
      const head = dlg && dlg.querySelector(".azu-diff-head");
      let insertAfterEl = head;
      if (warns.length && dlg && insertAfterEl) {
        const banner = document.createElement("div");
        banner.className = "azu-diff-banner is-discarded";
        banner.style.cssText = "margin:8px 14px 0;font-weight:500;max-height:110px;overflow-y:auto;flex-shrink:0;";
        banner.innerHTML = `<strong>儲存前防呆提醒（${warns.length} 項，不阻擋儲存）</strong><ul style="margin:4px 0 0 18px;padding:0;">${warns.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>`;
        insertAfterEl.insertAdjacentElement("afterend", banner);
        insertAfterEl = banner;
      }
      if (fracBuckets.length && dlg && insertAfterEl) {
        const fracBar = document.createElement("div");
        fracBar.className = "azu-diff-banner";
        fracBar.style.cssText = "margin:8px 14px 0;padding:8px 12px;border-radius:8px;border:1px solid var(--border-accent);background:var(--accent-soft);color:var(--text);font-size:12.5px;flex-shrink:0;";
        const previewNames = fracBuckets.slice(0, 3).map((b) => b.label).join("、") + (fracBuckets.length > 3 ? ` 等 ${fracBuckets.length} 處` : "");
        fracBar.innerHTML = `<label style="display:flex;align-items:center;gap:8px;cursor:pointer;user-select:none;"><input type="checkbox" id="csSaveNormalizeFracChk" style="width:15px;height:15px;accent-color:var(--accent);cursor:pointer;" /><span><strong>儲存後順手將小數序號正規化為連續整數</strong>（偵測到 ${fracBuckets.length} 個層級：${esc(previewNames)}）</span></label>`;
        insertAfterEl.insertAdjacentElement("afterend", fracBar);
        const chk = fracBar.querySelector("#csSaveNormalizeFracChk");
        if (chk) chk.addEventListener("change", () => { normalizeFracAfterSave = Boolean(chk.checked); });
      }

      const res = await reviewPromise;
      if (!res) return;

      const finalEntries = [];
      for (const it of (res.accepted || [])) {
        const entry = { ...it._entry, accept: true };
        if (entry.op === "edit" && Array.isArray(it.fileDiffs) && it.fileDiffs.length) {
          let anyRemaining = false;
          for (const fd of it.fileDiffs) {
            if (fd.has_changes !== false) anyRemaining = true;
            if (fd._kind === "detail" && typeof fd.new_text === "string") {
              try { entry.overrideDetail = JSON.parse(fd.new_text); } catch {}
            } else if (fd._kind === "md" && typeof fd.new_text === "string") {
              entry.overrideMd = fd.new_text;
            }
          }
          if (!anyRemaining) entry.accept = false;
        }
        finalEntries.push(entry);
      }
      for (const it of (res.kept || [])) {
        finalEntries.push({ ...it._entry, accept: false });
      }
      await applyConfirmDiffDecisions(finalEntries);
      if (normalizeFracAfterSave && finalEntries.some((e) => e.accept !== false)) {
        _isSaving = true;
        updateStageButtons();
        try {
          await normalizeAndCommitFractionalBuckets();
        } finally {
          _isSaving = false;
          updateStageButtons();
        }
      }
      return;
    }

    toast("審查元件尚未載入，請重新整理頁面後再試", true);
  } catch (err) {
    toast(err.message, true);
  } finally {
    _saveDiffLoading = false;
    updateStageButtons();
  }
});

/* ---- Expand All / Collapse All Visual Blocks ---- */
$("expandAllBlocksBtn").addEventListener("click", () => { foldedBlockIndices.clear(); collapsedWrapGroups.clear(); renderVisualBlocks(); });
$("collapseAllBlocksBtn").addEventListener("click", () => {
  foldedBlockIndices.clear();
  parsedBlocks.forEach((_, idx) => foldedBlockIndices.add(idx));
  renderVisualBlocks();
});

/* ---- Midpoint Order, Context-Aware Create Wizard & Inline Quick-Add ---- */
function _findProjectNodeByRel(parentRel) {
  for (const c of treeData?.categories || []) {
    for (const p of c.projects || []) {
      if (p.rel_path === parentRel) return p;
    }
  }
  return null;
}

function _resolveActiveAnchorContext() {
  const ref = selectedTreePath || (currentItem && currentItem.rel_path) || "";
  if (!ref) return null;
  if (stagedOps.has(ref)) {
    const op = stagedOps.get(ref);
    if (op && (op.op === "create" || op.op === "duplicate")) {
      return {
        kind: op.kind,
        parentRel: op.parent_rel || "",
        group: getStagedOpEffectiveGroup(op),
        anchorPath: op.id,
        anchorTitle: (stagedDrafts.get(op.id)?.detail?.title) || op.title || op.customFolderName,
        pinned: false,
      };
    }
  }
  const info = findTreeNodeByPath(ref);
  if (!info) return null;
  return {
    kind: info.kind,
    parentRel: info.parentRel || "",
    group: info.kind === "article" ? String(info.node.group || "") : "",
    anchorPath: info.node.rel_path,
    anchorTitle: info.node.title || info.node.folder || ref.split("/").pop(),
    pinned: Boolean(info.node.pinned),
  };
}

function getLiveBucketEntries(kind, parentRel = "", { group = "", pinned = false } = {}) {
  const info = getSiblingsInfo(kind, parentRel);
  const projNode = kind === "article" ? _findProjectNodeByRel(parentRel) : null;
  const isDesc = Boolean(projNode && String(projNode.default_sort || "").trim().toLowerCase() === "desc");
  const realNodes = (info.siblings || []).filter((n) => {
    if (kind === "project") return Boolean(n.pinned) === Boolean(pinned);
    if (kind === "article") {
      return String(n.group || "") === String(group || "") && Boolean(n.pinned) === Boolean(pinned);
    }
    return true;
  });
  const entries = realNodes.map((n) => ({
    id: n.rel_path,
    isStaged: false,
    node: n,
    title: n.title || n.folder || n.rel_path.split("/").pop(),
    folder: n.folder || n.rel_path.split("/").pop(),
    effOrd: getEffectiveNodeOrder(n),
  }));
  for (const op of stagedOps.values()) {
    if (op.op !== "create" && op.op !== "duplicate") continue;
    if (op.kind !== kind) continue;
    if (getStagedOpParentRel(op) !== (parentRel || "")) continue;
    if (kind === "article" && getStagedOpEffectiveGroup(op) !== String(group || "")) continue;
    if (pinned) continue;
    entries.push({
      id: op.id,
      isStaged: true,
      op,
      title: (stagedDrafts.get(op.id)?.detail?.title) || op.title || op.customFolderName || op.id,
      folder: op.customFolderName || "",
      effOrd: getStagedOpEffectiveOrder(op),
    });
  }
  entries.sort((a, b) => {
    const cmp = isDesc ? (b.effOrd - a.effOrd) : (a.effOrd - b.effOrd);
    if (cmp !== 0) return cmp;
    return String(a.folder || a.id).localeCompare(String(b.folder || b.id));
  });
  return { entries, isDesc };
}

function computeInsertOrder({ kind, parentRel = "", group = "", pinned = false, mode = "end", anchorPath = "", customOrder = "" }) {
  const { entries, isDesc } = getLiveBucketEntries(kind, parentRel, { group, pinned });
  const validEntries = entries.filter((e) => Number.isFinite(e.effOrd) && e.effOrd !== 999);
  const info = getSiblingsInfo(kind, parentRel);

  if (mode === "custom" && String(customOrder).trim() !== "") {
    const n = Number(customOrder);
    if (Number.isFinite(n)) {
      return { order: _cleanMidpointFloat(n), isDesc, explicitOrder: true, hint: `將以自訂序號 #${_cleanMidpointFloat(n)} 插入` };
    }
  }

  if (mode === "after" && anchorPath) {
    const idx = entries.findIndex((e) => e.id === anchorPath);
    if (idx >= 0) {
      const cur = entries[idx];
      const curOrd = cur.effOrd !== 999 ? cur.effOrd : (isDesc ? 1 : (validEntries.length ? validEntries[validEntries.length - 1].effOrd : 0));
      const next = idx + 1 < entries.length ? entries[idx + 1] : null;
      const nextOrd = (next && next.effOrd !== 999) ? next.effOrd : null;
      if (!isDesc) {
        if (nextOrd === null) {
          const val = Math.floor(curOrd) + 1;
          return { order: val, isDesc, explicitOrder: false, hint: `緊跟「#${curOrd} ${cur.title}」之後（最末）→ #${val}` };
        }
        if (nextOrd - curOrd >= 2) {
          const val = Math.floor(curOrd) + 1;
          return { order: val, isDesc, explicitOrder: false, hint: `插入於「#${curOrd} ${cur.title}」與「#${nextOrd}」之間 → #${val}` };
        }
        const val = nextOrd > curOrd ? _cleanMidpointFloat((curOrd + nextOrd) / 2) : _cleanMidpointFloat(curOrd + 0.5);
        return { order: val, isDesc, explicitOrder: !Number.isInteger(val), hint: `插入於「#${curOrd} ${cur.title}」與「#${nextOrd}」之間 → #${val}` };
      } else {
        if (nextOrd === null) {
          const val = curOrd >= 2 ? Math.ceil(curOrd) - 1 : (curOrd > 0 ? _cleanMidpointFloat(curOrd / 2) : _cleanMidpointFloat(curOrd - 1));
          return { order: val, isDesc, explicitOrder: !Number.isInteger(val), hint: `緊跟「#${curOrd} ${cur.title}」之後（降冪最末）→ #${val}` };
        }
        if (curOrd - nextOrd >= 2) {
          const val = Math.ceil(curOrd) - 1;
          return { order: val, isDesc, explicitOrder: false, hint: `插入於「#${curOrd} ${cur.title}」與「#${nextOrd}」之間 → #${val}` };
        }
        const val = curOrd > nextOrd ? _cleanMidpointFloat((curOrd + nextOrd) / 2) : _cleanMidpointFloat(curOrd - 0.5);
        return { order: val, isDesc, explicitOrder: !Number.isInteger(val), hint: `插入於「#${curOrd} ${cur.title}」與「#${nextOrd}」之間 → #${val}` };
      }
    }
  }

  if (mode === "start") {
    if (!validEntries.length) return { order: 1, isDesc, explicitOrder: false, hint: "目前為空，將建立為 #1" };
    if (!isDesc) {
      const firstOrd = validEntries[0].effOrd;
      const val = firstOrd >= 2 ? 1 : (firstOrd > 0 ? _cleanMidpointFloat(firstOrd / 2) : _cleanMidpointFloat(firstOrd - 1));
      return { order: val, isDesc, explicitOrder: !Number.isInteger(val), hint: `插在最前（早於 #${firstOrd}）→ #${val}` };
    } else {
      const val = getNextSiblingOrder(info);
      return { order: val, isDesc, explicitOrder: false, hint: `插在降冪最前（最新）→ #${val}` };
    }
  }

  // Default: mode === "end"
  if (!isDesc) {
    const val = getNextSiblingOrder(info);
    return { order: val, isDesc, explicitOrder: false, hint: `排在同層最末 → #${val}` };
  }
  if (!validEntries.length) return { order: 1, isDesc, explicitOrder: false, hint: "目前為空，將建立為 #1" };
  const lastOrd = validEntries[validEntries.length - 1].effOrd;
  const val = lastOrd >= 2 ? Math.ceil(lastOrd) - 1 : (lastOrd > 0 ? _cleanMidpointFloat(lastOrd / 2) : _cleanMidpointFloat(lastOrd - 1));
  return { order: val, isDesc, explicitOrder: !Number.isInteger(val), hint: `排在降冪最末（晚於 #${lastOrd}）→ #${val}` };
}

function ensureUniqueFolderName(kind, parentRel, desiredFolderName) {
  const info = getSiblingsInfo(kind, parentRel);
  const used = new Set((info.siblings || []).map((s) => String(s.folder || s.rel_path.split("/").pop() || "").toLowerCase()));
  for (const op of stagedOps.values()) {
    if (op.op !== "create" && op.op !== "duplicate") continue;
    if (op.kind !== kind) continue;
    if (getStagedOpParentRel(op) !== (parentRel || "")) continue;
    if (op.customFolderName) used.add(String(op.customFolderName).toLowerCase());
  }
  if (!used.has(desiredFolderName.toLowerCase())) return desiredFolderName;
  let idx = 2;
  while (used.has(`${desiredFolderName}_${idx}`.toLowerCase())) idx++;
  return `${desiredFolderName}_${idx}`;
}

function stageNewContentItem({ kind, parentRel = "", title = "", folderSlug = "", description = "", group = "", insertMode = "end", anchorPath = "", customOrder = "", pinned = false, autoOpen = true }) {
  const cleanTitle = String(title || "").trim() || String(folderSlug || "").trim();
  const rawSlug = String(folderSlug || "").trim() || slugifyTitleForFolder(cleanTitle, kind);
  if (!cleanTitle && !rawSlug) {
    toast("請輸入標題或資料夾名稱", true);
    return null;
  }
  const calc = computeInsertOrder({ kind, parentRel, group, pinned, mode: insertMode, anchorPath, customOrder });
  const nextOrd = calc.order;
  const pmSlug = parseFolderMetaJS(rawSlug);
  const baseFolderName = pmSlug.hasPrefix ? rawSlug : `${formatOrderPrefix(nextOrd)}_${rawSlug}`;
  const fullFolderName = ensureUniqueFolderName(kind, parentRel, baseFolderName);
  const folderPrefixOrd = parseFolderMetaJS(fullFolderName).hasPrefix ? parseFolderMetaJS(fullFolderName).order : null;
  const needExplicitOrder = calc.explicitOrder || folderPrefixOrd === null || folderPrefixOrd !== nextOrd;
  const payloadOrder = needExplicitOrder ? nextOrd : "";

  const opId = `create:${kind}:${parentRel}:${fullFolderName}:${Date.now()}`;
  const previewPath = kind === "category" ? `projects/${fullFolderName}` : (kind === "project" ? `${parentRel}/${fullFolderName}` : `${parentRel}/articles/${fullFolderName}`);
  stagedOps.set(opId, {
    id: opId,
    op: "create",
    kind,
    parent_rel: parentRel,
    defaultOrder: nextOrd,
    customFolderName: fullFolderName,
    rel_path: previewPath,
    title: cleanTitle || rawSlug,
    payload: {
      kind,
      parent_rel: parentRel,
      folder_slug: fullFolderName,
      title: cleanTitle || rawSlug,
      order: payloadOrder,
      description: String(description || "").trim(),
      group: kind === "article" ? String(group || "") : "",
      exact_folder_name: true,
    },
    summary: `新增 ${kind}「${cleanTitle || rawSlug}」（#${nextOrd}）於 ${previewPath}`,
  });

  // Expand parent chain so the newly created item is visible in place
  if (parentRel) {
    collapsedPaths.delete(parentRel);
    const parentInfo = findTreeNodeByPath(parentRel);
    if (parentInfo && parentInfo.parentRel) collapsedPaths.delete(parentInfo.parentRel);
    saveCollapsedPaths();
  }
  selectedTreePath = "";
  updateStageButtons();
  renderTree();
  if (autoOpen) {
    openStagedOp(opId, false).then(() => {
      const rowEl = document.querySelector(`[data-open-staged="${CSS.escape(opId)}"]`);
      if (rowEl) rowEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }
  toast(`已暫存新增「${cleanTitle || rawSlug}」（#${nextOrd}）`);
  return opId;
}

function collectFractionalOrderBuckets() {
  const out = [];
  if (!treeData || !Array.isArray(treeData.categories)) return out;
  const hasFrac = (entries) => entries.some((e) => Number.isFinite(e.effOrd) && e.effOrd !== 999 && !Number.isInteger(e.effOrd));

  const catRes = getLiveBucketEntries("category", "", { group: "", pinned: false });
  if (hasFrac(catRes.entries)) {
    out.push({ kind: "category", parentRel: "", group: "", pinned: false, label: "頂層分類", count: catRes.entries.length });
  }
  for (const cat of treeData.categories) {
    const catTitle = cat.title || cat.folder || cat.rel_path;
    const projRes = getLiveBucketEntries("project", cat.rel_path, { group: "", pinned: false });
    if (hasFrac(projRes.entries)) {
      out.push({ kind: "project", parentRel: cat.rel_path, group: "", pinned: false, label: `${catTitle}（專案）`, count: projRes.entries.length });
    }
    for (const proj of (cat.projects || [])) {
      const projTitle = proj.title || proj.folder || proj.rel_path;
      const seenKeys = new Set();
      for (const art of (proj.articles || [])) {
        const grp = String(art.group || "");
        const pin = Boolean(art.pinned);
        const key = `${grp}||${pin ? 1 : 0}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const artRes = getLiveBucketEntries("article", proj.rel_path, { group: grp, pinned: pin });
        if (hasFrac(artRes.entries)) {
          const suffix = [grp ? `群組:${grp}` : "", pin ? "置頂" : ""].filter(Boolean).join("·");
          out.push({
            kind: "article",
            parentRel: proj.rel_path,
            group: grp,
            pinned: pin,
            label: suffix ? `${projTitle}（${suffix}）` : projTitle,
            count: artRes.entries.length,
          });
        }
      }
      // Also check staged creates inside this project that might introduce fractional orders into a new group
      for (const op of stagedOps.values()) {
        if ((op.op !== "create" && op.op !== "duplicate") || op.kind !== "article") continue;
        if (getStagedOpParentRel(op) !== proj.rel_path) continue;
        const grp = getStagedOpEffectiveGroup(op);
        const key = `${grp}||0`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const artRes = getLiveBucketEntries("article", proj.rel_path, { group: grp, pinned: false });
        if (hasFrac(artRes.entries)) {
          out.push({
            kind: "article",
            parentRel: proj.rel_path,
            group: grp,
            pinned: false,
            label: grp ? `${projTitle}（群組:${grp}）` : projTitle,
            count: artRes.entries.length,
          });
        }
      }
    }
  }
  return out;
}

async function normalizeAndCommitFractionalBuckets() {
  const buckets = collectFractionalOrderBuckets();
  if (!buckets.length) return 0;
  let updatedFiles = 0;
  let lastTree = null;
  let refreshedCur = null;
  for (const b of buckets) {
    const { entries, isDesc } = getLiveBucketEntries(b.kind, b.parentRel, { group: b.group, pinned: b.pinned });
    const realEntries = entries.filter((e) => !e.isStaged);
    if (!realEntries.length) continue;
    const targetSlots = isDesc
      ? realEntries.map((_, idx) => realEntries.length - idx)
      : realEntries.map((_, idx) => idx + 1);
    for (let i = 0; i < realEntries.length; i++) {
      const e = realEntries[i];
      const nextOrd = targetSlots[i];
      if (e.effOrd === nextOrd) continue;
      try {
        // Always read disk baseline so unaccepted stagedDrafts are never committed unintentionally
        const loaded = await apiGet(`/api/item?path=${encodeURIComponent(e.id)}`);
        const baseDetail = deepClone(loaded.detail || {});
        const baseMd = loaded.has_md ? (loaded.md_text || "") : null;
        baseDetail.order = nextOrd;
        const saved = await apiPost("/api/save", { rel_path: e.id, detail: baseDetail, md_text: baseMd });
        lastTree = saved.tree;
        if (stagedDrafts.has(e.id)) {
          stagedDrafts.get(e.id).detail.order = nextOrd;
        }
        if (currentItem && currentItem.rel_path === e.id) {
          refreshedCur = saved.item;
        }
        updatedFiles++;
      } catch (err) {
        toast(`正規化 ${e.id} 失敗：${err.message}`, true);
      }
    }
  }
  if (lastTree) {
    treeData = lastTree;
    if (refreshedCur) {
      currentItem = refreshedCur;
      if (draftDetail) {
        draftDetail.order = refreshedCur.detail?.order;
        if ($("f_order")) $("f_order").value = draftDetail.order ?? "";
      }
    }
    updateStageButtons();
    renderTree();
  }
  if (updatedFiles > 0) {
    toast(`已將 ${buckets.length} 個層級的小數序號正規化為連續整數（更新 ${updatedFiles} 筆）`);
  }
  return updatedFiles;
}

function hasDecimalOrdersInBucket(relPath) {
  const info = findTreeNodeByPath(relPath);
  if (!info) return false;
  const grp = info.kind === "article" ? String(info.node.group || "") : "";
  const { entries } = getLiveBucketEntries(info.kind, info.parentRel || "", { group: grp, pinned: Boolean(info.node.pinned) });
  return entries.some((e) => Number.isFinite(e.effOrd) && e.effOrd !== 999 && !Number.isInteger(e.effOrd));
}

async function normalizeSiblingOrders(relPath) {
  const info = findTreeNodeByPath(relPath);
  if (!info) return;
  const grp = info.kind === "article" ? String(info.node.group || "") : "";
  const { entries, isDesc } = getLiveBucketEntries(info.kind, info.parentRel || "", { group: grp, pinned: Boolean(info.node.pinned) });
  if (entries.length < 1) return;
  const targetSlots = isDesc
    ? entries.map((_, idx) => entries.length - idx)
    : entries.map((_, idx) => idx + 1);

  const realChanges = [];
  const stagedChanges = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const nextOrd = targetSlots[i];
    if (e.effOrd === nextOrd) continue;
    if (e.isStaged) stagedChanges.push({ op: e.op, nextOrd });
    else realChanges.push({ relPath: e.id, nextOrd });
  }
  if (!realChanges.length && !stagedChanges.length) {
    toast("同層序號已是連續整數");
    return;
  }
  try {
    commitHistory();
    const affectedPaths = realChanges.map((c) => c.relPath);
    const beforeSnap = _snapshotDraftStateForPaths(affectedPaths);
    for (const c of realChanges) {
      await stageNodeOrderChange(c.relPath, c.nextOrd);
    }
    for (const sc of stagedChanges) {
      sc.op.defaultOrder = sc.nextOrd;
      if (sc.op.payload) sc.op.payload.order = sc.nextOrd;
      const sd = stagedDrafts.get(sc.op.id);
      if (sd && sd.detail) {
        sd.detail.order = sc.nextOrd;
        if (currentItem && currentItem.rel_path === sc.op.id && draftDetail) {
          draftDetail.order = sc.nextOrd;
          if ($("f_order")) $("f_order").value = String(sc.nextOrd);
        }
      }
    }
    if (affectedPaths.length) {
      const afterSnap = _snapshotDraftStateForPaths(affectedPaths);
      undoStack.push({ __batchOrder: true, before: beforeSnap, after: afterSnap });
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = [];
      updateUndoButtons();
    }
    updateStageButtons();
    renderTree();
    toast(`已將同層 ${realChanges.length + stagedChanges.length} 筆序號重整為連續整數`);
  } catch (err) {
    toast(err.message || "重整序號失敗", true);
  }
}

/* ---- Inline Quick-Add Bar in Sidebar Tree (Stage 2) ---- */
let _activeQuickAddEl = null;
function closeInlineQuickAdd() {
  if (_activeQuickAddEl) {
    _activeQuickAddEl.remove();
    _activeQuickAddEl = null;
  }
}

function mountInlineQuickAdd({ kind, parentRel = "", group = "", pinned = false, anchorPath = "", insertMode = "after", anchorSelector = "" }) {
  closeInlineQuickAdd();
  if (parentRel && collapsedPaths.has(parentRel)) {
    collapsedPaths.delete(parentRel);
    saveCollapsedPaths();
    renderTree();
  }
  const hostRow = anchorSelector ? document.querySelector(anchorSelector) : null;
  if (!hostRow) {
    openCreateItemModal({ kind, parentRel, group, anchorPath, insertMode });
    return;
  }
  const calc = computeInsertOrder({ kind, parentRel, group, pinned, mode: insertMode, anchorPath });
  const indentCls = kind === "article" ? "indent-2" : (kind === "project" ? "indent-1" : "");
  const kindLabel = kind === "category" ? "分類" : (kind === "project" ? "專案" : "文章");
  const wrap = document.createElement("div");
  wrap.className = `tree-quick-add ${indentCls}`;
  wrap.innerHTML = `
    <input type="text" class="tree-quick-input" placeholder="新增${kindLabel}標題（支援 slug|標題）" autocomplete="off" />
    <div class="tree-quick-footer">
      <div class="tree-quick-meta">
        <span class="tree-quick-ord" title="${esc(calc.hint)}">#${esc(calc.order)}</span>
        <span class="tree-quick-hint" title="Enter 建立 · Shift+Enter 連續建立 · Esc 取消">Enter 建立</span>
      </div>
      <div class="tree-quick-actions">
        <button type="button" class="tree-quick-btn" data-qa-act="modal" title="開啟完整新增視窗">詳設</button>
        <button type="button" class="tree-quick-btn" data-qa-act="cancel" title="取消 (Esc)">×</button>
        <button type="button" class="tree-quick-btn is-primary" data-qa-act="submit" title="建立暫存項目 (Enter)">建立</button>
      </div>
    </div>
  `;
  if (insertMode === "end" && hostRow.nextElementSibling && hostRow.nextElementSibling.classList.contains("tree-children")) {
    hostRow.nextElementSibling.appendChild(wrap);
  } else {
    hostRow.insertAdjacentElement("afterend", wrap);
  }
  _activeQuickAddEl = wrap;
  const inp = wrap.querySelector(".tree-quick-input");
  const parseQuickInput = (raw) => {
    const s = String(raw || "").trim();
    if (!s) return { title: "", folderSlug: "" };
    const pipeIdx = s.indexOf("|");
    if (pipeIdx > 0) {
      return { folderSlug: s.slice(0, pipeIdx).trim(), title: s.slice(pipeIdx + 1).trim() || s.slice(0, pipeIdx).trim() };
    }
    return { title: s, folderSlug: "" };
  };
  const doSubmit = (continueNext = false) => {
    const parsed = parseQuickInput(inp.value);
    if (!parsed.title && !parsed.folderSlug) {
      inp.focus();
      return;
    }
    closeInlineQuickAdd();
    const newOpId = stageNewContentItem({
      kind,
      parentRel,
      title: parsed.title,
      folderSlug: parsed.folderSlug,
      group,
      insertMode,
      anchorPath,
      pinned,
      autoOpen: !continueNext,
    });
    if (continueNext && newOpId) {
      mountInlineQuickAdd({
        kind,
        parentRel,
        group,
        pinned: false,
        anchorPath: newOpId,
        insertMode: "after",
        anchorSelector: `[data-open-staged="${CSS.escape(newOpId)}"]`,
      });
    }
  };
  wrap.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const act = ev.target.closest("[data-qa-act]")?.dataset.qaAct;
    if (act === "submit") doSubmit(false);
    else if (act === "cancel") closeInlineQuickAdd();
    else if (act === "modal") {
      const parsed = parseQuickInput(inp.value);
      closeInlineQuickAdd();
      openCreateItemModal({ kind, parentRel, group, anchorPath, insertMode, initialTitle: parsed.title, initialSlug: parsed.folderSlug });
    }
  });
  inp.addEventListener("keydown", (ev) => {
    ev.stopPropagation();
    if (ev.key === "Enter") {
      ev.preventDefault();
      doSubmit(ev.shiftKey);
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      closeInlineQuickAdd();
    }
  });
  inp.focus();
  wrap.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function openInlineQuickAddAfter(relPath) {
  if (!relPath) return;
  if (stagedOps.has(relPath)) {
    const op = stagedOps.get(relPath);
    if (op && (op.op === "create" || op.op === "duplicate")) {
      mountInlineQuickAdd({
        kind: op.kind,
        parentRel: op.parent_rel || "",
        group: getStagedOpEffectiveGroup(op),
        pinned: false,
        anchorPath: op.id,
        insertMode: "after",
        anchorSelector: `[data-open-staged="${CSS.escape(op.id)}"]`,
      });
      return;
    }
  }
  const info = findTreeNodeByPath(relPath);
  if (!info) return;
  mountInlineQuickAdd({
    kind: info.kind,
    parentRel: info.parentRel || "",
    group: info.kind === "article" ? String(info.node.group || "") : "",
    pinned: Boolean(info.node.pinned),
    anchorPath: relPath,
    insertMode: "after",
    anchorSelector: `[data-open-path="${CSS.escape(relPath)}"]`,
  });
}

function openInlineQuickAddChild(parentRel) {
  const info = findTreeNodeByPath(parentRel);
  if (!info) return;
  const childKind = info.kind === "category" ? "project" : (info.kind === "project" ? "article" : "");
  if (!childKind) return;
  mountInlineQuickAdd({
    kind: childKind,
    parentRel,
    group: "",
    pinned: false,
    anchorPath: "",
    insertMode: "end",
    anchorSelector: `[data-open-path="${CSS.escape(parentRel)}"]`,
  });
}

window.csQuickAddAfterCurrent = () => {
  const ctx = _resolveActiveAnchorContext();
  if (ctx && ctx.anchorPath) {
    openInlineQuickAddAfter(ctx.anchorPath);
  } else {
    openCreateItemModal();
  }
};

/* ---- Create Category / Project / Article Modal ---- */
let _createModalAnchor = null;
let _createSlugManuallyEdited = false;

function refreshCreateOrderPreview() {
  const kind = $("newKind").value;
  const parentRel = kind === "category" ? "" : $("newParent").value;
  const group = kind === "article" ? $("newGroup").value : "";
  const modeSel = $("newInsertMode");
  const afterOpt = modeSel.querySelector('option[value="after"]');
  const canAfter = Boolean(
    _createModalAnchor &&
    _createModalAnchor.kind === kind &&
    (_createModalAnchor.parentRel || "") === (parentRel || "")
  );
  if (afterOpt) {
    afterOpt.disabled = !canAfter;
    afterOpt.textContent = canAfter
      ? `緊跟「${_createModalAnchor.anchorTitle}」之後`
      : "緊跟選取項目之後（無同層選取）";
  }
  if (!canAfter && modeSel.value === "after") {
    modeSel.value = "end";
  }
  const mode = modeSel.value;
  $("newOrderField").style.display = mode === "custom" ? "flex" : "none";
  const calc = computeInsertOrder({
    kind,
    parentRel,
    group,
    pinned: Boolean(canAfter && _createModalAnchor.pinned),
    mode,
    anchorPath: canAfter ? _createModalAnchor.anchorPath : "",
    customOrder: $("newOrder").value,
  });
  const rawSlug = $("newFolderSlug").value.trim() || slugifyTitleForFolder($("newTitle").value.trim(), kind);
  const pm = parseFolderMetaJS(rawSlug);
  const folderPrev = pm.hasPrefix ? rawSlug : `${formatOrderPrefix(calc.order)}_${rawSlug}`;
  const prevEl = $("newOrderPreview");
  if (prevEl) {
    prevEl.innerHTML = `${esc(calc.hint)} · 資料夾 <strong>${esc(folderPrev)}</strong>`;
  }
}

function refreshCreateGroupOptions(preferredGroup = null) {
  const kind = $("newKind").value;
  const gField = $("newGroupField");
  const gSel = $("newGroup");
  if (kind !== "article") {
    gField.style.display = "none";
    refreshCreateOrderPreview();
    return;
  }
  const pRel = $("newParent").value;
  const proj = _findProjectNodeByRel(pRel);
  const grps = (proj && proj.groups) || {};
  const keys = Object.keys(grps);
  if (!keys.length) {
    gField.style.display = "none";
    gSel.innerHTML = '<option value="">-- 未指定群組 --</option>';
    refreshCreateOrderPreview();
    return;
  }
  gField.style.display = "flex";
  gSel.innerHTML = '<option value="">-- 未指定群組 --</option>' + keys.map((k) => `<option value="${esc(k)}">${esc(grps[k].title || k)} (${esc(k)})</option>`).join("");
  if (preferredGroup !== null && keys.includes(preferredGroup)) {
    gSel.value = preferredGroup;
  }
  refreshCreateOrderPreview();
}

function refreshCreateParentOptions(preferredParent = null, preferredGroup = null) {
  const kind = $("newKind").value;
  const field = $("newParentField");
  const sel = $("newParent");
  if (kind === "category") {
    field.style.display = "none";
    $("newGroupField").style.display = "none";
    refreshCreateOrderPreview();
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
  const targetParent = preferredParent !== null
    ? preferredParent
    : (_createModalAnchor?.parentRel || selectedTreePath || (currentItem && currentItem.rel_path) || "");
  if (targetParent) {
    const match = Array.from(sel.options).find((o) => targetParent === o.value || targetParent.startsWith(o.value + "/"));
    if (match) sel.value = match.value;
  }
  refreshCreateGroupOptions(preferredGroup);
}

function openCreateItemModal(opts = {}) {
  closeInlineQuickAdd();
  const activeCtx = _resolveActiveAnchorContext();
  const kind = opts.kind || activeCtx?.kind || "article";
  const parentRel = opts.parentRel !== undefined ? opts.parentRel : (activeCtx?.parentRel ?? null);
  const group = opts.group !== undefined ? opts.group : (activeCtx?.group ?? null);
  if (opts.anchorPath) {
    const info = findTreeNodeByPath(opts.anchorPath);
    const stagedOp = stagedOps.get(opts.anchorPath);
    _createModalAnchor = {
      kind,
      parentRel: parentRel || "",
      anchorPath: opts.anchorPath,
      anchorTitle: info ? (info.node.title || info.node.folder) : (stagedOp?.title || opts.anchorPath),
      pinned: Boolean(info && info.node.pinned),
    };
  } else if (!opts.kind && activeCtx) {
    _createModalAnchor = activeCtx;
  } else {
    _createModalAnchor = null;
  }
  _createSlugManuallyEdited = Boolean(opts.initialSlug);
  $("newKind").value = kind;
  $("newTitle").value = opts.initialTitle || "";
  $("newFolderSlug").value = opts.initialSlug || "";
  $("newDesc").value = "";
  $("newOrder").value = "";
  $("newInsertMode").value = opts.insertMode || (_createModalAnchor ? "after" : "end");
  refreshCreateParentOptions(parentRel, group);
  $("createItemModal").classList.add("open");
  setTimeout(() => { $("newTitle")?.focus(); }, 20);
}

function submitCreateModal() {
  const kind = $("newKind").value;
  const parentRel = kind === "category" ? "" : $("newParent").value;
  const title = $("newTitle").value.trim();
  const folderSlug = $("newFolderSlug").value.trim();
  const description = $("newDesc").value.trim();
  const group = kind === "article" ? $("newGroup").value : "";
  const insertMode = $("newInsertMode").value;
  const customOrder = $("newOrder").value.trim();
  if (!title && !folderSlug) {
    toast("請輸入標題或資料夾名稱", true);
    $("newTitle")?.focus();
    return;
  }
  const canAfter = Boolean(
    insertMode === "after" &&
    _createModalAnchor &&
    _createModalAnchor.kind === kind &&
    (_createModalAnchor.parentRel || "") === (parentRel || "")
  );
  const opId = stageNewContentItem({
    kind,
    parentRel,
    title: title || folderSlug,
    folderSlug,
    description,
    group,
    insertMode: canAfter ? "after" : (insertMode === "after" ? "end" : insertMode),
    anchorPath: canAfter ? _createModalAnchor.anchorPath : "",
    customOrder,
    pinned: Boolean(canAfter && _createModalAnchor.pinned),
    autoOpen: true,
  });
  if (opId) $("createItemModal").classList.remove("open");
}

$("newItemBtn").addEventListener("click", () => openCreateItemModal());
$("newKind").addEventListener("change", () => refreshCreateParentOptions(null, null));
$("newParent").addEventListener("change", () => refreshCreateGroupOptions(null));
$("newGroup").addEventListener("change", refreshCreateOrderPreview);
$("newInsertMode").addEventListener("change", () => {
  refreshCreateOrderPreview();
  if ($("newInsertMode").value === "custom") $("newOrder")?.focus();
});
$("newOrder").addEventListener("input", refreshCreateOrderPreview);
$("newTitle").addEventListener("input", () => {
  if (!_createSlugManuallyEdited) {
    const auto = slugifyTitleForFolder($("newTitle").value, $("newKind").value);
    const hasAscii = /[a-zA-Z0-9]/.test($("newTitle").value);
    $("newFolderSlug").value = hasAscii ? auto : "";
  }
  refreshCreateOrderPreview();
});
$("newFolderSlug").addEventListener("input", () => {
  _createSlugManuallyEdited = $("newFolderSlug").value.trim().length > 0;
  refreshCreateOrderPreview();
});
$("cancelCreateBtn").addEventListener("click", () => $("createItemModal").classList.remove("open"));
$("confirmCreateBtn").addEventListener("click", submitCreateModal);
["newTitle", "newFolderSlug", "newDesc", "newOrder"].forEach((id) => {
  $(id)?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitCreateModal();
    }
  });
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("createItemModal")?.classList.contains("open")) {
    $("createItemModal").classList.remove("open");
  }
});

/* ---- Guide & Version Help Modal ---- */
function renderGuideMarkdown(md) {
  return window.azuRenderMarkdown(md, { headingPrefix: "help-h-" });
}

$("helpBtn").addEventListener("click", async () => {
  $("helpModal").classList.add("open");
  try {
    const d = await apiGet("/api/guide", { defaultError: "載入使用說明失敗" });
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
  if (target) { if (typeof window.azuScrollIntoViewSticky === "function") window.azuScrollIntoViewSticky(target, { align: "top", extraGap: 12, behavior: "smooth" }); else target.scrollIntoView({ behavior: "smooth", block: "start" }); }
});
$("closeHelpBtn").addEventListener("click", () => $("helpModal").classList.remove("open"));

$("restoreBtn").addEventListener("click", async () => {
  const bname = $("backupSelect").value;
  if (!bname || !(await window.azuConfirm(`確定要還原備份 ${bname} 嗎？`))) return;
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

$("normalizeAllBtn").addEventListener("click", async () => {
  const btn = $("normalizeAllBtn");
  if (isDirty) {
    if (!(await window.azuConfirm("目前有尚未儲存的暫存變更；批次整理只會處理硬碟上的 detail.json，且不會覆蓋你畫面中的未存稿。要繼續預覽嗎？"))) return;
  }
  btn.disabled = true;
  toast("正在掃描所有 detail.json...");
  try {
    const prev = await apiPost("/api/normalize-all/preview", {});
    const items = prev.items || [];
    const errs = prev.errors || [];
    if (!items.length) {
      const errNote = errs.length ? `（另有 ${errs.length} 筆 JSON 解析失敗）` : "";
      toast(`已掃描 ${prev.scanned || 0} 筆，全部已符合標準格式${errNote}`);
      return;
    }
    const reasonMap = (r) => {
      if (r === "key_order") return "鍵序整理";
      if (r === "utf8_bom") return "移除 BOM";
      if (r === "line_endings") return "統一 LF 換行";
      if (r === "formatting") return "縮排／換行";
      if (r.startsWith("moved_flags:")) return `移出狀態標籤(${r.slice(12)})`;
      if (r.startsWith("deduped_flags:")) return `去除重複旗標(${r.slice(14)})`;
      return r;
    };
    const previewLines = items.slice(0, 12).map((it) => `• ${it.rel_path} [${(it.reasons || []).map(reasonMap).join("、")}]`);
    if (items.length > 12) previewLines.push(`… 其餘 ${items.length - 12} 筆`);
    const errLine = errs.length ? `\n\n注意：有 ${errs.length} 筆無法解析的 detail.json 將略過。` : "";
    const msg = `共掃描 ${prev.scanned || 0} 筆，將整理 ${items.length} 筆 detail.json（寫入前皆會自動建立備份）：\n\n${previewLines.join("\n")}${errLine}\n\n確定套用嗎？`;
    if (!(await window.azuConfirm(msg))) return;
    toast(`正在整理 ${items.length} 筆 detail.json...`);
    const res = await apiPost("/api/normalize-all/apply", {});
    if (res.tree) { treeData = res.tree; renderTree(); }
    if (currentItem && !isDirty) await selectItem(currentItem.rel_path);
    const errSuffix = (res.errors || []).length ? `（略過 ${res.errors.length} 筆錯誤）` : "";
    toast(`已完成整理 ${res.updated_count || 0} 筆 detail.json，並已自動備份${errSuffix}`);
  } catch (err) { toast(err.message, true); }
  finally { btn.disabled = false; }
});

$("refreshBtn").addEventListener("click", async () => {
  setSidebarMode("tree");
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
$("treeSearch").addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("treeSearch").value) {
    e.preventDefault();
    $("treeSearch").value = "";
    renderTree();
  }
});
if ($("treeSearchClear")) {
  $("treeSearchClear").addEventListener("click", () => {
    $("treeSearch").value = "";
    renderTree();
    $("treeSearch").focus();
  });
}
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

async function openStagedOp(opId, jumpToPalette = false) {
  const op = stagedOps.get(opId);
  if (!op) return;
  commitHistory();
  if (stagedDrafts.has(opId)) {
    const saved = stagedDrafts.get(opId);
    const mdText = saved.md !== undefined ? saved.md : (op._baseMdText ?? null);
    applyLoadedItem({
      rel_path: opId,
      kind: op.kind,
      detail: JSON.parse(JSON.stringify(saved.detail || {})),
      md_text: mdText,
      md_file: op._baseMdFile || (mdText !== null ? "index.md" : null),
      md_name: op._baseMdFile || (mdText !== null ? "index.md" : null),
      images: op._baseImages || [],
      backups: [],
      is_staged_op: true,
    }, null, jumpToPalette);
    return;
  }
  let baseDetail = { title: op.title };
  let baseMdText = op.kind === "article" ? `# ${op.title}\n\n` : null;
  let baseMdFile = op.kind === "article" ? "index.md" : null;
  let baseImages = [];
  if (op.op === "duplicate" && op.rel_path) {
    try {
      const src = await apiGet("/api/item?path=" + encodeURIComponent(op.rel_path)).catch(() => null);
      if (src) {
        if (op.is_next_episode && window.StudioUX && typeof window.StudioUX.buildNextEpisodeDetail === "function") {
          baseDetail = window.StudioUX.buildNextEpisodeDetail(src.detail || {}, op.defaultOrder, op.title);
          op.title = baseDetail.title || op.title;
          baseMdText = `# ${(baseDetail.title || op.title).trim()}\n\n`;
          baseMdFile = src.md_file || "index.md";
          baseImages = [];
        } else {
          baseDetail = { ...(src.detail || {}), title: op.title };
          delete baseDetail.order; // 預設跟隨新資料夾前綴，不寫入 detail.json
          if (op.kind === "article") delete baseDetail.date;
          if (src.md_text !== undefined && src.md_text !== null) {
            baseMdText = src.md_text;
            baseMdFile = src.md_file || "index.md";
          }
          baseImages = Array.isArray(src.images) ? src.images : [];
        }
      }
    } catch {}
  } else if (op.op === "create" && op.payload) {
    baseDetail = { title: op.payload.title || op.title, ...(op.payload.detail || {}) };
    if (op.payload.description && !baseDetail.description) baseDetail.description = op.payload.description;
    if (op.payload.group && !baseDetail.group) baseDetail.group = op.payload.group;
    if (op.payload.order !== undefined && op.payload.order !== "" && op.payload.order !== null && baseDetail.order === undefined) {
      const n = Number(op.payload.order);
      if (Number.isFinite(n)) baseDetail.order = n;
    }
    if (op.payload.md_text !== undefined) baseMdText = op.payload.md_text;
  }
  op._baseMdText = baseMdText;
  op._baseMdFile = baseMdFile;
  op._baseImages = baseImages;
  applyLoadedItem({
    rel_path: opId,
    kind: op.kind,
    detail: baseDetail,
    md_text: baseMdText,
    md_file: baseMdFile,
    md_name: baseMdFile,
    images: baseImages,
    backups: [],
    is_staged_op: true,
  }, null, jumpToPalette);
}

/* ---- Shared Markdown + Azustock Inline Syntax Highlighter & Token Parser ---- */
window.azuHighlightMdText = function azuHighlightMdText(text) {
  const escH = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const hlInline = (line) => {
    let h = escH(line);
    const slots = [];
    const stash = (html) => {
      const id = slots.push(html) - 1;
      return `\u0000S${id}\u0000`;
    };
    // 1. 行內程式碼優先保護，避免內部符號被誤判
    h = h.replace(/`([^`\n]+)`/g, (m) => stash(`<span class="cs-syn-code">${m}</span>`));
    // 2. 主站行內互動語法：金鑰高光、一般高光、機密、無痕偽裝、防雷、注音、標題錨點
    h = h.replace(/(\+\+\[KEY:[^\]\n]+\][^\n]*?\+\+)/gi, (m) => stash(`<span class="cs-syn-key">${m}</span>`));
    h = h.replace(/(\+\+(?:\[[^\]\n]*\])?[^\n]+?\+\+)/g, (m) => stash(`<span class="cs-syn-hl">${m}</span>`));
    h = h.replace(/(!!\[[^\]\n]+\][^\n]*?!!|!![^!\n]+!!)/g, (m) => stash(`<span class="cs-syn-secret">${m}</span>`));
    h = h.replace(/(\?\?\[[^\]\n]+\][^\n]*?\?\?|\?\?[^?\n]+\?\?)/g, (m) => stash(`<span class="cs-syn-stealth">${m}</span>`));
    h = h.replace(/(\|\|[^|\n]+\|\|)/g, (m) => stash(`<span class="cs-syn-spoiler">${m}</span>`));
    h = h.replace(/(\^\^[^^\n]+\^\^)/g, (m) => stash(`<span class="cs-syn-ruby">${m}</span>`));
    h = h.replace(/(\{#[^}\s]+\})/g, (m) => stash(`<span class="cs-syn-anchor">${m}</span>`));
    h = h.replace(/(:svg\[[A-Za-z_][A-Za-z0-9_-]*(?:\|[^\]\n]*)?\]:)/g, (m) => stash(`<span class="cs-syn-svg">${m}</span>`));
    // 3. 常見 Markdown 行內語法與 HTML 標籤
    h = h.replace(/(!?\[[^\]]*\]\([^)]+\))/g, (m) => stash(`<span class="cs-syn-link">${m}</span>`));
    h = h.replace(/(\*\*[^*\n]+\*\*)/g, '<span class="cs-syn-bold">$1</span>');
    h = h.replace(/(~~[^~\n]+~~)/g, '<span class="cs-syn-del">$1</span>');
    h = h.replace(/(&lt;\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^&]*?)?\/?&gt;)/g, '<span class="cs-syn-html">$1</span>');
    return h.replace(/\u0000S(\d+)\u0000/g, (_, idx) => slots[Number(idx)] || "");
  };
  const lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
  let inFence = false;
  return lines.map((line) => {
    if (/^\s*```/.test(line)) { inFence = !inFence; return `<span class="cs-syn-code">${escH(line)}</span>`; }
    if (inFence) return `<span class="cs-syn-code">${escH(line)}</span>`;
    if (/^\s*:::/.test(line)) return `<span class="cs-syn-key">${escH(line)}</span>`;
    if (/^#\s+/.test(line)) return `<span class="cs-syn-h1">${hlInline(line)}</span>`;
    if (/^#{2,6}\s+/.test(line)) return `<span class="cs-syn-h2">${hlInline(line)}</span>`;
    if (/^\s*&gt;\s*/.test(escH(line))) return `<span class="cs-syn-list">${hlInline(line)}</span>`;
    const lm = line.match(/^(\s*(?:\d+\.|[-*+])\s+)(.*)$/);
    if (lm) return `<span class="cs-syn-list">${escH(lm[1])}</span>${hlInline(lm[2])}`;
    return hlInline(line);
  }).join("\n") + "\n";
};

window.azuExtractInlineTokens = function azuExtractInlineTokens(text) {
  const raw = String(text || "").replace(/\r\n/g, "\n");
  const tokens = [];
  const lines = raw.split("\n");
  let inFence = false;
  let lineOffset = 0;
  const re = /`[^`\n]+`|\+\+(?:\[([^\]\n]*)\])?([^\n]+?)\+\+|!!(?:\[([^\]\n]+)\])?([^\n]*?)!!|\?\?(?:\[([^\]\n]+)\])?([^\n]*?)\?\?|\|\|([^|\n]+)\|\||\^\^([^^\n]+)\^\^|\{#([^}\s]+)\}/g;
  for (const line of lines) {
    if (/^\s*```/.test(line)) { inFence = !inFence; lineOffset += line.length + 1; continue; }
    if (!inFence) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(line))) {
        const full = m[0];
        if (full.startsWith("`")) continue;
        const start = lineOffset + m.index;
        const end = start + full.length;
        if (full.startsWith("++")) {
          const tag = (m[1] || "").trim();
          const body = (m[2] || "").trim().slice(0, 14);
          if (/^KEY:/i.test(tag)) {
            tokens.push({ kind: "key", badge: tag, preview: body, start, end });
          } else {
            tokens.push({ kind: "hl", badge: tag ? `高光 ${tag}` : "高光", preview: body, start, end });
          }
        } else if (full.startsWith("!!")) {
          const k = (m[3] || "SECRET").trim();
          tokens.push({ kind: "secret", badge: `機密 ${k}`, preview: (m[4] || "").trim().slice(0, 14), start, end });
        } else if (full.startsWith("??")) {
          const k = (m[5] || "STEALTH").trim();
          tokens.push({ kind: "stealth", badge: `偽裝 ${k}`, preview: (m[6] || "").trim().slice(0, 14), start, end });
        } else if (full.startsWith("||")) {
          tokens.push({ kind: "spoiler", badge: "防雷", preview: (m[7] || "").trim().slice(0, 12), start, end });
        } else if (full.startsWith("^^")) {
          tokens.push({ kind: "ruby", badge: "注音", preview: (m[8] || "").trim().slice(0, 12), start, end });
        } else if (full.startsWith("{#")) {
          tokens.push({ kind: "anchor", badge: `#${m[9]}`, preview: "", start, end });
        }
      }
    }
    lineOffset += line.length + 1;
  }
  return tokens;
};

/* ---- Content Studio Raw Markdown Syntax Highlighter + IDE Shortcuts ---- */
function attachContentStudioMdHighlighter() {
  const ta = $("f_md");
  if (!ta || ta._csMdHl) return;
  const wrap = document.createElement("div");
  wrap.className = "cs-md-hl-wrap";
  const backdrop = document.createElement("div");
  backdrop.className = "cs-md-hl-backdrop";
  backdrop.setAttribute("aria-hidden", "true");
  ta.parentNode.insertBefore(wrap, ta);
  wrap.appendChild(backdrop);
  wrap.appendChild(ta);
  ta.classList.add("cs-md-hl-ta");

  const hlMd = window.azuHighlightMdText;
  const syncStyle = () => {
    const cs = getComputedStyle(ta);
    backdrop.style.padding = cs.padding;
    backdrop.style.fontSize = cs.fontSize;
    backdrop.style.lineHeight = cs.lineHeight;
  };
  const syncScroll = () => { backdrop.scrollTop = ta.scrollTop; backdrop.scrollLeft = ta.scrollLeft; };
  const sync = () => { syncStyle(); backdrop.innerHTML = hlMd(ta.value); syncScroll(); };

  ta.addEventListener("input", sync);
  ta.addEventListener("scroll", syncScroll);
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(() => { syncStyle(); syncScroll(); }).observe(ta);
  }
  ta.addEventListener("keydown", (e) => {
    const s = ta.selectionStart, en = ta.selectionEnd, val = ta.value;
    if (e.key === "Tab") {
      e.preventDefault();
      if (e.shiftKey) {
        const ls = val.lastIndexOf("\n", s - 1) + 1;
        if (val.slice(ls, ls + 2) === "  ") {
          ta.value = val.slice(0, ls) + val.slice(ls + 2);
          ta.selectionStart = Math.max(ls, s - 2); ta.selectionEnd = Math.max(ls, en - 2);
          ta.dispatchEvent(new Event("input", { bubbles: true }));
        }
      } else {
        ta.value = val.slice(0, s) + "  " + val.slice(en);
        ta.selectionStart = ta.selectionEnd = s + 2;
        ta.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && s === en) {
      const ls = val.lastIndexOf("\n", s - 1) + 1;
      const cur = val.slice(ls, s);
      const om = cur.match(/^(\s*)(\d+)\.\s+(.*)$/);
      const bm = !om ? cur.match(/^(\s*[-*+]\s+)(.*)$/) : null;
      if (om || bm) {
        e.preventDefault();
        const body = om ? om[3] : bm[2];
        if (!body.trim()) {
          ta.value = val.slice(0, ls) + val.slice(en);
          ta.selectionStart = ta.selectionEnd = ls;
        } else {
          const pre = om ? `${om[1]}${Number(om[2]) + 1}. ` : bm[1];
          ta.value = val.slice(0, s) + "\n" + pre + val.slice(en);
          ta.selectionStart = ta.selectionEnd = s + 1 + pre.length;
        }
        ta.dispatchEvent(new Event("input", { bubbles: true }));
        return;
      }
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === "b" || e.key === "B")) {
      e.preventDefault();
      const sel = val.slice(s, en) || "粗體";
      ta.value = val.slice(0, s) + "**" + sel + "**" + val.slice(en);
      ta.selectionStart = s + 2; ta.selectionEnd = s + 2 + sel.length;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
      e.preventDefault();
      const ltxt = val.slice(s, en) || "連結文字";
      ta.value = val.slice(0, s) + "[" + ltxt + "](https://)" + val.slice(en);
      ta.selectionStart = s + ltxt.length + 3; ta.selectionEnd = s + ltxt.length + 11;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    if (e.key === "`" && s !== en && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const sel = val.slice(s, en);
      ta.value = val.slice(0, s) + "`" + sel + "`" + val.slice(en);
      ta.selectionStart = s + 1; ta.selectionEnd = en + 1;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  const setVisible = (vis) => {
    wrap.style.display = vis ? "block" : "none";
    ta.style.display = vis ? "block" : "none";
    if (vis) sync();
  };
  ta._csMdHl = { wrap, sync, setVisible };
  setVisible(ta.style.display !== "none");
}
attachContentStudioMdHighlighter();

function renderBackupSelect(backups) {
  const bks = Array.isArray(backups) ? backups : [];
  $("backupSelect").innerHTML = `<option value="">備份 (${bks.length})</option>` +
    bks.map((b) => `<option value="${esc(b.name)}">${esc(b.modified)}</option>`).join("");
  $("restoreBtn").disabled = bks.length === 0;
  if ($("delBackupBtn")) $("delBackupBtn").disabled = bks.length === 0;
}

if (window.azuBindThemeBtn) window.azuBindThemeBtn("uiThemeBtn");
if (window.azuInitUnifiedBackBtn) {
  window.azuInitUnifiedBackBtn("backToHubBtn", {
    isDirty: () => (window.CSState ? window.CSState.hasUnsavedChanges() : (isDirty || stagedDrafts.size > 0 || stagedOps.size > 0)),
  });
}
if (window.azuBindSaveGuard) {
  window.azuBindSaveGuard({
    isDirty: () => _isSaving || (window.CSState ? window.CSState.hasUnsavedChanges() : (isDirty || stagedDrafts.size > 0 || stagedOps.size > 0)),
    isBlocked: () => Boolean(document.querySelector(".azu-diff-backdrop")),
    onSave: () => {
      if (_isSaving || _saveDiffLoading) { toast("正在儲存中，完成後可再次儲存"); return; }
      const sb = $("saveBtn");
      if (sb && !sb.disabled) sb.click();
      else toast("目前沒有未寫入的暫存變更");
    },
  });
}

if ($("delBackupBtn")) {
  $("delBackupBtn").addEventListener("click", async () => {
    const name = $("backupSelect").value;
    if (!currentItem || !name) { toast("請先從下拉選單選擇要移除的備份", true); return; }
    const isWin = /Win/i.test(navigator.platform || navigator.userAgent || "");
    const cfm = isWin
      ? `警告：確定要移除備份「${name}」嗎？\n（將移至 Windows 資源回收筒，可從回收筒還原）`
      : `警告：即將永久刪除備份「${name}」（不會進入資源回收筒且無法復原）！\n確定要刪除嗎？`;
    if (!(await window.azuConfirm(cfm, { danger: true }))) return;
    try {
      const data = await apiPost("/api/delete-backup", { rel_path: currentItem.rel_path, backup_name: name, use_trash: isWin });
      currentItem.backups = data.item.backups || [];
      renderBackupSelect(currentItem.backups);
      toast(data.trashed ? "已將該筆備份移至 Windows 資源回收筒" : "已永久刪除該筆備份");
    } catch (err) { toast(err.message, true); }
  });
}






(function initCustomPickers() {
  if (typeof window.azuEnhanceDateInput === "function") {
    ["f_date", "tagDateInput", "f_pinned_date", "f_hidden_date"].forEach((id) => {
      window.azuEnhanceDateInput(id);
    });
  }
  if (typeof window.azuEnhanceSelect === "function" && $("backupSelect")) {
    window.azuEnhanceSelect($("backupSelect"), { placeholder: "搜尋備份…", minWidth: "150px", maxWidth: "240px" });
  }
  if (typeof window.azuEnhanceColorSelect === "function") {
    window.azuEnhanceColorSelect("f_lock_mode", {
      columns: 1,
      getColor: (v) => (v === "hidden" ? "#a855f7" : (v === "visible" ? "#38bdf8" : "#64748b")),
    });
    window.azuEnhanceColorSelect("sensSelect", {
      columns: 1,
      getColor: (v) => {
        const s = String(v || "").toLowerCase();
        if (/nsfw|r18|18|gore|blood|violence|horror/.test(s)) return "#ef4444";
        if (/spoiler|plot|story/.test(s)) return "#f59e0b";
        if (/flash|epilepsy|strobe|motion/.test(s)) return "#a855f7";
        return "#f59e0b";
      },
    });
  }
})();

/* ---- StudioUX Bridges, Draft Recovery & Sidebar Batch Multi-Select ---- */
let batchSelectMode = false;
const batchSelectedPaths = new Set();

function updateTreeBatchBar() {
  const bar = $("treeBatchBar");
  const cnt = $("treeBatchCount");
  if (bar) bar.style.display = batchSelectMode ? "flex" : "none";
  if (cnt) cnt.textContent = `已選 ${batchSelectedPaths.size} 項`;
  if ($("treeBatchSelectBtn")) $("treeBatchSelectBtn").classList.toggle("primary", batchSelectMode);
}

if ($("treeBatchSelectBtn")) {
  $("treeBatchSelectBtn").addEventListener("click", () => {
    batchSelectMode = !batchSelectMode;
    if (!batchSelectMode) batchSelectedPaths.clear();
    updateTreeBatchBar();
    renderTree();
  });
}
if ($("treeBatchSelectAllBtn")) {
  $("treeBatchSelectAllBtn").addEventListener("click", () => {
    document.querySelectorAll("#treeContainer [data-batch-sel]").forEach((cb) => {
      batchSelectedPaths.add(cb.dataset.batchSel);
      cb.checked = true;
    });
    updateTreeBatchBar();
  });
}
if ($("treeBatchClearBtn")) {
  $("treeBatchClearBtn").addEventListener("click", () => {
    batchSelectedPaths.clear();
    updateTreeBatchBar();
    renderTree();
  });
}
document.addEventListener("click", (e) => {
  const btn = e.target && e.target.closest("[data-fi-svg]");
  if (!btn) return;
  const target = $(btn.dataset.fiSvg);
  if (target && typeof window.openSvgPickerForTarget === "function") {
    window.openSvgPickerForTarget(target);
  }
});

if ($("treeBatchApplyBtn")) {
  $("treeBatchApplyBtn").addEventListener("click", () => {
    if (!batchSelectedPaths.size) { toast("請先勾選至少一篇文章", true); return; }
    const sensTypes = Object.keys((treeData && treeData.sensitive_types) || {});
    const ov = document.createElement("div");
    ov.className = "modal open";
    ov.style.zIndex = "9999";
    ov.innerHTML = `
      <div class="modal-card" style="max-width:520px;width:92vw;">
        <div class="modal-head">
          <h3>批次屬性調整（已選 ${batchSelectedPaths.size} 篇，加入暫存）</h3>
          <button type="button" class="btn small" data-bm-close aria-label="關閉">關閉</button>
        </div>
        <div class="modal-body" style="display:flex;flex-direction:column;gap:12px;">
          <div class="field">
            <label>標籤調整（逗號分隔；前綴 <code>-</code> 代表移除，留空不變）</label>
            <input class="inp" id="bmTagsInp" placeholder="例如：MAIN STORY, -草稿" />
          </div>
          <div class="field">
            <label>所屬群組 (group — 留空不變；輸入 <code>-</code> 清除)</label>
            <input class="inp" id="bmGroupInp" placeholder="例如：main_story 或 -" />
          </div>
          <div class="field">
            <label>隱藏狀態 (hidden)</label>
            <select class="sel" id="bmHiddenSel">
              <option value="">不變更</option>
              <option value="true">設為隱藏 (true)</option>
              <option value="false">取消隱藏</option>
            </select>
          </div>
          <div class="field">
            <label>敏感警告規則 (sensitive)</label>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <select class="sel" id="bmSensMode" style="width:110px;">
                <option value="">不變更</option>
                <option value="add">新增／覆寫</option>
                <option value="del">移除類型</option>
              </select>
              <select class="sel" id="bmSensType" style="flex:1;min-width:120px;">
                ${sensTypes.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join("") || '<option value="MAIN">MAIN</option>'}
              </select>
              <input class="inp" id="bmSensBypass" placeholder="略過金鑰（留空=一律警告）" style="flex:1;min-width:140px;" />
            </div>
          </div>
        </div>
        <div class="modal-foot" style="display:flex;justify-content:flex-end;gap:8px;padding:12px 16px;border-top:1px solid var(--border);">
          <button type="button" class="btn" data-bm-close>取消</button>
          <button type="button" class="btn primary" id="bmConfirmBtn">套用至暫存</button>
        </div>
      </div>`;
    const onBmKey = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); closeBm(); } };
    const closeBm = () => { document.removeEventListener("keydown", onBmKey); ov.remove(); };
    document.addEventListener("keydown", onBmKey);
    ov.querySelectorAll("[data-bm-close]").forEach((b) => b.addEventListener("click", closeBm));
    ov.addEventListener("click", (ev) => { if (ev.target === ov) closeBm(); });
    ov.querySelector("#bmConfirmBtn").addEventListener("click", async () => {
      const tagOps = String(ov.querySelector("#bmTagsInp").value || "").split(",").map((s) => s.trim()).filter(Boolean);
      const grpVal = String(ov.querySelector("#bmGroupInp").value || "").trim();
      const hidVal = ov.querySelector("#bmHiddenSel").value;
      const sensMode = ov.querySelector("#bmSensMode").value;
      const sensType = ov.querySelector("#bmSensType").value;
      const sensBypass = String(ov.querySelector("#bmSensBypass").value || "").trim();
      if (!tagOps.length && !grpVal && !hidVal && !sensMode) { toast("尚未設定任何變更", true); return; }
      const addTags = tagOps.filter((s) => !s.startsWith("-"));
      const rmTags = new Set(tagOps.filter((s) => s.startsWith("-")).map((s) => s.slice(1).trim()).filter(Boolean));
      let stagedCnt = 0;
      for (const relPath of Array.from(batchSelectedPaths)) {
        try {
          let base = stagedDrafts.get(relPath);
          if (!base) {
            const src = await apiGet("/api/item?path=" + encodeURIComponent(relPath));
            if (!src) continue;
            base = {
              rel_path: relPath,
              title: (src.detail && src.detail.title) || relPath.split("/").pop(),
              detail: JSON.parse(JSON.stringify(src.detail || {})),
              md: _normMdForSnapshot(src.md_text),
              origDetail: JSON.parse(JSON.stringify(src.detail || {})),
              origMd: _normMdForSnapshot(src.md_text),
            };
          }
          if (tagOps.length) {
            const curTags = Array.isArray(base.detail.tags) ? base.detail.tags.slice() : [];
            let nextTags = curTags.filter((t) => !rmTags.has(String(t)));
            for (const t of addTags) { if (!nextTags.includes(t)) nextTags.push(t); }
            if (nextTags.length) base.detail.tags = nextTags; else delete base.detail.tags;
          }
          if (grpVal) {
            if (grpVal === "-") delete base.detail.group; else base.detail.group = grpVal;
          }
          if (hidVal === "true") base.detail.hidden = true;
          else if (hidVal === "false") delete base.detail.hidden;
          if (sensMode && sensType) {
            const sm = normalizeSensitiveMap(base.detail.sensitive);
            if (sensMode === "add") sm[sensType] = parseSensitiveBypass(sensBypass);
            else if (sensMode === "del") delete sm[sensType];
            assignSensitiveMap(base.detail, sm);
          }
          stagedDrafts.set(relPath, base);
          if (currentItem && currentItem.rel_path === relPath) {
            draftDetail = JSON.parse(JSON.stringify(base.detail));
            populateEditor();
          }
          stagedCnt++;
        } catch (err) { toast(`處理 ${relPath} 失敗：${err.message}`, true); }
      }
      closeBm();
      updateStageButtons();
      renderTree();
      toast(`已將 ${stagedCnt} 篇文章的批次調整加入暫存（請按儲存檢視 Diff 套用）`);
    });
    document.body.appendChild(ov);
    const firstInp = ov.querySelector("#bmTagsInp");
    if (firstInp) firstInp.focus();
  });
}

if ($("draftRestoreBtn")) {
  $("draftRestoreBtn").addEventListener("click", () => {
    const rel = $("draftRecoveryBanner") && $("draftRecoveryBanner").dataset.relPath;
    if (!rel || !currentItem || currentItem.rel_path !== rel) return;
    const saved = readLocalDraft(rel);
    if (saved) {
      draftDetail = JSON.parse(JSON.stringify(saved.detail || {}));
      draftMd = _normMdForSnapshot(saved.md);
      populateEditor();
      markChanged(-1, "已還原本機草稿");
      toast("已還原本機未儲存草稿");
    }
    $("draftRecoveryBanner").style.display = "none";
  });
}
if ($("draftDismissBtn")) {
  $("draftDismissBtn").addEventListener("click", () => {
    const rel = $("draftRecoveryBanner") && $("draftRecoveryBanner").dataset.relPath;
    if (rel) clearLocalDraft(rel);
    $("draftRecoveryBanner").style.display = "none";
    toast("已清除該篇本機草稿");
  });
}

window.csToast = toast;
window.csGetDraftMd = () => String(draftMd || "");
window.csApplyDraftMd = (nextMd, label) => {
  draftMd = String(nextMd || "");
  if ($("f_md")) $("f_md").value = draftMd;
  if (mdEditorMode === "blocks") renderVisualBlocks();
  markChanged(-1, label || "已更新文章內容");
};
window.azuSpliceTextareaKeepScroll = function azuSpliceTextareaKeepScroll(el, snippet, { focus = true, before = null, replaceStart = null, replaceEnd = null, caretStart = null, caretEnd = null } = {}) {
  if (!el || typeof el.value !== "string") return false;
  const mainCol = document.querySelector(".col-main");
  const prevMainScroll = mainCol ? mainCol.scrollTop : 0;
  const prevTaScroll = el.scrollTop || 0;
  const s = typeof replaceStart === "number" ? replaceStart : (el.selectionStart ?? el.value.length);
  const e = typeof replaceEnd === "number" ? replaceEnd : (el.selectionEnd ?? s);
  const cs = typeof caretStart === "number" ? caretStart : (s + snippet.length);
  const ce = typeof caretEnd === "number" ? caretEnd : cs;
  if (typeof before === "function") before();
  el.value = el.value.slice(0, s) + snippet + el.value.slice(e);
  try { el.setSelectionRange(cs, ce); } catch {}
  el.dispatchEvent(new Event("input", { bubbles: true }));
  if (focus) { try { el.focus({ preventScroll: true }); } catch { el.focus(); } }
  el.scrollTop = prevTaScroll;
  if (mainCol) mainCol.scrollTop = prevMainScroll;
  requestAnimationFrame(() => {
    el.scrollTop = prevTaScroll;
    if (mainCol) mainCol.scrollTop = prevMainScroll;
  });
  return true;
};
window.csRevealMdRange = (start, end) => {
  setEditorTab("content");
  if (mdEditorMode !== "raw" && $("modeRawBtn")) $("modeRawBtn").click();
  const ta = $("f_md");
  if (!ta) return;
  try { ta.focus({ preventScroll: true }); } catch { ta.focus(); }
  ta.setSelectionRange(start, end);
  const linesBefore = ta.value.slice(0, start).split(/\r?\n/).length - 1;
  ta.scrollTop = Math.max(0, linesBefore * 21 - ta.clientHeight / 3);
};
window.csSetEditorTab = setEditorTab;
window.csJumpToHeading = (headingIdx, lineIdx) => {
  setEditorTab("content");
  if (mdEditorMode === "raw" && $("f_md")) {
    const ta = $("f_md");
    const lines = ta.value.split(/\r?\n/);
    let pos = 0;
    for (let i = 0; i < Math.min(lineIdx, lines.length); i++) pos += lines[i].length + 1;
    try { ta.focus({ preventScroll: true }); } catch { ta.focus(); }
    ta.setSelectionRange(pos, pos + (lines[lineIdx] || "").length);
    ta.scrollTop = Math.max(0, lineIdx * 21 - 60);
  } else {
    $("mdSection").classList.remove("collapsed");
    const targetLine = (String(draftMd || "").split(/\r?\n/)[lineIdx] || "").trim();
    const needle = targetLine.replace(/^#+\s*/, "").trim();
    let matchIdx = -1;
    if (needle && Array.isArray(parsedBlocks)) {
      matchIdx = parsedBlocks.findIndex((b) => {
        const hay = String(b.text || b.body || b.title || "");
        return hay.includes(targetLine) || hay.includes(needle);
      });
    }
    if (matchIdx >= 0 && typeof selectVisualBlock === "function") {
      selectVisualBlock(matchIdx, true, false, false, true);
    }
  }
  const frame = $("previewFrame");
  if (frame && frame.contentWindow) {
    frame.contentWindow.postMessage({ type: "scroll-to-heading", headingIdx }, window.location.origin);
  }
};

/* ---- Register Core State into window.CSState Facade ---- */
if (window.CSState && typeof window.CSState.register === "function") {
  window.CSState.register("treeData", () => treeData, (v) => { treeData = v; });
  window.CSState.register("currentItem", () => currentItem, (v) => { currentItem = v; });
  window.CSState.register("draftDetail", () => draftDetail, (v) => { draftDetail = v; });
  window.CSState.register("draftMd", () => draftMd, (v) => { draftMd = v; });
  window.CSState.register("isDirty", () => isDirty, (v) => { isDirty = Boolean(v); });
  window.CSState.register("stagedDrafts", () => stagedDrafts);
  window.CSState.register("stagedOps", () => stagedOps);
  window.CSState.register("stagedMedia", () => (typeof stagedMedia !== "undefined" ? stagedMedia : null));
}
