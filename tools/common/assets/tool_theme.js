(function () {
  'use strict';

  var TKEY = 'azu_tools_ui_theme';
  var OV_KEY_PREFIX = 'azu_tools_ui_overrides_';
  var _appliedOverrideKeys = [];

  function applyThemeOverrides(overrides) {
    var root = document.documentElement;
    for (var i = 0; i < _appliedOverrideKeys.length; i++) {
      root.style.removeProperty(_appliedOverrideKeys[i]);
    }
    _appliedOverrideKeys = [];
    if (!overrides || typeof overrides !== 'object') return;
    var aliasMap = {
      '--panel': ['--paper', '--surface'],
      '--panel-2': ['--surface-alt'],
      '--border': ['--line'],
    };
    Object.keys(overrides).forEach(function (k) {
      if (typeof k !== 'string' || k.indexOf('--') !== 0) return;
      var val = overrides[k];
      if (typeof val !== 'string' || !val.trim()) return;
      root.style.setProperty(k, val);
      _appliedOverrideKeys.push(k);
      var aliases = aliasMap[k];
      if (aliases) {
        aliases.forEach(function (ak) {
          if (!overrides[ak]) {
            root.style.setProperty(ak, val);
            _appliedOverrideKeys.push(ak);
          }
        });
      }
    });
  }

  function loadSavedOverrides(theme) {
    try {
      var raw = localStorage.getItem(OV_KEY_PREFIX + theme);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function saveOverrides(theme, overrides) {
    try {
      if (overrides && typeof overrides === 'object' && Object.keys(overrides).length) {
        localStorage.setItem(OV_KEY_PREFIX + theme, JSON.stringify(overrides));
      } else {
        localStorage.removeItem(OV_KEY_PREFIX + theme);
      }
    } catch (e) {}
  }

  function applyToolTheme(theme, overrides) {
    if (theme !== 'light' && theme !== 'dark') return;
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;
    applyThemeOverrides(overrides !== undefined ? overrides : loadSavedOverrides(theme));
    window.dispatchEvent(new CustomEvent('azu:theme-change', { detail: theme }));
  }

  window.azuToolsTheme = {
    get: function () {
      try {
        return (
          localStorage.getItem(TKEY) ||
          document.documentElement.getAttribute('data-theme') ||
          'dark'
        );
      } catch (e) {
        return 'dark';
      }
    },
    set: function (theme, overrides) {
      try {
        localStorage.setItem(TKEY, theme);
      } catch (e) {}
      if (overrides !== undefined) saveOverrides(theme, overrides);
      applyToolTheme(theme, overrides);
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: 'azu-tool-theme', theme: theme }, '*');
          window.parent.postMessage({ type: 'azu-theme', theme: theme }, '*');
        }
      } catch (e) {}
      document.querySelectorAll('iframe').forEach(function (frame) {
        try {
          if (frame.contentWindow) {
            frame.contentWindow.postMessage({ type: 'azu-tool-theme', theme: theme }, '*');
          }
        } catch (e) {}
      });
    },
    toggle: function () {
      this.set(this.get() === 'dark' ? 'light' : 'dark');
    },
  };

  try {
    var saved = localStorage.getItem(TKEY);
    if (saved === 'light' || saved === 'dark') applyToolTheme(saved);
  } catch (e) {}

  window.addEventListener('storage', function (e) {
    if (e.key === TKEY && (e.newValue === 'light' || e.newValue === 'dark')) {
      applyToolTheme(e.newValue);
    }
  });

  window.addEventListener('message', function (e) {
    if (
      e.data &&
      (e.data.type === 'azu-tool-theme' || e.data.type === 'azu-theme') &&
      (e.data.theme === 'light' || e.data.theme === 'dark')
    ) {
      try {
        localStorage.setItem(TKEY, e.data.theme);
      } catch (err) {}
      if (e.data.overrides !== undefined) {
        saveOverrides(e.data.theme, e.data.overrides);
        applyToolTheme(e.data.theme, e.data.overrides);
      } else {
        applyToolTheme(e.data.theme);
      }
    }
  });

  document.addEventListener('DOMContentLoaded', function () {
    if (document.getElementById('siteVersionPill') || document.getElementById('hub-ver-pill')) {
      return;
    }
    var v = window.AZU_VERSION;
    if (!v || !v.version) return;
    var pill = document.createElement('span');
    pill.id = 'azu-hdr-ver-pill';
    pill.title =
      '工具版本：' + v.version +
      '｜主站版號：' + (v.site_version || '-') +
      '（' + (v.status || '-') + '）';
    pill.style.cssText =
      'display:inline-flex;align-items:center;padding:2px 8px;margin-left:8px;' +
      'border-radius:999px;font:700 11px/1.35 ui-monospace,Consolas,monospace;' +
      'background:rgba(56,189,248,.14);color:var(--accent,#38bdf8);' +
      'border:1px solid rgba(56,189,248,.42);vertical-align:middle;white-space:nowrap;';
    pill.textContent = v.version;
    var target = document.querySelector('header h1, .top h1, .topbar .brand, h1');
    if (target) {
      if (target.tagName === 'H1') target.appendChild(pill);
      else target.insertAdjacentElement('afterend', pill);
    }
  });
})();
