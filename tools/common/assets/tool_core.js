(function (global) {
  'use strict';

  function azuEscapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let _toastTimer = null;
  function azuToast(msg, isErr, durationMs) {
    let el = document.getElementById('azu-global-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'azu-global-toast';
      el.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483000;max-width:420px;padding:9px 14px;border-radius:9px;font:600 12.5px/1.4 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35);transition:opacity .2s ease,transform .2s ease;opacity:0;pointer-events:none;transform:translateY(8px);';
      document.body.appendChild(el);
    }
    el.textContent = String(msg || '');
    el.style.background = isErr ? '#7f1d1d' : '#0f172a';
    el.style.color = isErr ? '#fecaca' : '#e2e8f0';
    el.style.border = isErr ? '1px solid rgba(248,113,113,.5)' : '1px solid rgba(56,189,248,.45)';
    el.style.opacity = '1';
    el.style.transform = 'translateY(0)';
    clearTimeout(_toastTimer);
    const delay = typeof durationMs === 'number' && durationMs > 0 ? durationMs : (isErr ? 4200 : 2800);
    _toastTimer = setTimeout(function () {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
    }, delay);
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
    const headers = Object.assign({ 'Content-Type': 'application/json' }, meta.headers || {});
    if (meta.tokenHeader && meta.token) {
      headers[meta.tokenHeader] = meta.token;
    }
    return azuFetchJson(
      url,
      { method: meta.method || 'POST', headers: headers, body: JSON.stringify(body == null ? {} : body), signal: meta.signal },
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

  function azuHydrateSvgs(root, dataAttr) {
    const scope = root || document;
    const attr = dataAttr || 'data-svg';
    const map = global.AZU_SVGS || {};
    scope.querySelectorAll('[' + attr + ']').forEach(function (el) {
      const key = el.getAttribute(attr);
      const raw = key ? map[key] : '';
      if (typeof raw === 'string' && raw.trim().startsWith('<svg')) el.innerHTML = raw;
    });
  }

  function azuResetCopyBtn(btnOrId, defaultText) {
    const btn = typeof btnOrId === 'string' ? document.getElementById(btnOrId) : btnOrId;
    if (!btn) return;
    clearTimeout(btn._azuCopyTimer);
    btn._azuCopyTimer = null;
    if (typeof defaultText === 'string') btn.textContent = defaultText;
  }

  async function azuCopyWithReset(btnOrId, text, opts) {
    const btn = typeof btnOrId === 'string' ? document.getElementById(btnOrId) : btnOrId;
    if (!btn) return false;
    const cfg = opts || {};
    const resetText = typeof cfg.resetText === 'string' ? cfg.resetText : (btn.dataset.azuCopyLabel || btn.textContent);
    btn.dataset.azuCopyLabel = resetText;
    clearTimeout(btn._azuCopyTimer);
    let ok = false;
    try {
      await navigator.clipboard.writeText(String(text == null ? '' : text));
      btn.textContent = cfg.copiedText || '已複製';
      ok = true;
    } catch (err) {
      btn.textContent = cfg.failedText || '請反白路徑複製';
    }
    const delay = typeof cfg.delayMs === 'number' && cfg.delayMs > 0 ? cfg.delayMs : 1600;
    btn._azuCopyTimer = setTimeout(function () {
      btn.textContent = resetText;
      btn._azuCopyTimer = null;
    }, delay);
    return ok;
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

  global.azuBindThemeBtn = azuBindThemeBtn;
  global.azuEscapeHtml = azuEscapeHtml;
  if (typeof global.azuEsc !== 'function') global.azuEsc = azuEscapeHtml;
  global.azuToast = azuToast;
  global.azuFetchJson = azuFetchJson;
  global.azuPostJson = azuPostJson;
  global.azuHydrateSvgs = azuHydrateSvgs;
  global.azuCopyWithReset = azuCopyWithReset;
  global.azuResetCopyBtn = azuResetCopyBtn;
  global.azuBindSaveGuard = azuBindSaveGuard;

  function azuRequestCloseTool() {
    if (global.self !== global.top) {
      try { global.top.postMessage({ type: 'azu-hub-close-tool' }, '*'); } catch (_) {}
      return true;
    }
    return false;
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
    btn.addEventListener('click', azuRequestCloseTool);
    host.appendChild(btn);
  }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', _mountMainSiteHubCloseBtn);
    } else {
      setTimeout(_mountMainSiteHubCloseBtn, 0);
    }
  }


  if (typeof document !== 'undefined') {
    document.addEventListener('keydown', function (e) {
      if (!e || e.key !== 'Escape' || e.defaultPrevented) return;
      const modals = document.querySelectorAll('.modal.open, .modal-backdrop.open, .guide-backdrop.open, .azu-modal-backdrop.open');
      const top = modals.length ? modals[modals.length - 1] : null;
      if (!top) return;
      top.classList.remove('open');
      top.setAttribute('aria-hidden', 'true');
    });
  }

  global.azuRequestCloseTool = azuRequestCloseTool;

  function azuBindDragReorder(container, itemSelector, onMove, opts) {
    if (!container || typeof onMove !== 'function') return;
    const cfg = opts || {};
    const ignoreSel = cfg.ignoreSelector || 'input, select, textarea, button';
    const items = Array.prototype.slice.call(container.querySelectorAll(itemSelector));
    let fromIdx = -1;
    const clearHints = function () {
      items.forEach(function (el) {
        el.classList.remove('is-dragging', 'drag-over-top', 'drag-over-bottom');
        if (cfg.inlineHint) { el.style.opacity = ''; el.style.boxShadow = ''; }
      });
    };
    items.forEach(function (el, idx) {
      el.draggable = true;
      el.addEventListener('dragstart', function (e) {
        if (e.target && e.target.closest(ignoreSel)) { e.preventDefault(); return; }
        fromIdx = idx;
        el.classList.add('is-dragging');
        if (cfg.inlineHint) el.style.opacity = '0.42';
        if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(idx)); }
      });
      el.addEventListener('dragover', function (e) {
        if (fromIdx < 0) return;
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const isTop = (e.clientY - rect.top) < rect.height / 2;
        items.forEach(function (r) {
          r.classList.remove('drag-over-top', 'drag-over-bottom');
          if (cfg.inlineHint) r.style.boxShadow = '';
        });
        el.classList.add(isTop ? 'drag-over-top' : 'drag-over-bottom');
        if (cfg.inlineHint) {
          el.style.boxShadow = isTop ? 'inset 0 2px 0 0 var(--accent, #38bdf8)' : 'inset 0 -2px 0 0 var(--accent, #38bdf8)';
        }
      });
      el.addEventListener('drop', function (e) {
        e.preventDefault();
        const src = fromIdx;
        fromIdx = -1;
        clearHints();
        if (src < 0) return;
        const rect = el.getBoundingClientRect();
        let dest = ((e.clientY - rect.top) >= rect.height / 2) ? idx + 1 : idx;
        if (src < dest) dest -= 1;
        if (dest !== src && dest >= 0 && dest < items.length) onMove(src, dest);
      });
      el.addEventListener('dragend', function () { fromIdx = -1; clearHints(); });
    });
  }

  global.azuBindDragReorder = azuBindDragReorder;
  global.azuBindArrowNav = azuBindArrowNav;
})(window);
