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
      document.querySelector('header.topbar .actions, header.top > div:last-child, .topbar .actions, .topbar-right, .topbar > div:last-child, header:not(.dialog-head) > div:last-child');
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

  global.azuBindThemeBtn = azuBindThemeBtn;
  global.azuFetchJson = azuFetchJson;
  global.azuPostJson = azuPostJson;
  global.azuBindSaveGuard = azuBindSaveGuard;
  global.azuBindArrowNav = azuBindArrowNav;
  global.azuBindSplitResizer = azuBindSplitResizer;
})(window);
