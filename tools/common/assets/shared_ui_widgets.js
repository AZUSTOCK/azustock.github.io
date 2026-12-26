/* AzuWorkflows Shared UI Widgets: TagInput, Combobox, Select, ColorSelect, DateInput, BlockSort */
(function (global) {
  'use strict';
  const escHtml = (s) => (typeof global.azuEsc === 'function' ? global.azuEsc(s) : String(s == null ? '' : s));
  const azuBindPointerDrag = (...args) => global.azuBindPointerDrag(...args);

  // --- Reusable Pixiv-style Tag Input Component ---
  function _ensureTagInputCss() {
    if (document.getElementById('azu-tag-input-css')) return;
    const st = document.createElement('style');
    st.id = 'azu-tag-input-css';
    st.textContent = `
      .azu-tag-input{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-height:40px;padding:6px 9px;border:1px solid var(--border,#2d3748);border-radius:10px;background:var(--bg-2,rgba(15,23,42,0.52));cursor:text;transition:border-color .15s ease,box-shadow .15s ease;box-sizing:border-box;width:100%;}
      .azu-tag-input:focus-within{border-color:var(--accent,#38bdf8);box-shadow:0 0 0 2px rgba(56,189,248,0.2);}
      .azu-tag-input .azu-tag-chip{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-size:12px;font-weight:700;background:rgba(148,163,184,0.22);border:1px solid rgba(148,163,184,0.34);color:var(--text,#f1f5f9);line-height:1.35;user-select:none;white-space:nowrap;cursor:pointer;transition:border-color .14s ease,filter .14s ease;}
      .azu-tag-input .azu-tag-chip:not(.is-editing):hover{border-color:var(--accent,#38bdf8);filter:brightness(1.06);}
      .azu-tag-input .azu-tag-chip.is-editing{padding:1px 6px;border-color:var(--accent,#38bdf8);box-shadow:0 0 0 2px rgba(56,189,248,0.22);}
      .azu-tag-input .azu-tag-inline-edit{border:none !important;outline:none !important;background:transparent !important;box-shadow:none !important;color:inherit !important;font:inherit !important;line-height:1.35 !important;padding:1px 2px !important;margin:0 !important;min-width:44px;width:auto !important;}
      .azu-tag-input .azu-tag-chip.is-colored{background:var(--tag-col,#64748b);border-color:transparent;color:#ffffff;}
      [data-theme="light"] .azu-tag-input .azu-tag-chip{background:rgba(14,165,233,0.12);border-color:rgba(14,165,233,0.32);color:#0f172a;}
      [data-theme="light"] .azu-tag-input .azu-tag-chip.is-colored{background:var(--tag-col,#64748b);border-color:transparent;color:#ffffff;}
      .azu-tag-dot{width:7px;height:7px;border-radius:50%;flex-shrink:0;display:inline-block;}
      .azu-tag-input .azu-tag-rm{display:inline-flex !important;align-items:center !important;justify-content:center !important;border:none !important;outline:none !important;background:transparent !important;box-shadow:none !important;color:inherit !important;cursor:pointer !important;font-size:13px !important;font-weight:700 !important;line-height:1 !important;padding:0 1px !important;margin:0 0 0 1px !important;min-width:0 !important;min-height:0 !important;width:auto !important;height:auto !important;border-radius:999px !important;opacity:.82 !important;transition:opacity .12s ease !important;}
      .azu-tag-input .azu-tag-rm:hover{opacity:1 !important;background:transparent !important;border:none !important;}
      .azu-tag-editor{flex:1 1 120px;min-width:96px;width:auto !important;border:none !important;outline:none !important;background:transparent !important;box-shadow:none !important;padding:2px 4px !important;font-size:12.5px;color:var(--text,#e2e8f0);}
      .azu-tag-editor::placeholder{color:var(--muted,#94a3b8);opacity:.85;}
      .azu-tag-suggest-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px;}
      .azu-tag-suggest-row .azu-tag-suggest{display:inline-flex !important;align-items:center !important;gap:5px !important;padding:3px 10px !important;min-height:0 !important;height:auto !important;border-radius:999px !important;font-size:11.5px !important;font-weight:600 !important;line-height:1.35 !important;border:1px solid var(--border,rgba(148,163,184,0.28)) !important;background:rgba(15,23,42,0.45) !important;color:var(--text,#e2e8f0) !important;cursor:pointer !important;box-shadow:none !important;transition:background .14s ease,border-color .14s ease,color .14s ease !important;}
      [data-theme="light"] .azu-tag-suggest-row .azu-tag-suggest{background:rgba(15,23,42,0.04) !important;color:#334155 !important;}
      .azu-tag-suggest-row .azu-tag-suggest:hover{border-color:var(--accent,#38bdf8) !important;background:rgba(56,189,248,0.14) !important;}
      .azu-tag-suggest-row .azu-tag-suggest.is-added{background:var(--tag-col,#64748b) !important;border-color:transparent !important;color:#ffffff !important;opacity:1 !important;}
      .azu-tag-suggest-row .azu-tag-suggest.is-added .azu-tag-dot{display:none;}
      .azu-tag-input.is-disabled,.azu-tag-suggest-row.is-disabled{opacity:.52;pointer-events:none;}
      .azu-tag-input > .azu-combo-wrap{flex:1 1 220px;min-width:180px;}
      .azu-tag-input > .azu-combo-wrap > .azu-tag-editor{width:100%;min-width:0;padding-right:22px !important;}
    `;
    document.head.appendChild(st);
  }

  function azuCreateTagInput(inputOrId, opts) {
    const input = typeof inputOrId === 'string' ? document.getElementById(inputOrId) : inputOrId;
    if (!input) return null;
    if (input._azuTagInput && typeof input._azuTagInput.destroy === 'function') input._azuTagInput.destroy();
    _ensureTagInputCss();
    const rawOpts = opts || {};
    const cfg = Object.assign({
      uppercase: false,
      prefix: '',
      placeholder: input.getAttribute('placeholder') || 'Enter...',
      morePlaceholder: '',
      suggestions: [],
      colors: null,
      getColor: null,
      normalize: null,
      caseInsensitive: false,
      separator: ', ',
      splitRe: rawOpts.splitRegex || /[,\uFF0C\r\n]+/,
      stripHash: false,
      suggestMode: 'auto',
      suggestMenuLabel: '常用選項',
      onChange: null,
    }, rawOpts);

    const colorMap = cfg.colors ? Object.assign({}, cfg.colors) : null;
    let tags = [];

    const _normTag = (raw) => {
      let v = String(raw == null ? '' : raw).trim();
      if (cfg.stripHash) v = v.replace(/^#+/, '').trim();
      if (typeof cfg.normalize === 'function') v = String(cfg.normalize(v) || '').trim();
      else if (cfg.uppercase) v = v.toUpperCase();
      return v;
    };
    const _tagKey = (v) => (cfg.caseInsensitive ? String(v).toLowerCase() : String(v));
    const _resolveColor = (tag) => {
      if (typeof cfg.getColor === 'function') {
        const c = cfg.getColor(tag);
        if (typeof c === 'string' && c.trim()) return c.trim();
      }
      return (colorMap && colorMap[tag]) ? String(colorMap[tag]).trim() : '';
    };
    const _parse = (raw) => {
      const seen = new Set();
      const out = [];
      String(raw || '').split(cfg.splitRe).forEach((part) => {
        const v = _normTag(part);
        const k = _tagKey(v);
        if (v && !seen.has(k)) { seen.add(k); out.push(v); }
      });
      return out;
    };

    input.style.display = 'none';
    const box = document.createElement('div');
    box.className = 'azu-tag-input';
    const chipsWrap = document.createElement('span');
    chipsWrap.style.display = 'contents';
    const editor = document.createElement('input');
    editor.type = 'text';
    editor.className = 'azu-tag-editor';
    editor.placeholder = cfg.placeholder;
    editor.autocomplete = 'off';
    box.appendChild(chipsWrap);
    box.appendChild(editor);
    input.insertAdjacentElement('afterend', box);

    let sugWrap = null;
    let combo = null;

    const _useMenuMode = () => {
      const cnt = Array.isArray(cfg.suggestions) ? cfg.suggestions.length : 0;
      if (!cnt) return false;
      if (cfg.suggestMode === 'menu') return true;
      if (cfg.suggestMode === 'pills') return false;
      return cnt > 6;
    };

    const _toComboItems = () => (cfg.suggestions || []).map(_normTag).filter(Boolean).map((v) => ({ value: v, label: v }));

    const _ensureSugUI = () => {
      const hasSugs = Array.isArray(cfg.suggestions) && cfg.suggestions.length > 0;
      const wantMenu = _useMenuMode();
      if (wantMenu) {
        if (sugWrap && sugWrap.parentNode) { sugWrap.parentNode.removeChild(sugWrap); sugWrap = null; }
        if (!combo) {
          combo = azuCreateCombobox(editor, {
            items: _toComboItems(),
            showAllOnEmpty: true,
            hideOnEmpty: true,
            autoSelectFirst: false,
            getExcludeSet: () => new Set(tags.map((t) => String(t).toLowerCase())),
            onSelect: (it) => {
              if (_isLocked()) return;
              _add(it.value || it.label || '');
              editor.value = '';
              editor.focus();
            },
          });
        } else {
          combo.setItems(_toComboItems());
        }
      } else {
        if (combo) {
          const w = combo.wrap;
          combo.destroy();
          if (w && w.parentNode) {
            w.parentNode.insertBefore(editor, w);
            w.parentNode.removeChild(w);
          }
          combo = null;
        }
        if (hasSugs && !sugWrap) {
          sugWrap = document.createElement('div');
          sugWrap.className = 'azu-tag-suggest-row';
          if (box.style.display === 'none') sugWrap.style.display = 'none';
          box.insertAdjacentElement('afterend', sugWrap);
          sugWrap.addEventListener('click', (e) => {
            if (_isLocked()) return;
            const sb = e.target && e.target.closest('[data-azu-sug-tag]');
            if (!sb) return;
            const tVal = sb.dataset.azuSugTag;
            const tKey = _tagKey(tVal);
            if (tags.some((x) => _tagKey(x) === tKey)) _remove(tVal);
            else _add(tVal);
          });
        } else if (!hasSugs && sugWrap && sugWrap.parentNode) {
          sugWrap.parentNode.removeChild(sugWrap);
          sugWrap = null;
        }
      }
    };

    const _isLocked = () => Boolean(input.disabled || input.readOnly);
    const _syncDisabled = () => {
      const dis = _isLocked();
      editor.disabled = dis;
      box.classList.toggle('is-disabled', dis);
      if (sugWrap) sugWrap.classList.toggle('is-disabled', dis);
      box.querySelectorAll('button').forEach((b) => { b.disabled = dis; });
      if (sugWrap) sugWrap.querySelectorAll('button').forEach((b) => { b.disabled = dis; });
      if (dis && combo) combo.close();
    };

    _ensureSugUI();

    const _render = () => {
      const disAttr = _isLocked() ? ' disabled' : '';
      editor.placeholder = (tags.length && cfg.morePlaceholder) ? cfg.morePlaceholder : cfg.placeholder;
      chipsWrap.innerHTML = tags.map((tag) => {
        const col = _resolveColor(tag);
        const colCls = col ? ' is-colored' : '';
        const colStyle = col ? ` style="--tag-col:${escHtml(col)};"` : '';
        const dblHint = global.azuTranslateText ? global.azuTranslateText('Double-click to edit') : 'Double-click to edit';
        return `<span class="azu-tag-chip${colCls}"${colStyle} data-azu-tag="${escHtml(tag)}" title="${escHtml(dblHint)}"><span class="azu-tag-text">${escHtml(cfg.prefix + tag)}</span><button type="button" class="azu-tag-rm" data-azu-rm-tag="${escHtml(tag)}" aria-label="${escHtml((global.azuTranslateText ? global.azuTranslateText('Remove') : 'Remove') + ' ' + tag)}"${disAttr}>\u00D7</button></span>`;
      }).join('');
      if (combo) {
        combo.setItems(_toComboItems());
      } else if (sugWrap) {
        if (!Array.isArray(cfg.suggestions) || !cfg.suggestions.length) {
          sugWrap.innerHTML = '';
        } else {
          const activeKeys = new Set(tags.map(_tagKey));
          const hasColors = Boolean(colorMap || typeof cfg.getColor === 'function');
          sugWrap.innerHTML = cfg.suggestions.map((tag) => {
            const norm = _normTag(tag);
            if (!norm) return '';
            const col = _resolveColor(norm) || '#64748b';
            const dot = hasColors ? `<span class="azu-tag-dot" style="background:${escHtml(col)};"></span>` : '';
            return `<button type="button" class="azu-tag-suggest${activeKeys.has(_tagKey(norm)) ? ' is-added' : ''}" style="--tag-col:${escHtml(col)};" data-azu-sug-tag="${escHtml(norm)}"${disAttr}>${dot}${escHtml(norm)}</button>`;
          }).join('');
        }
      }
      _syncDisabled();
    };

    const _commit = (emit = true) => {
      input.value = tags.join(cfg.separator);
      _render();
      if (emit) {
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        if (typeof cfg.onChange === 'function') cfg.onChange(tags.slice());
      }
    };

    const _add = (raw) => {
      if (_isLocked()) return;
      const incoming = _parse(raw);
      if (!incoming.length) return;
      const existingKeys = new Set(tags.map(_tagKey));
      let changed = false;
      incoming.forEach((v) => {
        const k = _tagKey(v);
        if (!existingKeys.has(k)) { existingKeys.add(k); tags.push(v); changed = true; }
      });
      if (changed) _commit(true);
    };

    const _remove = (tag) => {
      if (_isLocked()) return;
      const rmKey = _tagKey(tag);
      const next = tags.filter((x) => _tagKey(x) !== rmKey);
      if (next.length !== tags.length) { tags = next; _commit(true); }
    };

    const _replaceAt = (oldTag, rawNew) => {
      if (_isLocked()) return;
      const oldKey = _tagKey(oldTag);
      const idx = tags.findIndex((x) => _tagKey(x) === oldKey);
      if (idx < 0) return;
      const parsed = _parse(rawNew);
      if (!parsed.length) { tags.splice(idx, 1); _commit(true); return; }
      const next = [];
      const seen = new Set();
      tags.forEach((t, i) => {
        const list = (i === idx) ? parsed : [t];
        list.forEach((v) => {
          const k = _tagKey(v);
          if (!seen.has(k)) { seen.add(k); next.push(v); }
        });
      });
      const changed = next.length !== tags.length || next.some((v, i) => v !== tags[i]);
      tags = next;
      if (changed) _commit(true);
      else _render();
    };

    const _startInlineEdit = (chipEl) => {
      if (_isLocked() || !chipEl || chipEl.classList.contains('is-editing')) return;
      const oldTag = chipEl.dataset.azuTag;
      if (oldTag === undefined) return;
      chipEl.classList.add('is-editing');
      chipEl.innerHTML = '';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'azu-tag-inline-edit';
      inp.value = oldTag;
      const fit = () => { inp.size = Math.max(4, Math.min(60, (inp.value || '').length + 1)); };
      fit();
      inp.addEventListener('input', fit);
      let done = false;
      const finish = (save) => {
        if (done) return;
        done = true;
        if (save) _replaceAt(oldTag, inp.value);
        else _render();
      };
      inp.addEventListener('keydown', (ev) => {
        ev.stopPropagation();
        if (ev.key === 'Enter') { ev.preventDefault(); finish(true); editor.focus(); }
        else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); editor.focus(); }
      });
      inp.addEventListener('blur', () => finish(true));
      inp.addEventListener('click', (ev) => ev.stopPropagation());
      inp.addEventListener('dblclick', (ev) => ev.stopPropagation());
      chipEl.appendChild(inp);
      inp.focus();
      inp.select();
    };

    box.addEventListener('click', (e) => {
      if (_isLocked()) return;
      if (e.target && e.target.closest('.azu-tag-inline-edit')) return;
      const rm = e.target && e.target.closest('[data-azu-rm-tag]');
      if (rm) { e.stopPropagation(); _remove(rm.dataset.azuRmTag); return; }
      if (e.target && e.target.closest('[data-azu-tag]')) return;
      editor.focus();
    });
    box.addEventListener('dblclick', (e) => {
      if (_isLocked()) return;
      if (e.target && e.target.closest('[data-azu-rm-tag]')) return;
      const chip = e.target && e.target.closest('[data-azu-tag]');
      if (chip) { e.stopPropagation(); _startInlineEdit(chip); }
    });
    editor.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && combo && combo.hasActive()) return;
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        if (editor.value.trim()) { _add(editor.value); editor.value = ''; }
        if (combo) combo.close();
      } else if (e.key === 'Backspace' && !editor.value && tags.length) {
        _remove(tags[tags.length - 1]);
      }
    });
    editor.addEventListener('blur', () => {
      if (editor.value.trim()) { _add(editor.value); editor.value = ''; }
    });
    editor.addEventListener('paste', (e) => {
      const text = (e.clipboardData && e.clipboardData.getData('text')) || '';
      if (cfg.splitRe.test(text)) { e.preventDefault(); _add(text); }
    });

    const api = {
      syncFromInput() { tags = _parse(input.value); _render(); },
      getValues() { return tags.slice(); },
      add(val) { _add(val); },
      setValues(arr, emit = false) { tags = _parse(Array.isArray(arr) ? arr.join(cfg.separator) : arr); _commit(emit); },
      setSuggestions(nextArr) {
        cfg.suggestions = Array.isArray(nextArr) ? nextArr.slice() : [];
        _ensureSugUI();
        _render();
      },
      setColors(nextColors) {
        if (!colorMap || !nextColors || typeof nextColors !== 'object') return;
        Object.entries(nextColors).forEach(([k, v]) => {
          if (typeof v === 'string' && v.trim()) colorMap[_normTag(k)] = v.trim();
        });
        _render();
      },
      flush() {
        const inlineInp = box.querySelector('.azu-tag-inline-edit');
        if (inlineInp) inlineInp.blur();
        if (editor.value.trim()) { _add(editor.value); editor.value = ''; }
      },
      box,
      editor,
      entry: editor,
    };
    api.sync = api.syncFromInput;
    api.syncDisabled = _syncDisabled;
    let _obsAttr = null;
    let _obsStyle = null;
    if (typeof MutationObserver !== 'undefined') {
      _obsAttr = new MutationObserver(_syncDisabled);
      _obsAttr.observe(input, { attributes: true, attributeFilter: ['disabled', 'readonly'] });
      _obsStyle = new MutationObserver(() => {
        if (sugWrap) sugWrap.style.display = box.style.display === 'none' ? 'none' : '';
      });
      _obsStyle.observe(box, { attributes: true, attributeFilter: ['style'] });
    }
    api.destroy = () => {
      if (combo) { combo.destroy(); combo = null; }
      try { if (_obsAttr) _obsAttr.disconnect(); } catch {}
      try { if (_obsStyle) _obsStyle.disconnect(); } catch {}
      _obsAttr = null;
      _obsStyle = null;
      if (box.parentNode) box.parentNode.removeChild(box);
      if (sugWrap && sugWrap.parentNode) sugWrap.parentNode.removeChild(sugWrap);
      input.style.display = '';
      if (input._azuTagInput === api) delete input._azuTagInput;
    };
    input._azuTagInput = api;
    api.syncFromInput();
    return api;
  }

  global.azuCreateTagInput = azuCreateTagInput;

  // --- Reusable Bounded Searchable Combobox & <select> Enhancer ---
  function _ensureComboCss() {
    if (document.getElementById('azu-combo-css')) return;
    const st = document.createElement('style');
    st.id = 'azu-combo-css';
    st.textContent = `
      .azu-combo-wrap{position:relative;display:inline-flex;align-items:center;min-width:0;max-width:100%;}
      .azu-combo-wrap > input{width:100%;padding-right:24px !important;box-sizing:border-box;}
      .azu-combo-caret{position:absolute;right:7px;top:50%;transform:translateY(-50%);pointer-events:none;font-size:10px;color:var(--muted,#94a3b8);opacity:.8;}
      .azu-combo-menu{position:fixed;z-index:99999;max-height:260px;overflow-y:auto;scrollbar-gutter:stable;background:var(--panel,#0f172a);border:1px solid var(--border,#334155);border-radius:10px;box-shadow:0 12px 32px rgba(0,0,0,.45);padding:4px;box-sizing:border-box;display:none;}
      .azu-combo-menu.open{display:block;}
      .azu-combo-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;border-radius:7px;font-size:12px;color:var(--text,#e2e8f0);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .azu-combo-item:hover,.azu-combo-item.is-active{background:rgba(56,189,248,.16);color:var(--text,#fff);}
      .azu-combo-meta{font-size:11px;color:var(--muted,#94a3b8);font-family:ui-monospace,Consolas,monospace;flex-shrink:0;}
      .azu-combo-empty{padding:8px 10px;font-size:12px;color:var(--muted,#94a3b8);text-align:center;}
    `;
    document.head.appendChild(st);
  }

  function azuCreateCombobox(inputEl, opts) {
    const inp = typeof inputEl === 'string' ? document.getElementById(inputEl) : inputEl;
    if (!inp) return null;
    _ensureComboCss();
    const cfg = Object.assign({
      items: [],
      placeholder: '',
      showAllOnEmpty: true,
      hideOnEmpty: false,
      autoSelectFirst: true,
      getExcludeSet: null,
      emptyText: '',
      onSelect: null,
    }, opts || {});
    let items = Array.isArray(cfg.items) ? cfg.items.slice() : [];
    let filtered = [];
    let activeIdx = -1;

    const wrap = document.createElement('span');
    wrap.className = 'azu-combo-wrap';
    if (inp.style.flex) wrap.style.flex = inp.style.flex;
    if (inp.style.minWidth) wrap.style.minWidth = inp.style.minWidth;
    if (inp.style.maxWidth) wrap.style.maxWidth = inp.style.maxWidth;
    if (inp.style.width) wrap.style.width = inp.style.width;
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);
    const caret = document.createElement('span');
    caret.className = 'azu-combo-caret';
    caret.textContent = '▾';
    wrap.appendChild(caret);

    const menu = document.createElement('div');
    menu.className = 'azu-combo-menu';
    document.body.appendChild(menu);

    const positionMenu = () => {
      const r = inp.getBoundingClientRect();
      menu.style.left = Math.max(6, Math.min(r.left, global.innerWidth - Math.max(r.width, 220) - 8)) + 'px';
      menu.style.width = Math.max(r.width, 200) + 'px';
      const spaceBelow = global.innerHeight - r.bottom - 10;
      if (spaceBelow < 160 && r.top > spaceBelow) {
        menu.style.top = 'auto';
        menu.style.bottom = (global.innerHeight - r.top + 4) + 'px';
        menu.style.maxHeight = Math.min(260, r.top - 12) + 'px';
      } else {
        menu.style.bottom = 'auto';
        menu.style.top = (r.bottom + 4) + 'px';
        menu.style.maxHeight = Math.min(260, Math.max(120, spaceBelow)) + 'px';
      }
    };

    const close = () => { menu.classList.remove('open'); activeIdx = -1; };

    const renderMenu = (q) => {
      const needle = String(q || '').trim().toLowerCase();
      const rawExcl = typeof cfg.getExcludeSet === 'function' ? cfg.getExcludeSet() : null;
      const excl = rawExcl instanceof Set ? rawExcl : (Array.isArray(rawExcl) ? new Set(rawExcl) : null);
      filtered = items.filter((it) => {
        if (excl) {
          const valKey = String(it.value != null ? it.value : it.label || '').toLowerCase();
          if (excl.has(valKey)) return false;
        }
        if (!needle) return cfg.showAllOnEmpty;
        return String(it.label || '').toLowerCase().includes(needle) || String(it.value || '').toLowerCase().includes(needle);
      });
      if (!filtered.length) {
        if (cfg.hideOnEmpty) { close(); return; }
        const emptyMsg = cfg.emptyText || (global.azuTranslateText ? global.azuTranslateText('No matching items') : 'No matching items');
        menu.innerHTML = '<div class="azu-combo-empty">' + global.azuEsc(emptyMsg) + '</div>';
      } else {
        menu.innerHTML = filtered.slice(0, 120).map((it, idx) =>
          `<div class="azu-combo-item${idx === activeIdx ? ' is-active' : ''}" data-cidx="${idx}"><span>${global.azuEsc(it.label || it.value)}</span>${it.meta ? `<span class="azu-combo-meta">${global.azuEsc(it.meta)}</span>` : ''}</div>`
        ).join('');
      }
      positionMenu();
      menu.classList.add('open');
    };

    const choose = (it) => {
      if (!it) return;
      inp.value = it.label || it.value || '';
      close();
      if (typeof cfg.onSelect === 'function') cfg.onSelect(it);
    };

    inp.addEventListener('focus', () => { inp.select(); renderMenu(''); });
    inp.addEventListener('input', () => { activeIdx = cfg.autoSelectFirst ? 0 : -1; renderMenu(inp.value); });
    inp.addEventListener('keydown', (e) => {
      if (!menu.classList.contains('open')) {
        if (e.key === 'ArrowDown') { renderMenu(inp.value); e.preventDefault(); }
        return;
      }
      if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = Math.min(filtered.length - 1, activeIdx + 1); renderMenu(inp.value); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); activeIdx = Math.max(0, activeIdx - 1); renderMenu(inp.value); }
      else if (e.key === 'Enter' && activeIdx >= 0 && filtered[activeIdx]) { e.preventDefault(); choose(filtered[activeIdx]); }
      else if (e.key === 'Escape') { close(); }
    });
    menu.addEventListener('mousedown', (e) => {
      const row = e.target && e.target.closest('[data-cidx]');
      if (!row) return;
      e.preventDefault();
      const idx = Number(row.dataset.cidx);
      if (filtered[idx]) choose(filtered[idx]);
    });
    const onDocDown = (e) => {
      if (!wrap.isConnected) { destroy(); return; }
      if (!wrap.contains(e.target) && !menu.contains(e.target)) close();
    };
    const onWinScroll = () => {
      if (!wrap.isConnected) { destroy(); return; }
      if (menu.classList.contains('open')) positionMenu();
    };
    const destroy = () => {
      close();
      document.removeEventListener('mousedown', onDocDown);
      global.removeEventListener('scroll', onWinScroll, true);
      if (menu.parentNode) menu.parentNode.removeChild(menu);
    };
    document.addEventListener('mousedown', onDocDown);
    global.addEventListener('scroll', onWinScroll, true);

    return {
      wrap,
      input: inp,
      menu,
      setItems(next) { items = Array.isArray(next) ? next.slice() : []; },
      hasActive() { return menu.classList.contains('open') && activeIdx >= 0 && Boolean(filtered[activeIdx]); },
      close,
      destroy,
    };
  }

  function azuEnhanceSelect(selectOrId, opts) {
    const sel = typeof selectOrId === 'string' ? document.getElementById(selectOrId) : selectOrId;
    if (!sel || sel._azuEnhancedSelect) return sel ? sel._azuEnhancedSelect : null;
    const cfg = Object.assign({ placeholder: 'Search or select...', minWidth: '140px', maxWidth: '' }, opts || {});
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = sel.className || 'azu-input';
    inp.autocomplete = 'off';
    inp.placeholder = cfg.placeholder;
    inp.title = sel.title || '';
    if (cfg.minWidth) inp.style.minWidth = cfg.minWidth;
    if (cfg.maxWidth) inp.style.maxWidth = cfg.maxWidth;
    if (sel.style.flex) inp.style.flex = sel.style.flex;
    const origDisplay = sel.style.display;
    sel.style.display = 'none';
    sel.dataset.azuOrigHidden = origDisplay === 'none' ? '1' : '0';
    sel.parentNode.insertBefore(inp, sel.nextSibling);

    const readItems = () => Array.from(sel.options || []).map((o) => ({
      value: o.value,
      label: (o.textContent || o.value || '').trim(),
      meta: '',
    }));

    const combo = azuCreateCombobox(inp, {
      items: readItems(),
      placeholder: cfg.placeholder,
      showAllOnEmpty: true,
      onSelect: (item) => {
        if (!item) return;
        sel.value = item.value;
        syncLabel();
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      },
    });

    const syncLabel = () => {
      const opt = sel.selectedOptions && sel.selectedOptions[0];
      inp.value = opt ? (opt.textContent || opt.value || '').trim() : '';
      inp.disabled = Boolean(sel.disabled);
      if (combo && combo.wrap) {
        combo.wrap.style.display = sel.dataset.azuOrigHidden === '1' ? 'none' : 'inline-flex';
      }
    };
    inp.addEventListener('blur', () => { setTimeout(syncLabel, 120); });

    const refresh = () => {
      if (combo && combo.setItems) combo.setItems(readItems());
      syncLabel();
    };
    sel.addEventListener('change', syncLabel);
    let mo = null;
    if (typeof MutationObserver !== 'undefined') {
      mo = new MutationObserver(() => {
        if (sel.style.display && sel.style.display !== 'none') {
          sel.dataset.azuOrigHidden = '0';
          sel.style.display = 'none';
        }
        refresh();
      });
      mo.observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'style'] });
    }
    refresh();
    const destroy = () => {
      if (mo) mo.disconnect();
      if (combo && combo.destroy) combo.destroy();
      if (combo && combo.wrap && combo.wrap.parentNode) combo.wrap.parentNode.removeChild(combo.wrap);
      sel.style.display = '';
      delete sel._azuEnhancedSelect;
    };
    const api = { input: inp, combo, refresh, sync: syncLabel, destroy };
    sel._azuEnhancedSelect = api;
    return api;
  }

  let _azuCustomPickerCssInjected = false;
  function _ensureCustomPickerCss() {
    if (_azuCustomPickerCssInjected || document.getElementById('azu-custom-picker-style')) {
      _azuCustomPickerCssInjected = true;
      return;
    }
    _azuCustomPickerCssInjected = true;
    const st = document.createElement('style');
    st.id = 'azu-custom-picker-style';
    st.textContent = [
      '.azu-csel-btn{display:inline-flex;align-items:center;justify-content:space-between;gap:8px;min-height:30px;padding:4px 10px;border-radius:8px;border:1px solid var(--border,#273144);background:var(--field,var(--bg,#0b0f17));color:var(--text,#e6edf7);font:600 12.5px/1.3 var(--font-sans,system-ui,sans-serif);cursor:pointer;transition:border-color .15s ease,background .15s ease,box-shadow .15s ease;flex:1 1 140px;width:auto;max-width:100%;min-width:110px;text-align:left;}',
      '.field>.azu-csel-btn,.azu-field>.azu-csel-btn{width:100%;flex:0 0 auto;}',
      '.azu-csel-btn:hover,.azu-csel-btn[aria-expanded="true"]{border-color:var(--border-accent,rgba(56,189,248,.5));background:color-mix(in srgb,var(--bg,#0b0f17) 85%,var(--accent,#38bdf8) 15%);}',
      '.azu-csel-btn:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:1px;}',
      '.azu-csel-btn:disabled{opacity:.48;cursor:not-allowed;}',
      '.azu-csel-val{display:inline-flex;align-items:center;gap:7px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.azu-csel-dot{width:8px;height:8px;border-radius:999px;flex:0 0 auto;box-shadow:0 0 0 2px color-mix(in srgb,currentColor 20%,transparent);}',
      '.azu-csel-chev{width:6px;height:6px;border-right:1.8px solid var(--muted,#8fa0b8);border-bottom:1.8px solid var(--muted,#8fa0b8);transform:rotate(45deg) translateY(-1px);flex:0 0 auto;transition:transform .15s ease;}',
      '.azu-csel-btn[aria-expanded="true"] .azu-csel-chev{transform:rotate(-135deg) translateY(-1px);border-color:var(--accent,#38bdf8);}',
      '.azu-csel-pop{position:fixed;z-index:9500;min-width:180px;max-width:280px;max-height:280px;overflow-y:auto;scrollbar-gutter:stable;padding:6px;border-radius:10px;border:1px solid var(--border,#273144);background:var(--panel,#111722);color:var(--text,#e6edf7);box-shadow:0 14px 36px rgba(2,6,23,.52);display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;}',
      '.azu-csel-pop.is-single{grid-template-columns:minmax(0,1fr);}',
      '.azu-csel-opt{display:inline-flex;align-items:center;gap:7px;padding:6px 8px;border-radius:7px;border:1px solid transparent;background:transparent;color:var(--text,#e6edf7);font:600 11.5px/1.25 var(--font-sans,system-ui,sans-serif);cursor:pointer;text-align:left;min-width:0;transition:background .12s ease,border-color .12s ease;}',
      '.azu-csel-opt span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.azu-csel-opt:hover,.azu-csel-opt.is-focus{background:var(--panel-2,#171f2e);border-color:var(--border,#273144);}',
      '.azu-csel-opt.is-active{background:color-mix(in srgb,var(--opt-col,var(--accent,#38bdf8)) 18%,var(--panel-2,#171f2e));border-color:color-mix(in srgb,var(--opt-col,var(--accent,#38bdf8)) 55%,transparent);color:var(--text,#e6edf7);}',
      '.azu-date-wrap{position:relative;display:inline-flex;align-items:center;width:100%;min-width:128px;max-width:100%;}',
      ':where(.azu-date-wrap > input.azu-date-inp){min-height:30px;padding:4px 10px;border-radius:8px;border:1px solid var(--border,#273144);background:var(--field,var(--bg,#0b0f17));color:var(--text,#e6edf7);font:inherit;font-size:12.5px;transition:border-color .15s ease;}',
      '.azu-date-wrap > input.azu-date-inp{width:100%;padding-right:30px !important;box-sizing:border-box;}',
      ':where(.azu-date-wrap > input.azu-date-inp:hover,.azu-date-wrap > input.azu-date-inp:focus){border-color:var(--border-accent,rgba(56,189,248,.5));outline:none;}',
      '.azu-date-btn{position:absolute;right:4px;top:50%;transform:translateY(-50%);width:22px;height:22px;border:0;border-radius:6px;background:transparent;color:var(--muted,#8fa0b8);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0;transition:background .14s ease,color .14s ease;}',
      '.azu-date-btn:hover,.azu-date-btn[aria-expanded="true"]{background:var(--accent-soft,rgba(56,189,248,.14));color:var(--accent,#38bdf8);}',
      '.azu-date-btn:disabled{opacity:.38;cursor:not-allowed;pointer-events:none;}',
      '.azu-date-ico{position:relative;display:inline-block;width:13px;height:12px;border:1.5px solid currentColor;border-radius:2.5px;box-sizing:border-box;}',
      '.azu-date-ico::before{content:"";position:absolute;left:-1.5px;right:-1.5px;top:2.5px;height:1.5px;background:currentColor;}',
      '.azu-date-ico::after{content:"";position:absolute;left:2px;top:-3px;width:1.5px;height:3px;background:currentColor;box-shadow:5px 0 0 currentColor;}',
      '.azu-date-pop{position:fixed;z-index:9500;width:262px;padding:10px;border-radius:12px;border:1px solid var(--border,#273144);background:var(--panel,#111722);color:var(--text,#e6edf7);box-shadow:0 16px 40px rgba(2,6,23,.55);font-family:var(--font-sans,system-ui,sans-serif);user-select:none;}',
      '.azu-date-head{display:flex;align-items:center;justify-content:space-between;gap:4px;margin-bottom:8px;}',
      '.azu-date-title{font:700 13px/1.2 var(--font-sans,system-ui,sans-serif);color:var(--text,#e6edf7);letter-spacing:.02em;}',
      '.azu-date-nav{display:inline-flex;gap:3px;}',
      '.azu-date-nav button{width:24px;height:24px;border-radius:6px;border:1px solid var(--border,#273144);background:var(--bg,#0b0f17);color:var(--muted,#8fa0b8);font:700 12px/1 var(--font-mono,monospace);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0;transition:border-color .12s ease,color .12s ease,background .12s ease;}',
      '.azu-date-nav button:hover{border-color:var(--border-accent,rgba(56,189,248,.5));color:var(--accent,#38bdf8);background:var(--panel-2,#171f2e);}',
      '.azu-date-wds{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px;margin-bottom:4px;text-align:center;font:600 10.5px/1.4 var(--font-sans,system-ui,sans-serif);color:var(--muted,#8fa0b8);}',
      '.azu-date-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px;}',
      '.azu-date-day{height:28px;border-radius:7px;border:1px solid transparent;background:transparent;color:var(--text,#e6edf7);font:500 12px/1 var(--font-mono,ui-monospace,monospace);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0;transition:background .12s ease,border-color .12s ease,color .12s ease;}',
      '.azu-date-day:hover{background:var(--panel-2,#171f2e);border-color:var(--border,#273144);}',
      '.azu-date-day.is-out{color:var(--muted,#8fa0b8);opacity:.42;}',
      '.azu-date-day.is-today{border-color:color-mix(in srgb,var(--accent,#38bdf8) 55%,transparent);color:var(--accent,#38bdf8);font-weight:700;}',
      '.azu-date-day.is-sel{background:var(--accent,#38bdf8);color:#06101b;border-color:var(--accent,#38bdf8);font-weight:700;}',
      '.azu-date-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:8px;padding-top:8px;border-top:1px solid var(--border,#273144);}',
      '.azu-date-foot button{padding:3px 9px;border-radius:6px;border:1px solid var(--border,#273144);background:var(--bg,#0b0f17);color:var(--muted,#8fa0b8);font:600 11.5px/1.3 var(--font-sans,system-ui,sans-serif);cursor:pointer;transition:border-color .12s ease,color .12s ease,background .12s ease;}',
      '.azu-date-foot button:hover{border-color:var(--border-accent,rgba(56,189,248,.5));color:var(--accent,#38bdf8);background:var(--panel-2,#171f2e);}',
      ':root[data-theme="light"] .azu-csel-pop,:root[data-theme="light"] .azu-date-pop{box-shadow:0 12px 30px rgba(15,23,42,.16);}',
      ':root[data-theme="light"] .azu-date-day.is-sel{color:#ffffff;}',
    ].join('');
    document.head.appendChild(st);
  }

  function _placeFixedPopover(anchorEl, popEl, preferAlignRight) {
    const r = anchorEl.getBoundingClientRect();
    const pw = popEl.offsetWidth || 240;
    const ph = popEl.offsetHeight || 260;
    const vw = global.innerWidth;
    const vh = global.innerHeight;
    let left = preferAlignRight ? (r.right - pw) : r.left;
    if (left + pw > vw - 8) left = vw - pw - 8;
    if (left < 8) left = 8;
    let top = r.bottom + 5;
    if (top + ph > vh - 8 && r.top - ph - 5 >= 8) {
      top = r.top - ph - 5;
    }
    popEl.style.left = Math.round(left) + 'px';
    popEl.style.top = Math.round(top) + 'px';
  }

  function _bindPopoverDismiss(anchorEl, getPop, closeFn, focusEl) {
    const onOutside = (e) => {
      const pop = getPop();
      if (anchorEl.contains(e.target) || (pop && pop.contains(e.target))) return;
      closeFn();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { closeFn(); if (focusEl) focusEl.focus(); }
    };
    const onScroll = (e) => {
      const pop = getPop();
      if (pop && (e.target === pop || pop.contains(e.target))) return;
      closeFn();
    };
    return {
      attach: () => {
        document.addEventListener('pointerdown', onOutside, true);
        document.addEventListener('keydown', onKey, true);
        global.addEventListener('resize', closeFn);
        global.addEventListener('scroll', onScroll, true);
      },
      detach: () => {
        document.removeEventListener('pointerdown', onOutside, true);
        document.removeEventListener('keydown', onKey, true);
        global.removeEventListener('resize', closeFn);
        global.removeEventListener('scroll', onScroll, true);
      },
    };
  }

  function azuEnhanceColorSelect(selectOrId, opts) {
    const sel = typeof selectOrId === 'string' ? document.getElementById(selectOrId) : selectOrId;
    if (!sel) return null;
    if (sel._azuColorSelect) {
      if (opts && typeof opts.getColor === 'function') sel._azuColorSelect._setGetColor(opts.getColor);
      sel._azuColorSelect.refresh();
      return sel._azuColorSelect;
    }
    _ensureCustomPickerCss();
    const cfg = Object.assign({ getColor: null, columns: 2 }, opts || {});
    let getColorFn = typeof cfg.getColor === 'function' ? cfg.getColor : () => '';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'azu-csel-btn';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    if (sel.title) btn.setAttribute('aria-label', sel.title);
    btn.innerHTML = '<span class="azu-csel-val"><span class="azu-csel-dot"></span><span class="azu-csel-txt"></span></span><span class="azu-csel-chev" aria-hidden="true"></span>';

    sel.style.display = 'none';
    sel.parentNode.insertBefore(btn, sel.nextSibling);

    let pop = null;
    const closePop = () => {
      if (pop && pop.parentNode) pop.parentNode.removeChild(pop);
      pop = null;
      btn.setAttribute('aria-expanded', 'false');
      dismiss.detach();
    };
    const dismiss = _bindPopoverDismiss(btn, () => pop, closePop, btn);

    const sync = () => {
      const opt = sel.selectedOptions && sel.selectedOptions[0];
      const val = opt ? opt.value : (sel.value || '');
      const lbl = opt ? (opt.textContent || val).trim() : val;
      const col = getColorFn(val) || (opt && opt.dataset && opt.dataset.color) || 'var(--accent,#38bdf8)';
      const dot = btn.querySelector('.azu-csel-dot');
      const txt = btn.querySelector('.azu-csel-txt');
      if (dot) { dot.style.background = col; dot.style.color = col; }
      if (txt) txt.textContent = lbl || '-';
      btn.disabled = Boolean(sel.disabled);
    };

    const openPop = () => {
      if (pop) { closePop(); return; }
      const options = Array.from(sel.options || []);
      pop = document.createElement('div');
      pop.className = 'azu-csel-pop' + (options.length <= 6 || cfg.columns === 1 ? ' is-single' : '');
      pop.setAttribute('role', 'listbox');
      const curVal = sel.value;
      options.forEach((o) => {
        const col = getColorFn(o.value) || (o.dataset && o.dataset.color) || 'var(--accent,#38bdf8)';
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'azu-csel-opt' + (o.value === curVal ? ' is-active' : '');
        item.style.setProperty('--opt-col', col);
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(o.value === curVal));
        item.innerHTML = '<span class="azu-csel-dot"></span><span></span>';
        item.querySelector('.azu-csel-dot').style.background = col;
        item.querySelector('span:last-child').textContent = (o.textContent || o.value || '').trim();
        item.addEventListener('click', () => {
          sel.value = o.value;
          sync();
          closePop();
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          sel.dispatchEvent(new Event('input', { bubbles: true }));
        });
        pop.appendChild(item);
      });
      document.body.appendChild(pop);
      _placeFixedPopover(btn, pop, false);
      btn.setAttribute('aria-expanded', 'true');
      dismiss.attach();
    };

    btn.addEventListener('click', (e) => { e.stopPropagation(); openPop(); });
    sel.addEventListener('change', sync);
    let mo = null;
    if (typeof MutationObserver !== 'undefined') {
      mo = new MutationObserver(sync);
      mo.observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    }
    sync();
    const api = {
      button: btn,
      sync,
      refresh: sync,
      close: closePop,
      _setGetColor: (fn) => { getColorFn = fn; },
      destroy: () => {
        closePop();
        if (mo) mo.disconnect();
        if (btn.parentNode) btn.parentNode.removeChild(btn);
        sel.style.display = '';
        delete sel._azuColorSelect;
      },
    };
    sel._azuColorSelect = api;
    return api;
  }

  function azuEnhanceDateInput(inputOrId, opts) {
    const inp = typeof inputOrId === 'string' ? document.getElementById(inputOrId) : inputOrId;
    if (!inp) return null;
    if (inp._azuDatePicker) return inp._azuDatePicker;
    _ensureCustomPickerCss();

    const wrap = document.createElement('span');
    wrap.className = 'azu-date-wrap';
    if (inp.style && inp.style.width) {
      wrap.style.width = inp.style.width;
      wrap.style.flex = '0 0 auto';
      inp.style.width = '';
    }
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);

    const initVal = inp.value || '';
    try { inp.type = 'text'; } catch (_) {}
    inp.value = initVal;
    inp.classList.add('azu-date-inp');
    inp.placeholder = (opts && opts.placeholder) || inp.placeholder || 'YYYY-MM-DD';
    inp.autocomplete = 'off';
    inp.maxLength = 10;
    inp.inputMode = 'numeric';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'azu-date-btn';
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', 'false');
    const _tr = (s) => (typeof global.azuTranslateText === 'function' ? global.azuTranslateText(s) : s);
    btn.setAttribute('aria-label', inp.title || _tr('Select date'));
    btn.innerHTML = '<span class="azu-date-ico" aria-hidden="true"></span>';
    wrap.appendChild(btn);

    const pad2 = (n) => (n < 10 ? '0' + n : String(n));
    const fmtYmd = (y, m, d) => `${y}-${pad2(m + 1)}-${pad2(d)}`;
    const parseYmd = (s) => {
      const m = String(s || '').trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
      if (!m) return null;
      const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
      const dt = new Date(y, mo, d);
      if (dt.getFullYear() !== y || dt.getMonth() !== mo || dt.getDate() !== d) return null;
      return { y, m: mo, d };
    };

    let pop = null;
    let viewY = new Date().getFullYear();
    let viewM = new Date().getMonth();

    const closePop = () => {
      if (pop && pop.parentNode) pop.parentNode.removeChild(pop);
      pop = null;
      btn.setAttribute('aria-expanded', 'false');
      dismiss.detach();
    };
    const dismiss = _bindPopoverDismiss(wrap, () => pop, closePop, inp);

    const emitVal = (nextVal) => {
      inp.value = nextVal;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    };

    const renderPop = () => {
      if (!pop) return;
      const lang = String((global.azuGetLang && global.azuGetLang()) || document.documentElement.lang || 'zh-TW');
      const fmtLocale = lang.toLowerCase().startsWith('en') ? 'en-US' : (lang.toLowerCase().startsWith('ja') ? 'ja-JP' : 'zh-TW');
      const wdFmt = new Intl.DateTimeFormat(fmtLocale, { weekday: 'narrow' });
      const wds = Array.from({ length: 7 }, (_, i) => wdFmt.format(new Date(2024, 0, 7 + i)));
      const titleTxt = new Intl.DateTimeFormat(fmtLocale, { year: 'numeric', month: 'short' }).format(new Date(viewY, viewM, 1));
      const today = new Date();
      const todayStr = fmtYmd(today.getFullYear(), today.getMonth(), today.getDate());
      const selParsed = parseYmd(inp.value);
      const selStr = selParsed ? fmtYmd(selParsed.y, selParsed.m, selParsed.d) : '';

      const firstDow = new Date(viewY, viewM, 1).getDay();
      const daysInCur = new Date(viewY, viewM + 1, 0).getDate();
      const daysInPrev = new Date(viewY, viewM, 0).getDate();

      const cells = [];
      for (let i = firstDow - 1; i >= 0; i--) {
        const d = daysInPrev - i;
        const dt = new Date(viewY, viewM - 1, d);
        cells.push({ y: dt.getFullYear(), m: dt.getMonth(), d: dt.getDate(), out: true });
      }
      for (let d = 1; d <= daysInCur; d++) {
        cells.push({ y: viewY, m: viewM, d, out: false });
      }
      let nextD = 1;
      while (cells.length < 42) {
        const dt = new Date(viewY, viewM + 1, nextD++);
        cells.push({ y: dt.getFullYear(), m: dt.getMonth(), d: dt.getDate(), out: true });
      }

      const clearLbl = _tr('Clear');
      const todayLbl = _tr('Today');
      pop.innerHTML =
        '<div class="azu-date-head">' +
          '<span class="azu-date-nav">' +
            '<button type="button" data-dp-act="py" title="-1Y">&laquo;</button>' +
            '<button type="button" data-dp-act="pm" title="-1M">&lsaquo;</button>' +
          '</span>' +
          '<span class="azu-date-title">' + titleTxt + '</span>' +
          '<span class="azu-date-nav">' +
            '<button type="button" data-dp-act="nm" title="+1M">&rsaquo;</button>' +
            '<button type="button" data-dp-act="ny" title="+1Y">&raquo;</button>' +
          '</span>' +
        '</div>' +
        '<div class="azu-date-wds">' + wds.map(w => '<span>' + w + '</span>').join('') + '</div>' +
        '<div class="azu-date-grid">' +
          cells.map(c => {
            const ds = fmtYmd(c.y, c.m, c.d);
            const cls = 'azu-date-day' + (c.out ? ' is-out' : '') + (ds === todayStr ? ' is-today' : '') + (ds === selStr ? ' is-sel' : '');
            return '<button type="button" class="' + cls + '" data-dp-val="' + ds + '">' + c.d + '</button>';
          }).join('') +
        '</div>' +
        '<div class="azu-date-foot">' +
          '<button type="button" data-dp-act="clear">' + clearLbl + '</button>' +
          '<button type="button" data-dp-act="today">' + todayLbl + '</button>' +
        '</div>';

      pop.querySelectorAll('[data-dp-act]').forEach((b) => {
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          const act = b.dataset.dpAct;
          if (act === 'py') viewY--;
          else if (act === 'ny') viewY++;
          else if (act === 'pm') { viewM--; if (viewM < 0) { viewM = 11; viewY--; } }
          else if (act === 'nm') { viewM++; if (viewM > 11) { viewM = 0; viewY++; } }
          else if (act === 'clear') { emitVal(''); closePop(); return; }
          else if (act === 'today') { emitVal(todayStr); closePop(); return; }
          renderPop();
        });
      });
      pop.querySelectorAll('[data-dp-val]').forEach((b) => {
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          emitVal(b.dataset.dpVal);
          closePop();
        });
      });
    };

    const syncDisabled = () => {
      btn.disabled = Boolean(inp.disabled);
      if (inp.disabled && pop) closePop();
    };

    const openPop = () => {
      if (inp.disabled) return;
      if (pop) { closePop(); return; }
      const p = parseYmd(inp.value);
      const now = new Date();
      viewY = p ? p.y : now.getFullYear();
      viewM = p ? p.m : now.getMonth();
      pop = document.createElement('div');
      pop.className = 'azu-date-pop';
      pop.setAttribute('role', 'dialog');
      document.body.appendChild(pop);
      renderPop();
      _placeFixedPopover(wrap, pop, true);
      btn.setAttribute('aria-expanded', 'true');
      dismiss.attach();
    };

    btn.addEventListener('click', (e) => { e.stopPropagation(); openPop(); });
    inp.addEventListener('blur', () => {
      const p = parseYmd(inp.value);
      if (p) {
        const norm = fmtYmd(p.y, p.m, p.d);
        if (inp.value !== norm) emitVal(norm);
      }
    });
    let mo = null;
    if (typeof MutationObserver !== 'undefined') {
      mo = new MutationObserver(syncDisabled);
      mo.observe(inp, { attributes: true, attributeFilter: ['disabled'] });
    }
    syncDisabled();

    const api = {
      wrap,
      input: inp,
      button: btn,
      open: openPop,
      close: closePop,
      sync: syncDisabled,
      destroy: () => {
        closePop();
        if (mo) mo.disconnect();
      },
    };
    inp._azuDatePicker = api;
    return api;
  }

  global.azuCreateCombobox = azuCreateCombobox;
  global.azuEnhanceSelect = azuEnhanceSelect;
  global.azuEnhanceColorSelect = azuEnhanceColorSelect;
  global.azuEnhanceDateInput = azuEnhanceDateInput;

  function azuBindBlockSort(listEl, opts) {
    if (!listEl || !opts) return function () {};
    const itemSel = opts.itemSelector || '.azu-block';
    const headSel = opts.headSelector || '.azu-block-head';
    const bodySel = opts.bodySelector || '.azu-block-body';
    const ignoreSel = opts.ignoreSelector || 'button, input, select, textarea, a';
    const collapseOnDrag = opts.collapseOnDrag !== false;
    const collapseMinH = Number.isFinite(opts.collapseMinHeight) ? opts.collapseMinHeight : 320;
    const unbinders = [];

    const getItems = function () {
      return Array.from(listEl.querySelectorAll(itemSel));
    };
    const getIdx = function (itemEl) {
      if (typeof opts.getIndex === 'function') return opts.getIndex(itemEl);
      return getItems().indexOf(itemEl);
    };
    const clearDrop = function () {
      listEl.classList.remove('is-drag-over-empty');
      listEl.querySelectorAll('.is-drop-before, .is-drop-after, .is-dragging').forEach(function (el) {
        el.classList.remove('is-drop-before', 'is-drop-after', 'is-dragging');
      });
    };
    const resolveTarget = function (x, y, hitEl) {
      const direct = hitEl && hitEl.closest ? hitEl.closest(itemSel) : null;
      if (direct && listEl.contains(direct)) {
        const rect = direct.getBoundingClientRect();
        return { card: direct, insertAfter: y >= rect.top + rect.height / 2 };
      }
      const items = getItems();
      if (!items.length) {
        const lr = listEl.getBoundingClientRect();
        const inList = x >= lr.left - 32 && x <= lr.right + 32 && y >= lr.top - 32 && y <= lr.bottom + 32;
        return inList ? { card: null, empty: true, insertAfter: false } : null;
      }
      const lr = listEl.getBoundingClientRect();
      if (x < lr.left - 48 || x > lr.right + 48 || y < lr.top - 48 || y > lr.bottom + 48) return null;
      let bestCard = items[0];
      let bestDist = Infinity;
      for (let i = 0; i < items.length; i++) {
        const r = items[i].getBoundingClientRect();
        const mid = r.top + r.height / 2;
        const d = Math.abs(y - mid);
        if (d < bestDist) { bestDist = d; bestCard = items[i]; }
      }
      const br = bestCard.getBoundingClientRect();
      return { card: bestCard, insertAfter: y >= br.top + br.height / 2 };
    };
    const showTarget = function (res) {
      listEl.classList.remove('is-drag-over-empty');
      listEl.querySelectorAll('.is-drop-before, .is-drop-after').forEach(function (el) {
        el.classList.remove('is-drop-before', 'is-drop-after');
      });
      if (!res) return;
      if (res.empty) {
        listEl.classList.add('is-drag-over-empty');
      } else if (res.card) {
        res.card.classList.toggle('is-drop-before', !res.insertAfter);
        res.card.classList.toggle('is-drop-after', res.insertAfter);
      }
    };

    unbinders.push(azuBindPointerDrag(listEl, {
      ignoreSelector: ignoreSel,
      scrollTarget: opts.scrollTarget || null,
      collapseMinHeight: collapseMinH,
      onStart: function (downEv) {
        const head = downEv.target && downEv.target.closest ? downEv.target.closest(headSel) : null;
        if (!head || !listEl.contains(head)) return false;
        const card = head.closest(itemSel);
        if (!card) return false;
        const idx = getIdx(card);
        if (idx < 0) return false;
        card.classList.add('is-dragging');
        const lbl = typeof opts.getLabel === 'function' ? opts.getLabel(card, idx) : ('#' + (idx + 1));
        return {
          kind: 'azu-block',
          fromIdx: idx,
          label: lbl,
          anchorEl: card,
          collapseSelector: collapseOnDrag ? (itemSel + ' > ' + bodySel) : '',
          collapseMinHeight: collapseMinH,
        };
      },
      onMove: function (x, y, hitEl) {
        showTarget(resolveTarget(x, y, hitEl));
      },
      onDrop: function (x, y, hitEl, session) {
        const res = resolveTarget(x, y, hitEl);
        clearDrop();
        if (!res || !res.card || typeof opts.onReorder !== 'function') return;
        const idx = getIdx(res.card);
        if (session.fromIdx < 0 || idx < 0 || session.fromIdx === idx) return;
        let dest = idx;
        if (session.fromIdx < idx) dest--;
        if (res.insertAfter) dest++;
        if (dest !== session.fromIdx) opts.onReorder(session.fromIdx, dest);
      },
      onCancel: function () { clearDrop(); },
    }));

    if (Array.isArray(opts.paletteButtons) && typeof opts.onPaletteDrop === 'function') {
      opts.paletteButtons.forEach(function (pb) {
        if (!pb || !pb.el) return;
        pb.el.classList.add('azu-block-palette-btn');
        unbinders.push(azuBindPointerDrag(pb.el, {
          ignoreSelector: '__none__',
          threshold: 6,
          onStart: function () {
            const lbl = pb.label || (pb.el.textContent || '').trim() || pb.type || '+';
            return { kind: 'azu-block-palette', paletteType: pb.type, label: lbl };
          },
          onMove: function (x, y, hitEl) {
            showTarget(resolveTarget(x, y, hitEl));
          },
          onDrop: function (x, y, hitEl, session) {
            const res = resolveTarget(x, y, hitEl);
            clearDrop();
            if (!res) return;
            let dest = getItems().length;
            if (res.card) {
              const idx = getIdx(res.card);
              if (idx >= 0) dest = res.insertAfter ? idx + 1 : idx;
            } else if (res.empty) {
              dest = 0;
            }
            opts.onPaletteDrop(session.paletteType, dest);
          },
          onCancel: function () { clearDrop(); },
        }));
      });
    }

    const onKeyDown = function (e) {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;
      const head = e.target && e.target.closest ? e.target.closest(headSel) : null;
      if (!head || !listEl.contains(head)) return;
      const card = head.closest(itemSel);
      if (!card || typeof opts.onReorder !== 'function') return;
      const items = getItems();
      const idx = getIdx(card);
      const next = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
      if (idx < 0 || next < 0 || next >= items.length) return;
      e.preventDefault();
      opts.onReorder(idx, next);
      const updated = getItems()[next];
      const nextHead = updated && updated.querySelector ? updated.querySelector(headSel) : null;
      if (nextHead && typeof nextHead.focus === 'function') nextHead.focus();
    };
    listEl.addEventListener('keydown', onKeyDown);
    unbinders.push(function () { listEl.removeEventListener('keydown', onKeyDown); });

    return function () {
      for (let i = 0; i < unbinders.length; i++) {
        try { unbinders[i](); } catch (_) {}
      }
    };
  }


  /* ===== Stage A: Dual-Mode Blocks <-> Raw Text, Floating Action Bar & Cross-Tool Handoff ===== */

  function azuBindDualModeEditor(rootEl, opts) {
    opts = opts || {};
    const doc = (rootEl && rootEl.ownerDocument) || document;
    let mode = opts.initialMode === 'raw' ? 'raw' : 'visual';
    const unbinders = [];

    function getTab(m) { return rootEl ? rootEl.querySelector('[data-dual-tab="' + m + '"]') : null; }
    function getPane(m) { return rootEl ? rootEl.querySelector('[data-dual-pane="' + m + '"]') : null; }
    function getRawInput() {
      if (opts.rawEl) return opts.rawEl;
      return rootEl ? rootEl.querySelector('[data-dual-raw], textarea.azu-dual-raw-ta') : null;
    }

    function applyDom(nextMode) {
      mode = nextMode;
      ['visual', 'raw'].forEach(function (m) {
        const t = getTab(m);
        const p = getPane(m);
        const active = m === mode;
        if (t) {
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', active ? 'true' : 'false');
        }
        if (p) p.classList.toggle('active', active);
      });
      if (typeof opts.onModeChange === 'function') opts.onModeChange(mode);
    }

    function setMode(nextMode, force) {
      const target = nextMode === 'raw' ? 'raw' : 'visual';
      if (!force && target === mode) return true;
      const rawEl = getRawInput();
      if (target === 'raw') {
        if (typeof opts.toRaw === 'function') {
          try {
            const rawText = opts.toRaw();
            if (rawEl && typeof rawText === 'string') rawEl.value = rawText;
          } catch (err) {
            if (typeof global.azuToast === 'function') global.azuToast(String(err && err.message ? err.message : err), 'err');
            return false;
          }
        }
        applyDom('raw');
        return true;
      }
      if (typeof opts.fromRaw === 'function') {
        const rawText = rawEl ? String(rawEl.value || '') : '';
        try {
          const res = opts.fromRaw(rawText);
          if (res && typeof res === 'object' && res.ok === false) {
            const fb = typeof global.azuUiString === 'function' ? global.azuUiString('dualParseError', 'Unable to parse raw text into blocks.') : 'Unable to parse raw text into blocks.';
            if (typeof global.azuToast === 'function') global.azuToast(String(res.error || fb), 'err');
            return false;
          }
        } catch (err) {
          if (typeof global.azuToast === 'function') global.azuToast(String(err && err.message ? err.message : err), 'err');
          return false;
        }
      }
      applyDom('visual');
      return true;
    }

    ['visual', 'raw'].forEach(function (m) {
      const t = getTab(m);
      if (!t) return;
      const onClick = function () { setMode(m, false); };
      t.addEventListener('click', onClick);
      unbinders.push(function () { t.removeEventListener('click', onClick); });
    });

    if (opts.shortcut !== false) {
      const onKey = function (e) {
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && String(e.key || '').toLowerCase() === 'm') {
          if (!rootEl || !rootEl.isConnected) return;
          e.preventDefault();
          setMode(mode === 'visual' ? 'raw' : 'visual', false);
        }
      };
      doc.addEventListener('keydown', onKey);
      unbinders.push(function () { doc.removeEventListener('keydown', onKey); });
    }

    applyDom(mode);
    return {
      getMode: function () { return mode; },
      setMode: setMode,
      syncToRaw: function () { return setMode('raw', true); },
      syncToVisual: function () { return setMode('visual', true); },
      destroy: function () {
        for (let i = 0; i < unbinders.length; i++) { try { unbinders[i](); } catch (_) {} }
      },
    };
  }

  function azuCreateFloatingActionBar(opts) {
    opts = opts || {};
    const mount = opts.mount || document.body;
    const uiStr = typeof global.azuUiString === 'function' ? global.azuUiString : function (_, fb) { return fb; };
    const el = document.createElement('div');
    el.className = 'azu-float-bar';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', opts.ariaLabel || uiStr('selectionActions', 'Selection actions'));

    const countEl = document.createElement('span');
    countEl.className = 'azu-float-count';
    const actsEl = document.createElement('div');
    actsEl.className = 'azu-float-acts';
    el.appendChild(countEl);
    el.appendChild(actsEl);
    mount.appendChild(el);

    let actions = Array.isArray(opts.actions) ? opts.actions : [];
    let currentCtx = null;

    function renderActions() {
      actsEl.innerHTML = '';
      for (let i = 0; i < actions.length; i++) {
        const act = actions[i];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'azu-btn small' + (act.variant ? ' ' + act.variant : '');
        if (act.id) btn.setAttribute('data-action-id', String(act.id));
        if (act.disabled) btn.disabled = true;
        btn.textContent = String(act.label || act.id || '');
        if (act.title) btn.title = String(act.title);
        btn.addEventListener('click', function () {
          if (typeof act.onClick === 'function') act.onClick(currentCtx);
        });
        actsEl.appendChild(btn);
      }
      if (typeof opts.onClear === 'function') {
        const clr = document.createElement('button');
        clr.type = 'button';
        clr.className = 'azu-btn small';
        clr.textContent = opts.clearLabel || uiStr('clearSelection', 'Clear');
        clr.addEventListener('click', function () { opts.onClear(currentCtx); });
        actsEl.appendChild(clr);
      }
    }

    renderActions();
    return {
      el: el,
      update: function (count, ctx) {
        currentCtx = ctx;
        const n = Number(count) || 0;
        const fmt = typeof opts.formatCount === 'function'
          ? opts.formatCount(n)
          : String(n) + ' ' + uiStr('selectedItems', 'selected');
        countEl.textContent = fmt;
        el.classList.toggle('is-open', n > 0);
      },
      setActions: function (next) { actions = Array.isArray(next) ? next : []; renderActions(); },
      setActionDisabled: function (id, disabled) {
        const key = String(id || '');
        if (!key) return;
        const btns = actsEl.querySelectorAll ? actsEl.querySelectorAll('button[data-action-id]') : [];
        for (let i = 0; i < btns.length; i++) {
          if (btns[i].getAttribute('data-action-id') === key) btns[i].disabled = Boolean(disabled);
        }
      },
      hide: function () { el.classList.remove('is-open'); },
      destroy: function () { if (el.parentNode) el.parentNode.removeChild(el); },
    };
  }

  const HANDOFF_STORAGE_KEY = 'azu_handoff_payload';
  const HANDOFF_TTL_MS = 5 * 60 * 1000;

  function azuPublishHandoff(targetTool, payload) {
    const rec = {
      target: String(targetTool || ''),
      payload: payload || {},
      ts: Date.now(),
    };
    try {
      global.sessionStorage.setItem(HANDOFF_STORAGE_KEY, JSON.stringify(rec));
    } catch (_) {}
    try {
      if (global.parent && global.parent !== global) {
        global.parent.postMessage({ type: 'azu-handoff', target: rec.target, payload: rec.payload }, global.location.origin);
      }
    } catch (_) {}
    return rec;
  }

  function azuConsumeHandoff(targetTool) {
    try {
      const raw = global.sessionStorage.getItem(HANDOFF_STORAGE_KEY);
      if (!raw) return null;
      const rec = JSON.parse(raw);
      if (!rec || typeof rec !== 'object') return null;
      if (Date.now() - Number(rec.ts || 0) > HANDOFF_TTL_MS) {
        global.sessionStorage.removeItem(HANDOFF_STORAGE_KEY);
        return null;
      }
      if (targetTool && rec.target && String(rec.target) !== String(targetTool)) return null;
      global.sessionStorage.removeItem(HANDOFF_STORAGE_KEY);
      return rec.payload || {};
    } catch (_) {
      return null;
    }
  }

  function azuCreateHandoffDock(opts) {
    opts = opts || {};
    const mount = opts.mount || document.body;
    const uiStr = typeof global.azuUiString === 'function' ? global.azuUiString : function (_, fb) { return fb; };
    const el = document.createElement('aside');
    el.className = 'azu-handoff-dock';
    el.setAttribute('aria-label', opts.ariaLabel || uiStr('handoffDock', 'Cross-tool dock'));

    const head = document.createElement('div');
    head.className = 'azu-handoff-head';
    const titleEl = document.createElement('span');
    titleEl.textContent = opts.title || uiStr('handoffTitle', 'Quick Handoff');
    const headBtns = document.createElement('div');
    headBtns.style.display = 'inline-flex';
    headBtns.style.gap = '4px';

    const colBtn = document.createElement('button');
    colBtn.type = 'button';
    colBtn.className = 'azu-btn xs';
    colBtn.textContent = '-';
    colBtn.title = uiStr('toggleCollapse', 'Collapse / Expand');

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'azu-btn xs';
    closeBtn.textContent = 'x';
    closeBtn.title = uiStr('close', 'Close');

    headBtns.appendChild(colBtn);
    headBtns.appendChild(closeBtn);
    head.appendChild(titleEl);
    head.appendChild(headBtns);

    const body = document.createElement('div');
    body.className = 'azu-handoff-body';
    const summaryEl = document.createElement('div');
    const chipsEl = document.createElement('div');
    chipsEl.className = 'azu-handoff-chips';
    const actsEl = document.createElement('div');
    actsEl.className = 'azu-handoff-acts';
    body.appendChild(summaryEl);
    body.appendChild(chipsEl);
    body.appendChild(actsEl);

    el.appendChild(head);
    el.appendChild(body);
    mount.appendChild(el);

    function toggleCollapse() {
      const collapsed = el.classList.toggle('is-collapsed');
      colBtn.textContent = collapsed ? '+' : '-';
    }
    colBtn.addEventListener('click', toggleCollapse);
    closeBtn.addEventListener('click', function () { el.classList.remove('is-open'); });

    return {
      el: el,
      setContext: function (ctx) {
        ctx = ctx || {};
        if (ctx.title) titleEl.textContent = String(ctx.title);
        summaryEl.textContent = String(ctx.summary || '');
        summaryEl.style.display = ctx.summary ? '' : 'none';
        chipsEl.innerHTML = '';
        const items = Array.isArray(ctx.items) ? ctx.items : [];
        for (let i = 0; i < items.length; i++) {
          const sp = document.createElement('span');
          sp.className = 'azu-badge';
          sp.textContent = String(items[i]);
          chipsEl.appendChild(sp);
        }
        chipsEl.style.display = items.length ? '' : 'none';
        actsEl.innerHTML = '';
        const acts = Array.isArray(ctx.actions) ? ctx.actions : [];
        for (let i = 0; i < acts.length; i++) {
          const act = acts[i];
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'azu-btn small' + (act.variant ? ' ' + act.variant : '');
          b.textContent = String(act.label || act.target || '');
          b.addEventListener('click', function () {
            if (act.target) azuPublishHandoff(act.target, act.payload || { items: items });
            if (typeof act.onClick === 'function') act.onClick(act);
          });
          actsEl.appendChild(b);
        }
        if (ctx.open !== false) el.classList.add('is-open');
      },
      open: function () { el.classList.add('is-open'); },
      close: function () { el.classList.remove('is-open'); },
      toggleCollapse: toggleCollapse,
      destroy: function () { if (el.parentNode) el.parentNode.removeChild(el); },
    };
  }

  global.azuBindDualModeEditor = azuBindDualModeEditor;
  global.azuCreateFloatingActionBar = azuCreateFloatingActionBar;
  function azuBuildHandoffActions(currentTool, payload, entries) {
    const cur = String(currentTool || '');
    const list = Array.isArray(entries) ? entries : [];
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!it || !it.target || String(it.target) === cur) continue;
      out.push({
        label: String(it.label || it.target),
        target: String(it.target),
        variant: it.variant !== undefined ? it.variant : (out.length === 0 ? 'primary' : ''),
        payload: it.payload !== undefined ? it.payload : (payload || {}),
        onClick: typeof it.onClick === 'function' ? it.onClick : undefined,
      });
    }
    return out;
  }

  global.azuCreateHandoffDock = azuCreateHandoffDock;
  global.azuPublishHandoff = azuPublishHandoff;
  global.azuConsumeHandoff = azuConsumeHandoff;
  global.azuBuildHandoffActions = azuBuildHandoffActions;

  global.azuBindBlockSort = azuBindBlockSort;
})(window);
