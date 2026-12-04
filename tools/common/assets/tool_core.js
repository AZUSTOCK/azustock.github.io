(function (global) {
  'use strict';

  function azuEscapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let _toastTimer = null;
  function azuToast(msg, isErr) {
    let el = document.getElementById('azu-global-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'azu-global-toast';
      el.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:99999;padding:9px 14px;border-radius:9px;font:600 12.5px/1.4 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35);transition:opacity .2s ease,transform .2s ease;opacity:0;pointer-events:none;transform:translateY(8px);';
      document.body.appendChild(el);
    }
    el.textContent = String(msg || '');
    el.style.background = isErr ? '#7f1d1d' : '#0f172a';
    el.style.color = isErr ? '#fecaca' : '#e2e8f0';
    el.style.border = isErr ? '1px solid rgba(248,113,113,.5)' : '1px solid rgba(56,189,248,.45)';
    el.style.opacity = '1';
    el.style.transform = 'translateY(0)';
    clearTimeout(_toastTimer);
    _toastTimer = setTimeout(function () {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
    }, 2800);
  }


  function azuBindThemeBtn(btnOrId, onApply) {
    const btn = typeof btnOrId === 'string' ? document.getElementById(btnOrId) : btnOrId;
    if (!btn) return;
    const sync = function (t) {
      const mode = (t === 'light' || t === 'dark') ? t : (global.azuToolsTheme ? global.azuToolsTheme.get() : 'dark');
      if (typeof onApply === 'function') onApply(mode, btn);
    };
    btn.addEventListener('click', function () {
      if (global.azuToolsTheme) global.azuToolsTheme.toggle();
    });
    global.addEventListener('azu:theme-change', function (e) { sync(e && e.detail); });
    sync();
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

  global.azuBindThemeBtn = azuBindThemeBtn;

  global.azuEscapeHtml = azuEscapeHtml;
  global.azuToast = azuToast;
})(window);
