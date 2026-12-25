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

  function matchFenceLine(raw) {
    const m = String(raw || '').match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (!m) return null;
    return { marker: m[1], ch: m[1][0], len: m[1].length, rest: m[2] || '' };
  }

  function isFenceClose(fm, openMarker) {
    return Boolean(fm && openMarker && fm.ch === openMarker[0] && fm.len >= openMarker.length && !fm.rest.trim());
  }

  function stripInlineMd(text) {
    return String(text || '')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/~~([^~]+)~~/g, '$1')
      .replace(/(^|[^*\w])\*([^*\s](?:[^*]*[^*\s])?)\*(?!\*)/g, '$1$2')
      .trim();
  }

  function applyEmphasisMarks(str, discordMode) {
    let out = str.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    if (!discordMode) {
      out = out.replace(/(^|[^*\w])\*([^*\s\n](?:[^*\n]*[^*\s\n])?)\*(?!\*)/g, '$1<em>$2</em>');
    }
    return out;
  }

  function renderInline(text, opts) {
    const o = opts || {};
    const codeTokens = [];
    const linkTokens = [];
    const codeStyleAttr = o.codeStyle ? ' style="' + escapeAttrOnce(o.codeStyle) + '"' : '';
    let s = escapeHtml(text).replace(/`([^`\n]+)`/g, function (_, code) {
      const idx = codeTokens.length;
      codeTokens.push('<code' + codeStyleAttr + '>' + code + '</code>');
      return '\u0000AZUCODE' + idx + '\u0000';
    });

    const linkStyleAttr = o.linkStyle ? ' style="' + escapeAttrOnce(o.linkStyle) + '"' : '';
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_, label, href) {
      const cleanHref = String(href || '').trim();
      const fmtLabel = applyEmphasisMarks(label, o.discordMode);
      let tag;
      if (o.enableGuideLinks && /^\.?\/?[\w.-]+\.md(?:#[\w-]+)?$/i.test(cleanHref)) {
        const target = cleanHref.replace(/^\.\//, '');
        tag = '<a href="#" data-guide-link="' + escapeAttrOnce(target) + '"' + linkStyleAttr + '>' + fmtLabel + '</a>';
      } else if (/^https?:\/\//i.test(cleanHref)) {
        tag = '<a href="' + escapeAttrOnce(cleanHref) + '" target="_blank" rel="noopener noreferrer"' + linkStyleAttr + '>' + fmtLabel + '</a>';
      } else {
        tag = '<span>' + fmtLabel + '</span>';
      }
      const idx = linkTokens.length;
      linkTokens.push(tag);
      return '\u0000AZULINK' + idx + '\u0000';
    });

    s = applyEmphasisMarks(s, o.discordMode);

    if (linkTokens.length) {
      s = s.replace(/\u0000AZULINK(\d+)\u0000/g, function (_, idx) {
        return linkTokens[Number(idx)] || '';
      });
    }
    if (codeTokens.length) {
      s = s.replace(/\u0000AZUCODE(\d+)\u0000/g, function (_, idx) {
        return codeTokens[Number(idx)] || '';
      });
    }
    return s;
  }

  function isTableSepLine(line) {
    return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(String(line || '').trim());
  }

  function stripUnescapedTrailingPipe(str) {
    if (!str.endsWith('|')) return str;
    let slashes = 0;
    for (let i = str.length - 2; i >= 0 && str[i] === '\\'; i--) slashes++;
    return (slashes % 2 === 0) ? str.slice(0, -1) : str;
  }

  function parseTableRow(row) {
    const raw = stripUnescapedTrailingPipe(String(row || '').trim().replace(/^\|/, ''));
    const cells = [];
    let cur = '';
    let inTicks = 0;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '`') {
        let j = i;
        while (j < raw.length && raw[j] === '`') j++;
        const run = j - i;
        cur += raw.slice(i, j);
        if (inTicks === 0) inTicks = run;
        else if (run === inTicks) inTicks = 0;
        i = j - 1;
        continue;
      }
      if (ch === '\\' && inTicks === 0 && i + 1 < raw.length && raw[i + 1] === '|') {
        cur += '|';
        i++;
        continue;
      }
      if (ch === '|' && inTicks === 0) {
        cells.push(cur.trim());
        cur = '';
        continue;
      }
      cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  }

  function azuRenderMarkdown(md, options) {
    const opts = Object.assign({
      headingPrefix: 'guide-h-',
      enableGuideLinks: false,
      sourceLineAttr: false,
    }, options || {});
    const lines = String(md || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const html = [];
    const headings = [];
    const toc = [];
    let fenceMark = '';
    let codeBuf = [];
    let codeStart = 1;
    let listType = null;
    let tableRows = [];
    let tableStart = 1;

    const lineAttr = function (lineNo) {
      return opts.sourceLineAttr ? (' data-src-line="' + lineNo + '"') : '';
    };

    const flushList = function () {
      if (!listType) return;
      html.push(listType === 'ol' ? '</ol>' : '</ul>');
      listType = null;
    };

    const flushTable = function () {
      if (!tableRows.length) return;
      const header = parseTableRow(tableRows[0]);
      const bodyStart = (tableRows[1] && isTableSepLine(tableRows[1])) ? 2 : 1;
      let tbl = '<table' + lineAttr(tableStart) + '><thead><tr>' + header.map(function (c) {
        return '<th>' + renderInline(c, opts) + '</th>';
      }).join('') + '</tr></thead><tbody>';
      for (let i = bodyStart; i < tableRows.length; i++) {
        const cols = parseTableRow(tableRows[i]);
        tbl += '<tr>' + header.map(function (_, cIdx) {
          return '<td>' + renderInline(cols[cIdx] == null ? '' : cols[cIdx], opts) + '</td>';
        }).join('') + '</tr>';
      }
      tbl += '</tbody></table>';
      html.push(tbl);
      tableRows = [];
    };

    for (let idx = 0; idx < lines.length; idx++) {
      const lineNo = idx + 1;
      const raw = lines[idx];
      const trimmed = raw.trim();
      const fm = matchFenceLine(raw);

      if (fm && !fenceMark) {
        flushList();
        flushTable();
        fenceMark = fm.marker;
        codeBuf = [];
        codeStart = lineNo;
        continue;
      }
      if (fenceMark && isFenceClose(fm, fenceMark)) {
        html.push('<pre' + lineAttr(codeStart) + '><code>' + escapeHtml(codeBuf.join('\n')) + '</code></pre>');
        fenceMark = '';
        continue;
      }
      if (fenceMark) {
        codeBuf.push(raw);
        continue;
      }

      if (tableRows.length && trimmed && trimmed.includes('|')) {
        tableRows.push(raw);
        continue;
      }
      if (!tableRows.length && trimmed.includes('|') && (
        (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length > 2) ||
        (idx + 1 < lines.length && isTableSepLine(lines[idx + 1]))
      )) {
        flushList();
        tableStart = lineNo;
        tableRows.push(raw);
        continue;
      }
      flushTable();

      const hMatch = raw.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        flushList();
        const level = hMatch[1].length;
        const rawText = hMatch[2].trim();
        const plainText = stripInlineMd(rawText);
        const id = opts.headingPrefix + (headings.length + 1);
        headings.push({ id: id, level: level, text: plainText, line: lineNo });
        if (level === 2) toc.push({ id: id, title: plainText });
        html.push('<h' + level + ' id="' + id + '"' + lineAttr(lineNo) + '>' + renderInline(rawText, opts) + '</h' + level + '>');
        continue;
      }

      if (/^(?:[-*_]\s*){3,}$/.test(trimmed)) {
        flushList();
        html.push('<hr' + lineAttr(lineNo) + ' />');
        continue;
      }

      if (/^>\s?/.test(trimmed)) {
        flushList();
        html.push('<blockquote' + lineAttr(lineNo) + '>' + renderInline(trimmed.replace(/^>\s?/, ''), opts) + '</blockquote>');
        continue;
      }

      const ulMatch = raw.match(/^\s*[-*+]\s+(.+)$/);
      if (ulMatch) {
        if (listType !== 'ul') { flushList(); html.push('<ul>'); listType = 'ul'; }
        html.push('<li' + lineAttr(lineNo) + '>' + renderInline(ulMatch[1], opts) + '</li>');
        continue;
      }

      const olMatch = raw.match(/^\s*(\d+)\.\s+(.+)$/);
      if (olMatch) {
        if (listType !== 'ol') {
          flushList();
          const startNum = parseInt(olMatch[1], 10);
          html.push(startNum > 1 ? ('<ol start="' + startNum + '">') : '<ol>');
          listType = 'ol';
        }
        html.push('<li' + lineAttr(lineNo) + '>' + renderInline(olMatch[2], opts) + '</li>');
        continue;
      }

      if (!trimmed) {
        if (listType) {
          let nextLine = '';
          for (let k = idx + 1; k < lines.length; k++) {
            if (lines[k].trim()) { nextLine = lines[k]; break; }
          }
          const continuesList = (listType === 'ol' && /^\s*\d+\.\s+/.test(nextLine))
            || (listType === 'ul' && /^\s*[-*+]\s+/.test(nextLine));
          if (!continuesList) flushList();
        }
        continue;
      }
      flushList();
      html.push('<p' + lineAttr(lineNo) + '>' + renderInline(trimmed, opts) + '</p>');
    }

    flushList();
    flushTable();
    if (fenceMark) {
      html.push('<pre' + lineAttr(codeStart) + '><code>' + escapeHtml(codeBuf.join('\n')) + '</code></pre>');
    }
    return { html: html.join('\n'), headings: headings, toc: toc };
  }

  function azuRenderDiscordInline(text, options) {
    const o = options || {};
    return renderInline(text, {
      discordMode: true,
      enableGuideLinks: false,
      codeStyle: o.codeStyle || '',
      linkStyle: o.linkStyle || '',
    });
  }

  function azuRenderDiscordMd(desc, options) {
    const o = options || {};
    const isInline = o.mode === 'inline';
    const inlineOpts = isInline
      ? {
          codeStyle: o.codeStyle || 'background:rgba(0,0,0,.35);padding:1px 4px;border-radius:3px;font-size:12px;',
          linkStyle: o.linkStyle || 'color:#00a8fc;text-decoration:none;',
        }
      : { codeStyle: o.codeStyle || '', linkStyle: o.linkStyle || '' };
    const cls = Object.assign({
      h2: 'dc-h2',
      h3: 'dc-h3',
      sub: 'dc-sub',
      bullet: 'dc-bullet',
      line: 'dc-line',
      code: 'dc-code',
    }, o.classes || {});
    const wrapClass = function (c, body) {
      return c ? ('<div class="' + c + '">' + body + '</div>') : ('<div>' + body + '</div>');
    };
    const renderCodeBlock = function (buf) {
      const escaped = escapeHtml(buf.join('\n'));
      const style = 'margin:4px 0;padding:6px 8px;border-radius:4px;background:rgba(0,0,0,.35);font-size:12px;line-height:1.4;overflow-x:auto;white-space:pre-wrap;word-break:break-word;';
      return isInline
        ? '<pre style="' + style + '"><code>' + escaped + '</code></pre>'
        : '<pre class="' + escapeAttrOnce(cls.code || 'dc-code') + '" style="' + style + '"><code>' + escaped + '</code></pre>';
    };
    const lines = String(desc || '').split(/\r?\n/);
    const out = [];
    let fenceMark = '';
    let codeBuf = [];
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const fm = matchFenceLine(raw);
      if (fm && !fenceMark) {
        fenceMark = fm.marker;
        codeBuf = [];
        continue;
      }
      if (fenceMark && isFenceClose(fm, fenceMark)) {
        out.push(renderCodeBlock(codeBuf));
        fenceMark = '';
        codeBuf = [];
        continue;
      }
      if (fenceMark) {
        codeBuf.push(raw);
        continue;
      }
      if (raw.indexOf('## ') === 0) {
        const b = azuRenderDiscordInline(raw.slice(3), inlineOpts);
        out.push(isInline ? '<div style="font-size:16px;font-weight:700;color:#f2f3f5;margin:0 0 2px;line-height:1.3;">' + b + '</div>' : wrapClass(cls.h2, b));
      } else if (raw.indexOf('### ') === 0) {
        const b = azuRenderDiscordInline(raw.slice(4), inlineOpts);
        out.push(isInline ? '<div style="font-size:14px;font-weight:700;color:#f2f3f5;margin:6px 0 3px;line-height:1.35;">' + b + '</div>' : wrapClass(cls.h3, b));
      } else if (raw.indexOf('-# ') === 0) {
        const b = azuRenderDiscordInline(raw.slice(3), inlineOpts);
        out.push(isInline ? '<div style="font-size:11.5px;color:#949ba4;margin:0 0 4px;">' + b + '</div>' : wrapClass(cls.sub, b));
      } else if (raw.indexOf('- ') === 0) {
        const b = '• ' + azuRenderDiscordInline(raw.slice(2), inlineOpts);
        out.push(isInline ? '<div style="font-size:12.5px;color:#dbdee1;line-height:1.42;margin:2px 0 2px 10px;">' + b + '</div>' : wrapClass(cls.bullet, b));
      } else if (!raw.trim()) {
        out.push(isInline ? '<div style="height:4px;"></div>' : wrapClass(cls.line, ''));
      } else {
        const b = azuRenderDiscordInline(raw, inlineOpts);
        out.push(isInline ? '<div style="font-size:13px;color:#dbdee1;line-height:1.45;">' + b + '</div>' : wrapClass(cls.line, b));
      }
    }
    if (fenceMark) out.push(renderCodeBlock(codeBuf));
    return out.join('');
  }

  global.azuRenderMarkdown = azuRenderMarkdown;
  global.azuRenderDiscordInline = azuRenderDiscordInline;
  global.azuRenderDiscordMd = azuRenderDiscordMd;
})(window);
