/* Azustock Content Studio — Phase 4 編輯效率工具前端模組
 * 涵蓋：標籤自動補全、跨專案標籤批次改名、跨文章搜尋取代（Diff 預覽與整批還原）、
 *       站內文章與標題錨點選擇器、內容健康度檢查面板。
 */
(function () {
  'use strict';
  if (window.__AZU_STUDIO_TOOLS_INIT__) return;
  window.__AZU_STUDIO_TOOLS_INIT__ = true;

  const $id = (id) => document.getElementById(id);
  const esc = (s) => (typeof window.azuEscapeHtml === 'function' ? window.azuEscapeHtml(s) : String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c])));

  function notify(msg, isError = false) {
    if (typeof window.toast === 'function') {
      window.toast(msg, isError);
    } else if (typeof toast === 'function') {
      toast(msg, isError);
    } else {
      console[isError ? 'error' : 'log']('[StudioTools]', msg);
    }
  }

  async function reqGet(url) {
    const res = await fetch(url, { credentials: 'same-origin' });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  async function reqPost(url, payload) {
    if (typeof apiPost === 'function') return apiPost(url, payload);
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Content-Studio-Token': window.__AZU_CSRF_TOKEN__ || '',
      },
      body: JSON.stringify(payload || {}),
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  let diffStylesReady = false;
  function renderUnifiedDiff(diffText) {
    if (window.AzuDiffUI && typeof window.AzuDiffUI.renderDiffHtml === 'function') {
      if (!diffStylesReady && typeof window.AzuDiffUI.renderFileDiffs === 'function') {
        window.AzuDiffUI.renderFileDiffs(null, []);
        diffStylesReady = true;
      }
      return window.AzuDiffUI.renderDiffHtml(diffText || '');
    }
    return `<pre class="st-diff-fallback">${esc(diffText || '(無差異)')}</pre>`;
  }

  function renderBatchDiffList(out, items, { summaryText, badgeFor, confirmText, onApply }) {
    out.innerHTML = `
      <div class="st-row st-meta">
        <span>${esc(summaryText)}</span>
        <span class="st-spacer"></span>
        <button type="button" class="btn small primary st-apply-batch-btn">套用已勾選檔案</button>
      </div>
      ${items.map((it) => `
        <details class="st-card" open>
          <summary class="st-card-head">
            <label class="st-check-lbl" onclick="event.stopPropagation()">
              <input type="checkbox" class="st-batch-cb" value="${esc(it.rel_path)}" checked />
              <span class="st-mono">${esc(it.rel_path)}</span>
            </label>
            <span class="pill">${esc(badgeFor(it))}</span>
          </summary>
          <div class="st-diff-box">${renderUnifiedDiff(it.diff)}</div>
        </details>
      `).join('')}
    `;
    out.querySelector('.st-apply-batch-btn').addEventListener('click', async () => {
      const selected = Array.from(out.querySelectorAll('.st-batch-cb:checked')).map((c) => c.value);
      if (!selected.length) { notify('請至少勾選一個檔案', true); return; }
      if (!(await window.azuConfirm(confirmText(selected)))) return;
      try {
        const done = await onApply(selected);
        await refreshStudioAfterBatch(done);
        out.innerHTML = `<div class="st-empty">已更新 ${done.updated_count} 個檔案（整批備份：${esc(done.batch_backup)}）。</div>`;
      } catch (e) { notify(e.message, true); }
    });
  }

  async function refreshStudioAfterBatch(res) {
    try {
      if (res && res.tree && typeof renderTree === 'function') {
        treeData = res.tree; // eslint-disable-line no-undef
        renderTree(); // eslint-disable-line no-undef
      } else if (typeof fetchTree === 'function') {
        await fetchTree(); // eslint-disable-line no-undef
      }
      if (typeof currentItem !== 'undefined' && currentItem && typeof isDirty !== 'undefined' && !isDirty && typeof selectItem === 'function') {
        await selectItem(currentItem.rel_path); // eslint-disable-line no-undef
      }
    } catch (e) {
      console.warn('[StudioTools] 重新整理目錄失敗:', e);
    }
    refreshTagsDatalist();
  }

  // ---- 共用彈窗外殼 ----
  let activeModal = null;
  let activeModalCleanups = [];
  function closeModal() {
    activeModalCleanups.forEach((fn) => { try { fn(); } catch {} });
    activeModalCleanups = [];
    if (activeModal) {
      activeModal.remove();
      activeModal = null;
    }
  }
  function openModal(title, bodyHtml, { wide = false } = {}) {
    closeModal();
    const backdrop = document.createElement('div');
    backdrop.className = 'st-backdrop';
    backdrop.innerHTML = `
      <div class="st-dialog ${wide ? 'is-wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="st-head">
          <h3>${esc(title)}</h3>
          <button type="button" class="btn small icon-btn st-close" aria-label="關閉">×</button>
        </div>
        <div class="st-body">${bodyHtml}</div>
      </div>
    `;
    backdrop.querySelector('.st-close').addEventListener('click', closeModal);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(); });
    document.body.appendChild(backdrop);
    activeModal = backdrop;
    return backdrop;
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeModal) {
      e.stopPropagation();
      closeModal();
    }
  });

  // ---- 1. 標籤自動補全 (GET /api/tags) ----
  let cachedTags = [];
  async function refreshTagsDatalist() {
    try {
      const data = await reqGet('/api/tags');
      cachedTags = data.tags || [];
      window.azuStudioTagsCatalog = cachedTags;
      window.dispatchEvent(new CustomEvent('azu:studio-tags-loaded', { detail: cachedTags }));
    } catch (e) {
      console.warn('[StudioTools] 讀取標籤目錄失敗:', e);
    }
  }

  // ---- 2 & 3. 跨文章搜尋取代 ＋ 跨專案標籤批次改名 ＋ 批次還原 ----
  function openBatchToolsModal(initialTab = 'search') {
    const modal = openModal('批次工具（搜尋取代／標籤改名／還原）', `
      <div class="st-tabs" role="tablist">
        <button type="button" class="btn small st-tab ${initialTab === 'search' ? 'primary' : ''}" data-tab="search">跨文章搜尋取代</button>
        <button type="button" class="btn small st-tab ${initialTab === 'tags' ? 'primary' : ''}" data-tab="tags">標籤批次改名</button>
        <button type="button" class="btn small st-tab ${initialTab === 'restore' ? 'primary' : ''}" data-tab="restore">批次備份還原</button>
      </div>
      <div id="stTabMount"></div>
    `, { wide: true });

    const mount = modal.querySelector('#stTabMount');
    const setTab = (tab) => {
      modal.querySelectorAll('.st-tab').forEach((b) => b.classList.toggle('primary', b.dataset.tab === tab));
      if (tab === 'search') renderSearchReplaceTab(mount);
      else if (tab === 'tags') renderTagRenameTab(mount);
      else renderBatchRestoreTab(mount);
    };
    modal.querySelectorAll('.st-tab').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
    setTab(initialTab);
  }

  function renderSearchReplaceTab(mount) {
    mount.innerHTML = `
      <div class="st-form-grid">
        <label class="st-field"><span>搜尋條件</span><input class="inp" id="stSrQuery" placeholder="輸入關鍵字或正規表達式…" /></label>
        <label class="st-field"><span>取代為</span><input class="inp" id="stSrReplace" placeholder="取代內容（可留空）" /></label>
        <label class="st-field"><span>專案路徑篩選（選填）</span><input class="inp" id="stSrProj" placeholder="例如 02_story 或 storyOFdiary" /></label>
        <label class="st-field"><span>檔案範圍</span>
          <select class="sel" id="stSrScope">
            <option value="all">全部（Markdown + detail.json）</option>
            <option value="md">僅 Markdown（.md）</option>
            <option value="detail">僅設定檔（detail.json）</option>
          </select>
        </label>
      </div>
      <div class="st-row">
        <label class="toggle"><input type="checkbox" id="stSrRegex" /> 正規表達式 (Regex)</label>
        <label class="toggle"><input type="checkbox" id="stSrCase" /> 區分大小寫</label>
        <label class="toggle"><input type="checkbox" id="stSrExCode" checked /> 排除程式碼區塊</label>
        <span class="st-spacer"></span>
        <button type="button" class="btn small" id="stSrSearchBtn">僅搜尋</button>
        <button type="button" class="btn small primary" id="stSrPrevBtn">預覽 Diff</button>
      </div>
      <div id="stSrOut" class="st-out"><div class="st-empty">輸入關鍵字後可先「僅搜尋」或「預覽 Diff」。</div></div>
    `;
    const readParams = () => ({
      query: mount.querySelector('#stSrQuery').value,
      replacement: mount.querySelector('#stSrReplace').value,
      project_filter: mount.querySelector('#stSrProj').value,
      scope: mount.querySelector('#stSrScope').value,
      use_regex: mount.querySelector('#stSrRegex').checked,
      case_sensitive: mount.querySelector('#stSrCase').checked,
      exclude_code: mount.querySelector('#stSrExCode').checked,
    });
    const out = mount.querySelector('#stSrOut');

    mount.querySelector('#stSrSearchBtn').addEventListener('click', async () => {
      try {
        out.innerHTML = '<div class="st-empty">搜尋中…</div>';
        const res = await reqPost('/api/search', readParams());
        if (!res.items.length) {
          out.innerHTML = `<div class="st-empty">已掃描 ${res.scanned_files} 檔，沒有符合項目。</div>`;
          return;
        }
        out.innerHTML = `
          <div class="st-meta">已掃描 ${res.scanned_files} 檔 · 命中 ${res.matched_files} 檔（共 ${res.total_matches} 處）</div>
          ${res.items.map((it) => `
            <div class="st-card">
              <div class="st-card-head">
                <span class="st-mono">${esc(it.rel_path)}</span>
                <div class="st-row-tight">
                  <span class="pill">${it.match_count} 處</span>
                  <button type="button" class="btn small st-jump" data-rel="${esc(it.item_rel)}">開啟編輯</button>
                </div>
              </div>
              <div class="st-snips">
                ${it.snippets.map((s) => `<div><span class="st-lineno">L${s.line}</span> ${esc(s.text)}</div>`).join('')}
              </div>
            </div>
          `).join('')}
        `;
        out.querySelectorAll('.st-jump').forEach((b) => b.addEventListener('click', () => {
          closeModal();
          if (typeof selectItem === 'function') selectItem(b.dataset.rel); // eslint-disable-line no-undef
        }));
      } catch (e) {
        out.innerHTML = `<div class="st-err">${esc(e.message)}</div>`;
      }
    });

    mount.querySelector('#stSrPrevBtn').addEventListener('click', async () => {
      const params = readParams();
      try {
        out.innerHTML = '<div class="st-empty">計算差異中…</div>';
        const prev = await reqPost('/api/search/replace-preview', params);
        if (!prev.items.length) {
          out.innerHTML = `<div class="st-empty">已掃描 ${prev.scanned_files} 檔，沒有需要取代的變更。</div>`;
          return;
        }
        renderBatchDiffList(out, prev.items, {
          summaryText: `將修改 ${prev.matched_files} 檔（共 ${prev.total_matches} 處，寫入前自動建立單筆與整批備份）`,
          badgeFor: (it) => `${it.match_count} 處`,
          confirmText: (sel) => `確定套用取代至 ${sel.length} 個檔案？`,
          onApply: async (selected) => {
            const done = await reqPost('/api/search/replace-apply', { ...params, selected_paths: selected });
            notify(`已完成取代 ${done.updated_count} 檔（${done.total_replacements} 處），備份：${done.batch_backup}`);
            return done;
          },
        });
      } catch (e) {
        out.innerHTML = `<div class="st-err">${esc(e.message)}</div>`;
      }
    });
  }

  function renderTagRenameTab(mount) {
    mount.innerHTML = `
      <div class="st-form-grid">
        <label class="st-field"><span>原標籤名稱</span><input class="inp" id="stTagOld" placeholder="輸入關鍵字篩選或選擇原標籤" autocomplete="off" /></label>
        <label class="st-field"><span>新標籤名稱</span><input class="inp" id="stTagNew" placeholder="輸入新標籤名稱" /></label>
        <label class="st-field"><span>路徑／標題篩選（選填）</span><input class="inp" id="stTagFilter" placeholder="留空代表全站" /></label>
        <label class="st-field"><span>套用範圍</span>
          <select class="sel" id="stTagKind">
            <option value="all">全部（detail.json + Markdown 徽章）</option>
            <option value="projects">僅專案 detail.json</option>
            <option value="articles">僅文章 detail.json</option>
            <option value="markdown">僅 Markdown 高光徽章</option>
          </select>
        </label>
      </div>
      <div class="st-row">
        <span class="st-meta">重用 <code>track_tags</code> 引擎，套用前會建立單筆與整批備份。</span>
        <span class="st-spacer"></span>
        <button type="button" class="btn small primary" id="stTagPrevBtn">預覽改名 Diff</button>
      </div>
      <div id="stTagOut" class="st-out"><div class="st-empty">輸入新舊標籤後點擊「預覽改名 Diff」。</div></div>
    `;
    const toComboItems = (list) => (list || []).map((t) => ({
      value: t.name,
      label: t.name,
      meta: `${t.is_system ? '系統 · ' : ''}${t.count}`,
    }));
    const oldInp = mount.querySelector('#stTagOld');
    let oldCombo = null;
    if (oldInp && typeof window.azuCreateCombobox === 'function') {
      oldCombo = window.azuCreateCombobox(oldInp, {
        items: toComboItems(cachedTags),
        emptyText: '找不到符合的標籤',
      });
      activeModalCleanups.push(() => { if (oldCombo) oldCombo.destroy(); });
    }
    if (!cachedTags.length) {
      refreshTagsDatalist().then(() => {
        if (oldCombo) oldCombo.setItems(toComboItems(cachedTags));
      });
    }
    const out = mount.querySelector('#stTagOut');
    mount.querySelector('#stTagPrevBtn').addEventListener('click', async () => {
      const params = {
        old_tag: mount.querySelector('#stTagOld').value.trim(),
        new_tag: mount.querySelector('#stTagNew').value.trim(),
        file_filter: mount.querySelector('#stTagFilter').value.trim(),
        kind: mount.querySelector('#stTagKind').value,
      };
      try {
        out.innerHTML = '<div class="st-empty">掃描標籤中…</div>';
        const prev = await reqPost('/api/tags/rename-preview', params);
        if (!prev.items.length) {
          out.innerHTML = '<div class="st-empty">找不到需要改名的標籤項目。</div>';
          return;
        }
        renderBatchDiffList(out, prev.items, {
          summaryText: `共影響 ${prev.count} 個檔案（${prev.old_tag} → ${prev.new_tag}）`,
          badgeFor: (it) => it.kind,
          confirmText: (sel) => `確定將 ${sel.length} 個檔案中的「${params.old_tag}」改為「${params.new_tag}」？`,
          onApply: async (selected) => {
            const done = await reqPost('/api/tags/rename-apply', { ...params, selected_paths: selected });
            notify(`已完成標籤改名 ${done.updated_count} 檔，備份：${done.batch_backup}`);
            return done;
          },
        });
      } catch (e) {
        out.innerHTML = `<div class="st-err">${esc(e.message)}</div>`;
      }
    });
  }

  async function renderBatchRestoreTab(mount) {
    mount.innerHTML = '<div class="st-empty">載入批次備份清單…</div>';
    try {
      const data = await reqGet('/api/batch-backups');
      const list = data.items || [];
      if (!list.length) {
        mount.innerHTML = '<div class="st-empty">尚無批次修改交易備份。</div>';
        return;
      }
      mount.innerHTML = `<div class="st-out">${list.map((b) => `
        <div class="st-card">
          <div class="st-card-head">
            <div>
              <strong>${esc(b.label)}</strong>
              <div class="st-meta st-mono">${esc(b.name)} · ${b.count} 檔</div>
            </div>
            <button type="button" class="btn small st-restore-btn" data-name="${esc(b.name)}">整批還原</button>
          </div>
        </div>
      `).join('')}</div>`;
      mount.querySelectorAll('.st-restore-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!(await window.azuConfirm(`確定整批還原備份 ${btn.dataset.name}？`))) return;
          try {
            const res = await reqPost('/api/batch-restore', { name: btn.dataset.name });
            notify(`已還原 ${res.restored_count} 個檔案`);
            await refreshStudioAfterBatch(res);
          } catch (e) { notify(e.message, true); }
        });
      });
    } catch (e) {
      mount.innerHTML = `<div class="st-err">${esc(e.message)}</div>`;
    }
  }

  // ---- 4. 站內文章與標題錨點選擇器 (GET /api/anchors) ----
  async function openAnchorPickerModal() {
    const modal = openModal('插入站內文章／錨點連結', `
      <div class="st-form-grid">
        <label class="st-field"><span>篩選專案或文章</span><input class="inp" id="stAncFilter" placeholder="輸入標題或 ID 過濾…" /></label>
        <label class="st-field"><span>目標項目</span><select class="sel" id="stAncTarget"><option value="">讀取中…</option></select></label>
      </div>
      <div id="stAncList" class="st-out"><div class="st-empty">選擇目標後將列出該文章的所有標題錨點。</div></div>
    `);
    const filterEl = modal.querySelector('#stAncFilter');
    const selEl = modal.querySelector('#stAncTarget');
    const listEl = modal.querySelector('#stAncList');

    let allItems = [];
    const renderOptions = () => {
      const q = filterEl.value.trim().toLowerCase();
      const filtered = allItems.filter((it) => !q || `${it.project_title} ${it.title} ${it.project_id} ${it.article_id}`.toLowerCase().includes(q));
      selEl.innerHTML = filtered.map((it) => {
        const lbl = it.kind === 'article' ? `${it.project_title} / ${it.title}` : `[專案] ${it.title}`;
        return `<option value="${esc(it.rel_path)}">${esc(lbl)}</option>`;
      }).join('') || '<option value="">無符合項目</option>';
      loadTargetAnchors();
    };

    const insertMarkdown = (mdSnippet) => insertMarkdownSnippet(mdSnippet, '站內連結');

    const loadTargetAnchors = async () => {
      const rel = selEl.value;
      if (!rel) { listEl.innerHTML = '<div class="st-empty">請先選擇項目。</div>'; return; }
      try {
        listEl.innerHTML = '<div class="st-empty">解析標題錨點…</div>';
        const data = await reqGet('/api/anchors?path=' + encodeURIComponent(rel));
        const rows = [
          `<div class="st-card st-anc-row">
            <div><strong>（頁面頂部）${esc(data.title)}</strong><div class="st-meta st-mono">${esc(data.base_markdown)}</div></div>
            <button type="button" class="btn small primary" data-md="${esc(data.base_markdown)}">插入</button>
          </div>`,
          ...(data.headings || []).map((h) => `
            <div class="st-card st-anc-row" style="padding-left:${8 + (h.level - 1) * 14}px">
              <div><span class="pill">H${h.level}</span> ${esc(h.text)} <span class="st-lineno">L${h.line}</span><div class="st-meta st-mono">${esc(h.markdown)}</div></div>
              <button type="button" class="btn small" data-md="${esc(h.markdown)}">插入</button>
            </div>
          `),
        ];
        listEl.innerHTML = rows.join('');
        listEl.querySelectorAll('button[data-md]').forEach((b) => b.addEventListener('click', () => insertMarkdown(b.dataset.md)));
      } catch (e) {
        listEl.innerHTML = `<div class="st-err">${esc(e.message)}</div>`;
      }
    };

    try {
      const data = await reqGet('/api/anchors');
      allItems = data.items || [];
      renderOptions();
    } catch (e) {
      listEl.innerHTML = `<div class="st-err">${esc(e.message)}</div>`;
    }
    filterEl.addEventListener('input', renderOptions);
    selEl.addEventListener('change', loadTargetAnchors);
  }

  // ---- 5. 內容健康度檢查 (GET /api/audit) ----
  async function openAuditModal() {
    const modal = openModal('內容健康度檢查', '<div id="stAuditMount" class="st-empty">掃描所有專案與文章…</div>', { wide: true });
    const mount = modal.querySelector('#stAuditMount');
    try {
      const data = await reqGet('/api/audit');
      const s = data.summary || {};
      let activeCode = 'all';
      const labels = [
        ['all', '全部問題項目', s.items_with_issues || 0],
        ['missing_cover', '缺封面／遺失', s.missing_cover || 0],
        ['missing_description', '缺簡介', s.missing_description || 0],
        ['empty_tags', '空標籤', s.empty_tags || 0],
        ['expired_tag', '過期標籤', s.expired_tag || 0],
        ['invalid_date', '異常日期', s.invalid_date || 0],
        ['missing_markdown', '缺 Markdown', s.missing_markdown || 0],
      ];
      const render = () => {
        const rows = (data.items || []).filter((it) => activeCode === 'all' || it.issues.some((x) => x.code === activeCode));
        mount.className = '';
        mount.innerHTML = `
          <div class="st-meta" style="margin-bottom:8px">共掃描 ${s.scanned_items || 0} 個項目 · ${s.items_with_issues || 0} 個項目有提醒</div>
          <div class="st-tabs" style="margin-bottom:10px">
            ${labels.map(([code, lbl, cnt]) => `<button type="button" class="btn small ${activeCode === code ? 'primary' : ''}" data-code="${code}">${esc(lbl)} (${cnt})</button>`).join('')}
          </div>
          <div class="st-out">
            ${rows.length ? rows.map((it) => `
              <div class="st-card">
                <div class="st-card-head">
                  <div><span class="pill">${it.kind === 'article' ? '文章' : '專案'}</span> <strong>${esc(it.title)}</strong> <span class="st-meta st-mono">${esc(it.rel_path)}</span></div>
                  <button type="button" class="btn small st-jump" data-rel="${esc(it.rel_path)}">前往編輯</button>
                </div>
                <div class="st-issues">
                  ${it.issues.map((x) => `<span class="st-badge is-${esc(x.severity)}">${esc(x.message)}</span>`).join('')}
                </div>
              </div>
            `).join('') : '<div class="st-empty">此分類下沒有發現問題。</div>'}
          </div>
        `;
        mount.querySelectorAll('button[data-code]').forEach((b) => b.addEventListener('click', () => { activeCode = b.dataset.code; render(); }));
        mount.querySelectorAll('.st-jump').forEach((b) => b.addEventListener('click', () => {
          closeModal();
          if (typeof selectItem === 'function') selectItem(b.dataset.rel); // eslint-disable-line no-undef
        }));
      };
      render();
    } catch (e) {
      mount.innerHTML = `<div class="st-err">${esc(e.message)}</div>`;
    }
  }

  // ---- 共用：插入 Markdown 片段（支援原始碼與視覺積木游標） ----
  let _lastMdInput = null;
  function trackMdFocus() {
    const mdSec = $id('mdSection');
    if (!mdSec) return;
    mdSec.addEventListener('focusin', (e) => {
      const el = e.target;
      if (el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && (!el.type || el.type === 'text')))) {
        _lastMdInput = el;
      }
    });
  }

  function insertMarkdownSnippet(mdSnippet, label = '語法') {
    const rawTa = $id('f_md');
    let target = (rawTa && rawTa.style.display !== 'none') ? rawTa : null;
    if (!target && _lastMdInput && document.body.contains(_lastMdInput) && _lastMdInput.offsetParent !== null) {
      target = _lastMdInput;
    }
    if (target) {
      const start = target.selectionStart ?? target.value.length;
      const end = target.selectionEnd ?? target.value.length;
      target.value = target.value.slice(0, start) + mdSnippet + target.value.slice(end);
      target.selectionStart = target.selectionEnd = start + mdSnippet.length;
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.focus();
      notify(`已插入${label}至游標位置`);
      closeModal();
      return;
    }
    const copyPromise = (typeof window.azuCopyText === 'function')
      ? window.azuCopyText(mdSnippet)
      : (navigator.clipboard && navigator.clipboard.writeText
        ? navigator.clipboard.writeText(mdSnippet).then(() => true, () => false)
        : Promise.resolve(false));
    copyPromise.then((ok) => {
      if (ok) {
        notify(`已複製${label}至剪貼簿（請貼至目標段落）`);
        closeModal();
      } else {
        window.azuPrompt(`請複製以下${label}：`, mdSnippet, { title: `複製${label}` });
      }
    });
  }

  // ---- 4b. 插入站內 SVG 圖示選擇器 (直接讀取 window.AZU_SVGS) ----
  function openSvgPickerModal(explicitTarget) {
    const PRESET_COLORS = [
      { key: '', label: '跟隨文字', preview: 'currentColor' },
      { key: 'accent', label: '主題色', preview: '#38bdf8' },
      { key: 'ok', label: '成功綠', preview: '#10E781' },
      { key: 'warn', label: '警示橘', preview: '#FF9F1C' },
      { key: 'danger', label: '錯誤紅', preview: '#ef4444' },
      { key: 'purple', label: '紫色', preview: '#C77DFF' },
      { key: 'cyan', label: '青色', preview: '#00E5FF' },
      { key: 'muted', label: '淡灰', preview: '#9ca3af' },
    ];
    const modal = openModal('插入行內 SVG 圖示（支援字體縮放）', `
      <div class="st-svg-preview-bar">
        <div class="st-svg-sample">這是一段<span id="stSvgPreviewWrap" class="md-inline-svg"></span>範例文字</div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <code id="stSvgSnippetOut" class="st-mono" style="font-size:12px;">:svg[check]:</code>
          <button type="button" class="btn small primary" id="stSvgInsertBtn">插入圖示</button>
        </div>
      </div>
      <div class="st-svg-controls">
        <input class="inp" id="stSvgFilter" placeholder="搜尋圖示名稱（如 check、warning、sparkle…）" style="flex:1;min-width:180px;" />
        <select class="sel" id="stSvgSize" title="相對字體倍率（自動跟隨字體大小變換）">
          <option value="">1em（與文字同高）</option>
          <option value="0.85em">0.85em（略小）</option>
          <option value="1.15em">1.15em（略大）</option>
          <option value="1.35em">1.35em（強調）</option>
          <option value="1.6em">1.6em（標題級）</option>
        </select>
        <input type="color" id="stSvgColorPicker" value="#22c55e" title="自訂顏色" style="width:32px;height:28px;padding:1px;border:1px solid var(--border);border-radius:6px;background:transparent;cursor:pointer;" />
        <input class="inp st-mono" id="stSvgColorText" placeholder="色碼或語意色" style="width:110px;" />
      </div>
      <div class="st-swatch-row" id="stSvgSwatches" style="margin-bottom:10px;">
        ${PRESET_COLORS.map((c, idx) => `<button type="button" class="st-swatch${idx === 0 ? ' active' : ''}" data-color="${esc(c.key)}" data-preview="${esc(c.preview)}"><span class="st-swatch-dot" style="background:${esc(c.preview === 'currentColor' ? '#e5e7eb' : c.preview)};"></span>${esc(c.label)}</button>`).join('')}
      </div>
      <div id="stSvgGrid" class="st-svg-grid"><div class="st-empty">載入圖示庫…</div></div>
    `);

    const filterEl = modal.querySelector('#stSvgFilter');
    const sizeEl = modal.querySelector('#stSvgSize');
    const colorPicker = modal.querySelector('#stSvgColorPicker');
    const colorText = modal.querySelector('#stSvgColorText');
    const swatchRow = modal.querySelector('#stSvgSwatches');
    const gridEl = modal.querySelector('#stSvgGrid');
    const previewWrap = modal.querySelector('#stSvgPreviewWrap');
    const snippetOut = modal.querySelector('#stSvgSnippetOut');
    const insertBtn = modal.querySelector('#stSvgInsertBtn');

    let svgsMap = {};
    let selectedName = 'check';
    let selectedColor = '';
    let previewCssColor = 'currentColor';

    const buildSnippet = () => {
      const sz = sizeEl.value.trim();
      const col = selectedColor.trim();
      if (!col && !sz) return `:svg[${selectedName}]:`;
      if (col && !sz) return `:svg[${selectedName}|${col}]:`;
      return `:svg[${selectedName}|${col}|${sz}]:`;
    };

    const syncPreview = () => {
      const svg = svgsMap[selectedName] || '';
      previewWrap.innerHTML = svg;
      previewWrap.style.setProperty('--svg-color', previewCssColor || 'currentColor');
      previewWrap.style.setProperty('--svg-size', sizeEl.value.trim() || '1em');
      snippetOut.textContent = buildSnippet();
    };

    const doInsert = () => {
      const snip = buildSnippet();
      if (explicitTarget && typeof explicitTarget.value === 'string') {
        const s = explicitTarget.selectionStart ?? explicitTarget.value.length;
        const e = explicitTarget.selectionEnd ?? s;
        explicitTarget.value = explicitTarget.value.slice(0, s) + snip + explicitTarget.value.slice(e);
        explicitTarget.dispatchEvent(new Event('input', { bubbles: true }));
        explicitTarget.focus();
        try { explicitTarget.setSelectionRange(s + snip.length, s + snip.length); } catch {}
        closeModal();
        return;
      }
      insertMarkdownSnippet(snip, 'SVG 圖示');
      closeModal();
    };

    const renderGrid = () => {
      const q = filterEl.value.trim().toLowerCase();
      const keys = Object.keys(svgsMap).filter((k) => !q || k.toLowerCase().includes(q));
      if (!keys.length) {
        gridEl.innerHTML = '<div class="st-empty" style="grid-column:1/-1;">找不到符合的圖示。</div>';
        return;
      }
      if (!svgsMap[selectedName]) selectedName = keys[0];
      gridEl.innerHTML = keys.map((k) => `
        <button type="button" class="st-svg-item${k === selectedName ? ' active' : ''}" data-svg-key="${esc(k)}" title="${esc(k)}（雙擊直接插入）">
          <span class="st-svg-ico">${svgsMap[k]}</span>
          <span class="st-svg-name st-mono">${esc(k)}</span>
        </button>
      `).join('');
      gridEl.querySelectorAll('.st-svg-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedName = btn.dataset.svgKey;
          gridEl.querySelectorAll('.st-svg-item').forEach((b) => b.classList.toggle('active', b === btn));
          syncPreview();
        });
        btn.addEventListener('dblclick', () => {
          selectedName = btn.dataset.svgKey;
          doInsert();
        });
      });
      syncPreview();
    };

    swatchRow.querySelectorAll('.st-swatch').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedColor = btn.dataset.color || '';
        previewCssColor = btn.dataset.preview || 'currentColor';
        colorText.value = selectedColor;
        swatchRow.querySelectorAll('.st-swatch').forEach((b) => b.classList.toggle('active', b === btn));
        syncPreview();
      });
    });
    colorPicker.addEventListener('input', () => {
      selectedColor = colorPicker.value;
      previewCssColor = colorPicker.value;
      colorText.value = selectedColor;
      swatchRow.querySelectorAll('.st-swatch').forEach((b) => b.classList.remove('active'));
      syncPreview();
    });
    colorText.addEventListener('input', () => {
      selectedColor = colorText.value.trim();
      const matched = PRESET_COLORS.find((p) => p.key === selectedColor.toLowerCase());
      previewCssColor = matched ? matched.preview : (selectedColor || 'currentColor');
      swatchRow.querySelectorAll('.st-swatch').forEach((b) => b.classList.toggle('active', (b.dataset.color || '') === selectedColor.toLowerCase()));
      syncPreview();
    });
    sizeEl.addEventListener('change', syncPreview);
    filterEl.addEventListener('input', renderGrid);
    insertBtn.addEventListener('click', doInsert);

    const rawMap = (window.AZU_SVGS && typeof window.AZU_SVGS === 'object') ? window.AZU_SVGS : {};
    svgsMap = {};
    Object.keys(rawMap).forEach((k) => {
      const v = rawMap[k];
      const svgStr = typeof v === 'string' ? v : (Array.isArray(v) && typeof v[0] === 'string' ? v[0] : '');
      if (svgStr && svgStr.includes('<svg')) svgsMap[k] = svgStr;
    });
    if (!svgsMap[selectedName]) selectedName = Object.keys(svgsMap)[0] || '';
    renderGrid();
  }

  // ---- 綁定按鈕與樣式 ----
  const SNIPPETS_STORAGE_KEY = 'azu_cs_snippets_v1';
  const DEFAULT_SNIPPETS = [
    { id: 'def_hl', name: '重點高光框', body: ':::highlight UPDATED\n重點內容\n:::' },
    { id: 'def_det', name: '折疊詳細區塊', body: ':::details 點擊展開說明\n詳細內容\n:::' },
    { id: 'def_svg', name: '行內 SVG 註記', body: ':svg[info|var(--accent)|1.1em]: 補充說明' },
  ];
  function loadSnippets() {
    try {
      const raw = localStorage.getItem(SNIPPETS_STORAGE_KEY);
      if (!raw) return DEFAULT_SNIPPETS.slice();
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : DEFAULT_SNIPPETS.slice();
    } catch { return DEFAULT_SNIPPETS.slice(); }
  }
  function saveSnippets(list) {
    try { localStorage.setItem(SNIPPETS_STORAGE_KEY, JSON.stringify(list)); } catch {}
  }
  function getSelectedEditorText() {
    const rawTa = $id('f_md');
    const candidates = [
      (rawTa && rawTa.style.display !== 'none') ? rawTa : null,
      (_lastMdInput && document.body.contains(_lastMdInput) && _lastMdInput.offsetParent !== null) ? _lastMdInput : null,
      document.activeElement,
    ];
    for (const el of candidates) {
      if (el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') && el.selectionEnd > el.selectionStart) {
        return el.value.slice(el.selectionStart, el.selectionEnd);
      }
    }
    return String(window.getSelection ? window.getSelection().toString() : '');
  }
  function openSnippetsModal() {
    const prefillBody = getSelectedEditorText().trim();
    const body = `
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
        <input class="inp" id="stSnipSearch" placeholder="搜尋片段名稱或內容…" style="flex:1;" />
      </div>
      <div id="stSnipList" class="st-snip-list"></div>
      <div class="st-snip-add">
        <div style="font-size:12px;font-weight:700;margin-bottom:6px;color:var(--accent);">＋ 新增自訂片段（儲存在本機瀏覽器）</div>
        <input class="inp" id="stSnipName" placeholder="片段名稱（例如：章節結尾、角色備註）" style="margin-bottom:6px;" />
        <textarea class="ta compact" id="stSnipBody" rows="3" placeholder="輸入要重複使用的 Markdown 語法…"></textarea>
        <div style="display:flex;justify-content:flex-end;margin-top:6px;">
          <button type="button" class="btn small primary" id="stSnipAddBtn">儲存新片段</button>
        </div>
      </div>
    `;
    const modal = openModal('常用語法片段 (Snippets)', body);
    const searchEl = modal.querySelector('#stSnipSearch');
    const listEl = modal.querySelector('#stSnipList');
    const nameEl = modal.querySelector('#stSnipName');
    const bodyEl = modal.querySelector('#stSnipBody');
    if (prefillBody) bodyEl.value = prefillBody;
    let snippets = loadSnippets();
    const render = () => {
      const q = searchEl.value.trim().toLowerCase();
      const rows = snippets.filter((s) => !q || (s.name + ' ' + s.body).toLowerCase().includes(q));
      if (!rows.length) {
        listEl.innerHTML = '<div style="color:var(--muted);font-size:12px;padding:10px;">沒有符合條件的片段。</div>';
        return;
      }
      listEl.innerHTML = rows.map((s) => `
        <div class="st-snip-item" data-snip-id="${esc(s.id)}">
          <div class="st-snip-meta">
            <div class="st-snip-name">${esc(s.name)}</div>
            <pre class="st-snip-code">${esc(s.body)}</pre>
          </div>
          <div class="st-snip-acts">
            <button type="button" class="btn small primary" data-snip-ins="${esc(s.id)}">插入</button>
            <button type="button" class="btn small danger" data-snip-del="${esc(s.id)}" title="刪除此片段">×</button>
          </div>
        </div>`).join('');
    };
    listEl.addEventListener('click', (ev) => {
      const insBtn = ev.target.closest('[data-snip-ins]');
      if (insBtn) {
        const found = snippets.find((s) => s.id === insBtn.dataset.snipIns);
        if (found) {
          closeModal();
          insertMarkdownSnippet(found.body, `片段：${found.name}`);
        }
        return;
      }
      const delBtn = ev.target.closest('[data-snip-del]');
      if (delBtn) {
        snippets = snippets.filter((s) => s.id !== delBtn.dataset.snipDel);
        saveSnippets(snippets);
        render();
        notify('已刪除語法片段');
      }
    });
    modal.querySelector('#stSnipAddBtn').addEventListener('click', () => {
      const name = nameEl.value.trim();
      const txt = bodyEl.value;
      if (!name || !txt.trim()) { notify('請填寫片段名稱與內容', true); return; }
      snippets.unshift({ id: 'u_' + Date.now(), name, body: txt });
      saveSnippets(snippets);
      nameEl.value = '';
      bodyEl.value = '';
      render();
      notify(`已儲存片段：${name}`);
    });
    searchEl.addEventListener('input', render);
    render();
    searchEl.focus();
  }

  function wireUi() {
    const srBtn = $id('searchReplaceBtn');
    if (srBtn) srBtn.addEventListener('click', () => openBatchToolsModal('search'));
    const auditBtn = $id('auditHealthBtn');
    if (auditBtn) auditBtn.addEventListener('click', openAuditModal);
    const renameTagBtn = $id('batchRenameTagBtn');
    if (renameTagBtn) renameTagBtn.addEventListener('click', () => openBatchToolsModal('tags'));
    const ancBtn = $id('insertAnchorLinkBtn');
    if (ancBtn) ancBtn.addEventListener('click', openAnchorPickerModal);
    const svgBtn = $id('insertSvgIconBtn');
    if (svgBtn) svgBtn.addEventListener('click', () => openSvgPickerModal(null));
    const snipBtn = $id('insertSnippetBtn');
    if (snipBtn) snipBtn.addEventListener('click', openSnippetsModal);
    window.openSvgPickerForTarget = (el) => openSvgPickerModal(el || null);
    trackMdFocus();
    refreshTagsDatalist();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireUi);
  } else {
    wireUi();
  }
})();
