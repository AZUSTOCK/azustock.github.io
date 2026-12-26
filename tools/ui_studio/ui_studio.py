"""Azustock UI Live Studio：本機即時預覽、主題變數調參、全規則樣式/動效/顏色檢視、SVG 替換(可接 azusvg)、Diff 預覽與安全寫回。"""
import argparse
from http.server import ThreadingHTTPServer
import json
import mimetypes
from pathlib import Path
import re
import secrets
import sys
import threading
from urllib.parse import unquote, urlsplit

HERE = Path(__file__).resolve().parent
if not __package__:
    sys.path.insert(0, str(HERE.parents[1]))

from tools.common.backup_store import BackupStore, MAX_BACKUPS, build_unified_diff
from tools.common.json_utils import format_json_pretty
from tools.common.build_cache import atomic_write, file_lock
from tools.common.web_server import LocalToolHandler, list_guide_docs, read_guide_doc, serve_local_http
from tools.common.cout import cout
from tools.common.paths import BUILD_LOCK_REL, ROOT_DIR
from tools.config import site_config as sc

ENGINE_LOCK = threading.RLock()
MAX_BODY_BYTES = 4 * 1024 * 1024

OVERRIDE_BEGIN = '/* BEGIN UI STUDIO OVERRIDES */'
OVERRIDE_END = '/* END UI STUDIO OVERRIDES */'

RE_OVERRIDE_BLOCK = re.compile(
    re.escape(OVERRIDE_BEGIN) + r'(.*?)' + re.escape(OVERRIDE_END),
    re.DOTALL,
)
RE_CSS_RULE = re.compile(r'([^{}]+?)\s*\{([^{}]*)\}', re.DOTALL)
RE_ROOT_BLOCK = re.compile(r'(?m)^:root\s*\{([^}]*)\}')
RE_CSS_VAR = re.compile(r'(--[\w-]+)\s*:\s*([^;]+);')
RE_SVG_TAG = re.compile(r'<svg\b[^>]*>.*?</svg>', re.DOTALL | re.IGNORECASE)
RE_GLOBAL_SVGS_BLOCK = re.compile(r'const\s+GLOBAL_SVGS\s*=\s*\{(.*?)\n\};', re.DOTALL)
RE_SLOT_BLOCK = re.compile(
    r'<!-- BEGIN UI STUDIO SLOT: ([a-z0-9_-]+) -->(.*?)<!-- END UI STUDIO SLOT: \1 -->',
    re.DOTALL,
)
RE_DANGEROUS_HTML = re.compile(r'<\s*script\b|\bon[a-z]+\s*=|javascript\s*:', re.IGNORECASE)


_format_json = format_json_pretty
_build_diff = build_unified_diff
_RE_CSS_COMMENT_OR_STR = re.compile(r"""/\*[\s\S]*?\*/|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'""")


def _check_balanced_braces(css_text: str):
    stripped = _RE_CSS_COMMENT_OR_STR.sub('', css_text)
    opens = stripped.count('{')
    closes = stripped.count('}')
    if opens != closes:
        raise ValueError(f"CSS 大括號數量不平衡（{{={opens}, }}={closes}），已取消寫入。")


def _normalize_svg(svg_text: str) -> str:
    s = re.sub(r'\s+', ' ', str(svg_text or '').strip())
    s = re.sub(r'>\s+<', '><', s)
    s = s.replace('"', "'")
    return s


def _validate_svg(svg_text: str) -> str:
    s = str(svg_text or '').strip()
    if not re.match(r'^<svg\b', s, re.IGNORECASE) or not re.search(r'</svg>$', s, re.IGNORECASE):
        raise ValueError('SVG 內容必須以 <svg ...> 開頭並以 </svg> 結尾。')
    if re.search(r'<script\b', s, re.IGNORECASE):
        raise ValueError('基於安全考量，SVG 內容不可包含 <script> 標籤。')
    return s


def parse_root_vars(css_text: str) -> list:
    """解析 style.css 中 :root 區塊的自訂變數（略過 data-URI SVG）。"""
    seen = {}
    ordered = []
    for block in RE_ROOT_BLOCK.finditer(css_text):
        for name, val in RE_CSS_VAR.findall(block.group(1)):
            clean_val = val.strip()
            if clean_val.startswith('url("data:') or clean_val.startswith("url('data:"):
                continue
            if name not in seen:
                item = {'name': name, 'value': clean_val}
                seen[name] = item
                ordered.append(item)
            else:
                seen[name]['value'] = clean_val
    return ordered


def parse_override_rules(css_text: str) -> list:
    """從 style.css 的 UI STUDIO OVERRIDES 區塊解析既有覆寫規則。"""
    m = RE_OVERRIDE_BLOCK.search(css_text)
    if not m:
        return []
    rules = []
    for rm in RE_CSS_RULE.finditer(m.group(1)):
        selector = rm.group(1).strip()
        if not selector or selector.startswith('/*'):
            continue
        decls = {}
        for line in rm.group(2).splitlines():
            line = line.strip().rstrip(';')
            if not line or line.startswith('/*') or ':' not in line:
                continue
            prop, val = line.split(':', 1)
            prop = prop.strip()
            val = val.strip()
            if prop and val:
                decls[prop] = val
        if decls:
            rules.append({'selector': selector, 'declarations': decls})
    return rules


def index_css_selector_lines(css_text: str) -> dict:
    """建立 selector -> style.css 行號的對照表，方便檢視器顯示原始出處。"""
    line_map = {}
    for m in re.finditer(r'(?m)^([ \t]*[^/@\n][^{\n]+?)\s*\{', css_text):
        sel = re.sub(r'\s+', ' ', m.group(1).strip())
        if sel.startswith('/*') or not sel:
            continue
        line_no = css_text.count('\n', 0, m.start()) + 1
        line_map.setdefault(sel, line_no)
    return line_map


def locate_svg_in_sources(root: Path, svg_html: str, *, parent_id: str = '') -> dict:
    """反查被選取的 <svg> 來自 index_local.html 或 main.js (GLOBAL_SVGS)。"""
    norm_target = _normalize_svg(svg_html)
    if not norm_target:
        return {'found': False}

    # 1. Check index_local.html (prefer matching near parent_id if provided)
    idx_path = root / 'index_local.html'
    if idx_path.is_file():
        html = idx_path.read_text(encoding='utf-8')
        candidates = []
        for m in RE_SVG_TAG.finditer(html):
            raw = m.group(0)
            if _normalize_svg(raw) == norm_target:
                line_no = html.count('\n', 0, m.start()) + 1
                near_parent = bool(parent_id and f'id="{parent_id}"' in html[max(0, m.start() - 400):m.start()])
                candidates.append((0 if near_parent else 1, line_no, raw))
        if candidates:
            candidates.sort(key=lambda x: x[0])
            _, line_no, raw = candidates[0]
            return {
                'found': True,
                'file': 'index_local.html',
                'target': f'index_local.html:L{line_no}' + (f' (#{parent_id})' if parent_id else ''),
                'line': line_no,
                'original_svg': raw,
            }

    # 2. Check main.js GLOBAL_SVGS
    js_path = root / 'main.js'
    if js_path.is_file():
        js = js_path.read_text(encoding='utf-8')
        blk = RE_GLOBAL_SVGS_BLOCK.search(js)
        if blk:
            block_text = blk.group(1)
            block_offset = blk.start(1)
            for m in RE_SVG_TAG.finditer(block_text):
                raw = m.group(0)
                if _normalize_svg(raw) == norm_target:
                    abs_pos = block_offset + m.start()
                    line_no = js.count('\n', 0, abs_pos) + 1
                    prefix = block_text[:m.start()]
                    keys = re.findall(r'(\w+)\s*:\s*(?:`|\[)', prefix)
                    key_name = keys[-1] if keys else 'unknown'
                    return {
                        'found': True,
                        'file': 'main.js',
                        'target': f'GLOBAL_SVGS.{key_name} (main.js:L{line_no})',
                        'line': line_no,
                        'original_svg': raw,
                    }

    return {'found': False}


def parse_html_slots(html_text: str) -> dict:
    """解析 index_local.html 中所有的 UI STUDIO SLOT 靜態插槽內容。"""
    slots = {}
    for m in RE_SLOT_BLOCK.finditer(html_text or ''):
        slots[m.group(1)] = m.group(2).strip()
    return slots


def _validate_slot_html(slot_name: str, content: str) -> str:
    s = str(content or '').strip()
    if RE_DANGEROUS_HTML.search(s):
        raise ValueError(f'插槽 {slot_name} 不可包含 <script>、內聯事件處理器（on*=）或 javascript: 連結。')
    return s


def apply_html_slot_updates(html_text: str, slot_updates: dict) -> str:
    """將編輯後的靜態插槽積木寫回 index_local.html 對應標記區段。"""
    if not slot_updates or not isinstance(slot_updates, dict):
        return html_text
    out = html_text
    for name, raw_content in slot_updates.items():
        slot_name = str(name).strip()
        if not re.fullmatch(r'[a-z0-9_-]+', slot_name):
            raise ValueError(f'不合法的插槽名稱：{slot_name!r}')
        clean = _validate_slot_html(slot_name, raw_content)
        begin = f'<!-- BEGIN UI STUDIO SLOT: {slot_name} -->'
        end = f'<!-- END UI STUDIO SLOT: {slot_name} -->'
        if out.count(begin) != 1 or out.count(end) != 1 or out.index(begin) >= out.index(end):
            raise ValueError(f'在 index_local.html 中找不到唯一插槽標記：{slot_name}')
        start_idx = out.index(begin) + len(begin)
        end_idx = out.index(end)
        line_start = out.rfind('\n', 0, out.index(begin)) + 1
        indent = out[line_start:out.index(begin)]
        if clean:
            indented = '\n'.join((indent + ln) if ln.strip() else '' for ln in clean.splitlines())
            replacement = f'\n{indented}\n{indent}'
        else:
            replacement = f'\n{indent}'
        out = out[:start_idx] + replacement + out[end_idx:]
    return out


def apply_svg_replacements_to_text(text: str, replacements: list, *, is_js_template: bool = False) -> str:
    out = text
    for item in replacements:
        orig = item.get('original_svg') or ''
        new_svg = _validate_svg(item.get('new_svg') or '')
        if is_js_template:
            new_svg = new_svg.replace('`', '\\`').replace('${', '\\${')
        if orig and orig in out:
            out = out.replace(orig, new_svg, 1)
        else:
            norm_orig = _normalize_svg(orig)
            replaced = False
            for m in RE_SVG_TAG.finditer(out):
                if _normalize_svg(m.group(0)) == norm_orig:
                    out = out[:m.start()] + new_svg + out[m.end():]
                    replaced = True
                    break
            if not replaced:
                raise ValueError(f"在檔案中找不到原始 SVG（{item.get('target', 'unknown')}），可能已被外部修改。")
    return out


def render_override_block(rules: list) -> str:
    """將覆寫規則清單轉成乾淨的 CSS 標記區塊。"""
    cleaned = []
    for rule in (rules or []):
        sel = str(rule.get('selector') or '').strip()
        decls = rule.get('declarations') or {}
        if not sel or not isinstance(decls, dict):
            continue
        if any(ch in sel for ch in '{}'):
            raise ValueError(f'CSS 選擇器包含不合法字元：{sel}')
        lines = []
        for prop, val in decls.items():
            p = str(prop).strip()
            v = str(val).strip().rstrip(';')
            if not p or not v:
                continue
            if any(ch in p for ch in '{};:') or any(ch in v for ch in '{}'):
                raise ValueError(f'CSS 屬性或數值包含不合法字元：{p}: {v}')
            lines.append(f'    {p}: {v};')
        if lines:
            cleaned.append(f'{sel} {{\n' + '\n'.join(lines) + '\n}')
    if not cleaned:
        return ''
    return f'{OVERRIDE_BEGIN}\n' + '\n\n'.join(cleaned) + f'\n{OVERRIDE_END}\n'


def apply_style_updates(css_text: str, *, root_vars: dict = None, override_rules: list = None) -> str:
    """將 :root 變數修改與 UI STUDIO OVERRIDES 區塊套用至 style.css 內容。"""
    out = css_text
    if root_vars:
        def _replace_root(match):
            body = match.group(1)
            for name, new_val in root_vars.items():
                if not re.fullmatch(r'--[\w-]+', str(name)):
                    continue
                val_str = str(new_val).strip().rstrip(';')
                if any(ch in val_str for ch in '{};'):
                    raise ValueError(f'變數 {name} 數值包含不合法字元：{val_str}')
                body = re.sub(
                    rf'({re.escape(name)}\s*:\s*)([^;]+)(;)',
                    lambda m, v=val_str: m.group(1) + v + m.group(3),
                    body,
                    count=1,
                )
            return ':root {' + body + '}'
        out = RE_ROOT_BLOCK.sub(_replace_root, out)

    if override_rules is not None:
        block = render_override_block(override_rules)
        if RE_OVERRIDE_BLOCK.search(out):
            if block:
                out = RE_OVERRIDE_BLOCK.sub(lambda _: block.rstrip('\n'), out, count=1)
            else:
                out = re.sub(r'\n*' + re.escape(OVERRIDE_BEGIN) + r'.*?' + re.escape(OVERRIDE_END) + r'\n*', '\n', out, count=1, flags=re.DOTALL)
        elif block:
            out = out.rstrip() + '\n\n' + block

    _check_balanced_braces(out)
    return out


class UIStudioEngine:
    def __init__(self, root: Path = ROOT_DIR):
        self.root = Path(root).expanduser().resolve()
        self.config_path = self.root / 'tools' / 'config' / 'site_config.json'
        self.svgs_path = self.root / 'tools' / 'config' / 'svgs.json'
        self.style_path = self.root / 'style.css'
        self.html_path = self.root / 'index_local.html'
        self.js_path = self.root / 'main.js'
        self.backup_dir = self.root / 'tools' / 'config' / 'backups'
        self.lock_path = self.root / BUILD_LOCK_REL
        self.token = secrets.token_hex(24)

    def _read_style(self) -> str:
        return self.style_path.read_text(encoding='utf-8')

    def _read_config(self) -> dict:
        return sc.load_config(self.config_path)

    def _read_svgs(self) -> dict:
        return sc.load_svgs(self.svgs_path) or {}

    @property
    def _backups(self) -> BackupStore:
        return BackupStore(self.backup_dir, max_backups=MAX_BACKUPS)

    def list_backups(self) -> list:
        return self._backups.list_backups()

    def get_state(self) -> dict:
        with ENGINE_LOCK:
            cfg = self._read_config()
            css = self._read_style()
            html = self.html_path.read_text(encoding='utf-8') if self.html_path.is_file() else ''
            return {
                'token': self.token,
                'root': str(self.root),
                'themes': cfg.get('themes', {}),
                'default_theme': cfg.get('site', {}).get('default_theme', 'dark'),
                'root_vars': parse_root_vars(css),
                'override_rules': parse_override_rules(css),
                'html_slots': parse_html_slots(html),
                'svgs': self._read_svgs(),
                'css_line_map': index_css_selector_lines(css),
                'backups': self.list_backups(),
            }

    def locate_svg(self, payload: dict) -> dict:
        with ENGINE_LOCK:
            return locate_svg_in_sources(
                self.root,
                str(payload.get('svg') or ''),
                parent_id=str(payload.get('parent_id') or ''),
            )

    def get_guide(self, name: str = '') -> dict:
        docs = list_guide_docs(self.root, include_versions=False)
        preferred = [
            'ui_studio_guide.md',
            'theme_and_color_guide.md',
            'debug_testing_guide.md',
            'build_verification_checklist.md',
            'README.md',
        ]
        by_name = {d['file']: d for d in docs}
        ordered = [f for f in preferred if f in by_name] + [d['file'] for d in docs if d['file'] not in preferred]
        guides = [{'name': fname, 'title': by_name[fname]['title'] or fname} for fname in ordered]

        target_name = Path(name).name if name else ''
        if target_name and (target_name != name or not target_name.endswith('.md')):
            raise ValueError(f'不合法的說明書檔名：{name!r}')

        if guides:
            active = target_name if target_name and any(g['name'] == target_name for g in guides) else guides[0]['name']
            if target_name and active != target_name:
                raise FileNotFoundError(f'找不到說明書：guide/{target_name}')
            doc = read_guide_doc(self.root, active)
            return {
                'filename': f'guide/{active}',
                'active': active,
                'guides': guides,
                'markdown': doc['markdown'],
                'version_info': doc.get('version_info'),
            }

        fallback = HERE / 'USER_GUIDE.md'
        if not fallback.is_file():
            raise FileNotFoundError('找不到使用說明書（guide/ 或 tools/ui_studio/USER_GUIDE.md）')
        return {
            'filename': 'tools/ui_studio/USER_GUIDE.md',
            'active': 'USER_GUIDE.md',
            'guides': [{'name': 'USER_GUIDE.md', 'title': 'UI Live Studio 使用說明書'}],
            'markdown': fallback.read_text(encoding='utf-8'),
        }

    def get_mtimes(self) -> dict:
        result = {}
        for name in ('style.css', 'main.js', 'index_local.html'):
            p = self.root / name
            result[name] = p.stat().st_mtime_ns if p.is_file() else 0
        return result

    def _compute_proposed(self, payload: dict):
        old_cfg = self._read_config()
        old_cfg_raw = self.config_path.read_text(encoding='utf-8-sig')
        old_svgs = self._read_svgs()
        old_svgs_raw = self.svgs_path.read_text(encoding='utf-8-sig') if self.svgs_path.is_file() else ''
        old_css = self._read_style()
        old_html = self.html_path.read_text(encoding='utf-8') if self.html_path.is_file() else ''
        old_js = self.js_path.read_text(encoding='utf-8') if self.js_path.is_file() else ''

        new_cfg = json.loads(json.dumps(old_cfg, ensure_ascii=False))
        theme_updates = payload.get('themes')
        if isinstance(theme_updates, dict) and theme_updates:
            base_keys = set(old_cfg['themes']['dark'].keys())
            updated_themes = {}
            for raw_mode, tmap in theme_updates.items():
                mode = str(raw_mode).strip()
                if not isinstance(tmap, dict):
                    raise ValueError(f'主題 {mode!r} 格式錯誤，必須為物件。')
                template = old_cfg['themes'].get(mode) or old_cfg['themes']['dark']
                merged = dict(template)
                for key, val in tmap.items():
                    if key in base_keys:
                        merged[key] = str(val).strip()
                updated_themes[mode] = merged
            for core in sc.CORE_THEMES:
                if core not in updated_themes:
                    raise ValueError(f'不可刪除系統核心主題：{core}')
            new_cfg['themes'] = updated_themes
            if new_cfg['site'].get('default_theme') not in updated_themes:
                new_cfg['site']['default_theme'] = 'dark'

        new_svgs = json.loads(json.dumps(old_svgs, ensure_ascii=False))
        svgs_payload = payload.get('svgs')
        if isinstance(svgs_payload, dict) and svgs_payload:
            new_svgs = sc.validate_svgs(svgs_payload)
        elif new_svgs:
            sc.validate_svgs(new_svgs)
        new_svgs_raw = _format_json(new_svgs) if new_svgs else old_svgs_raw
        svgs_changed = bool(new_svgs) and (new_svgs_raw != old_svgs_raw)

        sc.validate_config(new_cfg, svgs=new_svgs or None)
        new_cfg_raw = _format_json(new_cfg)
        cfg_changed = (new_cfg_raw != old_cfg_raw)

        working_css = old_css
        working_html = old_html
        working_js = old_js
        if cfg_changed:
            working_css = sc.replace_region(working_css, 'THEMES', sc.render_themes(new_cfg), True)
            if working_js and '// BEGIN GENERATED SITE CONFIG' in working_js:
                js_version = sc.extract_js_version(working_js)
                working_js = sc.replace_region(working_js, 'SITE CONFIG', sc.render_js_config(new_cfg, js_version), False)
            if working_html and '// BEGIN GENERATED THEME PREPAINT' in working_html:
                working_html = sc.replace_region(working_html, 'THEME PREPAINT', sc.render_prepaint_map(new_cfg), False)
        if svgs_changed and working_js and '// BEGIN GENERATED GLOBAL SVGS' in working_js:
            working_js = sc.replace_region(working_js, 'GLOBAL SVGS', sc.render_global_svgs(new_svgs), False)

        new_css = apply_style_updates(
            working_css,
            root_vars=payload.get('root_vars') or {},
            override_rules=payload.get('override_rules'),
        )
        css_changed = (new_css != old_css)

        slot_updates = payload.get('html_slots')
        if isinstance(slot_updates, dict) and slot_updates:
            working_html = apply_html_slot_updates(working_html, slot_updates)

        svg_reps = payload.get('svg_replacements') or []
        html_reps = [r for r in svg_reps if r.get('file') == 'index_local.html']
        js_reps = [r for r in svg_reps if r.get('file') == 'main.js']
        remaining_js_reps = []
        if js_reps and new_svgs:
            svgs_updated_from_inspect = False
            for rep in js_reps:
                m_key = re.search(r'GLOBAL_SVGS\.(\w+)', str(rep.get('target') or ''))
                if m_key and m_key.group(1) in new_svgs and isinstance(new_svgs[m_key.group(1)], str):
                    new_svgs[m_key.group(1)] = _validate_svg(rep.get('new_svg') or '')
                    svgs_updated_from_inspect = True
                else:
                    remaining_js_reps.append(rep)
            if svgs_updated_from_inspect:
                sc.validate_svgs(new_svgs)
                new_svgs_raw = _format_json(new_svgs)
                svgs_changed = (new_svgs_raw != old_svgs_raw)
                if working_js and '// BEGIN GENERATED GLOBAL SVGS' in working_js:
                    working_js = sc.replace_region(working_js, 'GLOBAL SVGS', sc.render_global_svgs(new_svgs), False)
        else:
            remaining_js_reps = js_reps
        new_html = apply_svg_replacements_to_text(working_html, html_reps, is_js_template=False) if html_reps else working_html

        from tools.build.bundle_frontend import JS_CONFIG_MODULE, JS_SRC_REL, assemble_js, has_js_modules, list_js_modules

        src_js_updates: dict[Path, str] = {}
        if has_js_modules(self.root):
            mod_texts = {mod.name: mod.read_text(encoding='utf-8') for mod in list_js_modules(self.root)}
            mod_paths = {mod.name: mod for mod in list_js_modules(self.root)}
            cfg_mod_old = mod_texts[JS_CONFIG_MODULE]
            cfg_mod_new = cfg_mod_old
            if cfg_changed and '// BEGIN GENERATED SITE CONFIG' in cfg_mod_new:
                mod_ver = sc.extract_js_version(cfg_mod_new)
                cfg_mod_new = sc.replace_region(cfg_mod_new, 'SITE CONFIG', sc.render_js_config(new_cfg, mod_ver), False)
            if svgs_changed and '// BEGIN GENERATED GLOBAL SVGS' in cfg_mod_new:
                cfg_mod_new = sc.replace_region(cfg_mod_new, 'GLOBAL SVGS', sc.render_global_svgs(new_svgs), False)
            if cfg_mod_new != cfg_mod_old:
                mod_texts[JS_CONFIG_MODULE] = cfg_mod_new
                src_js_updates[mod_paths[JS_CONFIG_MODULE]] = cfg_mod_new
            for rep in remaining_js_reps:
                matched_mod = None
                for mod_name, m_txt in mod_texts.items():
                    try:
                        updated_txt = apply_svg_replacements_to_text(m_txt, [rep], is_js_template=True)
                    except ValueError:
                        continue
                    if updated_txt != m_txt:
                        mod_texts[mod_name] = updated_txt
                        src_js_updates[mod_paths[mod_name]] = updated_txt
                        matched_mod = mod_name
                        break
                if matched_mod is None:
                    raise ValueError(f"在 {JS_SRC_REL.as_posix()}/ 模組中找不到原始 SVG（{rep.get('target', 'unknown')}），可能已被外部修改。")
            if src_js_updates:
                new_js = assemble_js(self.root, overrides={p.name: txt for p, txt in src_js_updates.items()})
            else:
                new_js = old_js
        else:
            new_js = apply_svg_replacements_to_text(working_js, remaining_js_reps, is_js_template=True) if remaining_js_reps else working_js

        return {
            'old_cfg_raw': old_cfg_raw, 'new_cfg_raw': new_cfg_raw, 'cfg_changed': cfg_changed,
            'old_svgs_raw': old_svgs_raw, 'new_svgs_raw': new_svgs_raw, 'svgs_changed': svgs_changed,
            'old_css': old_css, 'new_css': new_css, 'css_changed': css_changed,
            'old_html': old_html, 'new_html': new_html, 'html_changed': (new_html != old_html),
            'old_js': old_js, 'new_js': new_js, 'js_changed': (new_js != old_js),
            'src_js_updates': src_js_updates,
        }

    def preview_diff(self, payload: dict) -> dict:
        with ENGINE_LOCK:
            res = self._compute_proposed(payload)
            return {
                'cfg_changed': res['cfg_changed'],
                'svgs_changed': res['svgs_changed'],
                'css_changed': res['css_changed'],
                'html_changed': res['html_changed'],
                'js_changed': res['js_changed'],
                'cfg_diff': _build_diff(res['old_cfg_raw'], res['new_cfg_raw'], 'tools/config/site_config.json') if res['cfg_changed'] else '',
                'svgs_diff': _build_diff(res['old_svgs_raw'], res['new_svgs_raw'], 'tools/config/svgs.json') if res['svgs_changed'] else '',
                'css_diff': _build_diff(res['old_css'], res['new_css'], 'style.css') if res['css_changed'] else '',
                'html_diff': _build_diff(res['old_html'], res['new_html'], 'index_local.html') if res['html_changed'] else '',
                'js_diff': _build_diff(res['old_js'], res['new_js'], 'main.js') if res['js_changed'] else '',
                'previews': {
                    'cfg': {'before': res['old_cfg_raw'], 'after': res['new_cfg_raw']} if res['cfg_changed'] else None,
                    'svgs': {'before': res['old_svgs_raw'], 'after': res['new_svgs_raw']} if res['svgs_changed'] else None,
                    'css': {'before': res['old_css'], 'after': res['new_css']} if res['css_changed'] else None,
                    'html': {'before': res['old_html'], 'after': res['new_html']} if res['html_changed'] else None,
                    'js': {'before': res['old_js'], 'after': res['new_js']} if res['js_changed'] else None,
                },
            }

    def _write_backup(
        self,
        cfg_raw: str,
        css_raw: str,
        html_raw: str,
        js_raw: str,
        svgs_raw: str = '',
        extra_src_modules: dict[str, str] | None = None,
    ) -> str:
        src_cfg_p = self.root / 'src' / 'js' / '01_config.js'
        src_cfg_raw = src_cfg_p.read_text(encoding='utf-8') if src_cfg_p.is_file() else ''
        return self._backups.write_snapshot(
            site_config=cfg_raw,
            source='ui_studio',
            svgs_json=svgs_raw,
            style_css=css_raw,
            index_local_html=html_raw,
            main_js=js_raw,
            src_js_config=src_cfg_raw,
            src_js_modules=extra_src_modules,
        )

    def save(self, payload: dict) -> dict:
        with ENGINE_LOCK:
            res = self._compute_proposed(payload)
            if not any((res['cfg_changed'], res['svgs_changed'], res['css_changed'], res['html_changed'], res['js_changed'], bool(res['src_js_updates']))):
                return {'saved': False, 'backup': None, 'minified': False, 'minify_note': '', 'state': self.get_state()}

            minified = False
            minify_notes = []
            extra_mods = {
                mod_path.name: mod_path.read_text(encoding='utf-8')
                for mod_path in res['src_js_updates']
                if mod_path.name != '01_config.js' and mod_path.is_file()
            }
            with file_lock(self.lock_path):
                backup_name = self._write_backup(
                    res['old_cfg_raw'], res['old_css'], res['old_html'], res['old_js'], res['old_svgs_raw'],
                    extra_src_modules=extra_mods or None,
                )
                if res['cfg_changed']:
                    atomic_write(self.config_path, res['new_cfg_raw'])
                if res['svgs_changed']:
                    atomic_write(self.svgs_path, res['new_svgs_raw'])
                if res['css_changed']:
                    atomic_write(self.style_path, res['new_css'])
                if res['html_changed']:
                    atomic_write(self.html_path, res['new_html'])
                for mod_path, mod_text in res['src_js_updates'].items():
                    atomic_write(mod_path, mod_text)
                if res['js_changed']:
                    atomic_write(self.js_path, res['new_js'])
                if bool(payload.get('minify', True)):
                    written_min, notes = sc.minify_assets(
                        self.root,
                        js_text=res['new_js'] if res['js_changed'] else None,
                        css_text=res['new_css'] if res['css_changed'] else None,
                    )
                    minified = bool(written_min)
                    minify_notes.extend(notes)

            return {
                'saved': True,
                'backup': backup_name,
                'minified': minified,
                'minify_note': '；'.join(minify_notes),
                'state': self.get_state(),
            }

    def restore(self, name: str, *, minify: bool = True) -> dict:
        with ENGINE_LOCK:
            target, snap = self._backups.load_snapshot(name)
            cfg_raw = snap['site_config']
            svgs_raw = snap.get('svgs_json')
            css_raw = snap.get('style_css')
            html_raw = snap.get('index_local_html')
            js_raw = snap.get('main_js')
            src_cfg_raw = snap.get('src_js_config')
            src_mods_raw = snap.get('src_js_modules') if isinstance(snap.get('src_js_modules'), dict) else {}
            if css_raw:
                _check_balanced_braces(css_raw)
            svgs_obj = sc.validate_svgs(json.loads(svgs_raw)) if svgs_raw else None
            cfg_obj = sc.validate_config(json.loads(cfg_raw), svgs=svgs_obj)

            old_cfg_raw = self.config_path.read_text(encoding='utf-8-sig')
            old_svgs_raw = self.svgs_path.read_text(encoding='utf-8-sig') if self.svgs_path.is_file() else ''
            old_css = self._read_style()
            old_html = self.html_path.read_text(encoding='utf-8') if self.html_path.is_file() else ''
            old_js = self.js_path.read_text(encoding='utf-8') if self.js_path.is_file() else ''
            minified = False
            minify_note = ''
            with file_lock(self.lock_path):
                cur_extra_mods = {
                    Path(mname).name: (self.root / 'src' / 'js' / Path(mname).name).read_text(encoding='utf-8')
                    for mname in src_mods_raw
                    if Path(mname).name == mname and mname.endswith('.js') and (self.root / 'src' / 'js' / mname).is_file()
                }
                backup_name = self._write_backup(
                    old_cfg_raw, old_css, old_html, old_js, old_svgs_raw,
                    extra_src_modules=cur_extra_mods or None,
                )
                atomic_write(self.config_path, cfg_raw)
                if svgs_raw:
                    atomic_write(self.svgs_path, svgs_raw)
                if css_raw:
                    atomic_write(self.style_path, css_raw)
                if html_raw:
                    atomic_write(self.html_path, html_raw)
                if src_cfg_raw and (self.root / 'src' / 'js' / '01_config.js').is_file():
                    atomic_write(self.root / 'src' / 'js' / '01_config.js', src_cfg_raw)
                for mname, mcontent in src_mods_raw.items():
                    if isinstance(mname, str) and isinstance(mcontent, str) and Path(mname).name == mname and mname.endswith('.js'):
                        mp = self.root / 'src' / 'js' / mname
                        if mp.is_file():
                            atomic_write(mp, mcontent)
                if js_raw:
                    atomic_write(self.js_path, js_raw)
                if not css_raw:
                    sc.inject(self.root, config=cfg_obj, svgs=svgs_obj, minify=minify)
                elif minify:
                    written_min, notes = sc.minify_assets(
                        self.root,
                        js_text=js_raw if js_raw else None,
                        css_text=css_raw,
                    )
                    minified = bool(written_min)
                    minify_note = '；'.join(notes)
            return {
                'restored': target.name,
                'backup': backup_name,
                'minified': minified,
                'minify_note': minify_note,
                'state': self.get_state(),
            }


def create_handler(engine: UIStudioEngine, html_path: Path):
    class UIStudioHandler(LocalToolHandler):
        include_base_css = True
        def _read_json_body(self):
            return super()._read_json_body(
                max_bytes=MAX_BODY_BYTES,
                token_header='X-Studio-Token',
                expected_token=engine.token,
            )

        def _serve_preview(self, rel_path: str):
            clean = unquote(rel_path).lstrip('/')
            if not clean:
                clean = 'index_local.html'
            target = (engine.root / clean).resolve()
            try:
                rel_parts = target.relative_to(engine.root).parts
            except ValueError:
                self._send_json(403, {'error': 'Forbidden'})
                return
            if any(part.startswith('.') for part in rel_parts) or (rel_parts and rel_parts[0] in ('tools', 'logs')):
                self._send_json(403, {'error': 'Forbidden'})
                return
            if target.is_dir():
                target = target / 'index.html'
            if not target.is_file():
                self._send_json(404, {'error': f'Not Found: {clean}'})
                return
            ctype, _ = mimetypes.guess_type(str(target))
            if not ctype:
                ctype = 'application/octet-stream'
            if ctype.startswith('text/') or ctype in ('application/javascript', 'application/json', 'image/svg+xml'):
                ctype = f'{ctype}; charset=utf-8'
            self._send_bytes(200, ctype, target.read_bytes())

        def do_GET(self):
            path = urlsplit(self.path).path
            try:
                if path in ('/', '/index.html'):
                    self._send_bytes(200, 'text/html; charset=utf-8', html_path.read_bytes())
                elif path.startswith('/assets/'):
                    self._serve_static_dir(html_path.parent / 'assets', path[len('/assets/'):])
                elif path == '/api/state':
                    self._send_json(200, engine.get_state())
                elif path == '/api/mtime':
                    self._send_json(200, engine.get_mtimes())
                elif path == '/api/guide':
                    from urllib.parse import parse_qs
                    q = parse_qs(urlsplit(self.path).query)
                    file_param = (q.get('file') or [''])[0]
                    self._send_json(200, engine.get_guide(file_param))
                elif path == '/favicon.ico':
                    self.send_response(204)
                    self.end_headers()
                elif path == '/preview' or path.startswith('/preview/'):
                    self._serve_preview(path[len('/preview'):])
                else:
                    self._send_json(404, {'error': 'Not Found'})
            except FileNotFoundError as exc:
                self._send_json(404, {'error': str(exc)})
            except ValueError as exc:
                self._send_json(400, {'error': str(exc)})
            except Exception as exc:
                self._send_json(500, {'error': str(exc)})

        def do_POST(self):
            path = urlsplit(self.path).path
            try:
                body = self._read_json_body()
                if path == '/api/locate-svg':
                    self._send_json(200, engine.locate_svg(body))
                elif path == '/api/preview-diff':
                    self._send_json(200, engine.preview_diff(body))
                elif path == '/api/save':
                    self._send_json(200, engine.save(body))
                elif path == '/api/restore':
                    self._send_json(200, engine.restore(str(body.get('name') or ''), minify=bool(body.get('minify', True))))
                else:
                    self._send_json(404, {'error': 'Not Found'})
            except PermissionError as exc:
                self._send_json(403, {'error': str(exc)})
            except ValueError as exc:
                self._send_json(400, {'error': str(exc)})
            except Exception as exc:
                self._send_json(500, {'error': str(exc)})

    return UIStudioHandler


def serve(root: Path = ROOT_DIR, *, port: int = 0, open_browser: bool = True):
    engine = UIStudioEngine(root=root)
    html_path = HERE / 'ui_studio.html'
    if not html_path.is_file():
        raise FileNotFoundError(f'找不到前端介面：{html_path}')
    serve_local_http(
        lambda p: ThreadingHTTPServer(('127.0.0.1', p), create_handler(engine, html_path)),
        port=port,
        fallback_random_port=False,
        open_browser=open_browser,
        tool_id='ui_studio',
        root_dir=root,
        banner_fn=lambda srv, url: (cout.stage('UI Live Studio', f'本機服務已啟動：{url}', icon_key='rocket'), cout.info(f'專案目錄：{engine.root}', icon_key='folder'), cout.info('按 Ctrl+C 停止服務。')),
        stop_message='\n[UI Live Studio] 已停止服務。',
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description='Azustock UI Live Studio 本機即時預覽與微調工具')
    parser.add_argument('--port', type=int, default=0, help='監聽埠號（預設 0 自動選擇空埠）')
    parser.add_argument('--no-open', action='store_true', help='啟動後不自動開啟瀏覽器')
    args = parser.parse_args(argv)
    serve(port=args.port, open_browser=not args.no_open)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
