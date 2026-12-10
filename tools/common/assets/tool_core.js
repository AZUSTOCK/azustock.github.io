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


  function azuGetTaToggleSvg(expanded) {
    const key = expanded ? 'textareaCollapse' : 'textareaExpand';
    const raw = global.AZU_SVGS && global.AZU_SVGS[key];
    return (typeof raw === 'string' && raw.trim().startsWith('<svg')) ? raw : (expanded ? '收合' : '展開');
  }

  function azuSyncTaToggleBtn(btn, expanded) {
    if (!btn) return;
    const isExp = Boolean(expanded);
    const label = isExp ? '收合文字區塊' : '展開文字區塊';
    btn.innerHTML = azuGetTaToggleSvg(isExp);
    btn.setAttribute('data-tooltip', label);
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-expanded', String(isExp));
  }

  function _ensureTextareaToggleStyles() {
    if (typeof document === 'undefined' || document.getElementById('azu-ta-toggle-style')) return;
    const st = document.createElement('style');
    st.id = 'azu-ta-toggle-style';
    st.textContent = [
      '.azu-ta-wrap{position:relative;width:100%;display:block;}',
      '.azu-ta-wrap>textarea{width:100%;box-sizing:border-box;}',
      '.azu-ta-toggle-btn{position:absolute;top:8px;right:20px;z-index:6;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border-radius:7px;border:1px solid rgba(148,163,184,.30);background:rgba(15,23,42,.78);color:#94a3b8;backdrop-filter:blur(4px);cursor:pointer;opacity:.78;transition:opacity .15s ease,color .15s ease,border-color .15s ease,background .15s ease;}',
      '.azu-ta-toggle-btn:hover,.azu-ta-toggle-btn:focus-visible{opacity:1;color:var(--accent,#38bdf8);border-color:rgba(56,189,248,.58);background:rgba(15,23,42,.94);}',
      '.azu-ta-toggle-btn[aria-expanded="true"]{color:var(--accent,#38bdf8);border-color:rgba(56,189,248,.46);}',
      'html[data-theme="light"] .azu-ta-toggle-btn{background:rgba(255,255,255,.88);color:#475569;border-color:rgba(100,116,139,.32);}',
      'html[data-theme="light"] .azu-ta-toggle-btn:hover,html[data-theme="light"] .azu-ta-toggle-btn:focus-visible{color:var(--accent,#0284c7);border-color:rgba(2,132,199,.58);background:#ffffff;}',
      'html[data-theme="light"] .azu-ta-toggle-btn[aria-expanded="true"]{color:var(--accent,#0284c7);border-color:rgba(2,132,199,.46);}',
      '.azu-ta-toggle-btn svg,.azu-ta-inline-btn svg{display:block;width:15px;height:15px;flex:0 0 auto;pointer-events:none;}',
      '.azu-ta-inline-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;padding:3px 6px;}',
      '.azu-ta-toggle-btn[data-tooltip]::after,.azu-ta-inline-btn[data-tooltip]::after{content:attr(data-tooltip);position:absolute;right:calc(100% + 7px);top:50%;transform:translateY(-50%);padding:4px 8px;border-radius:6px;background:#0f172a;color:#e2e8f0;border:1px solid rgba(56,189,248,.36);box-shadow:0 4px 12px rgba(0,0,0,.35);font:600 11.5px/1.2 system-ui,sans-serif;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .12s ease;z-index:20;}',
      '.azu-ta-toggle-btn[data-tooltip]:hover::after,.azu-ta-toggle-btn[data-tooltip]:focus-visible::after,.azu-ta-inline-btn[data-tooltip]:hover::after,.azu-ta-inline-btn[data-tooltip]:focus-visible::after{opacity:1;}',
      'html[data-theme="light"] .azu-ta-toggle-btn[data-tooltip]::after,html[data-theme="light"] .azu-ta-inline-btn[data-tooltip]::after{background:#1e293b;color:#f8fafc;border-color:rgba(148,163,184,.4);}'
    ].join('');
    (document.head || document.documentElement).appendChild(st);
  }

  function _attachTextareaToggle(ta) {
    if (!ta || ta.nodeType !== 1 || ta.tagName !== 'TEXTAREA') return;
    if (ta.dataset.azuTaBound === '1' || ta.hasAttribute('data-azu-no-expand')) return;
    if (ta.closest && ta.closest('#visualBlocksMount')) return;
    if (ta.id === 'f_md' && !ta.classList.contains('cs-md-hl-ta')) return;
    const parent = ta.parentElement;
    if (!parent) return;

    _ensureTextareaToggleStyles();
    ta.dataset.azuTaBound = '1';

    const isMdHl = parent.classList.contains('cs-md-hl-wrap');
    let host = parent;
    if (!isMdHl) {
      const wrap = document.createElement('div');
      wrap.className = 'azu-ta-wrap';
      const syncVis = function () {
        wrap.style.display = (ta.hidden || ta.style.display === 'none') ? 'none' : '';
      };
      parent.insertBefore(wrap, ta);
      wrap.appendChild(ta);
      syncVis();
      if (typeof MutationObserver === 'function') {
        new MutationObserver(syncVis).observe(ta, { attributes: true, attributeFilter: ['style', 'hidden'] });
      }
      host = wrap;
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'azu-ta-toggle-btn';
    let expanded = false;
    let savedHeight = '';
    let savedMaxHeight = '';
    let savedWrapHeight = '';

    btn.addEventListener('click', function () {
      if (!expanded) {
        savedHeight = ta.style.height;
        savedMaxHeight = ta.style.maxHeight;
        savedWrapHeight = isMdHl ? host.style.height : '';
        const curH = ta.getBoundingClientRect().height || ta.offsetHeight || 120;
        const targetH = Math.min(6000, Math.max(ta.scrollHeight + 24, Math.round(curH) + 180, 360));
        ta.style.height = targetH + 'px';
        ta.style.maxHeight = 'none';
        if (isMdHl) host.style.height = targetH + 'px';
        expanded = true;
      } else {
        ta.style.height = savedHeight;
        ta.style.maxHeight = savedMaxHeight;
        if (isMdHl) host.style.height = savedWrapHeight;
        expanded = false;
      }
      azuSyncTaToggleBtn(btn, expanded);
    });

    azuSyncTaToggleBtn(btn, false);
    host.appendChild(btn);
  }

  function azuEnhanceTextareas(root) {
    if (typeof document === 'undefined') return;
    const scope = root && root.querySelectorAll ? root : document;
    const list = scope.querySelectorAll('textarea');
    for (let i = 0; i < list.length; i++) _attachTextareaToggle(list[i]);
  }

  function _hasUnboundTextarea(nodes) {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!n || n.nodeType !== 1) continue;
      if (n.tagName === 'TEXTAREA' && n.dataset.azuTaBound !== '1') return true;
      if (n.querySelector && n.querySelector('textarea:not([data-azu-ta-bound="1"])')) return true;
    }
    return false;
  }

  if (typeof document !== 'undefined') {
    let _taScanQueued = false;
    const scheduleTaScan = function () {
      if (_taScanQueued) return;
      _taScanQueued = true;
      setTimeout(function () {
        _taScanQueued = false;
        azuEnhanceTextareas(document);
      }, 0);
    };
    const startTaAutoEnhance = function () {
      _ensureTextareaToggleStyles();
      azuEnhanceTextareas(document);
      if (typeof MutationObserver === 'function' && document.body) {
        const obs = new MutationObserver(function (muts) {
          for (let i = 0; i < muts.length; i++) {
            if (muts[i].addedNodes && muts[i].addedNodes.length && _hasUnboundTextarea(muts[i].addedNodes)) {
              scheduleTaScan();
              return;
            }
          }
        });
        obs.observe(document.body, { childList: true, subtree: true });
      }
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startTaAutoEnhance);
    } else {
      setTimeout(startTaAutoEnhance, 0);
    }
  }

  global.azuGetTaToggleSvg = azuGetTaToggleSvg;
  global.azuSyncTaToggleBtn = azuSyncTaToggleBtn;
  global.azuEnhanceTextareas = azuEnhanceTextareas;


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

  /* ── Global Frosted Glass + Keycap Tooltip Controller ── */
  const _AZU_KBD_RE = /\(((?:Ctrl|Cmd|Alt|Shift|Meta|Esc|Enter|Tab|Space|Backspace|Delete|F\d{1,2})(?:\s*\+\s*[A-Za-z0-9+\-/]+)?)\)/gi;

  function _azuFormatTooltipHtml(text) {
    const safe = azuEscapeHtml(text);
    return safe.replace(_AZU_KBD_RE, function (_m, key) {
      return '<kbd class="azu-tip-kbd">' + key + '</kbd>';
    });
  }

  function _ensureTooltipStyles() {
    if (typeof document === 'undefined' || document.getElementById('azu-tooltip-style')) return;
    const style = document.createElement('style');
    style.id = 'azu-tooltip-style';
    style.textContent = [
      '.azu-tip-pop{position:fixed;z-index:99999;pointer-events:none;max-width:300px;padding:6px 10px;border-radius:8px;font:500 12px/1.4 system-ui,-apple-system,"Segoe UI","Noto Sans TC",sans-serif;letter-spacing:.01em;white-space:pre-wrap;overflow-wrap:anywhere;background:rgba(15,23,42,.88);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);color:#f1f5f9;border:1px solid rgba(255,255,255,.14);box-shadow:0 10px 26px rgba(2,6,23,.55),inset 0 1px 0 rgba(255,255,255,.08);opacity:0;transform:translateY(3px) scale(.98);transition:opacity .12s ease,transform .12s ease;}',
      '.azu-tip-pop.show{opacity:1;transform:translateY(0) scale(1);}',
      '.azu-tip-arrow{position:absolute;width:8px;height:8px;transform:rotate(45deg);bottom:-5px;left:50%;margin-left:-4px;background:rgba(15,23,42,.94);border-right:1px solid rgba(255,255,255,.14);border-bottom:1px solid rgba(255,255,255,.14);}',
      '.azu-tip-pop.is-below .azu-tip-arrow{bottom:auto;top:-5px;border-right:0;border-bottom:0;border-left:1px solid rgba(255,255,255,.14);border-top:1px solid rgba(255,255,255,.14);}',
      '.azu-tip-kbd{display:inline-block;padding:1px 5px;margin:0 1px 0 4px;border-radius:4px;font:700 10.5px/1.3 ui-monospace,Consolas,monospace;background:rgba(148,163,184,.18);border:1px solid rgba(148,163,184,.36);color:#7dd3fc;box-shadow:inset 0 -1px 0 rgba(0,0,0,.35);vertical-align:baseline;}',
      'html[data-theme="light"] .azu-tip-pop{background:rgba(255,255,255,.92);color:#0f172a;border-color:rgba(15,23,42,.14);box-shadow:0 10px 24px rgba(15,23,42,.14),inset 0 1px 0 rgba(255,255,255,.92);}',
      'html[data-theme="light"] .azu-tip-arrow{background:rgba(255,255,255,.96);border-right-color:rgba(15,23,42,.14);border-bottom-color:rgba(15,23,42,.14);}',
      'html[data-theme="light"] .azu-tip-pop.is-below .azu-tip-arrow{border-left-color:rgba(15,23,42,.14);border-top-color:rgba(15,23,42,.14);}',
      'html[data-theme="light"] .azu-tip-kbd{background:#f1f5f9;border-color:rgba(15,23,42,.2);color:#0369a1;box-shadow:inset 0 -1px 0 rgba(15,23,42,.12);}',
    ].join('');
    document.head.appendChild(style);
  }

  function _resolveTooltipText(el) {
    if (!el || el.nodeType !== 1) return '';
    const uiKey = el.getAttribute('data-azu-ui-title');
    if (uiKey) {
      const fb = el.getAttribute('data-azu-ui-title-fb') || uiKey;
      return typeof global.azuUiString === 'function' ? global.azuUiString(uiKey, fb) : fb;
    }
    const raw = el.getAttribute('data-azu-tip') || el.getAttribute('title') || '';
    if (!raw) return '';
    if (typeof global.azuTranslateText === 'function' && !el.closest('script,style,code,[translate="no"]')) {
      return global.azuTranslateText(raw);
    }
    return raw;
  }

  function _initGlobalTooltips() {
    if (typeof document === 'undefined' || !document.body || document._azuTipBound) return;
    document._azuTipBound = true;
    _ensureTooltipStyles();

    const tip = document.createElement('div');
    tip.className = 'azu-tip-pop';
    tip.setAttribute('role', 'tooltip');
    tip.innerHTML = '<span class="azu-tip-body"></span><span class="azu-tip-arrow"></span>';
    document.body.appendChild(tip);
    const bodyEl = tip.querySelector('.azu-tip-body');
    const arrowEl = tip.querySelector('.azu-tip-arrow');

    let activeEl = null;
    let showTimer = null;

    const findTipTarget = function (node) {
      if (!node || !node.closest) return null;
      const el = node.closest('[title], [data-azu-tip], [data-azu-ui-title]');
      if (!el || el.classList.contains('azu-ta-toggle-btn') || el.classList.contains('azu-ta-inline-btn')) return null;
      return el;
    };

    const promoteTitle = function (el) {
      if (!el) return;
      const t = el.getAttribute('title');
      if (t !== null && t !== '') {
        el.setAttribute('data-azu-tip', t);
        el.removeAttribute('title');
      }
    };

    const positionTip = function (el) {
      if (!el || !el.isConnected) { hideTip(); return; }
      const txt = _resolveTooltipText(el);
      if (!txt) { hideTip(); return; }
      bodyEl.innerHTML = _azuFormatTooltipHtml(txt);
      tip.classList.add('show');
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) { hideTip(); return; }
      const tw = tip.offsetWidth;
      const th = tip.offsetHeight;
      const vw = global.innerWidth || document.documentElement.clientWidth || 1024;
      const btnCenterX = r.left + r.width / 2;
      let left = btnCenterX - tw / 2;
      left = Math.max(8, Math.min(vw - tw - 8, left));
      let top = r.top - th - 9;
      let below = false;
      if (top < 8) {
        top = r.bottom + 9;
        below = true;
      }
      tip.classList.toggle('is-below', below);
      tip.style.left = Math.round(left) + 'px';
      tip.style.top = Math.round(top) + 'px';
      const arrowX = Math.max(12, Math.min(tw - 12, btnCenterX - left));
      arrowEl.style.left = Math.round(arrowX) + 'px';
    };

    const hideTip = function () {
      if (showTimer) { clearTimeout(showTimer); showTimer = null; }
      activeEl = null;
      tip.classList.remove('show');
    };

    const scheduleShow = function (el, delayMs) {
      if (!el) return;
      promoteTitle(el);
      if (!_resolveTooltipText(el)) { hideTip(); return; }
      if (activeEl === el && tip.classList.contains('show')) {
        positionTip(el);
        return;
      }
      if (showTimer) clearTimeout(showTimer);
      activeEl = el;
      showTimer = setTimeout(function () {
        showTimer = null;
        if (activeEl === el) positionTip(el);
      }, delayMs);
    };

    document.addEventListener('pointerover', function (e) {
      const el = findTipTarget(e.target);
      if (el) scheduleShow(el, 160);
      else if (activeEl) hideTip();
    });
    document.addEventListener('pointerout', function (e) {
      if (!activeEl) return;
      const rel = e.relatedTarget;
      if (!rel || !activeEl.contains(rel)) hideTip();
    });
    document.addEventListener('focusin', function (e) {
      const el = findTipTarget(e.target);
      if (el) scheduleShow(el, 80);
    });
    document.addEventListener('focusout', hideTip);
    document.addEventListener('pointerdown', hideTip, { capture: true });
    document.addEventListener('scroll', hideTip, { capture: true, passive: true });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') hideTip();
    });
    global.addEventListener('azu:langchange', function () {
      if (activeEl && tip.classList.contains('show')) positionTip(activeEl);
    });
  }

  global.azuFormatTooltipHtml = _azuFormatTooltipHtml;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _initGlobalTooltips);
    else setTimeout(_initGlobalTooltips, 0);
  }

  global.azuBindSplitResizer = azuBindSplitResizer;
  global.azuBindDragReorder = azuBindDragReorder;
  global.azuBindArrowNav = azuBindArrowNav;
})(window);
