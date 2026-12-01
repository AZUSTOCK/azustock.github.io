"""Markdown 程式碼區塊掃描與標籤／狀態／高光過期提醒引擎。"""
import re
from datetime import datetime, timedelta

from tools.common.cout import cout
from tools.config.site_config import EXPIRABLE_TAGS, METADATA_FLAG_TAGS, TAG_EXPIRE_DAYS

RE_TAG_EXPIRE = re.compile(
    r'^(' + ('|'.join(map(re.escape, sorted(EXPIRABLE_TAGS))) or '(?!)') + r'):\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2})$',
    re.IGNORECASE,
)
RE_DATE_STR = re.compile(r'^\d{4}[-/]\d{2}[-/]\d{2}$')
RE_HIGHLIGHT_BLOCK_OPEN = re.compile(r'^[ \t]*:::\s*highlight\[(.*?)\][ \t]*$', re.IGNORECASE | re.MULTILINE)
RE_HIGHLIGHT_INLINE = re.compile(r'\+\+\[(.*?)\][\s\S]*?\+\+')
RE_HIGHLIGHT_PURE_DATE = re.compile(r'^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$')
RE_HIGHLIGHT_SUFFIX_DATE = re.compile(r'^(.*?):\s*(\d{4})[-/](\d{1,2})[-/](\d{1,2})$')
RE_HIGHLIGHT_HIDE_FLAG = re.compile(r'^EXPIRED?$', re.IGNORECASE)

_RE_INLINE_CODE = re.compile(r'(`+)[^\n]*?\1')
_RE_QUOTE_PREFIX = re.compile(r'^\s*(?:>\s*)*')
_RE_FENCE_MARKER = re.compile(r'(`{3,}|~{3,})(.*)$')


def _scan_markdown_code(text, *, on_text=None, on_code_line=None, on_inline_code=None):
    """掃描 Markdown 的圍欄程式碼區塊與行內程式碼，分別回呼純文字與程式碼片段。"""
    out = []
    fence = None
    for line in text.splitlines(keepends=True):
        body = line.rstrip('\r\n')
        eol = line[len(body):]
        stripped = _RE_QUOTE_PREFIX.sub('', body)
        marker = _RE_FENCE_MARKER.match(stripped)
        if fence:
            out.append(on_code_line(body, eol) if on_code_line else line)
            if marker and marker[1][0] == fence[0] and len(marker[1]) >= len(fence) and not marker[2].strip():
                fence = None
            continue
        if marker and not (marker[1][0] == '`' and '`' in marker[2]):
            fence = marker[1]
            out.append(on_code_line(body, eol) if on_code_line else line)
            continue
        parts = []
        last = 0
        for match in _RE_INLINE_CODE.finditer(body):
            if match.start() > last:
                chunk = body[last:match.start()]
                parts.append(on_text(chunk) if on_text else chunk)
            code_span = match.group(0)
            parts.append(on_inline_code(code_span) if on_inline_code else code_span)
            last = match.end()
        if last < len(body):
            chunk = body[last:]
            parts.append(on_text(chunk) if on_text else chunk)
        out.append(''.join(parts) + eol)
    return ''.join(out)


def _transform_markdown_outside_code(text, transform_fn):
    """僅對 Markdown 程式碼區塊與行內程式碼以外的段落套用轉換函式。"""
    return _scan_markdown_code(text, on_text=transform_fn)


def mask_markdown_code(text):
    """將 Markdown 程式碼區塊與行內程式碼替換為等長空白並保留換行，避免範例語法誤報。"""
    return _scan_markdown_code(
        text,
        on_code_line=lambda body, eol: (' ' * len(body)) + eol,
        on_inline_code=lambda span: ' ' * len(span),
    )


_mask_markdown_code_preserve_lines = mask_markdown_code


def is_date_expired(date_value, expire_days=None, *, now=None):
    """判斷日期字串或 datetime 是否已超過指定過期天數（與 main.js 邏輯一致）。"""
    if expire_days is None:
        expire_days = TAG_EXPIRE_DAYS
    if now is None:
        now = datetime.now()
    if isinstance(date_value, datetime):
        target_dt = date_value
    else:
        try:
            clean = str(date_value).strip().replace('-', '/')
            parts = [int(p) for p in clean.split('/')]
            if len(parts) != 3:
                return False
            target_dt = datetime(parts[0], parts[1], parts[2])
        except (ValueError, TypeError):
            return False
    return (now - target_dt) > timedelta(days=expire_days)


def parse_highlight_badge_details(raw_badge):
    """解析 highlight 標籤中的文字、日期與 |EXPIRE / |EXPIRED 旗標。
    回傳 (badge_label, dt, date_str, hide_on_expire)；KEY: 觸發語法回傳 (None, None, None, False)。
    """
    trimmed = str(raw_badge or '').strip()
    if not trimmed or trimmed.startswith('KEY:'):
        return None, None, None, False

    hide_on_expire = False
    kept_segments = []
    for seg in trimmed.split('|'):
        clean_seg = seg.strip()
        if not clean_seg:
            continue
        if RE_HIGHLIGHT_HIDE_FLAG.fullmatch(clean_seg):
            hide_on_expire = True
        else:
            kept_segments.append(clean_seg)

    core = '|'.join(kept_segments).strip()
    badge_label = core
    date_str = None
    dt = None

    match = RE_HIGHLIGHT_PURE_DATE.match(core)
    if match:
        badge_label = ''
        date_str = match.group(0)
        y, m, d = int(match.group(1)), int(match.group(2)), int(match.group(3))
        try:
            dt = datetime(y, m, d)
        except ValueError:
            dt = None
    else:
        suffix_match = RE_HIGHLIGHT_SUFFIX_DATE.match(core)
        if suffix_match:
            badge_label = suffix_match.group(1).strip()
            y, m, d = int(suffix_match.group(2)), int(suffix_match.group(3)), int(suffix_match.group(4))
            date_str = f'{suffix_match.group(2)}-{suffix_match.group(3)}-{suffix_match.group(4)}'
            try:
                dt = datetime(y, m, d)
            except ValueError:
                dt = None

    return badge_label, dt, date_str, hide_on_expire


def _parse_highlight_badge_date(raw_badge):
    """解析 highlight 標籤中的日期與過期隱藏旗標 (|EXPIRE / |EXPIRED)，略過 KEY: 觸發語法。"""
    _, dt, _, hide_on_expire = parse_highlight_badge_details(raw_badge)
    return dt, hide_on_expire


def check_expiration_reminders(item_title, item_type, data_dict, detail_path, days=None, *, cout_obj=cout):
    """檢查 JSON 內的日期標籤或屬性是否過期，並交由 Cout 收集提醒"""
    if days is None:
        days = TAG_EXPIRE_DAYS
    now = datetime.now()
    expire_delta = timedelta(days=days)

    tags = data_dict.get('tags') or data_dict.get('TAGS')
    if tags:
        for t in tags:
            match = RE_TAG_EXPIRE.match(str(t))
            if match:
                try:
                    dt = datetime.strptime(match.group(2).replace('-', '/'), "%Y/%m/%d")
                    if now - dt > expire_delta:
                        cout_obj.collect_reminder(
                            "標籤過期", f"{item_type} '{item_title}' 的 '{t}' 已過 {days} 天。",
                            filepath=detail_path, color='yellow', icon_key='expired',
                        )
                except ValueError:
                    pass

    for key in (*METADATA_FLAG_TAGS, 'hidden'):
        val = data_dict.get(key) or data_dict.get(key.upper())
        if isinstance(val, str) and RE_DATE_STR.match(val):
            try:
                dt = datetime.strptime(val.replace('-', '/'), "%Y/%m/%d")
                if key == 'hidden':
                    if now >= dt:
                        cout_obj.collect_reminder(
                            "解封提醒", f"{item_type} '{item_title}' 的隱藏期限 '{val}' 已到期(現已公開)。",
                            filepath=detail_path, color='green', icon_key='unlock',
                        )
                elif now - dt > expire_delta:
                    cout_obj.collect_reminder(
                        "狀態過期", f"{item_type} '{item_title}' 的 '{key}: {val}' 已過 {days} 天。",
                        filepath=detail_path, color='yellow', icon_key='expired',
                    )
            except ValueError:
                pass


def check_markdown_highlight_expirations(item_title, md_content, md_path, days=None, *, cout_obj=cout):
    """掃描文章 Markdown 中的區塊與行內 highlight 日期，過期時交由 Cout 收集提醒。"""
    if not md_content:
        return
    if days is None:
        days = TAG_EXPIRE_DAYS
    now = datetime.now()
    expire_delta = timedelta(days=days)
    masked = _mask_markdown_code_preserve_lines(md_content)

    matches = []
    for m in RE_HIGHLIGHT_BLOCK_OPEN.finditer(masked):
        matches.append((m.start(), '區塊 highlight', m.group(1)))
    for m in RE_HIGHLIGHT_INLINE.finditer(masked):
        matches.append((m.start(), '行內 highlight', m.group(1)))
    matches.sort(key=lambda item: item[0])

    for pos, kind, raw_badge in matches:
        dt, hide_on_expire = _parse_highlight_badge_date(raw_badge)
        if dt is None:
            continue
        if now - dt > expire_delta:
            line_no = masked.count('\n', 0, pos) + 1
            mode_note = "(已隱藏)" if hide_on_expire else "(已降級為純內文)"
            cout_obj.collect_reminder(
                "高光過期",
                f"文章 '{item_title}' 第 {line_no} 行的{kind} '[{raw_badge.strip()}]' 已過 {days} 天 {mode_note}。",
                filepath=md_path,
                color='yellow',
                icon_key='expired',
            )
