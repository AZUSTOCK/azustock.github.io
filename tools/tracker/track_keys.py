"""Azustock 金鑰管理員 U0.0.1

互動選單：python track_keys.py
直接查詢：python track_keys.py --query StoryODiary --no-html
查詢位置：python track_keys.py --file chapter.md --kind locks --no-html
靜默查詢：python track_keys.py --silent on --no-html
產生面板：python track_keys.py --scan
開啟面板：python track_keys.py --open
自訂目錄：python track_keys.py --projects ./projects --output key_dashboard.html
"""

import bisect
from tools.common.markdown_code import mask_fenced_code_chars
from tools.common.paths import SKIP_SCAN_DIRS
import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path


# Preserve direct script execution as well as python -m.
if not __package__:
    import sys as _sys
    from pathlib import Path as _Path
    _sys.path.insert(0, str(_Path(__file__).resolve().parents[2]))
from tools.tracker.tracker_common import (
    build_location_record,
    filter_grouped_records, TrackerApp, styled, apply_changes, make_plan, read_text_cached)
from tools.tracker.tracker_sensitive_rules import sensitive_bypass, valid_sensitive_condition, discover_sensitive_templates

from tools.common.paths import ROOT_DIR
PROJECTS_DIR = str(ROOT_DIR / "projects")
OUTPUT_FILE = str(ROOT_DIR / "tools/tracker/reports/key_dashboard.html")
RE_SILENT = re.compile(r'\|SILENT', re.IGNORECASE)
RE_DETAIL_SILENT = re.compile(r'\|\s*SILENT\s*$', re.IGNORECASE)
RE_HIGHLIGHT = re.compile(r'\+\+(?:\[([^\]\n]*)\])?((?:(?!\r?\n[ \t]*\r?\n)[\s\S])*?)\+\+')
RE_INLINE = [
    (re.compile(r'!!\[([^\]\n]*)\](?:[ \t]*"[^"\n]+")?\s*((?:(?!\n[ \t]*\n)[\s\S])*?)!!'), 'Secret Inline'),
    (re.compile(r'\?\?\[([^\]\n]*)\](?:[ \t]*"[^"\n]+")?\s*((?:(?!\n[ \t]*\n)[\s\S])*?)\?\?'), 'Stealth Inline'),
]
RE_BLOCK = re.compile(r'^[ \t]*(?:>[ \t]*)*(?:(?:[-+*]|\d+[.)])[ \t]+)?:::[ \t]*(secret|stealth)(?:\[([^\]\n]*)\])?([^\n]*)$', re.IGNORECASE | re.MULTILINE)
RE_BLOCK_CLOSE = re.compile(r'^[ \t]*(?:>[ \t]*)*:::[ \t]*$', re.MULTILINE)
RE_BLOCK_CLOSE_TOP = re.compile(r'^:::[ \t]*$', re.MULTILINE)
results = {}
scan_info = {}
scanned = False
USE_COLOR = sys.stdout.isatty() and 'NO_COLOR' not in os.environ


def _split_read_proj_target(raw_proj):
    s = str(raw_proj or '').strip()
    if not s:
        return None, None
    if '@' not in s:
        return s, None
    parts = s.split('@')
    if len(parts) != 2 or not parts[0].strip() or not parts[1].strip():
        return None, None
    return parts[0].strip(), parts[1].strip()


def parse_read_key_spec(raw):
    """依前端 parseReadKeySpec 解析 READ: 虛擬閱讀金鑰語法（含 @group）。"""
    if not isinstance(raw, str):
        return None
    trimmed = raw.strip()
    if not re.match(r'^READ:', trimmed, re.IGNORECASE):
        return None
    silent = bool(RE_DETAIL_SILENT.search(trimmed))
    body = RE_DETAIL_SILENT.sub('', trimmed, count=1)[5:].strip()
    if not body:
        return None
    if body.endswith(':*'):
        proj_id, group_id = _split_read_proj_target(body[:-2])
        if proj_id:
            target_s = f'{proj_id}@{group_id}' if group_id else proj_id
            return {'type': 'project_all', 'project_id': proj_id, 'group_id': group_id, 'silent': silent, 'canonical': f'READ:{target_s}:*'}
        return None
    m_cnt = re.fullmatch(r'([^:|]+)\|(\d+)', body)
    if m_cnt:
        proj_id, group_id = _split_read_proj_target(m_cnt.group(1))
        cnt = int(m_cnt.group(2))
        if proj_id and cnt >= 1:
            target_s = f'{proj_id}@{group_id}' if group_id else proj_id
            return {'type': 'project_count', 'project_id': proj_id, 'group_id': group_id, 'count': cnt, 'silent': silent, 'canonical': f'READ:{target_s}|{cnt}'}
        return None
    m_art = re.fullmatch(r'([^:|@]+):([^:|@]+)', body)
    if m_art:
        proj_id = m_art.group(1).strip()
        art_id = m_art.group(2).strip()
        if proj_id and art_id:
            return {'type': 'article', 'project_id': proj_id, 'group_id': None, 'article_id': art_id, 'silent': silent, 'canonical': f'READ:{proj_id}:{art_id}'}
    return None


def extract_single_condition(raw):
    """依前端 isSingleKeyUnlocked 取得條件使用的基礎名稱（含 READ: 虛擬金鑰）。"""
    if not isinstance(raw, str):
        return None
    read_spec = parse_read_key_spec(raw)
    if read_spec:
        return read_spec['canonical']
    base = raw.split('|', 1)[0].strip()
    if '#' in base:
        base = base.split('#', 1)[0].strip()
    return base or None


def extract_condition_dnf(value):
    """依前端 parseKeyLogic DNF（OR of AND）語意解析 required_key 字串或陣列為 [[base_key, ...], ...]。"""
    if isinstance(value, str):
        groups = []
        for raw_group in value.split('||'):
            grp = raw_group.strip()
            if grp.startswith('(') and grp.endswith(')'):
                grp = grp[1:-1].strip()
            atoms = []
            for part in grp.split('&&'):
                base = extract_single_condition(part.strip())
                if base and base not in atoms:
                    atoms.append(base)
            if atoms:
                groups.append(atoms)
        return groups
    if isinstance(value, list):
        groups = []
        for item in value:
            if isinstance(item, list):
                atoms = []
                for leaf in item:
                    base = extract_single_condition(leaf.strip()) if isinstance(leaf, str) else None
                    if base and base not in atoms:
                        atoms.append(base)
                if atoms:
                    groups.append(atoms)
            elif isinstance(item, str):
                # 與前端 parseKeyLogic 一致：陣列內字串元素視為單一原子條件
                base = extract_single_condition(item.strip())
                if base:
                    groups.append([base])
        return groups
    return []


def extract_bases(raw_str):
    """依前端字串條件語法解析 OR/AND，保留 Unicode、符號及數字金鑰。"""
    if not isinstance(raw_str, str):
        return []
    found = []
    for group in extract_condition_dnf(raw_str):
        for base in group:
            if base not in found:
                found.append(base)
    return found


def parse_grant(raw, detail=False):
    """回傳單一發放語法的基礎金鑰與靜音狀態；依來源採用對應前端規則。"""
    if not isinstance(raw, str) or not raw.strip():
        return None
    if detail:
        silent = bool(RE_DETAIL_SILENT.search(raw))
        key = RE_DETAIL_SILENT.sub('', raw, count=1).strip()
        match = re.fullmatch(r'([^#|]+)(?:#([^/#|]+)(?:/(\d+))?)?', key)
        if not match or not match.group(1).strip() or (match.group(2) and not match.group(2).strip()):
            return None
        if match.group(3) and int(match.group(3)) < 1:
            return None
    else:
        silent = bool(RE_SILENT.search(raw))
        key = RE_SILENT.sub('', raw, count=1).strip()
        if not key:
            return None
        match = re.fullmatch(r'([^#]+)(?:#([^/]+)(?:/(\d+))?)?', key)
    base = match.group(1).strip() if match else key
    return (base, silent) if base else None


def add_record(base_key, record_type, file_path, line_num, raw_str, context, column=1, silent=None):
    entry = results.setdefault(base_key, {'getters': [], 'locks': []})
    entry[record_type].append(build_location_record(
        file_path, line_num, column, raw_str, context, record_type,
        silent=bool(silent) if record_type == 'getters' else None,
    ))


def json_field_positions(text, start=0):
    """讀取 JSON 物件的直接欄位及值的位置；重複欄位保留最後一個。"""
    decoder = json.JSONDecoder()
    index = start
    while index < len(text) and text[index].isspace():
        index += 1
    if index >= len(text) or text[index] != '{':
        return {}
    index += 1
    positions = {}
    while index < len(text):
        while index < len(text) and text[index].isspace():
            index += 1
        if index >= len(text) or text[index] == '}':
            break
        field_start = index
        name, index = decoder.raw_decode(text, index)
        while text[index].isspace():
            index += 1
        index += 1
        while text[index].isspace():
            index += 1
        value_start = index
        value, index = decoder.raw_decode(text, index)
        positions[name] = {'field_start': field_start, 'value_start': value_start, 'value': value}
        while index < len(text) and text[index].isspace():
            index += 1
        if index < len(text) and text[index] == ',':
            index += 1
    return positions


def json_string_leaves(text, start, max_depth=2):
    """取得字串及精確的引號位置；不把物件裡的其他字串視為金鑰。"""
    decoder = json.JSONDecoder()
    def walk(index, depth):
        while index < len(text) and text[index].isspace():
            index += 1
        if text[index] != '[':
            value, end = decoder.raw_decode(text, index)
            if isinstance(value, str):
                yield value, index, depth
            return end
        index += 1
        while True:
            while index < len(text) and text[index].isspace():
                index += 1
            if text[index] == ']':
                return index + 1
            if depth < max_depth:
                index = yield from walk(index, depth + 1)
            else:
                _, index = decoder.raw_decode(text, index)
            while index < len(text) and text[index].isspace():
                index += 1
            if text[index] == ',':
                index += 1
    yield from walk(start, 0)


def _escaped(text, pos):
    count = 0
    pos -= 1
    while pos >= 0 and text[pos] == '\\':
        count += 1
        pos -= 1
    return bool(count % 2)


_RE_HTML_CODE = re.compile(
    r'<!--[\s\S]*?(?:-->|$)|<(pre|script|style)\b[^>]*>[\s\S]*?(?:</\1\s*>|$)',
    re.IGNORECASE,
)
_RE_HTML_BLOCK = re.compile(
    r'^[ \t]*(?:>[ \t]*)*</?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?=[\s/>])',
    re.IGNORECASE,
)
_RE_PARA_BREAK = re.compile(r'\r?\n[ \t]*\r?\n')


def _mask_markdown_for_keys(text):
    """遮蔽程式碼、HTML 區塊與註解，保留每個字元的位置和換行供金鑰定位。"""
    chars = list(text)
    dirty = False

    def hide(start, end):
        nonlocal dirty
        for i in range(start, end):
            ch = chars[i]
            if ch != '\n' and ch != '\r' and ch != ' ':
                chars[i] = ' '
                dirty = True

    mask_fenced_code_chars(text, chars, allow_list_prefix=True)

    masked = ''.join(chars)
    dirty = False
    for match in _RE_HTML_CODE.finditer(masked):
        hide(match.start(), match.end())
    if dirty:
        masked = ''.join(chars)
        dirty = False

    # 常見 HTML 區塊連續行由 Marked 原樣輸出；空行後的 Markdown 才重新解析。
    in_html, offset = False, 0
    for line in masked.splitlines(keepends=True):
        if in_html and not line.strip():
            in_html = False
        elif in_html or _RE_HTML_BLOCK.match(line):
            in_html = True
            hide(offset, offset + len(line))
        offset += len(line)
    if dirty:
        masked = ''.join(chars)
        dirty = False

    if '`' in masked:
        paragraph_breaks = [match.start() for match in _RE_PARA_BREAK.finditer(masked)]
        index = 0
        total = len(masked)
        while index < total:
            pos = masked.find('`', index)
            if pos < 0:
                break
            if _escaped(masked, pos):
                index = pos + 1
                continue
            end_run = pos
            while end_run < total and masked[end_run] == '`':
                end_run += 1
            size = end_run - pos
            break_index = bisect.bisect_left(paragraph_breaks, end_run)
            limit = paragraph_breaks[break_index] if break_index < len(paragraph_breaks) else total
            cursor, closing = end_run, None
            while cursor < limit:
                candidate = masked.find('`', cursor, limit)
                if candidate < 0:
                    break
                run_end = candidate
                while run_end < limit and masked[run_end] == '`':
                    run_end += 1
                if run_end - candidate == size:
                    closing = run_end
                    break
                cursor = run_end
            if closing is None:
                index = end_run
            else:
                hide(pos, closing)
                index = closing
    return ''.join(chars) if dirty else masked


mask_markdown_code = _mask_markdown_for_keys


def markdown_grants(text, masked=None):
    """提供有效 KEY 高光的原始內容與精確範圍，也供 SILENT 預覽使用。"""
    masked = _mask_markdown_for_keys(text) if masked is None else masked
    for match in RE_HIGHLIGHT.finditer(masked):
        if _escaped(masked, match.start()) or match.group(1) is None:
            continue
        badge = match.group(1)
        prefix = re.match(r'\s*KEY:', badge)
        if not prefix:
            continue
        start, end = match.start(1) + prefix.end(), match.end(1)
        raw = text[start:end]
        parsed = parse_grant(raw)
        if parsed:
            yield {'start': start, 'end': end, 'token_start': match.start(), 'raw': raw,
                   'base': parsed[0], 'silent': parsed[1]}


def markdown_block_context(text, match):
    """辨識一般區塊、引言及清單縮排，排除未被 Markdown 解析的縮排範例。"""
    header = match.group(0)
    prefix = header[:header.find(':::')]
    if '>' in prefix or re.search(r'(?:[-+*]|\d+[.)])[ \t]+$', prefix):
        return True
    indent = len(prefix.expandtabs(4))
    def previous_line(end):
        if end <= 0:
            return None, 0
        if text[end - 1] == '\n':
            end -= 1
        start = text.rfind('\n', 0, end) + 1
        return text[start:end].rstrip('\r'), start
    line, cursor = previous_line(match.start())
    if indent:
        while line is not None:
            if not line.strip():
                line, cursor = previous_line(cursor)
                continue
            line_indent = len(line) - len(line.lstrip(' '))
            if line_indent < indent:
                return bool(re.match(r'^[ \t]*(?:[-+*]|\d+[.)])[ \t]+', line))
            line, cursor = previous_line(cursor)
        return False
    if line is None or not line.strip():
        return True
    return bool(re.match(r'^[ \t]*(?:#{1,6}[ \t]|(?:[-+*]|\d+[.)])[ \t]+|(?:---+|\*\*\*+|___+)[ \t]*$)', line))


def collect_keys():
    global results, scan_info, scanned
    if not Path(PROJECTS_DIR).is_dir():
        raise FileNotFoundError('找不到專案目錄：' + os.path.abspath(PROJECTS_DIR))
    results = {}
    scanned = False
    total_files, errors = 0, []
    templates = discover_sensitive_templates(PROJECTS_DIR)
    for root, dirs, files in os.walk(PROJECTS_DIR, onerror=lambda error: errors.append(str(error))):
        dirs.sort()
        for name in sorted(files):
            if not (name.lower().endswith('.md') or name == 'detail.json'):
                continue
            path = os.path.join(root, name)
            total_files += 1
            try:
                text = read_text_cached(path, encoding='utf-8-sig')
                lines = text.splitlines()
                starts = [0] + [match.end() for match in re.finditer('\n', text)]
                def record(base, kind, raw, offset, silent=None):
                    line = bisect.bisect_right(starts, offset)
                    column = offset - starts[line - 1] + 1
                    context = lines[line - 1] if line <= len(lines) else ''
                    add_record(base, kind, path, line, raw, context, column, silent)

                if name.lower().endswith('.md'):
                    masked = _mask_markdown_for_keys(text)
                    for item in markdown_grants(text, masked):
                        record(item['base'], 'getters', item['raw'], item['token_start'], item['silent'])
                    for pattern, label in RE_INLINE:
                        for match in pattern.finditer(masked):
                            if _escaped(masked, match.start()):
                                continue
                            raw = text[match.start(1):match.end(1)] or 'DEFAULT_KEY'
                            for base in extract_bases(raw):
                                record(base, 'locks', '[' + label + '] ' + raw, match.start())
                    for match in RE_BLOCK.finditer(masked):
                        if not markdown_block_context(masked, match):
                            continue
                        prefix = match.group(0)[:match.group(0).find(':::')]
                        close_pattern = RE_BLOCK_CLOSE if prefix else RE_BLOCK_CLOSE_TOP
                        if not close_pattern.search(masked, match.end()):
                            continue
                        kind = match.group(1).lower()
                        tail = match.group(3)
                        if tail and (kind != 'secret' or not re.fullmatch(r'[ \t]*"[^"\n]+"', tail)):
                            continue
                        raw = text[match.start(2):match.end(2)] if match.group(2) is not None else ''
                        raw = raw or 'DEFAULT_KEY'
                        for base in extract_bases(raw):
                            record(base, 'locks', '[' + kind.title() + ' Block] ' + raw,
                                   match.start() + match.group(0).find(':::'))
                else:
                    data = json.loads(text)
                    if not isinstance(data, dict):
                        raise ValueError('detail.json 的頂層必須是物件')
                    fields = json_field_positions(text)
                    for field in ('key', 'required_key', 'sensitive'):
                        name_used = field if data.get(field) else field.upper()
                        item = fields.get(name_used)
                        if not item or not item['value'] or isinstance(item['value'], bool):
                            continue
                        value, start = item['value'], item['value_start']
                        if field == 'key' and isinstance(value, (str, list)):
                            for raw, offset, _ in json_string_leaves(text, start, max_depth=1):
                                parsed = parse_grant(raw, detail=True)
                                if parsed:
                                    record(parsed[0], 'getters', '[JSON key] ' + raw, offset, parsed[1])
                        elif field == 'required_key' and isinstance(value, (str, list)):
                            for raw, offset, depth in json_string_leaves(text, start):
                                bases = extract_bases(raw) if depth == 0 else [extract_single_condition(raw)]
                                for base in bases:
                                    if base:
                                        record(base, 'locks', '[JSON required_key] ' + raw, offset)
                        elif field == 'sensitive':
                            if isinstance(value, dict):
                                rules = {}
                                for raw_type, rule in json_field_positions(text, start).items():
                                    condition = rule['value']
                                    if condition is False:
                                        continue
                                    name = raw_type.strip().upper()
                                    known = name in templates
                                    warning_type = name if known else 'DEFAULT'
                                    if not known:
                                        errors.append(path + ': 未知的 sensitive 類型 ' + raw_type + '；將顯示 DEFAULT。')
                                    if warning_type in rules:
                                        rules[warning_type] = None
                                        errors.append(path + ': sensitive 類型 ' + warning_type + ' 重複；其略過條件無效。')
                                        continue
                                    rules[warning_type] = rule if known else None
                                    if known and condition is not True and not valid_sensitive_condition(condition):
                                        rules[warning_type] = None
                                        errors.append(path + ': sensitive 類型 ' + warning_type + ' 的略過條件無效；將顯示警告。')
                                for warning_type, rule in rules.items():
                                    if not rule or rule['value'] is True:
                                        continue
                                    for raw, offset, depth in json_string_leaves(text, rule['value_start']):
                                        bases = extract_bases(raw) if depth == 0 else [extract_single_condition(raw)]
                                        for base in bases:
                                            if base:
                                                record(base, 'locks', '[JSON sensitive ' + warning_type + ' bypass] ' + raw, offset)
                            else:
                                bypass = sensitive_bypass(value, templates)
                                for base in extract_bases(bypass):
                                    record(base, 'locks', '[JSON sensitive Bypass] ' + str(value), start)

                    # 前端會解析專案／文章標題、簡介和群組文字中的 ??[key] 偽裝。
                    dynamic_fields = []
                    for field in ('title', 'description'):
                        if field in fields:
                            dynamic_fields.append(fields[field])
                    groups = fields.get('groups')
                    if groups and isinstance(groups['value'], dict):
                        for group in json_field_positions(text, groups['value_start']).values():
                            if isinstance(group['value'], dict):
                                inner = json_field_positions(text, group['value_start'])
                                dynamic_fields.extend(inner[field] for field in ('title', 'description') if field in inner)
                    for item in dynamic_fields:
                        if not isinstance(item['value'], str):
                            continue
                        for match in RE_INLINE[1][0].finditer(item['value']):
                            raw = match.group(1) or 'DEFAULT_KEY'
                            for base in extract_bases(raw):
                                record(base, 'locks', '[JSON dynamic text] ' + raw, item['value_start'])
            except (OSError, UnicodeError, ValueError, TypeError) as error:
                errors.append(path + ': ' + str(error))
    scan_info = {'time': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
                 'files': total_files, 'errors': errors,
                 'root': os.path.abspath(PROJECTS_DIR), 'sensitive_templates': sorted(templates)}
    scanned = True
    return results


def _tarjan_scc(nodes, adjacency):
    """回傳有向圖的強連通元件（SCC）清單。"""
    index = 0
    indices = {}
    lowlink = {}
    stack = []
    on_stack = set()
    components = []

    def strongconnect(v):
        nonlocal index
        indices[v] = index
        lowlink[v] = index
        index += 1
        stack.append(v)
        on_stack.add(v)
        for w in adjacency.get(v, ()):
            if w not in indices:
                strongconnect(w)
                if lowlink[w] < lowlink[v]:
                    lowlink[v] = lowlink[w]
            elif w in on_stack:
                if indices[w] < lowlink[v]:
                    lowlink[v] = indices[w]
        if lowlink[v] == indices[v]:
            comp = []
            while True:
                w = stack.pop()
                on_stack.remove(w)
                comp.append(w)
                if w == v:
                    break
            components.append(comp)

    for v in sorted(nodes):
        if v not in indices:
            strongconnect(v)
    return components


def _classify_item_dir(file_abs, projects_root):
    """將檔案絕對路徑對應到所屬專案或文章節點（含父專案 ID）。"""
    path = Path(os.path.abspath(file_abs))
    try:
        rel_dir = path.parent.relative_to(projects_root).as_posix()
    except ValueError:
        rel_dir = path.parent.name
    if rel_dir == '.':
        rel_dir = ''
    parts = [p for p in rel_dir.split('/') if p]
    if 'articles' in parts:
        idx = parts.index('articles')
        proj_rel = '/'.join(parts[:idx])
        parent_id = f'project:{proj_rel}' if proj_rel else None
        art_rel = '/'.join(parts[:idx + 2]) if idx + 1 < len(parts) else rel_dir
        return f'article:{art_rel}', 'article', art_rel, parent_id
    if len(parts) >= 2:
        proj_rel = '/'.join(parts[:2])
        return f'project:{proj_rel}', 'project', proj_rel, None
    if len(parts) == 1:
        return f'project:{parts[0]}', 'project', parts[0], None
    return 'project:.', 'project', '', None


def build_key_graph(projects_dir=None, *, key_results=None):
    """重用 collect_keys() 建構金鑰相依圖並診斷死鎖、無來源、孤兒與不可達授予點。"""
    global PROJECTS_DIR, results, scan_info, scanned
    root_path = Path(os.path.abspath(projects_dir if projects_dir is not None else PROJECTS_DIR))
    if key_results is None:
        prev_dir = PROJECTS_DIR
        prev_results, prev_scan_info, prev_scanned = results, scan_info, scanned
        try:
            PROJECTS_DIR = str(root_path)
            data_results = collect_keys()
            errors = list(scan_info.get('errors', []))
        finally:
            PROJECTS_DIR = prev_dir
            results, scan_info, scanned = prev_results, prev_scan_info, prev_scanned
    else:
        data_results = key_results
        errors = list(scan_info.get('errors', []))

    detail_cache = {}

    def read_detail(rel_dir):
        if rel_dir in detail_cache:
            return detail_cache[rel_dir]
        dpath = (root_path / rel_dir / 'detail.json') if rel_dir else (root_path / 'detail.json')
        parsed = {}
        if dpath.is_file():
            try:
                obj = json.loads(read_text_cached(dpath, encoding='utf-8-sig'))
                if isinstance(obj, dict):
                    parsed = obj
            except (OSError, UnicodeError, ValueError):
                pass
        detail_cache[rel_dir] = parsed
        return parsed

    item_nodes = {}
    key_meta = {}
    edges = []
    seen_edges = set()

    def ensure_item(node_id, kind, rel_dir, parent_id, fallback_edit=''):
        if node_id not in item_nodes:
            detail = read_detail(rel_dir)
            label = str(detail.get('title') or detail.get('id') or (rel_dir.split('/')[-1] if rel_dir else 'projects')).strip()
            default_detail = f'{rel_dir}/detail.json' if rel_dir else 'detail.json'
            edit_path = default_detail if (root_path / default_detail).is_file() else fallback_edit
            req_val = detail.get('required_key') or detail.get('REQUIRED_KEY')
            dnf = extract_condition_dnf(req_val) if req_val and not isinstance(req_val, bool) else []
            item_nodes[node_id] = {
                'id': node_id,
                'kind': kind,
                'label': label,
                'rel_dir': rel_dir,
                'edit_path': edit_path,
                'parent_id': parent_id,
                'dnf': dnf,
                'grants': set(),
                'grant_records': [],
                'req_keys': {k for grp in dnf for k in grp},
            }
        elif not item_nodes[node_id]['edit_path'] and fallback_edit:
            item_nodes[node_id]['edit_path'] = fallback_edit
        if parent_id and parent_id not in item_nodes:
            parent_rel = parent_id.split(':', 1)[1]
            ensure_item(parent_id, 'project', parent_rel, None)
        return item_nodes[node_id]

    def rel_file(rec):
        raw_abs = rec.get('raw_abs') or rec.get('file') or ''
        try:
            return Path(os.path.abspath(raw_abs)).relative_to(root_path).as_posix()
        except ValueError:
            return str(rec.get('file') or '').replace('\\', '/')

    def push_edge(src, dst, kind, *, blocking=False, silent=False, file_rel='', line=1, raw=''):
        sig = (src, dst, kind, blocking, file_rel, line)
        if sig in seen_edges:
            return
        seen_edges.add(sig)
        edges.append({
            'from': src,
            'to': dst,
            'kind': kind,
            'blocking': bool(blocking),
            'silent': bool(silent),
            'file': file_rel,
            'line': int(line or 1),
            'raw': str(raw or ''),
        })

    for key_name in sorted(data_results.keys(), key=lambda s: s.casefold()):
        entry = data_results[key_name]
        getters = list(entry.get('getters') or ())
        locks = list(entry.get('locks') or ())
        key_id = f'key:{key_name}'
        key_meta[key_name] = {
            'id': key_id,
            'key': key_name,
            'getters': [],
            'locks': [],
            'silent_only': bool(getters) and all(bool(g.get('silent')) for g in getters),
            'granting_items': set(),
        }
        for rec in getters:
            raw_abs = rec.get('raw_abs') or rec.get('file') or ''
            nid, kind, rel_dir, parent_id = _classify_item_dir(raw_abs, root_path)
            frel = rel_file(rec)
            item = ensure_item(nid, kind, rel_dir, parent_id, fallback_edit=frel)
            item['grants'].add(key_name)
            g_info = {
                'key': key_name,
                'item': nid,
                'label': item['label'],
                'file': frel,
                'line': int(rec.get('line') or 1),
                'silent': bool(rec.get('silent')),
                'raw': str(rec.get('raw') or ''),
            }
            item['grant_records'].append(g_info)
            key_meta[key_name]['getters'].append(g_info)
            key_meta[key_name]['granting_items'].add(nid)
            push_edge(nid, key_id, 'grants', blocking=True, silent=bool(rec.get('silent')),
                      file_rel=frel, line=g_info['line'], raw=g_info['raw'])

        for rec in locks:
            raw_abs = rec.get('raw_abs') or rec.get('file') or ''
            nid, kind, rel_dir, parent_id = _classify_item_dir(raw_abs, root_path)
            frel = rel_file(rec)
            item = ensure_item(nid, kind, rel_dir, parent_id, fallback_edit=frel)
            raw_str = str(rec.get('raw') or '')
            is_blocking = raw_str.startswith('[JSON required_key]')
            if is_blocking and key_name not in item['req_keys']:
                item['req_keys'].add(key_name)
                if not item['dnf']:
                    item['dnf'].append([key_name])
            l_info = {
                'key': key_name,
                'item': nid,
                'label': item['label'],
                'file': frel,
                'line': int(rec.get('line') or 1),
                'blocking': is_blocking,
                'raw': raw_str,
            }
            key_meta[key_name]['locks'].append(l_info)
            push_edge(nid, key_id, 'requires', blocking=is_blocking,
                      file_rel=frel, line=l_info['line'], raw=raw_str)

    # 若存在 READ: 虛擬閱讀條件，掃描專案與文章 detail.json 並建立對應的自動發放來源
    read_key_specs = {k: spec for k in key_meta if (spec := parse_read_key_spec(k))}
    if read_key_specs and root_path.is_dir():
        proj_by_id = {}
        art_by_pair = {}
        arts_by_proj = {}
        proj_id_by_rel = {}
        for dpath in sorted(root_path.rglob('detail.json')):
            if any(part in SKIP_SCAN_DIRS for part in dpath.parts):
                continue
            nid, kind, rel_dir, parent_id = _classify_item_dir(str(dpath), root_path)
            detail = read_detail(rel_dir)
            item_id = str(detail.get('id') or (rel_dir.split('/')[-1] if rel_dir else '')).strip()
            if not item_id:
                continue
            if kind == 'project':
                proj_by_id[item_id] = (nid, rel_dir, detail)
                proj_id_by_rel[rel_dir] = item_id
            elif kind == 'article' and parent_id:
                parent_rel = parent_id.split(':', 1)[1]
                parent_detail = read_detail(parent_rel)
                proj_id = proj_id_by_rel.get(parent_rel) or str(parent_detail.get('id') or parent_rel.split('/')[-1]).strip()
                if proj_id:
                    art_by_pair[(proj_id, item_id)] = (nid, rel_dir, parent_id, detail)
                    arts_by_proj.setdefault(proj_id, []).append((nid, rel_dir, parent_id, detail))

        for key_name, spec in read_key_specs.items():
            key_id = f'key:{key_name}'
            src_node = None
            raw_desc = f'[AUTO READ] {key_name}'
            if spec['type'] == 'article':
                found = art_by_pair.get((spec['project_id'], spec['article_id']))
                if found:
                    nid, rel_dir, parent_id, _ = found
                    src_node = ensure_item(nid, 'article', rel_dir, parent_id)
            elif spec['type'] in ('project_count', 'project_all'):
                found = proj_by_id.get(spec['project_id'])
                proj_arts = arts_by_proj.get(spec['project_id'], [])
                group_id = spec.get('group_id')
                if found and group_id:
                    p_groups = found[2].get('groups') if isinstance(found[2].get('groups'), dict) else {}
                    def_grp = next((gid for gid, ginfo in p_groups.items() if isinstance(ginfo, dict) and ginfo.get('default')), '')
                    proj_arts = [a for a in proj_arts if (str(a[3].get('group') or '').strip() or def_grp) == group_id]
                req_n = spec['count'] if spec['type'] == 'project_count' else 1
                if found and len(proj_arts) >= req_n:
                    nid, rel_dir, _ = found
                    src_node = ensure_item(nid, 'project', rel_dir, None)
            if src_node:
                nid = src_node['id']
                src_node['grants'].add(key_name)
                g_info = {
                    'key': key_name,
                    'item': nid,
                    'label': src_node['label'],
                    'file': src_node['edit_path'],
                    'line': 1,
                    'silent': False,
                    'raw': raw_desc,
                }
                src_node['grant_records'].append(g_info)
                key_meta[key_name]['getters'].append(g_info)
                key_meta[key_name]['granting_items'].add(nid)
                push_edge(nid, key_id, 'grants', blocking=True, silent=False,
                          file_rel=src_node['edit_path'], line=1, raw=raw_desc)

    # 若父專案有上鎖，建立文章繼承邊
    for nid, item in list(item_nodes.items()):
        pid = item.get('parent_id')
        if pid and pid in item_nodes and item_nodes[pid]['dnf']:
            push_edge(nid, pid, 'inherits', blocking=True, file_rel=item['edit_path'], line=1, raw='繼承父專案上鎖條件')

    # 不動點可達性分析（完整支援 DNF OR/AND 與父專案鎖繼承）
    unlocked_keys = set()
    reachable_items = set()
    changed = True
    while changed:
        changed = False
        for nid, item in item_nodes.items():
            if nid in reachable_items:
                continue
            pid = item.get('parent_id')
            if pid and pid in item_nodes and pid not in reachable_items:
                continue
            dnf = item['dnf']
            if not dnf or any(all(k in unlocked_keys for k in grp) for grp in dnf):
                reachable_items.add(nid)
                for granted in item['grants']:
                    if granted not in unlocked_keys:
                        unlocked_keys.add(granted)
                changed = True

    # 1. 無來源鑰匙（有上鎖但無任何發放點）
    missing_sources = [
        {'key': k, 'locks': meta['locks']}
        for k, meta in key_meta.items()
        if meta['locks'] and not meta['getters']
    ]

    # 2. 孤兒鑰匙（有發放但無任何上鎖點）
    orphan_keys = [
        {'key': k, 'getters': meta['getters'], 'silent_only': meta['silent_only']}
        for k, meta in key_meta.items()
        if meta['getters'] and not meta['locks']
    ]

    # 3. 靜默專用鑰匙（提示：全部發放點皆為 SILENT）
    silent_only_keys = [
        {'key': k, 'getters': meta['getters']}
        for k, meta in key_meta.items()
        if meta['silent_only']
    ]

    # 4. 不可達授予點（所在項目無法在初始狀態逐步解開）
    unreachable_grants = []
    for nid, item in sorted(item_nodes.items()):
        if nid in reachable_items or not item['grant_records']:
            continue
        blocked = sorted(k for k in item['req_keys'] if k not in unlocked_keys)
        pid = item.get('parent_id')
        if pid and pid in item_nodes and pid not in reachable_items:
            p_blocked = [k for k in item_nodes[pid]['req_keys'] if k not in unlocked_keys]
            for pk in p_blocked:
                tag = f'{pk}（父專案）'
                if tag not in blocked:
                    blocked.append(tag)
        for g in item['grant_records']:
            unreachable_grants.append({**g, 'blocked_by': blocked})

    # 5. 循環依賴（死鎖）：僅針對未達節點建阻塞依賴圖並以 Tarjan SCC 偵測
    adj = {}
    unreached_nodes = set()
    for nid, item in item_nodes.items():
        if nid in reachable_items:
            continue
        unreached_nodes.add(nid)
        deps = set()
        for k in item['req_keys']:
            if k not in unlocked_keys and k in key_meta:
                kid = f'key:{k}'
                deps.add(kid)
                unreached_nodes.add(kid)
        pid = item.get('parent_id')
        if pid and pid in item_nodes and pid not in reachable_items:
            deps.add(pid)
            unreached_nodes.add(pid)
        adj[nid] = sorted(deps)
    for k, meta in key_meta.items():
        if k in unlocked_keys:
            continue
        kid = f'key:{k}'
        g_items = [gid for gid in sorted(meta['granting_items']) if gid not in reachable_items]
        if g_items:
            unreached_nodes.add(kid)
            adj[kid] = g_items

    cycles = []
    deadlock_keys = set()
    deadlock_items = set()
    for comp in _tarjan_scc(unreached_nodes, adj):
        has_cycle = len(comp) > 1 or (len(comp) == 1 and comp[0] in adj.get(comp[0], ()))
        if not has_cycle:
            continue
        c_keys = sorted(n.split(':', 1)[1] for n in comp if n.startswith('key:'))
        c_items = sorted(n for n in comp if not n.startswith('key:'))
        if not c_keys:
            continue
        deadlock_keys.update(c_keys)
        deadlock_items.update(c_items)
        cycles.append({
            'keys': c_keys,
            'items': [
                {'id': cid, 'label': item_nodes[cid]['label'], 'edit_path': item_nodes[cid]['edit_path']}
                for cid in c_items if cid in item_nodes
            ],
            'nodes': sorted(comp),
        })

    out_nodes = []
    for k, meta in sorted(key_meta.items(), key=lambda p: p[0].casefold()):
        if k in deadlock_keys:
            status = 'deadlock'
        elif not meta['getters'] and meta['locks']:
            status = 'missing'
        elif meta['getters'] and k not in unlocked_keys:
            status = 'unreachable'
        elif meta['getters'] and not meta['locks']:
            status = 'orphan'
        else:
            status = 'ok'
        first_loc = (meta['getters'] or meta['locks'] or [{}])[0]
        out_nodes.append({
            'id': meta['id'],
            'kind': 'key',
            'label': k,
            'status': status,
            'reachable': k in unlocked_keys,
            'silent_only': meta['silent_only'],
            'getters': len(meta['getters']),
            'locks': len(meta['locks']),
            'edit_path': first_loc.get('file', ''),
            'edit_line': first_loc.get('line', 1),
        })
    for nid, item in sorted(item_nodes.items()):
        out_nodes.append({
            'id': nid,
            'kind': item['kind'],
            'label': item['label'],
            'rel_dir': item['rel_dir'],
            'edit_path': item['edit_path'],
            'edit_line': 1,
            'reachable': nid in reachable_items,
            'status': 'deadlock' if nid in deadlock_items else ('ok' if nid in reachable_items else 'unreachable'),
            'parent_id': item['parent_id'],
            'grants': sorted(item['grants']),
            'requires': sorted(item['req_keys']),
        })

    return {
        'root': str(root_path),
        'summary': {
            'total_keys': len(key_meta),
            'total_items': len(item_nodes),
            'total_edges': len(edges),
            'cycles': len(cycles),
            'missing_sources': len(missing_sources),
            'orphan_keys': len(orphan_keys),
            'unreachable_grants': len(unreachable_grants),
            'silent_only_keys': len(silent_only_keys),
        },
        'nodes': out_nodes,
        'edges': edges,
        'diagnostics': {
            'cycles': cycles,
            'missing_sources': missing_sources,
            'orphan_keys': orphan_keys,
            'unreachable_grants': unreachable_grants,
            'silent_only_keys': silent_only_keys,
        },
        'errors': errors,
    }


def print_key_graph(graph, *, as_json=False):
    if as_json:
        print(json.dumps(graph, ensure_ascii=False, indent=2))
        return
    s = graph['summary']
    print(styled('=== 金鑰相依圖診斷摘要 ===', 'bold'))
    print(f"金鑰總數：{s['total_keys']} · 項目數：{s['total_items']} · 關聯邊：{s['total_edges']}")
    print(
        f"循環死鎖：{s['cycles']} · 無來源金鑰：{s['missing_sources']} · "
        f"孤兒金鑰：{s['orphan_keys']} · 不可達授予點：{s['unreachable_grants']} · "
        f"靜默專用：{s['silent_only_keys']}"
    )
    diag = graph['diagnostics']
    if diag['cycles']:
        print(styled('\n[循環依賴 / 死鎖]', 'red'))
        for idx, cyc in enumerate(diag['cycles'], 1):
            items_txt = '、'.join(it['label'] for it in cyc['items'])
            print(f"  {idx}. 金鑰 {', '.join(cyc['keys'])} ↔ 項目 {items_txt}")
    if diag['missing_sources']:
        print(styled('\n[無來源金鑰]', 'red'))
        for item in diag['missing_sources']:
            locs = ', '.join(f"{l['file']}:{l['line']}" for l in item['locks'][:3])
            print(f"  - {item['key']}（{len(item['locks'])} 處上鎖：{locs}）")
    if diag['unreachable_grants']:
        print(styled('\n[不可達授予點]', 'yellow'))
        for g in diag['unreachable_grants']:
            why = ', '.join(g['blocked_by']) if g['blocked_by'] else '前置項目受阻'
            print(f"  - {g['key']} @ {g['file']}:{g['line']}（受阻於：{why}）")
    if diag['orphan_keys']:
        print(styled('\n[孤兒金鑰（尚無上鎖點）]', 'cyan'))
        for item in diag['orphan_keys']:
            tag = ' [SILENT]' if item['silent_only'] else ''
            print(f"  - {item['key']}{tag}（{len(item['getters'])} 處發放）")


def search_records(query='', file_filter='', kind='all', exact=False, silent_filter='all'):
    """金鑰名稱符合時顯示全部位置；否則僅顯示位置／語法／內文符合的紀錄。"""
    return filter_grouped_records(
        results,
        record_types=('getters', 'locks'),
        query=query,
        file_filter=file_filter,
        kind=kind,
        exact=exact,
        item_filter=(
            None if silent_filter == 'all'
            else (lambda rt, item: rt == 'getters' and bool(item.get('silent')) == (silent_filter == 'on'))
        ),
    )


def print_query(query='', file_filter='', kind='all', exact=False, summary_only=False, silent_filter='all'):
    found = search_records(query, file_filter, kind, exact, silent_filter)
    print(styled('\n查詢結果 · {} 把金鑰'.format(len(found)), 'bold'))
    if not found:
        print('沒有符合條件的金鑰或位置。')
        return found
    for key, matches in found.items():
        entry = results[key]
        status = '缺少發放點' if not entry['getters'] else (
            '尚未使用' if not entry['locks'] else '已連結')
        silent_count = sum(bool(item.get('silent')) for item in entry['getters'])
        print(styled(key, 'yellow') + '  [{}]  發放 {} / 上鎖 {} / 靜默 {}'.format(
            status, len(entry['getters']), len(entry['locks']), silent_count))
        if summary_only:
            continue
        for record_type, label, color in [('getters', '發放點', 'green'), ('locks', '上鎖點', 'cyan')]:
            for item in matches[record_type]:
                mode = ' [SILENT]' if item.get('silent') else (' [一般]' if record_type == 'getters' else '')
                print('  ' + styled(label, color) + mode + '  {}:{}:{}'.format(
                    styled(item['file']), item['line'], item['column']))
                print('    語法：' + styled(item['raw']))
                print('    內文：' + styled(item['context']))
                print('    位置：' + styled('{}:{}:{}'.format(
                    item['raw_abs'], item['line'], item['column'])))
    return found


def query_keys():
    if not scanned:
        scan_keys(generate_html=False)
    silent_filter = 'all'
    while True:
        print('\n搜尋金鑰、檔案路徑、原始語法或內文；空白列出全部，q 返回。')
        print('發放篩選：:silent 靜默／:normal 一般／:all 全部；目前：' +
              {'all': '全部', 'on': '靜默', 'off': '一般'}[silent_filter])
        query = input('搜尋 > ').strip()
        if query.lower() == 'q':
            return
        if query.lower() in (':silent', ':normal', ':all'):
            silent_filter = {':silent': 'on', ':normal': 'off', ':all': 'all'}[query.lower()]
            print_query(silent_filter=silent_filter)
            continue
        print_query(query, silent_filter=silent_filter)


def plan_silent_changes(key, enabled, file_filter=''):
    """只修改實際 Markdown 發放點，保留其他內容、換行及 BOM。"""
    if not isinstance(key, str) or not key.strip() or key != key.strip() or any(mark in key for mark in ('#', '|', '&&')):
        raise ValueError('請輸入基礎金鑰名稱，不含 #碎片、條件運算子或 |SILENT。')
    root_path = Path(PROJECTS_DIR)
    if not root_path.is_dir():
        raise FileNotFoundError('找不到專案目錄：' + str(root_path.resolve()))
    plans = []
    for root, dirs, files in os.walk(root_path):
        dirs.sort()
        for name in sorted(files):
            path = Path(root) / name
            if not name.lower().endswith('.md') or path.is_symlink():
                continue
            if file_filter and file_filter.casefold() not in str(path).replace('\\', '/').casefold():
                continue
            original = path.read_bytes()
            text = original.decode('utf-8-sig')
            changes, edits = [], []
            for item in markdown_grants(text):
                if item['base'] != key or item['silent'] == enabled:
                    continue
                raw = item['raw']
                if enabled:
                    content = raw.rstrip()
                    new_raw = content + '|SILENT' + raw[len(content):]
                else:
                    new_raw = RE_SILENT.sub('', raw, count=1)
                changes.append({'line': text.count('\n', 0, item['token_start']) + 1,
                                'before': raw, 'after': new_raw})
                edits.append((item['start'], item['end'], new_raw))
            if changes:
                modified = text
                for start, end, new_raw in reversed(edits):
                    modified = modified[:start] + new_raw + modified[end:]
                bom = b'\xef\xbb\xbf' if original.startswith(b'\xef\xbb\xbf') else b''
                plans.append({'path': path, 'before': original,
                              'after': bom + modified.encode('utf-8'), 'changes': changes})
    return plans


def manage_silent(generate_html=True):
    print(styled('\nSILENT 管理 · 僅修改 Markdown 發放點；detail.json 的 key 請手動修改。', 'bold'))
    key = input('基礎金鑰名稱（空白返回） > ').strip()
    if not key:
        return
    action = input('[1] 加上 SILENT / [2] 移除 SILENT（空白返回） > ').strip()
    if action not in ('1', '2'):
        return
    file_filter = input('限定檔案路徑（可輸入部分路徑；空白處理全部發放點） > ').strip()
    plans = plan_silent_changes(key, action == '1', file_filter)
    if not plans:
        print('沒有需要修改的發放點：可能已是指定狀態，或沒有符合的金鑰／檔案。')
        return
    for plan in plans:
        for change in plan['changes']:
            print('  ' + styled(plan['path']) + ':' + str(change['line']))
            print('    ' + styled(change['before']) + ' → ' + styled(change['after']))
    count = sum(len(plan['changes']) for plan in plans)
    print(f'共 {len(plans)} 個檔案、{count} 處發放點；寫入前會保留備份。')
    if input('套用以上修改？[y/N] > ').strip().lower() not in ('y', 'yes'):
        print('已取消，檔案未修改。')
        return
    files, records, errors = apply_silent_changes(plans)
    print(f'完成：修改 {files} 個檔案、{records} 處發放點。')
    for error in errors:
        print(styled('更新失敗：' + error, 'red'))
    if files:
        scan_keys(generate_html=generate_html)


def plan_key_rename(old_key, new_key, file_filter=''):
    if not old_key or not new_key or old_key == new_key:
        raise ValueError('請輸入不同且非空白的新舊名稱。')
    root = Path(PROJECTS_DIR)
    if not root.is_dir():
        raise FileNotFoundError('找不到專案目錄：' + str(root.resolve()))
    pattern = re.compile(r'(?<![A-Za-z0-9_])' + re.escape(old_key) + r'(?![A-Za-z0-9_])')
    plans = []
    skip_dirs = SKIP_SCAN_DIRS
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if d not in skip_dirs and not d.startswith('.'))
        for fname in sorted(filenames):
            if not (fname.lower().endswith('.md') or fname == 'detail.json'):
                continue
            path = Path(dirpath) / fname
            if path.is_symlink():
                continue
            if file_filter and file_filter.casefold() not in str(path).casefold():
                continue
            original = path.read_bytes()
            text = original.decode('utf-8-sig')
            modified, count = pattern.subn(lambda match: new_key, text)
            if not count:
                continue
            if fname == 'detail.json':
                json.loads(modified)
            change = dict(line=text.count('\n', 0, pattern.search(text).start()) + 1,
                          column=1, before=old_key, after=f'{new_key}（{count} 處）')
            item = dict(path=path, before=original, title=path.name, target_id='', kind='text')
            plans.append(make_plan(item, modified, change))
    return plans


def rename_key():
    print('全文替換獨立名稱，包含內文與範例；每個修改檔案會先備份。')
    old = input('舊金鑰（空白返回） > ').strip()
    if not old:
        return
    new = input('新金鑰 > ').strip()
    APP.apply(plan_key_rename(old, new), generate_html=not APP.no_html)


class KeysTracker(TrackerApp):
    slug = 'keys'
    title = '金鑰管理員'
    description = '追蹤發放點、上鎖點、SILENT 與警告略過條件。'
    kinds = ('getters', 'locks')
    backup_tag = 'key'
    mutation_label = '重新命名金鑰（全文替換、先預覽與備份）'
    manage_label = '管理 SILENT（加上／移除靜默發放）'
    filters = (
        dict(key='status', label='金鑰狀態', options=[['all','全部狀態'],['linked','已連結'],['missing','缺少發放點'],['unused','尚未使用']]),
        dict(key='silent', label='發放模式', options=[['all','全部發放模式'],['on','SILENT'],['off','一般發放']]),
    )

    def add_arguments(self, parser):
        parser.add_argument('--silent', choices=['all','on','off'], default='all')
        parser.add_argument('--rename', nargs=2, metavar=('OLD_KEY','NEW_KEY'), help='全文替換獨立名稱，包含內文與範例')
        parser.add_argument('--graph', action='store_true', help='輸出金鑰相依圖與死鎖／無來源／孤兒診斷摘要')
        parser.add_argument('--json', action='store_true', help='搭配 --graph 以 JSON 格式輸出')

    def validate(self, args, parser):
        if args.silent != 'all' and args.kind == 'locks':
            parser.error('--silent on/off 僅適用發放點')
        if args.unset:
            parser.error('金鑰沒有未設定目標；請使用 --kind locks 查詢上鎖點')
        if args.rename and args.kind != 'all':
            parser.error('--rename 為全文替換，請以 --file 限定範圍，不搭配 --kind')

    def collect(self):
        collect_keys()

    def report(self):
        groups = []
        for name, entry in sorted(results.items(), key=lambda p:p[0].casefold()):
            state = 'linked' if entry['getters'] and entry['locks'] else 'missing' if entry['locks'] else 'unused'
            records = []
            for kind, items in entry.items():
                for item in items:
                    record = dict(item, **{'status':state, 'silent':('on' if item.get('silent') else 'off') if kind=='getters' else '',
                                          'badges':[state] + (['SILENT' if item.get('silent') else '一般發放'] if kind=='getters' else [])})
                    records.append(record)
            groups.append(dict(name=name, records=records))
        return dict(groups=groups, unset=[])

    def query(self, args):
        print_query(args.query or '', args.file, args.kind, args.exact, args.list, args.silent)

    def mutate_cli(self, args):
        if args.graph:
            print_key_graph(build_key_graph(PROJECTS_DIR), as_json=args.json)
            return 0
        if args.rename:
            return self.apply(plan_key_rename(*args.rename, file_filter='' if args.file=='*' else args.file), args.yes, not args.no_html)

    def interactive_query(self):
        query_keys()

    def interactive_mutate(self):
        rename_key()

    def interactive_manage(self):
        manage_silent(generate_html=not self.no_html)


APP = KeysTracker(globals())


def scan_keys(generate_html=True):
    return APP.scan(generate_html)


def write_dashboard():
    return APP.write_dashboard()


def open_dashboard():
    return APP.open_dashboard()


def apply_silent_changes(plans):
    global scanned
    result = apply_changes(plans, 'silent')
    if result[0]:
        scanned = False
    return result


def main(argv=None):
    return APP.run(argv)


if __name__ == "__main__":
    sys.exit(main())
