(function (global) {
  'use strict';

  function _sharedOpts() {
    return (global.AZU_SHARED_UI_OPTS && typeof global.AZU_SHARED_UI_OPTS === 'object')
      ? global.AZU_SHARED_UI_OPTS
      : {};
  }

  function hydrateSvgs(root, dataAttr) {
    const attr = dataAttr || 'data-svg';
    const wfMap = global.AZU_WF_SVGS || {};
    const siteMap = global.AZU_SVGS || {};
    (root || document).querySelectorAll('[' + attr + ']').forEach(function (el) {
      const k = el.getAttribute(attr);
      if (!k) return;
      const fromWf = typeof wfMap[k] === 'string' && wfMap[k].trim().startsWith('<svg');
      const raw = fromWf ? wfMap[k] : (typeof siteMap[k] === 'string' && siteMap[k].trim().startsWith('<svg') ? siteMap[k] : '');
      if (!raw) return;
      el.innerHTML = raw;
      const svg = el.querySelector('svg');
      if (svg && (fromWf || el.dataset.size)) {
        svg.style.width = el.dataset.size || '14px';
        svg.style.height = el.dataset.size || '14px';
        svg.style.display = 'inline-block';
        svg.style.verticalAlign = '-2px';
      }
    });
  }

  global.azuSvg = function (key, size) {
    const map = global.AZU_WF_SVGS || {};
    const raw = map[key] || '';
    if (!raw) return '';
    const sz = size || '14px';
    return '<span class="azu-ico" style="display:inline-flex;align-items:center;width:' + sz + ';height:' + sz + ';">' + raw + '</span>';
  };
  global.azuHydrateSvgs = hydrateSvgs;

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  global.azuEsc = escHtml;
  global.azuFmtSize = function (n) {
    if (n == null || n < 0 || !Number.isFinite(Number(n))) return '—';
    const v = Number(n);
    if (v < 1024) return v + ' B';
    if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' KB';
    return (v / (1024 * 1024)).toFixed(2) + ' MB';
  };
  global.azuDebounce = function (fn, waitMs) {
    let timer = null;
    const delay = Math.max(0, Number(waitMs) || 120);
    return function () {
      const ctx = this;
      const args = arguments;
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () {
        timer = null;
        fn.apply(ctx, args);
      }, delay);
    };
  };
  global.azuOnActiveRepo = function (callback, opts) {
    if (typeof callback !== 'function' || typeof global.addEventListener !== 'function') return function () {};
    const cfg = opts || {};
    const norm = function (p) { return String(p || '').replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase(); };
    let lastNorm = '';
    const isLocked = function () {
      if (cfg.ignoreLocked) return false;
      try { return new URLSearchParams(global.location.search).get('locked_repo') === '1'; } catch { return false; }
    };
    const handler = function (ev) {
      const d = ev && ev.data;
      if (!d || d.type !== 'azu-active-repo' || !d.targetDir || isLocked()) return;
      const dir = String(d.targetDir).trim();
      const n = norm(dir);
      if (!dir || n === lastNorm) return;
      lastNorm = n;
      callback(dir);
    };
    global.addEventListener('message', handler);
    return function () { global.removeEventListener('message', handler); };
  };
  global.azuIsLockedRepo = function () {
    try { return new URLSearchParams(global.location.search).get('locked_repo') === '1'; } catch { return false; }
  };
  global.azuLockRepoInputs = function (selectEl, inputEl) {
    const tr = (s) => (global.azuTranslateText ? global.azuTranslateText(s) : s);
    if (selectEl) {
      selectEl.style.display = 'none';
      selectEl.disabled = true;
    }
    if (inputEl) {
      inputEl.readOnly = true;
      inputEl.classList.add('azu-input-locked');
      inputEl.setAttribute('aria-readonly', 'true');
      inputEl.title = tr('Locked to current repository (multi-repo switching is only available in AzuWorkflows)');
    }
  };
  global.azuPopulateRepoSelect = async function (selectEl, inputElOrOpts, onPicked) {
    if (!selectEl) return [];
    let inputEl = inputElOrOpts;
    let cb = onPicked;
    let forceLocked = false;
    if (inputElOrOpts && typeof inputElOrOpts === 'object' && !(inputElOrOpts instanceof Element)) {
      inputEl = inputElOrOpts.inputEl || null;
      cb = typeof inputElOrOpts.onChange === 'function' ? inputElOrOpts.onChange : onPicked;
      forceLocked = !!inputElOrOpts.locked;
    }
    if (forceLocked || global.azuIsLockedRepo()) {
      global.azuLockRepoInputs(selectEl, inputEl);
      return [];
    }
    const tr = (s) => (global.azuTranslateText ? global.azuTranslateText(s) : s);
    try {
      const data = await global.azuFetch('/api/registry', { label: false, silent: true });
      const repos = (data && Array.isArray(data.repos)) ? data.repos : [];
      if (!repos.length) return [];
      selectEl.style.display = '';
      selectEl.disabled = false;
      selectEl.innerHTML = '<option value="">' + escHtml(tr('Quick switch tracked repo...')) + '</option>' + repos.map(function (repo) {
        const dir = String(repo.target_dir || '');
        const label = String(repo.repo_name || dir);
        return '<option value="' + escHtml(dir) + '">' + escHtml(label) + '</option>';
      }).join('');
      selectEl.onchange = function (e) {
        const val = e.target.value;
        if (!val) return;
        if (inputEl) inputEl.value = val;
        if (typeof cb === 'function') cb(val);
      };
      if (!selectEl.dataset.azuRepoSyncBound && typeof global.azuOnActiveRepo === 'function') {
        selectEl.dataset.azuRepoSyncBound = '1';
        global.azuOnActiveRepo(function (dir) {
          const norm = function (p) { return String(p || '').replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase(); };
          const targetNorm = norm(dir);
          if (inputEl && norm(inputEl.value) === targetNorm) return;
          const opts = Array.from(selectEl.options || []);
          const hit = opts.find(function (o) { return norm(o.value) === targetNorm; });
          if (hit) selectEl.value = hit.value;
          if (inputEl) inputEl.value = dir;
          if (typeof cb === 'function') cb(dir);
        });
      }
      return repos;
    } catch {
      return [];
    }
  };
  global.azuBindTableSort = function (tableEl, sortState, onSort) {
    if (!tableEl) return;
    const headers = Array.from(tableEl.querySelectorAll('th[data-sort-key]'));
    const syncIndicators = function () {
      headers.forEach(function (th) {
        const key = th.dataset.sortKey;
        const active = sortState.key === key;
        th.classList.toggle('sorted', active);
        let ind = th.querySelector('.azu-sort-ind');
        if (!ind) {
          ind = document.createElement('span');
          ind.className = 'azu-sort-ind';
          th.appendChild(ind);
        }
        ind.textContent = active ? (sortState.dir === 'asc' ? '▲' : '▼') : '';
      });
    };
    headers.forEach(function (th) {
      th.classList.add('azu-sortable');
      th.addEventListener('click', function () {
        const key = th.dataset.sortKey;
        if (sortState.key === key) {
          sortState.dir = sortState.dir === 'asc' ? 'desc' : 'asc';
        } else {
          sortState.key = key;
          sortState.dir = th.dataset.sortDefault || 'asc';
        }
        syncIndicators();
        if (typeof onSort === 'function') onSort(sortState.key, sortState.dir);
      });
    });
    syncIndicators();
  };
  function _closeAllAzuMenus(exceptWrap) {
    document.querySelectorAll('.azu-menu-wrap.open, .azu-picker.open').forEach(function (el) {
      if (el === exceptWrap) return;
      el.classList.remove('open');
      if (el._azuMenuBtn) el._azuMenuBtn.setAttribute('aria-expanded', 'false');
      if (typeof el._azuOnClose === 'function') el._azuOnClose();
    });
  }
  function _findClippingAncestor(el) {
    if (!el || typeof global.getComputedStyle !== 'function') return null;
    let p = el.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      const cs = global.getComputedStyle(p);
      const ox = cs ? cs.overflowX : '';
      const oy = cs ? cs.overflowY : '';
      if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip' ||
          oy === 'auto' || oy === 'scroll' || oy === 'hidden' || oy === 'clip') {
        return p;
      }
      p = p.parentElement;
    }
    return null;
  }
  function _repositionOpenFixedMenus() {
    document.querySelectorAll('.azu-menu-wrap.open').forEach(function (el) {
      if (typeof el._azuReposition === 'function') el._azuReposition();
    });
  }
  let _menuDocBound = false;
  function _ensurePopoverDocListeners() {
    if (_menuDocBound) return;
    _menuDocBound = true;
    document.addEventListener('click', function (e) {
      document.querySelectorAll('.azu-menu-wrap.open, .azu-picker.open').forEach(function (el) {
        if (!el.contains(e.target)) {
          el.classList.remove('open');
          if (el._azuMenuBtn) el._azuMenuBtn.setAttribute('aria-expanded', 'false');
          if (typeof el._azuOnClose === 'function') el._azuOnClose();
        }
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') _closeAllAzuMenus(null);
    });
    global.addEventListener('resize', _repositionOpenFixedMenus, { passive: true });
    global.addEventListener('scroll', _repositionOpenFixedMenus, { passive: true, capture: true });
  }
  global.azuBindDropdownMenu = function (wrapEl, btnEl, opts) {
    if (!wrapEl || !btnEl || wrapEl._azuMenuBound) return;
    wrapEl._azuMenuBound = true;
    wrapEl._azuMenuBtn = btnEl;
    const cfg = opts || {};
    const fixedMode = (cfg.fixed === true || cfg.fixed === false) ? cfg.fixed : 'auto';
    const offset = (typeof cfg.offset === 'number' && isFinite(cfg.offset)) ? cfg.offset : 5;
    const popEl = wrapEl.querySelector('.azu-menu-pop');
    const clearFixedStyles = function () {
      if (!popEl) return;
      popEl.classList.remove('azu-menu-fixed');
      popEl.style.top = '';
      popEl.style.left = '';
      popEl.style.right = '';
    };
    const shouldUseFixed = function () {
      if (!popEl) return false;
      if (fixedMode === true) return true;
      if (fixedMode === false) return false;
      return Boolean(_findClippingAncestor(wrapEl));
    };
    const positionMenu = function () {
      if (!popEl || !wrapEl.classList.contains('open')) return;
      if (!shouldUseFixed()) {
        clearFixedStyles();
        return;
      }
      popEl.classList.add('azu-menu-fixed');
      const r = btnEl.getBoundingClientRect();
      const alignLeft = cfg.align === 'left' || (cfg.align !== 'right' && popEl.classList.contains('left'));
      if (alignLeft) {
        popEl.style.left = Math.max(8, Math.round(r.left)) + 'px';
        popEl.style.right = 'auto';
      } else {
        popEl.style.right = Math.max(8, Math.round(global.innerWidth - r.right)) + 'px';
        popEl.style.left = 'auto';
      }
      const popH = popEl.offsetHeight || 0;
      let topPos = Math.round(r.bottom + offset);
      if (popH > 0 && topPos + popH > global.innerHeight - 8 && r.top - offset - popH >= 8) {
        topPos = Math.round(r.top - offset - popH);
      }
      popEl.style.top = Math.max(8, topPos) + 'px';
    };
    wrapEl._azuReposition = positionMenu;
    wrapEl._azuOnClose = clearFixedStyles;
    btnEl.setAttribute('aria-haspopup', 'menu');
    btnEl.setAttribute('aria-expanded', wrapEl.classList.contains('open') ? 'true' : 'false');
    btnEl.addEventListener('click', function (e) {
      e.stopPropagation();
      const willOpen = !wrapEl.classList.contains('open');
      _closeAllAzuMenus(willOpen ? wrapEl : null);
      wrapEl.classList.toggle('open', willOpen);
      btnEl.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      if (willOpen) positionMenu();
      else clearFixedStyles();
    });
    wrapEl.querySelectorAll('.azu-menu-pop button').forEach(function (b) {
      b.addEventListener('click', function () {
        wrapEl.classList.remove('open');
        btnEl.setAttribute('aria-expanded', 'false');
        clearFixedStyles();
      });
    });
    _ensurePopoverDocListeners();
  };
  global.azuBindBrowseFolder = function (btnEl, inputEl, onPicked, opts) {
    if (!btnEl || btnEl._azuBrowseBound) return;
    btnEl._azuBrowseBound = true;
    const cfg = opts || {};
    const errMsg = cfg.errorMessage || (global.azuTranslateText ? global.azuTranslateText('Failed to open folder picker') : 'Failed to open folder picker');
    btnEl.addEventListener('click', async function () {
      try {
        const cur = (inputEl && typeof inputEl.value === 'string') ? inputEl.value.trim() : '';
        const extra = (typeof cfg.getExtraBody === 'function') ? (cfg.getExtraBody() || {}) : {};
        const data = await global.azuFetch('/api/browse-folder', {
          method: 'POST',
          body: Object.assign({ initial_dir: cur }, extra),
          label: false,
          silent: true,
          checkOk: false,
        });
        if (data && data.path) {
          if (inputEl) inputEl.value = data.path;
          if (typeof onPicked === 'function') await onPicked(data.path);
        } else if (data && data.error && global.azuToast) {
          global.azuToast(data.error, true);
        }
      } catch {
        if (global.azuToast) global.azuToast(errMsg, true);
      }
    });
  };
  global.azuCopyText = async function (text) {
    const str = String(text == null ? '' : text);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(str);
        return true;
      } catch {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = str;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      ta.style.pointerEvents = 'none';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return Boolean(ok);
    } catch {
      return false;
    }
  };

  global.azuMountGuideToc = function (tocListEl, contentEl, headings) {
    if (!tocListEl || !contentEl) return 0;
    tocListEl.innerHTML = '';
    const all = Array.isArray(headings) ? headings : [];
    const sub = all.filter(function (h) { return h && h.level >= 2; });
    const list = sub.length ? sub : all;
    list.forEach(function (h, idx) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'guide-toc-item lvl-' + h.level + (idx === 0 ? ' active' : '');
      b.textContent = h.text;
      b.dataset.tocTarget = h.id;
      b.onclick = function () {
        const el = document.getElementById(h.id);
        if (el) {
          if (el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          el.classList.remove('azu-heading-flash');
          void el.offsetWidth;
          el.classList.add('azu-heading-flash');
          if (el._azuFlashTid) clearTimeout(el._azuFlashTid);
          el._azuFlashTid = setTimeout(function () { el.classList.remove('azu-heading-flash'); }, 1200);
        }
        tocListEl.querySelectorAll('.guide-toc-item').forEach(function (x) {
          x.classList.toggle('active', x === b);
        });
      };
      tocListEl.appendChild(b);
    });
    const tocItems = Array.from(tocListEl.querySelectorAll('.guide-toc-item'));
    const targets = tocItems.map(function (b) {
      return { btn: b, el: document.getElementById(b.dataset.tocTarget) };
    }).filter(function (x) { return Boolean(x.el); });
    if (contentEl._azuTocRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(contentEl._azuTocRaf);
      contentEl._azuTocRaf = 0;
    }
    const syncTocActive = function () {
      contentEl._azuTocRaf = 0;
      if (!targets.length) return;
      const scTop = contentEl.scrollTop;
      const atBottom = (scTop + contentEl.clientHeight) >= (contentEl.scrollHeight - 16);
      let active = targets[0];
      if (atBottom) {
        active = targets[targets.length - 1];
      } else {
        const baseTop = contentEl.getBoundingClientRect().top;
        for (let i = 0; i < targets.length; i++) {
          if (targets[i].el.getBoundingClientRect().top - baseTop <= 56) active = targets[i];
          else break;
        }
      }
      tocItems.forEach(function (x) { x.classList.toggle('active', x === active.btn); });
      if (active.btn && active.btn.scrollIntoView) active.btn.scrollIntoView({ block: 'nearest' });
    };
    contentEl.onscroll = targets.length ? function () {
      if (!contentEl._azuTocRaf) contentEl._azuTocRaf = requestAnimationFrame(syncTocActive);
    } : null;
    return tocItems.length;
  };

  function setLoadingLabel(el, raw, fallbackKey, fallbackEn) {
    // The animated dots are separate nodes. Translate the full phrase first.
    global.azuSetText(el, raw || uiStr(fallbackKey, fallbackEn), true);
  }

  const sharedKeys = new Map();
  function uiStr(key, fallback) {
    const packs = global.AZU_I18N_PACKS || {};
    for (const label of [fallback, packs.shared_ui_zh?.[key], packs.shared_ui_ja?.[key]]) {
      if (typeof label === 'string') sharedKeys.set(label, {key, fallback});
    }
    const choice = packs.display_defaults?.shared?.[key];
    if (choice === 'en') return fallback;
    if (choice === 'zh' && typeof packs.shared_ui_zh?.[key] === 'string') return packs.shared_ui_zh[key];
    const opts = _sharedOpts();
    const lang = global.azuGetLang();
    const dict = lang === 'zh-Hant' ? packs.shared_ui_zh : (lang && lang !== 'en' ? packs['shared_ui_' + lang] : null);
    if (dict && typeof dict[key] === 'string') return dict[key];
    if (opts.labels && typeof opts.labels[key] === 'string') return opts.labels[key];
    return fallback;
  }

  global.azuUiString = uiStr;

  function bindGuideModal() {
    const openBtn = document.getElementById('openGuideBtn');
    let modal = document.getElementById('guideModal');
    let closeBtn = document.getElementById('closeGuideBtn');
    let bodyEl = document.getElementById('guideBody');
    const verPill = document.getElementById('guideVersionPill');
    const toolVerPill = document.getElementById('toolVersionPill');
    if (toolVerPill || verPill) {
      global.azuFetch('/api/versions', { label: false, silent: true, checkOk: false }).then(function (v) {
        if (!v) return;
        const targets = (v && v.targets) ? v.targets : v;
        function renderVersions() {
          if (toolVerPill && targets.tool) toolVerPill.textContent = uiStr('toolPrefix', 'Tool ') + (targets.tool.version || targets.tool);
          if (verPill && targets.guide) verPill.textContent = uiStr('guidePrefix', 'Guide ') + (targets.guide.version || targets.guide);
        }
        renderVersions();
        global.addEventListener('azu:langchange', renderVersions);
      }).catch(function () {});
    }
    if (!openBtn) return;
    let autoCreated = false;
    let autoTitleEl = null;
    if (!modal && document.body) {
      autoCreated = true;
      modal = document.createElement('div');
      modal.id = 'guideModal';
      modal.className = 'guide-backdrop';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'guideModalTitle');
      const card = document.createElement('div');
      card.className = 'guide-modal';
      const head = document.createElement('div');
      head.className = 'guide-head';
      const headLeft = document.createElement('div');
      headLeft.className = 'guide-head-left';
      autoTitleEl = document.createElement('strong');
      autoTitleEl.id = 'guideModalTitle';
      headLeft.appendChild(autoTitleEl);
      closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.id = 'closeGuideBtn';
      closeBtn.className = 'azu-btn small';
      head.appendChild(headLeft);
      head.appendChild(closeBtn);
      bodyEl = document.createElement('div');
      bodyEl.id = 'guideBody';
      bodyEl.className = 'guide-body';
      card.appendChild(head);
      card.appendChild(bodyEl);
      modal.appendChild(card);
      document.body.appendChild(modal);
    }
    if (!modal) return;
    const syncAutoGuideLabels = function () {
      if (!autoCreated) return;
      const h1 = document.querySelector('h1');
      const toolName = ((h1 && h1.textContent) ? h1.textContent.trim() : '') || document.title || '';
      const suffix = uiStr('guideModalTitle', 'User Guide');
      if (autoTitleEl) autoTitleEl.textContent = toolName ? (toolName + ' — ' + suffix) : suffix;
      if (closeBtn) closeBtn.textContent = uiStr('close', 'Close');
    };
    syncAutoGuideLabels();

    const modalCard = modal.querySelector('.guide-modal');
    let tocAside = modal.querySelector('.guide-toc');
    let tocLabel = tocAside ? tocAside.querySelector('.guide-toc-label') : null;
    let tocList = tocAside ? tocAside.querySelector('.guide-toc-list') : null;
    if (bodyEl && !tocAside && bodyEl.parentNode) {
      const shell = document.createElement('div');
      shell.className = 'guide-shell';
      tocAside = document.createElement('aside');
      tocAside.className = 'guide-toc hidden';
      tocAside.setAttribute('aria-label', 'Contents');
      tocLabel = document.createElement('div');
      tocLabel.className = 'guide-toc-label';
      tocList = document.createElement('div');
      tocList.className = 'guide-toc-list';
      tocAside.appendChild(tocLabel);
      tocAside.appendChild(tocList);
      bodyEl.parentNode.insertBefore(shell, bodyEl);
      shell.appendChild(tocAside);
      shell.appendChild(bodyEl);
    }
    if (bodyEl) bodyEl.classList.add('azu-md');

    let activeSectionHint = '';
    const jumpToGuideSection = function (sectionHint) {
      const hint = String(sectionHint || activeSectionHint || (openBtn && openBtn.dataset ? openBtn.dataset.guideSection : '') || '').trim().toLowerCase();
      if (!bodyEl) return;
      if (!hint) {
        bodyEl.scrollTop = 0;
        if (tocList) {
          const items = tocList.querySelectorAll('.guide-toc-item');
          items.forEach(function (b, idx) { b.classList.toggle('active', idx === 0); });
          if (items[0] && items[0].scrollIntoView) items[0].scrollIntoView({ block: 'nearest' });
        }
        return;
      }
      const headings = bodyEl.querySelectorAll('h1, h2, h3, h4');
      let targetEl = null;
      for (let i = 0; i < headings.length; i += 1) {
        const txt = String(headings[i].textContent || '').trim().toLowerCase();
        if (txt.indexOf(hint) === 0 || txt.indexOf(hint) !== -1) {
          targetEl = headings[i];
          break;
        }
      }
      if (!targetEl) return;
      if (targetEl.scrollIntoView) targetEl.scrollIntoView({ behavior: 'auto', block: 'start' });
      if (tocList && targetEl.id) {
        tocList.querySelectorAll('.guide-toc-item').forEach(function (b) {
          const on = b.dataset.tocTarget === targetEl.id;
          b.classList.toggle('active', on);
          if (on && b.scrollIntoView) b.scrollIntoView({ block: 'nearest' });
        });
      }
    };
    const loadGuide = function () {
      if (!bodyEl) return;
      const curLang = (typeof global.azuGetLang === 'function') ? global.azuGetLang() : 'en';
      const toolHint = (openBtn && openBtn.dataset && openBtn.dataset.guideTool) ? String(openBtn.dataset.guideTool).trim() : '';
      const cacheKey = curLang + '|' + toolHint;
      if (tocLabel) tocLabel.textContent = uiStr('guideToc', 'Contents');
      if (bodyEl.dataset.loadedKey === cacheKey) {
        jumpToGuideSection();
        return;
      }
      bodyEl.textContent = uiStr('guideLoading', 'Loading guide...');
      if (tocList) tocList.innerHTML = '';
      let url = '/api/guide?lang=' + encodeURIComponent(curLang);
      if (toolHint) url += '&tool=' + encodeURIComponent(toolHint);
      global.azuFetch(url, { label: false, silent: true }).then(function (d) {
        if (d && d.error && !d.content && !d.markdown) throw new Error(d.error);
        const raw = d.content || d.markdown || uiStr('guideEmpty', '# No guide content available');
        if (typeof global.azuRenderMarkdown === 'function') {
          const rendered = global.azuRenderMarkdown(raw, { headingPrefix: 'tool-gh-' });
          bodyEl.innerHTML = rendered.html;
          bodyEl.scrollTop = 0;
          const cnt = tocList ? global.azuMountGuideToc(tocList, bodyEl, rendered.headings) : 0;
          const showToc = cnt >= 2;
          if (tocAside) tocAside.classList.toggle('hidden', !showToc);
          if (modalCard) modalCard.classList.toggle('has-toc', showToc);
          jumpToGuideSection();
        } else {
          bodyEl.innerHTML = '<pre><code>' + escHtml(raw || '') + '</code></pre>';
        }
        bodyEl.dataset.loadedKey = cacheKey;
        bodyEl.dataset.loadedLang = curLang;
      }).catch(function (err) {
        bodyEl.textContent = uiStr('guideFailed', 'Failed to load guide: ') + err.message;
        if (tocAside) tocAside.classList.add('hidden');
        if (modalCard) modalCard.classList.remove('has-toc');
      });
    };
    const open = function (sectionHint) {
      activeSectionHint = typeof sectionHint === 'string' ? sectionHint : '';
      syncAutoGuideLabels();
      modal.classList.add('open');
      modal.style.display = 'flex';
      loadGuide();
    };
    global.azuOpenGuide = function (sectionHint) {
      open(String(sectionHint || ''));
    };
    global.addEventListener('azu:langchange', function () {
      syncAutoGuideLabels();
      if (bodyEl) { delete bodyEl.dataset.loadedLang; delete bodyEl.dataset.loadedKey; }
      if (modal.classList.contains('open') || modal.style.display === 'flex') loadGuide();
    });
    const close = function () {
      modal.classList.remove('open');
      modal.style.display = 'none';
    };
    openBtn.addEventListener('click', function () { open(''); });
    if (closeBtn) closeBtn.addEventListener('click', close);
    modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
    global.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && (modal.classList.contains('open') || modal.style.display === 'flex')) close();
    });
  }

  function bindAutoCloseHeartbeat() {
    // When embedded inside the Hub iframe, outer Hub owns the single tab heartbeat
    try { if (global.self !== global.top) return; } catch (e) {}
    if (global.__azuWfHeartbeatBound) return;
    global.__azuWfHeartbeatBound = true;
    const clientId = 'tab_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now();
    let closing = false;
    let timer = null;
    let failCount = 0;
    let disconnected = false;

    const showDisconnectBanner = function () {
      disconnected = true;
      if (timer) { clearInterval(timer); timer = null; }
      let bar = document.getElementById('azu-disconnect-banner');
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'azu-disconnect-banner';
        bar.setAttribute('role', 'alert');
        bar.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:99999;display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:10px;background:#1e1b2e;border:1px solid rgba(245,158,11,0.65);color:#fef3c7;font:500 13px/1.4 system-ui,-apple-system,sans-serif;box-shadow:0 12px 32px rgba(0,0,0,0.45);max-width:92vw;';
        const msg = document.createElement('span');
        msg.id = 'azu-disconnect-msg';
        msg.textContent = typeof global.azuTranslateText === 'function'
          ? global.azuTranslateText('Disconnected from local server (polling paused).')
          : 'Disconnected from local server (polling paused).';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'azu-disconnect-retry';
        btn.textContent = typeof global.azuTranslateText === 'function'
          ? global.azuTranslateText('Retry Connection')
          : 'Retry Connection';
        btn.style.cssText = 'padding:5px 11px;border-radius:7px;border:1px solid rgba(245,158,11,0.7);background:#f59e0b;color:#0b1120;font-weight:700;font-size:12px;cursor:pointer;white-space:nowrap;';
        btn.onclick = function () { retryConnection(); };
        bar.appendChild(msg);
        bar.appendChild(btn);
        document.body.appendChild(bar);
        if (typeof global.azuApplyI18n === 'function') global.azuApplyI18n(bar);
      } else {
        bar.style.display = 'flex';
      }
    };

    const hideDisconnectBanner = function () {
      disconnected = false;
      failCount = 0;
      const bar = document.getElementById('azu-disconnect-banner');
      if (bar) bar.style.display = 'none';
    };

    const retryConnection = function () {
      const btn = document.getElementById('azu-disconnect-retry');
      const msg = document.getElementById('azu-disconnect-msg');
      if (btn) btn.disabled = true;
      fetch('/api/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visible: document.visibilityState !== 'hidden', client_id: clientId }),
      }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        hideDisconnectBanner();
        if (!timer && !closing) timer = setInterval(ping, 2500);
        try { global.dispatchEvent(new CustomEvent('azu-reconnected')); } catch (e) {}
        try { if (global.location && typeof global.location.reload === 'function') global.location.reload(); } catch (e) {}
      }).catch(function () {
        if (msg) msg.textContent = uiStr('disconnectRetryFailed', 'Still unable to reach local server. Click Retry when ready.');
      }).finally(function () {
        if (btn) btn.disabled = false;
      });
    };

    global.azuReportDisconnect = showDisconnectBanner;
    global.azuReconnect = retryConnection;
    global.azuIsDisconnected = function () { return disconnected; };

    const ping = function () {
      if (closing || disconnected) return;
      try {
        fetch('/api/heartbeat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ visible: document.visibilityState !== 'hidden', client_id: clientId }),
          keepalive: true,
        }).then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          failCount = 0;
        }).catch(function () {
          failCount += 1;
          if (failCount >= 2) showDisconnectBanner();
        });
      } catch (e) {
        failCount += 1;
        if (failCount >= 2) showDisconnectBanner();
      }
    };

    const sendBye = function () {
      if (closing) return;
      closing = true;
      if (timer) { clearInterval(timer); timer = null; }
      const bodyStr = JSON.stringify({ client_id: clientId });
      try {
        if (navigator.sendBeacon) {
          navigator.sendBeacon('/api/client-bye', new Blob([bodyStr], { type: 'application/json' }));
        } else {
          fetch('/api/client-bye', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: bodyStr,
            keepalive: true,
          }).catch(function () {});
        }
      } catch (e) {}
    };

    ping();
    timer = setInterval(ping, 2500);
    document.addEventListener('visibilitychange', ping);
    global.addEventListener('pageshow', function (e) {
      if (e && e.persisted) {
        closing = false;
        if (!timer) timer = setInterval(ping, 2500);
        ping();
      }
    });
    global.addEventListener('pagehide', sendBye);
  }

  function bindHubIframeBridge() {
    let inFrame = false;
    try { inFrame = global.self !== global.top; } catch (e) { inFrame = false; }
    if (!inFrame) return;
    // Intercept cross-tool links so Hub switches tabs without reloading
    document.addEventListener('click', function (e) {
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      const href = a.getAttribute('href') || '';
      if (href === '/' || href === '/wizard') {
        e.preventDefault();
        global.top.postMessage({ type: 'azu-hub-open', tool: 'wizard', query: '' }, '*');
      } else if (href.startsWith('/embed-studio')) {
        e.preventDefault();
        global.top.postMessage({ type: 'azu-hub-open', tool: 'embed-studio', query: '' }, '*');
      } else if (href.startsWith('/version-log')) {
        e.preventDefault();
        const qIdx = href.indexOf('?');
        global.top.postMessage({ type: 'azu-hub-open', tool: 'version-log', query: qIdx >= 0 ? href.slice(qIdx + 1) : '' }, '*');
      }
    });
  }

  // Universal floating toast notification (reusable across all tools)
  global.azuToast = function (msg, isErr, durationMs) {
    if (!msg) return;
    var el = document.getElementById("azu-global-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "azu-global-toast";
      el.setAttribute("role", "status");
      el.style.cssText =
        "position:fixed;right:20px;bottom:20px;z-index:2147483000;max-width:440px;" +
        "padding:11px 16px;border-radius:10px;font-size:13px;font-weight:600;" +
        "font-family:system-ui,-apple-system,sans-serif;line-height:1.45;" +
        "box-shadow:0 12px 32px rgba(0,0,0,.55);pointer-events:none;" +
        "opacity:0;transition:opacity .18s ease;";
      document.body.appendChild(el);
    }
    var toastHost = document.querySelector("dialog[open]") || document.body;
    if (el.parentNode !== toastHost) toastHost.appendChild(el);
    var outMsg = String(msg);
    if (typeof global.azuTranslateText === "function") outMsg = global.azuTranslateText(outMsg);
    el.textContent = outMsg;
    if (isErr) {
      el.style.background = "rgba(127, 29, 29, 0.97)";
      el.style.border = "1px solid rgba(248, 113, 113, 0.85)";
      el.style.color = "#fee2e2";
    } else {
      el.style.background = "rgba(6, 78, 59, 0.97)";
      el.style.border = "1px solid rgba(52, 211, 153, 0.85)";
      el.style.color = "#ecfdf5";
    }
    el.style.opacity = "1";
    
    clearTimeout(el._azuToastTimer);
    var toastDelay = (typeof durationMs === "number" && durationMs > 0) ? durationMs : (isErr ? 4200 : 3000);
    el._azuToastTimer = setTimeout(function () {
      el.style.opacity = "0";
    }, toastDelay);
  };

  global.azuDismissToast = function (immediate) {
    var el = document.getElementById("azu-global-toast");
    if (!el) return;
    clearTimeout(el._azuToastTimer);
    el._azuToastTimer = null;
    if (immediate) {
      var prev = el.style.transition;
      el.style.transition = "none";
      el.style.opacity = "0";
      if (typeof el.offsetWidth === "number") void el.offsetWidth;
      el.style.transition = prev || "opacity .18s ease";
    } else {
      el.style.opacity = "0";
    }
  };

  function _ensureLoadingStyles() {
    if (document.getElementById('azu-shared-loading-style')) return;
    const st = document.createElement('style');
    st.id = 'azu-shared-loading-style';
    st.textContent = `
      .azu-page-mask {
        position: fixed; inset: 0; z-index: 9970;
        background: var(--overlay-bg); backdrop-filter: blur(5px);
        display: none; align-items: center; justify-content: center; flex-direction: column; gap: 10px;
        color: #38bdf8; font: 600 14px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans TC", sans-serif;
      }
      .azu-page-mask.show { display: flex; }
      .azu-page-mask-card {
        display: inline-flex; align-items: center; gap: 10px; padding: 12px 20px; border-radius: 12px;
        background: var(--panel); border: 1px solid var(--border-accent);
        box-shadow: 0 18px 46px rgba(0, 0, 0, 0.45);
      }
      .azu-fetch-pill {
        position: fixed; top: 12px; left: 50%; transform: translateX(-50%) translateY(-8px); z-index: 9980;
        display: inline-flex; align-items: center; gap: 6px; padding: 6px 14px; border-radius: 999px;
        background: var(--panel); border: 1px solid var(--border-accent); color: var(--accent);
        font: 600 12px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans TC", sans-serif;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.38); opacity: 0; pointer-events: none; transition: opacity .16s ease, transform .16s ease;
      }
      .azu-fetch-pill.show { opacity: 1; transform: translateX(-50%) translateY(0); }
      .azu-fetch-pill.has-cancel.show { pointer-events: auto; padding-right: 8px; }
      .azu-fetch-cancel {
        margin-left: 4px; padding: 2px 9px; border-radius: 999px;
        border: 1px solid var(--border); background: var(--panel-2); color: var(--text-soft);
        font: 600 11px/1.3 inherit; cursor: pointer; transition: border-color .12s, color .12s, background .12s;
      }
      .azu-fetch-cancel:hover:not(:disabled) { border-color: var(--err, #ef4444); color: var(--err, #ef4444); background: var(--err-soft, rgba(239,68,68,.12)); }
      .azu-fetch-cancel:disabled { opacity: .55; cursor: not-allowed; }
      .azu-loading-dots { display: inline-flex; width: 1.4em; text-align: left; }
      .azu-loading-dots span { opacity: 0.2; animation: azuDotWave 1.2s infinite; }
      .azu-loading-dots span:nth-child(2) { animation-delay: 0.2s; }
      .azu-loading-dots span:nth-child(3) { animation-delay: 0.4s; }
      .azu-inline-loading {
        display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 8px;
        background: var(--accent-soft); border: 1px dashed var(--border-accent);
        color: #7dd3fc; font: 600 12px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans TC", sans-serif;
      }
      @keyframes azuDotWave { 0%, 20% { opacity: 0.2; } 50% { opacity: 1; } 100% { opacity: 0.2; } }
    `;
    document.head.appendChild(st);
  }

  let _azuPageMaskCount = 0;
  global.azuPageLoading = function (on, label) {
    _ensureLoadingStyles();
    let mask = document.getElementById('azu-shared-page-mask');
    if (!mask) {
      mask = document.createElement('div');
      mask.id = 'azu-shared-page-mask';
      mask.className = 'azu-page-mask';
      mask.innerHTML = '<div class="azu-page-mask-card"><span id="azu-shared-page-mask-text">' + escHtml(uiStr('loading', 'Loading')) + '</span><span class="azu-loading-dots"><span>.</span><span>.</span><span>.</span></span></div>';
      document.body.appendChild(mask);
    }
    _azuPageMaskCount = Math.max(0, _azuPageMaskCount + (on ? 1 : -1));
    if (on) {
      const txt = mask.querySelector('#azu-shared-page-mask-text');
      if (txt) setLoadingLabel(txt, label, 'loadingTool', 'Loading tool');
    }
    const active = _azuPageMaskCount > 0;
    mask.classList.toggle('show', active);
    try { if (global.self !== global.top) global.parent.postMessage({ type: 'azu-tool-loading', loading: active }, '*'); } catch (e) {}
  };

  let _azuLoadCount = 0;
  global.azuLoading = function (on, label, opts) {
    _ensureLoadingStyles();
    const o = opts && typeof opts === 'object' ? opts : {};
    let pill = document.getElementById('azu-shared-loading');
    if (!pill) {
      pill = document.createElement('div');
      pill.id = 'azu-shared-loading';
      pill.className = 'azu-fetch-pill';
      pill.innerHTML = '<span id="azu-shared-loading-text">' + escHtml(uiStr('loading', 'Loading')) + '</span><span class="azu-loading-dots"><span>.</span><span>.</span><span>.</span></span>';
      document.body.appendChild(pill);
    }
    if (!(on && o.updateOnly)) {
      _azuLoadCount = Math.max(0, _azuLoadCount + (on ? 1 : -1));
    }
    if (on) {
      const txt = pill.querySelector('#azu-shared-loading-text');
      if (txt) setLoadingLabel(txt, label, 'processing', 'Processing');
      if (typeof o.onCancel === 'function') {
        let cancelBtn = pill.querySelector('.azu-fetch-cancel');
        if (!cancelBtn) {
          cancelBtn = document.createElement('button');
          cancelBtn.type = 'button';
          cancelBtn.className = 'azu-fetch-cancel';
          pill.appendChild(cancelBtn);
        }
        cancelBtn.disabled = false;
        const cLabel = o.cancelLabel || (typeof global.azuTranslateText === 'function' ? global.azuTranslateText('Cancel') : 'Cancel');
        cancelBtn.textContent = cLabel;
        cancelBtn.onclick = function () {
          cancelBtn.disabled = true;
          const cancellingText = typeof global.azuTranslateText === 'function' ? global.azuTranslateText('Cancelling') : 'Cancelling';
          if (txt) txt.textContent = cancellingText;
          try { o.onCancel(); } catch (_) {}
        };
        pill.classList.add('has-cancel');
      }
    }
    const active = _azuLoadCount > 0;
    pill.classList.toggle('show', active);
    if (!active) {
      pill.classList.remove('has-cancel');
      const cancelBtn = pill.querySelector('.azu-fetch-cancel');
      if (cancelBtn) cancelBtn.remove();
    }
  };

  global.azuLoadingUpdate = function (label) {
    if (_azuLoadCount <= 0) return;
    global.azuLoading(true, label, { updateOnly: true });
  };


  global.azuInlineLoading = function (target, on, label) {
    _ensureLoadingStyles();
    const el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!el) return;
    const existing = el.querySelector(':scope > .azu-inline-loading');
    if (!on) {
      if (existing) existing.remove();
      return;
    }
    
    if (existing) {
      const t = existing.querySelector('.azu-inline-loading-text');
      if (t) setLoadingLabel(t, label, 'loading', 'Loading');
      return;
    }
    const badge = document.createElement('div');
    badge.className = 'azu-inline-loading';
    badge.innerHTML = `<span class="azu-inline-loading-text"></span><span class="azu-loading-dots"><span>.</span><span>.</span><span>.</span></span>`;
    setLoadingLabel(badge.firstElementChild, label, 'loading', 'Loading');
    el.prepend(badge);
  };

  global.azuFetch = async function (url, opts) {
    const o = opts || {};
    const useMask = !!o.mask;
    const showHint = o.label !== false;
    const label = typeof o.label === 'string' && o.label ? o.label : (useMask ? uiStr('loading', 'Loading') : uiStr('loadingData', 'Loading data'));
    const fetchOpts = { method: o.method || 'GET', headers: Object.assign({}, o.headers || {}) };
    if (o.cache !== undefined) fetchOpts.cache = o.cache;
    if (o.keepalive !== undefined) fetchOpts.keepalive = o.keepalive;
    if (o.signal !== undefined) fetchOpts.signal = o.signal;
    if (o.body !== undefined) {
      if (typeof o.body === 'string' || o.body instanceof FormData) {
        fetchOpts.body = o.body;
      } else {
        if (!fetchOpts.headers['Content-Type']) fetchOpts.headers['Content-Type'] = 'application/json';
        fetchOpts.body = JSON.stringify(o.body);
      }
    }
    if (showHint) {
      if (useMask) global.azuPageLoading(true, label);
      else global.azuLoading(true, label);
    }
    try {
      const res = await fetch(url, fetchOpts);
      if (o.raw) return res;
      const data = await res.json().catch(function () { return {}; });
      if (!res.ok || (o.checkOk !== false && data && data.ok === false)) {
        const err = new Error((data && data.error) || ('HTTP ' + res.status));
        err.status = res.status;
        err.data = data;
        throw err;
      }
      return data;
    } catch (err) {
      if (!o.silent && global.azuToast) global.azuToast(err.message || uiStr('requestFailed', 'Request failed'), true);
      throw err;
    } finally {
      if (showHint) {
        if (useMask) global.azuPageLoading(false);
        else global.azuLoading(false);
      }
    }
  };

  global.azuRunBatched = async function azuRunBatched(opts) {
    var o = opts || {};
    var items = Array.isArray(o.items) ? o.items : [];
    if (!items.length || !o.url) return { cancelled: false, aborted: true, completed: 0 };
    var chunkSize = Math.max(1, Number(o.chunkSize || 6));
    var total = items.length;
    var baseLabel = String(o.baseLabel || '');
    var fmtProg = function (done) {
      var pct = total > 0 ? Math.round((done / total) * 100) : 0;
      return baseLabel ? (baseLabel + ' (' + done + ' / ' + total + ' \u00b7 ' + pct + '%)') : (done + ' / ' + total + ' (' + pct + '%)');
    };
    var cancelled = false;
    var completed = 0;
    var abortCtrl = typeof AbortController === 'function' ? new AbortController() : null;
    if (typeof global.azuLoading === 'function') {
      global.azuLoading(true, fmtProg(0), {
        onCancel: function () {
          cancelled = true;
          if (abortCtrl) abortCtrl.abort();
        },
      });
    }
    try {
      for (var i = 0; i < total; i += chunkSize) {
        if (cancelled) break;
        var batch = items.slice(i, i + chunkSize);
        var res;
        try {
          res = await global.azuFetch(o.url, {
            method: o.method || 'POST',
            body: typeof o.buildBody === 'function' ? o.buildBody(batch, i) : batch,
            label: false,
            silent: true,
            signal: abortCtrl ? abortCtrl.signal : undefined,
          });
        } catch (err) {
          if (cancelled || (err && err.name === 'AbortError')) break;
          if (typeof o.onError === 'function') {
            o.onError(err);
          } else if (typeof global.azuToast === 'function') {
            global.azuToast((err && err.message) || o.errorFallback || uiStr('requestFailed', 'Request failed'), true);
          }
          break;
        }
        completed = Math.min(i + batch.length, total);
        if (typeof o.onBatchResult === 'function') o.onBatchResult(res, batch);
        if (!cancelled && typeof global.azuLoadingUpdate === 'function') {
          global.azuLoadingUpdate(fmtProg(completed));
        }
      }
    } finally {
      if (typeof global.azuLoading === 'function') global.azuLoading(false);
    }
    return { cancelled: cancelled, aborted: false, completed: completed };
  };

  global.azuToggleTheme = function (explicitTheme) {
    if (global.azuTheme) {
      return (explicitTheme === 'light' || explicitTheme === 'dark')
        ? global.azuTheme.set(explicitTheme)
        : global.azuTheme.toggle();
    }
    const cur = document.documentElement.getAttribute('data-theme') || 'dark';
    const next = (explicitTheme === 'light' || explicitTheme === 'dark') ? explicitTheme : (cur === 'dark' ? 'light' : 'dark');
    document.documentElement.setAttribute('data-theme', next);
    return next;
  };


  const _KNOWN_LANG_META = {
    en: { code: 'en', label: 'English (EN)', short: 'EN' },
    'zh-Hant': { code: 'zh-Hant', label: '\u7e41\u9ad4\u4e2d\u6587', short: '\u7e41' },
    ja: { code: 'ja', label: '\u65e5\u672c\u8a9e (JA)', short: 'JA' }
  };

  function _resolveLangMeta(c) {
    if (_KNOWN_LANG_META[c]) return _KNOWN_LANG_META[c];
    let nativeName = '';
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
        nativeName = new Intl.DisplayNames([c], { type: 'language' }).of(c) || '';
      }
    } catch (_) {}
    const short = c.slice(0, 2).toUpperCase();
    const label = nativeName && nativeName.toLowerCase() !== c.toLowerCase()
      ? (nativeName + ' (' + short + ')')
      : c.toUpperCase();
    return { code: c, label, short };
  }

  global.azuGetAvailableLangs = function () {
    const packs = global.AZU_I18N_PACKS || {};
    const out = [_KNOWN_LANG_META.en, _KNOWN_LANG_META['zh-Hant']];
    const seen = new Set(['en', 'zh-Hant', 'zh', 'zh-tw']);
    const keys = Object.keys(packs);
    const extras = [];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const val = packs[k];
      if (!val || typeof val !== 'object' || Array.isArray(val) || !Object.keys(val).length) continue;
      let code = '';
      if (k.startsWith('shared_ui_')) code = k.slice(10);
      else if (k.startsWith('en_to_')) code = k.slice(6);
      else if (k.startsWith('zh_to_') && !k.endsWith('_patterns')) code = k.slice(6);
      if (!code || seen.has(code) || seen.has(code.toLowerCase())) continue;
      seen.add(code);
      seen.add(code.toLowerCase());
      extras.push(code);
    }
    extras.sort((a, b) => (a === 'ja' ? -1 : b === 'ja' ? 1 : a.localeCompare(b)));
    for (let i = 0; i < extras.length; i++) {
      const c = extras[i];
      const meta = _resolveLangMeta(c);
      out.push(meta);
    }
    return out;
  };

  global.azuPopulateLangSelect = function (sel, opts) {
    if (!sel || sel.tagName !== 'SELECT') return;
    const zhVal = (opts && opts.zhValue) ? String(opts.zhValue) : 'zh-Hant';
    const langs = global.azuGetAvailableLangs();
    const prev = sel.value;
    sel.innerHTML = '';
    for (let i = 0; i < langs.length; i++) {
      const opt = document.createElement('option');
      opt.value = langs[i].code === 'zh-Hant' ? zhVal : langs[i].code;
      opt.textContent = langs[i].label;
      opt.setAttribute('translate', 'no');
      sel.appendChild(opt);
    }
    if (prev && Array.from(sel.options).some((o) => o.value === prev)) sel.value = prev;
  };

  function _normLang(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (!s || s === 'en' || s.startsWith('en-')) return 'en';
    if (s === 'zh' || s === 'zh-tw' || s === 'zh-hant' || s === 'zh-hk') return 'zh-Hant';
    const avail = global.azuGetAvailableLangs();
    for (let i = 0; i < avail.length; i++) {
      if (avail[i].code.toLowerCase() === s) return avail[i].code;
    }
    if (s.startsWith('zh-')) return 'zh-Hant';
    return 'en';
  }

  global.azuGetLang = function () {
    const policyMode = global.AZU_I18N_PACKS && global.AZU_I18N_PACKS.policy && global.AZU_I18N_PACKS.policy.default_display;
    if (policyMode && policyMode !== 'auto') return _normLang(policyMode);
    try {
      const saved = localStorage.getItem('azu_ui_lang') || localStorage.getItem('azu_wizard_lang');
      if (saved) return _normLang(saved);
    } catch (_) {}
    return 'en';
  };

  function _syncUiStrings(lang) {
    const packs = global.AZU_I18N_PACKS || {};
    if (lang === 'zh-Hant' && packs.shared_ui_zh) {
      global.AZU_UI_STRINGS = packs.shared_ui_zh;
    } else if (lang && lang !== 'en' && packs['shared_ui_' + lang]) {
      global.AZU_UI_STRINGS = packs['shared_ui_' + lang];
    } else {
      global.AZU_UI_STRINGS = null;
    }
  }

  const _CJK_OR_FULL_RE = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/;
  let patternSource;
  let allPatterns;
  let generalPatterns;
  let phraseCachePacks;
  let phraseCache = new Map();
  function getPatterns(raw) {
    if (raw !== patternSource || !allPatterns) {
      patternSource = raw;
      allPatterns = [];
      generalPatterns = [];
      phraseCache.clear();
      for (const [source, replacement, choice] of raw || []) {
        if (!replacement && choice !== 'zh') continue;
        try {
          const entry = [new RegExp(source), replacement, choice];
          allPatterns.push(entry);
          if (!_CJK_OR_FULL_RE.test(source)) generalPatterns.push(entry);
        } catch (_) {}
      }
    }
    return { allPatterns, generalPatterns };
  }

  function resolvePhrase(text, packs) {
    const map = packs.zh_to_en || {};
    const choices = packs.display_defaults?.phrases || {};
    if (packs !== phraseCachePacks) {
      phraseCachePacks = packs;
      phraseCache.clear();
    }
    const cached = phraseCache.get(text);
    if (cached) return cached;

    const choiceOf = key => Object.hasOwn(choices, key) ? choices[key] : null;
    const has = key => Object.hasOwn(map, key) && (map[key] || choiceOf(key) === 'zh');
    const exact = key => choiceOf(key) === 'zh' || !has(key) ? key : map[key];
    const remember = (res) => {
      if (phraseCache.size >= 2000) phraseCache.clear();
      phraseCache.set(text, res);
      return res;
    };
    if (has(text)) return remember({kind: 'exact', text: exact(text), choice: choiceOf(text)});
    const numbered = text.match(/^(\[\d+\]\s+)(.+)$/);
    if (numbered && has(numbered[2])) {
      return remember({kind: 'prefix', text: numbered[1] + exact(numbered[2]), choice: choiceOf(numbered[2])});
    }
    const buckets = getPatterns(packs.zh_to_en_patterns);
    const scanList = _CJK_OR_FULL_RE.test(text) ? buckets.allPatterns : buckets.generalPatterns;
    for (const [pattern, replacement, choice] of scanList) {
      if (!pattern.test(text)) continue;
      let output = text;
      if (choice !== 'zh') {
        // $n preserves data. $(n) translates a captured UI label.
        output = !/\$\(\d+\)/.test(replacement) ? text.replace(pattern, replacement)
          : text.replace(pattern, (...match) =>
            replacement.replace(/\$\((\d+)\)|\$(\d+)/g, (_, label, raw) =>
              label ? exact(match[Number(label)] || '') : (match[Number(raw)] || '')));
      }
      return remember({kind: 'regex', text: output, choice});
    }
    return remember({kind: 'unmatched', text});
  }
  global.azuResolvePhrase = resolvePhrase;
  global.azuTranslatePhrase = (text, packs) => resolvePhrase(text, packs).text;

  // Wizard and Embed Studio also offer Japanese. Look up complete messages,
  // including their named fields, before putting repository data back in.
  global.azuRegisterPageMessages = function (rows) {
    const exact = new Map();
    const templates = [];
    for (const row of rows) {
      for (const source of new Set(row.slice(0, 2))) {
        if (!/\{\d+\}/.test(source)) { exact.set(source, row); continue; }
        const fields = [];
        const parts = source.split(/(\{\d+\})/).map(part => {
          if (/^\{\d+\}$/.test(part)) { fields.push(part); return '(.*?)'; }
          return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        });
        templates.push({pattern: new RegExp('^' + parts.join('') + '$'), fields, row, spec: source.replace(/\{\d+\}/g, '').length});
      }
    }
    templates.sort((a, b) => (b.spec - a.spec) || (b.fields.length - a.fields.length));
    global.azuPagePhrase = function (phrase, lang) {
      const index = lang === 'zh-Hant' ? 0 : lang === 'ja' ? 2 : 1;
      if (exact.has(phrase)) return exact.get(phrase)[index];
      for (const {pattern, fields, row} of templates) {
        const match = pattern.exec(phrase);
        if (match) return row[index].replace(/\{\d+\}/g, field => match[1 + fields.indexOf(field)]);
      }
    };
  };

  global.azuTranslateText = function (raw) {
    const text = String(raw == null ? '' : raw);
    const phrase = text.trim();
    if (!phrase) return text;
    const lang = global.azuGetLang();
    const packs = global.AZU_I18N_PACKS || {};
    const match = resolvePhrase(phrase, packs);
    if (match.choice) return text.replace(phrase, () => match.text);
    const shared = sharedKeys.get(phrase);
    if (shared) return text.replace(phrase, () => uiStr(shared.key, shared.fallback));
    const local = global.azuPagePhrase && global.azuPagePhrase(phrase, lang);
    const _enDict = lang === 'zh-Hant' ? packs.en_to_zh : (lang && lang !== 'en' ? packs['en_to_' + lang] : null);
    const _zhDict = (lang && lang !== 'en' && lang !== 'zh-Hant') ? packs['zh_to_' + lang] : null;
    const _lookup = (dict, key) => {
      if (!dict || !key) return null;
      if (Object.hasOwn(dict, key) && typeof dict[key] === 'string' && dict[key].trim()) return dict[key];
      const _numM = key.match(/^(\[\d+\]\s+)(.+)$/);
      if (_numM && Object.hasOwn(dict, _numM[2]) && typeof dict[_numM[2]] === 'string' && dict[_numM[2]].trim()) {
        return _numM[1] + dict[_numM[2]];
      }
      return null;
    };
    const byLang = _lookup(_zhDict, phrase) ?? _lookup(_enDict, phrase) ?? (match.text !== phrase ? _lookup(_enDict, match.text) : null);
    const result = local ?? byLang ?? (lang === 'zh-Hant' ? phrase : match.text);
    return text.replace(phrase, () => result);
  };

  const textState = new WeakMap();
  const attrState = new WeakMap();
  const attributes = ['placeholder', 'title', 'data-azu-tip', 'aria-label', 'alt', 'label'];
  const selector = attributes.map(attr => '[' + attr + ']').join(',');
  const skip = 'script,style,textarea,code,[translate="no"]';
  function updateText(node) {
    const parent = node.parentElement;
    if (!parent || parent.closest(skip) || parent.closest('[data-i18n]')) return;
    const current = node.nodeValue;
    if (!current.trim()) return;
    const last = textState.get(node);
    const source = last && last.output === current ? last.source : current;
    let output = global.azuTranslateText(source);
    if (last && last.dots) output = output.replace(/[….]+$/, '').trimEnd();
    if (current !== output) node.nodeValue = output;
    textState.set(node, {source, output, dots: last && last.dots});
  }

  global.azuSetText = function (el, raw, dots = false) {
    const source = String(raw ?? '');
    let output = global.azuTranslateText(source);
    if (dots) output = output.replace(/[….]+$/, '').trimEnd();
    el.textContent = output;
    if (el.firstChild) textState.set(el.firstChild, {source, output, dots});
  };

  function updateAttrs(el) {
    if (el.closest('script,style,code,[translate="no"]')) return;
    const state = attrState.get(el) || {};
    for (const key of attributes) {
      if (!el.hasAttribute(key)) { delete state[key]; continue; }
      const current = el.getAttribute(key);
      const last = state[key];
      const source = last && last.output === current ? last.source : current;
      const output = global.azuTranslateText(source);
      if (current !== output) el.setAttribute(key, output);
      state[key] = {source, output};
    }
    attrState.set(el, state);
  }

  function translateTree(root) {
    if (root.nodeType === Node.TEXT_NODE) { updateText(root); return; }
    if (!root.querySelectorAll) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) updateText(walker.currentNode);
    if (root.matches && root.matches(selector)) updateAttrs(root);
    root.querySelectorAll(selector).forEach(updateAttrs);
    const uiTipEls = root.querySelectorAll('[data-azu-ui-title]');
    uiTipEls.forEach(function (el) {
      const k = el.getAttribute('data-azu-ui-title');
      if (!k) return;
      const fb = el.getAttribute('data-azu-ui-title-fb') || k;
      const val = global.azuUiString(k, fb);
      if (el.hasAttribute('data-azu-tip')) el.setAttribute('data-azu-tip', val);
      else el.setAttribute('title', val);
    });
  }

  global.azuApplyI18n = function (root) {
    const lang = global.azuGetLang();
    document.documentElement.lang = lang;
    _syncUiStrings(lang);
    if (root || document.body) translateTree(root || document.body);
    if (!root && document.querySelector('title')) translateTree(document.querySelector('title'));
    return lang;
  };

  let _i18nLeftSourceLang = false;
  function _hasPackChoiceOverrides(packs) {
    if (!packs || typeof packs !== 'object') return false;
    if (packs._azuHasChoices !== undefined) return packs._azuHasChoices;
    let has = false;
    const dd = packs.display_defaults;
    if (dd && ((dd.phrases && Object.keys(dd.phrases).length) || (dd.shared && Object.keys(dd.shared).length))) {
      has = true;
    }
    if (!has && Array.isArray(packs.zh_to_en_patterns)) {
      for (const row of packs.zh_to_en_patterns) {
        if (Array.isArray(row) && row.length >= 3 && row[2]) { has = true; break; }
      }
    }
    packs._azuHasChoices = has;
    return has;
  }
  let _lastBroadcastLang = null;
  global.azuSetLang = function (lang, fromParent, _ignoreSource) {
    const norm = _normLang(lang);
    _lastBroadcastLang = norm;
    if (norm !== 'zh-Hant') _i18nLeftSourceLang = true;
    try {
      localStorage.setItem('azu_ui_lang', norm);
      localStorage.setItem('azu_wizard_lang', norm === 'zh-Hant' ? 'zh-TW' : norm);
    } catch (_) {}
    document.documentElement.lang = norm;
    _syncUiStrings(norm);
    global.azuApplyI18n();
    document.querySelectorAll('[data-lang-opt]').forEach((btn) => {
      const active = btn.getAttribute('data-lang-opt') === norm;
      btn.classList.toggle('active-lang', active);
    });
    const standaloneLbl = document.getElementById('azu-standalone-lang-lbl');
    if (standaloneLbl) {
      const _foundLang = global.azuGetAvailableLangs().find((l) => l.code === norm);
      standaloneLbl.textContent = _foundLang ? _foundLang.short : norm.slice(0, 2).toUpperCase();
    }
    try {
      global.dispatchEvent(new CustomEvent('azu:langchange', { detail: { lang: norm } }));
    } catch (_) {}
    document.querySelectorAll('iframe').forEach((f) => {
      try {
        if (f.contentWindow && f.contentWindow !== _ignoreSource) {
          f.contentWindow.postMessage({ type: 'azu-lang', lang: norm }, '*');
        }
      } catch (_) {}
    });
    if (!fromParent && global.self !== global.top) {
      try { global.parent.postMessage({ type: 'azu-lang', lang: norm }, '*'); } catch (_) {}
    }
    return norm;
  };

  function _mountStandaloneLangMenu() {
    if (global.self !== global.top) return;
    if (document.getElementById('nav-menu-dropdown')) return; // Hub has language inside Menu dropdown
    if (document.getElementById('langSelect') || document.getElementById('esLangSelect')) return;
    if (document.getElementById('azu-standalone-lang-wrap')) return;
    const style = document.createElement('style');
    style.textContent =
      '.azu-lang-float{position:fixed;right:14px;bottom:14px;z-index:9990;font-family:system-ui,sans-serif;}' +
      '.azu-lang-btn{display:inline-flex;align-items:center;gap:5px;height:30px;padding:0 10px;border-radius:999px;border:1px solid var(--border,#334155);background:var(--panel,#111827);color:var(--text,#e2e8f0);font-size:12px;font-weight:600;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.32);}' +
      '.azu-lang-btn:hover{border-color:var(--accent,#38bdf8);color:var(--accent,#38bdf8);}' +
      '.azu-lang-btn svg{width:14px;height:14px;}' +
      '.azu-lang-pop{position:absolute;right:0;bottom:36px;min-width:130px;display:none;flex-direction:column;gap:2px;padding:5px;border-radius:9px;border:1px solid var(--border,#334155);background:var(--panel,#111827);box-shadow:0 10px 26px rgba(0,0,0,.45);}' +
      '.azu-lang-float.open .azu-lang-pop{display:flex;}' +
      '.azu-lang-opt{display:flex;align-items:center;justify-content:space-between;padding:6px 9px;border:0;border-radius:6px;background:transparent;color:var(--text,#e2e8f0);font-size:12px;cursor:pointer;text-align:left;}' +
      '.azu-lang-opt:hover{background:rgba(56,189,248,.14);color:var(--accent,#38bdf8);}' +
      '.azu-lang-opt .chk{opacity:0;font-weight:700;}' +
      '.azu-lang-opt.active-lang .chk{opacity:1;color:var(--accent,#38bdf8);}';
    document.head.appendChild(style);
    const wrap = document.createElement('div');
    wrap.id = 'azu-standalone-lang-wrap';
    wrap.className = 'azu-lang-float';
    const cur = global.azuGetLang();
    const langs = global.azuGetAvailableLangs();
    const curMeta = langs.find((l) => l.code === cur) || langs[0];
    const optsHtml = langs.map((l) =>
      '<button type="button" class="azu-lang-opt' + (cur === l.code ? ' active-lang' : '') + '" data-lang-opt="' + l.code + '"><span translate="no">' + l.label + '</span><span class="chk" data-svg="check"></span></button>'
    ).join('');
    wrap.innerHTML =
      '<div class="azu-lang-pop" role="menu">' + optsHtml + '</div>' +
      '<button type="button" class="azu-lang-btn" id="azu-standalone-lang-btn" title="Language"><span data-svg="globe"></span><span id="azu-standalone-lang-lbl" translate="no">' + (curMeta ? curMeta.short : 'EN') + '</span></button>';
    document.body.appendChild(wrap);
    hydrateSvgs(wrap);
    wrap.querySelector('#azu-standalone-lang-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      wrap.classList.toggle('open');
    });
    wrap.querySelectorAll('[data-lang-opt]').forEach((b) => {
      b.addEventListener('click', () => {
        global.azuSetLang(b.getAttribute('data-lang-opt'));
        wrap.classList.remove('open');
      });
    });
    document.addEventListener('click', (e) => {
      if (!wrap.contains(e.target)) wrap.classList.remove('open');
    });
  }

  function _bindLangBridge() {
    global.addEventListener('message', function (e) {
      if (e && e.data && e.data.type === 'azu-lang' && e.data.lang) {
        const next = _normLang(e.data.lang);
        if (next === _lastBroadcastLang) return;
        const isFromParent = e.source === global.parent;
        global.azuSetLang(next, isFromParent, e.source);
      }
    });
    _syncUiStrings(global.azuGetLang());
    global.azuApplyI18n();
    _mountStandaloneLangMenu();
    if (global.azuGetLang() !== 'zh-Hant') _i18nLeftSourceLang = true;
    if (typeof MutationObserver === 'function' && document.body) {
      const obs = new MutationObserver(records => {
        if (!_i18nLeftSourceLang && global.azuGetLang() === 'zh-Hant' && !global.azuPagePhrase && !_hasPackChoiceOverrides(global.AZU_I18N_PACKS)) {
          return;
        }
        for (const record of records) {
          if (record.type === 'attributes') updateAttrs(record.target);
          else if (record.type === 'characterData') updateText(record.target);
          else record.addedNodes.forEach(translateTree);
        }
      });
      obs.observe(document.body, { childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: attributes });
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    const opts = _sharedOpts();
    if (opts.autoHydrateSvgs !== false) hydrateSvgs(document);
    if (opts.i18nDom !== false) _bindLangBridge();
    if (opts.guideModal !== false) bindGuideModal();
    if (opts.heartbeat !== false) bindAutoCloseHeartbeat();
    if (opts.hubIframeBridge !== false) bindHubIframeBridge();
  });

  // Universal drag-to-resize splitter helper with localStorage persistence
  global.azuBindSplitter = function (opts) {
    if (!opts || !opts.handle || !opts.target || !opts.cssVar) return;
    var handle = opts.handle;
    var target = opts.target;
    var cssVar = opts.cssVar;
    var side = opts.side || "left"; // "left" = width grows right; "right" = width grows left
    var minW = Number(opts.min || 220);
    var maxW = Number(opts.max || 900);
    var defaultVal = opts.defaultValue || "";
    var storageKey = opts.storageKey || "";

    function clamp(v) { return Math.max(minW, Math.min(maxW, Math.round(v))); }
    function applyPx(px) {
      target.style.setProperty(cssVar, clamp(px) + "px");
      if (storageKey) { try { localStorage.setItem(storageKey, String(clamp(px))); } catch (e) {} }
    }
    if (storageKey) {
      try {
        var saved = Number(localStorage.getItem(storageKey));
        if (saved >= minW && saved <= maxW) target.style.setProperty(cssVar, saved + "px");
      } catch (e) {}
    }

    handle.addEventListener("dblclick", function () {
      if (defaultVal) target.style.setProperty(cssVar, defaultVal);
      else target.style.removeProperty(cssVar);
      if (storageKey) { try { localStorage.removeItem(storageKey); } catch (e) {} }
    });

    handle.addEventListener("mousedown", function (e) {
      if (e.button !== 0) return;
      e.preventDefault();
      var startX = e.clientX;
      var rect = opts.measureEl ? opts.measureEl.getBoundingClientRect() : null;
      var startW = rect ? rect.width : (minW + 120);
      handle.classList.add("dragging");
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      var iframes = document.querySelectorAll("iframe");
      iframes.forEach(function (f) { f.style.pointerEvents = "none"; });

      function onMove(ev) {
        var dx = ev.clientX - startX;
        var next = side === "right" ? (startW - dx) : (startW + dx);
        applyPx(next);
      }
      function onUp() {
        handle.classList.remove("dragging");
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        iframes.forEach(function (f) { f.style.pointerEvents = ""; });
        global.removeEventListener("mousemove", onMove);
        global.removeEventListener("mouseup", onUp);
      }
      global.addEventListener("mousemove", onMove);
      global.addEventListener("mouseup", onUp);
    });
  };


  // Universal Discord Release Embed card renderer (shared by Studio & Embed Studio)
  function _dcInlineMd(line) {
    if (typeof global.azuRenderDiscordInline === "function") {
      return global.azuRenderDiscordInline(line, {
        codeStyle: "background:rgba(0,0,0,.35);padding:1px 4px;border-radius:3px;font-size:12px;",
        linkStyle: "color:#00a8fc;text-decoration:none;",
      });
    }
    return escHtml(line);
  }
  function _dcDescHtml(desc) {
    if (typeof global.azuRenderDiscordMd === "function") {
      return global.azuRenderDiscordMd(desc, { mode: "inline" });
    }
    return escHtml(desc);
  }
  function _isSafeHttpUrl(u) {
    return /^https?:\/\//i.test(String(u || '').trim());
  }
  function _formatEmbedColorHex(colorVal) {
    var hasColor = colorVal !== undefined && colorVal !== null && colorVal !== '';
    var num = hasColor ? Number(colorVal) : 0x44D4BE;
    if (!Number.isFinite(num)) num = 0x44D4BE;
    return "#" + (num & 0xFFFFFF).toString(16).padStart(6, "0").toUpperCase();
  }
  function _bindAvatarErrorFallback(rootEl) {
    if (!rootEl || !rootEl.querySelectorAll) return;
    rootEl.querySelectorAll('img.azu-dc-av-img').forEach(function (img) {
      img.addEventListener('error', function () {
        img.style.display = 'none';
        var fb = img.nextElementSibling;
        if (fb && fb.classList.contains('azu-dc-av-fb')) fb.style.display = 'inline-flex';
      });
    });
  }
  global.azuFillDiscordEmbedEls = function (els, payload, opts) {
    if (!els || !payload || !payload.embeds || !payload.embeds[0]) return;
    var emb = payload.embeds[0];
    var cfg = opts || {};
    var renderInlineFn = typeof cfg.renderInline === 'function' ? cfg.renderInline : _dcInlineMd;
    var renderDescFn = typeof cfg.renderDesc === 'function' ? cfg.renderDesc : _dcDescHtml;
    var hex = cfg.colorHex || _formatEmbedColorHex(emb.color);
    if (els.borderEl) els.borderEl.style.borderLeftColor = hex;
    if (els.mentionEl) {
      if (payload.content) {
        els.mentionEl.style.display = 'inline-block';
        els.mentionEl.textContent = '@Role (' + payload.content + ')';
      } else {
        els.mentionEl.style.display = 'none';
      }
    }
    if (els.authorEl) {
      var au = emb.author || {};
      if (au.name) {
        els.authorEl.style.display = 'flex';
        var avSize = Number(cfg.avatarSize || 18);
        var initChar = escHtml(String(au.name).slice(0, 1).toUpperCase());
        var iconClass = cfg.authorIconClass ? (' class="' + escHtml(cfg.authorIconClass) + ' azu-dc-av-fb"') : ' class="azu-dc-av-fb"';
        var fbBaseStyle = cfg.authorIconClass
          ? ''
          : 'width:' + avSize + 'px;height:' + avSize + 'px;border-radius:50%;background:#3f4147;color:#f2f3f5;font-size:10px;font-weight:700;align-items:center;justify-content:center;flex:0 0 auto;';
        var hasSafeIcon = _isSafeHttpUrl(au.icon_url);
        var avHtml = hasSafeIcon
          ? '<img class="azu-dc-av-img" src="' + escHtml(String(au.icon_url).trim()) + '" alt="" referrerpolicy="no-referrer" style="width:' + avSize + 'px;height:' + avSize + 'px;border-radius:50%;object-fit:cover;flex:0 0 auto;" />' +
            '<span' + iconClass + ' style="display:none;' + fbBaseStyle + '">' + initChar + '</span>'
          : '<span' + iconClass + ' style="display:inline-flex;' + fbBaseStyle + '">' + initChar + '</span>';
        els.authorEl.innerHTML = avHtml + '<span>' + escHtml(au.name) + '</span>';
        _bindAvatarErrorFallback(els.authorEl);
      } else {
        els.authorEl.style.display = 'none';
        els.authorEl.innerHTML = '';
      }
    }
    if (els.titleEl) {
      if (emb.title) {
        els.titleEl.style.display = 'block';
        els.titleEl.textContent = emb.title;
      } else {
        els.titleEl.style.display = 'none';
      }
    }
    if (els.descEl) els.descEl.innerHTML = renderDescFn(emb.description || '');
    if (els.fieldsEl) {
      if (Array.isArray(emb.fields) && emb.fields.length) {
        els.fieldsEl.style.display = 'grid';
        els.fieldsEl.innerHTML = emb.fields.map(function (fld) {
          var isInline = Boolean(fld && fld.inline);
          var fn = renderInlineFn(String((fld && fld.name) || ''));
          var fv = renderDescFn(String((fld && fld.value) || ''));
          return '<div class="dc-field' + (isInline ? ' inline' : '') + '"><div class="dc-field-name">' + fn + '</div><div class="dc-field-val">' + fv + '</div></div>';
        }).join('');
      } else {
        els.fieldsEl.style.display = 'none';
        els.fieldsEl.innerHTML = '';
      }
    }
    if (els.thumbEl) {
      var thumbUrl = (emb.thumbnail && _isSafeHttpUrl(emb.thumbnail.url)) ? String(emb.thumbnail.url).trim() : '';
      if (thumbUrl) {
        els.thumbEl.src = thumbUrl;
        els.thumbEl.referrerPolicy = 'no-referrer';
        els.thumbEl.style.display = 'block';
      } else {
        els.thumbEl.style.display = 'none';
        els.thumbEl.removeAttribute('src');
      }
    }
    if (els.bannerEl) {
      var bannerUrl = (emb.image && _isSafeHttpUrl(emb.image.url)) ? String(emb.image.url).trim() : '';
      if (bannerUrl) {
        els.bannerEl.style.display = 'block';
        els.bannerEl.innerHTML = '';
        var bImg = document.createElement('img');
        bImg.src = bannerUrl;
        bImg.alt = 'Banner';
        bImg.referrerPolicy = 'no-referrer';
        bImg.addEventListener('error', function () {
          if (cfg.bannerFallbackText) {
            els.bannerEl.innerHTML = '<div class="dc-banner-placeholder">' + escHtml(cfg.bannerFallbackText) + '</div>';
          } else {
            bImg.style.display = 'none';
          }
        });
        els.bannerEl.appendChild(bImg);
      } else {
        els.bannerEl.style.display = 'none';
        els.bannerEl.innerHTML = '';
      }
    }
    if (els.footerEl) {
      var fp = [];
      if (emb.footer && emb.footer.text) fp.push(emb.footer.text);
      if (emb.timestamp) fp.push(cfg.timestampLabel || 'Today at 10:13 AM');
      els.footerEl.textContent = fp.join(cfg.footerSep || ' • ');
      if (cfg.hideEmptyFooter) els.footerEl.style.display = fp.length ? 'block' : 'none';
    }
  };
  global.azuRenderDiscordEmbed = function (containerEl, payload) {
    if (!containerEl || !payload || !payload.embeds || !payload.embeds[0]) return;
    var emb = payload.embeds[0];
    var hex = _formatEmbedColorHex(emb.color);
    var authorHtml = "";
    if (emb.author && emb.author.name) {
      var initChar = escHtml(emb.author.name.slice(0, 1).toUpperCase());
      var fallbackBadge = '<span class="azu-dc-av-fb" style="width:18px;height:18px;border-radius:50%;background:#3f4147;color:#f2f3f5;font-size:10px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;">' + initChar + '</span>';
      var av = _isSafeHttpUrl(emb.author.icon_url)
        ? '<img class="azu-dc-av-img" src="' + escHtml(String(emb.author.icon_url).trim()) + '" alt="" referrerpolicy="no-referrer" style="width:18px;height:18px;border-radius:50%;object-fit:cover;flex:0 0 auto;" /><span class="azu-dc-av-fb" style="display:none;width:18px;height:18px;border-radius:50%;background:#3f4147;color:#f2f3f5;font-size:10px;font-weight:700;align-items:center;justify-content:center;flex:0 0 auto;">' + initChar + '</span>'
        : fallbackBadge;
      authorHtml = '<div style="display:flex;align-items:center;gap:6px;margin-bottom:5px;font-size:12px;font-weight:600;color:#f2f3f5;">' + av + '<span>' + escHtml(emb.author.name) + '</span></div>';
    }
    var thumbHtml = (emb.thumbnail && _isSafeHttpUrl(emb.thumbnail.url))
      ? '<img class="azu-dc-media" src="' + escHtml(String(emb.thumbnail.url).trim()) + '" alt="" referrerpolicy="no-referrer" style="width:56px;height:56px;border-radius:6px;object-fit:cover;flex:0 0 auto;margin-left:12px;" />'
      : "";
    var fieldsHtml = "";
    if (Array.isArray(emb.fields) && emb.fields.length) {
      fieldsHtml = '<div style="display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:8px;margin-top:8px;">' +
        emb.fields.map(function (fld) {
          var span = fld && fld.inline ? 4 : 12;
          var fn = _dcInlineMd(String((fld && fld.name) || ""));
          var fv = _dcDescHtml(String((fld && fld.value) || ""));
          return '<div style="grid-column:span ' + span + ';min-width:0;">' +
            '<div style="font-size:12.5px;font-weight:700;color:#f2f3f5;margin-bottom:2px;line-height:1.3;word-break:break-word;">' + fn + '</div>' +
            '<div style="font-size:12.5px;color:#dbdee1;line-height:1.4;word-break:break-word;">' + fv + '</div>' +
          '</div>';
        }).join("") +
      '</div>';
    }
    var bannerHtml = (emb.image && _isSafeHttpUrl(emb.image.url))
      ? '<img class="azu-dc-media" src="' + escHtml(String(emb.image.url).trim()) + '" alt="" referrerpolicy="no-referrer" style="width:100%;max-height:160px;object-fit:cover;border-radius:6px;margin-top:8px;display:block;" />'
      : "";
    var footerParts = [];
    if (emb.footer && emb.footer.text) footerParts.push(escHtml(emb.footer.text));
    if (emb.timestamp) footerParts.push("Today");
    var footerHtml = footerParts.length
      ? '<div style="margin-top:8px;font-size:11px;color:#949ba4;">' + footerParts.join(" · ") + '</div>'
      : "";
    var mentionHtml = payload.content
      ? '<div style="margin-bottom:4px;"><span style="background:rgba(88,101,242,.3);color:#c9cdfb;padding:1px 5px;border-radius:4px;font-size:12px;font-weight:600;">@Release</span></div>'
      : "";
    containerEl.innerHTML =
      '<div style="background:#313338;border-radius:10px;padding:10px 12px;font-family:system-ui,-apple-system,sans-serif;color:#dbdee1;">' +
        '<div style="display:flex;gap:10px;align-items:flex-start;">' +
          '<div style="width:32px;height:32px;border-radius:50%;background:#38bdf8;color:#0b1220;font-weight:800;font-size:14px;display:flex;align-items:center;justify-content:center;flex:0 0 auto;">A</div>' +
          '<div style="flex:1;min-width:0;">' +
            '<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;">' +
              '<span style="font-size:13.5px;font-weight:600;color:#f2f3f5;">Release Bot</span>' +
              '<span style="background:#5865f2;color:#fff;font-size:9.5px;font-weight:700;padding:1px 5px;border-radius:3px;">APP</span>' +
            '</div>' +
            mentionHtml +
            '<div style="background:#2b2d31;border-left:4px solid ' + hex + ';border-radius:4px;padding:10px 12px;max-width:520px;">' +
              '<div style="display:flex;align-items:flex-start;justify-content:space-between;">' +
                '<div style="flex:1;min-width:0;">' + authorHtml + _dcDescHtml(emb.description) + fieldsHtml + '</div>' +
                thumbHtml +
              '</div>' +
              bannerHtml +
              footerHtml +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    _bindAvatarErrorFallback(containerEl);
    containerEl.querySelectorAll('img.azu-dc-media').forEach(function (img) {
      img.addEventListener('error', function () { img.style.display = 'none'; });
    });
  };

  // === Universal Theme & CSS Token API (window.azuTheme) ===
  var OVERRIDE_KEY = 'azu_theme_overrides';
  var _appliedKeys = {};
  function _curMode() {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  }
  function _normMode(mode) {
    return mode === 'light' ? 'light' : (mode === 'dark' ? 'dark' : _curMode());
  }
  function _isPlainObj(v) {
    return Boolean(v && typeof v === 'object' && !Array.isArray(v));
  }
  function _cleanTokenMap(map) {
    var out = {};
    if (!_isPlainObj(map)) return out;
    Object.keys(map).forEach(function (k) {
      if (k.indexOf('--') === 0 && typeof map[k] === 'string' && map[k].trim()) {
        out[k] = map[k].trim();
      }
    });
    return out;
  }
  function _readStore() {
    try {
      var raw = JSON.parse(localStorage.getItem(OVERRIDE_KEY) || '{}');
      if (!_isPlainObj(raw)) return { dark: {}, light: {} };
      if (_isPlainObj(raw.dark) || _isPlainObj(raw.light)) {
        return { dark: _cleanTokenMap(raw.dark), light: _cleanTokenMap(raw.light) };
      }
      // Migrate legacy flat token map into current active mode
      var legacy = _cleanTokenMap(raw);
      var migrated = { dark: {}, light: {} };
      if (Object.keys(legacy).length) migrated[_curMode()] = legacy;
      return migrated;
    } catch (e) { return { dark: {}, light: {} }; }
  }
  function _writeStore(store) {
    try {
      var hasDark = Object.keys(store.dark || {}).length > 0;
      var hasLight = Object.keys(store.light || {}).length > 0;
      if (!hasDark && !hasLight) localStorage.removeItem(OVERRIDE_KEY);
      else localStorage.setItem(OVERRIDE_KEY, JSON.stringify({ dark: store.dark || {}, light: store.light || {} }));
    } catch (e) {}
  }
  function _readOverrides(mode) {
    var st = _readStore();
    return Object.assign({}, st[_normMode(mode)] || {});
  }
  function _clearOverridesFromDom(extraKeys) {
    var root = document.documentElement;
    var keys = Object.keys(_appliedKeys);
    if (Array.isArray(extraKeys)) keys = keys.concat(extraKeys);
    keys.forEach(function (k) {
      if (typeof k === 'string' && k.indexOf('--') === 0) {
        root.style.removeProperty(k);
        delete _appliedKeys[k];
      }
    });
  }
  function _applyOverrides(map, replace) {
    if (replace) _clearOverridesFromDom();
    var root = document.documentElement;
    var clean = _cleanTokenMap(map);
    Object.keys(clean).forEach(function (k) {
      root.style.setProperty(k, clean[k]);
      _appliedKeys[k] = true;
    });
  }
  function _broadcast(msg) {
    try {
      document.querySelectorAll('iframe').forEach(function (fr) {
        if (fr.contentWindow) fr.contentWindow.postMessage(msg, '*');
      });
    } catch (e) {}
  }
  (function _bootSavedTheme() {
    if (_sharedOpts().themeInit === false) return;
    try {
      var curAttr = document.documentElement.getAttribute('data-theme');
      if (curAttr !== 'light' && curAttr !== 'dark') {
        var qTheme = (typeof URLSearchParams === 'function' && global.location)
          ? new URLSearchParams(global.location.search || '').get('theme')
          : '';
        var savedTheme = (qTheme === 'light' || qTheme === 'dark')
          ? qTheme
          : (localStorage.getItem('azu-theme') || localStorage.getItem('azu-tool-theme') || localStorage.getItem('azu_theme') || '');
        if (savedTheme === 'light' || savedTheme === 'dark') {
          document.documentElement.setAttribute('data-theme', savedTheme);
        }
      }
    } catch (e) {}
  })();
  _applyOverrides(_readOverrides(), true);
  global.addEventListener('message', function (e) {
    if (!e.data) return;
    if ((e.data.type === 'azu-theme' || e.data.type === 'azu-tool-theme') && e.data.theme) {
      var nextMode = e.data.theme === 'light' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', nextMode);
      _applyOverrides(_isPlainObj(e.data.overrides) ? e.data.overrides : _readOverrides(nextMode), true);
    } else if (e.data.type === 'azu-theme-overrides' && _isPlainObj(e.data.overrides)) {
      if (!e.data.theme || e.data.theme === _curMode()) {
        _applyOverrides(e.data.overrides, Boolean(e.data.replace));
      }
    } else if (e.data.type === 'azu-theme-overrides-reset') {
      if (!e.data.theme || e.data.theme === _curMode()) {
        _clearOverridesFromDom(e.data.keys);
      }
    }
  });
  global.azuTheme = {
    get: _curMode,
    set: function (mode, broadcast) {
      var next = mode === 'light' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try {
        localStorage.setItem('azu-theme', next);
        localStorage.setItem('azu-tool-theme', next);
      } catch (e) {}
      var nextOv = _readOverrides(next);
      _applyOverrides(nextOv, true);
      if (broadcast !== false) {
        _broadcast({ type: 'azu-theme', theme: next, overrides: nextOv });
        _broadcast({ type: 'azu-tool-theme', theme: next, overrides: nextOv });
      }
      return next;
    },
    toggle: function () {
      return global.azuTheme.set(_curMode() === 'light' ? 'dark' : 'light');
    },
    getToken: function (name) {
      var key = name.indexOf('--') === 0 ? name : ('--' + name);
      return getComputedStyle(document.documentElement).getPropertyValue(key).trim();
    },
    getOverrides: _readOverrides,
    setOverrides: function (map, mode) {
      var target = _normMode(mode);
      var store = _readStore();
      var merged = Object.assign({}, store[target] || {}, _cleanTokenMap(map));
      store[target] = merged;
      _writeStore(store);
      if (target === _curMode()) _applyOverrides(merged, true);
      _broadcast({ type: 'azu-theme-overrides', theme: target, overrides: merged, replace: true });
      return merged;
    },
    resetOverrides: function (mode) {
      var target = _normMode(mode);
      var store = _readStore();
      var prevKeys = Object.keys(store[target] || {}).concat(Object.keys(_appliedKeys));
      store[target] = {};
      _writeStore(store);
      if (target === _curMode()) _clearOverridesFromDom(prevKeys);
      _broadcast({ type: 'azu-theme-overrides-reset', theme: target, keys: prevKeys });
    },
  };

  // === Zero-Dependency IDE Markdown Syntax Highlighter + Smart Shortcuts ===
  // Text-only escape: keeps quotes literal so inline HTML-tag regex matches attributes.
  function _escHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function _highlightInline(line, extraInline) {
    var html = _escHtml(line);
    html = html.replace(/`([^`\n]+)`/g, '<span class="azu-syn-code">`$1`</span>');
    html = html.replace(/(!?\[[^\]]*\]\([^)]+\))/g, '<span class="azu-syn-link">$1</span>');
    html = html.replace(/(\*\*[^*\n]+\*\*)/g, '<span class="azu-syn-bold">$1</span>');
    html = html.replace(/(\[(?:NEW|LATEST|MAJOR|HOTFIX|BUG|WIP|FEATURE|UPDATED|PATCH|FIX|REFACTOR|ADD|REMOVE|NOTICE)\])/gi, '<span class="azu-syn-tag">$1</span>');
    html = html.replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span class="azu-syn-comment">$1</span>');
    html = html.replace(/(&lt;\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^&]*?)?\/?&gt;)/g, '<span class="azu-syn-html">$1</span>');
    if (typeof extraInline === 'function') html = extraInline(html);
    return html;
  }
  function _highlightMarkdown(text, opts, activeLineIdx) {
    var lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
    var fenceMark = '';
    var getSecCol = opts && typeof opts.getSectionColor === 'function' ? opts.getSectionColor : null;
    var extraInline = opts && typeof opts.extraInline === 'function' ? opts.extraInline : null;
    return lines.map(function (line, idx) {
      var rendered;
      var fm = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
      if (fm && !fenceMark) {
        fenceMark = fm[1];
        rendered = '<span class="azu-syn-fence">' + _escHtml(line) + '</span>';
      } else if (fm && fenceMark && fm[1][0] === fenceMark[0] && fm[1].length >= fenceMark.length && !fm[2].trim()) {
        fenceMark = '';
        rendered = '<span class="azu-syn-fence">' + _escHtml(line) + '</span>';
      } else if (fenceMark) {
        rendered = '<span class="azu-syn-fence">' + _escHtml(line) + '</span>';
      } else if (/^#\s+/.test(line)) {
        rendered = '<span class="azu-syn-h1">' + _highlightInline(line, extraInline) + '</span>';
      } else {
        var h2m = line.match(/^##\s+(.+)$/);
        var h3m = !h2m ? line.match(/^###\s+(.+)$/) : null;
        if (h2m) {
          var col = getSecCol ? getSecCol(h2m[1]) : '';
          var styleAttr = col ? (' style="color:' + escHtml(col) + ';"') : '';
          rendered = '<span class="azu-syn-h2"' + styleAttr + '>' + _highlightInline(line, extraInline) + '</span>';
        } else if (h3m) {
          var col3 = getSecCol ? getSecCol(h3m[1]) : '';
          var styleAttr3 = col3 ? (' style="color:' + escHtml(col3) + ';"') : '';
          rendered = '<span class="azu-syn-h3"' + styleAttr3 + '>' + _highlightInline(line, extraInline) + '</span>';
        } else if (/^#{4,6}\s+/.test(line)) {
          rendered = '<span class="azu-syn-h2">' + _highlightInline(line, extraInline) + '</span>';
        } else {
          var lm = line.match(/^(\s*(?:\d+\.|[-*+])\s+)(.*)$/);
          rendered = lm
            ? ('<span class="azu-syn-list">' + _escHtml(lm[1]) + '</span>' + _highlightInline(lm[2], extraInline))
            : _highlightInline(line, extraInline);
        }
      }
      return idx === activeLineIdx ? ('<span class="azu-syn-active-line">' + (rendered || ' ') + '</span>') : rendered;
    }).join('\n') + '\n';
  }

  global.azuAttachMdHighlighter = function (ta, opts) {
    if (!ta || ta._azuMdHl) return ta && ta._azuMdHl;
    opts = opts || {};
    ta.setAttribute('data-azu-no-expand', '1');
    if (ta.parentElement && ta.parentElement.classList.contains('azu-ta-wrap') && ta.parentElement.parentNode) {
      var oldWrap = ta.parentElement;
      oldWrap.parentNode.insertBefore(ta, oldWrap);
      oldWrap.remove();
    }
    var wrap = document.createElement('div');
    wrap.className = 'azu-md-hl-wrap';
    var backdrop = document.createElement('pre');
    backdrop.className = 'azu-md-hl-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    var parent = ta.parentNode;
    parent.insertBefore(wrap, ta);
    wrap.appendChild(backdrop);
    wrap.appendChild(ta);
    ta.classList.add('azu-md-hl-ta');

    function syncStyle() {
      var cs = getComputedStyle(ta);
      backdrop.style.padding = cs.padding;
      backdrop.style.fontSize = cs.fontSize;
      backdrop.style.lineHeight = cs.lineHeight;
      backdrop.style.fontFamily = cs.fontFamily;
    }
    function syncScroll() {
      backdrop.scrollTop = ta.scrollTop;
      backdrop.scrollLeft = ta.scrollLeft;
    }
    function _getActiveLineIdx() {
      if (document.activeElement !== ta) return -1;
      var pos = ta.selectionStart || 0;
      return ta.value.slice(0, pos).split('\n').length - 1;
    }
    var _lastHlVal = null, _lastHlLine = -2;
    function syncContent(force) {
      var val = ta.value;
      var lineIdx = _getActiveLineIdx();
      if (force !== true && val === _lastHlVal && lineIdx === _lastHlLine) {
        syncScroll();
        return;
      }
      _lastHlVal = val;
      _lastHlLine = lineIdx;
      backdrop.innerHTML = _highlightMarkdown(val, opts, lineIdx);
      syncScroll();
    }
    syncStyle();
    syncContent();

    ta.addEventListener('input', syncContent);
    ta.addEventListener('keyup', syncContent);
    ta.addEventListener('click', syncContent);
    ta.addEventListener('blur', syncContent);
    ta.addEventListener('scroll', syncScroll);
    function _applyMdEdit(mutator) {
      if (typeof opts.onBeforeEdit === 'function') opts.onBeforeEdit(ta);
      var changed = mutator();
      if (changed !== false) {
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        if (typeof opts.onAfterEdit === 'function') opts.onAfterEdit(ta);
      }
    }
    ta.addEventListener('keydown', function (e) {
      if (global.azuIsComposing(e)) return;
      var s = ta.selectionStart, en = ta.selectionEnd, val = ta.value;
      var mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Tab' && !mod && !e.altKey) {
        e.preventDefault();
        if (e.shiftKey) {
          var lineStart = val.lastIndexOf('\n', s - 1) + 1;
          if (val.slice(lineStart, lineStart + 2) === '  ') {
            _applyMdEdit(function () {
              ta.value = val.slice(0, lineStart) + val.slice(lineStart + 2);
              ta.selectionStart = Math.max(lineStart, s - 2);
              ta.selectionEnd = Math.max(lineStart, en - 2);
            });
          }
        } else {
          _applyMdEdit(function () {
            ta.value = val.slice(0, s) + '  ' + val.slice(en);
            ta.selectionStart = ta.selectionEnd = s + 2;
          });
        }
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !mod && !e.altKey && s === en) {
        var lStart = val.lastIndexOf('\n', s - 1) + 1;
        var curLine = val.slice(lStart, s);
        var om = curLine.match(/^(\s*)(\d+)\.\s+(.*)$/);
        var bm = !om ? curLine.match(/^(\s*[-*+]\s+)(.*)$/) : null;
        if (om || bm) {
          e.preventDefault();
          var bodyTxt = om ? om[3] : bm[2];
          _applyMdEdit(function () {
            if (!bodyTxt.trim()) {
              ta.value = val.slice(0, lStart) + val.slice(en);
              ta.selectionStart = ta.selectionEnd = lStart;
            } else {
              var nextPrefix = om ? (om[1] + (Number(om[2]) + 1) + '. ') : bm[1];
              ta.value = val.slice(0, s) + '\n' + nextPrefix + val.slice(en);
              ta.selectionStart = ta.selectionEnd = s + 1 + nextPrefix.length;
            }
          });
          return;
        }
      }
      if (mod && !e.shiftKey && !e.altKey && (e.key === 'b' || e.key === 'B')) {
        e.preventDefault();
        _applyMdEdit(function () {
          var sel = val.slice(s, en) || 'bold';
          ta.value = val.slice(0, s) + '**' + sel + '**' + val.slice(en);
          ta.selectionStart = s + 2; ta.selectionEnd = s + 2 + sel.length;
        });
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        e.stopPropagation();
        _applyMdEdit(function () {
          var ltxt = val.slice(s, en) || 'link';
          ta.value = val.slice(0, s) + '[' + ltxt + '](https://)' + val.slice(en);
          ta.selectionStart = s + ltxt.length + 3; ta.selectionEnd = s + ltxt.length + 11;
        });
        return;
      }
      if (e.key === '`' && s !== en && !mod && !e.altKey) {
        e.preventDefault();
        _applyMdEdit(function () {
          var codeSel = val.slice(s, en);
          ta.value = val.slice(0, s) + '`' + codeSel + '`' + val.slice(en);
          ta.selectionStart = s + 1; ta.selectionEnd = en + 1;
        });
      }
    });

    var api = {
      wrap: wrap,
      sync: function () { syncStyle(); syncContent(true); },
      setVisible: function (vis) { wrap.style.display = vis ? 'flex' : 'none'; if (vis) syncContent(true); },
    };
    ta._azuMdHl = api;
    return api;
  };

  // Shared interaction helpers
  if (typeof global.azuEscapeHtml !== 'function' && typeof global.azuEsc === 'function') {
    global.azuEscapeHtml = global.azuEsc;
  }

  global.azuResetCopyBtn = function azuResetCopyBtn(btnOrId, defaultText) {
    var btn = typeof btnOrId === 'string' ? document.getElementById(btnOrId) : btnOrId;
    if (!btn) return;
    clearTimeout(btn._azuCopyTimer);
    btn._azuCopyTimer = null;
    if (typeof defaultText === 'string') btn.textContent = defaultText;
  };

  global.azuCopyWithReset = async function azuCopyWithReset(btnOrId, text, opts) {
    var btn = typeof btnOrId === 'string' ? document.getElementById(btnOrId) : btnOrId;
    if (!btn) return false;
    var cfg = opts || {};
    var resetText = typeof cfg.resetText === 'string' ? cfg.resetText : (btn.dataset.azuCopyLabel || btn.textContent);
    btn.dataset.azuCopyLabel = resetText;
    clearTimeout(btn._azuCopyTimer);
    var ok = false;
    try {
      ok = Boolean(await global.azuCopyText(text));
    } catch (err) {
      ok = false;
    }
    btn.textContent = ok
      ? (cfg.copiedText || uiStr('copied', global.azuTranslateText('Copied')))
      : (cfg.failedText || uiStr('copyFailed', global.azuTranslateText('Copy failed')));
    var delay = typeof cfg.delayMs === 'number' && cfg.delayMs > 0 ? cfg.delayMs : 1600;
    btn._azuCopyTimer = setTimeout(function () {
      btn.textContent = resetText;
      btn._azuCopyTimer = null;
    }, delay);
    return ok;
  };

  // Keyboard & IME composition helpers (centralizes deprecated keyCode === 229 fallback)
  global.azuIsComposing = function azuIsComposing(e) {
    return Boolean(e && (e.isComposing || e.keyCode === 229));
  };

  global.azuIsPlainEnter = function azuIsPlainEnter(e) {
    return Boolean(e && e.key === 'Enter' && !global.azuIsComposing(e));
  };

  global.azuBindUndoRedoKeys = function azuBindUndoRedoKeys(opts) {
    var cfg = opts || {};
    var onUndo = typeof cfg.undo === 'function' ? cfg.undo : null;
    var onRedo = typeof cfg.redo === 'function' ? cfg.redo : null;
    if (!onUndo && !onRedo) return function () {};
    var target = cfg.target || document;
    var ignoreSelector = cfg.ignoreSelector !== undefined ? cfg.ignoreSelector : 'input,textarea,[contenteditable="true"]';
    var shouldIgnore = typeof cfg.shouldIgnore === 'function' ? cfg.shouldIgnore : null;
    var handler = function (e) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || global.azuIsComposing(e)) return;
      if (shouldIgnore && shouldIgnore(e)) return;
      if (ignoreSelector && e.target && typeof e.target.closest === 'function' && e.target.closest(ignoreSelector)) return;
      var k = (e.key || '').toLowerCase();
      if (k === 'z' && !e.shiftKey && onUndo) {
        e.preventDefault();
        onUndo(e);
      } else if (((k === 'y' && !e.shiftKey) || (k === 'z' && e.shiftKey)) && onRedo) {
        e.preventDefault();
        onRedo(e);
      }
    };
    target.addEventListener('keydown', handler);
    return function () { target.removeEventListener('keydown', handler); };
  };

  var _azuInputUndoMap = typeof WeakMap === 'function' ? new WeakMap() : null;
  function _azuPushInputUndo(el, maxLen) {
    if (!el || !_azuInputUndoMap) return;
    var limit = Math.max(10, Number(maxLen || 60));
    var h = _azuInputUndoMap.get(el);
    if (!h) {
      _azuInputUndoMap.set(el, { stack: [el.value], idx: 0, maxLen: limit });
      return;
    }
    if (h.stack[h.idx] === el.value) return;
    h.stack = h.stack.slice(0, h.idx + 1);
    h.stack.push(el.value);
    if (h.stack.length > h.maxLen) h.stack.shift();
    h.idx = h.stack.length - 1;
  }

  global.azuResetInputUndo = function azuResetInputUndo(el, maxLen) {
    if (!el || !_azuInputUndoMap) return;
    _azuInputUndoMap.set(el, { stack: [el.value], idx: 0, maxLen: Math.max(10, Number(maxLen || 60)) });
  };

  global.azuSetInputValWithUndo = function azuSetInputValWithUndo(el, nextVal) {
    if (!el) return;
    _azuPushInputUndo(el);
    el.value = nextVal;
    _azuPushInputUndo(el);
  };

  global.azuBindInputUndo = function azuBindInputUndo(el, onApply, opts) {
    if (!el) return function () {};
    var cfg = opts || {};
    var maxLen = Math.max(10, Number(cfg.maxLen || 60));
    var apply = typeof onApply === 'function' ? onApply : function () {};
    global.azuResetInputUndo(el, maxLen);
    var onInput = function () {
      _azuPushInputUndo(el, maxLen);
      apply();
    };
    var onKeydown = function (e) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || global.azuIsComposing(e)) return;
      var k = String(e.key || '').toLowerCase();
      var isUndo = k === 'z' && !e.shiftKey;
      var isRedo = (k === 'z' && e.shiftKey) || (k === 'y' && !e.shiftKey);
      if (!isUndo && !isRedo) return;
      var h = _azuInputUndoMap ? _azuInputUndoMap.get(el) : null;
      if (!h) return;
      e.preventDefault();
      if (isUndo && h.idx > 0) {
        h.idx -= 1;
        el.value = h.stack[h.idx];
        apply();
      } else if (isRedo && h.idx < h.stack.length - 1) {
        h.idx += 1;
        el.value = h.stack[h.idx];
        apply();
      }
    };
    el.addEventListener('input', onInput);
    el.addEventListener('keydown', onKeydown);
    return function () {
      el.removeEventListener('input', onInput);
      el.removeEventListener('keydown', onKeydown);
    };
  };

  global.azuNextRovingIndex = function azuNextRovingIndex(len, curIdx, key, wrap) {
    var n = Number(len) || 0;
    if (n <= 0) return -1;
    var cur = typeof curIdx === 'number' && curIdx >= 0 && curIdx < n ? curIdx : 0;
    var doWrap = wrap !== false;
    if (key === 'Home') return 0;
    if (key === 'End') return n - 1;
    var delta = 0;
    if (key === 'ArrowRight' || key === 'ArrowDown') delta = 1;
    else if (key === 'ArrowLeft' || key === 'ArrowUp') delta = -1;
    else return -1;
    return doWrap ? ((cur + delta + n) % n) : Math.max(0, Math.min(n - 1, cur + delta));
  };


  // Standardized UI Component Helpers (path norm, auto-resize textarea, collapse persistence, searchable grouped picker)
  global.azuNormPath = function azuNormPath(p) {
    return String(p || '').replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase();
  };

  global.azuAutoResizeTextarea = function azuAutoResizeTextarea(el, opts) {
    if (!el) return;
    var cfg = opts || {};
    var minPx = typeof cfg.minPx === 'number' ? cfg.minPx : 28;
    var maxPx = typeof cfg.maxPx === 'number' ? cfg.maxPx : 220;
    var pad = typeof cfg.pad === 'number' ? cfg.pad : 2;
    el.style.height = 'auto';
    var sh = el.scrollHeight || minPx;
    el.style.height = Math.max(minPx, Math.min(sh + pad, maxPx)) + 'px';
  };

  global.azuBindExpandToggle = function azuBindExpandToggle(opts) {
    var cfg = opts || {};
    var btn = typeof cfg.btn === 'string' ? document.getElementById(cfg.btn) : cfg.btn;
    var target = typeof cfg.target === 'string' ? document.getElementById(cfg.target) : cfg.target;
    if (!btn || !target) return null;
    var cls = cfg.className || 'expanded';
    var labelExpand = cfg.labelExpand || 'Expand';
    var labelCollapse = cfg.labelCollapse || 'Collapse';
    function sync() {
      var exp = target.classList.contains(cls);
      if (typeof cfg.getLabel === 'function') {
        btn.textContent = cfg.getLabel(exp);
      } else {
        global.azuSetText(btn, exp ? labelCollapse : labelExpand);
      }
      btn.classList.toggle('active', exp);
      btn.setAttribute('aria-expanded', exp ? 'true' : 'false');
      if (typeof cfg.onChange === 'function') cfg.onChange(exp);
    }
    btn.addEventListener('click', function (e) {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      var wasClosed = typeof cfg.ensureOpen === 'function' ? Boolean(cfg.ensureOpen()) : false;
      if (wasClosed) target.classList.add(cls);
      else target.classList.toggle(cls);
      sync();
    });
    sync();
    global.addEventListener('azu:langchange', sync);
    return {
      sync: sync,
      setExpanded: function (flag) { target.classList.toggle(cls, Boolean(flag)); sync(); },
      isExpanded: function () { return target.classList.contains(cls); },
    };
  };

  global.azuBindCollapse = function azuBindCollapse(opts) {
    var cfg = opts || {};
    var target = cfg.target;
    var cls = cfg.className || 'collapsed';
    if (!target) return null;
    var storageKey = cfg.storageKey || '';
    var toggleBtn = cfg.toggleBtn || null;
    var collapseBtn = cfg.collapseBtn || null;
    var expandBtn = cfg.expandBtn || null;
    var labelOpen = cfg.labelOpen || 'Collapse';
    var labelClosed = cfg.labelClosed || 'Expand';

    function sync() {
      var closed = target.classList.contains(cls);
      if (toggleBtn) {
        if (typeof cfg.getLabel === 'function') {
          toggleBtn.textContent = cfg.getLabel(closed);
        } else {
          global.azuSetText(toggleBtn, closed ? labelClosed : labelOpen);
        }
        toggleBtn.classList.toggle('active', closed);
        toggleBtn.setAttribute('aria-expanded', closed ? 'false' : 'true');
      }
      if (typeof cfg.onChange === 'function') cfg.onChange(closed);
    }
    function setCollapsed(flag) {
      target.classList.toggle(cls, Boolean(flag));
      if (storageKey) {
        try { localStorage.setItem(storageKey, flag ? '1' : '0'); } catch (_) {}
      }
      sync();
    }
    if (storageKey) {
      try {
        if (localStorage.getItem(storageKey) === '1') target.classList.add(cls);
      } catch (_) {}
    }
    sync();
    global.addEventListener('azu:langchange', sync);
    if (toggleBtn) toggleBtn.addEventListener('click', function () { setCollapsed(!target.classList.contains(cls)); });
    if (collapseBtn) collapseBtn.addEventListener('click', function () { setCollapsed(true); });
    if (expandBtn) expandBtn.addEventListener('click', function () { setCollapsed(false); });
    return { setCollapsed: setCollapsed, sync: sync, isCollapsed: function () { return target.classList.contains(cls); } };
  };

  global.azuPointInTriangle = function azuPointInTriangle(p, a, b, c) {
    if (!p || !a || !b || !c) return false;
    var sign = function (p1, p2, p3) {
      return (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
    };
    var d1 = sign(p, a, b);
    var d2 = sign(p, b, c);
    var d3 = sign(p, c, a);
    return !(((d1 < 0) || (d2 < 0) || (d3 < 0)) && ((d1 > 0) || (d2 > 0) || (d3 > 0)));
  };

  global.azuBindSearchPicker = function azuBindSearchPicker(opts) {
    var cfg = opts || {};
    var wrap = cfg.wrap;
    var trigger = cfg.trigger;
    var labelEl = cfg.labelEl;
    var searchInput = cfg.searchInput;
    var listEl = cfg.listEl;
    var backingSelect = cfg.backingSelect || null;
    if (!wrap || !trigger || !listEl) return null;

    var _items = [];
    var _value = '';
    var _focusIdx = -1;
    var _sidebarThreshold = Math.max(0, Number(cfg.sidebarThreshold || 0));
    var _activeGroup = '';
    var _hoverTimer = null;
    var _pendingGroup = '';
    var _anchorPt = null;
    var _str = function (k, fb) {
      if (typeof cfg.getStrings === 'function') {
        var map = cfg.getStrings() || {};
        if (typeof map[k] === 'string') return map[k];
      }
      return global.azuTranslateText(fb);
    };

    function resetTransientState() {
      _focusIdx = -1;
      clearTimeout(_hoverTimer);
      _pendingGroup = '';
      _anchorPt = null;
      _activeGroup = '';
    }

    function close() {
      wrap.classList.remove('open');
      trigger.setAttribute('aria-expanded', 'false');
      resetTransientState();
    }

    function syncTrigger() {
      if (!_items.length) {
        if (labelEl) labelEl.textContent = _str('empty', '(No items)');
        trigger.disabled = true;
        return;
      }
      trigger.disabled = false;
      var hit = _items.find(function (it) { return it.value === _value; }) || _items[0];
      _value = hit.value;
      var text = hit.triggerLabel || (hit.label + (hit.badge ? ' [' + hit.badge + ']' : ''));
      if (labelEl) labelEl.textContent = text;
      trigger.title = text;
    }

    function syncBackingSelect() {
      if (!backingSelect) return;
      if (!_items.length) {
        backingSelect.innerHTML = '<option value="">' + escHtml(_str('empty', '(No items)')) + '</option>';
        backingSelect.value = '';
        backingSelect.disabled = true;
        return;
      }
      var groups = new Map();
      _items.forEach(function (it) {
        var g = it.group || '';
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(it);
      });
      var optHtml = function (it) {
        var lbl = it.optionLabel || (it.label + (it.badge ? ' [' + it.badge + ']' : ''));
        return '<option value="' + escHtml(it.value) + '">' + escHtml(lbl) + '</option>';
      };
      var hasMultipleGroups = groups.size > 1 || (groups.size === 1 && !groups.has(''));
      var html = '';
      if (hasMultipleGroups) {
        groups.forEach(function (arr, gName) {
          if (gName) html += '<optgroup label="' + escHtml(gName + ' (' + arr.length + ')') + '">' + arr.map(optHtml).join('') + '</optgroup>';
          else html += arr.map(optHtml).join('');
        });
      } else {
        html = _items.map(optHtml).join('');
      }
      backingSelect.innerHTML = html;
      backingSelect.disabled = false;
      backingSelect.value = _value;
    }

    function updateFocusedOption() {
      var btns = Array.from(listEl.querySelectorAll('.azu-picker-opt'));
      btns.forEach(function (b, idx) { b.classList.toggle('focused', idx === _focusIdx); });
      if (_focusIdx >= 0 && btns[_focusIdx] && btns[_focusIdx].scrollIntoView) {
        btns[_focusIdx].scrollIntoView({ block: 'nearest' });
      }
    }

    function selectValue(val, silent) {
      _value = String(val == null ? '' : val);
      if (backingSelect) backingSelect.value = _value;
      syncTrigger();
      close();
      if (!silent && typeof cfg.onSelect === 'function') cfg.onSelect(_value);
    }

    function renderList(filterText) {
      var q = String(filterText || '').trim().toLowerCase();
      clearTimeout(_hoverTimer);
      _pendingGroup = '';
      var pop = wrap.querySelector('.azu-picker-pop');
      var filtered = q ? _items.filter(function (it) {
        var hay = ((it.label || '') + ' ' + (it.value || '') + ' ' + (it.search || '')).toLowerCase();
        return hay.indexOf(q) !== -1;
      }) : _items;
      _focusIdx = -1;
      if (!filtered.length) {
        if (pop) pop.classList.remove('has-sidebar');
        listEl.innerHTML = '<div class="azu-picker-empty">' + escHtml(_items.length ? _str('noMatch', 'No matching items') : _str('empty', '(No items)')) + '</div>';
        return;
      }
      var groups = new Map();
      filtered.forEach(function (it) {
        var g = it.group || '';
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(it);
      });
      var rowHtml = function (it) {
        var isAct = it.value === _value;
        var badge = it.badge ? '<span class="azu-picker-badge">' + escHtml(it.badge) + '</span>' : '';
        return '<button type="button" class="azu-picker-opt' + (isAct ? ' active' : '') + '" data-azu-pick="' + escHtml(it.value) + '" role="option" aria-selected="' + (isAct ? 'true' : 'false') + '"><span>' + escHtml(it.label) + '</span>' + badge + '</button>';
      };
      var bindPickBtns = function (scope) {
        scope.querySelectorAll('[data-azu-pick]').forEach(function (b) {
          b.addEventListener('click', function () { selectValue(b.getAttribute('data-azu-pick'), false); });
        });
      };
      var useSidebar = !q && _sidebarThreshold > 0 && groups.size > _sidebarThreshold && !groups.has('');
      if (pop) {
        var prevSide = pop.classList.contains('has-sidebar');
        pop.classList.toggle('has-sidebar', useSidebar);
        if (prevSide !== useSidebar && wrap.classList.contains('open')) alignPopover();
      }
      if (!useSidebar) {
        var html = '';
        groups.forEach(function (arr, gName) {
          if (gName) html += '<div class="azu-picker-grp">' + escHtml(gName) + ' (' + arr.length + ')</div>';
          html += arr.map(rowHtml).join('');
        });
        listEl.innerHTML = html;
        bindPickBtns(listEl);
        return;
      }
      if (!_activeGroup || !groups.has(_activeGroup)) {
        var valHit = filtered.find(function (it) { return it.value === _value; });
        _activeGroup = (valHit && valHit.group && groups.has(valHit.group))
          ? valHit.group
          : groups.keys().next().value;
      }
      var catsHtml = '';
      groups.forEach(function (arr, gName) {
        var isAct = gName === _activeGroup;
        catsHtml += '<button type="button" class="azu-picker-cat' + (isAct ? ' active' : '') + '" data-azu-cat="' + escHtml(gName) + '"><span>' + escHtml(gName) + '</span><span class="azu-picker-cat-cnt">' + arr.length + '</span></button>';
      });
      var renderItemsPane = function (paneEl, gName) {
        var arr = groups.get(gName) || [];
        paneEl.innerHTML = '<div class="azu-picker-grp">' + escHtml(gName) + ' (' + arr.length + ')</div>' + arr.map(rowHtml).join('');
        _focusIdx = -1;
        bindPickBtns(paneEl);
      };
      listEl.innerHTML = '<div class="azu-picker-split"><div class="azu-picker-cats">' + catsHtml + '</div><div class="azu-picker-items"></div></div>';
      var splitEl = listEl.querySelector('.azu-picker-split');
      var catsEl = listEl.querySelector('.azu-picker-cats');
      var itemsEl = listEl.querySelector('.azu-picker-items');
      renderItemsPane(itemsEl, _activeGroup);

      var switchCat = function (nextCat, pt) {
        if (!nextCat || !groups.has(nextCat)) return;
        _activeGroup = nextCat;
        _pendingGroup = '';
        if (pt) _anchorPt = pt;
        catsEl.querySelectorAll('.azu-picker-cat').forEach(function (cBtn) {
          cBtn.classList.toggle('active', cBtn.getAttribute('data-azu-cat') === nextCat);
        });
        renderItemsPane(itemsEl, nextCat);
      };
      var getSafeTri = function () {
        if (!_anchorPt || !itemsEl || typeof itemsEl.getBoundingClientRect !== 'function') return null;
        var r = itemsEl.getBoundingClientRect();
        if (!r || r.width <= 0 || r.height <= 0) return null;
        return { p0: _anchorPt, p1: { x: r.left, y: r.top - 8 }, p2: { x: r.left, y: r.bottom + 8 } };
      };
      catsEl.querySelectorAll('.azu-picker-cat').forEach(function (cBtn) {
        var catKey = cBtn.getAttribute('data-azu-cat') || '';
        cBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          clearTimeout(_hoverTimer);
          switchCat(catKey, { x: e.clientX, y: e.clientY });
        });
        cBtn.addEventListener('mouseenter', function (e) {
          var pt = { x: e.clientX, y: e.clientY };
          if (catKey === _activeGroup) {
            clearTimeout(_hoverTimer);
            _pendingGroup = '';
            _anchorPt = pt;
            return;
          }
          var tri = getSafeTri();
          if (tri && global.azuPointInTriangle(pt, tri.p0, tri.p1, tri.p2)) {
            _pendingGroup = catKey;
            clearTimeout(_hoverTimer);
            _hoverTimer = setTimeout(function () {
              if (_pendingGroup === catKey && wrap.classList.contains('open')) {
                switchCat(catKey, pt);
              }
            }, 260);
            return;
          }
          clearTimeout(_hoverTimer);
          switchCat(catKey, pt);
        });
      });
      if (splitEl) {
        splitEl.addEventListener('mousemove', function (e) {
          var pt = { x: e.clientX, y: e.clientY };
          var tgt = e.target;
          if (tgt && tgt.closest) {
            var activeCatEl = tgt.closest('.azu-picker-cat.active');
            if (activeCatEl) {
              _anchorPt = pt;
              return;
            }
            if (tgt.closest('.azu-picker-items')) {
              clearTimeout(_hoverTimer);
              _pendingGroup = '';
              return;
            }
          }
          var tri = getSafeTri();
          if (tri && _pendingGroup && !global.azuPointInTriangle(pt, tri.p0, tri.p1, tri.p2)) {
            clearTimeout(_hoverTimer);
            switchCat(_pendingGroup, pt);
          }
        });
      }
    }

    function alignPopover() {
      var pop = wrap.querySelector('.azu-picker-pop');
      if (!pop || typeof trigger.getBoundingClientRect !== 'function') return;
      pop.classList.remove('right');
      var tr = trigger.getBoundingClientRect();
      var pr = typeof pop.getBoundingClientRect === 'function' ? pop.getBoundingClientRect() : null;
      var popW = (pr && pr.width > 0) ? pr.width : 252;
      var boundLeft = 4;
      var boundRight = (typeof global.innerWidth === 'number' && global.innerWidth > 0) ? (global.innerWidth - 4) : Infinity;
      var cur = wrap.parentElement;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (typeof global.getComputedStyle === 'function') {
          var ox = global.getComputedStyle(cur).overflowX;
          if (ox === 'hidden' || ox === 'clip' || ox === 'auto' || ox === 'scroll') {
            var cr = cur.getBoundingClientRect();
            boundLeft = Math.max(boundLeft, cr.left + 4);
            boundRight = Math.min(boundRight, cr.right - 4);
            break;
          }
        }
        cur = cur.parentElement;
      }
      var spaceRight = boundRight - tr.left;
      var spaceLeft = tr.right - boundLeft;
      if (popW > spaceRight && spaceLeft > spaceRight) {
        pop.classList.add('right');
      }
    }

    wrap._azuMenuBtn = trigger;
    wrap._azuOnClose = resetTransientState;
    _ensurePopoverDocListeners();
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.addEventListener('click', function (e) {
      e.stopPropagation();
      if (trigger.disabled) return;
      var willOpen = !wrap.classList.contains('open');
      _closeAllAzuMenus(willOpen ? wrap : null);
      wrap.classList.toggle('open', willOpen);
      trigger.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      if (willOpen) {
        if (searchInput) {
          searchInput.value = '';
          searchInput.placeholder = _str('search', 'Search...');
        }
        renderList('');
        alignPopover();
        setTimeout(function () {
          if (searchInput) searchInput.focus();
          var actCat = listEl.querySelector('.azu-picker-cat.active');
          if (actCat && actCat.scrollIntoView) actCat.scrollIntoView({ block: 'nearest' });
          var act = listEl.querySelector('.azu-picker-opt.active');
          if (act && act.scrollIntoView) act.scrollIntoView({ block: 'nearest' });
        }, 0);
      }
    });

    if (searchInput) {
      searchInput.addEventListener('input', function () { renderList(searchInput.value); });
      searchInput.addEventListener('keydown', function (e) {
        if (global.azuIsComposing(e)) return;
        var btns = Array.from(listEl.querySelectorAll('.azu-picker-opt'));
        if (e.key === 'Escape') { e.preventDefault(); close(); trigger.focus(); }
        else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && btns.length) {
          e.preventDefault();
          _focusIdx = _focusIdx < 0
            ? (e.key === 'ArrowDown' ? 0 : btns.length - 1)
            : global.azuNextRovingIndex(btns.length, _focusIdx, e.key, true);
          updateFocusedOption();
        } else if (e.key === 'Enter' && btns.length) {
          e.preventDefault();
          var target = _focusIdx >= 0 ? btns[_focusIdx] : btns[0];
          if (target) target.click();
        }
      });
    }

    if (backingSelect) {
      backingSelect.addEventListener('change', function () {
        selectValue(backingSelect.value, false);
      });
    }

    return {
      setItems: function (items, preferredVal) {
        _items = Array.isArray(items) ? items : [];
        resetTransientState();
        if (preferredVal !== undefined && preferredVal !== null) {
          _value = _items.some(function (it) { return it.value === preferredVal; })
            ? preferredVal
            : (_items[0] ? _items[0].value : '');
        } else if (!_items.some(function (it) { return it.value === _value; })) {
          _value = _items[0] ? _items[0].value : '';
        }
        syncBackingSelect();
        syncTrigger();
        renderList(searchInput ? searchInput.value : '');
        return _value;
      },
      setValue: function (val) { selectValue(val, true); },
      getValue: function () { return _value; },
      close: close,
      refresh: function () { syncBackingSelect(); syncTrigger(); renderList(searchInput ? searchInput.value : ''); },
    };
  };

  global.azuRequestCloseTool = async function azuRequestCloseTool(shutdownUrl, closedMsg) {
    if (global.self !== global.top) {
      try { global.top.postMessage({ type: 'azu-hub-close-tool' }, '*'); } catch (_) {}
      return true;
    }
    const url = shutdownUrl || '/api/shutdown';
    try {
      if (typeof global.azuFetch === 'function') {
        await global.azuFetch(url, { method: 'POST', body: {}, label: false, silent: true, checkOk: false });
      }
    } catch (_) {}
    if (closedMsg) {
      document.body.innerHTML = '<div style="display:grid;place-items:center;height:100vh;color:#98a2b3;font-family:system-ui;">' + global.azuEsc(closedMsg) + '</div>';
    }
    return true;
  };

  const _AUTO_HDR_HOST_SEL = 'header .actions, header .topbar-right, header .hdr-right, header .nav-right, .topbar .actions, .topbar > .row:last-child, .top-bar > .azu-row:last-child, header > div:last-child, .topbar > div:last-child';

  function _createAutoHeaderBtn(opts) {
    const host = document.querySelector(_AUTO_HDR_HOST_SEL);
    if (!host) return null;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = opts.id;
    btn.setAttribute(opts.attr, '1');
    const isAzu = Boolean(host.querySelector('.azu-btn'));
    btn.className = (isAzu ? 'azu-btn small' : 'btn') + (opts.danger ? ' danger' : '');
    const ico = document.createElement('span');
    ico.setAttribute('data-svg', opts.svg);
    const lbl = opts.iconOnly ? null : document.createElement('span');
    const syncLbl = function () {
      const ttl = uiStr(opts.titleKey || opts.labelKey, opts.titleFallback || opts.labelFallback);
      btn.title = ttl;
      btn.setAttribute('aria-label', ttl);
      if (lbl) {
        const txt = uiStr(opts.labelKey, opts.labelFallback);
        if (typeof global.azuSetText === 'function') global.azuSetText(lbl, txt);
        else lbl.textContent = txt;
      }
    };
    btn.appendChild(ico);
    if (lbl) btn.appendChild(lbl);
    syncLbl();
    btn.addEventListener('click', opts.onClick);
    global.addEventListener('message', function (ev) {
      if (ev && ev.data && ev.data.type === 'azu-lang') setTimeout(syncLbl, 0);
    });
    const beforeEl = opts.insertBeforeId ? document.getElementById(opts.insertBeforeId) : null;
    if (beforeEl && beforeEl.parentNode === host) host.insertBefore(btn, beforeEl);
    else host.appendChild(btn);
    if (typeof global.azuHydrateSvgs === 'function') global.azuHydrateSvgs(btn);
    return btn;
  }

  function _mountAutoThemeToggleBtn() {
    if (document.getElementById('shutdown-hub-btn') || document.getElementById('hub-theme-btn')) return;
    if (
      document.getElementById('azuAutoThemeBtn') ||
      document.getElementById('themeBtn') ||
      document.getElementById('theme-btn') ||
      document.getElementById('btnTheme') ||
      document.getElementById('btnThemeToggle') ||
      document.getElementById('theme-toggle') ||
      document.getElementById('site-theme-btn') ||
      document.getElementById('kitThemeBtn') ||
      document.querySelector('[data-azu-theme-btn]')
    ) return;
    _createAutoHeaderBtn({
      id: 'azuAutoThemeBtn',
      attr: 'data-azu-theme-btn',
      svg: 'sun',
      labelKey: 'toggleTheme',
      labelFallback: 'Theme',
      insertBeforeId: 'azuHubCloseToolBtn',
      onClick: function () {
        if (global.azuTheme && typeof global.azuTheme.toggle === 'function') global.azuTheme.toggle();
      },
    });
  }

  function _mountHubIframeCloseBtn() {
    if (global.self === global.top) return;
    if (document.getElementById('shutdown-hub-btn') || document.getElementById('shutdownBtn') || document.getElementById('azuHubCloseToolBtn') || document.querySelector('[data-azu-close-tool]')) return;
    _createAutoHeaderBtn({
      id: 'azuHubCloseToolBtn',
      attr: 'data-azu-close-tool',
      svg: 'x',
      iconOnly: true,
      labelKey: 'closeTool',
      labelFallback: 'Close Tool',
      titleKey: 'closeToolTitle',
      titleFallback: 'Close this tool tab (keeps Hub running)',
      danger: true,
      onClick: function () { global.azuRequestCloseTool(); },
    });
  }

  function _mountAutoHeaderBtns() {
    _mountHubIframeCloseBtn();
    _mountAutoThemeToggleBtn();
  }
  global.azuBindBeforeUnload = function azuBindBeforeUnload(isDirtyFn) {
    if (typeof isDirtyFn !== 'function') return function () {};
    const handler = function (e) {
      let dirty = false;
      try { dirty = Boolean(isDirtyFn()); } catch (_) {}
      if (!dirty) return undefined;
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    global.addEventListener('beforeunload', handler);
    return function () { global.removeEventListener('beforeunload', handler); };
  };

  const _OPEN_MODAL_SEL = [
    '.azu-modal-backdrop.open',
    '.azu-modal-backdrop.show',
    '.guide-backdrop.open',
    '.modal-backdrop.open',
    '.modal-backdrop.show',
    '.detail-bd.show',
    '.azu-diff-backdrop.open',
    '.azu-diff-modal-backdrop.open',
    '.cmd-palette-backdrop.open',
    'dialog[open]',
  ].join(', ');

  function _getOpenModals() {
    if (!document || !document.querySelectorAll) return [];
    const list = Array.prototype.slice.call(document.querySelectorAll(_OPEN_MODAL_SEL));
    const flexFallback = Array.prototype.slice.call(
      document.querySelectorAll('.azu-modal-backdrop, #backup-modal')
    ).filter(function (el) {
      return el && !el.hidden && el.style && el.style.display === 'flex' && list.indexOf(el) === -1;
    });
    return list.concat(flexFallback);
  }

  let _lastModalPrevFocus = null;
  let _activeModalRoot = null;
  function _syncModalInertLock() {
    if (!document || !document.body) return;
    const openModals = _getOpenModals();
    const topModal = openModals.length ? openModals[openModals.length - 1] : null;
    if (!topModal) {
      if (_activeModalRoot) {
        _activeModalRoot = null;
        Array.prototype.slice.call(document.querySelectorAll('[data-azu-modal-inert="1"]')).forEach(function (el) {
          el.inert = false;
          el.removeAttribute('data-azu-modal-inert');
        });
        if (_lastModalPrevFocus && _lastModalPrevFocus.isConnected && typeof _lastModalPrevFocus.focus === 'function') {
          try { _lastModalPrevFocus.focus({ preventScroll: true }); } catch (_) {}
        }
        _lastModalPrevFocus = null;
      }
      return;
    }
    let rootEl = topModal;
    while (rootEl && rootEl.parentElement && rootEl.parentElement !== document.body) {
      rootEl = rootEl.parentElement;
    }
    if (!rootEl || rootEl.parentElement !== document.body) return;
    if (_activeModalRoot !== rootEl) {
      if (!_activeModalRoot && document.activeElement && !topModal.contains(document.activeElement)) {
        _lastModalPrevFocus = document.activeElement;
      }
      _activeModalRoot = rootEl;
    }
    Array.prototype.slice.call(document.body.children).forEach(function (child) {
      if (!child || child === rootEl) {
        if (child && child.getAttribute('data-azu-modal-inert') === '1') {
          child.inert = false;
          child.removeAttribute('data-azu-modal-inert');
        }
        return;
      }
      const tag = child.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || child.classList.contains('azu-tip') || child.classList.contains('azu-toast-wrap') || child.classList.contains('azu-fetch-pill')) {
        return;
      }
      if (!child.inert) {
        child.inert = true;
        child.setAttribute('data-azu-modal-inert', '1');
      }
    });
    if (document.activeElement && document.activeElement !== document.body && !topModal.contains(document.activeElement)) {
      const focusable = topModal.querySelector('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (focusable && typeof focusable.focus === 'function') {
        try { focusable.focus({ preventScroll: true }); } catch (_) {}
      } else if (typeof topModal.focus === 'function') {
        if (!topModal.hasAttribute('tabindex')) topModal.setAttribute('tabindex', '-1');
        try { topModal.focus({ preventScroll: true }); } catch (_) {}
      }
    }
  }

  if (typeof MutationObserver === 'function' && document && document.body) {
    let _modalLockQueued = false;
    const _queueModalLock = function () {
      if (_modalLockQueued) return;
      _modalLockQueued = true;
      Promise.resolve().then(function () {
        _modalLockQueued = false;
        _syncModalInertLock();
      });
    };
    new MutationObserver(_queueModalLock).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'open', 'hidden'],
    });
  }

  function _closeTopOpenModal(e) {
    if (!e || e.key !== 'Escape' || e.defaultPrevented) return;
    const openModals = _getOpenModals().filter(function (el) {
      return el && el.tagName !== 'DIALOG';
    });
    const target = openModals[openModals.length - 1];
    if (!target) return;
    target.classList.remove('open', 'show');
    if (target.style && target.style.display === 'flex') target.style.display = 'none';
    _syncModalInertLock();
  }
  document.addEventListener('keydown', _closeTopOpenModal);


  function azuGetTaToggleSvg(expanded) {
    const key = expanded ? 'textareaCollapse' : 'textareaExpand';
    const raw = (global.AZU_WF_SVGS && global.AZU_WF_SVGS[key]) || (global.AZU_SVGS && global.AZU_SVGS[key]);
    return (typeof raw === 'string' && raw.trim().startsWith('<svg'))
      ? raw
      : uiStr(expanded ? 'collapseTextarea' : 'expandTextarea', expanded ? 'Collapse' : 'Expand');
  }

  function _ensureTextareaToggleStyles() {
    if (typeof document === 'undefined' || document.getElementById('azu-ta-toggle-style')) return;
    const st = document.createElement('style');
    st.id = 'azu-ta-toggle-style';
    st.textContent = [
      '.azu-ta-wrap{position:relative;width:100%;display:grid;grid-template-columns:minmax(0,1fr);}',
      '.azu-ta-wrap>textarea' + (_sharedOpts().textareaWrapClass ? ',.azu-ta-wrap>.' + _sharedOpts().textareaWrapClass : '') + '{grid-area:1/1;width:100%;min-width:0;box-sizing:border-box;}',
      '.azu-ta-toggle-btn{grid-area:1/1;align-self:start;justify-self:end;position:sticky;top:var(--azu-ta-sticky-top,4px);z-index:2;margin:3px 6px 0 0;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border-radius:6px;border:1px solid rgba(148,163,184,.30);background:rgba(15,23,42,.78);color:#94a3b8;backdrop-filter:blur(4px);cursor:pointer;opacity:.78;transition:opacity .15s ease,color .15s ease,border-color .15s ease,background .15s ease;}',
      '.azu-ta-toggle-btn:hover,.azu-ta-toggle-btn:focus-visible{opacity:1;color:var(--accent,#38bdf8);border-color:rgba(56,189,248,.58);background:rgba(15,23,42,.94);}',
      '.azu-ta-toggle-btn[aria-expanded="true"]{color:var(--accent,#38bdf8);border-color:rgba(56,189,248,.46);}',
      ':root[data-theme="light"] .azu-ta-toggle-btn{background:rgba(255,255,255,.88);color:#475569;border-color:rgba(100,116,139,.32);}',
      ':root[data-theme="light"] .azu-ta-toggle-btn:hover,:root[data-theme="light"] .azu-ta-toggle-btn:focus-visible{color:var(--accent,#0284c7);border-color:rgba(2,132,199,.58);background:#ffffff;}',
      ':root[data-theme="light"] .azu-ta-toggle-btn[aria-expanded="true"]{color:var(--accent,#0284c7);border-color:rgba(2,132,199,.46);}',
      '.azu-ta-toggle-btn svg,.azu-ta-inline-btn svg{display:block;width:15px;height:15px;flex:0 0 auto;pointer-events:none;}',
      '.azu-ta-inline-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;padding:3px 6px;}'
    ].join('');
    (document.head || document.documentElement).appendChild(st);
  }

  function azuSyncTaToggleBtn(btn, expanded, opts) {
    if (!btn) return;
    const isExp = Boolean(expanded);
    const label = isExp
      ? uiStr('collapseTextarea', 'Collapse text area')
      : uiStr('expandTextarea', 'Expand text area');
    if (!(opts && opts.labelOnly)) btn.innerHTML = azuGetTaToggleSvg(isExp);
    btn.setAttribute('data-tooltip', label);
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-expanded', String(isExp));
  }

  function _attachTextareaToggle(ta) {
    if (!ta || ta.nodeType !== 1 || ta.tagName !== 'TEXTAREA') return;
    if (ta.dataset.azuTaBound === '1' || ta.hasAttribute('data-azu-no-expand')) return;
    if (ta._azuMdHl || ta.classList.contains('azu-md-hl-ta') || (ta.closest && ta.closest('.azu-md-hl-wrap'))) return;
    const opts = _sharedOpts();
    if (typeof opts.skipTextarea === 'function' && opts.skipTextarea(ta)) return;
    const overflowOnly = ta.getAttribute('data-azu-expand') === 'overflow';
    if (!overflowOnly && ta.getAttribute('rows') === '1') return;
    if (!overflowOnly && typeof global.getComputedStyle === 'function' && global.getComputedStyle(ta).resize === 'none') return;
    const parent = ta.parentElement;
    if (!parent) return;

    const wrapCls = typeof opts.textareaWrapClass === 'string' ? opts.textareaWrapClass.trim() : '';
    const isMdHl = Boolean(wrapCls && parent.classList.contains(wrapCls));
    const mdWrap = isMdHl ? parent : null;
    const targetNode = isMdHl ? mdWrap : ta;
    const outerParent = targetNode.parentElement;
    if (!outerParent) return;

    _ensureTextareaToggleStyles();
    ta.dataset.azuTaBound = '1';
    const wrap = document.createElement('div');
    wrap.className = 'azu-ta-wrap';
    const syncVis = function () {
      const hidden = targetNode.hidden || targetNode.style.display === 'none' ||
        (typeof global.getComputedStyle === 'function' && global.getComputedStyle(targetNode).display === 'none');
      wrap.style.display = hidden ? 'none' : '';
    };
    outerParent.insertBefore(wrap, targetNode);
    wrap.appendChild(targetNode);
    syncVis();
    if (typeof MutationObserver === 'function') {
      new MutationObserver(syncVis).observe(targetNode, { attributes: true, attributeFilter: ['style', 'hidden', 'class'] });
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'azu-ta-toggle-btn';
    let expanded = false;
    let savedHeight = '';
    let savedMaxHeight = '';
    let savedWrapHeight = '';

    const syncOverflow = function () {
      if (!overflowOnly) return;
      const needsToggle = expanded || (ta.clientHeight > 0 && ta.scrollHeight > ta.clientHeight + 2);
      btn.style.display = needsToggle ? '' : 'none';
    };
    const scheduleOverflowSync = function () {
      if (!overflowOnly) return;
      if (typeof global.requestAnimationFrame === 'function') global.requestAnimationFrame(syncOverflow);
      else setTimeout(syncOverflow, 0);
    };

    const fitExpanded = function () {
      if (!expanded) return;
      ta.style.maxHeight = 'none';
      ta.style.height = 'auto';
      if (isMdHl && mdWrap) mdWrap.style.height = 'auto';
      const targetH = Math.min(6000, Math.max((ta.scrollHeight || 0) + 4, 48));
      ta.style.height = targetH + 'px';
      if (isMdHl && mdWrap) mdWrap.style.height = targetH + 'px';
    };

    btn.addEventListener('click', function () {
      if (!expanded) {
        savedHeight = ta.style.height;
        savedMaxHeight = ta.style.maxHeight;
        savedWrapHeight = (isMdHl && mdWrap) ? mdWrap.style.height : '';
        expanded = true;
        fitExpanded();
        ta.addEventListener('input', fitExpanded);
      } else {
        expanded = false;
        ta.removeEventListener('input', fitExpanded);
        ta.style.height = savedHeight;
        ta.style.maxHeight = savedMaxHeight;
        if (isMdHl && mdWrap) mdWrap.style.height = savedWrapHeight;
      }
      ta.dataset.azuTaExpanded = expanded ? '1' : '0';
      azuSyncTaToggleBtn(btn, expanded);
      scheduleOverflowSync();
    });

    azuSyncTaToggleBtn(btn, false);
    if (overflowOnly) {
      btn.style.display = 'none';
      ta.addEventListener('input', scheduleOverflowSync);
      if (typeof global.ResizeObserver === 'function') {
        new global.ResizeObserver(syncOverflow).observe(ta);
      }
      scheduleOverflowSync();
    }
    wrap.appendChild(btn);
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

  function _refreshAllTaToggleLabels() {
    document.querySelectorAll('.azu-ta-toggle-btn').forEach(function (btn) {
      azuSyncTaToggleBtn(btn, btn.getAttribute('aria-expanded') === 'true', { labelOnly: true });
    });
  }

  function _initTextareaAutoEnhance() {
    azuEnhanceTextareas(document);
    if (typeof MutationObserver === 'function' && document.body) {
      const scanDebounced = global.azuDebounce(function () { azuEnhanceTextareas(document); }, 16);
      const obs = new MutationObserver(function (muts) {
        for (let i = 0; i < muts.length; i++) {
          if (muts[i].addedNodes && muts[i].addedNodes.length && _hasUnboundTextarea(muts[i].addedNodes)) {
            scanDebounced();
            return;
          }
        }
      });
      obs.observe(document.body, { childList: true, subtree: true });
    }
    global.addEventListener('azu:langchange', _refreshAllTaToggleLabels);
  }

  global.azuGetTaToggleSvg = azuGetTaToggleSvg;
  global.azuSyncTaToggleBtn = azuSyncTaToggleBtn;
  global.azuEnhanceTextareas = azuEnhanceTextareas;

  /* ── Global Frosted Glass + Keycap Tooltip Controller ── */
  const _AZU_KBD_RE = /\(((?:Ctrl|Cmd|Alt|Shift|Meta|Esc|Enter|Tab|Space|Backspace|Delete|F\d{1,2})(?:\s*\+\s*[A-Za-z0-9+\-/]+)?)\)/gi;

  function _azuFormatTooltipHtml(text) {
    const safe = global.azuEsc ? global.azuEsc(text) : String(text || '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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
      ':root[data-theme="light"] .azu-tip-pop{background:rgba(255,255,255,.92);color:#0f172a;border-color:rgba(15,23,42,.14);box-shadow:0 10px 24px rgba(15,23,42,.14),inset 0 1px 0 rgba(255,255,255,.92);}',
      ':root[data-theme="light"] .azu-tip-arrow{background:rgba(255,255,255,.96);border-right-color:rgba(15,23,42,.14);border-bottom-color:rgba(15,23,42,.14);}',
      ':root[data-theme="light"] .azu-tip-pop.is-below .azu-tip-arrow{border-left-color:rgba(15,23,42,.14);border-top-color:rgba(15,23,42,.14);}',
      ':root[data-theme="light"] .azu-tip-kbd{background:#f1f5f9;border-color:rgba(15,23,42,.2);color:#0369a1;box-shadow:inset 0 -1px 0 rgba(15,23,42,.12);}',
    ].join('');
    document.head.appendChild(style);
  }

  function _resolveTooltipText(el) {
    if (!el || el.nodeType !== 1) return '';
    const uiKey = el.getAttribute('data-azu-ui-title');
    if (uiKey) {
      const fb = el.getAttribute('data-azu-ui-title-fb') || uiKey;
      return global.azuUiString ? global.azuUiString(uiKey, fb) : fb;
    }
    const raw = el.getAttribute('data-azu-tip') || el.getAttribute('title') || '';
    if (!raw) return '';
    if (typeof global.azuTranslateText === 'function' && !el.closest('script,style,code,[translate="no"]')) {
      return global.azuTranslateText(raw);
    }
    return raw;
  }

  function _initGlobalTooltips() {
    if (typeof document === 'undefined' || document._azuTipBound) return;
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
      if (!el || el.tagName === 'IFRAME' || el.classList.contains('azu-ta-toggle-btn')) return null;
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
      const host = (el.closest && el.closest('dialog[open]')) || document.body;
      if (tip.parentNode !== host) host.appendChild(tip);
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
      if (document.body && document.body.classList.contains('azu-dragging-sort')) { hideTip(); return; }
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

  function _ensurePointerDragStyles() {
    if (document.getElementById('azu-ptr-drag-style')) return;
    const st = document.createElement('style');
    st.id = 'azu-ptr-drag-style';
    st.textContent = [
      'body.azu-dragging-sort, body.azu-dragging-sort * { cursor: grabbing !important; user-select: none !important; -webkit-user-select: none !important; }',
      'body.azu-dragging-sort .azu-tip-pop { display: none !important; }',
      '.azu-drag-auto-collapsed { display: none !important; }',
      '.azu-drag-ghost { position: fixed; z-index: 99999; pointer-events: none; max-width: 320px; padding: 5px 10px; border-radius: 8px; border: 1px solid var(--accent, #38bdf8); background: rgba(15, 23, 42, 0.92); color: #f8fafc; font-size: 12px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 10px 26px rgba(0,0,0,0.42); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); transform: translate3d(0, 0, 0); }',
      '.azu-drag-ghost.is-blocked { border-color: rgba(245, 158, 11, 0.85); color: #fde68a; }',
      ':root[data-theme="light"] .azu-drag-ghost { background: rgba(255, 255, 255, 0.94); color: #0f172a; box-shadow: 0 10px 26px rgba(15,23,42,0.18); }',
      ':root[data-theme="light"] .azu-drag-ghost.is-blocked { border-color: #d97706; color: #92400e; }'
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }

  function _findScrollableContainer(x, y, fallbackRoot, customResolver) {
    if (typeof customResolver === 'function') {
      const custom = customResolver(x, y);
      if (custom) return custom;
    } else if (customResolver && customResolver.nodeType === 1) {
      return customResolver;
    }
    const start = (typeof document.elementFromPoint === 'function' ? document.elementFromPoint(x, y) : null) || fallbackRoot;
    let cur = start;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      try {
        const cs = global.getComputedStyle ? global.getComputedStyle(cur) : null;
        const ov = cs ? (cs.overflowY || '') : '';
        if ((ov === 'auto' || ov === 'scroll' || ov === 'overlay') && cur.scrollHeight > cur.clientHeight + 2) {
          return cur;
        }
      } catch (_) {}
      cur = cur.parentElement;
    }
    return document.scrollingElement || document.documentElement || document.body;
  }

  function azuBindPointerDrag(rootEl, handlers) {
    if (!rootEl || !handlers || typeof handlers.onStart !== 'function') return function () {};
    const cfg = handlers;
    const ignoreSel = cfg.ignoreSelector || 'input, textarea, select, option, button, a, label';
    const threshold = Number.isFinite(cfg.threshold) ? cfg.threshold : 5;
    const edgeSize = Number.isFinite(cfg.edgeSize) ? cfg.edgeSize : 56;
    let pending = null;

    function cleanup() {
      if (!pending) return;
      const st = pending;
      pending = null;
      global.removeEventListener('pointermove', onDocMove, true);
      global.removeEventListener('pointerup', onDocUp, true);
      global.removeEventListener('pointercancel', onDocCancel, true);
      global.removeEventListener('wheel', onDocWheel, true);
      global.removeEventListener('keydown', onDocKey, true);
      if (st.rafId) global.cancelAnimationFrame(st.rafId);
      if (st.collapsedEls && st.collapsedEls.length) {
        for (let i = 0; i < st.collapsedEls.length; i++) st.collapsedEls[i].classList.remove('azu-drag-auto-collapsed');
      }
      if (st.hadLayoutLock && rootEl && rootEl.style) {
        rootEl.style.minHeight = st.origMinHeight || '';
        rootEl.style.paddingTop = st.origPaddingTop || '';
      }
      if (st.ghost && st.ghost.parentNode) st.ghost.parentNode.removeChild(st.ghost);
      document.body.classList.remove('azu-dragging-sort');
    }

    function suppressNextClick() {
      const blocker = function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
      };
      global.addEventListener('click', blocker, { capture: true, once: true });
      setTimeout(function () { global.removeEventListener('click', blocker, true); }, 60);
    }

    function refreshTarget(st) {
      if (!st || !st.active || typeof cfg.onMove !== 'function') return;
      const hit = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(st.lastX, st.lastY) : null;
      cfg.onMove(st.lastX, st.lastY, hit, st.session);
    }

    function stepEdgeScroll() {
      if (!pending || !pending.active) return;
      const st = pending;
      const sc = _findScrollableContainer(st.lastX, st.lastY, rootEl, cfg.scrollTarget);
      if (sc) {
        const isRoot = (sc === document.scrollingElement || sc === document.documentElement || sc === document.body);
        const top = isRoot ? 0 : sc.getBoundingClientRect().top;
        const bottom = isRoot ? global.innerHeight : sc.getBoundingClientRect().bottom;
        let dy = 0;
        if (st.lastY < top + edgeSize) {
          const ratio = Math.min(1, Math.max(0, (top + edgeSize - st.lastY) / edgeSize));
          dy = -Math.ceil(3 + ratio * 15);
        } else if (st.lastY > bottom - edgeSize) {
          const ratio = Math.min(1, Math.max(0, (st.lastY - (bottom - edgeSize)) / edgeSize));
          dy = Math.ceil(3 + ratio * 15);
        }
        if (dy !== 0) {
          const prev = sc.scrollTop;
          sc.scrollTop += dy;
          if (sc.scrollTop !== prev) refreshTarget(st);
        }
      }
      if (pending && pending.active) {
        pending.rafId = global.requestAnimationFrame(stepEdgeScroll);
      }
    }

    function activateDrag(st, ev) {
      const session = cfg.onStart(st.downEvent, st.startX, st.startY);
      if (!session) { cleanup(); return false; }
      _ensurePointerDragStyles();
      st.active = true;
      st.session = session;
      try { if (global.getSelection) global.getSelection().removeAllRanges(); } catch (_) {}
      document.body.classList.add('azu-dragging-sort');
      const colSel = session.collapseSelector || cfg.collapseSelector || '';
      const colMinH = Number.isFinite(session.collapseMinHeight)
        ? session.collapseMinHeight
        : (Number.isFinite(cfg.collapseMinHeight) ? cfg.collapseMinHeight : 0);
      const rootH = (rootEl && typeof rootEl.offsetHeight === 'number') ? rootEl.offsetHeight : 0;
      const shouldCollapse = Boolean(colSel && rootEl.querySelectorAll && (colMinH <= 0 || rootH > colMinH));
      if (shouldCollapse) {
        const anchorEl = session.anchorEl || (st.downEvent && st.downEvent.target && st.downEvent.target.nodeType === 1 ? st.downEvent.target : null);
        const beforeTop = (anchorEl && typeof anchorEl.getBoundingClientRect === 'function') ? anchorEl.getBoundingClientRect().top : null;
        const lockMinH = session.lockMinHeight !== false && cfg.lockMinHeight !== false;
        if (lockMinH && rootEl.style) {
          st.hadLayoutLock = true;
          st.origMinHeight = rootEl.style.minHeight || '';
          st.origPaddingTop = rootEl.style.paddingTop || '';
          if (rootH > 0) rootEl.style.minHeight = rootH + 'px';
        }
        st.collapsedEls = Array.from(rootEl.querySelectorAll(colSel));
        for (let i = 0; i < st.collapsedEls.length; i++) st.collapsedEls[i].classList.add('azu-drag-auto-collapsed');
        if (beforeTop !== null && anchorEl && typeof anchorEl.getBoundingClientRect === 'function') {
          const afterTop = anchorEl.getBoundingClientRect().top;
          const delta = afterTop - beforeTop;
          if (Math.abs(delta) > 1) {
            const sc = _findScrollableContainer(st.lastX, st.lastY, rootEl, cfg.scrollTarget);
            if (sc && typeof sc.scrollTop === 'number') {
              sc.scrollTop = Math.max(0, sc.scrollTop + delta);
            }
            const afterScrollTop = anchorEl.getBoundingClientRect().top;
            const rem = beforeTop - afterScrollTop;
            if (rem > 1 && st.hadLayoutLock && rootEl.style) {
              const curPad = typeof global.getComputedStyle === 'function'
                ? (parseFloat(global.getComputedStyle(rootEl).paddingTop) || 0)
                : 0;
              rootEl.style.paddingTop = (curPad + rem) + 'px';
            }
          }
        }
      }
      if (session.label) {
        const baseLabel = String(session.label);
        const g = document.createElement('div');
        g.className = 'azu-drag-ghost';
        g.textContent = baseLabel;
        g.style.left = Math.min(global.innerWidth - 40, Math.max(8, ev.clientX + 14)) + 'px';
        g.style.top = Math.min(global.innerHeight - 32, Math.max(8, ev.clientY + 14)) + 'px';
        document.body.appendChild(g);
        st.ghost = g;
        session.setGhostHint = function (hint, blocked) {
          g.textContent = hint ? (baseLabel + ' · ' + hint) : baseLabel;
          g.classList.toggle('is-blocked', Boolean(blocked));
        };
      }
      global.addEventListener('wheel', onDocWheel, { capture: true, passive: false });
      global.addEventListener('keydown', onDocKey, true);
      st.rafId = global.requestAnimationFrame(stepEdgeScroll);
      refreshTarget(st);
      return true;
    }

    function onDocMove(ev) {
      if (!pending) return;
      const st = pending;
      st.lastX = ev.clientX;
      st.lastY = ev.clientY;
      if (!st.active) {
        if (Math.hypot(ev.clientX - st.startX, ev.clientY - st.startY) < threshold) return;
        if (!activateDrag(st, ev)) return;
      }
      ev.preventDefault();
      if (st.ghost) {
        st.ghost.style.left = Math.min(global.innerWidth - 40, Math.max(8, ev.clientX + 14)) + 'px';
        st.ghost.style.top = Math.min(global.innerHeight - 32, Math.max(8, ev.clientY + 14)) + 'px';
      }
      refreshTarget(st);
    }

    function onDocWheel(ev) {
      if (!pending || !pending.active) return;
      ev.preventDefault();
      ev.stopPropagation();
      const st = pending;
      const sc = _findScrollableContainer(st.lastX, st.lastY, rootEl, cfg.scrollTarget);
      if (sc) {
        const dy = ev.deltaMode === 1 ? ev.deltaY * 32 : (ev.deltaMode === 2 ? ev.deltaY * (sc.clientHeight || global.innerHeight) : ev.deltaY);
        const dx = ev.deltaMode === 1 ? ev.deltaX * 32 : (ev.deltaMode === 2 ? ev.deltaX * (sc.clientWidth || global.innerWidth) : ev.deltaX);
        if (dy) sc.scrollTop += dy;
        if (dx) sc.scrollLeft += dx;
      }
      refreshTarget(st);
    }

    function onDocKey(ev) {
      if (ev.key === 'Escape' && pending && pending.active) {
        ev.preventDefault();
        ev.stopPropagation();
        onDocCancel();
      }
    }

    function onDocUp(ev) {
      if (!pending) return;
      const st = pending;
      const wasActive = st.active;
      const session = st.session;
      const lx = ev.clientX;
      const ly = ev.clientY;
      cleanup();
      if (!wasActive) return;
      suppressNextClick();
      const hit = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(lx, ly) : null;
      if (typeof cfg.onDrop === 'function') cfg.onDrop(lx, ly, hit, session);
    }

    function onDocCancel() {
      if (!pending) return;
      const st = pending;
      const wasActive = st.active;
      const session = st.session;
      cleanup();
      if (wasActive && typeof cfg.onCancel === 'function') cfg.onCancel(session);
    }

    function onPointerDown(ev) {
      if (!ev || ev.button !== 0 || ev.isPrimary === false) return;
      if (ignoreSel && ev.target && ev.target.closest && ev.target.closest(ignoreSel)) return;
      if (typeof cfg.canStart === 'function' && !cfg.canStart(ev)) return;
      cleanup();
      pending = {
        downEvent: ev,
        startX: ev.clientX,
        startY: ev.clientY,
        lastX: ev.clientX,
        lastY: ev.clientY,
        active: false,
        session: null,
        ghost: null,
        rafId: 0,
      };
      global.addEventListener('pointermove', onDocMove, true);
      global.addEventListener('pointerup', onDocUp, true);
      global.addEventListener('pointercancel', onDocCancel, true);
    }

    rootEl.addEventListener('pointerdown', onPointerDown);
    return function () {
      cleanup();
      rootEl.removeEventListener('pointerdown', onPointerDown);
    };
  }

  function azuBindDragReorder(container, itemSelector, onMove, opts) {
    if (!container || typeof onMove !== 'function') return function () {};
    const cfg = opts || {};
    if (typeof container._azuUnbindReorder === 'function') container._azuUnbindReorder();
    const unbind = azuBindBlockSort(container, {
      itemSelector: itemSelector || '.azu-block',
      headSelector: cfg.headSelector || itemSelector || '.azu-block',
      ignoreSelector: cfg.ignoreSelector || 'input, select, textarea, button',
      scrollTarget: cfg.scrollTarget || null,
      collapseOnDrag: Boolean(cfg.collapseSelector),
      getLabel: cfg.getLabel,
      onReorder: onMove,
    });
    container._azuUnbindReorder = unbind;
    return unbind;
  }


  /* ── In-Page Modal Dialogs (Top-Layer <dialog>.showModal(): cross-origin iframe & nested-dialog safe) ── */
  function _ensureAzuDialogStyles() {
    if (document.getElementById('azu-modal-dialog-style')) return;
    const style = document.createElement('style');
    style.id = 'azu-modal-dialog-style';
    style.textContent = [
      'dialog.azu-dlg-modal{position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:18px;border:0;background:transparent;overflow:auto;color:inherit;box-sizing:border-box;}',
      'dialog.azu-dlg-modal[open]{display:flex;align-items:center;justify-content:center;}',
      'dialog.azu-dlg-modal::backdrop{background:rgba(2,6,23,.72);backdrop-filter:blur(2px);}',
      '.azu-dlg-box{width:min(480px,94vw);max-height:86vh;display:flex;flex-direction:column;background:var(--panel,#0f172a);color:var(--text,#e2e8f0);border:1px solid var(--border,rgba(148,163,184,.32));border-radius:12px;box-shadow:0 22px 54px rgba(0,0,0,.52);overflow:hidden;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;}',
      '.azu-dlg-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:13px 16px;border-bottom:1px solid var(--border,rgba(148,163,184,.24));font-weight:700;font-size:14px;}',
      '.azu-dlg-body{padding:15px 16px;overflow:auto;display:flex;flex-direction:column;gap:11px;}',
      '.azu-dlg-msg{margin:0;font-size:13.5px;line-height:1.6;white-space:pre-wrap;word-break:break-word;color:var(--text,#e2e8f0);}',
      '.azu-dlg-input{width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid var(--border,rgba(148,163,184,.35));background:var(--surface,#020617);color:var(--text,#f8fafc);font:13.5px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;outline:none;}',
      '.azu-dlg-input:focus{border-color:var(--accent,#38bdf8);box-shadow:0 0 0 2px rgba(56,189,248,.22);}',
      '.azu-dlg-err{margin:0;font-size:12.5px;color:#fca5a5;}',
      '.azu-dlg-foot{display:flex;justify-content:flex-end;gap:8px;padding:11px 16px;border-top:1px solid var(--border,rgba(148,163,184,.22));}',
      '.azu-dlg-btn{padding:6px 14px;border-radius:8px;border:1px solid var(--border,rgba(148,163,184,.35));background:var(--surface-alt,#1e293b);color:var(--text,#f1f5f9);font:600 13px/1.3 system-ui,sans-serif;cursor:pointer;}',
      '.azu-dlg-btn:hover{border-color:var(--accent,#38bdf8);}',
      '.azu-dlg-btn.primary{background:var(--accent,#38bdf8);color:#020617;border-color:var(--accent,#38bdf8);}',
      '.azu-dlg-btn.primary:hover{filter:brightness(1.08);}',
      '.azu-dlg-btn.danger{background:#ef4444;color:#ffffff;border-color:#ef4444;}',
      '.azu-dlg-btn.danger:hover{filter:brightness(1.08);}',
      ':root[data-theme="light"] dialog.azu-dlg-modal::backdrop{background:rgba(15,23,42,.42);}',
      ':root[data-theme="light"] .azu-dlg-box{background:#ffffff;color:#0f172a;border-color:rgba(15,23,42,.16);}',
      ':root[data-theme="light"] .azu-dlg-msg{color:#0f172a;}',
      ':root[data-theme="light"] .azu-dlg-input{background:#f8fafc;color:#0f172a;border-color:rgba(15,23,42,.22);}',
      ':root[data-theme="light"] .azu-dlg-err{color:#b91c1c;}',
      ':root[data-theme="light"] .azu-dlg-btn{background:#f1f5f9;color:#0f172a;border-color:rgba(15,23,42,.2);}',
      ':root[data-theme="light"] .azu-dlg-btn.primary{background:#0284c7;color:#ffffff;border-color:#0284c7;}',
    ].join('\n');
    document.head.appendChild(style);
  }

  let _activeAzuDialog = null;

  function _openAzuDialog(mode, message, defaultValue, opts) {
    _ensureAzuDialogStyles();
    const cfg = (opts && typeof opts === 'object') ? opts : {};
    const tr = (s) => (typeof global.azuTranslateText === 'function' && s ? global.azuTranslateText(s) : s);
    const isPrompt = mode === 'prompt';
    const isAlert = mode === 'alert';
    if (_activeAzuDialog && _activeAzuDialog.isConnected) {
      return Promise.resolve(isPrompt ? null : (isAlert ? true : false));
    }
    const titleText = cfg.title || uiStr(isPrompt ? 'input' : (isAlert ? 'notice' : 'confirm'), tr(isPrompt ? 'Input' : (isAlert ? 'Notice' : 'Confirm')));
    const confirmLabel = cfg.confirmText || uiStr('confirm', tr('Confirm'));
    const cancelLabel = cfg.cancelText || uiStr('cancel', tr('Cancel'));

    return new Promise(function (resolve) {
      const dlg = document.createElement('dialog');
      dlg.className = 'azu-dlg-modal';
      const box = document.createElement('div');
      box.className = 'azu-dlg-box';

      const head = document.createElement('div');
      head.className = 'azu-dlg-head';
      const titleSpan = document.createElement('span');
      titleSpan.textContent = titleText;
      head.appendChild(titleSpan);

      const body = document.createElement('div');
      body.className = 'azu-dlg-body';
      const msgEl = document.createElement('p');
      msgEl.className = 'azu-dlg-msg';
      msgEl.textContent = String(message == null ? '' : message);
      body.appendChild(msgEl);

      let inputEl = null;
      let errEl = null;
      if (isPrompt) {
        inputEl = document.createElement('input');
        inputEl.type = 'text';
        inputEl.className = 'azu-dlg-input';
        inputEl.value = defaultValue == null ? '' : String(defaultValue);
        if (cfg.placeholder) inputEl.placeholder = String(cfg.placeholder);
        body.appendChild(inputEl);
        errEl = document.createElement('p');
        errEl.className = 'azu-dlg-err';
        errEl.style.display = 'none';
        body.appendChild(errEl);
      }

      const foot = document.createElement('div');
      foot.className = 'azu-dlg-foot';
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'azu-dlg-btn';
      cancelBtn.textContent = cancelLabel;
      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = 'azu-dlg-btn ' + (cfg.danger ? 'danger' : 'primary');
      okBtn.textContent = confirmLabel;
      if (!isAlert) foot.appendChild(cancelBtn);
      foot.appendChild(okBtn);

      box.appendChild(head);
      box.appendChild(body);
      box.appendChild(foot);
      dlg.appendChild(box);

      let settled = false;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        if (_activeAzuDialog === dlg) _activeAzuDialog = null;
        try { if (dlg.open) dlg.close(); } catch (_) {}
        dlg.remove();
        resolve(val);
      };
      const submit = () => {
        if (!isPrompt) { finish(true); return; }
        const val = inputEl.value;
        if (typeof cfg.validate === 'function') {
          const msg = cfg.validate(val);
          if (msg) {
            errEl.textContent = String(msg);
            errEl.style.display = 'block';
            inputEl.focus();
            return;
          }
        }
        finish(val);
      };

      cancelBtn.addEventListener('click', () => finish(isPrompt ? null : false));
      okBtn.addEventListener('click', submit);
      dlg.addEventListener('cancel', (e) => {
        e.preventDefault();
        e.stopPropagation();
        finish(isPrompt ? null : (isAlert ? true : false));
      });
      dlg.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(isPrompt ? null : (isAlert ? true : false));
        } else if (e.key === 'Enter' && (!isPrompt || e.target === inputEl)) {
          e.preventDefault();
          e.stopPropagation();
          submit();
        }
      });
      dlg.addEventListener('click', (e) => {
        if (e.target === dlg) finish(isPrompt ? null : (isAlert ? true : false));
      });
      if (inputEl) {
        inputEl.addEventListener('input', () => { errEl.style.display = 'none'; });
      }

      _activeAzuDialog = dlg;
      document.body.appendChild(dlg);
      if (typeof dlg.showModal === 'function') {
        dlg.showModal();
      } else {
        dlg.setAttribute('open', '');
      }
      setTimeout(() => {
        if (inputEl) { inputEl.focus(); inputEl.select(); }
        else okBtn.focus();
      }, 0);
    });
  }

  function azuConfirm(message, opts) {
    return _openAzuDialog('confirm', message, '', opts);
  }

  function azuPrompt(message, defaultValue, opts) {
    return _openAzuDialog('prompt', message, defaultValue, opts);
  }

  function azuAlert(message, opts) {
    return _openAzuDialog('alert', message, '', opts);
  }


  // --- Reusable Pixiv-style Tag Input Component ---
  function _ensureTagInputCss() {
    if (document.getElementById('azu-tag-input-css')) return;
    const st = document.createElement('style');
    st.id = 'azu-tag-input-css';
    st.textContent = `
      .azu-tag-input{display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-height:40px;padding:6px 9px;border:1px solid var(--border,#2d3748);border-radius:10px;background:var(--bg-2,rgba(15,23,42,0.52));cursor:text;transition:border-color .15s ease,box-shadow .15s ease;box-sizing:border-box;width:100%;}
      .azu-tag-input:focus-within{border-color:var(--accent,#38bdf8);box-shadow:0 0 0 2px rgba(56,189,248,0.2);}
      .azu-tag-input .azu-tag-chip{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-size:12px;font-weight:700;background:rgba(148,163,184,0.22);border:1px solid rgba(148,163,184,0.34);color:var(--text,#f1f5f9);line-height:1.35;user-select:none;white-space:nowrap;}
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
    `;
    document.head.appendChild(st);
  }

  function azuCreateTagInput(inputOrId, opts) {
    const input = typeof inputOrId === 'string' ? document.getElementById(inputOrId) : inputOrId;
    if (!input) return null;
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
      onChange: null,
    }, rawOpts);
    if (rawOpts.splitRegex) cfg.splitRe = rawOpts.splitRegex;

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
    const _ensureSugWrap = () => {
      if (sugWrap || !Array.isArray(cfg.suggestions) || !cfg.suggestions.length) return;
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
    };

    const _isLocked = () => Boolean(input.disabled || input.readOnly);
    const _syncDisabled = () => {
      const dis = _isLocked();
      editor.disabled = dis;
      box.classList.toggle('is-disabled', dis);
      if (sugWrap) sugWrap.classList.toggle('is-disabled', dis);
      box.querySelectorAll('button').forEach((b) => { b.disabled = dis; });
      if (sugWrap) sugWrap.querySelectorAll('button').forEach((b) => { b.disabled = dis; });
    };

    _ensureSugWrap();

    const _render = () => {
      const disAttr = _isLocked() ? ' disabled' : '';
      editor.placeholder = (tags.length && cfg.morePlaceholder) ? cfg.morePlaceholder : cfg.placeholder;
      chipsWrap.innerHTML = tags.map((tag) => {
        const col = _resolveColor(tag);
        const colCls = col ? ' is-colored' : '';
        const colStyle = col ? ` style="--tag-col:${escHtml(col)};"` : '';
        return `<span class="azu-tag-chip${colCls}"${colStyle}>${escHtml(cfg.prefix + tag)}<button type="button" class="azu-tag-rm" data-azu-rm-tag="${escHtml(tag)}" aria-label="${escHtml((global.azuTranslateText ? global.azuTranslateText('Remove') : 'Remove') + ' ' + tag)}"${disAttr}>\u00D7</button></span>`;
      }).join('');
      if (sugWrap) {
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

    box.addEventListener('click', (e) => {
      if (_isLocked()) return;
      const rm = e.target && e.target.closest('[data-azu-rm-tag]');
      if (rm) { e.stopPropagation(); _remove(rm.dataset.azuRmTag); return; }
      editor.focus();
    });
    editor.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        if (editor.value.trim()) { _add(editor.value); editor.value = ''; }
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
      setValues(arr, emit = false) { tags = _parse(Array.isArray(arr) ? arr.join(cfg.separator) : arr); _commit(emit); },
      setSuggestions(nextArr) {
        cfg.suggestions = Array.isArray(nextArr) ? nextArr.slice() : [];
        _ensureSugWrap();
        _render();
      },
      setColors(nextColors) {
        if (!colorMap || !nextColors || typeof nextColors !== 'object') return;
        Object.entries(nextColors).forEach(([k, v]) => {
          if (typeof v === 'string' && v.trim()) colorMap[_normTag(k)] = v.trim();
        });
        _render();
      },
      box,
      editor,
      entry: editor,
    };
    api.sync = api.syncFromInput;
    api.syncDisabled = _syncDisabled;
    if (typeof MutationObserver !== 'undefined') {
      new MutationObserver(_syncDisabled).observe(input, { attributes: true, attributeFilter: ['disabled', 'readonly'] });
      new MutationObserver(() => {
        if (sugWrap) sugWrap.style.display = box.style.display === 'none' ? 'none' : '';
      }).observe(box, { attributes: true, attributeFilter: ['style'] });
    }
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
      .azu-combo-menu{position:fixed;z-index:99999;max-height:260px;overflow-y:auto;background:var(--panel,#0f172a);border:1px solid var(--border,#334155);border-radius:10px;box-shadow:0 12px 32px rgba(0,0,0,.45);padding:4px;box-sizing:border-box;display:none;}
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
      '.azu-csel-btn{display:inline-flex;align-items:center;justify-content:space-between;gap:8px;min-height:30px;padding:4px 10px;border-radius:8px;border:1px solid var(--border,#273144);background:var(--bg,#0b0f17);color:var(--text,#e6edf7);font:600 12.5px/1.3 var(--font-sans,system-ui,sans-serif);cursor:pointer;transition:border-color .15s ease,background .15s ease,box-shadow .15s ease;flex:1 1 130px;min-width:110px;text-align:left;}',
      '.azu-csel-btn:hover,.azu-csel-btn[aria-expanded="true"]{border-color:var(--border-accent,rgba(56,189,248,.5));background:color-mix(in srgb,var(--bg,#0b0f17) 85%,var(--accent,#38bdf8) 15%);}',
      '.azu-csel-btn:focus-visible{outline:2px solid var(--accent,#38bdf8);outline-offset:1px;}',
      '.azu-csel-btn:disabled{opacity:.48;cursor:not-allowed;}',
      '.azu-csel-val{display:inline-flex;align-items:center;gap:7px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.azu-csel-dot{width:8px;height:8px;border-radius:999px;flex:0 0 auto;box-shadow:0 0 0 2px color-mix(in srgb,currentColor 20%,transparent);}',
      '.azu-csel-chev{width:6px;height:6px;border-right:1.8px solid var(--muted,#8fa0b8);border-bottom:1.8px solid var(--muted,#8fa0b8);transform:rotate(45deg) translateY(-1px);flex:0 0 auto;transition:transform .15s ease;}',
      '.azu-csel-btn[aria-expanded="true"] .azu-csel-chev{transform:rotate(-135deg) translateY(-1px);border-color:var(--accent,#38bdf8);}',
      '.azu-csel-pop{position:fixed;z-index:9500;min-width:180px;max-width:280px;max-height:280px;overflow-y:auto;padding:6px;border-radius:10px;border:1px solid var(--border,#273144);background:var(--panel,#111722);color:var(--text,#e6edf7);box-shadow:0 14px 36px rgba(2,6,23,.52);display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;}',
      '.azu-csel-pop.is-single{grid-template-columns:minmax(0,1fr);}',
      '.azu-csel-opt{display:inline-flex;align-items:center;gap:7px;padding:6px 8px;border-radius:7px;border:1px solid transparent;background:transparent;color:var(--text,#e6edf7);font:600 11.5px/1.25 var(--font-sans,system-ui,sans-serif);cursor:pointer;text-align:left;min-width:0;transition:background .12s ease,border-color .12s ease;}',
      '.azu-csel-opt span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.azu-csel-opt:hover,.azu-csel-opt.is-focus{background:var(--panel-2,#171f2e);border-color:var(--border,#273144);}',
      '.azu-csel-opt.is-active{background:color-mix(in srgb,var(--opt-col,var(--accent,#38bdf8)) 18%,var(--panel-2,#171f2e));border-color:color-mix(in srgb,var(--opt-col,var(--accent,#38bdf8)) 55%,transparent);color:var(--text,#e6edf7);}',
      '.azu-date-wrap{position:relative;display:inline-flex;align-items:center;flex:1 1 130px;min-width:128px;}',
      '.azu-date-wrap > input.azu-date-inp{width:100%;min-height:30px;padding:4px 30px 4px 10px !important;border-radius:8px;border:1px solid var(--border,#273144);background:var(--bg,#0b0f17);color:var(--text,#e6edf7);font:600 12.5px/1.3 var(--font-mono,ui-monospace,monospace);letter-spacing:.02em;transition:border-color .15s ease;}',
      '.azu-date-wrap > input.azu-date-inp:hover,.azu-date-wrap > input.azu-date-inp:focus{border-color:var(--border-accent,rgba(56,189,248,.5));outline:none;}',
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

  global.azuConfirm = azuConfirm;
  global.azuPrompt = azuPrompt;
  global.azuAlert = azuAlert;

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

  global.azuBindPointerDrag = azuBindPointerDrag;
  global.azuBindBlockSort = azuBindBlockSort;
  global.azuBindDragReorder = azuBindDragReorder;
  global.azuFormatTooltipHtml = _azuFormatTooltipHtml;

  function azuDownloadFile(filename, content, mime = 'application/octet-stream') {
    const data = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
    const blob = new Blob([data], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function azuApiJson(url, body) {
    if (typeof global.azuFetch === 'function') {
      const opts = body !== undefined
        ? { method: 'POST', body: body, silent: true }
        : { method: 'GET', silent: true };
      return global.azuFetch(url, opts);
    }
    const opts = body !== undefined
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { method: 'GET' };
    const r = await fetch(url, opts);
    const data = await r.json().catch(function () { return {}; });
    if (!r.ok || (data && data.ok === false)) {
      const err = new Error((data && data.error) || ('HTTP ' + r.status));
      if (data && data.code) err.code = data.code;
      err.data = data;
      throw err;
    }
    return data;
  }

  global.azuInitRepoTool = async function (opts) {
    const cfg = opts || {};
    const input = typeof cfg.targetInput === 'string' ? document.getElementById(cfg.targetInput) : cfg.targetInput;
    const sel = typeof cfg.repoSel === 'string' ? document.getElementById(cfg.repoSel) : cfg.repoSel;
    const onScan = typeof cfg.onScan === 'function' ? cfg.onScan : null;
    let locked = global.azuIsLockedRepo ? global.azuIsLockedRepo() : false;
    if (cfg.defaultRootUrl && input) {
      try {
        const dr = await global.azuApiJson(cfg.defaultRootUrl);
        if (dr && (dr.root || dr.target_dir)) input.value = dr.root || dr.target_dir;
        if (dr && dr.locked === true) locked = true;
      } catch {}
    }
    if (locked) {
      if (global.azuLockRepoInputs) global.azuLockRepoInputs(sel, input);
    } else {
      if (sel && global.azuPopulateRepoSelect) {
        await global.azuPopulateRepoSelect(sel, input, (p) => {
          if (p && onScan) onScan();
        });
      }
      if (global.azuOnActiveRepo) {
        global.azuOnActiveRepo((p) => {
          if (p && input && input.value !== p) { input.value = p; if (onScan) onScan(); }
        });
      }
    }
    if (onScan && cfg.autoScan !== false) await onScan();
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
      try {
        const saved = Number(localStorage.getItem(storageKey));
        if (saved >= minPx) gridEl.style.setProperty(cssVar, saved + 'px');
      } catch (_) {}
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
  global.azuDownloadFile = azuDownloadFile;
  global.azuApiJson = azuApiJson;


  function _initSharedAutoWidgets() {
    if (_sharedOpts().autoHeaderBtns !== false) _mountAutoHeaderBtns();
    _initTextareaAutoEnhance();
    _initGlobalTooltips();
    if (typeof global.azuInitSplitters === 'function') global.azuInitSplitters();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _initSharedAutoWidgets);
  } else {
    setTimeout(_initSharedAutoWidgets, 0);
  }
})(window);
