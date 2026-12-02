const state = {
  token: '',
  activeTheme: 'dark',
  origThemes: { dark: {}, light: {} },
  themes: { dark: {}, light: {} },
  origRootVars: {},
  rootVarsList: [],
  rootVars: {},
  origRules: [],
  rules: [],
  origHtmlSlots: {},
  htmlSlots: {},
  activeSlot: 'header-extra',
  origSvgs: {},
  svgs: {},
  activeSvgKey: '',
  svgReplacements: [],
  activeSvgTarget: null,
  cssLineMap: {},
  backups: [],
  inspecting: false,
  lastMtimes: null,
  azusvgWindow: null,
};

const iframe = document.getElementById('preview-iframe');
const previewWrap = document.getElementById('preview-wrap');
const toastEl = document.getElementById('toast');
let toastTimer = null;

// Restore saved azusvg URL
const azusvgUrlInput = document.getElementById('azusvg-url');
try {
  const savedUrl = localStorage.getItem('ui_studio_azusvg_url');
  if (savedUrl) azusvgUrlInput.value = savedUrl;
} catch {}
azusvgUrlInput.addEventListener('change', () => {
  try { localStorage.setItem('ui_studio_azusvg_url', azusvgUrlInput.value.trim()); } catch {}
});

function showToast(msg, isErr = false) {
  toastEl.textContent = msg;
  toastEl.className = 'toast show' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3400);
}

async function api(path, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.headers['X-Studio-Token'] = state.token;
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(path, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function isDirty() {
  return JSON.stringify(state.themes) !== JSON.stringify(state.origThemes)
    || JSON.stringify(state.rootVars) !== JSON.stringify(state.origRootVars)
    || JSON.stringify(state.rules) !== JSON.stringify(state.origRules)
    || JSON.stringify(state.htmlSlots) !== JSON.stringify(state.origHtmlSlots)
    || JSON.stringify(state.svgs) !== JSON.stringify(state.origSvgs)
    || state.svgReplacements.length > 0;
}

function updateDirtyBadge() {
  if (typeof captureHistoryIfChanged === 'function') captureHistoryIfChanged();
  const b = document.getElementById('dirty-badge');
  if (isDirty()) {
    b.textContent = '有未寫入變更';
    b.classList.add('dirty');
  } else {
    b.textContent = '與檔案同步';
    b.classList.remove('dirty');
  }
}

function contrastRatio(hex1, hex2) {
  if (!hex1 || !hex2) return null;
  const lum = (h) => {
    const rgb = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
  const l1 = lum(hex1), l2 = lum(hex2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function toHexColor(val) {
  const v = String(val || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(v)) return v;
  if (/^#[0-9a-fA-F]{3}$/.test(v)) return '#' + v[1]+v[1] + v[2]+v[2] + v[3]+v[3];
  const m = v.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) {
    const h = n => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0');
    return '#' + h(m[1]) + h(m[2]) + h(m[3]);
  }
  return null;
}

function applyHexToOriginalFormat(origVal, newHex) {
  const v = String(origVal || '').trim();
  const m = v.match(/^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([^)]+)\)/i);
  if (m) {
    const r = parseInt(newHex.slice(1, 3), 16);
    const g = parseInt(newHex.slice(3, 5), 16);
    const b = parseInt(newHex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${m[1].trim()})`;
  }
  return newHex;
}

const CORE_THEMES = new Set(['dark', 'light']);

function renderThemeSeg() {
  const seg = document.getElementById('theme-seg');
  if (!seg) return;
  const names = Object.keys(state.themes || {});
  seg.innerHTML = '';
  const sel = document.createElement('select');
  sel.id = 'theme-select';
  sel.title = '切換預覽與編輯的網站主題';
  names.forEach((m) => {
    const opt = document.createElement('option');
    opt.value = m;
    opt.textContent = m === 'dark' ? '主題：dark（深色）' : (m === 'light' ? '主題：light（淺色）' : `主題：${m}`);
    opt.selected = state.activeTheme === m;
    sel.appendChild(opt);
  });
  sel.addEventListener('change', () => {
    state.activeTheme = sel.value;
    if (typeof syncIframePreview === 'function') syncIframePreview();
    if (typeof renderTokens === 'function') renderTokens();
  });
  seg.appendChild(sel);
}

function syncIframePreview() {
  let doc;
  try { doc = iframe.contentDocument; } catch { return; }
  if (!doc || !doc.documentElement) return;

  const activeVars = state.themes[state.activeTheme] || {};
  const activeScheme = activeVars['color-scheme'] === 'light' ? 'light' : 'dark';
  doc.documentElement.setAttribute('data-theme', state.activeTheme);
  doc.documentElement.setAttribute('data-theme-scheme', activeScheme);
  let styleEl = doc.getElementById('__ui_studio_live__');
  if (!styleEl) {
    styleEl = doc.createElement('style');
    styleEl.id = '__ui_studio_live__';
    doc.head.appendChild(styleEl);
  }
  const lines = [];
  for (const [mode, vars] of Object.entries(state.themes || {})) {
    const entries = Object.entries(vars || {});
    if (entries.length) {
      const errHex = String(vars['--error-color'] || '#ef4444').replace(/^#/, '');
      const body = entries.map(([k, v]) => {
        const prop = k === 'color-scheme' ? 'color-scheme' : (k.startsWith('--') ? k : '--' + k);
        return `  ${prop}: ${String(v).replaceAll('@error-color-hex@', errHex)};`;
      }).join('\n');
      lines.push(`[data-theme="${mode}"] {\n${body}\n}`);
    }
  }
  const rootEntries = Object.entries(state.rootVars || {});
  if (rootEntries.length) {
    lines.push(`:root {\n` + rootEntries.map(([k, v]) => `  ${k}: ${v};`).join('\n') + '\n}');
  }
  for (const r of state.rules) {
    const decls = Object.entries(r.declarations || {}).map(([p, v]) => `  ${p}: ${v};`).join('\n');
    if (decls) lines.push(`${r.selector} {\n${decls}\n}`);
  }
  styleEl.textContent = lines.join('\n\n');
  syncIframeSlots(doc);
}

function syncIframeSlots(doc) {
  if (!doc || !doc.body) return;
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT);
  const begins = {};
  const ends = {};
  let node;
  while ((node = walker.nextNode())) {
    const t = (node.nodeValue || '').trim();
    let m = t.match(/^BEGIN UI STUDIO SLOT:\s*([a-z0-9_-]+)$/);
    if (m) begins[m[1]] = node;
    m = t.match(/^END UI STUDIO SLOT:\s*([a-z0-9_-]+)$/);
    if (m) ends[m[1]] = node;
  }
  for (const [slotName, htmlStr] of Object.entries(state.htmlSlots || {})) {
    const b = begins[slotName], e = ends[slotName];
    if (!b || !e || b.parentNode !== e.parentNode) continue;
    let cur = b.nextSibling;
    while (cur && cur !== e) {
      const nxt = cur.nextSibling;
      cur.parentNode.removeChild(cur);
      cur = nxt;
    }
    if (htmlStr && htmlStr.trim()) {
      const tpl = doc.createElement('template');
      tpl.innerHTML = htmlStr;
      b.parentNode.insertBefore(tpl.content, e);
    }
  }
}

function renderTokens() {
  const q = document.getElementById('token-search').value.trim().toLowerCase();
  const mode = state.activeTheme;
  const headingLabel = mode === 'dark' ? 'Dark' : (mode === 'light' ? 'Light' : mode);
  document.getElementById('theme-tokens-heading').textContent = `${headingLabel} 主題色票（site_config.json）`;

  const themeBox = document.getElementById('theme-tokens-list');
  themeBox.innerHTML = '';
  const themeMap = state.themes[mode] || {};
  let shownTheme = 0;
  for (const [key, val] of Object.entries(themeMap)) {
    const cssVar = key === 'color-scheme' ? 'color-scheme' : (key.startsWith('--') ? key : '--' + key);
    if (q && !cssVar.toLowerCase().includes(q) && !String(val).toLowerCase().includes(q)) continue;
    shownTheme++;
    const row = document.createElement('div');
    row.className = 'token-row' + (val !== (state.origThemes[mode] || {})[key] ? ' changed' : '');
    const hex = toHexColor(val);
    const bgHex = toHexColor(themeMap['--bg']);
    const showContrast = hex && bgHex && (key.includes('text') || key.includes('muted') || key.includes('accent') || key.includes('error'));
    const ratio = showContrast ? contrastRatio(hex, bgHex) : null;
    const wcagHtml = ratio ? `<span class="wcag-badge ${ratio >= 4.5 ? 'wcag-pass' : (ratio >= 3 ? 'wcag-warn' : 'wcag-fail')}" title="相對 --bg 對比度">${ratio.toFixed(1)} ${ratio >= 7 ? 'AAA' : (ratio >= 4.5 ? 'AA' : '低')}</span>` : '';
    const isChg = val !== (state.origThemes[mode] || {})[key];
    row.innerHTML = `<span class="token-name">${cssVar} ${wcagHtml}</span><div class="token-controls">${hex ? `<input type="color" value="${hex}" />` : ''}<input type="text" value="${String(val).replace(/"/g, '&quot;')}" /><button class="reset-tok-btn" title="還原此變數" style="display:${isChg ? 'inline-block' : 'none'}">↺</button></div>`;
    const textInput = row.querySelector('input[type="text"]');
    const colorInput = row.querySelector('input[type="color"]');
    const resetBtn = row.querySelector('.reset-tok-btn');
    const onChange = (nv) => {
      state.themes[mode][key] = nv;
      textInput.value = nv;
      const nh = toHexColor(nv);
      if (colorInput && nh) colorInput.value = nh;
      const ch = nv !== (state.origThemes[mode] || {})[key];
      row.classList.toggle('changed', ch);
      if (resetBtn) resetBtn.style.display = ch ? 'inline-block' : 'none';
      updateDirtyBadge();
      syncIframePreview();
    };
    if (resetBtn) resetBtn.onclick = () => {
      const origVal = (state.origThemes[mode] || {})[key];
      if (origVal !== undefined) { onChange(origVal); renderTokens(); }
    };
    textInput.addEventListener('input', () => onChange(textInput.value));
    if (colorInput) colorInput.addEventListener('input', () => onChange(applyHexToOriginalFormat(state.themes[mode][key], colorInput.value)));
    themeBox.appendChild(row);
  }
  document.getElementById('theme-count').textContent = String(shownTheme);

  const rootBox = document.getElementById('root-tokens-list');
  rootBox.innerHTML = '';
  let shownRoot = 0;
  for (const item of state.rootVarsList) {
    const key = item.name;
    const val = state.rootVars[key];
    if (q && !key.toLowerCase().includes(q) && !String(val).toLowerCase().includes(q)) continue;
    shownRoot++;
    const row = document.createElement('div');
    row.className = 'token-row' + (val !== state.origRootVars[key] ? ' changed' : '');
    const hex = toHexColor(val);
    row.innerHTML = `<span class="token-name">${key}</span><div class="token-controls">${hex ? `<input type="color" value="${hex}" />` : ''}<input type="text" value="${String(val).replace(/"/g, '&quot;')}" /></div>`;
    const textInput = row.querySelector('input[type="text"]');
    const colorInput = row.querySelector('input[type="color"]');
    const onChange = (nv) => {
      state.rootVars[key] = nv;
      textInput.value = nv;
      row.classList.toggle('changed', nv !== state.origRootVars[key]);
      updateDirtyBadge();
      syncIframePreview();
    };
    textInput.addEventListener('input', () => onChange(textInput.value));
    if (colorInput) colorInput.addEventListener('input', () => onChange(applyHexToOriginalFormat(state.rootVars[key], colorInput.value)));
    rootBox.appendChild(row);
  }
  document.getElementById('root-count').textContent = String(shownRoot);
}

