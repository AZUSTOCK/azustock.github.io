(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const REASON_LABELS = {
    hidden: '已隱藏',
    lock_hidden: '隱藏鎖',
    required_key: '需解鎖金鑰',
    sensitive: '敏感內容',
    wip: 'WIP 施工中',
    projects_disabled: '停用專案頁',
    category_excluded: '分類排除',
    manual_include: '手動收錄',
    manual_exclude: '手動排除',
  };

  const state = {
    token: '',
    digest: '',
    siteUrl: '',
    seo: null,
    savedSeoJson: '',
    tree: [],
    categories: [],
    mediaTypes: [],
    mediaFiles: [],
    mediaFolders: [],
    seoAudit: { issues: [], total: 0, warn_count: 0, info_count: 0 },
    backups: [],
    preview: { sitemap_xml: '', robots_txt: '', sitemap_diff: '', robots_diff: '', stats: {} },
    openProjects: new Set(),
    activeTab: 'sitemap',
    previewTimer: null,
    previewSeq: 0,
    saving: false,
  };

  function esc(str) { return window.azuEsc(str); }

  function mediaLabel(type) {
    const found = state.mediaTypes.find((t) => t.id === type);
    return found ? found.label : type;
  }

  function toast(msg, isErr = false) {
    if (typeof window.azuToast === 'function') {
      window.azuToast(msg, Boolean(isErr));
    } else {
      console.log('[SEO Studio]', msg);
    }
  }

  async function confirmDialog(title, message, extraOpts) {
    if (typeof window.azuConfirmSafe === 'function') {
      return window.azuConfirmSafe(message, Object.assign({ title }, extraOpts || {}));
    }
    return window.confirm(`${title}\n\n${message}`);
  }

  async function apiFetch(url, opts = {}) {
    const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    if (state.token) headers['X-Seo-Token'] = state.token;
    const res = await fetch(url, { ...opts, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  function canonicalSeoJson(seoObj) {
    return JSON.stringify(seoObj || {});
  }

  function isDirty() {
    return canonicalSeoJson(state.seo) !== state.savedSeoJson;
  }

  let _applyingSeoHistory = false;
  let _seoHistoryCtrl = null;
  const seoHistory = (window.AzuHistory && typeof window.AzuHistory.create === 'function')
    ? window.AzuHistory.create({
        limit: 50,
        debounceMs: 250,
        onApply(snap) {
          if (!snap) return;
          _applyingSeoHistory = true;
          state.seo = JSON.parse(JSON.stringify(snap));
          renderAll();
          if (state.previewTimer) clearTimeout(state.previewTimer);
          state.previewTimer = setTimeout(runPreview, 120);
          _applyingSeoHistory = false;
        },
        onChange(info) {
          if (_seoHistoryCtrl) _seoHistoryCtrl.sync(info);
        },
      })
    : null;

  function updateDirtyUI() {
    const dirty = isDirty();
    if (typeof window.azuSyncDirtyUI === 'function') {
      window.azuSyncDirtyUI({ badge: 'dirty-badge', discardBtn: 'btn-discard', dirty, disabled: state.saving });
    }
    const saveOnly = $('btn-save-only');
    if (saveOnly) saveOnly.disabled = !dirty || state.saving;
    const saveGen = $('btn-save-gen');
    if (saveGen) saveGen.disabled = state.saving;
  }

  function applyEvaluationPayload(data) {
    state.seo = data.seo;
    state.tree = data.tree || [];
    state.categories = data.categories || [];
    state.mediaTypes = data.media_types || [];
    state.mediaFiles = data.media_files || [];
    state.mediaFolders = data.media_folders || [];
    state.seoAudit = data.seo_audit || { issues: [], total: 0, warn_count: 0, info_count: 0 };
    state.preview = data.preview || state.preview;
  }

  function schedulePreview() {
    updateDirtyUI();
    if (!_applyingSeoHistory && seoHistory) {
      seoHistory.schedulePush(() => state.seo, '編輯 SEO 設定');
    }
    if (state.previewTimer) clearTimeout(state.previewTimer);
    state.previewTimer = setTimeout(runPreview, 180);
  }

  async function runPreview() {
    state.previewTimer = null;
    const seq = ++state.previewSeq;
    try {
      const data = await apiFetch('/api/preview', {
        method: 'POST',
        body: JSON.stringify({ seo: state.seo }),
      });
      if (seq !== state.previewSeq) return;
      applyEvaluationPayload(data);
      renderAll({ skipFormSync: true });
      if ($('inp-test-path').value.trim()) {
        runPathTest();
      }
    } catch (err) {
      if (seq !== state.previewSeq) return;
      toast(`即時預覽失敗：${err.message}`, true);
    }
  }

  function applyStatePayload(data, { preserveOpen = false } = {}) {
    if (data.token) state.token = data.token;
    if (data.digest) state.digest = data.digest;
    if (data.site_url) state.siteUrl = data.site_url;
    applyEvaluationPayload(data);
    state.savedSeoJson = canonicalSeoJson(data.seo);
    if (seoHistory) seoHistory.reset(state.seo, '已同步');
    state.backups = data.backups || [];
    if (!preserveOpen && state.openProjects.size === 0) {
      state.tree.slice(0, 2).forEach((p) => state.openProjects.add(p.id));
    }
    renderAll();
  }

  function renderGlobalInputs() {
    const sm = state.seo.sitemap;
    const rb = state.seo.robots;
    $('sel-url-mode').value = sm.url_mode || 'spa';
    $('chk-include-wip').checked = Boolean(sm.include_wip);
    $('chk-include-projects').checked = Boolean(sm.include_projects);
    $('chk-block-ai').checked = Boolean(rb.block_ai_crawlers);
    $('chk-block-api').checked = Boolean(rb.block_api_share_pages);
  }

  function renderRuleWidgets() {
    renderCategoryExcludeChips();
    renderMediaPolicyMatrix();
    renderMediaFolderChips();
    renderBlockedExtensions();
    renderCustomAllow();
    renderCustomDisallow();
  }

  function renderCategoryExcludeChips() {
    const excluded = new Set((state.seo.sitemap.exclude_categories || []).map((c) => c.toLowerCase()));
    const box = $('cat-exclude-box');
    const grid = $('category-chip-grid');
    if (!state.categories.length) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    $('cat-exclude-count').textContent = excluded.size ? `已排除 ${excluded.size} 個分類` : '全部分類預設啟用';
    grid.innerHTML = state.categories.map((c) => {
      const active = excluded.has(c.id.toLowerCase());
      return `
        <button type="button" class="toggle-chip${active ? ' is-active' : ''}" data-cat-toggle="${esc(c.id)}" title="${active ? '點擊恢復收錄' : '點擊整批排除'}">
          <span>${esc(c.label)}</span>
          <span class="muted">(${c.projects}/${c.articles})</span>
        </button>
      `;
    }).join('');
  }

  function renderMediaPolicyMatrix() {
    const mp = state.seo.robots.media_policies || {};
    const matrix = $('media-policy-matrix');
    const types = state.mediaTypes;

    const totalMedia = types.reduce((acc, t) => acc + (t.total || 0), 0);
    const totalBlocked = types.reduce((acc, t) => acc + (t.blocked || 0), 0);
    $('media-matrix-summary').textContent = `全站偵測 ${totalMedia} 媒體檔（封鎖 ${totalBlocked} / 允許 ${totalMedia - totalBlocked}）`;

    matrix.innerHTML = types.map((t) => {
      const pol = mp[t.id] || (t.id === 'pdf' ? state.seo.robots.pdf_policy : 'allow') || 'allow';
      const extsStr = (t.extensions || []).join(' ');
      const countBadge = t.total
        ? `<span class="tag ${t.blocked === t.total ? 'is-ok' : (t.blocked > 0 ? 'is-warn' : 'is-lock')}">${t.blocked}/${t.total} 封鎖</span>`
        : '<span class="tag">0 檔</span>';
      return `
        <div class="media-policy-row">
          <div class="media-policy-meta">
            <span class="media-policy-label">${esc(t.label)}</span>
            ${countBadge}
            <span class="media-exts">${esc(extsStr)}</span>
          </div>
          <select class="azu-select" data-media-policy="${esc(t.id)}">
            <option value="block_all"${pol === 'block_all' ? ' selected' : ''}>全站封鎖</option>
            <option value="block_paths"${pol === 'block_paths' ? ' selected' : ''}>僅封鎖指定資料夾</option>
            <option value="allow"${pol === 'allow' ? ' selected' : ''}>全部允許</option>
          </select>
        </div>
      `;
    }).join('');
  }

  function renderMediaFolderChips() {
    const rb = state.seo.robots;
    const mp = rb.media_policies || {};
    const needsPaths = Object.values(mp).some((v) => v === 'block_paths') || rb.pdf_policy === 'block_paths';
    const box = $('media-paths-box');
    box.hidden = !needsPaths;
    if (!needsPaths) return;

    const selected = new Set([...(rb.blocked_media_paths || []), ...(rb.blocked_pdf_paths || [])]);
    const allFolders = Array.from(new Set([...state.mediaFolders, ...selected])).sort();
    $('media-folder-count').textContent = `偵測到 ${state.mediaFolders.length} 個目錄，已選 ${selected.size} 個`;

    const grid = $('media-folder-chips');
    if (!allFolders.length) {
      grid.innerHTML = '<div class="muted">目前尚未掃描到媒體資料夾，可在下方手動輸入。</div>';
      return;
    }
    grid.innerHTML = allFolders.map((folder) => {
      const active = selected.has(folder);
      return `<button type="button" class="toggle-chip is-mono${active ? ' is-active' : ''}" data-media-folder="${esc(folder)}">${esc(folder)}</button>`;
    }).join('');
  }

  function renderRuleChips(containerId, items, { emptyText, delAttr, chipClass = '', formatItem = (v) => v, title = '移除規則' }) {
    const list = $(containerId);
    if (!items.length) {
      list.innerHTML = `<span class="muted">${esc(emptyText)}</span>`;
      return;
    }
    const cls = chipClass ? `rule-chip ${chipClass}` : 'rule-chip';
    list.innerHTML = items.map((item, idx) => `
      <span class="${cls}">
        <span>${esc(formatItem(item))}</span>
        <button type="button" ${delAttr}="${idx}" title="${esc(title)}">×</button>
      </span>
    `).join('');
  }

  function renderBlockedExtensions() {
    renderRuleChips('blocked-ext-list', state.seo.robots.blocked_extensions || [], {
      emptyText: '尚未新增額外副檔名',
      delAttr: 'data-del-ext',
      formatItem: (ext) => `*${ext}$`,
      title: '移除副檔名',
    });
  }

  function renderCustomAllow() {
    renderRuleChips('custom-allow-list', state.seo.robots.custom_allow || [], {
      emptyText: '尚無白名單規則',
      delAttr: 'data-del-allow',
      chipClass: 'is-allow',
      title: '移除白名單',
    });
  }

  function renderCustomDisallow() {
    renderRuleChips('custom-disallow-list', state.seo.robots.custom_disallow || [], {
      emptyText: '尚無自訂規則',
      delAttr: 'data-del-disallow',
      title: '移除規則',
    });
  }

  function matchesFilter(node, query, filterMode) {
    if (query) {
      const hay = `${node.id} ${node.key} ${node.title} ${node.category || ''} ${node.category_label || ''}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    if (filterMode === 'included') return Boolean(node.included);
    if (filterMode === 'excluded') return !node.included;
    if (filterMode === 'override') return Boolean(node.override && ('include' in node.override || node.override.lastmod));
    if (filterMode === 'wip') return Boolean(node.is_wip);
    if (filterMode === 'locked') return Boolean(node.locked_excluded);
    return true;
  }

  function getFilteredTreeNodes() {
    const q = $('inp-tree-search').value.trim().toLowerCase();
    const mode = $('sel-tree-filter').value;
    const out = [];
    for (const proj of state.tree) {
      const projMatch = matchesFilter(proj, q, mode);
      const artMatches = (proj.articles || []).filter((a) => matchesFilter(a, q, mode));
      if (!projMatch && !artMatches.length) continue;
      out.push({ proj, projMatch, artMatches });
    }
    return out;
  }

  function renderNodeRow(node, isProject) {
    const statusTag = node.locked_excluded
      ? '<span class="tag is-lock">系統鎖定</span>'
      : node.included
        ? '<span class="tag is-ok">收錄</span>'
        : '<span class="tag is-warn">排除</span>';

    const reasonTags = (node.reasons || [])
      .map((r) => `<span class="tag">${esc(REASON_LABELS[r] || r)}</span>`)
      .join('');

    const overrideVal = node.override && typeof node.override.include === 'boolean'
      ? (node.override.include ? 'include' : 'exclude')
      : 'auto';

    const selectHtml = node.locked_excluded
      ? '<select class="azu-select" disabled title="安全底線鎖定，不可開啟"><option>鎖定排除</option></select>'
      : `<select class="azu-select" data-ov-key="${esc(node.key)}">
           <option value="auto"${overrideVal === 'auto' ? ' selected' : ''}>跟隨規則</option>
           <option value="include"${overrideVal === 'include' ? ' selected' : ''}>強制收錄</option>
           <option value="exclude"${overrideVal === 'exclude' ? ' selected' : ''}>手動排除</option>
         </select>`;

    const dateVal = (node.override && node.override.lastmod) ? node.override.lastmod : '';
    const datePlaceholder = node.default_lastmod || 'YYYY-MM-DD';
    const dateHtml = node.locked_excluded
      ? ''
      : `<input class="azu-input date-input" type="text" data-lm-key="${esc(node.key)}" value="${esc(dateVal)}" placeholder="${esc(datePlaceholder)}" title="選填：手動指定 lastmod (YYYY-MM-DD)，留空則沿用內容日期" />`;

    const toggleHtml = isProject
      ? `<button type="button" class="toggle-btn" data-toggle-proj="${esc(node.id)}" aria-label="展開或收合文章">${state.openProjects.has(node.id) ? '▾' : '▸'}</button>`
      : '';

    const catTag = isProject && node.category_label
      ? `<span class="tag">${esc(node.category_label)}</span>`
      : '';

    return `
      <div class="${isProject ? 'proj-row' : 'art-row'}">
        ${toggleHtml}
        <div class="item-main">
          <div class="item-title-line">
            <span class="item-title">${esc(node.title)}</span>
            <span class="item-id">${esc(node.id)}</span>
            ${catTag}
            ${statusTag}
            ${reasonTags}
          </div>
        </div>
        <div class="item-controls">
          ${dateHtml}
          ${selectHtml}
        </div>
      </div>
    `;
  }

  function renderTree() {
    const q = $('inp-tree-search').value.trim().toLowerCase();
    const mode = $('sel-tree-filter').value;
    const container = $('content-tree');
    const filtered = getFilteredTreeNodes();
    const htmlParts = [];
    let visibleCount = 0;

    for (const { proj, projMatch, artMatches } of filtered) {
      visibleCount += 1 + artMatches.length;
      const isOpen = state.openProjects.has(proj.id) || Boolean(q || mode !== 'all');
      const artsToShow = (q || mode !== 'all') && !projMatch ? artMatches : (proj.articles || []);
      const artHtml = isOpen && artsToShow.length
        ? `<div class="art-list">${artsToShow.map((a) => renderNodeRow(a, false)).join('')}</div>`
        : '';

      htmlParts.push(`
        <div class="proj-node${isOpen ? ' is-open' : ''}">
          ${renderNodeRow(proj, true)}
          ${artHtml}
        </div>
      `);
    }

    container.innerHTML = htmlParts.length
      ? htmlParts.join('')
      : '<div class="empty-state">沒有符合篩選條件的專案或文章。</div>';

    const ovCount = Object.keys(state.seo.sitemap.overrides || {}).length;
    $('tree-summary').textContent = `顯示 ${visibleCount} 項｜手動覆寫 ${ovCount} 項`;
  }

  function renderPreview() {
    const st = state.preview.stats || {};
    $('stats-pill').textContent =
      `收錄 ${st.total_urls ?? 0} 網址（專案 ${st.project_urls ?? 0} / 文章 ${st.article_urls ?? 0}）｜媒體封鎖 ${st.media_blocked ?? 0}/${st.media_total ?? 0}`;

    $('code-sitemap').textContent = state.preview.sitemap_xml || '';
    $('code-robots').textContent = state.preview.robots_txt || '';

    renderMediaAudit();
    renderSeoAudit();
    renderDiffTab();
  }

  function getFilteredMediaFiles() {
    const typeFilter = $('sel-media-type').value;
    const statusFilter = $('sel-media-status').value;
    const q = $('inp-media-search').value.trim().toLowerCase();
    return state.mediaFiles.filter((m) => {
      if (typeFilter !== 'all' && m.type !== typeFilter) return false;
      if (statusFilter === 'blocked' && !m.blocked) return false;
      if (statusFilter === 'allowed' && m.blocked) return false;
      if (q && !m.path.toLowerCase().includes(q) && !m.ext.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function renderMediaAudit() {
    const filtered = getFilteredMediaFiles();
    $('tab-media-badge').textContent = String(state.mediaFiles.length);
    const list = $('media-audit-list');
    if (!filtered.length) {
      list.innerHTML = '<div class="empty-state">沒有符合篩選條件的媒體檔案。</div>';
      return;
    }
    list.innerHTML = filtered.map((m) => `
      <div class="pdf-row">
        <div class="media-row-main">
          <span class="tag">${esc(mediaLabel(m.type))}</span>
          <code class="media-row-path">${esc(m.path)}</code>
        </div>
        <div>
          ${m.blocked
            ? `<span class="tag is-ok">已封鎖（${esc(m.matched_rule)}）</span>`
            : m.matched_type === 'allow'
              ? `<span class="tag is-warn">白名單允許（${esc(m.matched_rule)}）</span>`
              : '<span class="tag is-danger">允許索引</span>'}
        </div>
      </div>
    `).join('');
  }

  function renderSeoAudit() {
    const audit = state.seoAudit || { issues: [], total: 0, warn_count: 0 };
    $('tab-audit-badge').textContent = String(audit.total || 0);
    const list = $('seo-audit-list');
    if (!audit.issues || !audit.issues.length) {
      list.innerHTML = '<div class="empty-state">目前沒有偵測到 SEO 健檢問題。</div>';
      return;
    }
    list.innerHTML = audit.issues.map((item) => `
      <div class="audit-row">
        <div class="audit-row-head">
          <span class="tag ${item.severity === 'warn' ? 'is-warn' : 'is-lock'}">${item.severity === 'warn' ? '建議處理' : '提示'}</span>
          <span class="item-title">${esc(item.title)}</span>
          <code class="item-id">${esc(item.key)}</code>
        </div>
        <div class="audit-row-msg">${esc(item.message)}</div>
      </div>
    `).join('');
  }

  function countDiffStats(diffText) {
    let added = 0;
    let removed = 0;
    for (const line of String(diffText || '').split('\n')) {
      if (line.startsWith('+') && !line.startsWith('+++')) added += 1;
      else if (line.startsWith('-') && !line.startsWith('---')) removed += 1;
    }
    return { added, removed };
  }

  function renderDiffTab() {
    const diffs = [
      { title: 'sitemap.xml', text: state.preview.sitemap_diff || '' },
      { title: 'robots.txt', text: state.preview.robots_diff || '' },
    ].filter((d) => d.text);
    $('tab-diff-badge').textContent = String(diffs.length);

    const diffView = $('diff-view');
    if (!diffs.length) {
      diffView.innerHTML = '<div class="empty-state">目前預覽結果與磁碟上的 sitemap.xml / robots.txt 完全一致。</div>';
      return;
    }

    if (window.AzuDiffUI && typeof window.AzuDiffUI.renderFileDiffs === 'function') {
      const fileDiffs = diffs.map((d) => ({
        path: d.title,
        status: 'modified',
        has_changes: true,
        diff_text: d.text,
        ...countDiffStats(d.text),
      }));
      window.AzuDiffUI.renderFileDiffs(diffView, fileDiffs, { noInnerScroll: true });
      return;
    }

    diffView.innerHTML = diffs.map((d) => {
      const colored = d.text.split('\n').map((line) => {
        if (line.startsWith('+') && !line.startsWith('+++')) return `<span class="diff-add">${esc(line)}</span>`;
        if (line.startsWith('-') && !line.startsWith('---')) return `<span class="diff-del">${esc(line)}</span>`;
        return esc(line);
      }).join('\n');
      return `<div class="diff-block"><div class="diff-head">${esc(d.title)}</div><pre class="diff-pre">${colored}</pre></div>`;
    }).join('');
  }

  function renderAll({ skipFormSync = false } = {}) {
    if (!skipFormSync) {
      renderGlobalInputs();
    }
    renderRuleWidgets();
    renderTree();
    renderPreview();
    updateDirtyUI();
  }

  function mutateOverride(key, patch) {
    const ovs = state.seo.sitemap.overrides;
    const cur = Object.assign({}, ovs[key] || {});
    if ('include' in patch) {
      if (patch.include === null) delete cur.include;
      else cur.include = Boolean(patch.include);
    }
    if ('lastmod' in patch) {
      if (!patch.lastmod) delete cur.lastmod;
      else cur.lastmod = patch.lastmod;
    }
    if (Object.keys(cur).length) ovs[key] = cur;
    else delete ovs[key];
  }

  function normalizePathInput(raw, trailingSlash) {
    let val = String(raw || '').trim().replace(/\\/g, '/');
    if (!val) return '';
    if (!val.startsWith('/')) val = '/' + val;
    val = val.replace(/\/{2,}/g, '/');
    if (trailingSlash && !val.endsWith('/')) val += '/';
    return val;
  }

  async function runPathTest() {
    const raw = $('inp-test-path').value.trim();
    const out = $('test-path-result');
    if (!raw) {
      out.textContent = '';
      out.className = 'test-result muted';
      return;
    }
    try {
      const res = await apiFetch('/api/test-path', {
        method: 'POST',
        body: JSON.stringify({ path: raw, seo: state.seo }),
      });
      if (res.allowed) {
        out.textContent = res.matched_rule ? `允許（命中 Allow: ${res.matched_rule}）` : '允許抓取';
        out.className = 'test-result is-ok';
      } else {
        out.textContent = `已封鎖（命中 Disallow: ${res.matched_rule}）`;
        out.className = 'test-result is-danger';
      }
    } catch (err) {
      out.textContent = `測試失敗：${err.message}`;
      out.className = 'test-result is-danger';
    }
  }

  function bindRuleListEditor({ inputId, addBtnId, listId, delAttr, parse, getList, setList, render }) {
    const inputEl = $(inputId);
    const addItem = () => {
      const parsed = parse(inputEl.value);
      if (!parsed) return;
      const set = new Set([...(getList() || []), parsed]);
      setList(Array.from(set));
      inputEl.value = '';
      render();
      schedulePreview();
    };
    $(addBtnId).addEventListener('click', addItem);
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addItem();
      }
    });
    $(listId).addEventListener('click', (e) => {
      const idx = e.target.getAttribute(delAttr);
      if (idx === null) return;
      const list = [...(getList() || [])];
      list.splice(Number(idx), 1);
      setList(list);
      render();
      schedulePreview();
    });
  }

  function buildCopyTextForActiveTab() {
    if (state.activeTab === 'robots') return state.preview.robots_txt || '';
    if (state.activeTab === 'diff') {
      return [state.preview.sitemap_diff, state.preview.robots_diff].filter(Boolean).join('\n\n');
    }
    if (state.activeTab === 'media') {
      return getFilteredMediaFiles().map((m) => {
        const status = m.blocked
          ? `已封鎖 (${m.matched_rule})`
          : (m.matched_type === 'allow' ? `白名單允許 (${m.matched_rule})` : '允許索引');
        return `[${mediaLabel(m.type)}] ${m.path}\t${status}`;
      }).join('\n');
    }
    if (state.activeTab === 'audit') {
      const issues = (state.seoAudit && state.seoAudit.issues) || [];
      return issues.map((it) => {
        const lvl = it.severity === 'warn' ? '建議處理' : '提示';
        return `[${lvl}] ${it.key} | ${it.title} — ${it.message}`;
      }).join('\n');
    }
    return state.preview.sitemap_xml || '';
  }

  function bindEvents() {
    $('sel-url-mode').addEventListener('change', (e) => {
      state.seo.sitemap.url_mode = e.target.value;
      schedulePreview();
    });
    $('chk-include-wip').addEventListener('change', (e) => {
      state.seo.sitemap.include_wip = e.target.checked;
      schedulePreview();
    });
    $('chk-include-projects').addEventListener('change', (e) => {
      state.seo.sitemap.include_projects = e.target.checked;
      schedulePreview();
    });
    $('chk-block-ai').addEventListener('change', (e) => {
      state.seo.robots.block_ai_crawlers = e.target.checked;
      schedulePreview();
    });
    $('chk-block-api').addEventListener('change', (e) => {
      state.seo.robots.block_api_share_pages = e.target.checked;
      schedulePreview();
    });

    $('category-chip-grid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat-toggle]');
      if (!btn) return;
      const catId = btn.getAttribute('data-cat-toggle');
      const cur = new Set(state.seo.sitemap.exclude_categories || []);
      if (cur.has(catId)) cur.delete(catId);
      else cur.add(catId);
      state.seo.sitemap.exclude_categories = Array.from(cur);
      renderCategoryExcludeChips();
      schedulePreview();
    });

    $('media-policy-matrix').addEventListener('change', (e) => {
      const mtype = e.target.getAttribute('data-media-policy');
      if (!mtype) return;
      if (!state.seo.robots.media_policies) state.seo.robots.media_policies = {};
      state.seo.robots.media_policies[mtype] = e.target.value;
      if (mtype === 'pdf') state.seo.robots.pdf_policy = e.target.value;
      renderMediaFolderChips();
      schedulePreview();
    });

    $('media-folder-chips').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-media-folder]');
      if (!btn) return;
      const folder = btn.getAttribute('data-media-folder');
      const set = new Set([...(state.seo.robots.blocked_media_paths || []), ...(state.seo.robots.blocked_pdf_paths || [])]);
      if (set.has(folder)) set.delete(folder);
      else set.add(folder);
      const arr = Array.from(set).sort();
      state.seo.robots.blocked_media_paths = arr;
      state.seo.robots.blocked_pdf_paths = arr;
      renderMediaFolderChips();
      schedulePreview();
    });

    const addMediaPath = () => {
      const val = normalizePathInput($('inp-media-path').value, true);
      if (!val) return;
      const set = new Set([...(state.seo.robots.blocked_media_paths || []), ...(state.seo.robots.blocked_pdf_paths || []), val]);
      const arr = Array.from(set).sort();
      state.seo.robots.blocked_media_paths = arr;
      state.seo.robots.blocked_pdf_paths = arr;
      $('inp-media-path').value = '';
      renderMediaFolderChips();
      schedulePreview();
    };
    $('btn-add-media-path').addEventListener('click', addMediaPath);
    $('inp-media-path').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); addMediaPath(); }
    });

    bindRuleListEditor({
      inputId: 'inp-blocked-ext',
      addBtnId: 'btn-add-ext',
      listId: 'blocked-ext-list',
      delAttr: 'data-del-ext',
      parse: (rawVal) => {
        let raw = String(rawVal || '').trim().toLowerCase();
        if (!raw) return '';
        if (!raw.startsWith('.')) raw = '.' + raw;
        if (!/^\.[a-z0-9]{1,12}$/.test(raw)) {
          toast('副檔名格式需為英數字，例如 .psd 或 .json', true);
          return '';
        }
        return raw;
      },
      getList: () => state.seo.robots.blocked_extensions,
      setList: (arr) => { state.seo.robots.blocked_extensions = arr; },
      render: renderBlockedExtensions,
    });

    bindRuleListEditor({
      inputId: 'inp-custom-allow',
      addBtnId: 'btn-add-allow',
      listId: 'custom-allow-list',
      delAttr: 'data-del-allow',
      parse: (rawVal) => normalizePathInput(rawVal, false),
      getList: () => state.seo.robots.custom_allow,
      setList: (arr) => { state.seo.robots.custom_allow = arr; },
      render: renderCustomAllow,
    });

    bindRuleListEditor({
      inputId: 'inp-custom-disallow',
      addBtnId: 'btn-add-disallow',
      listId: 'custom-disallow-list',
      delAttr: 'data-del-disallow',
      parse: (rawVal) => normalizePathInput(rawVal, false),
      getList: () => state.seo.robots.custom_disallow,
      setList: (arr) => { state.seo.robots.custom_disallow = arr; },
      render: renderCustomDisallow,
    });

    $('inp-tree-search').addEventListener('input', renderTree);
    $('sel-tree-filter').addEventListener('change', renderTree);
    $('btn-expand-all').addEventListener('click', () => {
      state.tree.forEach((p) => state.openProjects.add(p.id));
      renderTree();
    });
    $('btn-collapse-all').addEventListener('click', () => {
      state.openProjects.clear();
      renderTree();
    });

    function batchApplyFiltered(includeFlag) {
      const filtered = getFilteredTreeNodes();
      let count = 0;
      for (const { proj, projMatch, artMatches } of filtered) {
        if (projMatch && !proj.locked_excluded) {
          mutateOverride(proj.key, { include: includeFlag });
          count += 1;
        }
        for (const a of artMatches) {
          if (!a.locked_excluded) {
            mutateOverride(a.key, { include: includeFlag });
            count += 1;
          }
        }
      }
      if (!count) {
        toast('目前篩選範圍沒有可變更的非鎖定項目');
        return;
      }
      schedulePreview();
      toast(`已將 ${count} 個項目批次設為「${includeFlag ? '強制收錄' : '手動排除'}」`);
    }

    $('btn-batch-include').addEventListener('click', () => batchApplyFiltered(true));
    $('btn-batch-exclude').addEventListener('click', () => batchApplyFiltered(false));

    $('btn-clear-overrides').addEventListener('click', async () => {
      if (!Object.keys(state.seo.sitemap.overrides || {}).length) return;
      if (!(await confirmDialog('清除手動覆寫', '確定要清除所有單篇收錄與日期覆寫，全部回復全站規則嗎？'))) return;
      state.seo.sitemap.overrides = {};
      schedulePreview();
    });

    $('content-tree').addEventListener('click', (e) => {
      const projId = e.target.getAttribute('data-toggle-proj');
      if (!projId) return;
      if (state.openProjects.has(projId)) state.openProjects.delete(projId);
      else state.openProjects.add(projId);
      renderTree();
    });

    $('content-tree').addEventListener('change', (e) => {
      const ovKey = e.target.getAttribute('data-ov-key');
      if (ovKey) {
        const val = e.target.value;
        mutateOverride(ovKey, { include: val === 'auto' ? null : val === 'include' });
        schedulePreview();
        return;
      }
      const lmKey = e.target.getAttribute('data-lm-key');
      if (lmKey) {
        const val = e.target.value.trim();
        if (val && !/^\d{4}-\d{2}-\d{2}$/.test(val)) {
          toast('lastmod 日期格式必須為 YYYY-MM-DD', true);
          return;
        }
        mutateOverride(lmKey, { lastmod: val });
        schedulePreview();
      }
    });

    $('btn-test-path').addEventListener('click', runPathTest);
    $('inp-test-path').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); runPathTest(); }
    });

    $('sel-media-type').addEventListener('change', renderMediaAudit);
    $('sel-media-status').addEventListener('change', renderMediaAudit);
    $('inp-media-search').addEventListener('input', renderMediaAudit);

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-tab');
        state.activeTab = tab;
        document.querySelectorAll('.tab-btn').forEach((b) => {
          const active = b.getAttribute('data-tab') === tab;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', String(active));
        });
        document.querySelectorAll('.tab-panel').forEach((panel) => {
          panel.classList.toggle('active', panel.id === `panel-${tab}`);
        });
      });
    });

    $('btn-copy-preview').addEventListener('click', () => {
      const text = buildCopyTextForActiveTab();
      if (!text) {
        toast('目前分頁沒有可複製的內容');
        return;
      }
      if (typeof window.azuCopyText === 'function') {
        window.azuCopyText(text);
        toast('已複製到剪貼簿');
      }
    });

    async function doSave(generate) {
      if (state.saving) return;
      if (state.previewTimer) {
        clearTimeout(state.previewTimer);
        state.previewTimer = null;
        await runPreview();
      }
      // 儲存前一律開啟 Diff 檢視確認視窗
      if (window.AzuDiffUI && typeof window.AzuDiffUI.openReviewModal === 'function') {
        const fileDiffs = [];
        const beforeSeoStr = state.savedSeoJson
          ? JSON.stringify(JSON.parse(state.savedSeoJson), null, 2)
          : '{}';
        const afterSeoStr = JSON.stringify(state.seo || {}, null, 2);
        if (beforeSeoStr !== afterSeoStr && typeof window.AzuDiffUI.buildLocalDiff === 'function') {
          const cfgDiff = window.AzuDiffUI.buildLocalDiff(beforeSeoStr, afterSeoStr, 'tools/config/site_config.json (seo)');
          if (cfgDiff && cfgDiff.has_changes) fileDiffs.push(cfgDiff);
        }
        if (generate) {
          [
            { title: 'sitemap.xml', text: (state.preview && state.preview.sitemap_diff) || '' },
            { title: 'robots.txt', text: (state.preview && state.preview.robots_diff) || '' },
          ].forEach((d) => {
            if (d.text) {
              fileDiffs.push({
                path: d.title,
                status: 'modified',
                has_changes: true,
                diff_text: d.text,
                ...countDiffStats(d.text),
              });
            }
          });
        }
        if (!fileDiffs.length && !generate) {
          toast('目前沒有設定變更可儲存');
          return;
        }
        const review = await window.AzuDiffUI.openReviewModal({
          title: generate ? '確認儲存 SEO 設定並重產檔案' : '確認僅儲存 SEO 設定',
          subtitle: fileDiffs.length
            ? `共 ${fileDiffs.length} 個檔案將更新（儲存前會自動備份 site_config.json）`
            : '設定與磁碟一致，將直接重新產生 sitemap.xml、robots.txt 與 feed.xml。',
          files: fileDiffs,
          confirmLabel: generate ? '確認儲存並重產' : '確認僅存設定',
          cancelLabel: '返回編輯',
        });
        if (!review || !review.confirmed) return;
      }

      state.previewSeq += 1;
      state.saving = true;
      updateDirtyUI();
      try {
        const res = await apiFetch('/api/save', {
          method: 'POST',
          body: JSON.stringify({ seo: state.seo, digest: state.digest, generate }),
        });
        applyStatePayload(res.state, { preserveOpen: true });
        if (generate && res.generated) {
          toast(`已儲存並更新 SEO 檔案（sitemap ${res.generated.sitemap.count} 網址）`);
        } else {
          toast('已儲存 SEO 設定至 site_config.json');
        }
      } finally {
        state.saving = false;
        updateDirtyUI();
      }
    }

    $('btn-save-only').addEventListener('click', async () => {
      try { await doSave(false); } catch (err) { toast(`儲存失敗：${err.message}`, true); }
    });
    $('btn-save-gen').addEventListener('click', async () => {
      try { await doSave(true); } catch (err) { toast(`儲存與產檔失敗：${err.message}`, true); }
    });
    if (window.azuBindHistoryControls && seoHistory) {
      _seoHistoryCtrl = window.azuBindHistoryControls({ history: seoHistory, undoBtn: 'btn-undo', redoBtn: 'btn-redo' });
    }
    if ($('btn-discard')) $('btn-discard').addEventListener('click', async () => {
      if (!isDirty()) return;
      if (!(await confirmDialog('捨棄未儲存變更', '確定要捨棄目前所有未儲存的 SEO 設定並還原至磁碟狀態？', { confirmText: '捨棄變更', cancelText: '取消', danger: true }))) return;
      state.seo = JSON.parse(state.savedSeoJson || '{}');
      if (seoHistory) seoHistory.reset(state.seo, '捨棄變更');
      renderAll();
      runPreview();
      toast('已捨棄未儲存變更');
    });
    if (window.azuInitUnifiedBackBtn) {
      window.azuInitUnifiedBackBtn('btn-back-hub', { isDirty });
    }
    if (window.azuBindSaveGuard) {
      window.azuBindSaveGuard({
        isDirty,
        isBlocked: () => Boolean(document.querySelector('.azu-diff-backdrop, dialog[open], #backup-modal:not([hidden])')),
        onSave: () => { doSave(true).catch((err) => toast(`儲存失敗：${err.message}`, true)); },
      });
    }

    const btnTheme = $('btn-theme');
    if (btnTheme) {
      const syncThemeBtn = (theme) => {
        const cur = theme || (window.azuToolsTheme ? window.azuToolsTheme.get() : 'dark');
        btnTheme.textContent = cur === 'dark' ? '淺色模式' : '深色模式';
      };
      syncThemeBtn();
      btnTheme.addEventListener('click', () => {
        if (window.azuToolsTheme) window.azuToolsTheme.toggle();
      });
      window.addEventListener('azu:theme-change', (e) => syncThemeBtn(e.detail));
    }

    $('btn-reload').addEventListener('click', async () => {
      if (isDirty() && !(await confirmDialog('放棄未儲存變更', '目前有未儲存的修改，確定要重新載入？'))) return;
      await loadInitial({ preserveOpen: true });
      toast('已重新載入最新狀態');
    });

    $('btn-backups').addEventListener('click', () => {
      const list = $('backup-list');
      if (!state.backups.length) {
        list.innerHTML = '<div class="empty-state">尚無備份紀錄</div>';
      } else {
        list.innerHTML = state.backups.map((b) => `
          <div class="backup-item">
            <code>${esc(b.name || b)}</code>
            <button type="button" class="azu-btn xs primary" data-restore-name="${esc(b.name || b)}">還原並重產</button>
          </div>
        `).join('');
      }
      $('backup-modal').hidden = false;
    });
    $('btn-close-backup').addEventListener('click', () => { $('backup-modal').hidden = true; });
    $('backup-list').addEventListener('click', async (e) => {
      const name = e.target.getAttribute('data-restore-name');
      if (!name) return;
      if (!(await confirmDialog('還原備份', `確定要還原備份 ${name} 並重新產生 SEO 檔案？`))) return;
      try {
        const res = await apiFetch('/api/restore', {
          method: 'POST',
          body: JSON.stringify({ name, generate: true }),
        });
        applyStatePayload(res.state, { preserveOpen: true });
        $('backup-modal').hidden = true;
        toast(`已還原備份 ${name}`);
      } catch (err) {
        toast(`還原失敗：${err.message}`, true);
      }
    });

    if (typeof window.azuBindSplitter === 'function') {
      window.azuBindSplitter({
        handle: $('seo-splitter'),
        target: document.documentElement,
        measureEl: $('pane-left'),
        cssVar: '--left-width',
        side: 'left',
        min: 320,
        max: 980,
        storageKey: 'azu_seo_studio_left_w',
      });
    }


  }

  async function loadInitial(opts = {}) {
    try {
      const data = await apiFetch('/api/state');
      applyStatePayload(data, opts);
    } catch (err) {
      toast(`載入失敗：${err.message}`, true);
    }
  }

  bindEvents();
  loadInitial();
})();
