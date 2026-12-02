// === Full Matched Style / Motion / Color Breakdown ===
const COLOR_PROPS = /^(color|background|border-color|border-(top|right|bottom|left)-color|outline-color|box-shadow|text-shadow|fill|stroke|opacity|filter|backdrop-filter|-webkit-backdrop-filter)/i;
const MOTION_PROPS = /^(transition|transform|animation|will-change|cursor|pointer-events|user-select)/i;

function stripPseudos(sel) {
  return sel
    .replace(/::?[a-z-]+(\([^)]*\))?/gi, '')
    .trim();
}

function collectMatchedStyles(el) {
  const doc = iframe.contentDocument;
  const colorRules = [];
  const uiRules = [];
  const motionRules = [];
  const keyframesMap = new Map();
  const usedAnimNames = new Set();

  function walkRules(ruleList, mediaLabel = '') {
    for (const rule of Array.from(ruleList || [])) {
      if (rule.type === CSSRule.KEYFRAMES_RULE) {
        keyframesMap.set(rule.name, rule.cssText);
      } else if (rule.type === CSSRule.MEDIA_RULE) {
        walkRules(rule.cssRules, `@media ${rule.conditionText}`);
      } else if (rule.type === CSSRule.STYLE_RULE) {
        const selectors = rule.selectorText.split(',').map(s => s.trim()).filter(Boolean);
        let matchedSel = null;
        let hasStatePseudo = false;
        for (const s of selectors) {
          const base = stripPseudos(s);
          if (!base) continue;
          try {
            if (el.matches(base)) {
              matchedSel = s;
              hasStatePseudo = (base !== s);
              break;
            }
          } catch {}
        }
        if (!matchedSel) continue;

        const cDecls = {}, uDecls = {}, mDecls = {};
        for (let i = 0; i < rule.style.length; i++) {
          const prop = rule.style[i];
          const val = rule.style.getPropertyValue(prop);
          if (!val) continue;
          if (prop === 'animation-name' || prop === 'animation') {
            val.split(/[\s,]+/).forEach(tok => { if (tok && !/^\d/.test(tok)) usedAnimNames.add(tok); });
          }
          if (MOTION_PROPS.test(prop)) mDecls[prop] = val;
          else if (COLOR_PROPS.test(prop)) cDecls[prop] = val;
          else uDecls[prop] = val;
        }
        const lineNo = state.cssLineMap[rule.selectorText] || state.cssLineMap[matchedSel] || null;
        const meta = { selector: matchedSel, media: mediaLabel, line: lineNo, isState: hasStatePseudo };
        if (Object.keys(cDecls).length) colorRules.push({ ...meta, decls: cDecls });
        if (Object.keys(uDecls).length) uiRules.push({ ...meta, decls: uDecls });
        if (Object.keys(mDecls).length || hasStatePseudo) {
          const combined = hasStatePseudo ? { ...cDecls, ...uDecls, ...mDecls } : mDecls;
          if (Object.keys(combined).length) motionRules.push({ ...meta, decls: combined });
        }
      }
    }
  }

  for (const sheet of Array.from(doc.styleSheets || [])) {
    if (sheet.ownerNode && sheet.ownerNode.id === '__ui_studio_live__') continue;
    try { walkRules(sheet.cssRules); } catch {}
  }

  const matchedKeyframes = [];
  for (const name of usedAnimNames) {
    if (keyframesMap.has(name)) matchedKeyframes.push({ name, cssText: keyframesMap.get(name) });
  }
  return { colorRules, uiRules, motionRules, matchedKeyframes };
}

function renderStyleBreakdown(el, selector) {
  const card = document.getElementById('matched-styles-card');
  card.style.display = 'block';
  document.getElementById('matched-sel-label').textContent = selector;

  const { colorRules, uiRules, motionRules, matchedKeyframes } = collectMatchedStyles(el);

  const renderList = (containerId, countId, list, extraKeyframes = []) => {
    const box = document.getElementById(containerId);
    box.innerHTML = '';
    document.getElementById(countId).textContent = String(list.length + extraKeyframes.length);
    if (!list.length && !extraKeyframes.length) {
      box.innerHTML = '<div class="hint">無直接命中的規則</div>';
      return;
    }
    for (const item of list) {
      const div = document.createElement('div');
      div.className = 'rule-item';
      const lineStr = item.line ? `style.css:L${item.line}` : '';
      const mediaStr = item.media ? ` · ${item.media}` : '';
      div.innerHTML = `<div class="rule-head"><span class="rule-sel"></span><span class="rule-line">${lineStr}${mediaStr}</span><button class="btn small">帶入微調</button></div><pre class="rule-body"></pre>`;
      div.querySelector('.rule-sel').textContent = item.selector;
      const bodyEl = div.querySelector('.rule-body');
      bodyEl.innerHTML = Object.entries(item.decls).map(([p, v]) => {
        const hex = toHexColor(v);
        const sw = hex ? `<span class="swatch" style="background:${hex}"></span>` : '';
        const safeV = String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;');
        return `${p}: ${sw}${safeV};`;
      }).join('\n');
      div.querySelector('button').onclick = () => {
        loadRuleIntoEditor({ selector: item.selector, declarations: item.decls });
        showToast(`已帶入規則：${item.selector}`);
      };
      box.appendChild(div);
    }
    for (const kf of extraKeyframes) {
      const div = document.createElement('div');
      div.className = 'rule-item';
      div.innerHTML = `<div class="rule-head"><span class="rule-sel">@keyframes ${kf.name}</span><span class="badge">動效關鍵影格</span></div><pre class="rule-body"></pre>`;
      div.querySelector('.rule-body').textContent = kf.cssText;
      box.appendChild(div);
    }
  };

  renderList('list-color', 'cnt-color', colorRules);
  renderList('list-ui', 'cnt-ui', uiRules);
  renderList('list-motion', 'cnt-motion', motionRules, matchedKeyframes);
}

// === SVG Redraw / Replace + azusvg Integration ===
async function inspectSvgElement(svgEl) {
  const card = document.getElementById('svg-card');
  const previewBox = document.getElementById('svg-preview-box');
  const codeInput = document.getElementById('svg-code-input');
  const badge = document.getElementById('svg-source-badge');

  const rawSvg = svgEl.outerHTML;
  const parentWithId = svgEl.closest('[id]');
  const parentId = parentWithId ? parentWithId.id : '';

  card.style.display = 'block';
  previewBox.innerHTML = rawSvg;
  codeInput.value = rawSvg;
  badge.textContent = '反查來源中...';
  badge.className = 'badge';

  state.activeSvgTarget = {
    el: svgEl,
    originalDomSvg: rawSvg,
    source: null,
  };

  try {
    const loc = await api('/api/locate-svg', 'POST', { svg: rawSvg, parent_id: parentId });
    state.activeSvgTarget.source = loc;
    if (loc.found) {
      badge.textContent = `來源：${loc.target}`;
      badge.className = 'badge ok';
      // Check if we already queued a replacement for this exact SVG
      const existing = state.svgReplacements.find(r => r.file === loc.file && r.original_svg === loc.original_svg);
      if (existing) {
        codeInput.value = existing.new_svg;
        previewBox.innerHTML = existing.new_svg;
      }
    } else {
      badge.textContent = '僅支援即時預覽（動態生成 SVG）';
      badge.className = 'badge dirty';
    }
  } catch (e) {
    badge.textContent = '來源反查失敗';
    showToast(e.message, true);
  }
}

function applySvgLiveReplacement(newSvgRaw) {
  const target = state.activeSvgTarget;
  if (!target || !target.el) return showToast('請先點選一個 SVG 元件', true);
  const clean = String(newSvgRaw || '').trim();
  if (!/^<svg\b/i.test(clean) || !/<\/svg>$/i.test(clean)) {
    return showToast('請貼上完整的 <svg ...>...</svg> 程式碼', true);
  }
  const doc = iframe.contentDocument;
  const wrap = doc.createElement('div');
  wrap.innerHTML = clean;
  const newNode = wrap.querySelector('svg');
  if (!newNode) return showToast('無法解析 SVG 內容', true);

  target.el.replaceWith(newNode);
  target.el = newNode;
  document.getElementById('svg-preview-box').innerHTML = clean;
  document.getElementById('svg-code-input').value = clean;

  if (target.source && target.source.found) {
    const idx = state.svgReplacements.findIndex(
      r => r.file === target.source.file && r.original_svg === target.source.original_svg
    );
    const entry = {
      file: target.source.file,
      target: target.source.target,
      original_svg: target.source.original_svg,
      new_svg: clean,
    };
    if (idx >= 0) state.svgReplacements[idx] = entry;
    else state.svgReplacements.push(entry);
    renderRules();
    updateDirtyBadge();
    showToast(`已即時替換並排程寫回 ${target.source.file}`);
  } else {
    showToast('已套用至即時預覽（此 SVG 為動態生成，未排程寫回）');
  }
}

document.getElementById('preview-svg-btn').onclick = () => {
  applySvgLiveReplacement(document.getElementById('svg-code-input').value);
};

document.getElementById('copy-svg-btn').onclick = async () => {
  try {
    await navigator.clipboard.writeText(document.getElementById('svg-code-input').value);
    showToast('已複製 SVG 程式碼');
  } catch { showToast('複製失敗，請手動選取複製', true); }
};

document.getElementById('revert-svg-btn').onclick = () => {
  const target = state.activeSvgTarget;
  if (!target) return;
  if (target.source && target.source.found) {
    state.svgReplacements = state.svgReplacements.filter(
      r => !(r.file === target.source.file && r.original_svg === target.source.original_svg)
    );
  }
  applySvgLiveReplacement(target.originalDomSvg);
  if (target.source && target.source.found) {
    state.svgReplacements = state.svgReplacements.filter(
      r => !(r.file === target.source.file && r.original_svg === target.source.original_svg)
    );
  }
  renderRules();
  updateDirtyBadge();
  showToast('已還原此 SVG');
};

document.getElementById('open-azusvg-btn').onclick = async () => {
  const svgCode = document.getElementById('svg-code-input').value.trim();
  const url = azusvgUrlInput.value.trim() || 'https://svg.azustock.com/';
  try { await navigator.clipboard.writeText(svgCode); } catch {}
  state.azusvgWindow = window.open(url, 'azusvg_editor');
  showToast('已複製 SVG 並開啟 azusvg！改完後複製回貼或拖放 .svg 即可替換');
  // Also emit postMessage bridge for future direct 2-way azusvg integration
  setTimeout(() => {
    try { state.azusvgWindow && state.azusvgWindow.postMessage({ type: 'azusvg:load', svg: svgCode }, '*'); } catch {}
  }, 1500);
};

// Listen for optional postMessage return from azusvg
window.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'azusvg:export' && typeof e.data.svg === 'string') {
    applySvgLiveReplacement(e.data.svg);
    showToast('已接收來自 azusvg 的重繪 SVG！');
  }
});

// Drag & Drop .svg file onto drop zone
const dropZone = document.getElementById('svg-drop-zone');
dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('over'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('over'));
dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('over');
  const file = e.dataTransfer.files && e.dataTransfer.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => applySvgLiveReplacement(String(reader.result || ''));
  reader.readAsText(file, 'utf-8');
});

function renderRules() {
  const box = document.getElementById('rules-list');
  box.innerHTML = '';
  document.getElementById('rules-count').textContent = String(state.rules.length + state.svgReplacements.length);
  if (!state.rules.length && !state.svgReplacements.length) {
    box.innerHTML = '<div class="hint">尚未新增任何元件覆寫規則或 SVG 替換。</div>';
    return;
  }
  state.svgReplacements.forEach((rep, idx) => {
    const div = document.createElement('div');
    div.className = 'rule-item';
    div.style.borderColor = 'rgba(245,213,71,0.45)';
    div.innerHTML = `<div class="rule-head"><span class="rule-sel" style="color:var(--accent-2);">SVG 替換：${rep.target}</span><button class="btn small danger del-btn">移除</button></div><div class="hint" style="margin:0;">寫回目標：<code>${rep.file}</code></div>`;
    div.querySelector('.del-btn').onclick = () => {
      state.svgReplacements.splice(idx, 1);
      renderRules();
      updateDirtyBadge();
    };
    box.appendChild(div);
  });
  state.rules.forEach((rule, idx) => {
    const div = document.createElement('div');
    div.className = 'rule-item';
    const body = Object.entries(rule.declarations).map(([k, v]) => `${k}: ${v};`).join('\n');
    div.innerHTML = `<div class="rule-head"><span class="rule-sel"></span><div style="display:flex;gap:4px;"><button class="btn small edit-btn">編輯</button><button class="btn small danger del-btn">刪除</button></div></div><pre class="rule-body"></pre>`;
    div.querySelector('.rule-sel').textContent = rule.selector;
    div.querySelector('.rule-body').textContent = body;
    div.querySelector('.edit-btn').onclick = () => loadRuleIntoEditor(rule);
    div.querySelector('.del-btn').onclick = () => {
      state.rules.splice(idx, 1);
      renderRules();
      updateDirtyBadge();
      syncIframePreview();
    };
    box.appendChild(div);
  });
}

function loadRuleIntoEditor(rule) {
  document.getElementById('sel-input').value = rule.selector;
  const quickInputs = document.querySelectorAll('#quick-props input[data-prop]');
  const quickKeys = new Set();
  quickInputs.forEach(inp => {
    const p = inp.dataset.prop;
    quickKeys.add(p);
    inp.value = rule.declarations[p] || '';
  });
  const extras = Object.entries(rule.declarations)
    .filter(([k]) => !quickKeys.has(k))
    .map(([k, v]) => `${k}: ${v};`);
  document.getElementById('custom-decls').value = extras.join('\n');
}

function renderBackups() {
  const box = document.getElementById('backups-list');
  box.innerHTML = '';
  if (!state.backups.length) {
    box.innerHTML = '<div class="hint">尚無備份快照，首次寫入時會自動建立。</div>';
    return;
  }
  for (const b of state.backups) {
    const div = document.createElement('div');
    div.className = 'rule-item';
    div.innerHTML = `<div class="rule-head"><span class="rule-sel">${b.name}</span><button class="btn small">還原</button></div><div class="hint" style="margin:0;">${new Date(b.modified_at).toLocaleString()}</div>`;
    div.querySelector('button').onclick = async () => {
      if (!confirm(`確定還原快照 ${b.name}（將同步還原 site_config.json、style.css、index_local.html 與 main.js）？`)) return;
      try {
        const res = await api('/api/restore', 'POST', { name: b.name, minify: document.getElementById('minify-chk').checked });
        applyServerState(res.state);
        iframe.contentWindow.location.reload();
        showToast(`已還原 ${res.restored}`);
      } catch (e) { showToast(e.message, true); }
    };
    box.appendChild(div);
  }
}

function renderDiffText(el, diffText) {
  if (!diffText) { el.textContent = '無變更'; return; }
  el.innerHTML = diffText.split('\n').map(line => {
    const safe = line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    if (line.startsWith('+') && !line.startsWith('+++')) return `<span class="diff-add">${safe}</span>`;
    if (line.startsWith('-') && !line.startsWith('---')) return `<span class="diff-del">${safe}</span>`;
    if (line.startsWith('@@')) return `<span class="diff-hunk">${safe}</span>`;
    return safe;
  }).join('\n');
}

function buildPayload() {
  const changedRoot = {};
  for (const [k, v] of Object.entries(state.rootVars)) {
    if (v !== state.origRootVars[k]) changedRoot[k] = v;
  }
  return {
    themes: state.themes,
    root_vars: changedRoot,
    override_rules: state.rules,
    html_slots: state.htmlSlots,
    svgs: state.svgs,
    svg_replacements: state.svgReplacements,
    minify: document.getElementById('minify-chk').checked,
  };
}

async function refreshDiff() {
  try {
    const res = await api('/api/preview-diff', 'POST', buildPayload());
    renderDiffText(document.getElementById('cfg-diff-box'), res.cfg_diff);
    renderDiffText(document.getElementById('svgs-diff-box'), res.svgs_diff);
    renderDiffText(document.getElementById('css-diff-box'), res.css_diff);
    renderDiffText(document.getElementById('svg-diff-box'), [res.html_diff, res.js_diff].filter(Boolean).join('\n'));
  } catch (e) { showToast(e.message, true); }
}

function applyServerState(data) {
  state.token = data.token;
  state.origThemes = JSON.parse(JSON.stringify(data.themes || { dark: {}, light: {} }));
  state.themes = JSON.parse(JSON.stringify(data.themes || { dark: {}, light: {} }));
  state.rootVarsList = data.root_vars || [];
  state.origRootVars = {};
  state.rootVars = {};
  for (const item of state.rootVarsList) {
    state.origRootVars[item.name] = item.value;
    state.rootVars[item.name] = item.value;
  }
  state.origRules = JSON.parse(JSON.stringify(data.override_rules || []));
  state.rules = JSON.parse(JSON.stringify(data.override_rules || []));
  state.origHtmlSlots = JSON.parse(JSON.stringify(data.html_slots || {}));
  state.htmlSlots = JSON.parse(JSON.stringify(data.html_slots || {}));
  state.origSvgs = JSON.parse(JSON.stringify(data.svgs || {}));
  state.svgs = JSON.parse(JSON.stringify(data.svgs || {}));
  state.svgReplacements = [];
  state.cssLineMap = data.css_line_map || {};
  state.backups = data.backups || [];
  renderThemeSeg();
  renderTokens();
  renderRules();
  renderSlotPanel();
  renderBackups();
  updateDirtyBadge();
  syncIframePreview();
}

// === Inspect Picker inside iframe ===
function bestSelector(el) {
  if (!el || el.nodeType !== 1) return '';
  if (el.id) return '#' + el.id;
  const classes = Array.from(el.classList || []).filter(c => !c.startsWith('is-') && !c.startsWith('__'));
  if (classes.length) return '.' + classes.slice(0, 2).join('.');
  return el.tagName.toLowerCase();
}

function setInspectMode(on) {
  state.inspecting = on;
  document.getElementById('inspect-btn').classList.toggle('active', on);
  document.getElementById('inspect-btn-2').classList.toggle('active', on);
  attachIframeInspector();
}

function attachIframeInspector() {
  let doc;
  try { doc = iframe.contentDocument; } catch { return; }
  if (!doc || !doc.body) return;

  let hl = doc.getElementById('__ui_studio_hl__');
  if (!hl) {
    hl = doc.createElement('div');
    hl.id = '__ui_studio_hl__';
    hl.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #38bdf8;background:rgba(56,189,248,0.14);border-radius:4px;display:none;transition:all 0.05s;';
    const tag = doc.createElement('span');
    tag.style.cssText = 'position:absolute;top:-22px;left:0;background:#38bdf8;color:#020617;font:600 11px monospace;padding:1px 6px;border-radius:4px;white-space:nowrap;';
    hl.appendChild(tag);
    doc.body.appendChild(hl);
  }

  if (!doc.__studioBound) {
    doc.__studioBound = true;
    doc.addEventListener('mousemove', (e) => {
      if (!state.inspecting) { hl.style.display = 'none'; return; }
      const target = e.target;
      if (!target || target === hl || target === doc.body || target === doc.documentElement) return;
      const svgHit = target.closest('svg');
      const boxTarget = svgHit || target;
      const r = boxTarget.getBoundingClientRect();
      hl.style.display = 'block';
      hl.style.left = r.left + 'px';
      hl.style.top = r.top + 'px';
      hl.style.width = r.width + 'px';
      hl.style.height = r.height + 'px';
      hl.style.borderColor = svgHit ? '#f5d547' : '#38bdf8';
      hl.firstChild.style.background = svgHit ? '#f5d547' : '#38bdf8';
      hl.firstChild.textContent = svgHit ? 'SVG · ' + bestSelector(svgHit.parentElement || svgHit) : bestSelector(target);
    }, true);

    doc.addEventListener('click', (e) => {
      if (!state.inspecting) return;
      e.preventDefault();
      e.stopPropagation();
      const clicked = e.target;
      const svgEl = clicked.closest('svg') || clicked.querySelector(':scope > svg');
      const inspectEl = clicked.closest('svg') ? (clicked.closest('svg').parentElement || clicked.closest('svg')) : clicked;
      const sel = bestSelector(inspectEl);
      const cs = iframe.contentWindow.getComputedStyle(inspectEl);

      setInspectMode(false);
      hl.style.display = 'none';
      switchTab('inspect');

      // 1. Show full Color / UI / Motion breakdown
      renderStyleBreakdown(inspectEl, sel);

      // 2. If SVG clicked or inside clicked button, open SVG Redraw/Replace card
      if (svgEl) {
        inspectSvgElement(svgEl);
      } else {
        document.getElementById('svg-card').style.display = 'none';
        state.activeSvgTarget = null;
      }

      // 3. Populate quick editor
      document.getElementById('sel-input').value = sel;
      const existing = state.rules.find(r => r.selector === sel);
      if (existing) {
        loadRuleIntoEditor(existing);
      } else {
        document.querySelectorAll('#quick-props input[data-prop]').forEach(inp => {
          inp.placeholder = cs.getPropertyValue(inp.dataset.prop) || '';
          inp.value = '';
        });
        document.getElementById('custom-decls').value = '';
      }
      showToast(svgEl ? `已選取 ${sel}（含 SVG 重繪面板）` : `已選取 ${sel}`);
    }, true);
  }
  if (!state.inspecting) hl.style.display = 'none';
}

