"""Build-time article word count and estimated reading time helpers.

Python 3.9+, stdlib only. Reuses tools.common.markdown_code.strip_markdown_code.
"""
from __future__ import annotations

import html as _html
import re
from typing import Any

from tools.common.markdown_code import strip_markdown_code

DEFAULT_CJK_CPM = 380
DEFAULT_LATIN_WPM = 200

_RE_HTML_COMMENT = re.compile(r"<!--[\s\S]*?-->")
_RE_SCRIPT_STYLE = re.compile(r"<(script|style)\b[^>]*>[\s\S]*?</\1\s*>", re.IGNORECASE)
_RE_CUSTOM_KEY_BADGE = re.compile(r"\+\+\[\s*KEY\s*:[^\]\n]*\]\+\+", re.IGNORECASE)
_RE_CUSTOM_HIGHLIGHT = re.compile(r"\+\+\[[^\]\n]*\]((?:(?!\n[ \t]*\n)[\s\S])*?)\+\+")
_RE_INLINE_SECRET = re.compile(r"!!\[[^\]\n]*\](?:[ \t]*\"([^\"\n]+)\")?[ \t]*((?:(?!\n[ \t]*\n)[\s\S])*?)!!")
_RE_INLINE_STEALTH = re.compile(r"\?\?\[[^\]\n]*\](?:[ \t]*\"([^\"\n]+)\")?[ \t]*((?:(?!\n[ \t]*\n)[\s\S])*?)\?\?")
_RE_MD_REF_LINK = re.compile(r"\[([^\]\n]+)\]\[[^\]\n]*\]")
_RE_DIRECTIVE_LINE = re.compile(r"^[ \t]*:::[a-zA-Z0-9_-]*[^\n]*$", re.MULTILINE)
_RE_MD_IMAGE = re.compile(
    r"!\[[^\]\n]*\]\(\s*(?:<[^>\n]+>|(?:[^()\n]|\([^()\n]*\))+)\s*\)"
)
_RE_MD_REF_DEF = re.compile(r"^[ \t]*\[[^\]\n]+\]:[ \t]*\S+[^\n]*$", re.MULTILINE)
_RE_MD_LINK = re.compile(
    r"\[([^\]\n]+)\]\(\s*(?:<[^>\n]+>|(?:[^\s()]|\([^()\n]*\))+)(?:\s+[\"'][^\n]*?[\"'])?\s*\)"
)
_RE_BARE_URL = re.compile(r"https?://[^\s<>)\]]+", re.IGNORECASE)
_RE_HTML_TAG = re.compile(r"<[^>]+>")
_RE_TABLE_SEP = re.compile(r"^[ \t]*\|?(?:[ \t]*:?-{2,}:?[ \t]*\|)+[ \t]*:?-{2,}:?[ \t]*\|?[ \t]*$", re.MULTILINE)
_RE_MEDIA_TOKEN = re.compile(r"__[A-Z0-9_]+__")
_RE_INLINE_SVG = re.compile(r":svg\[[^\]\n]+\]:")
_RE_CJK_CHAR = re.compile(
    r"[\u3040-\u309f\u30a0-\u30ff\u3100-\u312f\u31f0-\u31ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]"
)
_RE_LATIN_WORD = re.compile(r"[A-Za-z0-9]+(?:['’.-][A-Za-z0-9]+)*")


def extract_readable_text(markdown: Any) -> str:
    """Strip code blocks, inline code, images, URLs, HTML tags, and custom system tokens."""
    if not isinstance(markdown, str) or not markdown.strip():
        return ""
    text = strip_markdown_code(markdown)
    text = _RE_HTML_COMMENT.sub(" ", text)
    text = _RE_SCRIPT_STYLE.sub(" ", text)
    text = _RE_CUSTOM_KEY_BADGE.sub(" ", text)
    text = _RE_CUSTOM_HIGHLIGHT.sub(r" \1 ", text)
    text = _RE_INLINE_SECRET.sub(lambda m: f" {m.group(1) or ''} {m.group(2) or ''} ", text)
    text = _RE_INLINE_STEALTH.sub(lambda m: f" {m.group(1) or ''} {m.group(2) or ''} ", text)
    text = _RE_INLINE_SVG.sub(" ", text)
    text = _RE_DIRECTIVE_LINE.sub(" ", text)
    text = _RE_MD_IMAGE.sub(" ", text)
    text = _RE_MD_REF_DEF.sub(" ", text)
    text = _RE_MD_LINK.sub(r"\1", text)
    text = _RE_MD_REF_LINK.sub(r"\1", text)
    text = _RE_BARE_URL.sub(" ", text)
    text = _RE_HTML_TAG.sub(" ", text)
    text = _html.unescape(text)
    text = _RE_TABLE_SEP.sub(" ", text)
    text = _RE_MEDIA_TOKEN.sub(" ", text)
    return text


def estimate_reading_stats(
    markdown: Any,
    *,
    cjk_cpm: int = DEFAULT_CJK_CPM,
    latin_wpm: int = DEFAULT_LATIN_WPM,
) -> tuple[int, int]:
    """Return (word_count, read_minutes) for mixed CJK/Latin Markdown content.

    Returns (0, 0) when no readable text remains (e.g. pure image galleries).
    """
    if cjk_cpm <= 0 or latin_wpm <= 0:
        raise ValueError("Reading speed parameters must be positive integers")
    plain = extract_readable_text(markdown)
    if not plain:
        return 0, 0
    cjk_count = len(_RE_CJK_CHAR.findall(plain))
    latin_count = len(_RE_LATIN_WORD.findall(plain))
    word_count = cjk_count + latin_count
    if word_count <= 0:
        return 0, 0
    raw_minutes = (cjk_count / cjk_cpm) + (latin_count / latin_wpm)
    read_minutes = max(1, int(raw_minutes + 0.5))
    return word_count, read_minutes
