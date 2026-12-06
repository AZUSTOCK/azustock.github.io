"""Shared Markdown code-fence and inline-code scanner/masker (Python 3.9+, stdlib only)."""
from __future__ import annotations

import re
from pathlib import Path
from tools.common.version_bridge import load_azu_workflows_tool

_REPO_ROOT = Path(__file__).resolve().parents[2]


def _wf_md_code():
    return load_azu_workflows_tool(_REPO_ROOT, "markdown_code")

_RE_QUOTE_PREFIX = re.compile(r'^\s*(?:>\s*)*')
_RE_FENCE_PLAIN = re.compile(r'(`{3,}|~{3,})(.*)$')
_RE_FENCE_WITH_LIST = re.compile(
    r'^[ \t]*(?:>[ \t]*)*(?:(?:[-+*]|\d+[.)])[ \t]+)?(`{3,}|~{3,})([^\n]*)$'
)
_RE_HTML_COMMENT = re.compile(r'<!--[\s\S]*?-->')


def _is_escaped(text: str, pos: int) -> bool:
    """Return True if the character at `pos` is preceded by an odd number of backslashes."""
    count = 0
    idx = pos - 1
    while idx >= 0 and text[idx] == '\\':
        count += 1
        idx -= 1
    return bool(count % 2)


def _iter_inline_code_spans(line: str):
    """Yield (start, end) ranges of single-line inline backtick code spans, ignoring escaped backticks."""
    n = len(line)
    i = 0
    while i < n:
        if line[i] != '`' or _is_escaped(line, i):
            i += 1
            continue
        run_end = i
        while run_end < n and line[run_end] == '`':
            run_end += 1
        size = run_end - i
        cursor = run_end
        closing = None
        while cursor < n:
            cand = line.find('`', cursor)
            if cand < 0:
                break
            cend = cand
            while cend < n and line[cend] == '`':
                cend += 1
            if cend - cand == size:
                closing = cend
                break
            cursor = cend
        if closing is None:
            i = run_end
        else:
            yield i, closing
            i = closing


def _match_fence(body: str, *, allow_list_prefix: bool):
    if allow_list_prefix:
        m = _RE_FENCE_WITH_LIST.match(body)
        return (m.group(1), m.group(2)) if m else None
    stripped = _RE_QUOTE_PREFIX.sub('', body)
    m = _RE_FENCE_PLAIN.match(stripped)
    return (m.group(1), m.group(2)) if m else None


def _is_opening_fence(marker: str, rest: str) -> bool:
    # Single-line triple-backtick inline code (e.g. ```code```) must not open a fenced block.
    return not (marker[0] == '`' and '`' in rest)


def _is_closing_fence(fence_char: str, fence_len: int, marker: str, rest: str) -> bool:
    return marker[0] == fence_char and len(marker) >= fence_len and not rest.strip()


def iter_fenced_lines(text: str, *, allow_list_prefix: bool = False):
    """Yield (offset, line, body, eol, in_fence) for each line in Markdown text."""
    wf = _wf_md_code()
    if wf is not None and hasattr(wf, "iter_fenced_lines"):
        yield from wf.iter_fenced_lines(text, allow_list_prefix=allow_list_prefix)
        return
    fence = None
    offset = 0
    for line in text.splitlines(keepends=True):
        body = line.rstrip('\r\n')
        eol = line[len(body):]
        matched = _match_fence(body, allow_list_prefix=allow_list_prefix)
        if fence is not None:
            yield offset, line, body, eol, True
            if matched and _is_closing_fence(fence[0], fence[1], matched[0], matched[1]):
                fence = None
        elif matched and _is_opening_fence(matched[0], matched[1]):
            fence = (matched[0][0], len(matched[0]))
            yield offset, line, body, eol, True
        else:
            yield offset, line, body, eol, False
        offset += len(line)


def mask_fenced_code_chars(text: str, chars: list[str], *, allow_list_prefix: bool = False) -> None:
    """Replace fenced code block characters in `chars` with spaces, preserving CR/LF offsets."""
    wf = _wf_md_code()
    if wf is not None and hasattr(wf, "mask_fenced_code_chars"):
        wf.mask_fenced_code_chars(text, chars, allow_list_prefix=allow_list_prefix)
        return
    for offset, line, _body, _eol, in_fence in iter_fenced_lines(text, allow_list_prefix=allow_list_prefix):
        if in_fence:
            for i in range(offset, offset + len(line)):
                if chars[i] not in '\r\n':
                    chars[i] = ' '


def scan_markdown_code(text: str, *, on_text=None, on_code_line=None, on_inline_code=None) -> str:
    """Scan Markdown fenced blocks and single-line inline code spans with callbacks."""
    wf = _wf_md_code()
    if wf is not None and hasattr(wf, "scan_markdown_code"):
        return wf.scan_markdown_code(text, on_text=on_text, on_code_line=on_code_line, on_inline_code=on_inline_code)
    out = []
    for _offset, line, body, eol, in_fence in iter_fenced_lines(text):
        if in_fence:
            out.append(on_code_line(body, eol) if on_code_line else line)
            continue
        parts = []
        last = 0
        for start, end in _iter_inline_code_spans(body):
            if start > last:
                chunk = body[last:start]
                parts.append(on_text(chunk) if on_text else chunk)
            code_span = body[start:end]
            parts.append(on_inline_code(code_span) if on_inline_code else code_span)
            last = end
        if last < len(body):
            chunk = body[last:]
            parts.append(on_text(chunk) if on_text else chunk)
        out.append(''.join(parts) + eol)
    return ''.join(out)


def transform_markdown_outside_code(text: str, transform_fn) -> str:
    """Apply `transform_fn` only to text segments outside fenced/inline Markdown code."""
    wf = _wf_md_code()
    if wf is not None and hasattr(wf, "transform_markdown_outside_code"):
        return wf.transform_markdown_outside_code(text, transform_fn)
    return scan_markdown_code(text, on_text=transform_fn)


def mask_markdown_code(text: str) -> str:
    """Mask fenced and inline code with equal-length spaces while preserving line endings."""
    wf = _wf_md_code()
    if wf is not None and hasattr(wf, "mask_markdown_code"):
        return wf.mask_markdown_code(text)
    return scan_markdown_code(
        text,
        on_code_line=lambda body, eol: (' ' * len(body)) + eol,
        on_inline_code=lambda span: ' ' * len(span),
    )


def strip_markdown_code(text: str) -> str:
    """Remove HTML comments, fenced code blocks, and single-line inline code spans."""
    wf = _wf_md_code()
    if wf is not None and hasattr(wf, "strip_markdown_code"):
        return wf.strip_markdown_code(text)
    cleaned = _RE_HTML_COMMENT.sub('', text)
    kept_lines = []
    for _o, _l, body, _e, in_fence in iter_fenced_lines(cleaned):
        if in_fence:
            continue
        parts = []
        last = 0
        for start, end in _iter_inline_code_spans(body):
            if start > last:
                parts.append(body[last:start])
            last = end
        if last < len(body):
            parts.append(body[last:])
        kept_lines.append(''.join(parts))
    return '\n'.join(kept_lines)
