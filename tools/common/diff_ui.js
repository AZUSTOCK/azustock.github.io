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
      .azu-diff-tabs { display: flex; align-items: center; gap: 6px; flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; margin: 0; padding: 0; scrollbar-width: none; scroll-behavior: smooth; }
      .azu-diff-tabs::-webkit-scrollbar { display: none; height: 0; }
      .azu-diff-tab { flex: 0 0 auto; white-space: nowrap; height: 30px; box-sizing: border-box; display: inline-flex; align-items: center; gap: 6px; padding: 0 10px; border-radius: 7px; border: 1px solid rgba(148,163,184,.28); background: rgba(15,23,42,.55); color: #cbd5e1; font: 600 12px/1 ui-monospace, Consolas, monospace; cursor: pointer; }
      .azu-diff-tab.active { border-color: #38bdf8; background: rgba(56,189,248,.14); color: #e0f2fe; }
      .azu-diff-tab.is-discarded { opacity: .62; border-style: dashed; }
      .azu-diff-tab.is-discarded.active { opacity: .92; border-color: #fbbf24; background: rgba(245,158,11,.12); }
      .azu-diff-tab.is-unapplied { border-color: rgba(248,113,113,.45); }
      .azu-diff-tab.is-unapplied.active { border-color: #f87171; background: rgba(239,68,68,.12); }
      .azu-diff-stat-add { color: #34d399; font-weight: 700; }
      .azu-diff-stat-del { color: #f87171; font-weight: 700; }
      .azu-diff-badge { display: inline-block; font-size: 10.5px; font-weight: 700; padding: 1px 6px; border-radius: 999px; border: 1px solid rgba(148,163,184,.3); }
      .azu-diff-badge.added, .azu-diff-badge.new { color: #34d399; border-color: rgba(52,211,153,.4); background: rgba(16,185,129,.12); }
      .azu-diff-badge.modified, .azu-diff-badge.upd { color: #fbbf24; border-color: rgba(251,191,36,.45); background: rgba(245,158,11,.12); }
      .azu-diff-badge.deleted, .azu-diff-badge.err { color: #f87171; border-color: rgba(248,113,113,.45); background: rgba(239,68,68,.12); }
      .azu-diff-pre { margin: 6px 0 0; padding: 10px 12px; border-radius: 8px; border: 1px solid rgba(148,163,184,.22); background: #020617; color: #cbd5e1; font: 12px/1.6 ui-monospace, Consolas, monospace; overflow: auto; scrollbar-gutter: stable; max-height: 360px; white-space: pre; }
      .azu-diff-line { display: block; padding: 0 4px; border-radius: 3px; }
      .azu-diff-add { color: #e2e8f0; background: rgba(16,185,129,.15); }
      .azu-diff-del { color: #e2e8f0; background: rgba(239,68,68,.15); }
      .azu-diff-hdr { color: #38bdf8; font-weight: 700; }
      .azu-diff-bar { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: nowrap; margin: 8px 0; min-height: 30px; }
      .azu-diff-tabs-shell { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 4px; }
      .azu-diff-tabs-viewport { position: relative; flex: 1 1 auto; min-width: 0; overflow: hidden; border-radius: 7px; }
      .azu-diff-tabs-viewport::before, .azu-diff-tabs-viewport::after { content: ""; position: absolute; top: 0; bottom: 0; width: 18px; pointer-events: none; opacity: 0; transition: opacity .15s ease; z-index: 2; }
      .azu-diff-tabs-viewport::before { left: 0; background: linear-gradient(to right, rgba(15,23,42,.92), rgba(15,23,42,0)); }
      .azu-diff-tabs-viewport::after { right: 0; background: linear-gradient(to left, rgba(15,23,42,.92), rgba(15,23,42,0)); }
      .azu-diff-tabs-viewport.has-left::before { opacity: 1; }
      .azu-diff-tabs-viewport.has-right::after { opacity: 1; }
      .azu-diff-tabs-edge { flex: 0 0 auto; width: 24px; height: 30px; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; border-radius: 7px; border: 1px solid rgba(148,163,184,.22); background: rgba(15,23,42,.55); color: #64748b; font: 700 15px/1 system-ui, sans-serif; cursor: not-allowed; opacity: .35; padding: 0; transition: opacity .15s ease, border-color .15s ease, background .15s ease, color .15s ease; }
      .azu-diff-tabs-edge.is-visible { opacity: 1; cursor: pointer; color: #e0f2fe; border-color: rgba(56,189,248,.48); background: rgba(56,189,248,.12); }
      .azu-diff-tabs-edge.is-visible:hover { background: rgba(56,189,248,.24); border-color: #38bdf8; color: #ffffff; }
      .azu-diff-file-nav { display: inline-flex; align-items: center; height: 30px; box-sizing: border-box; border: 1px solid rgba(56,189,248,.35); border-radius: 7px; overflow: hidden; flex: 0 0 auto; background: rgba(15,23,42,.65); }
      .azu-diff-file-nav .azu-diff-nav-btn { height: 100%; display: inline-flex; align-items: center; justify-content: center; padding: 0 8px; }
      .azu-diff-file-nav .azu-diff-nav-count { height: 100%; display: inline-flex; align-items: center; justify-content: center; color: #e0f2fe; font-weight: 700; min-width: 38px; text-align: center; }
      .azu-diff-actions { display: inline-flex; align-items: center; gap: 6px; flex: 0 0 auto; flex-wrap: nowrap; }
      .azu-diff-nav-grp { display: inline-flex; align-items: center; height: 30px; box-sizing: border-box; border: 1px solid rgba(148,163,184,.28); border-radius: 7px; overflow: hidden; flex-shrink: 0; background: rgba(15,23,42,.55); }
      .azu-diff-nav-btn { padding: 4px 8px; border: 0; background: transparent; color: #cbd5e1; font: 700 12px/1.3 system-ui, sans-serif; cursor: pointer; transition: background .15s ease, color .15s ease; }
      .azu-diff-nav-btn:hover:not(:disabled) { background: rgba(56,189,248,.16); color: #e0f2fe; }
      .azu-diff-nav-btn:disabled { opacity: .4; cursor: not-allowed; }
      .azu-diff-nav-count { padding: 0 6px; font: 600 11px/1.3 ui-monospace, Consolas, monospace; color: #94a3b8; border-left: 1px solid rgba(148,163,184,.2); border-right: 1px solid rgba(148,163,184,.2); user-select: none; }
      .azu-diff-discard-btn { padding: 4px 10px; border-radius: 7px; border: 1px solid rgba(248,113,113,.45); background: rgba(239,68,68,.12); color: #fca5a5; font: 600 11.5px/1.3 system-ui, sans-serif; cursor: pointer; white-space: nowrap; transition: background .15s ease, border-color .15s ease; }
      .azu-diff-discard-btn:hover { background: rgba(239,68,68,.22); border-color: #f87171; }
      .azu-diff-discard-btn.is-restore { border-color: rgba(56,189,248,.5); background: rgba(56,189,248,.14); color: #7dd3fc; }
      .azu-diff-discard-btn.is-restore:hover { background: rgba(56,189,248,.24); border-color: #38bdf8; }
      .azu-diff-badge.discarded { color: #fbbf24; border-color: rgba(251,191,36,.45); background: rgba(245,158,11,.12); }
      .azu-diff-banner { padding: 6px 10px; border-radius: 7px; font-size: 12px; font-weight: 600; margin: 0 0 8px; flex: 0 0 auto; }
      .azu-diff-banner.is-unapplied { border: 1px solid rgba(248,113,113,.45); background: rgba(239,68,68,.12); color: #fca5a5; }
      .azu-diff-banner.is-discarded { border: 1px solid rgba(251,191,36,.4); background: rgba(245,158,11,.1); color: #fde68a; }
      .azu-diff-hl-del { background: rgba(248,113,113,.42); color: #fee2e2; border-radius: 2px; padding: 0 1px; }
      .azu-diff-hl-add { background: rgba(52,211,153,.38); color: #d1fae5; border-radius: 2px; padding: 0 1px; }
      .azu-diff-line.is-active-change, tr.is-active-change td:first-child { box-shadow: inset 3px 0 0 #38bdf8; }
      .azu-diff-fill { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; overflow: hidden; }
      .azu-diff-fill .azu-diff-bar { flex: 0 0 auto; margin: 0 0 8px; }
      .azu-diff-fill .azu-diff-pre, .azu-diff-fill .azu-diff-uni-wrap, .azu-diff-fill .azu-diff-split-wrap { flex: 1 1 auto; min-height: 0; max-height: none; margin: 0; overflow: auto; scrollbar-gutter: stable; overscroll-behavior: contain; }
      .azu-diff-uni-wrap { margin: 6px 0 0; border-radius: 8px; border: 1px solid rgba(148,163,184,.22); background: #020617; overflow: auto; scrollbar-gutter: stable; max-height: 420px; }
      .azu-diff-uni { width: 100%; border-collapse: collapse; font: 12px/1.55 ui-monospace, Consolas, monospace; color: #cbd5e1; }
      .azu-diff-uni col.act { width: 28px; }
      .azu-diff-uni col.ln { width: 42px; }
      .azu-diff-uni col.sign { width: 18px; }
      .azu-diff-uni td { padding: 1px 6px; vertical-align: top; border-bottom: 1px solid rgba(148,163,184,.06); }
      .azu-diff-uni td.azu-diff-act { width: 28px; min-width: 28px; padding: 0 2px; text-align: center; vertical-align: middle; background: #0b1222; border-right: 1px solid rgba(148,163,184,.14); position: sticky; left: 0; z-index: 2; user-select: none; }
      .azu-diff-uni td.azu-diff-ln { width: 42px; min-width: 42px; text-align: right; color: #64748b; user-select: none; border-right: 1px solid rgba(148,163,184,.12); background: rgba(15,23,42,.45); padding-right: 6px; }
      .azu-diff-uni td.azu-diff-sign { width: 18px; min-width: 18px; text-align: center; user-select: none; padding: 1px 2px; font-weight: 700; }
      .azu-diff-uni td.azu-diff-sign.is-del { color: #f87171; }
      .azu-diff-uni td.azu-diff-sign.is-add { color: #34d399; }
      .azu-diff-uni td.azu-diff-code { white-space: pre; width: 100%; }
      .azu-diff-uni tr.azu-diff-split-hunk td { background: rgba(56,189,248,.08); color: #38bdf8; font-weight: 700; padding: 4px 8px; border-bottom: 1px solid rgba(56,189,248,.2); }
      .azu-diff-mode-grp { display: inline-flex; align-items: stretch; height: 30px; box-sizing: border-box; border: 1px solid rgba(148,163,184,.28); border-radius: 7px; overflow: hidden; flex-shrink: 0; }
      .azu-diff-mode-btn { padding: 4px 10px; border: 0; background: rgba(15,23,42,.55); color: #94a3b8; font: 600 11.5px/1.3 system-ui, sans-serif; cursor: pointer; transition: background .15s ease, color .15s ease; }
      .azu-diff-mode-btn + .azu-diff-mode-btn { border-left: 1px solid rgba(148,163,184,.25); }
      .azu-diff-mode-btn.active { background: rgba(56,189,248,.18); color: #e0f2fe; }
      .azu-diff-split-wrap { margin: 6px 0 0; border-radius: 8px; border: 1px solid rgba(148,163,184,.22); background: #020617; overflow: auto; scrollbar-gutter: stable; max-height: 420px; }
      .azu-diff-split { width: 100%; border-collapse: collapse; table-layout: fixed; font: 12px/1.55 ui-monospace, Consolas, monospace; color: #cbd5e1; }
      .azu-diff-split col.ln { width: 40px; }
      .azu-diff-split col.sign { width: 18px; }
      .azu-diff-split col.act { width: 28px; }
      .azu-diff-split col.code { width: calc(50% - 58px); }
      .azu-diff-split.has-act col.code { width: calc(50% - 72px); }
      .azu-diff-split td.azu-diff-act { width: 28px; padding: 0 2px; text-align: center; vertical-align: middle; background: rgba(15,23,42,.55); border-right: 1px solid rgba(148,163,184,.14); user-select: none; }
      .azu-diff-revert-btn { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 20px; padding: 0; border-radius: 5px; border: 1px solid rgba(148,163,184,.35); background: rgba(30,41,59,.92); color: #e2e8f0; font: 700 13px/1 system-ui, sans-serif; cursor: pointer; transition: background .15s ease, border-color .15s ease, color .15s ease; }
      .azu-diff-revert-btn:hover { background: rgba(56,189,248,.22); border-color: #38bdf8; color: #7dd3fc; }
      .azu-diff-split td { padding: 1px 6px; vertical-align: top; border-bottom: 1px solid rgba(148,163,184,.06); }
      .azu-diff-split td.azu-diff-ln { text-align: right; color: #64748b; user-select: none; border-right: 1px solid rgba(148,163,184,.12); background: rgba(15,23,42,.45); padding-right: 6px; }
      .azu-diff-split td.azu-diff-sign { width: 18px; text-align: center; user-select: none; padding: 1px 0; font-weight: 700; border-right: 1px solid rgba(148,163,184,.1); background: rgba(15,23,42,.22); color: #475569; }
      .azu-diff-split td.azu-diff-sign.is-del { color: #f87171; background: rgba(239,68,68,.2); }
      .azu-diff-split td.azu-diff-sign.is-add { color: #34d399; background: rgba(16,185,129,.2); }
      .azu-diff-split td.azu-diff-code { white-space: pre-wrap; overflow-wrap: anywhere; border-right: 1px solid rgba(148,163,184,.14); }
      .azu-diff-split td.azu-diff-code:last-child { border-right: 0; }
      .azu-diff-split td.azu-diff-empty-cell, .azu-diff-split td.azu-diff-sign.is-empty { background: repeating-linear-gradient(-45deg, rgba(148,163,184,.15) 0, rgba(148,163,184,.15) 2px, transparent 2px, transparent 7px), rgba(15,23,42,.35); }
      .azu-diff-split tr.is-del-only td.azu-diff-empty-cell { box-shadow: inset -3px 0 0 rgba(248,113,113,.82); }
      .azu-diff-code.azu-diff-del.is-blank { background: rgba(239,68,68,.24); box-shadow: inset 2px 0 0 rgba(248,113,113,.7); }
      .azu-diff-code.azu-diff-add.is-blank { background: rgba(16,185,129,.24); box-shadow: inset 2px 0 0 rgba(52,211,153,.7); }
      .azu-diff-split tr.azu-diff-split-hunk td { background: rgba(56,189,248,.08); color: #38bdf8; font-weight: 700; padding: 4px 8px; border-bottom: 1px solid rgba(56,189,248,.2); }
      .azu-diff-split thead th { position: sticky; top: 0; z-index: 2; padding: 4px 8px; font: 600 11px/1.3 system-ui, sans-serif; text-align: left; color: #94a3b8; background: #0f172a; border-bottom: 1px solid rgba(148,163,184,.2); border-right: 1px solid rgba(148,163,184,.14); user-select: none; }
      .azu-diff-split thead th:last-child { border-right: 0; }
      .azu-diff-split thead th.azu-diff-th-act { text-align: center; padding: 4px 2px; }
      .azu-diff-badge.reverted { color: #38bdf8; border-color: rgba(56,189,248,.4); background: rgba(56,189,248,.12); }
      .azu-diff-banner.is-reverted { border-color: rgba(56,189,248,.4); background: rgba(56,189,248,.1); color: #bae6fd; }
      .azu-diff-reset-btn { padding: 4px 9px; border-radius: 7px; border: 1px solid rgba(56,189,248,.4); background: rgba(56,189,248,.12); color: #7dd3fc; font: 600 11.5px/1.3 system-ui, sans-serif; cursor: pointer; white-space: nowrap; transition: background .15s ease, border-color .15s ease; }
      .azu-diff-reset-btn:hover { background: rgba(56,189,248,.22); border-color: #38bdf8; }
      .azu-diff-inline-acts { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; }
      .azu-diff-inline-acts .azu-diff-nav-grp, .azu-diff-inline-acts .azu-diff-mode-grp { height: 24px; }
      .azu-diff-inline-acts .azu-diff-nav-btn { padding: 0 5px; font-size: 11px; }
      .azu-diff-inline-acts .azu-diff-nav-count { padding: 0 5px; font-size: 10.5px; }
      .azu-diff-inline-acts .azu-diff-mode-btn { padding: 2px 7px; font-size: 11px; }
      .azu-diff-inline-acts .azu-diff-discard-btn, .azu-diff-inline-acts .azu-diff-reset-btn { height: 24px; padding: 0 7px; font-size: 11px; display: inline-flex; align-items: center; }
      .azu-diff-merged-body .azu-diff-split-wrap, .azu-diff-merged-body .azu-diff-uni-wrap { margin-top: 0; border-radius: 0; border-left: 0; border-right: 0; border-bottom: 0; }
      :root[data-theme="light"] .azu-diff-mode-btn { background: #f1f5f9; color: #475569; }
      :root[data-theme="light"] .azu-diff-nav-grp { background: #f1f5f9; border-color: rgba(15,23,42,.18); }
      :root[data-theme="light"] .azu-diff-file-nav { background: #f1f5f9; border-color: rgba(2,132,199,.35); }
      :root[data-theme="light"] .azu-diff-file-nav .azu-diff-nav-count { color: #0369a1; }
      :root[data-theme="light"] .azu-diff-tabs-viewport::before { background: linear-gradient(to right, rgba(255,255,255,.96), rgba(255,255,255,0)); }
      :root[data-theme="light"] .azu-diff-tabs-viewport::after { background: linear-gradient(to left, rgba(255,255,255,.96), rgba(255,255,255,0)); }
      :root[data-theme="light"] .azu-diff-tabs-edge { background: #f1f5f9; border-color: rgba(15,23,42,.16); color: #94a3b8; }
      :root[data-theme="light"] .azu-diff-tabs-edge.is-visible { background: #e0f2fe; border-color: rgba(2,132,199,.45); color: #0369a1; }
      :root[data-theme="light"] .azu-diff-tabs-edge.is-visible:hover { background: #bae6fd; border-color: #0284c7; color: #0c4a6e; }
      :root[data-theme="light"] .azu-diff-nav-btn { color: #334155; }
      :root[data-theme="light"] .azu-diff-nav-btn:hover:not(:disabled) { background: #e0f2fe; color: #0369a1; }
      :root[data-theme="light"] .azu-diff-nav-count { color: #64748b; border-color: rgba(15,23,42,.14); }
      :root[data-theme="light"] .azu-diff-discard-btn { border-color: rgba(220,38,38,.4); background: rgba(239,68,68,.08); color: #b91c1c; }
      :root[data-theme="light"] .azu-diff-discard-btn.is-restore { border-color: rgba(2,132,199,.45); background: #e0f2fe; color: #0369a1; }
      :root[data-theme="light"] .azu-diff-banner.is-unapplied { border-color: rgba(220,38,38,.35); background: rgba(239,68,68,.08); color: #b91c1c; }
      :root[data-theme="light"] .azu-diff-banner.is-discarded { border-color: rgba(217,119,6,.35); background: rgba(245,158,11,.1); color: #b45309; }
      :root[data-theme="light"] .azu-diff-hl-del { background: rgba(239,68,68,.30); color: #7f1d1d; }
      :root[data-theme="light"] .azu-diff-hl-add { background: rgba(16,185,129,.30); color: #064e3b; }
      :root[data-theme="light"] .azu-diff-uni-wrap { background: #f8fafc; border-color: rgba(15,23,42,.15); }
      :root[data-theme="light"] .azu-diff-uni { color: #0f172a; }
      :root[data-theme="light"] .azu-diff-uni td.azu-diff-act { background: #f1f5f9; border-right-color: rgba(15,23,42,.12); }
      :root[data-theme="light"] .azu-diff-uni td.azu-diff-ln { background: #f1f5f9; color: #64748b; border-right-color: rgba(15,23,42,.12); }
      :root[data-theme="light"] .azu-diff-uni td.azu-diff-sign.is-del { color: #dc2626; }
      :root[data-theme="light"] .azu-diff-uni td.azu-diff-sign.is-add { color: #059669; }
      :root[data-theme="light"] .azu-diff-mode-btn.active { background: #e0f2fe; color: #0369a1; }
      :root[data-theme="light"] .azu-diff-split-wrap { background: #f8fafc; border-color: rgba(15,23,42,.15); }
      :root[data-theme="light"] .azu-diff-split { color: #0f172a; }
      :root[data-theme="light"] .azu-diff-split td.azu-diff-ln { background: #f1f5f9; color: #64748b; border-right-color: rgba(15,23,42,.12); }
      :root[data-theme="light"] .azu-diff-split td.azu-diff-code { border-right-color: rgba(15,23,42,.12); }
      :root[data-theme="light"] .azu-diff-split td.azu-diff-sign { background: #f8fafc; color: #94a3b8; border-right-color: rgba(15,23,42,.1); }
      :root[data-theme="light"] .azu-diff-split td.azu-diff-sign.is-del { color: #dc2626; background: rgba(239,68,68,.15); }
      :root[data-theme="light"] .azu-diff-split td.azu-diff-sign.is-add { color: #059669; background: rgba(16,185,129,.15); }
      :root[data-theme="light"] .azu-diff-split td.azu-diff-empty-cell, :root[data-theme="light"] .azu-diff-split td.azu-diff-sign.is-empty { background: repeating-linear-gradient(-45deg, rgba(15,23,42,.08) 0, rgba(15,23,42,.08) 2px, transparent 2px, transparent 7px), #f1f5f9; }
      :root[data-theme="light"] .azu-diff-split tr.is-del-only td.azu-diff-empty-cell { box-shadow: inset -3px 0 0 rgba(220,38,38,.75); }
      :root[data-theme="light"] .azu-diff-code.azu-diff-del.is-blank { background: rgba(239,68,68,.18); box-shadow: inset 2px 0 0 rgba(220,38,38,.55); }
      :root[data-theme="light"] .azu-diff-code.azu-diff-add.is-blank { background: rgba(16,185,129,.18); box-shadow: inset 2px 0 0 rgba(5,150,105,.55); }
      :root[data-theme="light"] .azu-diff-split td.azu-diff-act { background: #f1f5f9; border-right-color: rgba(15,23,42,.12); }
      :root[data-theme="light"] .azu-diff-revert-btn { background: #ffffff; color: #334155; border-color: rgba(15,23,42,.22); }
      :root[data-theme="light"] .azu-diff-revert-btn:hover { background: #e0f2fe; border-color: #0284c7; color: #0369a1; }
      :root[data-theme="light"] .azu-diff-split thead th { background: #f1f5f9; color: #475569; border-bottom-color: rgba(15,23,42,.15); border-right-color: rgba(15,23,42,.12); }
      :root[data-theme="light"] .azu-diff-badge.reverted { color: #0369a1; border-color: rgba(2,132,199,.35); background: rgba(2,132,199,.1); }
      :root[data-theme="light"] .azu-diff-banner.is-reverted { border-color: rgba(2,132,199,.35); background: #e0f2fe; color: #0369a1; }
      :root[data-theme="light"] .azu-diff-reset-btn { border-color: rgba(2,132,199,.4); background: #e0f2fe; color: #0369a1; }
      :root[data-theme="light"] .azu-diff-reset-btn:hover { background: #bae6fd; border-color: #0284c7; }
      .azu-diff-empty { padding: 12px; border-radius: 8px; border: 1px dashed rgba(148,163,184,.28); color: #94a3b8; font-size: 12.5px; text-align: center; }
      .azu-diff-preview-box { flex: 0 0 auto; margin-bottom: 10px; padding: 10px 12px; border-radius: 8px; border: 1px solid rgba(56,189,248,.3); background: rgba(56,189,248,.06); font-size: 12.5px; }
      .azu-diff-backdrop { position: fixed; inset: 0; background: rgba(2,6,23,.76); z-index: 9990; display: flex; align-items: center; justify-content: center; padding: 18px; }
      .azu-diff-dialog { width: min(1040px, 95vw); height: min(86vh, 780px); height: min(86dvh, 780px); max-height: 90vh; display: flex; flex-direction: column; background: #0f172a; color: #e2e8f0; border: 1px solid rgba(148,163,184,.3); border-radius: 12px; box-shadow: 0 20px 50px rgba(0,0,0,.55); overflow: hidden; }
      .azu-diff-head { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; border-bottom: 1px solid rgba(148,163,184,.2); }
      .azu-diff-head h3 { margin: 0; font-size: 15px; }
      .azu-diff-sub { font-size: 12px; color: #94a3b8; margin-top: 2px; }
      .azu-diff-body { padding: 12px 16px; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
      .azu-diff-foot { flex: 0 0 auto; display: flex; justify-content: flex-end; gap: 8px; padding: 10px 16px; border-top: 1px solid rgba(148,163,184,.2); }
      .azu-diff-tab { transition: border-color .15s ease, background .15s ease, color .15s ease; }
      .azu-diff-tab:hover { border-color: #38bdf8; color: #f8fafc; background: rgba(56,189,248,.1); }
      .azu-diff-dialog .azu-diff-btn { padding: 6px 13px; border-radius: 7px; border: 1px solid rgba(148,163,184,.35) !important; background: #1e293b !important; color: #f1f5f9 !important; font: 600 12.5px/1.3 system-ui, sans-serif; cursor: pointer; transition: background .15s ease, border-color .15s ease, filter .15s ease; }
      .azu-diff-dialog .azu-diff-btn:hover:not(:disabled) { border-color: #38bdf8 !important; background: #263449 !important; }
      .azu-diff-dialog .azu-diff-btn.primary { background: #38bdf8 !important; color: #020617 !important; border-color: #38bdf8 !important; }
      .azu-diff-dialog .azu-diff-btn.primary:hover:not(:disabled) { background: #7dd3fc !important; border-color: #7dd3fc !important; }
      .azu-diff-dialog .azu-diff-btn:disabled { opacity: .55; cursor: not-allowed; }
      :root[data-theme="light"] .azu-diff-dialog { background: #ffffff; color: #0f172a; border-color: rgba(15,23,42,.18); }
      :root[data-theme="light"] .azu-diff-pre { background: #f8fafc; color: #0f172a; border-color: rgba(15,23,42,.15); }
      :root[data-theme="light"] .azu-diff-add { color: #0f172a; background: rgba(16,185,129,.11); }
      :root[data-theme="light"] .azu-diff-del { color: #0f172a; background: rgba(239,68,68,.11); }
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
      .azu-diff-rev-list { width: 300px; flex-shrink: 0; min-height: 0; border-right: 1px solid var(--border, #263248); overflow-y: auto; scrollbar-gutter: stable; overscroll-behavior: contain; padding: 10px; display: flex; flex-direction: column; gap: 8px; background: rgba(2,6,23,.28); scrollbar-width: thin; scrollbar-color: rgba(148,163,184,.4) transparent; }
      .azu-diff-rev-pane { flex: 1; min-width: 0; min-height: 0; overflow-y: auto; scrollbar-gutter: stable; overscroll-behavior: contain; padding: 14px 16px; scrollbar-width: thin; scrollbar-color: rgba(148,163,184,.4) transparent; }
      .azu-diff-rev-list::-webkit-scrollbar, .azu-diff-rev-pane::-webkit-scrollbar { width: 8px; height: 8px; }
      .azu-diff-rev-list::-webkit-scrollbar-track, .azu-diff-rev-pane::-webkit-scrollbar-track { background: transparent; }
      .azu-diff-rev-list::-webkit-scrollbar-thumb, .azu-diff-rev-pane::-webkit-scrollbar-thumb { background: rgba(148,163,184,.35); border-radius: 999px; }
      .azu-diff-rev-list::-webkit-scrollbar-thumb:hover, .azu-diff-rev-pane::-webkit-scrollbar-thumb:hover { background: rgba(148,163,184,.6); }
      .azu-diff-rev-item { flex-shrink: 0; padding: 8px 10px; border-radius: 8px; cursor: pointer; border: 1px solid var(--border, #263248); background: var(--panel, #0f172a); display: flex; flex-direction: column; gap: 5px; transition: border-color .15s ease, background .15s ease; }
      .azu-diff-rev-item:hover { border-color: rgba(56,189,248,.6); }
      .azu-diff-rev-item.is-selected { border-color: var(--accent, #38bdf8); background: rgba(56,189,248,.12); }
      .azu-diff-rev-pane .azu-diff-pre,
      .azu-diff-rev-pane .azu-diff-uni-wrap,
      .azu-diff-rev-pane .azu-diff-split-wrap,
      .azu-diff-no-inner-scroll .azu-diff-pre,
      .azu-diff-no-inner-scroll .azu-diff-uni-wrap,
      .azu-diff-no-inner-scroll .azu-diff-split-wrap,
      .azu-modal-body .azu-diff-pre,
      .azu-modal-body .azu-diff-uni-wrap,
      .azu-modal-body .azu-diff-split-wrap { max-height: none; overflow-x: auto; overflow-y: hidden; }
      .azu-diff-rev-sec { margin-bottom: 16px; border: 1px solid var(--border, #263248); border-radius: 10px; overflow: clip; background: rgba(15,23,42,.55); }
      .azu-diff-rev-sec-hdr { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--border, #263248); background: var(--panel-2, #111c33); position: sticky; top: 0; z-index: 2; }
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
      return { rel_path: relPath, status: "unchanged", has_changes: false, added: 0, removed: 0, diff_text: "", old_text: oldExists ? aNorm : null, new_text: newExists ? bNorm : null };
    }
    const status = !oldExists && newExists ? "added" : (oldExists && !newExists ? "deleted" : "modified");
    const a = oldExists ? (aNorm === "" ? [] : aNorm.split("\n")) : [];
    const b = newExists ? (bNorm === "" ? [] : bNorm.split("\n")) : [];

    // Trim common prefix & suffix in O(min(m, n)) before running LCS on the changed middle slice
    let pre = 0;
    const minLen = Math.min(a.length, b.length);
    while (pre < minLen && a[pre] === b[pre]) pre++;
    let suf = 0;
    while (suf < (minLen - pre) && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;

    const ops = [];
    for (let k = 0; k < pre; k++) ops.push([" ", a[k], k + 1, k + 1]);

    const midA = a.slice(pre, a.length - suf);
    const midB = b.slice(pre, b.length - suf);
    const m = midA.length, n = midB.length;
    if (m * n <= 250000) {
      const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
      for (let i = m - 1; i >= 0; i--) {
        for (let j = n - 1; j >= 0; j--) {
          dp[i][j] = midA[i] === midB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
      let i = 0, j = 0;
      while (i < m && j < n) {
        if (midA[i] === midB[j]) { ops.push([" ", midA[i], pre + i + 1, pre + j + 1]); i++; j++; }
        else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push(["-", midA[i], pre + i + 1, pre + j + 1]); i++; }
        else { ops.push(["+", midB[j], pre + i + 1, pre + j + 1]); j++; }
      }
      while (i < m) { ops.push(["-", midA[i], pre + i + 1, pre + j + 1]); i++; }
      while (j < n) { ops.push(["+", midB[j], pre + i + 1, pre + j + 1]); j++; }
    } else {
      midA.forEach((ln, idx) => ops.push(["-", ln, pre + idx + 1, pre + 1]));
      midB.forEach((ln, idx) => ops.push(["+", ln, pre + m + 1, pre + idx + 1]));
    }

    for (let k = 0; k < suf; k++) {
      const ai = a.length - suf + k;
      const bi = b.length - suf + k;
      ops.push([" ", a[ai], ai + 1, bi + 1]);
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
      old_text: oldExists ? aNorm : null,
      new_text: newExists ? bNorm : null,
    };
  }

  function tx(s) { return (typeof window.azuTranslateText === 'function' && s) ? window.azuTranslateText(s) : s; }

  function uiStr(key, fallback) {
    return window.azuUiString(key, fallback);
  }

  function tokenizeDiffLine(str) {
    return String(str || "").match(/\s+|[A-Za-z0-9_]+|./g) || [];
  }

  function highlightLinePair(oldLine, newLine) {
    const a = String(oldLine ?? "");
    const b = String(newLine ?? "");
    if (!a || !b || a === b) return [esc(a) || " ", esc(b) || " "];
    const tokA = tokenizeDiffLine(a);
    const tokB = tokenizeDiffLine(b);
    let pre = 0;
    const minLen = Math.min(tokA.length, tokB.length);
    while (pre < minLen && tokA[pre] === tokB[pre]) pre++;
    let suf = 0;
    while (suf < (minLen - pre) && tokA[tokA.length - 1 - suf] === tokB[tokB.length - 1 - suf]) suf++;

    const midA = tokA.slice(pre, tokA.length - suf);
    const midB = tokB.slice(pre, tokB.length - suf);
    const m = midA.length, n = midB.length;
    const preHtml = esc(tokA.slice(0, pre).join(""));
    const sufHtml = esc(tokA.slice(tokA.length - suf).join(""));

    if (m === 0 && n === 0) return [esc(a) || " ", esc(b) || " "];
    const refineInlineSegment = (delStr, addStr) => {
      if (delStr && addStr) {
        let cp = 0;
        const cMin = Math.min(delStr.length, addStr.length);
        while (cp < cMin && delStr.charCodeAt(cp) === addStr.charCodeAt(cp)) cp++;
        let cs = 0;
        while (cs < (cMin - cp) && delStr.charCodeAt(delStr.length - 1 - cs) === addStr.charCodeAt(addStr.length - 1 - cs)) cs++;
        if (cp > 0 || cs > 0) {
          const pH = esc(delStr.slice(0, cp));
          const sH = cs ? esc(delStr.slice(delStr.length - cs)) : "";
          const dM = delStr.slice(cp, delStr.length - cs);
          const aM = addStr.slice(cp, addStr.length - cs);
          return [
            pH + (dM ? `<span class="azu-diff-hl-del">${esc(dM)}</span>` : "") + sH,
            pH + (aM ? `<span class="azu-diff-hl-add">${esc(aM)}</span>` : "") + sH,
          ];
        }
      }
      return [
        delStr ? `<span class="azu-diff-hl-del">${esc(delStr)}</span>` : "",
        addStr ? `<span class="azu-diff-hl-add">${esc(addStr)}</span>` : "",
      ];
    };

    if (m === 0 || n === 0 || m * n > 16000) {
      if (pre + suf === 0) return [esc(a) || " ", esc(b) || " "];
      const [lMid, rMid] = refineInlineSegment(midA.join(""), midB.join(""));
      return [preHtml + lMid + sufHtml || " ", preHtml + rMid + sufHtml || " "];
    }

    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        dp[i][j] = midA[i] === midB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const lParts = [];
    const rParts = [];
    let delAcc = "";
    let addAcc = "";
    let eqCount = pre + suf;
    const flushDiff = () => {
      if (!delAcc && !addAcc) return;
      const [lh, rh] = refineInlineSegment(delAcc, addAcc);
      if (lh) lParts.push(lh);
      if (rh) rParts.push(rh);
      delAcc = "";
      addAcc = "";
    };
    let i = 0, j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        flushDiff();
        const eqEsc = esc(midA[i]);
        lParts.push(eqEsc);
        rParts.push(eqEsc);
        eqCount++;
        i++; j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        delAcc += midA[i++];
      } else {
        addAcc += midB[j++];
      }
    }
    while (i < m) delAcc += midA[i++];
    while (j < n) addAcc += midB[j++];
    flushDiff();

    if (eqCount === 0) return [esc(a) || " ", esc(b) || " "];
    return [preHtml + lParts.join("") + sufHtml || " ", preHtml + rParts.join("") + sufHtml || " "];
  }

  function revertDiffBlock(oldText, newText, diffText, blockIdx) {
    const oldNorm = oldText === null || oldText === undefined ? "" : normText(oldText);
    const newNorm = newText === null || newText === undefined ? "" : normText(newText);
    const lines = String(diffText || "").replace(/\r\n/g, "\n").split("\n");
    const blocks = [];
    let rightNo = 1;
    let delBuf = [];
    let addBuf = [];
    let blockRightStart = 1;
    const flush = () => {
      if (!delBuf.length && !addBuf.length) return;
      blocks.push({ rightStart: blockRightStart, delLines: delBuf.slice(), addLines: addBuf.slice() });
      rightNo += addBuf.length;
      delBuf = [];
      addBuf = [];
    };
    for (const line of lines) {
      if (line.startsWith("--- ") || line.startsWith("+++ ") || line.startsWith("\\")) continue;
      const hm = line.match(/^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/);
      if (hm) {
        flush();
        rightNo = Math.max(1, parseInt(hm[2], 10) || 1);
        continue;
      }
      if (line.startsWith("-")) {
        if (!delBuf.length && !addBuf.length) blockRightStart = rightNo;
        delBuf.push(line.slice(1));
        continue;
      }
      if (line.startsWith("+")) {
        if (!delBuf.length && !addBuf.length) blockRightStart = rightNo;
        addBuf.push(line.slice(1));
        continue;
      }
      flush();
      if (line.startsWith(" ")) rightNo++;
    }
    flush();
    const blk = blocks[Number(blockIdx)];
    if (!blk) return newNorm;
    const newLines = newNorm === "" ? [] : newNorm.split("\n");
    const insertAt = Math.max(0, Math.min(newLines.length, blk.rightStart - 1));
    newLines.splice(insertAt, blk.addLines.length, ...blk.delLines);
    if (!newLines.length) return "";
    if (oldNorm === "" && newLines.length === 1 && newLines[0] === "") return "";
    let out = newLines.join("\n");
    if (newNorm === "" && oldNorm.endsWith("\n") && !out.endsWith("\n")) out += "\n";
    return out;
  }

  function lineSimilarity(a, b) {
    const sa = String(a ?? "").trim();
    const sb = String(b ?? "").trim();
    if (!sa && !sb) return 0.05;
    if (!sa || !sb) return 0;
    if (sa === sb) return 1;
    const tokA = tokenizeDiffLine(sa);
    const tokB = tokenizeDiffLine(sb);
    const counts = new Map();
    for (const tk of tokA) counts.set(tk, (counts.get(tk) || 0) + 1);
    let inter = 0;
    for (const tk of tokB) {
      const c = counts.get(tk) || 0;
      if (c > 0) { inter++; counts.set(tk, c - 1); }
    }
    const dice = (2 * inter) / Math.max(1, tokA.length + tokB.length);
    let cp = 0;
    const minLen = Math.min(sa.length, sb.length);
    while (cp < minLen && sa.charCodeAt(cp) === sb.charCodeAt(cp)) cp++;
    let cs = 0;
    while (cs < (minLen - cp) && sa.charCodeAt(sa.length - 1 - cs) === sb.charCodeAt(sb.length - 1 - cs)) cs++;
    const charSim = (cp + cs) / Math.max(1, Math.max(sa.length, sb.length));
    return Math.max(dice, charSim);
  }

  function alignBlockLines(delLines, addLines) {
    const m = delLines.length;
    const n = addLines.length;
    if (m === 0) return addLines.map((_, j) => ({ delIdx: null, addIdx: j }));
    if (n === 0) return delLines.map((_, i) => ({ delIdx: i, addIdx: null }));
    if (m * n > 4000) {
      const out = [];
      const k = Math.max(m, n);
      for (let i = 0; i < k; i++) out.push({ delIdx: i < m ? i : null, addIdx: i < n ? i : null });
      return out;
    }
    const MIN_SIM = 0.28;
    const sim = Array.from({ length: m }, (_, i) => {
      const row = new Float32Array(n);
      for (let j = 0; j < n; j++) row[j] = lineSimilarity(delLines[i], addLines[j]);
      return row;
    });
    const dp = Array.from({ length: m + 1 }, () => new Float32Array(n + 1));
    const act = Array.from({ length: m + 1 }, () => new Uint8Array(n + 1)); // 1=del, 2=add, 3=pair
    for (let i = m; i >= 0; i--) {
      for (let j = n; j >= 0; j--) {
        if (i === m && j === n) continue;
        let best = -1;
        let move = 1;
        if (i < m && dp[i + 1][j] > best) { best = dp[i + 1][j]; move = 1; }
        if (j < n && dp[i][j + 1] > best) { best = dp[i][j + 1]; move = 2; }
        if (i < m && j < n) {
          const s = sim[i][j];
          const bothBlank = !String(delLines[i] ?? "").trim() && !String(addLines[j] ?? "").trim();
          if (s >= MIN_SIM || bothBlank) {
            const cand = s + dp[i + 1][j + 1];
            if (cand >= best) { best = cand; move = 3; }
          }
        }
        dp[i][j] = best;
        act[i][j] = move;
      }
    }
    const out = [];
    let i = 0, j = 0;
    while (i < m || j < n) {
      const mv = act[i][j];
      if (mv === 3 && i < m && j < n) { out.push({ delIdx: i++, addIdx: j++ }); }
      else if (mv === 2 && j < n) { out.push({ delIdx: null, addIdx: j++ }); }
      else if (i < m) { out.push({ delIdx: i++, addIdx: null }); }
      else { out.push({ delIdx: null, addIdx: j++ }); }
    }
    return out;
  }

  function renderSplitDiffHtml(diffText, opts = {}) {
    const allowRevert = Boolean(opts && opts.allowRevert);
    const revertTitle = esc(uiStr("diffRevertBlock", "Revert this block"));
    const delTitle = esc(uiStr("diffDelLine", "Deleted line"));
    const addTitle = esc(uiStr("diffAddLine", "Added line"));
    const lines = String(diffText).replace(/\r\n/g, "\n").split("\n");
    const rows = [];
    let leftNo = 1, rightNo = 1;
    let delBuf = [], addBuf = [];
    let chgIdx = 0;
    const colSpan = allowRevert ? 7 : 6;
    const flush = () => {
      if (!delBuf.length && !addBuf.length) return;
      const pairs = alignBlockLines(delBuf, addBuf);
      const blockId = chgIdx++;
      for (let i = 0; i < pairs.length; i++) {
        const pr = pairs[i];
        const hasL = pr.delIdx !== null;
        const hasR = pr.addIdx !== null;
        const lRaw = hasL ? delBuf[pr.delIdx] : "";
        const rRaw = hasR ? addBuf[pr.addIdx] : "";
        const lLn = hasL ? String(leftNo++) : "";
        const rLn = hasR ? String(rightNo++) : "";
        const lBlank = hasL && lRaw.trim() === "";
        const rBlank = hasR && rRaw.trim() === "";
        let lHtml = hasL ? (esc(lRaw) || " ") : "";
        let rHtml = hasR ? (esc(rRaw) || " ") : "";
        if (hasL && hasR) [lHtml, rHtml] = highlightLinePair(lRaw, rRaw);
        const lTd = hasL
          ? `<td class="azu-diff-ln">${lLn}</td><td class="azu-diff-sign is-del" title="${delTitle}">-</td><td class="azu-diff-code azu-diff-del${lBlank ? " is-blank" : ""}"${lBlank ? ` title="${delTitle}"` : ""}>${lHtml}</td>`
          : `<td class="azu-diff-ln"></td><td class="azu-diff-sign is-empty"></td><td class="azu-diff-code azu-diff-empty-cell"></td>`;
        const actTd = allowRevert
          ? (i === 0
            ? `<td class="azu-diff-act"><button type="button" class="azu-diff-revert-btn" data-azu-revert-block="${blockId}" data-azu-ui-title="diffRevertBlock" data-azu-ui-title-fb="Revert this block" title="${revertTitle}">&#8594;</button></td>`
            : `<td class="azu-diff-act"></td>`)
          : "";
        const rTd = hasR
          ? `<td class="azu-diff-ln">${rLn}</td><td class="azu-diff-sign is-add" title="${addTitle}">+</td><td class="azu-diff-code azu-diff-add${rBlank ? " is-blank" : ""}"${rBlank ? ` title="${addTitle}"` : ""}>${rHtml}</td>`
          : `<td class="azu-diff-ln"></td><td class="azu-diff-sign is-empty"></td><td class="azu-diff-code azu-diff-empty-cell"></td>`;
        const rowCls = (hasL && !hasR) ? ' class="is-del-only"' : "";
        const chgAttr = (i === 0 ? ` data-azu-change-idx="${blockId}"` : "") + ` data-azu-change-block="${blockId}"`;
        rows.push(`<tr${rowCls}${chgAttr}>${lTd}${actTd}${rTd}</tr>`);
      }
      delBuf = [];
      addBuf = [];
    };
    for (const line of lines) {
      if (line.startsWith("--- ") || line.startsWith("+++ ") || line.startsWith("\\")) continue;
      const hm = line.match(/^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@(.*)$/);
      if (hm) {
        flush();
        leftNo = parseInt(hm[1], 10) || 1;
        rightNo = parseInt(hm[2], 10) || 1;
        rows.push(`<tr class="azu-diff-split-hunk"><td colspan="${colSpan}">${esc(line)}</td></tr>`);
        continue;
      }
      if (line.startsWith("-")) { delBuf.push(line.slice(1)); continue; }
      if (line.startsWith("+")) { addBuf.push(line.slice(1)); continue; }
      flush();
      const txt = line.startsWith(" ") ? line.slice(1) : line;
      if (line === "") continue;
      const actEmpty = allowRevert ? `<td class="azu-diff-act"></td>` : "";
      rows.push(
        `<tr><td class="azu-diff-ln">${leftNo++}</td><td class="azu-diff-sign"> </td><td class="azu-diff-code">${esc(txt) || " "}</td>` +
        actEmpty +
        `<td class="azu-diff-ln">${rightNo++}</td><td class="azu-diff-sign"> </td><td class="azu-diff-code">${esc(txt) || " "}</td></tr>`
      );
    }
    flush();
    const colGroup = allowRevert
      ? `<colgroup><col class="ln"><col class="sign"><col class="code"><col class="act"><col class="ln"><col class="sign"><col class="code"></colgroup>`
      : `<colgroup><col class="ln"><col class="sign"><col class="code"><col class="ln"><col class="sign"><col class="code"></colgroup>`;
    const oldHdr = esc((opts && opts.oldLabel) ? opts.oldLabel : uiStr("diffColOld", "Current (Disk)"));
    const newHdr = esc((opts && opts.newLabel) ? opts.newLabel : uiStr("diffColNew", "Incoming (New)"));
    const actTh = allowRevert ? `<th class="azu-diff-th-act" title="${revertTitle}">&#8594;</th>` : "";
    const theadHtml = `<thead><tr><th colspan="3">${oldHdr}</th>${actTh}<th colspan="3">${newHdr}</th></tr></thead>`;
    return `<div translate="no" class="azu-diff-split-wrap"><table class="azu-diff-split${allowRevert ? " has-act" : ""}">` +
      colGroup + theadHtml + `<tbody>${rows.join("")}</tbody></table></div>`;
  }

  function renderUnifiedDiffHtml(diffText, opts = {}) {
    const allowRevert = Boolean(opts && opts.allowRevert);
    const revertTitle = esc(uiStr("diffRevertBlock", "Revert this block"));
    const delTitle = esc(uiStr("diffDelLine", "Deleted line"));
    const addTitle = esc(uiStr("diffAddLine", "Added line"));
    const lines = String(diffText).replace(/\r\n/g, "\n").split("\n");
    const rows = [];
    let leftNo = 1, rightNo = 1;
    let delBuf = [], addBuf = [];
    let chgIdx = 0;
    const colSpan = allowRevert ? 5 : 4;
    const flush = () => {
      if (!delBuf.length && !addBuf.length) return;
      const blockId = chgIdx++;
      const pairs = alignBlockLines(delBuf, addBuf);
      const delHtmls = delBuf.map((ln) => esc(ln) || " ");
      const addHtmls = addBuf.map((ln) => esc(ln) || " ");
      for (const pr of pairs) {
        if (pr.delIdx !== null && pr.addIdx !== null) {
          const [lh, rh] = highlightLinePair(delBuf[pr.delIdx], addBuf[pr.addIdx]);
          delHtmls[pr.delIdx] = lh;
          addHtmls[pr.addIdx] = rh;
        }
      }
      let firstRow = true;
      const makeActTd = () => {
        if (!allowRevert) return "";
        if (firstRow) {
          return `<td class="azu-diff-act"><button type="button" class="azu-diff-revert-btn" data-azu-revert-block="${blockId}" data-azu-ui-title="diffRevertBlock" data-azu-ui-title-fb="Revert this block" title="${revertTitle}">&#8595;</button></td>`;
        }
        return `<td class="azu-diff-act"></td>`;
      };
      for (let i = 0; i < delBuf.length; i++) {
        const chgAttr = (firstRow ? ` data-azu-change-idx="${blockId}"` : "") + ` data-azu-change-block="${blockId}"`;
        const actTd = makeActTd();
        const isBlank = delBuf[i].trim() === "";
        firstRow = false;
        rows.push(
          `<tr${chgAttr}>${actTd}<td class="azu-diff-ln">${leftNo++}</td><td class="azu-diff-ln"></td>` +
          `<td class="azu-diff-sign is-del azu-diff-del" title="${delTitle}">-</td><td class="azu-diff-code azu-diff-del${isBlank ? " is-blank" : ""}"${isBlank ? ` title="${delTitle}"` : ""}>${delHtmls[i]}</td></tr>`
        );
      }
      for (let i = 0; i < addBuf.length; i++) {
        const chgAttr = (firstRow ? ` data-azu-change-idx="${blockId}"` : "") + ` data-azu-change-block="${blockId}"`;
        const actTd = makeActTd();
        const isBlank = addBuf[i].trim() === "";
        firstRow = false;
        rows.push(
          `<tr${chgAttr}>${actTd}<td class="azu-diff-ln"></td><td class="azu-diff-ln">${rightNo++}</td>` +
          `<td class="azu-diff-sign is-add azu-diff-add" title="${addTitle}">+</td><td class="azu-diff-code azu-diff-add${isBlank ? " is-blank" : ""}"${isBlank ? ` title="${addTitle}"` : ""}>${addHtmls[i]}</td></tr>`
        );
      }
      delBuf = [];
      addBuf = [];
    };
    for (const line of lines) {
      if (line.startsWith("--- ") || line.startsWith("+++ ") || line.startsWith("\\")) continue;
      const hm = line.match(/^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@(.*)$/);
      if (hm) {
        flush();
        leftNo = parseInt(hm[1], 10) || 1;
        rightNo = parseInt(hm[2], 10) || 1;
        rows.push(`<tr class="azu-diff-split-hunk"><td colspan="${colSpan}">${esc(line)}</td></tr>`);
        continue;
      }
      if (line.startsWith("-")) { delBuf.push(line.slice(1)); continue; }
      if (line.startsWith("+")) { addBuf.push(line.slice(1)); continue; }
      flush();
      const txt = line.startsWith(" ") ? line.slice(1) : line;
      if (line === "") continue;
      const actEmpty = allowRevert ? `<td class="azu-diff-act"></td>` : "";
      rows.push(
        `<tr>${actEmpty}<td class="azu-diff-ln">${leftNo++}</td><td class="azu-diff-ln">${rightNo++}</td>` +
        `<td class="azu-diff-sign"> </td><td class="azu-diff-code">${esc(txt) || " "}</td></tr>`
      );
    }
    flush();
    const colGroup = allowRevert
      ? `<colgroup><col class="act"><col class="ln"><col class="ln"><col class="sign"><col class="code"></colgroup>`
      : `<colgroup><col class="ln"><col class="ln"><col class="sign"><col class="code"></colgroup>`;
    return `<div translate="no" class="azu-diff-uni-wrap"><table class="azu-diff-uni">` +
      colGroup + `<tbody>${rows.join("")}</tbody></table></div>`;
  }

  function renderDiffHtml(diffText, mode = "unified", opts = {}) {
    if (!diffText || !diffText.trim()) {
      return `<div class="azu-diff-empty">${esc(uiStr('diffNoChanges', '(Identical to disk; no changes)'))}</div>`;
    }
    if (mode === "split") return renderSplitDiffHtml(diffText, opts);
    return renderUnifiedDiffHtml(diffText, opts);
  }

  const STATUS_LABELS = { added: "Added", modified: "Modified", deleted: "Deleted", unchanged: "Unchanged" };

  function getSavedDiffMode(fallback) {
    try { return localStorage.getItem("azu_diff_view_mode") || fallback; } catch (_) { return fallback; }
  }

  function scrollChildIntoContainer(scroller, target, align) {
    if (!scroller || !target) return;
    const sRect = scroller.getBoundingClientRect();
    const tRect = target.getBoundingClientRect();
    const offset = align === "start"
      ? 8
      : Math.max(0, (scroller.clientHeight - tRect.height) / 2);
    const nextTop = scroller.scrollTop + (tRect.top - sRect.top) - offset;
    scroller.scrollTo({ top: Math.max(0, nextTop), behavior: "smooth" });
  }

  function resolveDiffScroller(container) {
    const inner = container && container.querySelector(".azu-diff-split-wrap, .azu-diff-uni-wrap, .azu-diff-pre");
    if (inner) {
      const ovY = getComputedStyle(inner).overflowY;
      if ((ovY === "auto" || ovY === "scroll") && inner.scrollHeight > inner.clientHeight + 2) {
        return inner;
      }
    }
    let cur = container ? container.parentElement : null;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const ovY = getComputedStyle(cur).overflowY;
      if ((ovY === "auto" || ovY === "scroll") && cur.scrollHeight > cur.clientHeight + 2) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return inner;
  }

  function renderFileDiffs(container, fileDiffs, opts = {}) {
    ensureStyles();
    if (!container) return { rerender: () => {}, getDiscarded: () => [] };
    if (opts.fillHeight) container.classList.add("azu-diff-fill");
    if (opts.noInnerScroll) container.classList.add("azu-diff-no-inner-scroll");
    const toolbarTarget = (opts && opts.toolbarTarget && typeof opts.toolbarTarget.querySelector === "function") ? opts.toolbarTarget : null;
    const barRoot = toolbarTarget || container;
    container.classList.toggle("azu-diff-merged-body", Boolean(toolbarTarget));
    const list = (fileDiffs || []).filter((f) => f && f.has_changes !== false);
    if (!list.length) {
      if (toolbarTarget) toolbarTarget.innerHTML = "";
      container.innerHTML = `<div class="azu-diff-empty">${esc(opts.emptyText || uiStr("diffEmpty", "No differences found."))}</div>`;
      return { rerender: () => {}, getDiscarded: () => [], resetAllReverts: () => {} };
    }
    list.forEach((f) => {
      if (!f._orig) {
        f._orig = {
          new_text: f.new_text,
          diff_text: f.diff_text,
          added: f.added,
          removed: f.removed,
          has_changes: f.has_changes,
          status: f.status,
        };
      }
      if (typeof f._revertCount !== "number") f._revertCount = 0;
    });
    const restoreFileOrig = (f) => {
      if (!f || !f._orig) return false;
      const hadRevert = (f._revertCount || 0) > 0;
      f.new_text = f._orig.new_text;
      f.diff_text = f._orig.diff_text;
      f.added = f._orig.added;
      f.removed = f._orig.removed;
      f.has_changes = f._orig.has_changes;
      f.status = f._orig.status;
      f._revertCount = 0;
      return hadRevert;
    };
    let activeIdx = 0;
    let tabRo = null;
    let activeChgIdx = 0;
    let viewMode = opts.mode || getSavedDiffMode("unified");
    if (viewMode !== "split" && viewMode !== "unified") viewMode = "unified";
    const discardedSet = opts.discardedSet instanceof Set ? opts.discardedSet : new Set();
    const isUnappliedFn = typeof opts.isUnapplied === "function" ? opts.isUnapplied : () => false;
    const onDiscardChange = typeof opts.onDiscardChange === "function" ? opts.onDiscardChange : () => {};
    const onDiscardClick = typeof opts.onDiscardClick === "function" ? opts.onDiscardClick : null;
    const onFileChange = typeof opts.onFileChange === "function" ? opts.onFileChange : null;

    const jumpToChange = (delta, reset) => {
      const chgEls = Array.from(container.querySelectorAll("[data-azu-change-idx]"));
      const countEl = barRoot.querySelector(".azu-diff-nav-grp .azu-diff-nav-count");
      const prevBtn = barRoot.querySelector("[data-azu-chg-dir='-1']");
      const nextBtn = barRoot.querySelector("[data-azu-chg-dir='1']");
      container.querySelectorAll(".is-active-change").forEach((el) => el.classList.remove("is-active-change"));
      if (!chgEls.length) {
        if (countEl) countEl.textContent = "0/0";
        if (prevBtn) prevBtn.disabled = true;
        if (nextBtn) nextBtn.disabled = true;
        return;
      }
      if (reset) activeChgIdx = Math.min(activeChgIdx, chgEls.length - 1);
      else activeChgIdx = (activeChgIdx + delta + chgEls.length) % chgEls.length;
      const target = chgEls[activeChgIdx];
      const blkId = target.getAttribute("data-azu-change-idx");
      const blkRows = blkId ? Array.from(container.querySelectorAll(`[data-azu-change-block="${blkId}"]`)) : [];
      (blkRows.length ? blkRows : [target]).forEach((el) => el.classList.add("is-active-change"));
      if (countEl) countEl.textContent = `${activeChgIdx + 1}/${chgEls.length}`;
      if (prevBtn) prevBtn.disabled = chgEls.length <= 1;
      if (nextBtn) nextBtn.disabled = chgEls.length <= 1;
      if (!reset) {
        const scroller = resolveDiffScroller(container);
        scrollChildIntoContainer(scroller, target, "center");
      }
    };

    const render = (preserveScrollTop = null) => {
      const prevTabsEl = container.querySelector(".azu-diff-tabs");
      const prevTabScrollLeft = prevTabsEl ? prevTabsEl.scrollLeft : null;
      const cur = list[activeIdx] || list[0];
      const tabsHtml = list.map((f, idx) => {
        const st = f.status || "modified";
        const unapplied = isUnappliedFn(f);
        const discarded = !unapplied && discardedSet.has(f.rel_path);
        let badgeCls = st;
        let badgeText = uiStr("status_" + st, STATUS_LABELS[st] || st);
        if (unapplied) {
          badgeCls = "err";
          badgeText = uiStr("status_unapplied", "Not Applied");
        } else if (discarded) {
          badgeCls = "discarded";
          badgeText = uiStr("status_discarded", "Discarded");
        } else if (f.has_changes === false && (f._revertCount || 0) > 0) {
          badgeCls = "reverted";
          badgeText = uiStr("status_reverted", "Reverted");
        }
        const tabCls = "azu-diff-tab" +
          (idx === activeIdx ? " active" : "") +
          (unapplied ? " is-unapplied" : "") +
          (discarded ? " is-discarded" : "");
        return `<button type="button" class="${tabCls}" data-azu-diff-idx="${idx}">` +
          `<span class="azu-diff-badge ${esc(badgeCls)}">${esc(badgeText)}</span>` +
          `<span>${esc(f.rel_path || f.path || "")}</span>` +
          `<span class="azu-diff-stat-add">+${Number(f.added || 0)}</span>` +
          `<span class="azu-diff-stat-del">-${Number(f.removed || 0)}</span>` +
          `</button>`;
      }).join("");

      const curUnapplied = isUnappliedFn(cur);
      const curDiscarded = !curUnapplied && discardedSet.has(cur.rel_path);
      const canRevert = opts.allowRevertBlock !== false && !curUnapplied && !curDiscarded &&
        (typeof cur.old_text === "string" || cur.old_text === null) &&
        (typeof cur.new_text === "string" || cur.new_text === null) &&
        cur.has_changes !== false;
      const navHtml = `<div class="azu-diff-nav-grp">` +
        `<button type="button" class="azu-diff-nav-btn" data-azu-chg-dir="-1" data-azu-ui-title="diffPrevChange" data-azu-ui-title-fb="Previous change" title="${esc(uiStr("diffPrevChange", "Previous change"))}">&#8593;</button>` +
        `<span class="azu-diff-nav-count">0/0</span>` +
        `<button type="button" class="azu-diff-nav-btn" data-azu-chg-dir="1" data-azu-ui-title="diffNextChange" data-azu-ui-title-fb="Next change" title="${esc(uiStr("diffNextChange", "Next change"))}">&#8595;</button>` +
        `</div>`;
      const curRevCount = cur._revertCount || 0;
      const resetRevHtml = (!curUnapplied && curRevCount > 0)
        ? `<button type="button" class="azu-diff-reset-btn" data-azu-reset-reverts="1">${esc(uiStr("diffResetReverts", "Reset Reverts"))}</button>`
        : "";
      const discardHtml = (opts.allowDiscard && !curUnapplied && cur.has_changes !== false)
        ? `<button type="button" class="azu-diff-discard-btn${curDiscarded ? " is-restore" : ""}" data-azu-discard-toggle="1">${esc(curDiscarded ? uiStr("diffRestoreChanges", "Restore Changes") : uiStr("diffDiscardChanges", "Discard Changes"))}</button>`
        : "";
      const modeHtml = `<div class="azu-diff-mode-grp">` +
        `<button type="button" class="azu-diff-mode-btn${viewMode === "unified" ? " active" : ""}" data-azu-diff-mode="unified">${esc(uiStr("diffModeUnified", "Unified"))}</button>` +
        `<button type="button" class="azu-diff-mode-btn${viewMode === "split" ? " active" : ""}" data-azu-diff-mode="split">${esc(uiStr("diffModeSplit", "Side-by-Side"))}</button>` +
        `</div>`;
      let bannerHtml = "";
      if (curUnapplied) {
        bannerHtml = `<div class="azu-diff-banner is-unapplied">${esc(uiStr("diffUnappliedBanner", 'Existing file: check "Allow modifying existing workflows" below to apply this change.'))}</div>`;
      } else if (curDiscarded) {
        bannerHtml = `<div class="azu-diff-banner is-discarded">${esc(uiStr("diffDiscardedBanner", "Changes discarded: this file will not be written or backed up."))}</div>`;
      } else if (curRevCount > 0 && cur.has_changes === false) {
        bannerHtml = `<div class="azu-diff-banner is-reverted">${esc(uiStr("diffAllRevertedBanner", "All change blocks reverted: this file matches disk and will not be written."))}</div>`;
      } else if (curRevCount > 0) {
        const msg = uiStr("diffPartialRevertedBanner", "Reverted {n} block(s) to current disk version; remaining changes will still be written.").replace("{n}", String(curRevCount));
        bannerHtml = `<div class="azu-diff-banner is-reverted">${esc(msg)}</div>`;
      }

      const fileNavDisabled = list.length <= 1 ? " disabled" : "";
      const fileNavHtml = `<div class="azu-diff-file-nav">` +
        `<button type="button" class="azu-diff-nav-btn" data-azu-file-dir="-1"${fileNavDisabled} title="${esc(uiStr("diffPrevFile", "Previous file"))}">&#8249;</button>` +
        `<span class="azu-diff-nav-count" title="${esc(uiStr("diffFileCountTitle", "Changed files (current / total)"))}">${activeIdx + 1}/${list.length}</span>` +
        `<button type="button" class="azu-diff-nav-btn" data-azu-file-dir="1"${fileNavDisabled} title="${esc(uiStr("diffNextFile", "Next file"))}">&#8250;</button>` +
        `</div>`;
      const tabsShellHtml = `<div class="azu-diff-tabs-shell">` +
        `<button type="button" class="azu-diff-tabs-edge is-left" data-azu-tabs-scroll="-1" title="${esc(uiStr("diffScrollLeft", "Scroll left for more files"))}" aria-label="${esc(uiStr("diffScrollLeft", "Scroll left for more files"))}" disabled>&#8249;</button>` +
        `<div class="azu-diff-tabs-viewport"><div class="azu-diff-tabs">${tabsHtml}</div></div>` +
        `<button type="button" class="azu-diff-tabs-edge is-right" data-azu-tabs-scroll="1" title="${esc(uiStr("diffScrollRight", "Scroll right for more files"))}" aria-label="${esc(uiStr("diffScrollRight", "Scroll right for more files"))}" disabled>&#8250;</button>` +
        `</div>`;

      const diffTableHtml = renderDiffHtml(cur.diff_text !== undefined ? cur.diff_text : cur.diff, viewMode, { allowRevert: canRevert, oldLabel: opts.oldLabel, newLabel: opts.newLabel });
      if (toolbarTarget) {
        toolbarTarget.innerHTML = `<div class="azu-diff-actions azu-diff-inline-acts">${navHtml}${resetRevHtml}${discardHtml}${modeHtml}</div>`;
        container.innerHTML = bannerHtml + diffTableHtml;
      } else {
        container.innerHTML =
          `<div class="azu-diff-bar">${fileNavHtml}${tabsShellHtml}<div class="azu-diff-actions">${navHtml}${resetRevHtml}${discardHtml}${modeHtml}</div></div>` +
          bannerHtml +
          diffTableHtml;
      }

      const nextTabsEl = container.querySelector(".azu-diff-tabs");
      const tabsViewport = container.querySelector(".azu-diff-tabs-viewport");
      const leftEdgeBtn = container.querySelector("[data-azu-tabs-scroll='-1']");
      const rightEdgeBtn = container.querySelector("[data-azu-tabs-scroll='1']");
      const syncTabOverflow = () => {
        if (!nextTabsEl) return;
        const maxScroll = Math.max(0, nextTabsEl.scrollWidth - nextTabsEl.clientWidth);
        const hasLeft = nextTabsEl.scrollLeft > 2;
        const hasRight = maxScroll > 2 && nextTabsEl.scrollLeft < maxScroll - 2;
        if (tabsViewport) {
          tabsViewport.classList.toggle("has-left", hasLeft);
          tabsViewport.classList.toggle("has-right", hasRight);
        }
        if (leftEdgeBtn) {
          leftEdgeBtn.classList.toggle("is-visible", hasLeft);
          leftEdgeBtn.disabled = !hasLeft;
        }
        if (rightEdgeBtn) {
          rightEdgeBtn.classList.toggle("is-visible", hasRight);
          rightEdgeBtn.disabled = !hasRight;
        }
      };
      if (nextTabsEl) {
        if (prevTabScrollLeft !== null) nextTabsEl.scrollLeft = prevTabScrollLeft;
        const activeTabEl = nextTabsEl.querySelector(`.azu-diff-tab[data-azu-diff-idx="${activeIdx}"]`);
        if (typeof window.azuEnableDragScroll === "function") {
          window.azuEnableDragScroll(nextTabsEl);
        }
        if (activeTabEl) {
          if (typeof window.azuScrollItemIfClipped === "function") {
            window.azuScrollItemIfClipped(nextTabsEl, activeTabEl, { smooth: false, tolerance: 1 });
          } else {
            const leftEdge = activeTabEl.offsetLeft;
            const rightEdge = leftEdge + activeTabEl.offsetWidth;
            const viewLeft = nextTabsEl.scrollLeft;
            const viewRight = viewLeft + nextTabsEl.clientWidth;
            if (leftEdge < viewLeft - 1 || rightEdge > viewRight + 1) {
              const target = activeTabEl.offsetWidth >= nextTabsEl.clientWidth
                ? leftEdge
                : leftEdge - Math.max(0, (nextTabsEl.clientWidth - activeTabEl.offsetWidth) / 2);
              nextTabsEl.scrollLeft = Math.max(0, target);
            }
          }
        }
        nextTabsEl.addEventListener("scroll", syncTabOverflow, { passive: true });
        nextTabsEl.addEventListener("wheel", (ev) => {
          if (nextTabsEl.scrollWidth <= nextTabsEl.clientWidth) return;
          if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) {
            ev.preventDefault();
            nextTabsEl.scrollLeft += ev.deltaY;
            syncTabOverflow();
          }
        }, { passive: false });
        if (tabRo) { tabRo.disconnect(); tabRo = null; }
        if (typeof ResizeObserver === "function") {
          tabRo = new ResizeObserver(syncTabOverflow);
          tabRo.observe(nextTabsEl);
        }
        requestAnimationFrame(syncTabOverflow);
      }
      if (leftEdgeBtn && nextTabsEl) {
        leftEdgeBtn.addEventListener("click", () => {
          nextTabsEl.scrollBy({ left: -Math.max(180, Math.round(nextTabsEl.clientWidth * 0.65)), behavior: "smooth" });
        });
      }
      if (rightEdgeBtn && nextTabsEl) {
        rightEdgeBtn.addEventListener("click", () => {
          nextTabsEl.scrollBy({ left: Math.max(180, Math.round(nextTabsEl.clientWidth * 0.65)), behavior: "smooth" });
        });
      }
      if (preserveScrollTop !== null) {
        const scroller = resolveDiffScroller(container);
        if (scroller) scroller.scrollTop = preserveScrollTop;
      }

      jumpToChange(0, true);

      container.querySelectorAll("[data-azu-diff-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeIdx = Number(btn.dataset.azuDiffIdx);
          activeChgIdx = 0;
          render();
        });
      });
      container.querySelectorAll("[data-azu-file-dir]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (list.length <= 1) return;
          const dir = Number(btn.dataset.azuFileDir) || 0;
          activeIdx = (activeIdx + dir + list.length) % list.length;
          activeChgIdx = 0;
          render();
        });
      });
      barRoot.querySelectorAll("[data-azu-chg-dir]").forEach((btn) => {
        btn.addEventListener("click", () => {
          jumpToChange(Number(btn.dataset.azuChgDir), false);
        });
      });
      container.querySelectorAll("[data-azu-revert-block]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const scroller = resolveDiffScroller(container);
          const prevScroll = scroller ? scroller.scrollTop : 0;
          const blockIdx = Number(btn.dataset.azuRevertBlock);
          const nextNewText = revertDiffBlock(cur.old_text, cur.new_text, cur.diff_text, blockIdx);
          const nextDiff = buildLocalDiff(cur.old_text, nextNewText, cur.rel_path);
          cur.new_text = nextNewText;
          cur.diff_text = nextDiff.diff_text;
          cur.added = nextDiff.added;
          cur.removed = nextDiff.removed;
          cur.has_changes = nextDiff.has_changes;
          cur.status = nextDiff.status;
          cur._revertCount = (cur._revertCount || 0) + 1;
          if (onFileChange) onFileChange(cur.rel_path, nextNewText, cur, list, { reset: false });
          render(prevScroll);
        });
      });
      const resetRevBtn = barRoot.querySelector("[data-azu-reset-reverts]");
      if (resetRevBtn) {
        resetRevBtn.addEventListener("click", () => {
          if (restoreFileOrig(cur)) {
            if (onFileChange) onFileChange(cur.rel_path, cur.new_text, cur, list, { reset: true });
            render();
          }
        });
      }
      const discardBtn = barRoot.querySelector("[data-azu-discard-toggle]");
      if (discardBtn) {
        discardBtn.addEventListener("click", () => {
          if (onDiscardClick) {
            onDiscardClick(cur);
            return;
          }
          if (discardedSet.has(cur.rel_path)) discardedSet.delete(cur.rel_path);
          else discardedSet.add(cur.rel_path);
          onDiscardChange(discardedSet);
          render();
        });
      }
      barRoot.querySelectorAll("[data-azu-diff-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
          viewMode = btn.dataset.azuDiffMode;
          try { localStorage.setItem("azu_diff_view_mode", viewMode); } catch (_) {}
          render();
        });
      });
    };
    render();
    return {
      rerender: () => render(),
      getDiscarded: () => Array.from(discardedSet),
      getActiveFile: () => list[activeIdx] || null,
      resetAllReverts: () => {
        let changed = false;
        list.forEach((f) => {
          if (restoreFileOrig(f)) {
            changed = true;
            if (onFileChange) onFileChange(f.rel_path, f.new_text, f, list, { reset: true });
          }
        });
        if (changed) render();
      },
    };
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
            ${opts.subtitle ? `<div class="azu-diff-sub" id="azuDiffSub">${esc(opts.subtitle)}</div>` : `<div class="azu-diff-sub" id="azuDiffSub" style="display:none;"></div>`}
          </div>
          <button type="button" class="azu-diff-btn" id="azuDiffCloseBtn">${esc(uiStr("close", "Close"))}</button>
        </div>
        <div class="azu-diff-body">
          ${previewBoxHtml}
          <div id="azuDiffMount"></div>
        </div>
        <div class="azu-diff-foot">
          <div class="azu-diff-foot-extra" id="azuDiffFootExtra" style="display:flex;gap:8px;flex-wrap:wrap;margin-right:auto;"></div>
          <button type="button" class="azu-diff-btn" id="azuDiffCancelBtn">${esc(uiStr("cancelKeepStaged", "Cancel (Keep Staged)"))}</button>
          ${confirmBtnHtml}
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);
    if (typeof window.azuApplyI18n === "function") window.azuApplyI18n(backdrop);
    const confirmBtn = backdrop.querySelector("#azuDiffConfirmBtn");
    const subEl = backdrop.querySelector("#azuDiffSub");
    const modalFiles = opts.files || [];
    const modalDiscarded = opts.discardedSet instanceof Set ? opts.discardedSet : new Set();
    const modalOverrides = {};
    const updateModalSummary = (allFiles) => {
      const active = (allFiles || modalFiles).filter((f) => f && f.has_changes !== false && !modalDiscarded.has(f.rel_path));
      const addTot = active.reduce((s, d) => s + Number(d.added || 0), 0);
      const remTot = active.reduce((s, d) => s + Number(d.removed || 0), 0);
      if (subEl && !opts.fixedSubtitle) {
        subEl.style.display = "";
        subEl.textContent = uiStr("diffSubtitle", "{count} file(s) changed (+{added} / -{removed}); cancel to keep staged changes")
          .replace("{count}", active.length).replace("{added}", addTot).replace("{removed}", remTot);
      }
      if (confirmBtn) confirmBtn.disabled = active.length === 0;
    };
    const diffCtrl = renderFileDiffs(backdrop.querySelector("#azuDiffMount"), modalFiles, {
      emptyText: opts.emptyText,
      fillHeight: true,
      allowDiscard: Boolean(opts.allowDiscard),
      discardedSet: modalDiscarded,
      allowRevertBlock: opts.allowRevertBlock !== false,
      onDiscardChange: () => updateModalSummary(modalFiles),
      onFileChange: (relPath, nextText, fileObj, allFiles, meta) => {
        if (meta && meta.reset) delete modalOverrides[relPath];
        else modalOverrides[relPath] = nextText;
        if (typeof opts.onFileChange === "function") opts.onFileChange(relPath, nextText, fileObj, allFiles, meta);
        updateModalSummary(allFiles);
      },
    });
    const close = () => {
      document.removeEventListener("keydown", onEsc);
      backdrop.remove();
    };
    const onEsc = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onEsc);
    backdrop.querySelector("#azuDiffCloseBtn").addEventListener("click", close);
    backdrop.querySelector("#azuDiffCancelBtn").addEventListener("click", close);
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) close(); });
    const extraWrap = backdrop.querySelector("#azuDiffFootExtra");
    if (extraWrap && Array.isArray(opts.extraActions) && opts.extraActions.length) {
      opts.extraActions.forEach((act) => {
        if (!act || typeof act.onClick !== "function") return;
        const b = document.createElement("button");
        b.type = "button";
        b.className = "azu-diff-btn" + (act.cls ? " " + act.cls : "");
        b.textContent = tx(act.label || "");
        if (act.title) b.title = tx(act.title);
        b.addEventListener("click", async () => {
          b.disabled = true;
          try {
            await act.onClick({
              activeFile: diffCtrl && typeof diffCtrl.getActiveFile === "function" ? diffCtrl.getActiveFile() : (modalFiles[0] || null),
              files: modalFiles,
              discarded: Array.from(modalDiscarded),
              overrides: { ...modalOverrides },
              close,
            });
          } catch (err) {
            if (window.azuToast) window.azuToast((err && err.message) || "Action failed", true);
          } finally {
            b.disabled = false;
          }
        });
        extraWrap.appendChild(b);
      });
    }
    if (confirmBtn && typeof opts.onConfirm === "function") {
      confirmBtn.addEventListener("click", async () => {
        confirmBtn.disabled = true;
        try {
          await opts.onConfirm(modalFiles, {
            discarded: Array.from(modalDiscarded),
            overrides: { ...modalOverrides },
          });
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
      onFileChange: opts.onFileChange,
      allowRevertBlock: opts.allowRevertBlock,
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
        if (!inCode) { out.push('<pre style="background:#0b1120;padding:10px;border-radius:6px;overflow:auto; scrollbar-gutter: stable;font-size:12px;"><code>'); inCode = true; }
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
      body.style.cssText = 'flex:1;min-height:0;overflow:auto;scrollbar-gutter:stable;padding:12px;font-size:13px;color:var(--text,#e2e8f0);';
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
                <button type="button" class="azu-diff-btn" data-view-mode="diff">${esc(tx('Code Diff'))}</button>
                <button type="button" class="azu-diff-btn" data-view-mode="preview">${esc(tx('Preview'))}</button>
              ` : ''}
              <button type="button" class="azu-diff-btn" data-accept-all>${esc(tx('Accept All'))}</button>
              <button type="button" class="azu-diff-btn" data-keep-all>${esc(tx('Keep All Original'))}</button>
              <button type="button" class="azu-diff-btn" data-act="cancel">${esc(tx('Close (Esc)'))}</button>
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
        sumEl.textContent = tx('{0} accepted / {1} kept original').replace('{0}', String(acc)).replace('{1}', String(kept));
        footEl.textContent = kept > 0
          ? tx('Apply {0} item(s); {1} item(s) will keep original.').replace('{0}', String(acc)).replace('{1}', String(kept))
          : tx('Ready to apply {0} staged item(s).').replace('{0}', String(acc));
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
              <button type="button" class="azu-diff-btn ${acc ? 'is-accept' : 'is-keep'}" data-toggle-id="${esc(it.id)}" style="padding:2px 8px;font-size:11px;">${esc(tx(acc ? 'Accept Change' : 'Keep Original'))}</button>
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
              syncSectionToggles();
              return;
            }
            activeId = row.dataset.revItem;
            renderList();
            if (viewMode === 'diff') {
              const targetSec = paneEl.querySelector(`[data-rev-sec="${CSS.escape(activeId)}"]`);
              if (targetSec) {
                suppressSpyUntil = Date.now() + 450;
                scrollChildIntoContainer(paneEl, targetSec, "start");
              } else renderPane();
            } else {
              renderPane();
            }
          };
        });
      };

      let spyRaf = 0;
      let suppressSpyUntil = 0;
      const syncActiveSidebar = (id) => {
        if (!id || id === activeId) return;
        activeId = id;
        listEl.querySelectorAll('[data-rev-item]').forEach((row) => {
          const isSel = row.dataset.revItem === activeId;
          row.classList.toggle('is-selected', isSel);
          if (isSel) {
            const top = row.offsetTop;
            const bot = top + row.offsetHeight;
            if (top < listEl.scrollTop) listEl.scrollTop = top;
            else if (bot > listEl.scrollTop + listEl.clientHeight) listEl.scrollTop = bot - listEl.clientHeight;
          }
        });
      };

      const renderPane = () => {
        paneEl.onscroll = null;
        if (viewMode === 'preview' && renderPreview) {
          const it = items.find((x) => x.id === activeId) || items[0];
          if (!it) { paneEl.innerHTML = `<div style="color:var(--muted);">${esc(tx('No item selected.'))}</div>`; return; }
          paneEl.innerHTML = '';
          const node = renderPreview(it);
          if (typeof node === 'string') paneEl.innerHTML = node;
          else if (node instanceof Node) paneEl.appendChild(node);
          return;
        }
        // Continuous Git-style vertical diff stack with ScrollSpy alignment
        paneEl.innerHTML = '';
        if (!items.length) { paneEl.innerHTML = `<div style="color:var(--muted);">${esc(tx('No staged changes.'))}</div>`; return; }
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
            `<button type="button" class="azu-diff-btn ${acc ? 'is-accept' : 'is-keep'}" data-sec-toggle="${esc(it.id)}" style="padding:2px 8px;font-size:11px;">${esc(tx(acc ? 'Accept Change' : 'Keep Original'))}</button>`;
          hdr.querySelector('[data-sec-toggle]').onclick = () => {
            decisions.set(it.id, !decisions.get(it.id));
            renderList(); updateSummary(); syncSectionToggles();
          };
          const body = document.createElement('div');
          body.style.cssText = 'padding:10px 12px;';
          const diffs = Array.isArray(it.fileDiffs) ? it.fileDiffs : [];
          if (diffs.length) renderFileDiffs(body, diffs, { showSummary: false });
          else body.innerHTML = `<div style="color:var(--muted);font-size:12.5px;">${esc(tx('Operation:'))} <strong>${esc(it.op)}</strong> — ${esc(it.relPath || it.id)}</div>`;
          sec.appendChild(hdr);
          sec.appendChild(body);
          paneEl.appendChild(sec);
          secNodes.push({ id: it.id, el: sec });
        }
        paneEl.onscroll = () => {
          if (Date.now() < suppressSpyUntil || spyRaf) return;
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
      const syncSectionToggles = () => {
        paneEl.querySelectorAll('[data-sec-toggle]').forEach((btn) => {
          const acc = Boolean(decisions.get(btn.dataset.secToggle));
          btn.classList.toggle('is-accept', acc);
          btn.classList.toggle('is-keep', !acc);
          btn.textContent = tx(acc ? 'Accept Change' : 'Keep Original');
        });
      };
      backdrop.querySelector('[data-accept-all]').onclick = () => {
        items.forEach((it) => decisions.set(it.id, true));
        renderList(); updateSummary(); syncSectionToggles();
      };
      backdrop.querySelector('[data-keep-all]').onclick = () => {
        items.forEach((it) => decisions.set(it.id, false));
        renderList(); updateSummary(); syncSectionToggles();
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
              <span class="azu-diff-badge upd">${esc(tx('{0} snapshot(s)').replace('{0}', String(backups.length)))}</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="azu-diff-btn primary" data-h-view="diff">${esc(tx('Code Diff'))}</button>
              <button type="button" class="azu-diff-btn" data-h-view="preview">${esc(tx('Preview'))}</button>
              <button type="button" class="azu-diff-btn" data-h-act="close">${esc(tx('Close (Esc)'))}</button>
            </div>
          </div>
          <div class="azu-diff-rev-split">
            <div data-h-list class="azu-diff-rev-list" style="width:290px;"></div>
            <div data-h-pane class="azu-diff-rev-pane"></div>
          </div>
          <div class="azu-diff-foot">
            <span class="azu-diff-foot-info" data-h-foot>${esc(tx('Select a backup snapshot to inspect diff before restoring.'))}</span>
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
          listEl.innerHTML = `<div style="color:var(--muted);font-size:12.5px;padding:8px;">${esc(tx('No backup snapshots found.'))}</div>`;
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
          paneEl.innerHTML = `<div style="color:var(--muted);font-size:13px;">${esc(tx('No preview data available.'))}</div>`;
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
        else paneEl.innerHTML = `<div style="color:var(--muted);font-size:13px;">${esc(tx('Backup matches current disk content (no diff).'))}</div>`;
      };

      const loadActive = async () => {
        if (activeIdx < 0 || !backups[activeIdx]) { currentPreviewData = null; renderPane(); return; }
        const bk = backups[activeIdx];
        if (!onPreview) { currentPreviewData = bk; renderPane(); return; }
        paneEl.innerHTML = `<div style="color:var(--muted);font-size:13px;">${esc(tx('Loading backup diff...'))}</div>`;
        try {
          currentPreviewData = await onPreview(bk);
          renderPane();
        } catch (err) {
          paneEl.innerHTML = `<div style="color:#fca5a5;font-size:13px;">${esc(tx('Failed to load diff:'))} ${esc(err.message || String(err))}</div>`;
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
          footEl.textContent = tx('Restoring backup...');
          try {
            const res = await onRestore(bk);
            finish({ restored: true, backup: bk, result: res });
          } catch (err) {
            footEl.textContent = `${tx('Restore failed:')} ${err.message || String(err)}`;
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
          fileDiffs: [{
            rel_path: p,
            path: p,
            status: f.status,
            diff_text: f.diff_text || f.diff || '',
            diff: f.diff_text || f.diff || '',
            added: Number(f.added || 0),
            removed: Number(f.removed || 0),
            has_changes: f.has_changes !== undefined ? f.has_changes : (f.status !== 'unchanged'),
            old_text: f.old_text !== undefined ? f.old_text : f.before_text,
            new_text: f.new_text !== undefined ? f.new_text : f.after_text,
          }],
        };
      });
  }

  window.AzuDiffUI = { renderDiffHtml, renderFileDiffs, openDiffModal, openReviewModal, openHistoryModal, renderRichPreview, buildFileReviewItems, buildLocalDiff, revertDiffBlock };
  window.AzuSaveGuard = { createTracker, bindCtrlS, confirmAndSave, buildLocalDiff };
  window.AzuStageStore = { create: createStageStore };
  window.AzuHistory = { create: createHistory };
})();
