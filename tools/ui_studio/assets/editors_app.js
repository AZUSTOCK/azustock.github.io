function switchTab(name) {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
  if (name === 'diff') refreshDiff();
}

document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
document.getElementById('token-search').addEventListener('input', renderTokens);
document.querySelectorAll('#viewport-seg button').forEach(b => {
  b.onclick = () => {
    document.querySelectorAll('#viewport-seg button').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    previewWrap.style.width = b.dataset.w;
  };
});
document.getElementById('add-theme-btn').onclick = () => {
  const raw = prompt('輸入新主題 ID（小寫英文、數字、- 或 _，例如 sepia、forest）：');
  if (!raw) return;
  const id = raw.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(id)) return showToast('主題 ID 僅限小寫英文、數字、- 或 _，且須以英數開頭', true);
  if (state.themes[id]) return showToast(`主題「${id}」已存在`, true);
  const base = JSON.parse(JSON.stringify(state.themes[state.activeTheme] || state.themes.dark || {}));
  const schemeRaw = prompt('此主題的系統亮暗基底（輸入 dark 或 light）：', base['color-scheme'] || 'dark');
  if (!schemeRaw) return;
  const scheme = schemeRaw.trim().toLowerCase();
  if (scheme !== 'dark' && scheme !== 'light') return showToast('color-scheme 僅能為 dark 或 light', true);
  base['color-scheme'] = scheme;
  state.themes[id] = base;
  state.activeTheme = id;
  renderThemeSeg();
  renderTokens();
  updateDirtyBadge();
  syncIframePreview();
  showToast(`已新增主題「${id}」（基底：${scheme}），記得按「採用並寫入」保存`);
};

document.getElementById('del-theme-btn').onclick = () => {
  const id = state.activeTheme;
  if (CORE_THEMES.has(id)) return showToast('系統核心主題 dark / light 不可刪除', true);
  if (!confirm(`確定刪除自訂主題「${id}」？`)) return;
  delete state.themes[id];
  state.activeTheme = 'dark';
  renderThemeSeg();
  renderTokens();
  updateDirtyBadge();
  syncIframePreview();
  showToast(`已移除主題「${id}」，按「採用並寫入」生效`);
};

document.getElementById('export-theme-btn').onclick = () => {
  const id = state.activeTheme;
  const data = { [id]: state.themes[id] || {} };
  const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `theme_${id}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast(`已匯出 theme_${id}.json`);
};
document.getElementById('inspect-btn').onclick = () => setInspectMode(!state.inspecting);
document.getElementById('inspect-btn-2').onclick = () => setInspectMode(!state.inspecting);
document.getElementById('reload-iframe-btn').onclick = () => iframe.contentWindow.location.reload();
document.getElementById('refresh-diff-btn').onclick = refreshDiff;

document.getElementById('reset-btn').onclick = () => {
  pushHistorySnapshot('還原預覽');
  state.themes = JSON.parse(JSON.stringify(state.origThemes));
  state.rootVars = JSON.parse(JSON.stringify(state.origRootVars));
  state.rules = JSON.parse(JSON.stringify(state.origRules));
  state.htmlSlots = JSON.parse(JSON.stringify(state.origHtmlSlots));
  state.svgs = JSON.parse(JSON.stringify(state.origSvgs));
  state.svgReplacements = [];
  renderThemeSeg();
  renderTokens();
  renderRules();
  renderSlotPanel();
  renderSvgLibrary();
  updateDirtyBadge();
  iframe.contentWindow.location.reload();
  showToast('已還原預覽至目前檔案狀態');
};

document.getElementById('apply-rule-btn').onclick = () => {
  const sel = document.getElementById('sel-input').value.trim();
  if (!sel) return showToast('請先輸入或點選 CSS 選擇器', true);
  const decls = {};
  document.querySelectorAll('#quick-props input[data-prop]').forEach(inp => {
    const v = inp.value.trim();
    if (v) decls[inp.dataset.prop] = v;
  });
  for (const line of document.getElementById('custom-decls').value.split('\n')) {
    const clean = line.trim().replace(/;$/, '');
    if (!clean || !clean.includes(':')) continue;
    const idx = clean.indexOf(':');
    const p = clean.slice(0, idx).trim();
    const v = clean.slice(idx + 1).trim();
    if (p && v) decls[p] = v;
  }
  if (!Object.keys(decls).length) return showToast('請至少填寫一個 CSS 屬性', true);
  const existingIdx = state.rules.findIndex(r => r.selector === sel);
  if (existingIdx >= 0) state.rules[existingIdx] = { selector: sel, declarations: decls };
  else state.rules.push({ selector: sel, declarations: decls });
  renderRules();
  updateDirtyBadge();
  syncIframePreview();
  showToast(`已套用預覽規則：${sel}`);
};

document.getElementById('clear-editor-btn').onclick = () => {
  document.getElementById('sel-input').value = '';
  document.querySelectorAll('#quick-props input[data-prop]').forEach(inp => inp.value = '');
  document.getElementById('custom-decls').value = '';
};

document.getElementById('save-btn').onclick = async () => {
  try {
    const payload = buildPayload();
    if (window.AzuDiffUI && typeof window.AzuDiffUI.openReviewModal === 'function') {
      const pd = await api('/api/preview-diff', 'POST', payload);
      const pv = pd.previews || {};
      const specList = [
        ['cfg', 'tools/config/site_config.json', '主題與全站設定 (site_config.json)', 'json', pd.cfg_changed, pd.cfg_diff],
        ['svgs', 'tools/config/svgs.json', 'SVG 圖示庫 (svgs.json)', 'json', pd.svgs_changed, pd.svgs_diff],
        ['css', 'style.css', '樣式表 (style.css)', 'css', pd.css_changed, pd.css_diff],
        ['html', 'index_local.html', '本機首頁 HTML (index_local.html)', 'html', pd.html_changed, pd.html_diff],
        ['js', 'main.js', '前端主腳本 (main.js)', 'text', pd.js_changed, pd.js_diff],
      ];
      const items = [];
      for (const [key, relPath, title, pType, changed, diffStr] of specList) {
        if (!changed) continue;
        const pair = pv[key] || {};
        items.push({
          id: key,
          op: 'edit',
          title,
          relPath,
          previewType: pType,
          beforeText: pair.before,
          afterText: pair.after,
          fileDiffs: [{ path: relPath, status: 'updated', diff: diffStr || '' }],
        });
      }
      if (!items.length) return showToast('目前沒有任何需要寫入的變更');
      const review = await window.AzuDiffUI.openReviewModal({
        title: 'UI Live Studio — 變更審查（程式碼 Diff ＋ 預覽）',
        items,
        confirmText: '確認寫入並備份',
        cancelText: '取消',
      });
      if (!review) return;
      if (!review.accepted.length) {
        showToast('已全部保留原版，未寫入檔案');
        return;
      }
      const accIds = new Set(review.accepted.map(x => x.id));
      if (!accIds.has('svgs') && state.origSvgs) {
        payload.svgs = JSON.parse(JSON.stringify(state.origSvgs));
      }
      if (!accIds.has('css')) {
        payload.override_rules = JSON.parse(JSON.stringify(state.origRules || []));
        payload.root_vars = {};
      }
      if (!accIds.has('cfg') && state.origThemes) {
        payload.themes = JSON.parse(JSON.stringify(state.origThemes));
      }
      if (!accIds.has('html') && state.origHtmlSlots) {
        payload.html_slots = JSON.parse(JSON.stringify(state.origHtmlSlots));
      }
      if (!accIds.has('html') && !accIds.has('js')) {
        payload.svg_replacements = {};
      }
    }
    const res = await api('/api/save', 'POST', payload);
    if (!res.saved) return showToast('目前沒有任何需要寫入的變更');
    applyServerState(res.state);
    const note = res.minified ? '（已同步壓縮 .min）' : (res.minify_note ? `（${res.minify_note}）` : '');
    showToast(`已寫入檔案並備份 ${res.backup}${note}`);
  } catch (e) { showToast(e.message, true); }
};

iframe.addEventListener('load', () => {
  syncIframePreview();
  attachIframeInspector();
});

let _mtimeFails = 0;
const _mtimeTimer = setInterval(async () => {
  if (!document.getElementById('live-reload-chk').checked) return;
  try {
    const mtimes = await api('/api/mtime');
    _mtimeFails = 0;
    if (!state.lastMtimes) { state.lastMtimes = mtimes; return; }
    if (mtimes['main.js'] !== state.lastMtimes['main.js'] || mtimes['index_local.html'] !== state.lastMtimes['index_local.html']) {
      state.lastMtimes = mtimes;
      iframe.contentWindow.location.reload();
      return;
    }
    if (mtimes['style.css'] !== state.lastMtimes['style.css']) {
      state.lastMtimes = mtimes;
      const doc = iframe.contentDocument;
      const link = doc && doc.querySelector('link[rel="stylesheet"][href*="style.css"]');
      if (link) {
        const base = link.getAttribute('href').split('?')[0];
        link.setAttribute('href', `${base}?t=${Date.now()}`);
      }
    }
  } catch { _mtimeFails++; if (_mtimeFails >= 2) clearInterval(_mtimeTimer); }
}, 1500);


// === Theme JSON Import ===
document.getElementById('import-theme-btn').onclick = () => document.getElementById('import-theme-file').click();
document.getElementById('import-theme-file').addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const entries = Object.entries(parsed);
    if (!entries.length) throw new Error('JSON 內沒有主題資料');
    let imported = 0;
    for (const [id, vars] of entries) {
      if (!/^[a-z0-9][a-z0-9_-]*$/.test(id) || !vars || typeof vars !== 'object') continue;
      const merged = Object.assign({}, state.themes.dark || {}, vars);
      if (merged['color-scheme'] !== 'dark' && merged['color-scheme'] !== 'light') merged['color-scheme'] = 'dark';
      state.themes[id] = merged;
      state.activeTheme = id;
      imported++;
    }
    if (!imported) throw new Error('找不到合法的主題 ID（須為小寫英數、- 或 _）');
    renderThemeSeg();
    renderTokens();
    updateDirtyBadge();
    syncIframePreview();
    showToast(`已匯入 ${imported} 組主題，記得按「採用並寫入」保存`);
  } catch (err) {
    showToast(`匯入失敗：${err.message}`, true);
  }
});

// === Figma Motion Curve Editor ===
const motionState = { x1: 0.22, y1: 1.0, x2: 0.36, y2: 1.0 };
function renderBezierUI() {
  const { x1, y1, x2, y2 } = motionState;
  const px1 = (x1 * 100).toFixed(1), py1 = ((1 - y1) * 100).toFixed(1);
  const px2 = (x2 * 100).toFixed(1), py2 = ((1 - y2) * 100).toFixed(1);
  document.getElementById('bez-path').setAttribute('d', `M 0 100 C ${px1} ${py1}, ${px2} ${py2}, 100 0`);
  document.getElementById('bez-h1-line').setAttribute('x2', px1);
  document.getElementById('bez-h1-line').setAttribute('y2', py1);
  document.getElementById('bez-h2-line').setAttribute('x2', px2);
  document.getElementById('bez-h2-line').setAttribute('y2', py2);
  document.getElementById('bez-p1').setAttribute('cx', px1);
  document.getElementById('bez-p1').setAttribute('cy', py1);
  document.getElementById('bez-p2').setAttribute('cx', px2);
  document.getElementById('bez-p2').setAttribute('cy', py2);
  const bezStr = `cubic-bezier(${x1.toFixed(2)}, ${y1.toFixed(2)}, ${x2.toFixed(2)}, ${y2.toFixed(2)})`;
  document.getElementById('motion-bezier-label').textContent = bezStr;
  return bezStr;
}
function getMotionTransitionValue() {
  const prop = document.getElementById('motion-prop').value;
  const dur = document.getElementById('motion-dur').value;
  const delay = document.getElementById('motion-delay').value;
  const bez = renderBezierUI();
  return Number(delay) > 0 ? `${prop} ${dur}ms ${bez} ${delay}ms` : `${prop} ${dur}ms ${bez}`;
}
function replayMotionPreview() {
  const dur = Number(document.getElementById('motion-dur').value);
  const delay = Number(document.getElementById('motion-delay').value);
  const bez = renderBezierUI();
  const dot = document.getElementById('motion-dot');
  dot.style.transition = 'none';
  dot.style.transform = 'translateX(0px)';
  void dot.offsetWidth;
  dot.style.transition = `transform ${dur}ms ${bez} ${delay}ms`;
  dot.style.transform = `translateX(${Math.max(120, dot.parentElement.clientWidth - 26)}px)`;

  // Also replay subtle transform pulse on the selected element inside iframe
  const sel = document.getElementById('sel-input').value.trim();
  if (sel) {
    try {
      const target = iframe.contentDocument && iframe.contentDocument.querySelector(stripPseudos(sel));
      if (target) {
        target.animate(
          [{ transform: 'translateY(8px) scale(0.97)', opacity: 0.55 }, { transform: 'translateY(0) scale(1)', opacity: 1 }],
          { duration: dur, delay, easing: bez }
        );
      }
    } catch {}
  }
}
(function initBezierDrag() {
  const svg = document.getElementById('bezier-svg');
  let dragging = null;
  const onMove = (e) => {
    if (!dragging) return;
    const rect = svg.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, ((e.clientX - rect.left) / rect.width) * 1.2 - 0.1));
    const y = Math.min(1.6, Math.max(-0.6, 1 - (((e.clientY - rect.top) / rect.height) * 1.6 - 0.3)));
    if (dragging === 'p1') { motionState.x1 = x; motionState.y1 = y; }
    else { motionState.x2 = x; motionState.y2 = y; }
    renderBezierUI();
  };
  document.getElementById('bez-p1').addEventListener('pointerdown', () => { dragging = 'p1'; });
  document.getElementById('bez-p2').addEventListener('pointerdown', () => { dragging = 'p2'; });
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', () => { if (dragging) { dragging = null; replayMotionPreview(); } });
  renderBezierUI();
})();
document.querySelectorAll('#motion-presets button').forEach(btn => {
  btn.onclick = () => {
    const [x1, y1, x2, y2] = btn.dataset.bez.split(',').map(Number);
    Object.assign(motionState, { x1, y1, x2, y2 });
    renderBezierUI();
    replayMotionPreview();
  };
});
document.getElementById('motion-dur').addEventListener('input', (e) => {
  document.getElementById('motion-dur-val').textContent = e.target.value + 'ms';
});
document.getElementById('motion-delay').addEventListener('input', (e) => {
  document.getElementById('motion-delay-val').textContent = e.target.value + 'ms';
});
document.getElementById('motion-replay-btn').onclick = replayMotionPreview;
document.getElementById('motion-apply-sel-btn').onclick = () => {
  const sel = document.getElementById('sel-input').value.trim();
  if (!sel) return showToast('請先在預覽畫面點選元件或輸入選擇器', true);
  const trVal = getMotionTransitionValue();
  const inp = document.querySelector('#quick-props input[data-prop="transition"]');
  if (inp) inp.value = trVal;
  document.getElementById('apply-rule-btn').click();
  replayMotionPreview();
};
document.getElementById('motion-apply-root-btn').onclick = () => {
  if (!('--ease-smooth' in state.rootVars)) return showToast('style.css 的 :root 中找不到 --ease-smooth', true);
  state.rootVars['--ease-smooth'] = renderBezierUI();
  renderTokens();
  updateDirtyBadge();
  syncIframePreview();
  showToast('已更新全域 :root --ease-smooth 緩動曲線');
};

// === Visual Sliders for Selected Element ===
function upsertSinglePropOverride(sel, prop, val) {
  const existing = state.rules.find(r => r.selector === sel);
  if (existing) existing.declarations[prop] = val;
  else state.rules.push({ selector: sel, declarations: { [prop]: val } });
  renderRules();
  updateDirtyBadge();
  syncIframePreview();
}
document.querySelectorAll('#visual-sliders input[type="range"]').forEach(sl => {
  sl.addEventListener('input', () => {
    const sel = document.getElementById('sel-input').value.trim();
    const key = sl.dataset.sl;
    const unit = sl.dataset.unit || '';
    const valStr = sl.value + unit;
    sl.nextElementSibling.textContent = valStr;
    if (!sel) return;
    if (key === 'scale' || key === 'translateY') {
      const scVal = document.querySelector('#visual-sliders input[data-sl="scale"]').value;
      const yVal = document.querySelector('#visual-sliders input[data-sl="translateY"]').value;
      const tf = `translateY(${yVal}px) scale(${scVal})`;
      const inp = document.querySelector('#quick-props input[data-prop="transform"]');
      if (inp) inp.value = tf;
      upsertSinglePropOverride(sel, 'transform', tf);
    } else {
      const inp = document.querySelector(`#quick-props input[data-prop="${key}"]`);
      if (inp) inp.value = valStr;
      upsertSinglePropOverride(sel, key, valStr);
    }
  });
});

// === Static UI Slot Builder ===
const SLOT_LABELS = {
  'header-extra': 'header-extra（首頁標頭／社群圖示下方）',
  'profile-extra': 'profile-extra（Profile 引言區下方）',
  'footer-extra': 'footer-extra（頁尾致謝按鈕下方）',
};
function splitSlotBlocks(slotHtml) {
  const raw = String(slotHtml || '').trim();
  if (!raw) return [];
  const tpl = document.createElement('template');
  tpl.innerHTML = raw;
  return Array.from(tpl.content.children).map(el => el.outerHTML);
}
function escapeHtml(s) {
  return typeof window.azuEscapeHtml === 'function' ? window.azuEscapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function renderSlotPanel() {
  const sel = document.getElementById('slot-select');
  const names = Object.keys(state.htmlSlots || {});
  if (!names.length) {
    sel.innerHTML = '<option value="">（index_local.html 未偵測到插槽標記）</option>';
    document.getElementById('slot-blocks-list').innerHTML = '<div class="hint">尚無可用插槽</div>';
    document.getElementById('slot-count-badge').textContent = '0 個積木';
    return;
  }
  if (!names.includes(state.activeSlot)) state.activeSlot = names[0];
  sel.innerHTML = names.map(n => `<option value="${n}" ${n === state.activeSlot ? 'selected' : ''}>${SLOT_LABELS[n] || n}</option>`).join('');

  const blocks = splitSlotBlocks(state.htmlSlots[state.activeSlot]);
  document.getElementById('slot-count-badge').textContent = `${blocks.length} 個積木`;
  const box = document.getElementById('slot-blocks-list');
  box.innerHTML = '';
  if (!blocks.length) {
    box.innerHTML = '<div class="hint">此插槽目前為空，可從上方挑選站內積木加入。</div>';
    return;
  }
  let dragSlotIdx = -1;
  blocks.forEach((htmlStr, idx) => {
    const card = document.createElement('div');
    card.className = 'slot-block-card';
    card.draggable = true;
    card.innerHTML = `
      <div class="slot-block-head" style="cursor:grab;" title="可拖曳調整順序">
        <span class="rule-sel">:: 積木 #${idx + 1}</span>
        <div style="display:flex;gap:4px;">
          <button class="btn small" data-mv="-1" ${idx === 0 ? 'disabled' : ''}>↑</button>
          <button class="btn small" data-mv="1" ${idx === blocks.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="btn small danger" data-del="1">刪除</button>
        </div>
      </div>
      <pre class="rule-body">${escapeHtml(htmlStr)}</pre>`;
    card.querySelectorAll('button[data-mv]').forEach(b => {
      b.onclick = () => {
        const dir = Number(b.dataset.mv);
        const arr = splitSlotBlocks(state.htmlSlots[state.activeSlot]);
        const target = idx + dir;
        if (target < 0 || target >= arr.length) return;
        [arr[idx], arr[target]] = [arr[target], arr[idx]];
        state.htmlSlots[state.activeSlot] = arr.join('\n');
        renderSlotPanel();
        updateDirtyBadge();
        syncIframePreview();
      };
    });
    card.querySelector('button[data-del]').onclick = () => {
      const arr = splitSlotBlocks(state.htmlSlots[state.activeSlot]);
      arr.splice(idx, 1);
      state.htmlSlots[state.activeSlot] = arr.join('\n');
      renderSlotPanel();
      updateDirtyBadge();
      syncIframePreview();
    };
    card.addEventListener('dragstart', (e) => {
      if (e.target && e.target.closest('button, input, textarea')) { e.preventDefault(); return; }
      dragSlotIdx = idx;
      card.style.opacity = '0.42';
      if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(idx)); }
    });
    card.addEventListener('dragover', (e) => {
      if (dragSlotIdx < 0) return;
      e.preventDefault();
      const rect = card.getBoundingClientRect();
      const isTop = (e.clientY - rect.top) < rect.height / 2;
      box.querySelectorAll('.slot-block-card').forEach(c => { c.style.boxShadow = ''; });
      card.style.boxShadow = isTop ? 'inset 0 2px 0 0 var(--accent, #38bdf8)' : 'inset 0 -2px 0 0 var(--accent, #38bdf8)';
    });
    card.addEventListener('drop', (e) => {
      e.preventDefault();
      const from = dragSlotIdx;
      dragSlotIdx = -1;
      if (from < 0) return;
      const arr = splitSlotBlocks(state.htmlSlots[state.activeSlot]);
      const rect = card.getBoundingClientRect();
      let dest = ((e.clientY - rect.top) >= rect.height / 2) ? idx + 1 : idx;
      if (from < dest) dest -= 1;
      if (dest !== from && dest >= 0 && dest < arr.length) {
        const [moved] = arr.splice(from, 1);
        arr.splice(dest, 0, moved);
        state.htmlSlots[state.activeSlot] = arr.join('\n');
        renderSlotPanel();
        updateDirtyBadge();
        syncIframePreview();
      }
    });
    card.addEventListener('dragend', () => {
      dragSlotIdx = -1;
      box.querySelectorAll('.slot-block-card').forEach(c => { c.style.opacity = ''; c.style.boxShadow = ''; });
    });
    box.appendChild(card);
  });
}
document.getElementById('slot-select').addEventListener('change', (e) => {
  state.activeSlot = e.target.value;
  renderSlotPanel();
});
document.getElementById('block-type-select').addEventListener('change', (e) => {
  const isRaw = e.target.value === 'raw';
  document.getElementById('block-raw-input').style.display = isRaw ? 'block' : 'none';
  document.getElementById('block-label-input').style.display = isRaw ? 'none' : 'block';
  document.getElementById('block-extra-input').style.display = isRaw ? 'none' : 'block';
});
document.getElementById('add-slot-block-btn').onclick = () => {
  if (!state.activeSlot || !(state.activeSlot in state.htmlSlots)) return showToast('沒有可用的目標插槽', true);
  const type = document.getElementById('block-type-select').value;
  const label = document.getElementById('block-label-input').value.trim();
  const extra = document.getElementById('block-extra-input').value.trim();
  let snippet = '';
  if (type === 'btn') {
    if (!label) return showToast('請輸入按鈕文字', true);
    const href = extra || '#';
    const ext = /^https?:\/\//i.test(href) ? ' target="_blank" rel="noopener noreferrer"' : '';
    snippet = `<div style="display:flex;justify-content:center;margin-top:0.75rem;"><a class="footer-btn" href="${escapeHtml(href)}"${ext} style="text-decoration:none;">${escapeHtml(label)}</a></div>`;
  } else if (type === 'tag') {
    if (!label) return showToast('請輸入徽章文字', true);
    snippet = `<span class="tag"${extra ? ` data-tooltip="${escapeHtml(extra)}"` : ''}>${escapeHtml(label)}</span>`;
  } else if (type === 'quote') {
    if (!label) return showToast('請輸入公告或引言內文', true);
    snippet = `<div class="sys-quote-box" style="margin-top:1rem;"><div class="quote-text">${escapeHtml(label)}</div>${extra ? `<div class="quote-author">${escapeHtml(extra)}</div>` : ''}</div>`;
  } else if (type === 'text') {
    if (!label && !extra) return showToast('請輸入標題或說明文字', true);
    snippet = `<div style="margin-top:0.85rem;text-align:center;">${label ? `<strong style="color:var(--text);display:block;margin-bottom:0.25rem;">${escapeHtml(label)}</strong>` : ''}${extra ? `<p style="color:var(--muted);margin:0;">${escapeHtml(extra)}</p>` : ''}</div>`;
  } else {
    snippet = document.getElementById('block-raw-input').value.trim();
    if (!snippet) return showToast('請輸入自訂 HTML / SVG 片段', true);
    if (/<script\b|\bon[a-z]+\s*=|javascript\s*:/i.test(snippet)) return showToast('基於安全考量，不可包含 <script> 或 on*= 屬性', true);
  }
  const arr = splitSlotBlocks(state.htmlSlots[state.activeSlot]);
  arr.push(snippet);
  state.htmlSlots[state.activeSlot] = arr.join('\n');
  document.getElementById('block-label-input').value = '';
  document.getElementById('block-extra-input').value = '';
  document.getElementById('block-raw-input').value = '';
  renderSlotPanel();
  updateDirtyBadge();
  syncIframePreview();
  showToast(`已插入積木至 ${state.activeSlot}（記得按「採用並寫入」保存）`);
};
document.getElementById('clear-slot-btn').onclick = () => {
  if (!state.activeSlot || !(state.activeSlot in state.htmlSlots)) return;
  if (!confirm(`確定清空插槽「${state.activeSlot}」內的所有積木？`)) return;
  state.htmlSlots[state.activeSlot] = '';
  renderSlotPanel();
  renderSvgLibrary();
  resetHistory();
  updateDirtyBadge();
  syncIframePreview();
};


// === Undo / Redo History Engine (Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y) ===
const historyState = {
  undoStack: [],
  redoStack: [],
  currentJson: '',
  lastPushTs: 0,
  restoring: false,
  maxSteps: 80,
};

function takeEditableSnapshot() {
  return JSON.stringify({
    activeTheme: state.activeTheme,
    themes: state.themes,
    rootVars: state.rootVars,
    rules: state.rules,
    htmlSlots: state.htmlSlots,
    svgs: state.svgs,
    svgReplacements: state.svgReplacements,
  });
}

function applyEditableSnapshot(snapJson) {
  const snap = JSON.parse(snapJson);
  historyState.restoring = true;
  try {
    state.activeTheme = snap.activeTheme || 'dark';
    state.themes = snap.themes || { dark: {}, light: {} };
    state.rootVars = snap.rootVars || {};
    state.rules = snap.rules || [];
    state.htmlSlots = snap.htmlSlots || {};
    state.svgs = snap.svgs || {};
    state.svgReplacements = snap.svgReplacements || [];
    historyState.currentJson = snapJson;
    renderThemeSeg();
    renderTokens();
    renderRules();
    renderSlotPanel();
    renderSvgLibrary();
    updateDirtyBadge();
    syncIframePreview();
  } finally {
    historyState.restoring = false;
  }
  updateHistoryButtons();
}

function updateHistoryButtons() {
  const undoBtn = document.getElementById('undo-btn');
  const redoBtn = document.getElementById('redo-btn');
  if (undoBtn) {
    undoBtn.disabled = historyState.undoStack.length === 0;
    undoBtn.title = `復原 (Ctrl+Z)｜剩餘 ${historyState.undoStack.length} 步`;
  }
  if (redoBtn) {
    redoBtn.disabled = historyState.redoStack.length === 0;
    redoBtn.title = `重做 (Ctrl+Shift+Z / Ctrl+Y)｜剩餘 ${historyState.redoStack.length} 步`;
  }
}

function resetHistory() {
  historyState.undoStack = [];
  historyState.redoStack = [];
  historyState.currentJson = takeEditableSnapshot();
  historyState.lastPushTs = 0;
  updateHistoryButtons();
}

function pushHistorySnapshot(label = '') {
  if (historyState.restoring) return;
  const nowSnap = takeEditableSnapshot();
  if (!historyState.currentJson) {
    historyState.currentJson = nowSnap;
    return;
  }
  if (nowSnap !== historyState.currentJson) {
    historyState.undoStack.push(historyState.currentJson);
    if (historyState.undoStack.length > historyState.maxSteps) historyState.undoStack.shift();
    historyState.redoStack = [];
    historyState.currentJson = nowSnap;
    historyState.lastPushTs = Date.now();
    updateHistoryButtons();
  }
}

function captureHistoryIfChanged() {
  if (historyState.restoring) return;
  const nowSnap = takeEditableSnapshot();
  if (!historyState.currentJson) {
    historyState.currentJson = nowSnap;
    updateHistoryButtons();
    return;
  }
  if (nowSnap === historyState.currentJson) return;
  const now = Date.now();
  // Coalesce rapid drags/typing within 450ms into a single undo step
  if (now - historyState.lastPushTs > 450 || historyState.undoStack.length === 0) {
    historyState.undoStack.push(historyState.currentJson);
    if (historyState.undoStack.length > historyState.maxSteps) historyState.undoStack.shift();
  }
  historyState.redoStack = [];
  historyState.currentJson = nowSnap;
  historyState.lastPushTs = now;
  updateHistoryButtons();
}

function performUndo() {
  if (!historyState.undoStack.length) return showToast('已無可復原的操作');
  const prev = historyState.undoStack.pop();
  historyState.redoStack.push(historyState.currentJson || takeEditableSnapshot());
  applyEditableSnapshot(prev);
  showToast(`已復原（剩餘 ${historyState.undoStack.length} 步）`);
}

function performRedo() {
  if (!historyState.redoStack.length) return showToast('已無可重做的操作');
  const next = historyState.redoStack.pop();
  historyState.undoStack.push(historyState.currentJson || takeEditableSnapshot());
  applyEditableSnapshot(next);
  showToast(`已重做（剩餘 ${historyState.redoStack.length} 步）`);
}

document.getElementById('undo-btn').onclick = performUndo;
document.getElementById('redo-btn').onclick = performRedo;

// === Guide Modal (USER_GUIDE.md) ===
let cachedGuideMarkdown = '';
const guideCacheMap = {};

function renderSimpleMarkdown(md) {
  return window.azuRenderMarkdown(md, { headingPrefix: 'ui-guide-h-' }).html;
}

async function loadGuideFile(fileName = '') {
  const body = document.getElementById('guide-body');
  const sel = document.getElementById('guide-select');
  const badge = document.getElementById('guide-file-badge');
  const cacheKey = fileName || '__default__';
  if (guideCacheMap[cacheKey]) {
    const cached = guideCacheMap[cacheKey];
    cachedGuideMarkdown = cached.markdown || '';
    if (badge && cached.filename) badge.textContent = cached.filename + (cached.version_info && cached.version_info.version ? ` · ${cached.version_info.version}` : '');
    if (sel && cached.active) sel.value = cached.active;
    body.innerHTML = renderSimpleMarkdown(cachedGuideMarkdown);
    body.scrollTop = 0;
    return;
  }
  body.textContent = '載入說明書中...';
  try {
    const q = fileName ? `?file=${encodeURIComponent(fileName)}` : '';
    const res = await api('/api/guide' + q);
    guideCacheMap[cacheKey] = res;
    if (res.active) guideCacheMap[res.active] = res;
    cachedGuideMarkdown = res.markdown || '';
    if (badge && res.filename) badge.textContent = res.filename + (res.version_info && res.version_info.version ? ` · ${res.version_info.version}` : '');
    if (sel && Array.isArray(res.guides)) {
      sel.innerHTML = res.guides.map(g => `<option value="${escapeHtml(g.name)}" ${g.name === res.active ? 'selected' : ''}>${escapeHtml(g.title || g.name)}</option>`).join('');
    }
    body.innerHTML = renderSimpleMarkdown(cachedGuideMarkdown);
    body.scrollTop = 0;
  } catch (e) {
    body.innerHTML = `<p style="color:#fca5a5;">載入失敗：${escapeHtml(e.message)}（若剛覆蓋新版檔案，請先關閉並重啟 start_ui_studio.bat）</p>`;
  }
}

async function openGuideModal() {
  const overlay = document.getElementById('guide-overlay');
  overlay.classList.add('open');
  overlay.setAttribute('aria-hidden', 'false');
  const sel = document.getElementById('guide-select');
  await loadGuideFile(sel && sel.value ? sel.value : '');
}

function closeGuideModal() {
  const overlay = document.getElementById('guide-overlay');
  overlay.classList.remove('open');
  overlay.setAttribute('aria-hidden', 'true');
}

document.getElementById('guide-btn').onclick = openGuideModal;
document.getElementById('guide-select').addEventListener('change', (e) => loadGuideFile(e.target.value));
document.getElementById('close-guide-btn').onclick = closeGuideModal;
document.getElementById('guide-overlay').addEventListener('click', (e) => {
  if (e.target.id === 'guide-overlay') closeGuideModal();
});
document.getElementById('copy-guide-btn').onclick = async () => {
  if (!cachedGuideMarkdown) return;
  try {
    await navigator.clipboard.writeText(cachedGuideMarkdown);
    showToast('已複製說明書 Markdown 原文');
  } catch {
    showToast('無法寫入剪貼簿', true);
  }
};

// Global Keyboard Shortcuts (Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y / Esc; Ctrl+S via azuBindSaveGuard)
window.addEventListener('keydown', (e) => {
  const guideOpen = document.getElementById('guide-overlay').classList.contains('open');
  if (e.key === 'Escape') {
    if (guideOpen) { e.preventDefault(); closeGuideModal(); return; }
    if (state.inspecting) { e.preventDefault(); setInspectMode(false); return; }
  }
  const tag = (document.activeElement && document.activeElement.tagName || '').toUpperCase();
  const isTextField = (tag === 'INPUT' && !['range', 'color', 'checkbox', 'button'].includes(document.activeElement.type)) || tag === 'TEXTAREA';
  if (isTextField) return;

  const mod = e.ctrlKey || e.metaKey;
  if (!mod || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'z' && !e.shiftKey) {
    e.preventDefault();
    performUndo();
  } else if ((k === 'z' && e.shiftKey) || k === 'y') {
    e.preventDefault();
    performRedo();
  }
});


// === Global SVG Icon Library (tools/config/svgs.json) ===
function renderSvgLibrary() {
  const grid = document.getElementById('svg-lib-grid');
  const countEl = document.getElementById('svg-lib-count');
  const searchEl = document.getElementById('svg-lib-search');
  if (!grid) return;
  const q = (searchEl ? searchEl.value : '').trim().toLowerCase();
  const entries = Object.entries(state.svgs || {}).filter(([k]) => !q || k.toLowerCase().includes(q));
  if (countEl) countEl.textContent = String(entries.length);
  grid.innerHTML = '';
  for (const [key, val] of entries) {
    const item = document.createElement('div');
    const changed = JSON.stringify(val) !== JSON.stringify((state.origSvgs || {})[key]);
    item.className = 'svg-lib-item' + (key === state.activeSvgKey ? ' active' : '') + (changed ? ' changed' : '');
    const previewHtml = Array.isArray(val) ? val.join('') : String(val || '');
    item.innerHTML = `<div class="svg-lib-thumb">${previewHtml}</div><div class="svg-lib-key">${escapeHtml(key)}</div>`;
    item.onclick = () => selectSvgLibKey(key);
    grid.appendChild(item);
  }
  if (state.activeSvgKey && !(state.activeSvgKey in (state.svgs || {}))) {
    state.activeSvgKey = '';
    document.getElementById('svg-lib-editor').style.display = 'none';
  }
}

function selectSvgLibKey(key) {
  state.activeSvgKey = key;
  const val = state.svgs[key];
  const editor = document.getElementById('svg-lib-editor');
  if (!val) { editor.style.display = 'none'; return; }
  editor.style.display = 'block';
  document.getElementById('svg-lib-sel-key').textContent = key;
  document.getElementById('svg-lib-preview').innerHTML = Array.isArray(val) ? val.join('') : String(val);
  document.getElementById('svg-lib-code').value = Array.isArray(val) ? JSON.stringify(val, null, 2) : String(val);
  renderSvgLibrary();
}

document.getElementById('svg-lib-search').addEventListener('input', renderSvgLibrary);
document.getElementById('svg-lib-add-btn').onclick = () => {
  const raw = prompt('輸入新圖示鍵名（英數或底線，例如 socialBluesky）：');
  if (!raw) return;
  const key = raw.trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return showToast('圖示鍵名僅限英數與底線，且不可數字開頭', true);
  if (state.svgs[key]) return showToast(`圖示「${key}」已存在`, true);
  state.svgs[key] = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg>';
  selectSvgLibKey(key);
  updateDirtyBadge();
  showToast(`已新增圖示「${key}」，可貼入 SVG 後按「採用並寫入」`);
};
document.getElementById('svg-lib-apply-btn').onclick = () => {
  const key = state.activeSvgKey;
  if (!key) return;
  const raw = document.getElementById('svg-lib-code').value.trim();
  if (!raw) return showToast('SVG 內容不可為空', true);
  if (raw.startsWith('[')) {
    try {
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr) || !arr.length) throw new Error('陣列不可為空');
      state.svgs[key] = arr;
    } catch (e) { return showToast('SVG 陣列 JSON 格式錯誤：' + e.message, true); }
  } else {
    if (!/^<svg\b/i.test(raw) || !/<\/svg>$/i.test(raw)) return showToast('必須以 <svg ...> 開頭並以 </svg> 結尾', true);
    if (/<script\b/i.test(raw)) return showToast('SVG 不可包含 <script>', true);
    state.svgs[key] = raw;
  }
  selectSvgLibKey(key);
  updateDirtyBadge();
  showToast(`已更新圖示「${key}」`);
};
document.getElementById('svg-lib-del-btn').onclick = () => {
  const key = state.activeSvgKey;
  if (!key) return;
  if (!confirm(`確定刪除圖示「${key}」？（若 social_links 仍引用此鍵名，存檔驗證將會攔截）`)) return;
  delete state.svgs[key];
  state.activeSvgKey = '';
  document.getElementById('svg-lib-editor').style.display = 'none';
  renderSvgLibrary();
  updateDirtyBadge();
  showToast(`已刪除圖示「${key}」`);
};
document.getElementById('svg-lib-copy-key-btn').onclick = async () => {
  if (!state.activeSvgKey) return;
  try { await navigator.clipboard.writeText(state.activeSvgKey); showToast(`已複製鍵名：${state.activeSvgKey}`); } catch {}
};
document.getElementById('svg-lib-copy-code-btn').onclick = async () => {
  const val = document.getElementById('svg-lib-code').value;
  if (!val) return;
  try { await navigator.clipboard.writeText(val); showToast('已複製 SVG 原始碼'); } catch {}
};
document.getElementById('svg-lib-azusvg-btn').onclick = async () => {
  const val = document.getElementById('svg-lib-code').value;
  if (val) { try { await navigator.clipboard.writeText(val); } catch {} }
  const url = (document.getElementById('azusvg-url')?.value || 'https://svg.azustock.com/').trim();
  window.open(url, '_blank');
  showToast('已複製 SVG 並開啟 azusvg');
};

(async function init() {
  try {
    const data = await api('/api/state');
    applyServerState(data);
  } catch (e) { showToast('初始化失敗：' + e.message, true); }
})();

if (window.azuBindSaveGuard) {
  window.azuBindSaveGuard({
    isDirty: () => typeof isDirty === 'function' && isDirty(),
    isBlocked: () => document.getElementById('guide-overlay').classList.contains('open') || Boolean(document.querySelector('dialog[open], .azu-diff-backdrop')),
    onSave: () => {
      if (typeof isDirty === 'function' && !isDirty()) {
        showToast('目前沒有未寫入的變更');
        return;
      }
      const saveBtn = document.getElementById('save-btn');
      if (saveBtn && !saveBtn.disabled) saveBtn.click();
    },
  });
}

(function initSidebarLayout() {
  const sidebar = document.getElementById('studio-sidebar');
  const toggleBtn = document.getElementById('toggle-sidebar-btn');
  const resizer = document.getElementById('sidebar-resizer');
  const W_KEY = 'azu_us_sidebar_w';
  const applyWidth = (px) => {
    const clamped = Math.max(300, Math.min(680, Math.round(px)));
    document.documentElement.style.setProperty('--sidebar-w', clamped + 'px');
    return clamped;
  };
  try {
    const saved = Number(localStorage.getItem(W_KEY));
    if (saved >= 300 && saved <= 680) applyWidth(saved);
  } catch {}
  if (toggleBtn && sidebar) {
    toggleBtn.addEventListener('click', () => {
      const collapsed = sidebar.classList.toggle('collapsed');
      toggleBtn.textContent = collapsed ? '▶ 側欄' : '◀ 側欄';
      toggleBtn.setAttribute('aria-expanded', String(!collapsed));
    });
  }
  if (resizer && sidebar) {
    let dragging = false;
    resizer.addEventListener('mousedown', (e) => {
      if (sidebar.classList.contains('collapsed')) return;
      dragging = true;
      resizer.classList.add('dragging');
      document.body.classList.add('resizing-sidebar');
      e.preventDefault();
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const w = applyWidth(e.clientX);
      try { localStorage.setItem(W_KEY, String(w)); } catch {}
    });
    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      resizer.classList.remove('dragging');
      document.body.classList.remove('resizing-sidebar');
    });
    resizer.addEventListener('dblclick', () => {
      applyWidth(440);
      try { localStorage.removeItem(W_KEY); } catch {}
    });
  }
})();

if (window.azuBindThemeBtn) window.azuBindThemeBtn('ui-theme-btn');

document.addEventListener('DOMContentLoaded', () => {
  if (typeof window.azuHydrateSvgs === 'function') window.azuHydrateSvgs(document, 'data-ui-svg');
});
