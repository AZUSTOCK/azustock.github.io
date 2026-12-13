(function () {
  if (window.AzuDiffUI && window.AzuSaveGuard) return;

  function esc(s) {
    if (typeof window.azuEsc === "function") return window.azuEsc(s);
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function ensureStyles() {
    if (document.getElementById("azu-diff-ui-style")) return;
    const style = document.createElement("style");
    style.id = "azu-diff-ui-style";
    style.textContent = `
      .azu-diff-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin: 8px 0; }
      .azu-diff-tab { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 7px; border: 1px solid rgba(148,163,184,.28); background: rgba(15,23,42,.55); color: #cbd5e1; font: 600 12px/1.3 ui-monospace, Consolas, monospace; cursor: pointer; }
      .azu-diff-tab.active { border-color: #38bdf8; background: rgba(56,189,248,.14); color: #e0f2fe; }
      .azu-diff-stat-add { color: #34d399; font-weight: 700; }
      .azu-diff-stat-del { color: #f87171; font-weight: 700; }
      .azu-diff-badge { display: inline-block; font-size: 10.5px; font-weight: 700; padding: 1px 6px; border-radius: 999px; border: 1px solid rgba(148,163,184,.3); }
      .azu-diff-badge.added, .azu-diff-badge.new { color: #34d399; border-color: rgba(52,211,153,.4); background: rgba(16,185,129,.12); }
      .azu-diff-badge.modified, .azu-diff-badge.upd { color: #fbbf24; border-color: rgba(251,191,36,.45); background: rgba(245,158,11,.12); }
      .azu-diff-badge.deleted, .azu-diff-badge.err { color: #f87171; border-color: rgba(248,113,113,.45); background: rgba(239,68,68,.12); }
      .azu-diff-pre { margin: 6px 0 0; padding: 10px 12px; border-radius: 8px; border: 1px solid rgba(148,163,184,.22); background: #020617; color: #cbd5e1; font: 12px/1.6 ui-monospace, Consolas, monospace; overflow: auto; max-height: 360px; white-space: pre; }
      .azu-diff-line { display: block; padding: 0 4px; border-radius: 3px; }
      .azu-diff-add { color: #34d399; background: rgba(16,185,129,.12); }
      .azu-diff-del { color: #f87171; background: rgba(239,68,68,.12); }
      .azu-diff-hdr { color: #38bdf8; font-weight: 700; }
      .azu-diff-empty { padding: 12px; border-radius: 8px; border: 1px dashed rgba(148,163,184,.28); color: #94a3b8; font-size: 12.5px; text-align: center; }
      .azu-diff-preview-box { margin-bottom: 10px; padding: 10px 12px; border-radius: 8px; border: 1px solid rgba(56,189,248,.3); background: rgba(56,189,248,.06); font-size: 12.5px; }
      .azu-diff-backdrop { position: fixed; inset: 0; background: rgba(2,6,23,.76); z-index: 9990; display: flex; align-items: center; justify-content: center; padding: 18px; }
      .azu-diff-dialog { width: min(860px, 95vw); max-height: 88vh; display: flex; flex-direction: column; background: #0f172a; color: #e2e8f0; border: 1px solid rgba(148,163,184,.3); border-radius: 12px; box-shadow: 0 20px 50px rgba(0,0,0,.55); overflow: hidden; }
      .azu-diff-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; border-bottom: 1px solid rgba(148,163,184,.2); }
      .azu-diff-head h3 { margin: 0; font-size: 15px; }
      .azu-diff-sub { font-size: 12px; color: #94a3b8; margin-top: 2px; }
      .azu-diff-body { padding: 12px 16px; overflow: auto; flex: 1; }
      .azu-diff-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 16px; border-top: 1px solid rgba(148,163,184,.2); }
      .azu-diff-tab { transition: border-color .15s ease, background .15s ease, color .15s ease; }
      .azu-diff-tab:hover { border-color: #38bdf8; color: #f8fafc; background: rgba(56,189,248,.1); }
      .azu-diff-dialog .azu-diff-btn { padding: 6px 13px; border-radius: 7px; border: 1px solid rgba(148,163,184,.35) !important; background: #1e293b !important; color: #f1f5f9 !important; font: 600 12.5px/1.3 system-ui, sans-serif; cursor: pointer; transition: background .15s ease, border-color .15s ease, filter .15s ease; }
      .azu-diff-dialog .azu-diff-btn:hover:not(:disabled) { border-color: #38bdf8 !important; background: #263449 !important; }
      .azu-diff-dialog .azu-diff-btn.primary { background: #38bdf8 !important; color: #020617 !important; border-color: #38bdf8 !important; }
      .azu-diff-dialog .azu-diff-btn.primary:hover:not(:disabled) { background: #7dd3fc !important; border-color: #7dd3fc !important; }
      .azu-diff-dialog .azu-diff-btn:disabled { opacity: .55; cursor: not-allowed; }
      :root[data-theme="light"] .azu-diff-dialog { background: #ffffff; color: #0f172a; border-color: rgba(15,23,42,.18); }
      :root[data-theme="light"] .azu-diff-pre { background: #f8fafc; color: #0f172a; border-color: rgba(15,23,42,.15); }
      :root[data-theme="light"] .azu-diff-add { color: #047857; background: rgba(16,185,129,.12); }
      :root[data-theme="light"] .azu-diff-del { color: #b91c1c; background: rgba(239,68,68,.12); }
      :root[data-theme="light"] .azu-diff-hdr { color: #0369a1; }
      :root[data-theme="light"] .azu-diff-tab { background: #f1f5f9; color: #334155; }
      :root[data-theme="light"] .azu-diff-tab.active { background: #e0f2fe; color: #0369a1; border-color: #0284c7; }
      :root[data-theme="light"] .azu-diff-dialog .azu-diff-btn { background: #f1f5f9 !important; color: #0f172a !important; border-color: rgba(15,23,42,.2) !important; }
      :root[data-theme="light"] .azu-diff-dialog .azu-diff-btn:hover:not(:disabled) { background: #e2e8f0 !important; border-color: #0284c7 !important; }
      :root[data-theme="light"] .azu-diff-dialog .azu-diff-btn.primary { background: #0284c7 !important; color: #ffffff !important; border-color: #0284c7 !important; }
      :root[data-theme="light"] .azu-diff-dialog .azu-diff-btn.primary:hover:not(:disabled) { background: #0369a1 !important; border-color: #0369a1 !important; }
      .azu-diff-dialog.azu-diff-modal { width: min(1120px, 95vw); height: 86vh; max-height: 88vh; background: var(--panel, #0f172a); color: var(--text, #e2e8f0); border-color: var(--border, rgba(148,163,184,.3)); }
      .azu-diff-dialog.azu-diff-modal .azu-diff-head { flex-wrap: wrap; flex-shrink: 0; background: var(--panel, #0f172a); }
      .azu-diff-dialog.azu-diff-modal .azu-diff-foot { justify-content: space-between; align-items: center; flex-shrink: 0; background: var(--panel, #0f172a); }
      .azu-diff-foot-info { font-size: 12px; color: var(--muted, #94a3b8); }
      .azu-diff-rev-split { display: flex; flex: 1; min-height: 0; overflow: hidden; }
      .azu-diff-rev-list { width: 300px; flex-shrink: 0; min-height: 0; border-right: 1px solid var(--border, #263248); overflow-y: auto; overscroll-behavior: contain; padding: 10px; display: flex; flex-direction: column; gap: 8px; background: rgba(2,6,23,.28); scrollbar-width: thin; scrollbar-color: rgba(148,163,184,.4) transparent; }
      .azu-diff-rev-pane { flex: 1; min-width: 0; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 14px 16px; scrollbar-width: thin; scrollbar-color: rgba(148,163,184,.4) transparent; }
      .azu-diff-rev-list::-webkit-scrollbar, .azu-diff-rev-pane::-webkit-scrollbar { width: 8px; height: 8px; }
      .azu-diff-rev-list::-webkit-scrollbar-track, .azu-diff-rev-pane::-webkit-scrollbar-track { background: transparent; }
      .azu-diff-rev-list::-webkit-scrollbar-thumb, .azu-diff-rev-pane::-webkit-scrollbar-thumb { background: rgba(148,163,184,.35); border-radius: 999px; }
      .azu-diff-rev-list::-webkit-scrollbar-thumb:hover, .azu-diff-rev-pane::-webkit-scrollbar-thumb:hover { background: rgba(148,163,184,.6); }
      .azu-diff-rev-item { flex-shrink: 0; padding: 8px 10px; border-radius: 8px; cursor: pointer; border: 1px solid var(--border, #263248); background: var(--panel, #0f172a); display: flex; flex-direction: column; gap: 5px; transition: border-color .15s ease, background .15s ease; }
      .azu-diff-rev-item:hover { border-color: rgba(56,189,248,.6); }
      .azu-diff-rev-item.is-selected { border-color: var(--accent, #38bdf8); background: rgba(56,189,248,.12); }
      .azu-diff-rev-sec { margin-bottom: 16px; border: 1px solid var(--border, #263248); border-radius: 10px; overflow: hidden; background: rgba(15,23,42,.55); }
      .azu-diff-rev-sec-hdr { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--border, #263248); background: rgba(2,6,23,.55); position: sticky; top: 0; z-index: 2; }
      .azu-diff-dialog .azu-diff-btn.is-accept { border-color: rgba(34,197,94,.55) !important; color: #4ade80 !important; background: rgba(34,197,94,.12) !important; }
      .azu-diff-dialog .azu-diff-btn.is-keep { border-color: rgba(245,158,11,.55) !important; color: #fbbf24 !important; background: rgba(245,158,11,.12) !important; }
      :root[data-theme="light"] .azu-diff-rev-list { background: #f8fafc; border-right-color: rgba(15,23,42,.12); scrollbar-color: rgba(15,23,42,.25) transparent; }
      :root[data-theme="light"] .azu-diff-rev-pane { scrollbar-color: rgba(15,23,42,.25) transparent; }
      :root[data-theme="light"] .azu-diff-rev-item { background: #ffffff; border-color: rgba(15,23,42,.15); }
      :root[data-theme="light"] .azu-diff-rev-item.is-selected { background: #e0f2fe; border-color: #0284c7; }
      :root[data-theme="light"] .azu-diff-rev-sec { background: #ffffff; border-color: rgba(15,23,42,.15); }
      :root[data-theme="light"] .azu-diff-rev-sec-hdr { background: #f1f5f9; border-bottom-color: rgba(15,23,42,.12); }
      :root[data-theme="light"] .azu-diff-dialog .azu-diff-btn.is-accept { border-color: rgba(5,150,105,.45) !important; color: #047857 !important; background: rgba(16,185,129,.12) !important; }
      :root[data-theme="light"] .azu-diff-dialog .azu-diff-btn.is-keep { border-color: rgba(217,119,6,.45) !important; color: #b45309 !important; background: rgba(245,158,11,.12) !important; }
      :root[data-theme="light"] .azu-diff-dialog.azu-diff-modal,
      :root[data-theme="light"] .azu-diff-dialog.azu-diff-modal .azu-diff-head,
      :root[data-theme="light"] .azu-diff-dialog.azu-diff-modal .azu-diff-foot { background: #ffffff; color: #0f172a; border-color: rgba(15,23,42,.15); }
      :root[data-theme="light"] .azu-diff-badge.added, :root[data-theme="light"] .azu-diff-badge.new { color: #047857; border-color: rgba(5,150,105,.35); background: rgba(16,185,129,.1); }
      :root[data-theme="light"] .azu-diff-badge.modified, :root[data-theme="light"] .azu-diff-badge.upd { color: #b45309; border-color: rgba(217,119,6,.35); background: rgba(245,158,11,.1); }
      :root[data-theme="light"] .azu-diff-badge.deleted, :root[data-theme="light"] .azu-diff-badge.err { color: #b91c1c; border-color: rgba(220,38,38,.35); background: rgba(239,68,68,.1); }
    `;
    document.head.appendChild(style);
  }

  function normText(s) {
    return String(s ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  }

  function buildLocalDiff(oldText, newText, relPath, contextLines = 3) {
    const oldExists = oldText !== null && oldText !== undefined;
    const newExists = newText !== null && newText !== undefined;
    const aNorm = oldExists ? normText(oldText) : "";
    const bNorm = newExists ? normText(newText) : "";
    if (oldExists && newExists && aNorm === bNorm) {
      return { rel_path: relPath, status: "unchanged", has_changes: false, added: 0, removed: 0, diff_text: "" };
    }
    const status = !oldExists && newExists ? "added" : (oldExists && !newExists ? "deleted" : "modified");
    const a = oldExists ? (aNorm === "" ? [] : aNorm.split("\n")) : [];
    const b = newExists ? (bNorm === "" ? [] : bNorm.split("\n")) : [];

    // Fast LCS for reasonable file sizes; fallback block diff for huge files
    const ops = [];
    if (a.length * b.length <= 250000) {
      const m = a.length, n = b.length;
      const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
      for (let i = m - 1; i >= 0; i--) {
        for (let j = n - 1; j >= 0; j--) {
          dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
      let i = 0, j = 0;
      while (i < m && j < n) {
        if (a[i] === b[j]) { ops.push([" ", a[i], i + 1, j + 1]); i++; j++; }
        else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push(["-", a[i], i + 1, j + 1]); i++; }
        else { ops.push(["+", b[j], i + 1, j + 1]); j++; }
      }
      while (i < m) { ops.push(["-", a[i], i + 1, j + 1]); i++; }
      while (j < n) { ops.push(["+", b[j], i + 1, j + 1]); j++; }
    } else {
      a.forEach((ln, idx) => ops.push(["-", ln, idx + 1, 1]));
      b.forEach((ln, idx) => ops.push(["+", ln, 1, idx + 1]));
    }

    let added = 0, removed = 0;
    const changedIdx = [];
    ops.forEach((op, idx) => {
      if (op[0] === "+") { added++; changedIdx.push(idx); }
      else if (op[0] === "-") { removed++; changedIdx.push(idx); }
    });

    const out = [
      `--- ${oldExists ? "a/" + relPath : "/dev/null"}`,
      `+++ ${newExists ? "b/" + relPath : "/dev/null"}`,
    ];
    if (changedIdx.length) {
      const ranges = [];
      for (const idx of changedIdx) {
        const s = Math.max(0, idx - contextLines);
        const e = Math.min(ops.length - 1, idx + contextLines);
        if (ranges.length && s <= ranges[ranges.length - 1][1] + 1) {
          ranges[ranges.length - 1][1] = Math.max(ranges[ranges.length - 1][1], e);
        } else {
          ranges.push([s, e]);
        }
      }
      for (const [s, e] of ranges) {
        const slice = ops.slice(s, e + 1);
        const aStart = slice[0][2];
        const bStart = slice[0][3];
        const aCount = slice.filter((x) => x[0] !== "+").length;
        const bCount = slice.filter((x) => x[0] !== "-").length;
        out.push(`@@ -${aStart},${aCount} +${bStart},${bCount} @@`);
        for (const [tag, text] of slice) out.push(`${tag}${text}`);
      }
    }

    return {
      rel_path: relPath,
      status,
      has_changes: true,
      added,
      removed,
      diff_text: out.join("\n"),
    };
  }

  function tx(s) { return (typeof window.azuTranslateText === 'function' && s) ? window.azuTranslateText(s) : s; }

  function uiStr(key, fallback) {
    return window.azuUiString(key, fallback);
  }

  function renderDiffHtml(diffText) {
    if (!diffText || !diffText.trim()) {
      return `<div class="azu-diff-empty">${esc(uiStr('diffNoChanges', '(Identical to disk; no changes)'))}</div>`;
    }
    const lines = String(diffText).replace(/\r\n/g, "\n").split("\n");
    const html = lines.map((line) => {
      let cls = "azu-diff-line";
      if (line.startsWith("+") && !line.startsWith("+++")) cls += " azu-diff-add";
      else if (line.startsWith("-") && !line.startsWith("---")) cls += " azu-diff-del";
      else if (line.startsWith("@@") || line.startsWith("---") || line.startsWith("+++")) cls += " azu-diff-hdr";
      return `<span class="${cls}">${esc(line)}</span>`;
    }).join("");
    return `<pre translate="no" class="azu-diff-pre">${html}</pre>`;
  }

  const STATUS_LABELS = { added: "Added", modified: "Modified", deleted: "Deleted", unchanged: "Unchanged" };

  function renderFileDiffs(container, fileDiffs, opts = {}) {
    ensureStyles();
    if (!container) return;
    const list = (fileDiffs || []).filter((f) => f && f.has_changes !== false);
    if (!list.length) {
      container.innerHTML = `<div class="azu-diff-empty">${esc(opts.emptyText || uiStr("diffEmpty", "No differences found."))}</div>`;
      return;
    }
    let activeIdx = 0;
    const render = () => {
      const cur = list[activeIdx] || list[0];
      const tabsHtml = list.map((f, idx) => {
        const st = f.status || "modified";
        const label = f.rel_path || f.path || "file";
        return `<button type="button" class="azu-diff-tab${idx === activeIdx ? " active" : ""}" data-azu-diff-idx="${idx}">` +
          `<span class="azu-diff-badge ${esc(st)}">${esc(uiStr("status_" + st, STATUS_LABELS[st] || st))}</span>` +
          `<span>${esc(label)}</span>` +
          `<span class="azu-diff-stat-add">+${Number(f.added || 0)}</span>` +
          `<span class="azu-diff-stat-del">-${Number(f.removed || 0)}</span>` +
          `</button>`;
      }).join("");
      const curDiffText = (cur.diff_text !== undefined && cur.diff_text !== null) ? cur.diff_text : (cur.diff || "");
      container.innerHTML = `<div class="azu-diff-tabs">${tabsHtml}</div>${renderDiffHtml(curDiffText)}`;
      container.querySelectorAll("[data-azu-diff-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeIdx = Number(btn.dataset.azuDiffIdx);
          render();
        });
      });
    };
    render();
  }

  function openDiffModal(opts = {}) {
    ensureStyles();
    const existing = document.getElementById("azu-diff-modal-backdrop");
    if (existing) existing.remove();
    const backdrop = document.createElement("div");
    backdrop.id = "azu-diff-modal-backdrop";
    backdrop.className = "azu-diff-backdrop";
    const confirmBtnHtml = typeof opts.onConfirm === "function"
      ? `<button type="button" class="azu-diff-btn primary" id="azuDiffConfirmBtn">${esc(opts.confirmLabel || uiStr("confirmSave", "Confirm Save"))}</button>`
      : "";
    const previewBoxHtml = opts.previewHtml
      ? `<div class="azu-diff-preview-box">${opts.previewHtml}</div>`
      : "";
    backdrop.innerHTML = `
      <div class="azu-diff-dialog" role="dialog" aria-modal="true">
        <div class="azu-diff-head">
          <div>
            <h3>${esc(opts.title || uiStr("diffTitle", "Diff Preview"))}</h3>
            ${opts.subtitle ? `<div class="azu-diff-sub">${esc(opts.subtitle)}</div>` : ""}
          </div>
          <button type="button" class="azu-diff-btn" id="azuDiffCloseBtn">${esc(uiStr("close", "Close"))}</button>
        </div>
        <div class="azu-diff-body">
          ${previewBoxHtml}
          <div id="azuDiffMount"></div>
        </div>
        <div class="azu-diff-foot">
          <button type="button" class="azu-diff-btn" id="azuDiffCancelBtn">${esc(uiStr("cancelKeepStaged", "Cancel (Keep Staged)"))}</button>
          ${confirmBtnHtml}
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);
    window.azuApplyI18n(backdrop);
    renderFileDiffs(backdrop.querySelector("#azuDiffMount"), opts.files || [], { emptyText: opts.emptyText });
    const close = () => {
      document.removeEventListener("keydown", onEsc);
      backdrop.remove();
    };
    const onEsc = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onEsc);
    backdrop.querySelector("#azuDiffCloseBtn").addEventListener("click", close);
    backdrop.querySelector("#azuDiffCancelBtn").addEventListener("click", close);
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) close(); });
    const confirmBtn = backdrop.querySelector("#azuDiffConfirmBtn");
    if (confirmBtn && typeof opts.onConfirm === "function") {
      confirmBtn.addEventListener("click", async () => {
        confirmBtn.disabled = true;
        try {
          await opts.onConfirm();
        } catch (err) {
          if (window.azuToast) window.azuToast((err && err.message) || "Action failed", true);
        } finally {
          close();
        }
      });
    }
  }

  /* ── AzuSaveGuard: Unified Draft / True-Dirty Tracker / Ctrl+S Diff-Gated Save ── */
  function createTracker(opts = {}) {
    const getSnapshot = typeof opts.getSnapshot === "function" ? opts.getSnapshot : () => "";
    const onDirtyChange = typeof opts.onDirtyChange === "function" ? opts.onDirtyChange : () => {};
    let cleanSnap = String(getSnapshot() ?? "");
    let lastDirty = false;
    return {
      markClean(explicitSnap) {
        cleanSnap = explicitSnap !== undefined ? String(explicitSnap ?? "") : String(getSnapshot() ?? "");
        lastDirty = false;
        onDirtyChange(false);
        return false;
      },
      sync() {
        const cur = String(getSnapshot() ?? "");
        const dirty = cur !== cleanSnap;
        lastDirty = dirty;
        onDirtyChange(dirty);
        return dirty;
      },
      isDirty() {
        return String(getSnapshot() ?? "") !== cleanSnap;
      },
      getCleanSnapshot() {
        return cleanSnap;
      },
      get lastDirty() {
        return lastDirty;
      },
    };
  }

  function bindCtrlS(handler) {
    if (typeof handler !== "function") return () => {};
    const listener = (e) => {
      const composing = typeof window.azuIsComposing === "function" ? window.azuIsComposing(e) : Boolean(e && (e.isComposing || e.keyCode === 229));
      if (!composing && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && String(e.key || "").toLowerCase() === "s") {
        e.preventDefault();
        handler(e);
      }
    };
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }

  async function confirmAndSave(opts = {}) {
    let rawFiles = [];
    if (typeof opts.getFiles === "function") {
      rawFiles = (await opts.getFiles()) || [];
    } else if (Array.isArray(opts.files)) {
      rawFiles = opts.files;
    }
    const diffs = rawFiles.map((f) => {
      if (f && typeof f.diff_text === "string" && typeof f.has_changes === "boolean") return f;
      return buildLocalDiff(f.old_text, f.new_text, f.rel_path || "file");
    }).filter((d) => d && d.has_changes);

    if (!diffs.length) {
      const msg = tx(opts.emptyMessage) || uiStr("nothingToSave", "No changes compared to disk; nothing to save.");
      if (typeof opts.onEmpty === "function") opts.onEmpty(msg);
      else if (window.azuToast) window.azuToast(msg);
      return false;
    }

    const addedTotal = diffs.reduce((s, d) => s + Number(d.added || 0), 0);
    const removedTotal = diffs.reduce((s, d) => s + Number(d.removed || 0), 0);
    const subtitle = opts.subtitle || uiStr("diffSubtitle", "{count} file(s) changed (+{added} / -{removed}); cancel to keep staged changes")
      .replace("{count}", diffs.length).replace("{added}", addedTotal).replace("{removed}", removedTotal);

    openDiffModal({
      title: opts.title || uiStr("saveDiffTitle", "Review Changes Before Saving"),
      subtitle,
      files: diffs,
      previewHtml: opts.previewHtml || "",
      confirmLabel: opts.confirmLabel || uiStr("confirmSave", "Confirm Save"),
      onConfirm: opts.onConfirm,
    });
    return true;
  }



  function simpleMarkdownToHtml(md) {
    if (typeof window.azuRenderMarkdown === 'function') {
      try {
        const res = window.azuRenderMarkdown(String(md || ''));
        if (typeof res === 'string') return res;
        if (res && typeof res.html === 'string') return res.html;
      } catch (e) {}
    }
    const lines = normText(md).split('\n');
    const out = [];
    let inCode = false, inUl = false;
    const inline = (s) => esc(s)
      .replace(/`([^`]+)`/g, '<code style="background:rgba(148,163,184,0.18);padding:1px 5px;border-radius:4px;">$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:var(--accent,#38bdf8);">$1</a>');
    const closeUl = () => { if (inUl) { out.push('</ul>'); inUl = false; } };
    for (const line of lines) {
      if (line.trim().startsWith('```')) {
        closeUl();
        if (!inCode) { out.push('<pre style="background:#0b1120;padding:10px;border-radius:6px;overflow:auto;font-size:12px;"><code>'); inCode = true; }
        else { out.push('</code></pre>'); inCode = false; }
        continue;
      }
      if (inCode) { out.push(esc(line) + '\n'); continue; }
      const t = line.trim();
      if (!t) { closeUl(); continue; }
      const hm = t.match(/^(#{1,4})\s+(.*)$/);
      if (hm) { closeUl(); const lvl = hm[1].length; out.push(`<h${lvl} style="margin:10px 0 6px;">${inline(hm[2])}</h${lvl}>`); continue; }
      if (t.startsWith('> ')) { closeUl(); out.push(`<blockquote style="margin:6px 0;padding:6px 10px;border-left:3px solid var(--accent,#38bdf8);background:rgba(56,189,248,0.08);">${inline(t.slice(2))}</blockquote>`); continue; }
      if (/^[-*]\s+/.test(t)) {
        if (!inUl) { out.push('<ul style="margin:6px 0;padding-left:20px;">'); inUl = true; }
        out.push(`<li>${inline(t.replace(/^[-*]\s+/, ''))}</li>`);
        continue;
      }
      closeUl();
      out.push(`<p style="margin:6px 0;line-height:1.6;">${inline(t)}</p>`);
    }
    closeUl();
    if (inCode) out.push('</code></pre>');
    return out.join('');
  }

  function highlightColorSwatches(text) {
    return esc(text).replace(/(#[0-9a-fA-F]{3,8}\b|rgba?\([^)]+\)|hsla?\([^)]+\))/g, (m) =>
      `<span style="display:inline-flex;align-items:center;gap:4px;"><span style="display:inline-block;width:11px;height:11px;border-radius:3px;border:1px solid rgba(255,255,255,0.35);background:${m};vertical-align:middle;"></span><span>${m}</span></span>`
    );
  }

  function extractBeforeAfterFromDiff(diffText) {
    const before = [], after = [];
    for (const line of normText(diffText).split('\n')) {
      if (line.startsWith('--- ') || line.startsWith('+++ ') || line.startsWith('@@')) continue;
      if (line.startsWith('-')) before.push(line.slice(1));
      else if (line.startsWith('+')) after.push(line.slice(1));
      else if (line.startsWith(' ')) { before.push(line.slice(1)); after.push(line.slice(1)); }
    }
    return { beforeText: before.join('\n'), afterText: after.join('\n') };
  }

  function detectPreviewFormat(item) {
    if (item && item.previewType) return String(item.previewType).toLowerCase();
    const p = String((item && (item.relPath || item.title)) || '').toLowerCase();
    if (p.endsWith('.md') || p.endsWith('.markdown')) return 'markdown';
    if (p.endsWith('.html') || p.endsWith('.htm')) return 'html';
    if (p.endsWith('.svg')) return 'svg';
    if (p.endsWith('.css')) return 'css';
    if (p.endsWith('.json')) return 'json';
    return 'text';
  }

  function renderRichPreview(item) {
    const fmt = detectPreviewFormat(item);
    let beforeText = item.beforeText;
    let afterText = item.afterText;
    if (beforeText === undefined && afterText === undefined && Array.isArray(item.fileDiffs) && item.fileDiffs.length) {
      const ext = extractBeforeAfterFromDiff(item.fileDiffs[0].diff || '');
      beforeText = ext.beforeText;
      afterText = ext.afterText;
    }
    beforeText = String(beforeText ?? '');
    afterText = String(afterText ?? '');

    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:12px;height:100%;min-height:360px;';

    const makeCol = (label, isAfter, contentNode) => {
      const col = document.createElement('div');
      col.style.cssText = 'display:flex;flex-direction:column;border:1px solid var(--border,#263248);border-radius:10px;overflow:hidden;background:var(--panel,#0f172a);min-width:0;';
      const hd = document.createElement('div');
      hd.style.cssText = `padding:7px 12px;font-size:12px;font-weight:700;border-bottom:1px solid var(--border,#263248);background:${isAfter ? 'rgba(34,197,94,0.12)' : 'rgba(148,163,184,0.08)'};color:${isAfter ? '#86efac' : 'var(--muted,#94a3b8)'};`;
      hd.textContent = label;
      const body = document.createElement('div');
      body.style.cssText = 'flex:1;min-height:0;overflow:auto;padding:12px;font-size:13px;color:var(--text,#e2e8f0);';
      if (typeof contentNode === 'string') body.innerHTML = contentNode;
      else if (contentNode instanceof Node) body.appendChild(contentNode);
      col.appendChild(hd);
      col.appendChild(body);
      return col;
    };

    if (fmt === 'html') {
      const mkFrame = (src) => {
        const fr = document.createElement('iframe');
        fr.setAttribute('sandbox', '');
        fr.style.cssText = 'width:100%;height:100%;min-height:420px;border:0;background:#ffffff;border-radius:6px;';
        fr.srcdoc = src || '<p style="font-family:sans-serif;color:#64748b;padding:16px;">(Empty)</p>';
        return fr;
      };
      wrap.appendChild(makeCol(tx('Before (Original HTML)'), false, mkFrame(beforeText)));
      wrap.appendChild(makeCol(tx('After (Updated HTML)'), true, mkFrame(afterText)));
      return wrap;
    }

    if (fmt === 'markdown') {
      wrap.appendChild(makeCol(tx('Before (Rendered Markdown)'), false, simpleMarkdownToHtml(beforeText) || '<div style="color:var(--muted);">(Empty)</div>'));
      wrap.appendChild(makeCol(tx('After (Rendered Markdown)'), true, simpleMarkdownToHtml(afterText) || '<div style="color:var(--muted);">(Empty)</div>'));
      return wrap;
    }

    if (fmt === 'svg') {
      const mkSvgFrame = (s) => {
        const fr = document.createElement('iframe');
        fr.setAttribute('sandbox', '');
        fr.style.cssText = 'width:100%;height:260px;border:0;background:transparent;border-radius:6px;';
        fr.srcdoc = `<!DOCTYPE html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;min-height:240px;background:#0f172a;color:#94a3b8;font-family:sans-serif;">${s || '(Empty)'}</body></html>`;
        return fr;
      };
      wrap.appendChild(makeCol(tx('Before (SVG)'), false, mkSvgFrame(beforeText)));
      wrap.appendChild(makeCol(tx('After (SVG)'), true, mkSvgFrame(afterText)));
      return wrap;
    }

    // JSON / CSS / text with inline color swatch rendering
    const mkPre = (s) => `<pre style="margin:0;white-space:pre-wrap;word-break:break-word;font:12px/1.6 ui-monospace,Consolas,monospace;">${highlightColorSwatches(s || '(Empty)')}</pre>`;
    wrap.appendChild(makeCol(tx('Before (Original)'), false, mkPre(beforeText)));
    wrap.appendChild(makeCol(tx('After (Modified)'), true, mkPre(afterText)));
    return wrap;
  }

  function openReviewModal(opts = {}) {
    ensureStyles();
    const items = Array.isArray(opts.items) ? opts.items : [];
    const renderPreview = typeof opts.renderPreview === 'function' ? opts.renderPreview : renderRichPreview;
    const decisions = new Map();
    items.forEach((it) => decisions.set(it.id, true));
    let activeId = items.length ? items[0].id : null;
    let viewMode = 'diff'; // 'diff' | 'preview'

    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'azu-diff-backdrop';
      const opBadge = (op) => {
        if (op === 'create') return { label: 'NEW', cls: 'new' };
        if (op === 'duplicate') return { label: 'COPY', cls: 'new' };
        if (op === 'delete') return { label: 'DEL', cls: 'err' };
        return { label: 'MOD', cls: 'upd' };
      };
      backdrop.innerHTML = `
        <div class="azu-diff-dialog azu-diff-modal" role="dialog" aria-modal="true">
          <div class="azu-diff-head">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <h3>${esc(tx(opts.title || 'Review Staged Changes'))}</h3>
              <span class="azu-diff-badge upd" data-rev-summary></span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              ${renderPreview ? `
                <button type="button" class="azu-diff-btn" data-view-mode="diff">Code Diff</button>
                <button type="button" class="azu-diff-btn" data-view-mode="preview">Preview</button>
              ` : ''}
              <button type="button" class="azu-diff-btn" data-accept-all>Accept All</button>
              <button type="button" class="azu-diff-btn" data-keep-all>Keep All Original</button>
              <button type="button" class="azu-diff-btn" data-act="cancel">Close (Esc)</button>
            </div>
          </div>
          <div class="azu-diff-rev-split">
            <div data-rev-list class="azu-diff-rev-list"></div>
            <div data-rev-pane class="azu-diff-rev-pane"></div>
          </div>
          <div class="azu-diff-foot">
            <span class="azu-diff-foot-info" data-rev-foot-info></span>
            <div style="display:flex;gap:8px;">
              <button type="button" class="azu-diff-btn" data-act="cancel">${esc(tx(opts.cancelText || 'Cancel'))}</button>
              <button type="button" class="azu-diff-btn primary" data-act="confirm">${esc(tx(opts.confirmText || 'Apply Selected Changes'))}</button>
            </div>
          </div>
        </div>
      `;

      const listEl = backdrop.querySelector('[data-rev-list]');
      const paneEl = backdrop.querySelector('[data-rev-pane]');
      const sumEl = backdrop.querySelector('[data-rev-summary]');
      const footEl = backdrop.querySelector('[data-rev-foot-info]');
      const confirmBtn = backdrop.querySelector('[data-act="confirm"]');

      const updateSummary = () => {
        let acc = 0, kept = 0;
        items.forEach((it) => { if (decisions.get(it.id)) acc += 1; else kept += 1; });
        sumEl.textContent = `${acc} accepted / ${kept} kept original`;
        footEl.textContent = kept > 0
          ? `Apply ${acc} item(s); ${kept} item(s) will keep original.`
          : `Ready to apply ${acc} staged item(s).`;
        confirmBtn.disabled = acc === 0 && kept === 0;
        backdrop.querySelectorAll('[data-view-mode]').forEach((b) => {
          const isAct = b.dataset.viewMode === viewMode;
          b.classList.toggle('primary', isAct);
        });
      };

      const renderList = () => {
        listEl.innerHTML = items.map((it) => {
          const acc = decisions.get(it.id);
          const b = opBadge(it.op);
          const isSel = it.id === activeId;
          return `<div data-rev-item="${esc(it.id)}" class="azu-diff-rev-item${isSel ? ' is-selected' : ''}" style="opacity:${acc ? '1' : '0.68'};">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <span class="azu-diff-badge ${b.cls}">${b.label}</span>
              <button type="button" class="azu-diff-btn ${acc ? 'is-accept' : 'is-keep'}" data-toggle-id="${esc(it.id)}" style="padding:2px 8px;font-size:11px;">${acc ? 'Accept Change' : 'Keep Original'}</button>
            </div>
            <div style="font-size:12.5px;font-weight:600;color:var(--text,#e2e8f0);word-break:break-word;">${esc(it.title || it.relPath || it.id)}</div>
            <div style="font-size:11px;font-family:ui-monospace,Consolas,monospace;color:var(--muted,#94a3b8);word-break:break-all;">${esc(it.relPath || it.id)}</div>
          </div>`;
        }).join('');
        listEl.querySelectorAll('[data-rev-item]').forEach((row) => {
          row.onclick = (e) => {
            const tog = e.target.closest('[data-toggle-id]');
            if (tog) {
              e.stopPropagation();
              const tid = tog.dataset.toggleId;
              decisions.set(tid, !decisions.get(tid));
              renderList();
              updateSummary();
              return;
            }
            activeId = row.dataset.revItem;
            renderList();
            if (viewMode === 'diff') {
              const targetSec = paneEl.querySelector(`[data-rev-sec="${CSS.escape(activeId)}"]`);
              if (targetSec) targetSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
              else renderPane();
            } else {
              renderPane();
            }
          };
        });
      };

      let spyRaf = 0;
      const syncActiveSidebar = (id) => {
        if (!id || id === activeId) return;
        activeId = id;
        listEl.querySelectorAll('[data-rev-item]').forEach((row) => {
          const isSel = row.dataset.revItem === activeId;
          row.classList.toggle('is-selected', isSel);
          if (isSel && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
        });
      };

      const renderPane = () => {
        paneEl.onscroll = null;
        if (viewMode === 'preview' && renderPreview) {
          const it = items.find((x) => x.id === activeId) || items[0];
          if (!it) { paneEl.innerHTML = '<div style="color:var(--muted);">No item selected.</div>'; return; }
          paneEl.innerHTML = '';
          const node = renderPreview(it);
          if (typeof node === 'string') paneEl.innerHTML = node;
          else if (node instanceof Node) paneEl.appendChild(node);
          return;
        }
        // Continuous Git-style vertical diff stack with ScrollSpy alignment
        paneEl.innerHTML = '';
        if (!items.length) { paneEl.innerHTML = '<div style="color:var(--muted);">No staged changes.</div>'; return; }
        const secNodes = [];
        for (const it of items) {
          const b = opBadge(it.op);
          const acc = decisions.get(it.id);
          const sec = document.createElement('section');
          sec.dataset.revSec = it.id;
          sec.className = 'azu-diff-rev-sec';
          const hdr = document.createElement('div');
          hdr.className = 'azu-diff-rev-sec-hdr';
          hdr.innerHTML = `<div style="display:flex;align-items:center;gap:8px;min-width:0;"><span class="azu-diff-badge ${b.cls}">${b.label}</span><strong style="font-size:12.5px;color:var(--text,#e2e8f0);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(it.title || it.relPath || it.id)}</strong></div>` +
            `<button type="button" class="azu-diff-btn ${acc ? 'is-accept' : 'is-keep'}" data-sec-toggle="${esc(it.id)}" style="padding:2px 8px;font-size:11px;">${acc ? 'Accept Change' : 'Keep Original'}</button>`;
          hdr.querySelector('[data-sec-toggle]').onclick = () => {
            decisions.set(it.id, !decisions.get(it.id));
            renderList(); updateSummary(); renderPane();
          };
          const body = document.createElement('div');
          body.style.cssText = 'padding:10px 12px;';
          const diffs = Array.isArray(it.fileDiffs) ? it.fileDiffs : [];
          if (diffs.length) renderFileDiffs(body, diffs, { showSummary: false });
          else body.innerHTML = `<div style="color:var(--muted);font-size:12.5px;">Operation: <strong>${esc(it.op)}</strong> — ${esc(it.relPath || it.id)}</div>`;
          sec.appendChild(hdr);
          sec.appendChild(body);
          paneEl.appendChild(sec);
          secNodes.push({ id: it.id, el: sec });
        }
        paneEl.onscroll = () => {
          if (spyRaf) return;
          spyRaf = requestAnimationFrame(() => {
            spyRaf = 0;
            const atBottom = (paneEl.scrollTop + paneEl.clientHeight) >= (paneEl.scrollHeight - 16);
            if (atBottom && secNodes.length) { syncActiveSidebar(secNodes[secNodes.length - 1].id); return; }
            const baseTop = paneEl.getBoundingClientRect().top;
            let cur = secNodes[0];
            for (const s of secNodes) {
              if (s.el.getBoundingClientRect().top - baseTop <= 48) cur = s;
              else break;
            }
            if (cur) syncActiveSidebar(cur.id);
          });
        };
      };

      const finish = (confirmed) => {
        document.removeEventListener('keydown', onKey);
        backdrop.remove();
        if (!confirmed) { resolve(null); return; }
        const accepted = items.filter((it) => decisions.get(it.id));
        const kept = items.filter((it) => !decisions.get(it.id));
        resolve({ accepted, kept });
      };
      const onKey = (e) => { if (e.key === 'Escape') finish(false); };
      document.addEventListener('keydown', onKey);
      backdrop.querySelectorAll('[data-act="cancel"]').forEach((b) => { b.onclick = () => finish(false); });
      confirmBtn.onclick = () => finish(true);
      backdrop.querySelector('[data-accept-all]').onclick = () => {
        items.forEach((it) => decisions.set(it.id, true));
        renderList(); updateSummary();
      };
      backdrop.querySelector('[data-keep-all]').onclick = () => {
        items.forEach((it) => decisions.set(it.id, false));
        renderList(); updateSummary();
      };
      backdrop.querySelectorAll('[data-view-mode]').forEach((b) => {
        b.onclick = () => { viewMode = b.dataset.viewMode; updateSummary(); renderPane(); };
      });
      backdrop.onclick = (e) => { if (e.target === backdrop) finish(false); };

      renderList();
      updateSummary();
      renderPane();
      document.body.appendChild(backdrop);
      if (typeof window.azuApplyI18n === 'function') window.azuApplyI18n(backdrop);
    });
  }

  function createStageStore(opts = {}) {
    const entries = new Map();
    const notify = () => { if (typeof opts.onChange === 'function') opts.onChange(api); };
    const api = {
      stage(id, entry) {
        entries.set(id, Object.assign({ id }, entry));
        notify();
      },
      unstage(id) {
        entries.delete(id);
        notify();
      },
      clear() {
        entries.clear();
        notify();
      },
      get(id) { return entries.get(id); },
      has(id) { return entries.has(id); },
      count() { return entries.size; },
      list() { return Array.from(entries.values()); },
      async reviewAndCommit(reviewOpts = {}) {
        const items = api.list();
        if (!items.length) return { cancelled: true, accepted: [], kept: [] };
        const result = await openReviewModal(Object.assign({
          title: reviewOpts.title || opts.title || 'Review Staged Changes',
          items,
          renderPreview: reviewOpts.renderPreview || opts.renderPreview || null,
          confirmText: reviewOpts.confirmText || 'Apply Selected Changes',
          cancelText: reviewOpts.cancelText || 'Cancel',
        }, reviewOpts));
        if (!result) return { cancelled: true, accepted: [], kept: [] };
        if (typeof opts.onCommit === 'function') {
          await opts.onCommit(result);
        }
        return Object.assign({ cancelled: false }, result);
      },
    };
    return api;
  }


  function createHistory(opts = {}) {
    const limit = Math.max(5, Number(opts.limit) || 50);
    const debounceMs = Math.max(0, Number(opts.debounceMs ?? 250));
    const clone = (val) => (val === undefined ? undefined : JSON.parse(JSON.stringify(val)));
    const serialize = (val) => {
      try { return JSON.stringify(val); } catch { return String(val); }
    };
    let stack = [];
    let index = -1;
    let timer = null;

    const notify = () => {
      if (typeof opts.onChange === 'function') {
        opts.onChange({
          index,
          length: stack.length,
          canUndo: index > 0,
          canRedo: index >= 0 && index < stack.length - 1,
          current: index >= 0 ? stack[index] : null,
        });
      }
    };

    const api = {
      reset(initialSnapshot, label = 'Initial') {
        if (timer) { clearTimeout(timer); timer = null; }
        stack = [{ state: clone(initialSnapshot), sig: serialize(initialSnapshot), label, ts: Date.now() }];
        index = 0;
        notify();
      },
      push(snapshot, label = 'Edit') {
        if (timer) { clearTimeout(timer); timer = null; }
        const sig = serialize(snapshot);
        if (index >= 0 && stack[index] && stack[index].sig === sig) return false;
        if (index < stack.length - 1) stack = stack.slice(0, index + 1);
        stack.push({ state: clone(snapshot), sig, label, ts: Date.now() });
        if (stack.length > limit) stack.shift();
        index = stack.length - 1;
        notify();
        return true;
      },
      schedulePush(getSnapshot, label = 'Edit') {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          if (typeof getSnapshot === 'function') api.push(getSnapshot(), label);
        }, debounceMs);
      },
      canUndo() { return index > 0; },
      canRedo() { return index >= 0 && index < stack.length - 1; },
      undo() {
        if (!api.canUndo()) return null;
        index -= 1;
        const snap = clone(stack[index].state);
        if (typeof opts.onApply === 'function') opts.onApply(snap, 'undo', stack[index]);
        notify();
        return snap;
      },
      redo() {
        if (!api.canRedo()) return null;
        index += 1;
        const snap = clone(stack[index].state);
        if (typeof opts.onApply === 'function') opts.onApply(snap, 'redo', stack[index]);
        notify();
        return snap;
      },
      list() {
        return stack.map((e, i) => ({ index: i, label: e.label, ts: e.ts, active: i === index }));
      },
      bindShortcuts(target = document, { allowInInputs = false } = {}) {
        const handler = (e) => {
          if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
          if (!allowInInputs) {
            const tag = (e.target && e.target.tagName || '').toLowerCase();
            if (tag === 'input' || tag === 'textarea' || (e.target && e.target.isContentEditable)) return;
          }
          const k = String(e.key || '').toLowerCase();
          if (k === 'z' && !e.shiftKey) {
            if (api.canUndo()) { e.preventDefault(); api.undo(); }
          } else if ((k === 'z' && e.shiftKey) || k === 'y') {
            if (api.canRedo()) { e.preventDefault(); api.redo(); }
          }
        };
        target.addEventListener('keydown', handler);
        return () => target.removeEventListener('keydown', handler);
      },
    };
    if (opts.initial !== undefined) api.reset(opts.initial, 'Initial');
    return api;
  }

  function openHistoryModal(opts = {}) {
    ensureStyles();
    const backups = Array.isArray(opts.backups) ? opts.backups : [];
    const onPreview = typeof opts.onPreview === 'function' ? opts.onPreview : null;
    const onRestore = typeof opts.onRestore === 'function' ? opts.onRestore : null;
    const customRenderPreview = typeof opts.renderPreview === 'function' ? opts.renderPreview : renderRichPreview;
    let activeIdx = backups.length ? 0 : -1;
    let viewMode = 'diff';
    let currentPreviewData = null;

    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'azu-diff-backdrop';
      backdrop.innerHTML = `
        <div class="azu-diff-dialog azu-diff-modal" role="dialog" aria-modal="true" style="max-width:1100px;height:84vh;">
          <div class="azu-diff-head">
            <div style="display:flex;align-items:center;gap:10px;">
              <h3>${esc(tx(opts.title || 'Backup History & Restore'))}</h3>
              <span class="azu-diff-badge upd">${backups.length} snapshot(s)</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="azu-diff-btn primary" data-h-view="diff">Code Diff</button>
              <button type="button" class="azu-diff-btn" data-h-view="preview">Preview</button>
              <button type="button" class="azu-diff-btn" data-h-act="close">Close (Esc)</button>
            </div>
          </div>
          <div class="azu-diff-rev-split">
            <div data-h-list class="azu-diff-rev-list" style="width:290px;"></div>
            <div data-h-pane class="azu-diff-rev-pane"></div>
          </div>
          <div class="azu-diff-foot">
            <span class="azu-diff-foot-info" data-h-foot>Select a backup snapshot to inspect diff before restoring.</span>
            <div style="display:flex;gap:8px;">
              <button type="button" class="azu-diff-btn" data-h-act="close">${esc(tx(opts.cancelText || 'Close'))}</button>
              <button type="button" class="azu-diff-btn primary" data-h-act="restore" ${backups.length ? '' : 'disabled'}>${esc(tx(opts.confirmText || 'Restore Selected Backup'))}</button>
            </div>
          </div>
        </div>
      `;

      const listEl = backdrop.querySelector('[data-h-list]');
      const paneEl = backdrop.querySelector('[data-h-pane]');
      const footEl = backdrop.querySelector('[data-h-foot]');
      const restoreBtn = backdrop.querySelector('[data-h-act="restore"]');

      const renderList = () => {
        if (!backups.length) {
          listEl.innerHTML = '<div style="color:var(--muted);font-size:12.5px;padding:8px;">No backup snapshots found.</div>';
          return;
        }
        listEl.innerHTML = backups.map((b, i) => {
          const isSel = i === activeIdx;
          const label = typeof b === 'string' ? b : (b.label || b.name || b.id || `Backup #${i + 1}`);
          const sub = typeof b === 'string' ? '' : (b.mtime || b.timestamp || b.summary || '');
          return `<div data-h-idx="${i}" class="azu-diff-rev-item${isSel ? ' is-selected' : ''}">
            <div style="font-size:12.5px;font-weight:600;color:var(--text,#e2e8f0);word-break:break-all;">${esc(label)}</div>
            ${sub ? `<div style="font-size:11px;color:var(--muted,#94a3b8);margin-top:3px;">${esc(sub)}</div>` : ''}
          </div>`;
        }).join('');
        listEl.querySelectorAll('[data-h-idx]').forEach((row) => {
          row.onclick = () => { activeIdx = Number(row.dataset.hIdx); renderList(); loadActive(); };
        });
      };

      const renderPane = () => {
        backdrop.querySelectorAll('[data-h-view]').forEach((b) => b.classList.toggle('primary', b.dataset.hView === viewMode));
        if (!currentPreviewData) {
          paneEl.innerHTML = '<div style="color:var(--muted);font-size:13px;">No preview data available.</div>';
          return;
        }
        if (viewMode === 'preview') {
          paneEl.innerHTML = '';
          const node = customRenderPreview(currentPreviewData);
          if (typeof node === 'string') paneEl.innerHTML = node;
          else if (node instanceof Node) paneEl.appendChild(node);
          return;
        }
        const diffs = Array.isArray(currentPreviewData.fileDiffs) ? currentPreviewData.fileDiffs : [];
        if (diffs.length) renderFileDiffs(paneEl, diffs, { showSummary: true });
        else if (currentPreviewData.diff) paneEl.innerHTML = renderDiffHtml(currentPreviewData.diff);
        else paneEl.innerHTML = '<div style="color:var(--muted);font-size:13px;">Backup matches current disk content (no diff).</div>';
      };

      const loadActive = async () => {
        if (activeIdx < 0 || !backups[activeIdx]) { currentPreviewData = null; renderPane(); return; }
        const bk = backups[activeIdx];
        if (!onPreview) { currentPreviewData = bk; renderPane(); return; }
        paneEl.innerHTML = '<div style="color:var(--muted);font-size:13px;">Loading backup diff...</div>';
        try {
          currentPreviewData = await onPreview(bk);
          renderPane();
        } catch (err) {
          paneEl.innerHTML = `<div style="color:#fca5a5;font-size:13px;">Failed to load diff: ${esc(err.message || String(err))}</div>`;
        }
      };

      const finish = (val) => {
        document.removeEventListener('keydown', onKey);
        backdrop.remove();
        resolve(val);
      };
      const onKey = (e) => { if (e.key === 'Escape') finish(null); };
      document.addEventListener('keydown', onKey);
      backdrop.querySelectorAll('[data-h-act="close"]').forEach((b) => { b.onclick = () => finish(null); });
      backdrop.querySelectorAll('[data-h-view]').forEach((b) => {
        b.onclick = () => { viewMode = b.dataset.hView; renderPane(); };
      });
      restoreBtn.onclick = async () => {
        if (activeIdx < 0 || !backups[activeIdx]) return;
        const bk = backups[activeIdx];
        if (onRestore) {
          restoreBtn.disabled = true;
          footEl.textContent = 'Restoring backup...';
          try {
            const res = await onRestore(bk);
            finish({ restored: true, backup: bk, result: res });
          } catch (err) {
            footEl.textContent = `Restore failed: ${err.message || String(err)}`;
            restoreBtn.disabled = false;
          }
        } else {
          finish({ restored: true, backup: bk });
        }
      };
      backdrop.onclick = (e) => { if (e.target === backdrop) finish(null); };

      renderList();
      loadActive();
      document.body.appendChild(backdrop);
      if (typeof window.azuApplyI18n === 'function') window.azuApplyI18n(backdrop);
    });
  }


  function buildFileReviewItems(files, opts = {}) {
    const stripPrefix = String(opts.stripPrefix || '');
    const localTag = String(opts.localModifiedTag || '[Local Modified] ');
    return (Array.isArray(files) ? files : [])
      .filter((f) => f && f.status !== 'unchanged')
      .map((f) => {
        const p = f.rel_path || f.path || '';
        const cleanTitle = (stripPrefix && p.startsWith(stripPrefix)) ? p.slice(stripPrefix.length) : p;
        return {
          id: p,
          op: f.status === 'new' ? 'create' : (f.status === 'deleted' ? 'delete' : 'edit'),
          title: (f.locally_modified ? localTag : '') + cleanTitle,
          relPath: p,
          beforeText: f.before_text,
          afterText: f.after_text,
          fileDiffs: [{ rel_path: p, path: p, status: f.status, diff_text: f.diff_text || f.diff || '', diff: f.diff_text || f.diff || '', added: f.added || 0, removed: f.removed || 0 }],
        };
      });
  }

  window.AzuDiffUI = { renderDiffHtml, renderFileDiffs, openDiffModal, openReviewModal, openHistoryModal, renderRichPreview, buildFileReviewItems, buildLocalDiff };
  window.AzuSaveGuard = { createTracker, bindCtrlS, confirmAndSave, buildLocalDiff };
  window.AzuStageStore = { create: createStageStore };
  window.AzuHistory = { create: createHistory };
})();
