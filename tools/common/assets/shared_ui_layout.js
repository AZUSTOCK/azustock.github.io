/* AzuWorkflows Shared UI Layout: TableSort, Splitters, ResizableBoxes, ModalSize, GitStatusMeta */
(function (global) {
  'use strict';

  function _registerSplitClamp(fn) {
    if (!global.__azuSplitClampRegistry) {
      global.__azuSplitClampRegistry = [];
      let _reclampRaf = 0;
      global.addEventListener('resize', () => {
        if (_reclampRaf) return;
        _reclampRaf = global.requestAnimationFrame(() => {
          _reclampRaf = 0;
          (global.__azuSplitClampRegistry || []).forEach((cb) => { try { cb(); } catch (_) {} });
        });
      });
    }
    global.__azuSplitClampRegistry.push(fn);
  }


  global.azuBindDomTableSort = function (tableEl) {
    if (!tableEl) return;
    const thead = tableEl.tHead;
    const tbody = tableEl.tBodies && tableEl.tBodies[0];
    if (!thead || !tbody) return;
    const ths = Array.from(thead.querySelectorAll('th'));
    const parseVal = (txt) => {
      const s = String(txt || '').trim();
      const sz = s.match(/^([\d,.]+)\s*(B|KB|MB|GB)$/i);
      if (sz) {
        const n = parseFloat(sz[1].replace(/,/g, ''));
        const mult = { B: 1, KB: 1024, MB: 1048576, GB: 1073741824 }[sz[2].toUpperCase()] || 1;
        return n * mult;
      }
      const num = s.replace(/[,%]/g, '');
      if (/^-?\d+(?:\.\d+)?$/.test(num)) return parseFloat(num);
      return s.toLowerCase();
    };
    ths.forEach((th, idx) => {
      if (th.dataset.nosort === '1' || th.dataset.azuDomSortBound) return;
      th.dataset.azuDomSortBound = '1';
      th.style.cursor = 'pointer';
      th.title = (th.title ? th.title + ' / ' : '') + 'Click to sort';
      th.addEventListener('click', () => {
        const curDir = th.dataset.sortDir === 'asc' ? 'desc' : 'asc';
        ths.forEach((h) => { delete h.dataset.sortDir; h.removeAttribute('aria-sort'); });
        th.dataset.sortDir = curDir;
        th.setAttribute('aria-sort', curDir === 'asc' ? 'ascending' : 'descending');
        const rows = Array.from(tbody.querySelectorAll('tr')).filter((tr) => tr.cells.length > idx);
        rows.sort((a, b) => {
          const va = parseVal(a.cells[idx] ? a.cells[idx].textContent : '');
          const vb = parseVal(b.cells[idx] ? b.cells[idx].textContent : '');
          const cmp = (typeof va === 'number' && typeof vb === 'number') ? (va - vb) : String(va).localeCompare(String(vb));
          return curDir === 'asc' ? cmp : -cmp;
        });
        rows.forEach((r) => tbody.appendChild(r));
      });
    });
  };
  global.azuInitSplitters = function azuInitSplitters(opts) {
    const cfg = opts || {};
    const selector = cfg.selector || '.azu-splitter[data-split-key]';
    const prefix = cfg.storagePrefix || 'azu_split_';
    document.querySelectorAll(selector).forEach((handle) => {
      const key = handle.dataset.splitKey || '';
      const gridEl = handle.parentElement;
      if (!gridEl || !key || handle.dataset.azuSplitBound) return;
      handle.dataset.azuSplitBound = '1';
      const isRight = handle.dataset.splitSide === 'right';
      const cssVar = handle.dataset.splitVar || (isRight ? '--split-right' : '--split-left');
      const minPx = Number(handle.dataset.splitMin || cfg.minPx || 220);
      const maxCap = Number(handle.dataset.splitMax || cfg.maxPx || 0);
      const otherMin = Number(handle.dataset.splitOtherMin || cfg.rightMinPx || 260);
      const storageKey = prefix + key;
      const clampAndApply = (rawPx) => {
        const rectW = gridEl.getBoundingClientRect().width || (global.innerWidth || 1280);
        const avail = Math.max(minPx, Math.round(rectW - otherMin));
        const upper = maxCap > 0 ? Math.min(maxCap, avail) : avail;
        const clamped = Math.max(minPx, Math.min(upper, Math.round(rawPx)));
        gridEl.style.setProperty(cssVar, clamped + 'px');
        return clamped;
      };
      try {
        const saved = Number(localStorage.getItem(storageKey));
        if (saved >= minPx) clampAndApply(saved);
      } catch (_) {}
      _registerSplitClamp(() => {
        if (!gridEl.isConnected) return;
        const cur = Number(String(gridEl.style.getPropertyValue(cssVar) || '').replace(/px$/i, ''));
        if (cur >= minPx) clampAndApply(cur);
      });
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const rect = gridEl.getBoundingClientRect();
        const targetEl = isRight ? handle.nextElementSibling : handle.previousElementSibling;
        const startX = e.clientX;
        const startW = targetEl ? targetEl.getBoundingClientRect().width : Math.round(rect.width * 0.45);
        handle.classList.add('dragging');
        document.body.classList.add('azu-resizing-col');
        let lastW = startW;
        const onMove = (ev) => {
          const dx = ev.clientX - startX;
          const avail = Math.max(minPx + 40, rect.width - otherMin);
          const upper = maxCap > 0 ? Math.min(maxCap, avail) : avail;
          lastW = Math.max(minPx, Math.min(upper, Math.round(startW + (isRight ? -dx : dx))));
          gridEl.style.setProperty(cssVar, lastW + 'px');
        };
        const onUp = () => {
          handle.classList.remove('dragging');
          document.body.classList.remove('azu-resizing-col');
          global.removeEventListener('pointermove', onMove);
          global.removeEventListener('pointerup', onUp);
          try { localStorage.setItem(storageKey, String(Math.round(lastW))); } catch (_) {}
        };
        global.addEventListener('pointermove', onMove);
        global.addEventListener('pointerup', onUp);
      });
      if (!handle.hasAttribute('tabindex')) handle.setAttribute('tabindex', '0');
      if (!handle.hasAttribute('role')) handle.setAttribute('role', 'separator');
      if (!handle.hasAttribute('aria-orientation')) handle.setAttribute('aria-orientation', 'vertical');
      const resetWidth = () => {
        gridEl.style.removeProperty(cssVar);
        try { localStorage.removeItem(storageKey); } catch (_) {}
      };
      handle.addEventListener('dblclick', resetWidth);
      handle.addEventListener('keydown', (e) => {
        if (e.key === 'Home' || e.key === '0') {
          e.preventDefault();
          resetWidth();
          return;
        }
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const step = e.shiftKey ? 48 : 24;
        const delta = (e.key === 'ArrowRight' ? step : -step) * (isRight ? -1 : 1);
        const rect = gridEl.getBoundingClientRect();
        const targetEl = isRight ? handle.nextElementSibling : handle.previousElementSibling;
        const curW = targetEl ? targetEl.getBoundingClientRect().width : Math.round(rect.width * 0.45);
        const avail = Math.max(minPx + 40, rect.width - otherMin);
        const upper = maxCap > 0 ? Math.min(maxCap, avail) : avail;
        const nextW = Math.max(minPx, Math.min(upper, Math.round(curW + delta)));
        gridEl.style.setProperty(cssVar, nextW + 'px');
        try { localStorage.setItem(storageKey, String(nextW)); } catch (_) {}
      });
    });
  };
  global.azuInitHSplitters = function azuInitHSplitters(opts) {
    const cfg = opts || {};
    const selector = cfg.selector || '.azu-hsplitter[data-hsplit-key]';
    const prefix = cfg.storagePrefix || 'azu_hsplit_';
    document.querySelectorAll(selector).forEach((handle) => {
      const key = handle.dataset.hsplitKey || '';
      if (!key || handle.dataset.azuHSplitBound) return;
      const side = handle.dataset.hsplitSide === 'bottom' ? 'bottom' : 'top';
      const targetSel = handle.dataset.hsplitTarget || '';
      const targetEl = targetSel ? document.querySelector(targetSel) : (side === 'bottom' ? handle.nextElementSibling : handle.previousElementSibling);
      if (!targetEl) return;
      handle.dataset.azuHSplitBound = '1';
      const minPx = Number(handle.dataset.hsplitMin || cfg.minPx || 120);
      const maxCap = Number(handle.dataset.hsplitMax || cfg.maxPx || 0);
      const storageKey = prefix + key;
      const clampH = (raw) => {
        const vhCap = Math.max(minPx + 60, Math.round((global.innerHeight || 800) * 0.78));
        const upper = maxCap > 0 ? Math.min(maxCap, vhCap) : vhCap;
        const next = Math.max(minPx, Math.min(upper, Math.round(raw)));
        targetEl.style.height = next + 'px';
        return next;
      };
      try {
        const saved = Number(localStorage.getItem(storageKey));
        if (saved >= minPx) clampH(saved);
      } catch (_) {}
      _registerSplitClamp(() => {
        if (!targetEl.isConnected) return;
        const cur = Number(String(targetEl.style.height || '').replace(/px$/i, ''));
        if (cur >= minPx) clampH(cur);
      });
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const startY = e.clientY;
        const startH = targetEl.getBoundingClientRect().height || minPx;
        handle.classList.add('dragging');
        document.body.classList.add('azu-resizing-row');
        let lastH = startH;
        const onMove = (ev) => {
          const dy = ev.clientY - startY;
          lastH = clampH(startH + (side === 'bottom' ? -dy : dy));
        };
        const onUp = () => {
          handle.classList.remove('dragging');
          document.body.classList.remove('azu-resizing-row');
          global.removeEventListener('pointermove', onMove);
          global.removeEventListener('pointerup', onUp);
          try { localStorage.setItem(storageKey, String(Math.round(lastH))); } catch (_) {}
        };
        global.addEventListener('pointermove', onMove);
        global.addEventListener('pointerup', onUp);
      });
      if (!handle.hasAttribute('tabindex')) handle.setAttribute('tabindex', '0');
      if (!handle.hasAttribute('role')) handle.setAttribute('role', 'separator');
      if (!handle.hasAttribute('aria-orientation')) handle.setAttribute('aria-orientation', 'horizontal');
      const resetH = () => {
        targetEl.style.height = '';
        try { localStorage.removeItem(storageKey); } catch (_) {}
      };
      handle.addEventListener('dblclick', resetH);
      handle.addEventListener('keydown', (e) => {
        if (e.key === 'Home' || e.key === '0') { e.preventDefault(); resetH(); return; }
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const step = e.shiftKey ? 48 : 24;
        const delta = (e.key === 'ArrowDown' ? step : -step) * (side === 'bottom' ? -1 : 1);
        const curH = targetEl.getBoundingClientRect().height || minPx;
        const nextH = clampH(curH + delta);
        try { localStorage.setItem(storageKey, String(nextH)); } catch (_) {}
      });
    });
  };
  global.azuPersistBoxHeight = function azuPersistBoxHeight(el, storageKey, opts) {
    if (!el || !storageKey || el.dataset.azuBoxHBound) return () => {};
    el.dataset.azuBoxHBound = '1';
    const cfg = opts || {};
    const minH = Number(el.dataset.resizeHMin || cfg.minPx || 120);
    const maxCap = Number(el.dataset.resizeHMax || cfg.maxPx || 0);
    const clampH = (raw) => {
      const vhCap = Math.max(minH + 60, Math.round((global.innerHeight || 800) * 0.8));
      const upper = maxCap > 0 ? Math.min(maxCap, vhCap) : vhCap;
      return Math.max(minH, Math.min(upper, Math.round(raw)));
    };
    try {
      const saved = Number(localStorage.getItem(storageKey));
      if (saved >= minH) el.style.height = clampH(saved) + 'px';
    } catch (_) {}
    _registerSplitClamp(() => {
      if (!el.isConnected) return;
      const cur = Number(String(el.style.height || '').replace(/px$/i, ''));
      if (cur >= minH) el.style.height = clampH(cur) + 'px';
    });
    let tmr = null;
    let obs = null;
    if (typeof global.ResizeObserver === 'function') {
      let first = true;
      obs = new global.ResizeObserver(() => {
        if (first) { first = false; return; }
        if (!el.style.height) return;
        clearTimeout(tmr);
        tmr = setTimeout(() => {
          try {
            const h = Math.round(el.getBoundingClientRect().height);
            if (h >= minH) localStorage.setItem(storageKey, String(clampH(h)));
          } catch (_) {}
        }, 180);
      });
      obs.observe(el);
    }
    return () => {
      clearTimeout(tmr);
      if (obs) { try { obs.disconnect(); } catch (_) {} obs = null; }
    };
  };
  global.azuInitResizableBoxes = function azuInitResizableBoxes(opts) {
    const cfg = opts || {};
    const selector = cfg.selector || '[data-resize-h-key]';
    const prefix = cfg.storagePrefix || 'azu_box_h_';
    document.querySelectorAll(selector).forEach((el) => {
      const key = el.dataset.resizeHKey || '';
      if (!key) return;
      global.azuPersistBoxHeight(el, prefix + key, cfg);
    });
  };
  const AZU_SENSITIVE_PREF_RE = /(webhook|token|secret|password|passwd|auth|cred|cookie|thread_id|pinned_repos|author_profile|_dir$|_repo$|_path$|_draft$)/i;
  const AZU_PORTABLE_EXTRA_KEYS = new Set(['azu-theme', 'azu-tool-theme']);
  function _isPortablePrefKey(k) {
    if (typeof k !== 'string') return false;
    if (AZU_PORTABLE_EXTRA_KEYS.has(k)) return true;
    return k.startsWith('azu_') && !AZU_SENSITIVE_PREF_RE.test(k);
  }


  // GitHub avatar helper (safe username validation + offline initials fallback)
  global.azuRenderGhAvatar = function azuRenderGhAvatar(user, size) {
    const u = String(user || '').trim();
    if (!/^[A-Za-z0-9-]{1,64}$/.test(u)) return '';
    const s = Math.max(14, Math.min(48, Number(size) || 20));
    const ini = u.slice(0, 2).toUpperCase();
    const escFn = typeof global.azuEscapeHtml === 'function' ? global.azuEscapeHtml : (x => String(x));
    const safeU = escFn(u);
    const url = 'https://github.com/' + encodeURIComponent(u) + '.png?size=64';
    return '<span class="azu-gh-avatar" style="width:' + s + 'px;height:' + s + 'px;" title="@' + safeU + '">' +
      '<img src="' + url + '" alt="" referrerpolicy="no-referrer" onload="if(this.nextElementSibling)this.nextElementSibling.style.display=\'none\'" onerror="this.style.display=\'none\';if(this.nextElementSibling)this.nextElementSibling.style.display=\'inline-flex\'" />' +
      '<span class="azu-gh-avatar-fb">' + escFn(ini) + '</span></span>';
  };
  global.azuRenderGhUserBadge = function azuRenderGhUserBadge(user, size) {
    const u = String(user || '').trim();
    if (!u) return '';
    const escFn = typeof global.azuEscapeHtml === 'function' ? global.azuEscapeHtml : (x => String(x));
    return global.azuRenderGhAvatar(u, size) + '<span class="azu-gh-user-label">@' + escFn(u) + '</span>';
  };

  // Pinned repos helpers (machine-local, excluded from preference export)
  global.azuGetPinnedRepos = function azuGetPinnedRepos() {
    try {
      const raw = JSON.parse(localStorage.getItem('azu_pinned_repos') || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter(it => it && typeof it.dir === 'string' && it.dir.trim()).map(it => ({
        name: String(it.name || it.dir.split(/[\\/]/).filter(Boolean).pop() || it.dir),
        dir: it.dir.trim(),
      }));
    } catch (_) { return []; }
  };
  global.azuIsPinnedRepo = function azuIsPinnedRepo(dir) {
    const norm = String(dir || '').trim().replace(/[\\/]+$/, '').toLowerCase();
    if (!norm) return false;
    return global.azuGetPinnedRepos().some(it => it.dir.replace(/[\\/]+$/, '').toLowerCase() === norm);
  };
  global.azuTogglePinnedRepo = function azuTogglePinnedRepo(name, dir) {
    const d = String(dir || '').trim();
    if (!d) return false;
    const norm = d.replace(/[\\/]+$/, '').toLowerCase();
    const list = global.azuGetPinnedRepos();
    const idx = list.findIndex(it => it.dir.replace(/[\\/]+$/, '').toLowerCase() === norm);
    let pinned = false;
    if (idx >= 0) {
      list.splice(idx, 1);
    } else {
      list.unshift({ name: String(name || d.split(/[\\/]/).filter(Boolean).pop() || d), dir: d });
      pinned = true;
    }
    try { localStorage.setItem('azu_pinned_repos', JSON.stringify(list.slice(0, 24))); } catch (_) {}
    return pinned;
  };

  // Optional desktop notification when long tasks finish while tab is hidden
  global.azuNotifyDone = function azuNotifyDone(title, body) {
    try {
      if (localStorage.getItem('azu_desktop_notify') !== '1') return false;
      if (typeof global.Notification === 'undefined' || global.Notification.permission !== 'granted') return false;
      if (!document.hidden) return false;
      new global.Notification(String(title || 'AzuWorkflows'), { body: String(body || '') });
      return true;
    } catch (_) { return false; }
  };

  global.azuExportPreferences = function azuExportPreferences() {
    const prefs = {};
    try {
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (_isPortablePrefKey(k)) prefs[k] = localStorage.getItem(k);
      }
    } catch (_) {}
    return JSON.stringify({ schema: 'azu-prefs-v1', exported_at: new Date().toISOString(), prefs }, null, 2);
  };

  global.azuImportPreferences = function azuImportPreferences(rawJson) {
    const parsed = JSON.parse(String(rawJson || '{}'));
    const map = (parsed && typeof parsed.prefs === 'object' && parsed.prefs) ? parsed.prefs : parsed;
    if (!map || typeof map !== 'object') throw new Error('Invalid preferences JSON');
    let count = 0;
    Object.keys(map).forEach((k) => {
      if (_isPortablePrefKey(k) && typeof map[k] === 'string') {
        try { localStorage.setItem(k, map[k]); count += 1; } catch (_) {}
      }
    });
    return count;
  };

  const AZU_LAYOUT_PREFIXES = ['azu_split_', 'azu_hsplit_', 'azu_box_h_', 'azu_modal_size_'];
  const AZU_LAYOUT_EXACT_SPLITS = new Set(['azu_wiz_pv_w', 'azu_emb_pv_w', 'azu_hub_tr_split_pct', 'azu_hub_tr_left_pct', 'azu_vls_side_w', 'azu_vls_pv_w']);
  const AZU_LAYOUT_EXACT_BOXES = new Set(['azu_gw_term_h', 'azu_gw_commit_box_collapsed', 'azu_vls_side_collapsed', 'azu_vls_pv_collapsed', 'azu_wiz_pv_collapsed', 'azu_emb_pv_collapsed']);
  const AZU_LAYOUT_EXACT_ALL = new Set([...AZU_LAYOUT_EXACT_SPLITS, ...AZU_LAYOUT_EXACT_BOXES]);

  global.azuGetLayoutStorageStats = function azuGetLayoutStorageStats() {
    let splits = 0;
    let boxes = 0;
    let modals = 0;
    try {
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i) || '';
        if (k.startsWith('azu_split_') || AZU_LAYOUT_EXACT_SPLITS.has(k)) splits += 1;
        else if (k.startsWith('azu_hsplit_') || k.startsWith('azu_box_h_') || AZU_LAYOUT_EXACT_BOXES.has(k)) boxes += 1;
        else if (k.startsWith('azu_modal_size_')) modals += 1;
      }
    } catch (_) {}
    return { splits, boxes, modals, total: splits + boxes + modals };
  };

  global.azuResetLayoutSizes = function azuResetLayoutSizes() {
    let removed = 0;
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && (AZU_LAYOUT_EXACT_ALL.has(k) || AZU_LAYOUT_PREFIXES.some((p) => k.startsWith(p)))) keys.push(k);
      }
      keys.forEach((k) => { localStorage.removeItem(k); removed += 1; });
    } catch (_) {}
    document.querySelectorAll('.azu-splitter[data-split-key]').forEach((h) => {
      const g = h.parentElement;
      if (!g) return;
      const isR = h.dataset.splitSide === 'right';
      const cssVar = h.dataset.splitVar || (isR ? '--split-right' : '--split-left');
      g.style.removeProperty(cssVar);
    });
    document.querySelectorAll('.azu-hsplitter[data-hsplit-key]').forEach((h) => {
      const side = h.dataset.hsplitSide === 'bottom' ? 'bottom' : 'top';
      const t = h.dataset.hsplitTarget ? document.querySelector(h.dataset.hsplitTarget) : (side === 'bottom' ? h.nextElementSibling : h.previousElementSibling);
      if (t) t.style.height = '';
    });
    document.querySelectorAll('[data-resize-h-key]').forEach((el) => { el.style.height = ''; });
    document.querySelectorAll('.azu-modal, .guide-modal, dialog#pfDialog, dialog.pf-dialog').forEach((el) => { el.style.width = ''; el.style.height = ''; });
    const termDrawer = document.getElementById('gwTermDrawer');
    if (termDrawer) termDrawer.style.height = '';
    return removed;
  };

  // -- Shared GitHub CLI (gh) Install & Login Setup Modal (Preflight Style) ---
  function azuPersistModalSize(el, sizeKey, isOpenFn, opts) {
    if (!el || !sizeKey) return () => {};
    const cfg = opts || {};
    const minW = Math.max(280, Number(cfg.minW || 360));
    const minH = Math.max(220, Number(cfg.minH || 280));
    const applyClamped = (w, h) => {
      if (Number(w) >= minW && Number(h) >= minH) {
        el.style.width = Math.min(Number(w), Math.max(minW, (global.innerWidth || 1280) - 20)) + 'px';
        el.style.height = Math.min(Number(h), Math.max(minH, (global.innerHeight || 800) - 20)) + 'px';
      }
    };
    try {
      const savedSz = JSON.parse(localStorage.getItem(sizeKey) || 'null');
      if (savedSz) applyClamped(savedSz.w, savedSz.h);
    } catch (_) {}
    _registerSplitClamp(() => {
      if (!el.isConnected) return;
      const curW = Number(String(el.style.width || '').replace(/px$/i, ''));
      const curH = Number(String(el.style.height || '').replace(/px$/i, ''));
      if (curW >= minW && curH >= minH) applyClamped(curW, curH);
    });
    let saveTmr = null;
    let obs = null;
    if (typeof global.ResizeObserver === 'function') {
      let firstObs = true;
      obs = new global.ResizeObserver(() => {
        if (firstObs) { firstObs = false; return; }
        if (typeof isOpenFn === 'function' && !isOpenFn()) return;
        if (!el.style.width && !el.style.height) return;
        clearTimeout(saveTmr);
        saveTmr = setTimeout(() => {
          try {
            const r = el.getBoundingClientRect();
            if (r.width >= minW && r.height >= minH) {
              localStorage.setItem(sizeKey, JSON.stringify({ w: Math.round(r.width), h: Math.round(r.height) }));
            }
          } catch (_) {}
        }, 180);
      });
      obs.observe(el);
    }
    return () => {
      clearTimeout(saveTmr);
      if (obs) { try { obs.disconnect(); } catch (_) {} obs = null; }
    };
  }
  global.azuPersistModalSize = azuPersistModalSize;

  function azuGitStatusMeta(code, untracked) {
    const raw = String(code || '').trim();
    const isU = Boolean(untracked) || raw === '??';
    const mk = (c, key, fb, u) => ({
      code: c,
      title: (typeof global.azuUiString === 'function' ? global.azuUiString(key, fb) : fb),
      titleKey: key,
      titleFb: fb,
      untracked: Boolean(u),
    });
    if (isU) return mk('U', 'gitStatusUntracked', 'Untracked new file (Untracked)', true);
    if (raw === 'M') return mk('M', 'gitStatusModified', 'Modified file (Modified)', false);
    if (raw === 'A') return mk('A', 'gitStatusAdded', 'Staged new file (Added)', false);
    if (raw === 'D') return mk('D', 'gitStatusDeleted', 'Deleted file (Deleted)', false);
    if (raw === 'MM') return mk('MM', 'gitStatusStagedModified', 'Staged & modified in working tree (MM)', false);
    if (raw === 'AM') return mk('AM', 'gitStatusAddedModified', 'Staged new file with unstaged edits (AM)', false);
    if (raw === 'AD') return mk('AD', 'gitStatusAddedDeleted', 'Staged new file, deleted in working tree (AD)', false);
    if (raw.startsWith('R')) return mk(raw, 'gitStatusRenamed', 'Renamed file (Renamed)', false);
    if (raw.startsWith('C')) return mk(raw, 'gitStatusCopied', 'Copied file (Copied)', false);
    if (/^(UU|AA|DD|AU|UA|DU|UD)$/.test(raw)) return mk(raw, 'gitStatusConflict', 'Merge conflict (Conflict)', false);
    return { code: raw || '?', title: raw || '?', titleKey: '', titleFb: raw || '?', untracked: false };
  }
  global.azuGitStatusMeta = azuGitStatusMeta;

})(window);
