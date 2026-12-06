(function (global) {
  'use strict';

  function escapeHtml(str) {
    if (typeof global.azuEsc === 'function') return global.azuEsc(str);
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeAttrOnce(str) {
    return String(str == null ? '' : str)
      .replace(/&(?!(?:amp|lt|gt|quot|#39);)/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderInline(text, opts) {
    let s = escapeHtml(text);
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, function (_, label, href) {
      const cleanHref = String(href || '').trim();
      if (opts.enableGuideLinks && /^\.?\/?[\w.-]+\.md$/i.test(cleanHref)) {
        const target = cleanHref.replace(/^\.\//, '');
        return '<a href="#" data-guide-link="' + escapeAttrOnce(target) + '">' + label + '</a>';
      }
      if (/^https?:\/\//i.test(cleanHref)) {
        return '<a href="' + escapeAttrOnce(cleanHref) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
      }
      return '<span>' + label + '</span>';
    });
    return s;
  }

  function azuRenderMarkdown(md, options) {
    const opts = Object.assign({ headingPrefix: 'guide-h-', enableGuideLinks: false }, options || {});
    const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
    const html = [];
    const headings = [];
    const toc = [];
    let inCode = false;
    let codeBuf = [];
    let listType = null;
    let tableRows = [];

    const flushList = function () {
      if (!listType) return;
      html.push(listType === 'ol' ? '</ol>' : '</ul>');
      listType = null;
    };

    const flushTable = function () {
      if (!tableRows.length) return;
      const parseRow = function (r) {
        return r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return c.trim(); });
      };
      const header = parseRow(tableRows[0]);
      const bodyStart = (tableRows[1] && /^\|?[\s:|-]+\|?$/.test(tableRows[1].trim())) ? 2 : 1;
      let tbl = '<table><thead><tr>' + header.map(function (c) {
        return '<th>' + renderInline(c, opts) + '</th>';
      }).join('') + '</tr></thead><tbody>';
      for (let i = bodyStart; i < tableRows.length; i++) {
        const cols = parseRow(tableRows[i]);
        tbl += '<tr>' + cols.map(function (c) {
          return '<td>' + renderInline(c, opts) + '</td>';
        }).join('') + '</tr>';
      }
      tbl += '</tbody></table>';
      html.push(tbl);
      tableRows = [];
    };

    for (let idx = 0; idx < lines.length; idx++) {
      const raw = lines[idx];
      const trimmed = raw.trim();

      if (/^```/.test(trimmed)) {
        flushList();
        flushTable();
        if (!inCode) { inCode = true; codeBuf = []; }
        else { html.push('<pre><code>' + escapeHtml(codeBuf.join('\n')) + '</code></pre>'); inCode = false; }
        continue;
      }
      if (inCode) { codeBuf.push(raw); continue; }

      if (trimmed.startsWith('|') && trimmed.includes('|')) {
        flushList();
        tableRows.push(raw);
        continue;
      }
      flushTable();

      const hMatch = raw.match(/^(#{1,3})\s+(.+)$/);
      if (hMatch) {
        flushList();
        const level = hMatch[1].length;
        const text = hMatch[2].trim();
        const id = opts.headingPrefix + (headings.length + 1);
        headings.push({ id: id, level: level, text: text });
        if (level === 2) toc.push({ id: id, title: text });
        html.push('<h' + level + ' id="' + id + '">' + renderInline(text, opts) + '</h' + level + '>');
        continue;
      }

      if (/^>\s?/.test(trimmed)) {
        flushList();
        html.push('<blockquote>' + renderInline(trimmed.replace(/^>\s?/, ''), opts) + '</blockquote>');
        continue;
      }

      const ulMatch = raw.match(/^\s*[-*]\s+(.+)$/);
      if (ulMatch) {
        if (listType !== 'ul') { flushList(); html.push('<ul>'); listType = 'ul'; }
        html.push('<li>' + renderInline(ulMatch[1], opts) + '</li>');
        continue;
      }

      const olMatch = raw.match(/^\s*\d+\.\s+(.+)$/);
      if (olMatch) {
        if (listType !== 'ol') { flushList(); html.push('<ol>'); listType = 'ol'; }
        html.push('<li>' + renderInline(olMatch[1], opts) + '</li>');
        continue;
      }

      flushList();
      if (!trimmed) continue;
      html.push('<p>' + renderInline(trimmed, opts) + '</p>');
    }

    flushList();
    flushTable();
    if (inCode) html.push('<pre><code>' + escapeHtml(codeBuf.join('\n')) + '</code></pre>');
    return { html: html.join('\n'), headings: headings, toc: toc };
  }

  global.azuRenderMarkdown = azuRenderMarkdown;
})(window);
