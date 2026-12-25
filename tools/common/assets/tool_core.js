(function (global) {
  'use strict';

  // 共用 UI 元件（Toast、Dialog、Tooltip、Textarea 展開、Pointer Drag、Combobox、TagInput、EnhanceSelect 等）
  // 由 web_server.py 優先從 azu-workflows/tools/shared_ui.js 動態載入（附本地回退）；
  // 本檔僅保留主站專屬工具擴充。

  if (typeof global.azuEscapeHtml !== 'function') {
    const _esc = function (str) {
      return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    };
    global.azuEscapeHtml = _esc;
    if (typeof global.azuEsc !== 'function') global.azuEsc = _esc;
  }

  function _resolveDefaultTheme() {
    let saved = '';
    try { saved = localStorage.getItem('azu_tools_ui_theme') || ''; } catch (err) {}
    if (saved === 'light' || saved === 'dark') return saved;
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'light' || attr === 'dark') return attr;
    if (typeof global.matchMedia === 'function') {
      if (global.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
      if (global.matchMedia('(prefers-color-scheme: light)').matches) return 'light';
    }
    return global.azuToolsTheme ? global.azuToolsTheme.get() : 'dark';
  }

  function azuBindThemeBtn(btnOrId, onApply) {
    const btn = typeof btnOrId === 'string' ? document.getElementById(btnOrId) : btnOrId;
    if (!btn) return;
    const sync = function (t) {
      const mode = (t === 'light' || t === 'dark') ? t : _resolveDefaultTheme();
      document.documentElement.setAttribute('data-theme', mode);
      document.documentElement.style.colorScheme = mode;
      if (typeof onApply === 'function') {
        onApply(mode, btn);
      } else {
        btn.textContent = mode === 'dark' ? '☀ 淺色' : '☾ 深色';
        btn.setAttribute('aria-pressed', String(mode === 'dark'));
      }
    };
    btn.addEventListener('click', function () {
      if (global.azuToolsTheme) {
        global.azuToolsTheme.toggle();
      } else {
        const cur = document.documentElement.getAttribute('data-theme');
        const next = cur === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem('azu_tools_ui_theme', next); } catch (err) {}
        sync(next);
      }
    });
    global.addEventListener('azu:theme-change', function (e) { sync(e && e.detail); });
    sync();
  }

  async function azuFetchJson(url, options, cfg) {
    const opts = options || {};
    const meta = cfg || {};
    const method = String(opts.method || 'GET').toUpperCase();
    if (
      typeof global.azuApiJson === 'function' &&
      method === 'GET' &&
      !opts.headers &&
      !opts.signal &&
      !meta.parseError &&
      !meta.allowInvalidJson &&
      !meta.networkError &&
      !meta.defaultError
    ) {
      return global.azuApiJson(url);
    }
    let res;
    try {
      res = await fetch(url, opts);
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      throw new Error(meta.networkError || (err && err.message) || '無法連線至本機服務。');
    }
    let data;
    try {
      data = await res.json();
    } catch (err) {
      if (meta.allowInvalidJson) {
        data = {};
      } else {
        throw new Error(meta.parseError || '無法解析伺服器回應。');
      }
    }
    if (!res.ok) {
      throw new Error((data && data.error) || meta.defaultError || ('HTTP ' + res.status));
    }
    return data;
  }

  function azuPostJson(url, body, cfg) {
    const meta = cfg || {};
    const method = String(meta.method || 'POST').toUpperCase();
    const payload = body == null ? {} : body;
    if (
      typeof global.azuApiJson === 'function' &&
      method === 'POST' &&
      !meta.headers &&
      !meta.tokenHeader &&
      !meta.signal &&
      !meta.parseError &&
      !meta.allowInvalidJson &&
      !meta.networkError &&
      !meta.defaultError
    ) {
      return global.azuApiJson(url, payload);
    }
    const headers = Object.assign({ 'Content-Type': 'application/json' }, meta.headers || {});
    if (meta.tokenHeader && meta.token) {
      headers[meta.tokenHeader] = meta.token;
    }
    return azuFetchJson(
      url,
      { method: method, headers: headers, body: JSON.stringify(payload), signal: meta.signal },
      meta
    );
  }

  // 在 Tools Hub 子工具 iframe 內按 Shift+Esc，直接通知外層返回 Hub 主畫面
  if (global.parent && global.parent !== global) {
    global.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        try { global.parent.postMessage({ type: 'azu-hub-home' }, '*'); } catch (err) {}
      }
    });
  }

  function azuBindSaveGuard(opts) {
    const cfg = opts || {};
    const onKeyDown = function (e) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (String(e.key || '').toLowerCase() !== 's') return;
      e.preventDefault();
      if (typeof cfg.isBlocked === 'function' && cfg.isBlocked()) return;
      if (typeof cfg.onSave === 'function') cfg.onSave(e);
    };
    const onBeforeUnload = function (e) {
      if (typeof cfg.isDirty === 'function' && cfg.isDirty()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    document.addEventListener('keydown', onKeyDown);
    global.addEventListener('beforeunload', onBeforeUnload);
    return function () {
      document.removeEventListener('keydown', onKeyDown);
      global.removeEventListener('beforeunload', onBeforeUnload);
    };
  }

  function azuBindArrowNav(opts) {
    const cfg = opts || {};
    const onKeyDown = function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      if (document.querySelector('dialog[open], .azu-diff-backdrop')) return;
      const active = document.activeElement;
      const tag = (active && active.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (active && active.isContentEditable)) return;
      const count = typeof cfg.getCount === 'function' ? Number(cfg.getCount()) : 0;
      if (!count) return;
      e.preventDefault();
      const cur = typeof cfg.getCurrentIndex === 'function' ? Number(cfg.getCurrentIndex()) : -1;
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const next = cur < 0 ? 0 : Math.max(0, Math.min(count - 1, cur + delta));
      if (next === cur && cur >= 0) return;
      if (typeof cfg.onSelect === 'function') cfg.onSelect(next);
      if (typeof cfg.getItemElement === 'function') {
        const el = cfg.getItemElement(next);
        if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return function () { document.removeEventListener('keydown', onKeyDown); };
  }

  function _mountMainSiteHubCloseBtn() {
    if (global.self === global.top) return;
    if (document.getElementById('azuHubCloseToolBtn') || document.querySelector('[data-azu-close-tool]')) return;
    const host =
      document.querySelector('.azu-unified-topbar .azu-tb-right, header.topbar .actions, header.top > div:last-child, .topbar .actions, .topbar-right, .topbar > div:last-child, header:not(.dialog-head) > div:last-child');
    if (!host) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'azuHubCloseToolBtn';
    btn.setAttribute('data-azu-close-tool', '1');
    btn.className = host.querySelector('.btn') ? 'btn small danger' : 'btn danger';
    btn.title = '關閉此工具分頁（不關閉 Hub）';
    btn.setAttribute('aria-label', '關閉此工具分頁');
    btn.textContent = '×';
    btn.addEventListener('click', function () { if (typeof global.azuRequestCloseTool === 'function') global.azuRequestCloseTool(); });
    host.appendChild(btn);
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', _mountMainSiteHubCloseBtn);
    } else {
      setTimeout(_mountMainSiteHubCloseBtn, 0);
    }
  }

  function azuBindSplitResizer(opts) {
    if (!opts) return null;
    const resizer = typeof opts.resizer === 'string' ? document.querySelector(opts.resizer) : opts.resizer;
    if (!resizer) return null;
    const min = Number.isFinite(Number(opts.min)) ? Number(opts.min) : 240;
    const getMax = typeof opts.max === 'function'
      ? opts.max
      : () => (Number.isFinite(Number(opts.max)) ? Number(opts.max) : 1200);
    const defaultWidth = Number.isFinite(Number(opts.defaultWidth)) ? Number(opts.defaultWidth) : null;
    const direction = opts.direction === 'right' ? 'right' : 'left';
    const cssVar = opts.cssVar || '';
    const storageKey = opts.storageKey || '';
    const bodyClass = opts.bodyClass || 'resizing-col';
    const canStart = typeof opts.canStart === 'function' ? opts.canStart : () => true;

    const apply = (px) => {
      const hi = Math.max(min, Number(getMax()) || min);
      const clamped = Math.max(min, Math.min(hi, Math.round(px)));
      if (cssVar) document.documentElement.style.setProperty(cssVar, clamped + 'px');
      if (typeof opts.onResize === 'function') opts.onResize(clamped);
      return clamped;
    };

    if (storageKey) {
      try {
        const saved = Number(localStorage.getItem(storageKey));
        if (Number.isFinite(saved) && saved >= min && saved <= (Number(getMax()) || 1200)) {
          apply(saved);
        }
      } catch (_) {}
    }

    let dragging = false;
    let lastWidth = null;
    resizer.addEventListener('mousedown', (e) => {
      if (!canStart()) return;
      e.preventDefault();
      dragging = true;
      resizer.classList.add('dragging');
      if (bodyClass) document.body.classList.add(bodyClass);
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const raw = direction === 'right' ? (window.innerWidth - e.clientX) : e.clientX;
      lastWidth = apply(raw);
    });
    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      resizer.classList.remove('dragging');
      if (bodyClass) document.body.classList.remove(bodyClass);
      if (storageKey && lastWidth) {
        try { localStorage.setItem(storageKey, String(lastWidth)); } catch (_) {}
      }
    });
    resizer.addEventListener('dblclick', () => {
      if (!canStart()) return;
      if (defaultWidth !== null) {
        apply(defaultWidth);
      } else if (cssVar) {
        document.documentElement.style.removeProperty(cssVar);
      }
      if (storageKey) {
        try { localStorage.removeItem(storageKey); } catch (_) {}
      }
    });
    return { apply };
  }

  function _ensureTopbarMoreStyle() {
    if (typeof document === 'undefined' || document.getElementById('azu-topbar-more-style')) return;
    const style = document.createElement('style');
    style.id = 'azu-topbar-more-style';
    style.textContent = [
      '.topbar-more-wrap{position:relative;display:inline-flex;align-items:center;}',
      '.topbar-more-panel{position:fixed;z-index:920;width:310px;max-width:calc(100vw - 16px);max-height:calc(100vh - 72px);overflow-y:auto;scrollbar-gutter:stable;display:none;flex-direction:column;gap:10px;padding:12px;border-radius:12px;border:1px solid var(--border,var(--line,rgba(148,163,184,0.28)));background:color-mix(in srgb,var(--panel,var(--paper,#0b1220)) 96%,transparent);backdrop-filter:blur(12px);box-shadow:0 18px 42px rgba(0,0,0,0.42);color:var(--text,var(--ink,#e2e8f0));}',
      '.topbar-more-wrap.open .topbar-more-panel,.topbar-more-panel.open{display:flex;}',
      '.topbar-more-wrap.open>[data-azu-more-btn],.topbar-more-wrap.open>#topbarMoreBtn{border-color:var(--accent,#38bdf8);color:var(--accent,#38bdf8);background:color-mix(in srgb,var(--accent,#38bdf8) 14%,transparent);}',
      '.tb-more-sec{display:flex;flex-direction:column;gap:6px;}',
      '.tb-more-sec+.tb-more-sec{padding-top:8px;border-top:1px solid var(--border,var(--line,rgba(148,163,184,0.22)));}',
      '.tb-more-lbl{font-size:11px;font-weight:700;color:var(--muted,#94a3b8);letter-spacing:.03em;}',
      '.tb-more-row{display:flex;align-items:center;gap:6px;}',
      '.tb-more-row>button:only-child,.tb-more-row>.btn:only-child{width:100%;justify-content:center;text-align:center;}',
      '.tb-more-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;}',
      '.tb-more-grid-3{grid-template-columns:repeat(3,minmax(0,1fr));}',
      '.tb-more-grid>button,.tb-more-grid>.btn{width:100%;justify-content:center;text-align:center;}',
      '.tb-more-check{display:flex;align-items:center;gap:6px;width:100%;padding:6px 8px;border-radius:7px;border:1px solid var(--border,var(--line,rgba(148,163,184,0.22)));background:var(--field,var(--panel-2,var(--surface-alt,transparent)));color:var(--text,var(--ink,inherit));font-size:12px;cursor:pointer;}',
      '.tb-more-check input[type="checkbox"]{margin:0;accent-color:var(--accent,#38bdf8);}',
      ':root[data-theme="light"] .topbar-more-panel{box-shadow:0 16px 38px rgba(15,23,42,0.16);}'
    ].join('');
    const head = document.head || document.documentElement;
    head.insertBefore(style, head.firstChild);
  }

  function azuInitTopbarMoreMenu(opts) {
    const cfg = opts || {};
    const wrap = typeof cfg.wrap === 'string'
      ? (document.getElementById(cfg.wrap) || document.querySelector(cfg.wrap))
      : (cfg.wrap || document.getElementById('topbarMoreWrap') || document.querySelector('[data-azu-more-wrap]'));
    if (!wrap) return null;
    if (wrap.dataset.azuMoreBound === '1') return wrap._azuMoreApi || null;
    const btn = typeof cfg.btn === 'string'
      ? (document.getElementById(cfg.btn) || document.querySelector(cfg.btn))
      : (cfg.btn || wrap.querySelector('[data-azu-more-btn]') || document.getElementById('topbarMoreBtn'));
    const panel = typeof cfg.panel === 'string'
      ? (document.getElementById(cfg.panel) || document.querySelector(cfg.panel))
      : (cfg.panel || wrap.querySelector('[data-azu-more-panel]') || document.getElementById('topbarMorePanel'));
    if (!btn || !panel) return null;

    _ensureTopbarMoreStyle();
    wrap.dataset.azuMoreBound = '1';

    const closeOnSelector = cfg.closeOnSelector || 'button:not([data-keep-open])';
    const place = function () {
      const r = btn.getBoundingClientRect();
      const top = Math.min(window.innerHeight - 48, Math.max(8, Math.round(r.bottom + 6)));
      const panelW = Math.min(310, Math.max(200, window.innerWidth - 16));
      const maxRight = Math.max(8, window.innerWidth - panelW - 8);
      const right = Math.min(maxRight, Math.max(8, Math.round(window.innerWidth - r.right)));
      panel.style.top = top + 'px';
      panel.style.right = right + 'px';
      panel.style.left = '';
    };
    const close = function () {
      if (!wrap.classList.contains('open') && !panel.classList.contains('open')) return;
      wrap.classList.remove('open');
      panel.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
    };
    const open = function () {
      document.querySelectorAll('.topbar-more-wrap.open').forEach(function (other) {
        if (other !== wrap && other._azuMoreApi && typeof other._azuMoreApi.close === 'function') {
          other._azuMoreApi.close();
        }
      });
      if (panel.parentNode !== document.body) {
        document.body.appendChild(panel);
      }
      place();
      wrap.classList.add('open');
      panel.classList.add('open');
      btn.setAttribute('aria-expanded', 'true');
    };
    const toggle = function () {
      if (wrap.classList.contains('open')) close(); else open();
    };

    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      toggle();
    });
    panel.addEventListener('click', function (e) {
      if (closeOnSelector && e.target.closest(closeOnSelector)) {
        close();
      }
    });
    document.addEventListener('click', function (e) {
      if (!wrap.contains(e.target) && !panel.contains(e.target)) close();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && wrap.classList.contains('open')) close();
    });
    global.addEventListener('resize', function () {
      if (wrap.classList.contains('open')) place();
    });

    const api = { open: open, close: close, toggle: toggle, place: place };
    wrap._azuMoreApi = api;
    return api;
  }

  function _autoInitTopbarMoreMenus() {
    document.querySelectorAll('[data-azu-more-wrap]').forEach(function (el) {
      azuInitTopbarMoreMenu({ wrap: el });
    });
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', _autoInitTopbarMoreMenus);
    } else {
      setTimeout(_autoInitTopbarMoreMenus, 0);
    }
  }

  async function azuConfirmSafe(message, opts) {
    const msg = String(message == null ? '' : message);
    if (typeof global.azuConfirm === 'function') {
      return Boolean(await global.azuConfirm(msg, opts || {}));
    }
    return global.confirm(msg);
  }

  function azuSyncDirtyUI(opts) {
    const cfg = opts || {};
    const dirty = Boolean(cfg.dirty);
    const badge = typeof cfg.badge === 'string' ? document.getElementById(cfg.badge) : cfg.badge;
    if (badge) {
      badge.textContent = dirty ? (cfg.dirtyText || '未儲存') : (cfg.syncedText || '已同步');
      badge.classList.toggle('dirty', dirty);
      badge.classList.toggle('is-dirty', dirty);
      badge.classList.toggle('is-synced', !dirty);
    }
    const discardBtn = typeof cfg.discardBtn === 'string' ? document.getElementById(cfg.discardBtn) : cfg.discardBtn;
    if (discardBtn) discardBtn.disabled = !dirty || Boolean(cfg.disabled);
    return dirty;
  }

  function azuBindHistoryControls(opts) {
    const cfg = opts || {};
    const history = cfg.history;
    if (!history) return null;
    const undoBtn = typeof cfg.undoBtn === 'string' ? document.getElementById(cfg.undoBtn) : cfg.undoBtn;
    const redoBtn = typeof cfg.redoBtn === 'string' ? document.getElementById(cfg.redoBtn) : cfg.redoBtn;
    const sync = function (info) {
      const canUndo = info ? Boolean(info.canUndo) : (typeof history.canUndo === 'function' && history.canUndo());
      const canRedo = info ? Boolean(info.canRedo) : (typeof history.canRedo === 'function' && history.canRedo());
      if (undoBtn) undoBtn.disabled = !canUndo;
      if (redoBtn) redoBtn.disabled = !canRedo;
    };
    if (undoBtn) undoBtn.addEventListener('click', function () { history.undo(); });
    if (redoBtn) redoBtn.addEventListener('click', function () { history.redo(); });
    const unbindKeys = cfg.bindKeys === false ? null : azuBindUndoRedoKeys({
      canUndo: function () { return typeof history.canUndo === 'function' && history.canUndo(); },
      canRedo: function () { return typeof history.canRedo === 'function' && history.canRedo(); },
      onUndo: function () { history.undo(); },
      onRedo: function () { history.redo(); },
    });
    sync();
    return { sync: sync, unbindKeys: unbindKeys };
  }

  async function azuNavigateBack(opts) {
    const cfg = opts || {};
    const dirty = typeof cfg.isDirty === 'function' ? Boolean(cfg.isDirty()) : false;
    if (dirty) {
      const msg = cfg.confirmMessage || '目前尚有未儲存的變更，確定要返回並放棄變更嗎？';
      const ok = await azuConfirmSafe(msg, { title: '返回前確認', confirmText: '放棄並返回', cancelText: '留在此頁', danger: true });
      if (!ok) return false;
      if (typeof cfg.onConfirmLeave === 'function') {
        try { await cfg.onConfirmLeave(); } catch (_) {}
      }
    }
    if (global.parent && global.parent !== global) {
      try { global.parent.postMessage({ type: 'azu-hub-home' }, '*'); return true; } catch (_) {}
    }
    if (global.history && global.history.length > 1) {
      global.history.back();
      return true;
    }
    if (cfg.fallbackUrl) {
      global.location.href = cfg.fallbackUrl;
      return true;
    }
    if (typeof global.azuToast === 'function') {
      global.azuToast('目前為獨立分頁模式，可直接切換或關閉分頁。');
    }
    return false;
  }

  function azuInitUnifiedBackBtn(btnOrId, opts) {
    const btn = typeof btnOrId === 'string'
      ? (document.getElementById(btnOrId) || document.querySelector(btnOrId))
      : (btnOrId || document.querySelector('[data-azu-back-btn]'));
    if (!btn) return null;
    if (global.self !== global.top) {
      btn.hidden = true;
      btn.style.display = 'none';
      const next = btn.nextElementSibling;
      if (next && next.classList.contains('azu-tb-divider')) {
        next.hidden = true;
        next.style.display = 'none';
      }
      return btn;
    }
    const cfg = opts || {};
    btn._azuBackCfg = cfg;
    if (btn.dataset.azuBackBound === '1') return btn;
    btn.dataset.azuBackBound = '1';
    btn.addEventListener('click', function () {
      azuNavigateBack(btn._azuBackCfg || {});
    });
    return btn;
  }

  function _autoInitUnifiedBackBtns() {
    document.querySelectorAll('[data-azu-back-btn]').forEach(function (el) {
      if (el.dataset.azuBackBound !== '1') azuInitUnifiedBackBtn(el, {});
    });
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', _autoInitUnifiedBackBtns);
    } else {
      setTimeout(_autoInitUnifiedBackBtns, 0);
    }
  }

  function azuBindUndoRedoKeys(opts) {
    const cfg = opts || {};
    const onKeyDown = function (e) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (document.querySelector('dialog[open], .azu-diff-backdrop, .modal-backdrop.open')) return;
      const active = document.activeElement;
      const tag = (active && active.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (active && active.isContentEditable)) return;
      const key = String(e.key || '').toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (typeof cfg.canUndo === 'function' && !cfg.canUndo()) return;
        if (typeof cfg.onUndo === 'function') {
          e.preventDefault();
          cfg.onUndo(e);
        }
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        if (typeof cfg.canRedo === 'function' && !cfg.canRedo()) return;
        if (typeof cfg.onRedo === 'function') {
          e.preventDefault();
          cfg.onRedo(e);
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return function () { document.removeEventListener('keydown', onKeyDown); };
  }

  global.azuBindThemeBtn = azuBindThemeBtn;
  global.azuNavigateBack = azuNavigateBack;
  global.azuInitUnifiedBackBtn = azuInitUnifiedBackBtn;
  global.azuBindUndoRedoKeys = azuBindUndoRedoKeys;
  global.azuConfirmSafe = azuConfirmSafe;
  global.azuSyncDirtyUI = azuSyncDirtyUI;
  global.azuBindHistoryControls = azuBindHistoryControls;
  global.azuFetchJson = azuFetchJson;
  global.azuPostJson = azuPostJson;
  global.azuBindSaveGuard = azuBindSaveGuard;
  global.azuBindArrowNav = azuBindArrowNav;
  global.azuBindSplitResizer = azuBindSplitResizer;
  global.azuInitTopbarMoreMenu = azuInitTopbarMoreMenu;
})(window);
