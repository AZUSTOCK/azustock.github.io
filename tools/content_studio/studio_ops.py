"""Azustock Content Studio — 文章與專案視覺化管理、縮圖挑選、Key/Tag 整合與真實樣式預覽。"""
from __future__ import annotations

import base64
import copy
import json
import shutil
import stat
import zipfile
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

from tools.common.backup_store import build_unified_diff
from tools.common.build_cache import atomic_write
from tools.common.json_utils import read_strict_json
from tools.common.paths import PROJECTS_DIR, RE_FOLDER_META, ROOT_DIR, SKIP_SCAN_DIRS, is_ori_stem, parse_folder_meta
from tools.common.web_server import read_site_version, resolve_tool_version
from tools.config import site_config as site_cfg

HERE = Path(__file__).resolve().parent
HTML_PATH = HERE / 'content_studio.html'
BACKUP_DIR = HERE / 'backups'
MAX_BACKUPS = 30

IMAGE_EXTS = {'.webp', '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.svg'}
FALLBACK_RASTER_EXTS = ('.png', '.jpg', '.jpeg', '.gif', '.bmp')


# ---- 統一輔助函式（路徑、媒體 fallback、排序與節點建構） ----

PREVIEW_HTML_PATH = HERE / 'preview_frame.html'
ASSETS_DIR = HERE / 'assets'
SITE_JS_MODULES = (
    '01_config.js',
    '02_core_utils.js',
    '03_keys_sensitive.js',
    '04_ui_controls.js',
    '05_media_engines.js',
    '06_markdown_tabs.js',
)
API_DIR = ROOT_DIR / 'api'
BLOCKS_SCHEMA_PATH = ROOT_DIR / 'tools' / 'config' / 'markdown_blocks.json'


def _ctx():
    """尊重測試時對 content_studio.PROJECTS_DIR / ROOT_DIR / BACKUP_DIR 的動態 monkeypatch。"""
    cs_mod = sys.modules.get('tools.content_studio.content_studio')
    if cs_mod is not None:
        return (
            getattr(cs_mod, 'ROOT_DIR', ROOT_DIR),
            getattr(cs_mod, 'PROJECTS_DIR', PROJECTS_DIR),
            getattr(cs_mod, 'BACKUP_DIR', BACKUP_DIR),
        )
    return ROOT_DIR, PROJECTS_DIR, BACKUP_DIR


def _norm_rel(path: Path) -> str:
    return path.resolve().relative_to(_ctx()[0].resolve()).as_posix()


def _safe_rel_path(raw_rel: str) -> Path:
    clean = str(raw_rel or '').replace('\\', '/').strip().strip('/')
    if not clean or '..' in Path(clean).parts:
        raise ValueError('無效的專案路徑。')
    target = (_ctx()[0] / clean).resolve()
    proj_root = _ctx()[1].resolve()
    if target != proj_root and not target.is_relative_to(proj_root):
        raise ValueError('只能存取 projects/ 目錄內的內容。')
    return target


def _resolve_media_with_fallback(candidate: Path) -> tuple[Path | None, bool]:
    """解析媒體檔案路徑；若為缺少的 .webp，自動回退同名點陣圖（回傳 (檔案路徑, 是否為待轉檔 fallback)）。"""
    root_res = _ctx()[0].resolve()
    res = candidate.resolve()
    if not res.is_relative_to(root_res):
        return None, False
    if res.is_file():
        return res, False
    if res.suffix.lower() == '.webp':
        for ext in FALLBACK_RASTER_EXTS:
            alt = res.with_suffix(ext)
            if alt.is_file() and alt.is_relative_to(root_res):
                return alt, True
    return None, False


AUTO_COVER_CANDIDATES = ('basic.webp', 'architecture.webp')


def _resolve_cover_media(folder: Path, cover_name: str, api_thumb_rel: str = '', *, allow_auto: bool = False) -> dict:
    """解析封面縮圖路徑，支援 XXX.webp → XXX.png 自動 fallback、自動縮圖判斷 (basic/architecture.webp) 與待轉檔標記。"""
    auto_cover_name = ''
    if not cover_name and allow_auto and folder.is_dir():
        for cand in AUTO_COVER_CANDIDATES:
            res_p, _ = _resolve_media_with_fallback(folder / cand)
            if res_p is not None:
                cover_name = cand
                auto_cover_name = cand
                break
    if not cover_name:
        return {'cover_url': '', 'pending_webp': False, 'missing': False, 'has_api_thumb': False, 'auto_cover_name': ''}

    raw_cover = str(cover_name).strip()
    if raw_cover.startswith(('http://', 'https://')):
        return {'cover_url': raw_cover, 'pending_webp': False, 'missing': False, 'has_api_thumb': False, 'auto_cover_name': ''}

    has_api_thumb = bool(api_thumb_rel and (_ctx()[0] / api_thumb_rel).is_file())
    candidate = (
        _ctx()[0] / raw_cover.lstrip('./')
        if raw_cover.startswith(('projects/', './projects/', 'assets/', './assets/'))
        else folder / raw_cover
    )
    resolved, pending = _resolve_media_with_fallback(candidate)
    if resolved is not None:
        return {
            'cover_url': f'/media/{quote(_norm_rel(resolved), safe="/")}',
            'pending_webp': pending,
            'missing': False,
            'has_api_thumb': has_api_thumb,
            'auto_cover_name': auto_cover_name,
        }
    return {'cover_url': '', 'pending_webp': False, 'missing': True, 'has_api_thumb': has_api_thumb, 'auto_cover_name': auto_cover_name}


def _find_md_file(folder: Path) -> Path | None:
    if not folder.is_dir():
        return None
    for p in sorted(folder.iterdir()):
        if p.is_file() and p.suffix.lower() == '.md':
            return p
    return None


DETAIL_KEY_ORDER = (
    'title', 'category', 'order', 'meta', 'description', 'date', 'version',
    'lang', 'min_sys_version', 'default_sort', 'group', 'groups',
    'link', 'hide_link', 'cover', 'watermark_url', 'github',
    'tags', 'pinned', 'hidden', 'new', 'updated', 'wip', 'archived',
    'skip_expiration_reminders', 'required_key', 'lock_mode', 'lock_prompt', 'key', 'sensitive',
)


def canonicalize_detail(detail: dict | None) -> dict:
    """依固定鍵值順序正規化 detail.json，避免純鍵序變動造成假 Diff。"""
    if not isinstance(detail, dict):
        return {}
    out: dict = {}
    for k in DETAIL_KEY_ORDER:
        if k in detail:
            out[k] = detail[k]
    for k in sorted(detail.keys()):
        if k not in out:
            out[k] = detail[k]
    return out


def _dump_detail_json(detail: dict | None) -> str:
    return json.dumps(canonicalize_detail(detail), ensure_ascii=False, indent=2) + '\n'


def _read_detail(path: Path) -> dict:
    if not path.is_file():
        return {}
    try:
        return read_strict_json(path, dict, encoding='utf-8-sig')
    except ValueError:
        return {}


def _extract_key(detail: dict) -> str:
    for kfield in ('required_key', 'key'):
        kv = detail.get(kfield)
        if isinstance(kv, str) and kv.strip():
            return kv.strip()
    return ''


_MD_FENCE_RE = re.compile(r'```[\s\S]*?```|`[^`\n]+`')
_MD_INLINE_KEY_RE = re.compile(r'\+\+(?:\[\s*KEY:([^\]\n]+)\]|KEY:([^+\n]+))', re.IGNORECASE)


def _normalize_known_key_tokens(raw_val, out: set[str], is_condition: bool = False) -> None:
    if raw_val is None:
        return
    if isinstance(raw_val, list):
        for item in raw_val:
            _normalize_known_key_tokens(item, out, is_condition=is_condition)
        return
    if not isinstance(raw_val, str):
        return
    parts = re.split(r'\|\||&&|[+,]', raw_val) if is_condition else raw_val.split(',')
    for part in parts:
        tok = part.strip().strip('()').strip()
        if not tok or tok.upper().startswith('READ:'):
            continue
        cleaned = re.sub(r'\|\s*SILENT\s*$', '', tok, flags=re.IGNORECASE).strip()
        if not cleaned:
            continue
        if is_condition:
            cleaned = re.sub(r'\|\d+$', '', cleaned).strip()
        if not cleaned:
            continue
        out.add(cleaned)
        base = cleaned.split('#', 1)[0].strip()
        if base:
            out.add(base)


def _extract_search_keys_text(detail: dict) -> str:
    parts: list[str] = []
    def _push(v):
        if isinstance(v, list):
            for x in v:
                _push(x)
        elif isinstance(v, dict):
            for x in v.values():
                _push(x)
        elif isinstance(v, str) and v.strip():
            parts.append(v.strip())
    _push(detail.get('required_key'))
    _push(detail.get('key'))
    _push(detail.get('sensitive'))
    return ' '.join(parts)


def _collect_known_keys(detail: dict, md_path: Path | None = None) -> set[str]:
    out: set[str] = set()
    _normalize_known_key_tokens(detail.get('key'), out, is_condition=False)
    _normalize_known_key_tokens(detail.get('required_key'), out, is_condition=True)
    if md_path and md_path.is_file():
        try:
            md_text = _MD_FENCE_RE.sub('', md_path.read_text(encoding='utf-8', errors='ignore'))
            for m in _MD_INLINE_KEY_RE.finditer(md_text):
                raw_k = (m.group(1) or m.group(2) or '').strip()
                if raw_k:
                    _normalize_known_key_tokens(raw_k, out, is_condition=False)
        except OSError:
            pass
    return out


def _parse_order_num(val) -> float:
    if val is None or isinstance(val, bool):
        return 999999.0
    try:
        return float(val)
    except (TypeError, ValueError):
        return 999999.0


def _item_sort_key(node: dict, *, include_pinned: bool = True, desc: bool = False) -> tuple:
    order_num = _parse_order_num(node.get('order'))
    ord_key = -order_num if desc else order_num
    if include_pinned:
        return (-1 if node.get('pinned') else 0, ord_key, node.get('folder', ''))
    return (ord_key, node.get('folder', ''))


def _read_site_version() -> str:
    return read_site_version(_ctx()[0])


def _build_tree_node(kind: str, folder: Path, detail: dict, cover_info: dict, **extra) -> dict:
    order_fallback, clean_id = parse_folder_meta(folder.name)
    raw_tags = detail.get('tags')
    tags = list(raw_tags) if isinstance(raw_tags, list) else []
    node = {
        'kind': kind,
        'id': clean_id,
        'folder': folder.name,
        'rel_path': _norm_rel(folder),
        'title': str(detail.get('title') or clean_id),
        'description': str(detail.get('description') or ''),
        'order': detail.get('order', order_fallback),
        **cover_info,
        **extra,
    }
    if kind != 'category':
        node.update({
            'pinned': bool(detail.get('pinned')),
            'hidden': bool(detail.get('hidden')),
            'sensitive': bool(detail.get('sensitive')),
            'required_key': _extract_key(detail),
            'search_keys': _extract_search_keys_text(detail),
            'tags': tags,
        })
    return node


def _list_folder_media(folder: Path) -> list[dict]:
    if not folder.is_dir():
        return []
    files: list[Path] = []
    for root_s, dirs, fnames in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if not d.startswith('.') and d != 'articles')
        cur = Path(root_s)
        for fn in sorted(fnames):
            p = cur / fn
            if p.suffix.lower() in IMAGE_EXTS:
                files.append(p)
    all_rel_lower = {p.relative_to(folder).as_posix().lower() for p in files}
    items = []
    for p in files:
        rel_in_folder = p.relative_to(folder).as_posix()
        rel_parent = p.relative_to(folder).parent.as_posix()
        stem = p.stem
        ext = p.suffix.lower()
        is_ori = is_ori_stem(stem)
        webp_rel = f'{stem}.webp' if rel_parent in ('', '.') else f'{rel_parent}/{stem}.webp'
        webp_exists = webp_rel.lower() in all_rel_lower
        pending_webp = (not is_ori) and (ext in FALLBACK_RASTER_EXTS) and (not webp_exists)
        items.append({
            'name': rel_in_folder,
            'stem': stem,
            'ext': ext,
            'size': p.stat().st_size,
            'url': f'/media/{quote(_norm_rel(p), safe="/")}',
            'is_ori': is_ori,
            'webp_name': rel_in_folder if (is_ori or ext == '.svg') else webp_rel,
            'webp_exists': webp_exists or ext == '.webp',
            'pending_webp': pending_webp,
        })
    return items


def _load_group_colors() -> dict[str, str]:
    """從主站 style.css 動態讀取 --group-c* 暗色主題變數對應色碼（單一真實來源）。"""
    css_file = _ctx()[0] / 'style.css'
    if not css_file.is_file():
        return {}
    colors: dict[str, str] = {}
    for k, v in re.findall(r'(--group-c[0-9a-zA-Z_-]+)\s*:\s*([^;]+);', css_file.read_text(encoding='utf-8', errors='ignore')):
        if k not in colors:
            colors[k] = v.strip()
    return colors


def _resolve_group_color(raw_color: str, group_colors: dict[str, str]) -> str:
    s = str(raw_color or '').strip()
    if not s:
        return ''
    m = re.match(r'^var\(\s*(--[a-zA-Z0-9_-]+)\s*\)$', s)
    if m:
        return group_colors.get(m.group(1), '')
    return s


def scan_content_tree() -> dict:
    """掃描 projects/ 目錄樹並整合 site_config 狀態標籤與全站金鑰清單。"""
    cfg = site_cfg.load_config()
    status_tags = cfg.get('status', {}).get('tags', {})
    expirable_tags = list(cfg.get('status', {}).get('expirable_tags', []))
    metadata_flag_tags = [str(t).lower() for t in (cfg.get('status', {}).get('metadata_flag_tags') or [])]
    themes = cfg.get('themes', {})
    sensitive_templates = list((cfg.get('sensitive_templates') or {}).keys())
    group_colors = _load_group_colors()

    known_keys: set[str] = set()
    categories = []

    if _ctx()[1].is_dir():
        for cat_dir in sorted(_ctx()[1].iterdir()):
            if not cat_dir.is_dir() or cat_dir.name.startswith('.'):
                continue
            cat_detail = _read_detail(cat_dir / 'detail.json')
            cat_cover = _resolve_cover_media(cat_dir, str(cat_detail.get('cover') or ''))

            projects = []
            proj_dirs = []
            for root_s, dirs, files in os.walk(cat_dir):
                dirs.sort()
                if 'articles' in dirs:
                    dirs.remove('articles')
                cur = Path(root_s)
                if cur != cat_dir and 'detail.json' in files:
                    proj_dirs.append(cur)

            for proj_dir in sorted(proj_dirs):
                _, p_clean = parse_folder_meta(proj_dir.name)
                p_detail = _read_detail(proj_dir / 'detail.json')
                known_keys.update(_collect_known_keys(p_detail, _find_md_file(proj_dir)))
                p_cover = _resolve_cover_media(proj_dir, str(p_detail.get('cover') or ''), f'api/{p_clean}/cover_thumb.webp', allow_auto=('cover' not in p_detail))

                articles = []
                art_root = proj_dir / 'articles'
                if art_root.is_dir():
                    art_dirs = []
                    for a_root_s, a_dirs, a_files in os.walk(art_root):
                        a_dirs.sort()
                        if 'detail.json' in a_files:
                            art_dirs.append(Path(a_root_s))
                    for art_dir in sorted(art_dirs):
                        _, a_clean = parse_folder_meta(art_dir.name)
                        a_detail = _read_detail(art_dir / 'detail.json')
                        known_keys.update(_collect_known_keys(a_detail, _find_md_file(art_dir)))
                        a_cover = _resolve_cover_media(art_dir, str(a_detail.get('cover') or ''), f'api/{p_clean}/{a_clean}/cover_thumb.webp', allow_auto=('cover' not in a_detail))
                        p_groups = p_detail.get('groups') if isinstance(p_detail.get('groups'), dict) else {}
                        default_grp = next((gid for gid, ginfo in p_groups.items() if isinstance(ginfo, dict) and ginfo.get('default')), '')
                        raw_grp = str(a_detail.get('group') or '').strip()
                        eff_grp = raw_grp or default_grp
                        g_meta = p_groups.get(eff_grp) if isinstance(p_groups.get(eff_grp), dict) else {}
                        grp_order_list = list(p_groups.keys())
                        grp_rank = grp_order_list.index(eff_grp) if eff_grp in grp_order_list else len(grp_order_list)
                        articles.append(_build_tree_node(
                            'article', art_dir, a_detail, a_cover,
                            has_md=_find_md_file(art_dir) is not None,
                            group=eff_grp,
                            group_is_default=bool(not raw_grp and default_grp),
                            group_title=str(g_meta.get('title') or eff_grp),
                            group_color=_resolve_group_color(str(g_meta.get('color') or ''), group_colors),
                            _group_rank=grp_rank,
                        ))
                    is_desc = str(p_detail.get('default_sort') or '').strip().lower() == 'desc'
                    articles.sort(key=lambda x: (x.get('_group_rank', 9999), *_item_sort_key(x, desc=is_desc)))
                    for a_node in articles:
                        a_node.pop('_group_rank', None)

                p_groups_map = p_detail.get('groups') if isinstance(p_detail.get('groups'), dict) else {}
                projects.append(_build_tree_node('project', proj_dir, p_detail, p_cover, articles=articles, groups=p_groups_map))
            projects.sort(key=_item_sort_key)

            categories.append(_build_tree_node('category', cat_dir, cat_detail, cat_cover, projects=projects))
        categories.sort(key=lambda x: _item_sort_key(x, include_pinned=False))

    return {
        'categories': categories,
        'status_tags': status_tags,
        'expirable_tags': expirable_tags,
        'metadata_flag_tags': metadata_flag_tags,
        'known_keys': sorted(known_keys, key=lambda k: [(0, -int(p)) if p.isdigit() else (1, p.lower()) for p in re.split(r'(\d+)', str(k))]),
        'sensitive_templates': sensitive_templates,
        'tag_expire_days': site_cfg.TAG_EXPIRE_DAYS,
        'themes': list(themes.keys()),
        'site_version': _read_site_version(),
        'tool_version_info': resolve_tool_version('content_studio', _ctx()[0]),
        'group_colors': group_colors,
    }


def _backup_slug(rel_path: str) -> str:
    return re.sub(r'[^A-Za-z0-9_-]+', '_', rel_path.strip('/'))[:80]


def list_item_backups(rel_path: str) -> list[dict]:
    if not _ctx()[2].is_dir():
        return []
    prefix = _backup_slug(rel_path) + '__'
    files = sorted(_ctx()[2].glob(f'{prefix}*.json'), key=lambda p: p.stat().st_mtime, reverse=True)
    return [
        {
            'name': p.name,
            'size': p.stat().st_size,
            'modified': datetime.fromtimestamp(p.stat().st_mtime).strftime('%Y-%m-%d %H:%M:%S'),
        }
        for p in files[:MAX_BACKUPS]
    ]


def write_item_backup(rel_path: str, detail_text: str, md_name: str, md_text: str | None) -> str:
    _ctx()[2].mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime('%Y%m%d_%H%M%S_%f')[:-3]
    prefix = _backup_slug(rel_path) + '__'
    path = _ctx()[2] / f'{prefix}{stamp}.json'
    payload = {
        'rel_path': rel_path,
        'created_at': datetime.now(timezone.utc).isoformat(),
        'detail_text': detail_text,
        'md_name': md_name,
        'md_text': md_text,
    }
    atomic_write(path, json.dumps(payload, ensure_ascii=False, indent=2) + '\n')
    stale = sorted(_ctx()[2].glob(f'{prefix}*.json'), key=lambda p: p.stat().st_mtime, reverse=True)[MAX_BACKUPS:]
    for old in stale:
        old.unlink(missing_ok=True)
    return path.name


def _snapshot_current_item(folder: Path, rel_norm: str) -> str:
    detail_path = folder / 'detail.json'
    md_path = _find_md_file(folder)
    cur_detail = detail_path.read_text(encoding='utf-8-sig') if detail_path.is_file() else '{}\n'
    cur_md = md_path.read_text(encoding='utf-8-sig') if md_path else None
    return write_item_backup(rel_norm, cur_detail, md_path.name if md_path else '', cur_md)


def _media_file_url(file_path: Path, rel_str: str) -> str:
    if not file_path.is_file():
        return ''
    base = f'/media/{quote(rel_str, safe="/")}'
    try:
        return f'{base}?v={file_path.stat().st_mtime_ns}'
    except OSError:
        return base


def _is_detail_noindex(detail: dict) -> bool:
    return bool(
        detail.get('hidden')
        or _extract_key(detail)
        or str(detail.get('lock_mode') or '').strip().lower() == 'hidden'
        or detail.get('sensitive')
    )


def load_item(rel_path: str) -> dict:
    folder = _safe_rel_path(rel_path)
    if not folder.is_dir():
        raise FileNotFoundError(f'找不到目錄：{rel_path}')
    rel_norm = _norm_rel(folder)
    detail_path = folder / 'detail.json'
    detail = _read_detail(detail_path)
    md_path = _find_md_file(folder)
    md_text = md_path.read_text(encoding='utf-8-sig') if md_path else None

    parts = Path(rel_norm).parts
    kind = 'category' if len(parts) == 2 else ('article' if 'articles' in parts else 'project')
    root_dir = _ctx()[0]
    api_dir = root_dir / 'api'

    available_groups = {}
    default_group = ''
    parent_project = None
    proj_id = ''
    art_id = ''
    built_og_url = ''
    if kind == 'project':
        proj_id = parse_folder_meta(folder.name)[1]
        built_og_url = _media_file_url(api_dir / proj_id / 'og.jpg', f'api/{proj_id}/og.jpg')
    elif kind == 'article' and 'articles' in parts:
        art_idx = parts.index('articles')
        proj_folder = root_dir.joinpath(*parts[:art_idx])
        proj_id = parse_folder_meta(proj_folder.name)[1]
        art_id = parse_folder_meta(folder.name)[1]
        built_og_url = _media_file_url(api_dir / proj_id / art_id / 'og.jpg', f'api/{proj_id}/{art_id}/og.jpg')
        p_det = _read_detail(proj_folder / 'detail.json')
        if isinstance(p_det.get('groups'), dict):
            available_groups = p_det['groups']
            default_group = next((gid for gid, gi in available_groups.items() if isinstance(gi, dict) and gi.get('default')), '')
        p_cov = _resolve_cover_media(proj_folder, str(p_det.get('cover') or ''), allow_auto=('cover' not in p_det))
        parent_project = {
            'id': proj_id,
            'rel_path': _norm_rel(proj_folder),
            'folder': proj_folder.name,
            'title': str(p_det.get('title') or proj_folder.name),
            'description': str(p_det.get('description') or '查看專案內容'),
            'cover_url': p_cov.get('cover_url') or '',
            'built_og_url': _media_file_url(api_dir / proj_id / 'og.jpg', f'api/{proj_id}/og.jpg'),
            'noindex': _is_detail_noindex(p_det),
        }
    site_url, site_banner = site_cfg.SITE_URL.rstrip('/'), site_cfg.BANNER_PATH.lstrip('/')
    sc_path = root_dir / 'tools' / 'config' / 'site_config.json'
    if sc_path.is_file():
        try:
            sc_site = site_cfg.load_config(sc_path).get('site') or {}
            site_url = str(sc_site.get('url') or site_url).rstrip('/')
            site_banner = str(sc_site.get('banner') or site_banner).lstrip('/')
        except Exception:
            pass
    cov_info = _resolve_cover_media(folder, str(detail.get('cover') or ''), allow_auto=('cover' not in detail and kind != 'category'))
    saved_cover = str(detail.get('cover') if 'cover' in detail else (cov_info.get('auto_cover_name') or '')).strip()
    og_base_url = _media_file_url(root_dir / 'assets' / 'og_base.png', 'assets/og_base.png')
    return {
        'available_groups': available_groups,
        'default_group': default_group,
        'kind': kind,
        'rel_path': rel_norm,
        'folder': folder.name,
        'detail': detail,
        'detail_exists': detail_path.is_file(),
        'md_name': md_path.name if md_path else '',
        'md_text': md_text,
        'media': _list_folder_media(folder),
        'backups': list_item_backups(rel_norm),
        'og_context': {
            'site_url': site_url,
            'site_banner': site_banner,
            'og_base_url': og_base_url,
            'proj_id': proj_id,
            'art_id': art_id,
            'built_og_url': built_og_url,
            'saved_cover': saved_cover,
            'parent_project': parent_project,
        },
        **cov_info,
    }


def _item_state_response(rel_norm: str, **extra) -> dict:
    return {'ok': True, 'item': load_item(rel_norm), 'tree': scan_content_tree(), **extra}


def compute_item_diff(rel_path: str, new_detail: dict, new_md: str | None) -> dict:
    folder = _safe_rel_path(rel_path)
    rel_norm = _norm_rel(folder)
    detail_path = folder / 'detail.json'
    old_detail = _read_detail(detail_path)
    old_detail_text = (detail_path.read_text(encoding='utf-8-sig') if detail_path.is_file() else '{}\n').replace('\r\n', '\n')
    new_detail, _ = normalize_detail_data(new_detail)
    new_detail_text = json.dumps(new_detail, ensure_ascii=False, indent=2) + '\n'

    field_changes = [
        {'field': k, 'before': old_detail.get(k), 'after': new_detail.get(k)}
        for k in sorted(set(old_detail.keys()) | set(new_detail.keys()))
        if old_detail.get(k) != new_detail.get(k)
    ]
    detail_diff = build_unified_diff(old_detail_text, new_detail_text, f'{rel_norm}/detail.json')
    detail_added, detail_removed = 0, 0
    for line in detail_diff.splitlines():
        if line.startswith('+') and not line.startswith('+++'):
            detail_added += 1
        elif line.startswith('-') and not line.startswith('---'):
            detail_removed += 1

    md_path = _find_md_file(folder)
    md_diff, md_changed, md_added, md_removed = '', False, 0, 0
    old_md, norm_new_md = '', ''
    if new_md is not None and md_path is not None:
        old_md = md_path.read_text(encoding='utf-8-sig').replace('\r\n', '\n')
        norm_new_md = str(new_md).replace('\r\n', '\n')
        if old_md != norm_new_md:
            md_changed = True
            md_diff = build_unified_diff(old_md, norm_new_md, f'{rel_norm}/{md_path.name}')
            for line in md_diff.splitlines():
                if line.startswith('+') and not line.startswith('+++'):
                    md_added += 1
                elif line.startswith('-') and not line.startswith('---'):
                    md_removed += 1

    changed_files = []
    if field_changes or (old_detail_text.strip() != new_detail_text.strip()):
        changed_files.append(f'{rel_norm}/detail.json')
    if md_changed and md_path is not None:
        changed_files.append(f'{rel_norm}/{md_path.name}')

    return {
        'has_changes': len(changed_files) > 0,
        'changed_files': changed_files,
        'field_changes': field_changes,
        'detail_diff': detail_diff,
        'detail_added': detail_added,
        'detail_removed': detail_removed,
        'old_detail_text': old_detail_text,
        'new_detail_text': new_detail_text,
        'md_diff': md_diff,
        'md_added': md_added,
        'md_removed': md_removed,
        'old_md': old_md,
        'new_md': norm_new_md,
        'md_name': md_path.name if md_path is not None else 'index.md',
    }


def save_item(rel_path: str, new_detail: dict, new_md: str | None) -> dict:
    if not isinstance(new_detail, dict):
        raise ValueError('detail.json 內容必須為 JSON 物件。')
    folder = _safe_rel_path(rel_path)
    if not folder.is_dir():
        raise FileNotFoundError(f'找不到目錄：{rel_path}')
    rel_norm = _norm_rel(folder)
    backup_name = _snapshot_current_item(folder, rel_norm)

    norm_detail, _ = normalize_detail_data(new_detail)
    atomic_write(folder / 'detail.json', json.dumps(norm_detail, ensure_ascii=False, indent=2) + '\n')
    md_path = _find_md_file(folder)
    if new_md is not None and md_path is not None:
        atomic_write(md_path, str(new_md).replace('\r\n', '\n'))
    return _item_state_response(rel_norm, backup_name=backup_name)


def _resolve_item_backup(rel_path: str, backup_name: str) -> tuple[Path, str, Path, dict]:
    folder = _safe_rel_path(rel_path)
    rel_norm = _norm_rel(folder)
    clean = Path(str(backup_name or '')).name
    target = (_ctx()[2] / clean).resolve()
    if not clean or target.parent != _ctx()[2].resolve() or not target.is_file():
        raise FileNotFoundError('找不到指定的備份檔案。')
    snap = json.loads(target.read_text(encoding='utf-8'))
    if snap.get('rel_path') != rel_norm:
        raise ValueError('此備份不屬於目前的專案／文章。')
    return folder, rel_norm, target, snap


def _move_file_to_windows_recycle_bin(target: Path) -> None:
    try:
        from tools.common.version_bridge import load_azu_workflows_tool
        from tools.common.paths import ROOT_DIR as _REPO_ROOT
        wf_rt = load_azu_workflows_tool(_REPO_ROOT, 'tool_runtime')
        if wf_rt is not None and hasattr(wf_rt, 'send_to_recycle_bin'):
            removed, err = wf_rt.send_to_recycle_bin([target])
            if err or (target.exists() and not removed):
                raise RuntimeError(err or '無法移至 Windows 資源回收筒')
            return
    except RuntimeError:
        raise
    except Exception:
        pass
    import subprocess as _sub
    ps_script = (
        "[Console]::InputEncoding = [System.Text.Encoding]::UTF8; "
        "Add-Type -AssemblyName Microsoft.VisualBasic; "
        "$p = [Console]::In.ReadLine().Trim(); "
        "if ($p -and (Test-Path -LiteralPath $p -PathType Leaf)) { "
        "[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin') }"
    )
    proc = _sub.run(
        ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', ps_script],
        input=str(target.resolve()) + '\n',
        capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=20,
    )
    if proc.returncode != 0 or target.exists():
        raise RuntimeError((proc.stderr or proc.stdout or '無法移至 Windows 資源回收筒').strip())


def restore_item_backup(rel_path: str, backup_name: str) -> dict:
    folder, rel_norm, _target, snap = _resolve_item_backup(rel_path, backup_name)
    _snapshot_current_item(folder, rel_norm)
    atomic_write(folder / 'detail.json', snap.get('detail_text') or '{}\n')
    if snap.get('md_name') and snap.get('md_text') is not None:
        atomic_write(folder / snap['md_name'], snap['md_text'])
    return _item_state_response(rel_norm)


def delete_item_backup(rel_path: str, backup_name: str, *, use_trash: bool = True) -> dict:
    """移除指定項目的單一歷史備份快照（Windows 預設移至資源回收筒；失敗時不靜默永久刪除）。"""
    _folder, rel_norm, target, _snap = _resolve_item_backup(rel_path, backup_name)
    trashed = False
    if use_trash and sys.platform == 'win32':
        _move_file_to_windows_recycle_bin(target)
        trashed = True
    else:
        target.unlink()
    resp = _item_state_response(rel_norm)
    resp['trashed'] = trashed
    return resp

def _next_sibling_order(parent_dir: Path) -> int:
    max_ord = 0
    if parent_dir.is_dir():
        for child in parent_dir.iterdir():
            if not child.is_dir() or child.name.startswith('.'):
                continue
            f_ord, _ = parse_folder_meta(child.name)
            det = _read_detail(child / 'detail.json')
            raw = det.get('order', f_ord if f_ord != 999 else 0)
            try:
                val = int(float(raw))
                if val > max_ord:
                    max_ord = val
            except (TypeError, ValueError):
                pass
    return max_ord + 1


def create_content_item(
    kind: str,
    parent_rel: str,
    folder_slug: str,
    title: str,
    *,
    order: int | float | None = None,
    description: str = '',
    group: str = '',
    exact_folder_name: bool = False,
) -> dict:
    """建立新的分類 (category)、專案 (project) 或文章 (article) 目錄與初始檔案。"""
    kind_clean = str(kind or '').strip().lower()
    if kind_clean not in ('category', 'project', 'article'):
        raise ValueError('無效的建立類型（僅支援 category / project / article）。')

    raw_slug = re.sub(r'[\\/:*?"<>|]+', '_', str(folder_slug or '').strip()).strip('. ')
    if not raw_slug:
        raise ValueError('請輸入有效的資料夾名稱。')
    title_clean = str(title or '').strip() or raw_slug

    if kind_clean == 'category':
        base_parent = _ctx()[1].resolve()
        base_parent.mkdir(parents=True, exist_ok=True)
    elif kind_clean == 'project':
        base_parent = _safe_rel_path(parent_rel)
        if not base_parent.is_dir():
            raise FileNotFoundError(f'找不到上層分類目錄：{parent_rel}')
    else:
        proj_dir = _safe_rel_path(parent_rel)
        if not proj_dir.is_dir():
            raise FileNotFoundError(f'找不到上層專案目錄：{parent_rel}')
        base_parent = proj_dir / 'articles'
        base_parent.mkdir(parents=True, exist_ok=True)

    # 排序留空時自動排在最後（既有最大序號 + 1），並依慣例加上兩位數補零 {order}_{名稱} 前綴；
    # 若未明確覆寫 order，不寫入 detail.json（預設跟隨資料夾名稱前綴）
    eff_order = _next_sibling_order(base_parent) if order is None else order
    if exact_folder_name or RE_FOLDER_META.match(raw_slug):
        folder_name = raw_slug
    else:
        try:
            ord_int = int(float(eff_order))
            folder_name = f'{ord_int:02d}_{raw_slug}' if ord_int >= 0 else f'{ord_int}_{raw_slug}'
        except (TypeError, ValueError):
            folder_name = raw_slug

    target = (base_parent / folder_name).resolve()
    if not target.is_relative_to(_ctx()[1].resolve()):
        raise ValueError('目標路徑超出 projects/ 範圍。')
    if target.exists():
        raise FileExistsError(f'目錄已存在：{folder_name}')

    target.mkdir(parents=True, exist_ok=False)
    detail: dict = {'title': title_clean}
    if description.strip():
        detail['description'] = description.strip()
    if order is not None and not isinstance(order, bool):
        f_ord = float(order)
        detail['order'] = int(f_ord) if f_ord.is_integer() else f_ord
    if kind_clean == 'article':
        if str(group or '').strip():
            detail['group'] = str(group).strip()

    atomic_write(target / 'detail.json', _dump_detail_json(detail))
    if kind_clean == 'project':
        (target / 'articles').mkdir(exist_ok=True)
    elif kind_clean == 'article':
        atomic_write(target / 'index.md', f'# {title_clean}\n\n在此撰寫文章內容...\n')

    rel_norm = _norm_rel(target)
    return _item_state_response(rel_norm, rel_path=rel_norm)

def rename_content_item(rel_path: str, new_folder_name: str) -> dict:
    """重新命名指定分類、專案或文章資料夾（支援帶前綴與不帶前綴名稱）。"""
    src = _safe_rel_path(rel_path)
    if not src.is_dir():
        raise FileNotFoundError(f'找不到來源目錄：{rel_path}')
    raw_name = str(new_folder_name or '').strip()
    if not raw_name or any(ch in raw_name for ch in ('/', '\\', ':', '*', '?', '"', '<', '>', '|')) or raw_name in ('.', '..') or '..' in raw_name:
        raise ValueError('資料夾名稱包含無效字元（不可含路徑符號或非法字元）。')
    target = (src.parent / raw_name).resolve()
    if not target.is_relative_to(_ctx()[1].resolve()):
        raise ValueError('目標路徑超出 projects/ 範圍。')
    if target == src.resolve():
        rel_norm = _norm_rel(src)
        return _item_state_response(rel_norm, rel_path=rel_norm, old_rel_path=rel_norm)
    if target.exists():
        raise FileExistsError(f'同層目錄已存在：{raw_name}')
    old_rel = _norm_rel(src)
    src.rename(target)
    rel_norm = _norm_rel(target)
    return _item_state_response(rel_norm, rel_path=rel_norm, old_rel_path=old_rel)





def duplicate_content_item(
    rel_path: str,
    *,
    order: int | float | None = None,
    detail_override: dict | None = None,
    md_text_override: str | None = None,
    folder_name_override: str | None = None,
) -> dict:
    """複製指定分類 (category)、專案 (project) 或文章 (article) 至同層末位續寫序號，套用相同模板（分類與專案不複製子項目）。"""
    src = _safe_rel_path(rel_path)
    if not src.is_dir():
        raise FileNotFoundError(f'找不到來源目錄：{rel_path}')

    rel_parts = src.resolve().relative_to(_ctx()[1].resolve()).parts
    if len(rel_parts) == 1:
        kind = 'category'
    elif len(rel_parts) == 2:
        kind = 'project'
    elif len(rel_parts) >= 4 and rel_parts[2] == 'articles':
        kind = 'article'
    else:
        kind = 'unknown'
    if kind not in ('category', 'project', 'article'):
        raise ValueError(f'不支援複製此類型項目：{kind}')

    parent = src.parent
    src_detail_path = src / 'detail.json'
    src_detail: dict = {}
    if src_detail_path.is_file():
        try:
            loaded = json.loads(src_detail_path.read_text(encoding='utf-8'))
            if isinstance(loaded, dict):
                src_detail = loaded
        except ValueError:
            src_detail = {}

    # 計算 slug 與末位續寫序號（預設取同層既有最大序號 + 1，若有手動指定 order 則優先採用）
    m_folder = RE_FOLDER_META.match(src.name)
    folder_ord = int(m_folder.group(1)) if m_folder else 999
    base_slug = (m_folder.group(2) if m_folder else src.name).strip() or src.name

    eff_order: int | float = _next_sibling_order(parent)
    if order is not None and not isinstance(order, bool):
        try:
            f_val = float(order)
            eff_order = int(f_val) if f_val.is_integer() else f_val
        except (TypeError, ValueError):
            pass
    elif isinstance(detail_override, dict) and detail_override.get('order') is not None and not isinstance(detail_override.get('order'), bool):
        try:
            f_val = float(detail_override['order'])
            eff_order = int(f_val) if f_val.is_integer() else f_val
        except (TypeError, ValueError):
            pass

    if isinstance(eff_order, int):
        prefix = f'{eff_order:02d}' if eff_order >= 0 else f'{eff_order}'
    else:
        prefix = f'{eff_order}'

    # 產生不重複的資料夾名稱（若有自訂資料夾名則優先採用，否則以兩位數補零末位序號作為前綴）
    custom_fn = re.sub(r'[\\/:*?"<>|]+', '_', str(folder_name_override or '').strip()).strip('. ')
    if custom_fn:
        target = (parent / custom_fn).resolve()
        if target.exists():
            raise FileExistsError(f'目錄已存在：{custom_fn}')
    else:
        idx = 1
        while True:
            suffix = '_copy' if idx == 1 else f'_copy{idx}'
            cand_name = f'{prefix}_{base_slug}{suffix}'
            target = (parent / cand_name).resolve()
            if not target.exists():
                break
            idx += 1

    if not target.is_relative_to(_ctx()[1].resolve()):
        raise ValueError('目標路徑超出 projects/ 範圍。')

    target.mkdir(parents=True, exist_ok=False)

    if isinstance(detail_override, dict) and detail_override:
        new_detail = copy.deepcopy(detail_override)
        # 尊重暫存編輯結果：若使用者未明確設定 order，不強制寫入
        if order is not None and not isinstance(order, bool) and 'order' not in new_detail:
            f_val = float(order)
            new_detail['order'] = int(f_val) if f_val.is_integer() else f_val
    else:
        new_detail = copy.deepcopy(src_detail)
        old_title = str(src_detail.get('title') or base_slug).strip()
        new_detail['title'] = f'{old_title} (複製)'
        if kind == 'article':
            new_detail.pop('date', None)
        if order is not None and not isinstance(order, bool):
            f_val = float(order)
            new_detail['order'] = int(f_val) if f_val.is_integer() else f_val
        else:
            # 預設跟隨新資料夾前綴，不寫入 detail.json 的 order
            new_detail.pop('order', None)

    # 避免引用不存在於新目錄的相對封面圖造成建置警告（保留外部 URL 或全站路徑）
    cov = new_detail.get('cover')
    if isinstance(cov, str) and cov.strip():
        cov_s = cov.strip()
        if not cov_s.startswith(('http://', 'https://', '/', './', 'assets/', 'projects/')):
            new_detail.pop('cover', None)

    atomic_write(target / 'detail.json', _dump_detail_json(new_detail))

    if kind == 'project':
        (target / 'articles').mkdir(exist_ok=True)
    md_files = [p for p in sorted(src.iterdir()) if p.is_file() and p.suffix.lower() == '.md']
    if md_files:
        for i_md, md_src in enumerate(md_files):
            content_to_write = md_text_override if (i_md == 0 and md_text_override is not None) else md_src.read_text(encoding='utf-8')
            atomic_write(target / md_src.name, content_to_write)
    elif md_text_override is not None:
        atomic_write(target / 'index.md', md_text_override)
    elif kind == 'article':
        atomic_write(target / 'index.md', f"# {new_detail['title']}\n\n在此撰寫文章內容...\n")

    rel_norm = _norm_rel(target)
    return _item_state_response(rel_norm, rel_path=rel_norm)




def _rmtree_safe(target: Path) -> None:
    def _on_err(func, path, _exc):
        try:
            os.chmod(path, stat.S_IWRITE)
            func(path)
        except OSError:
            pass
    if sys.version_info >= (3, 12):
        shutil.rmtree(target, onexc=_on_err)
    else:
        shutil.rmtree(target, onerror=_on_err)


def delete_content_item(rel_path: str) -> dict:
    """刪除指定分類／專案／文章目錄（刪除前自動壓縮備份至 backups/）。"""
    target = _safe_rel_path(rel_path)
    projects_root = _ctx()[1].resolve()
    if not target.is_dir():
        raise FileNotFoundError(f'找不到目標目錄：{rel_path}')
    if target.resolve() == projects_root or not target.resolve().is_relative_to(projects_root):
        raise ValueError('不可刪除 projects 根目錄或範圍外路徑。')

    rel_parts = target.resolve().relative_to(projects_root).parts
    if len(rel_parts) == 1:
        kind = 'category'
    elif len(rel_parts) == 2:
        kind = 'project'
    elif len(rel_parts) >= 4 and rel_parts[2] == 'articles':
        kind = 'article'
    else:
        raise ValueError('僅支援刪除分類、專案或文章目錄。')

    # Auto-backup before deletion
    bdir = _ctx()[2]
    bdir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now().strftime('%Y%m%d_%H%M%S')
    safe_tag = re.sub(r'[^A-Za-z0-9._-]+', '_', target.name)
    backup_path = bdir / f'deleted_{ts}_{safe_tag}.zip'
    with zipfile.ZipFile(backup_path, 'w', compression=zipfile.ZIP_DEFLATED) as zf:
        for f in sorted(target.rglob('*')):
            if f.is_file():
                zf.write(f, str(f.relative_to(target.parent)))

    stale_zips = sorted(bdir.glob('deleted_*.zip'), key=lambda p: p.stat().st_mtime, reverse=True)[MAX_BACKUPS:]
    for old_z in stale_zips:
        old_z.unlink(missing_ok=True)

    rel_norm = _norm_rel(target)
    _rmtree_safe(target)
    return {
        'ok': True,
        'deleted': rel_norm,
        'kind': kind,
        'backup': backup_path.name,
        'tree': scan_content_tree(),
    }


def _decode_media_b64(data_b64: str) -> bytes:
    raw_b64 = str(data_b64 or '').split(',', 1)[-1]
    raw_bytes = base64.b64decode(raw_b64, validate=True)
    if len(raw_bytes) > 15 * 1024 * 1024:
        raise ValueError('圖片檔案超過 15MB 上限。')
    return raw_bytes


def _validate_media_dest(folder: Path, subfolder: str, filename: str, *, as_ori: bool = False) -> tuple[Path, str]:
    clean_name = Path(str(filename or '')).name.strip()
    if not clean_name or clean_name.startswith('.'):
        raise ValueError('檔名無效。')
    ext = Path(clean_name).suffix.lower()
    if ext not in IMAGE_EXTS:
        raise ValueError(f'不支援的圖片格式：{ext}')
    if as_ori and not is_ori_stem(Path(clean_name).stem):
        clean_name = f'_ori_{clean_name}'
    sub = str(subfolder or '').replace('\\', '/').strip().strip('/')
    if sub and ('..' in Path(sub).parts or any(p.startswith('.') or p == 'articles' for p in Path(sub).parts)):
        raise ValueError('無效的子資料夾路徑。')
    rel_in_folder = f'{sub}/{clean_name}' if sub else clean_name
    dest = (folder / rel_in_folder).resolve()
    if not dest.is_relative_to(folder.resolve()):
        raise ValueError('無效的目標檔名。')
    return dest, rel_in_folder


def upload_media_file(rel_path: str, filename: str, data_b64: str, *, as_ori: bool = False, subfolder: str = '') -> dict:
    folder = _safe_rel_path(rel_path)
    if not folder.is_dir():
        raise FileNotFoundError(f'找不到目錄：{rel_path}')
    dest, rel_in_folder = _validate_media_dest(folder, subfolder, filename, as_ori=as_ori)
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(_decode_media_b64(data_b64))
    return _item_state_response(_norm_rel(folder), filename=rel_in_folder)


def process_media_file(
    rel_path: str,
    subfolder: str,
    stem: str,
    data_b64: str,
    *,
    as_ori: bool = False,
    convert_webp: bool = True,
) -> dict:
    """儲存裁切／縮放後的 PNG 至指定子資料夾，並依站點流程自動呼叫 convert_webp 轉檔（_ori 原圖保護不轉檔）。"""
    folder = _safe_rel_path(rel_path)
    if not folder.is_dir():
        raise FileNotFoundError(f'找不到目錄：{rel_path}')
    clean_stem = Path(str(stem or '')).stem.strip()
    clean_stem = re.sub(r'[\\/:*?"<>|]+', '_', clean_stem).strip('.')
    if not clean_stem:
        raise ValueError('請輸入有效的圖片檔名。')
    dest, png_rel = _validate_media_dest(folder, subfolder, f'{clean_stem}.png', as_ori=as_ori)
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(_decode_media_b64(data_b64))

    is_ori = is_ori_stem(dest.stem)
    converted = False
    webp_rel = png_rel
    if not is_ori:
        webp_rel = str(Path(png_rel).with_suffix('.webp')).replace('\\', '/')
        if convert_webp:
            from tools.media import convert_webp as cw
            cw._convert_single_worker(str(dest), True, 90, cw.MAX_SIZE, cw.RATIO)
            converted = dest.with_suffix('.webp').is_file()

    return _item_state_response(
        _norm_rel(folder),
        png_rel=png_rel,
        webp_rel=webp_rel,
        converted=converted,
        is_ori=is_ori,
    )


def _resolve_existing_media_path(rel_path: str, filename: str) -> tuple[Path, Path, str]:
    """解析並驗證資料夾內既有媒體檔案路徑，防止路徑遍歷並確認檔案存在。"""
    folder = _safe_rel_path(rel_path)
    clean_name = str(filename or '').replace('\\', '/').strip().strip('/')
    if not clean_name or '..' in Path(clean_name).parts:
        raise ValueError('無效的圖片路徑。')
    target = (folder / clean_name).resolve()
    if not target.is_relative_to(folder.resolve()):
        raise ValueError('不允許存取資料夾外部檔案。')
    if not target.is_file():
        raise FileNotFoundError(f'找不到圖片檔案：{clean_name}')
    return folder, target, clean_name


def convert_media_to_webp(rel_path: str, filename: str) -> dict:
    """直接將資料夾內現有圖片透過 convert_webp 單檔轉為 .webp（_ori 原圖受保護不轉檔）。"""
    folder, target, clean_name = _resolve_existing_media_path(rel_path, filename)
    if is_ori_stem(target.stem):
        raise ValueError('含 _ori 的原圖受保護，不可轉檔。')
    ext = target.suffix.lower()
    if ext == '.webp':
        return _item_state_response(_norm_rel(folder), source_rel=clean_name, webp_rel=clean_name, converted=False)
    if ext == '.svg' or ext not in IMAGE_EXTS:
        raise ValueError(f'此格式（{ext or "未知"}）不支援轉為 WebP。')
    from tools.media import convert_webp as cw
    cw._convert_single_worker(str(target), True, 90, cw.MAX_SIZE, cw.RATIO)
    webp_path = target.with_suffix('.webp')
    webp_rel = str(Path(clean_name).with_suffix('.webp')).replace('\\', '/')
    return _item_state_response(
        _norm_rel(folder),
        source_rel=clean_name,
        webp_rel=webp_rel,
        converted=webp_path.is_file(),
    )


def delete_media_file(rel_path: str, filename: str) -> dict:
    folder, target, clean_name = _resolve_existing_media_path(rel_path, filename)
    if target.suffix.lower() not in IMAGE_EXTS:
        raise ValueError('只能刪除圖片檔案。')
    target.unlink()
    return _item_state_response(_norm_rel(folder), deleted=clean_name)



BLOCKS_SCHEMA_PATH = _ctx()[0] / 'tools' / 'config' / 'markdown_blocks.json'


def load_blocks_schema() -> dict:
    """讀取 tools/config/markdown_blocks.json 自訂積木擴充定義。"""
    if not BLOCKS_SCHEMA_PATH.is_file():
        return {'custom_blocks': [], 'custom_inline': [], 'migrations': []}
    try:
        data = read_strict_json(BLOCKS_SCHEMA_PATH, dict, encoding='utf-8-sig')
        return {
            'custom_blocks': list(data.get('custom_blocks') or []),
            'custom_inline': list(data.get('custom_inline') or []),
            'migrations': list(data.get('migrations') or []),
        }
    except ValueError:
        return {'custom_blocks': [], 'custom_inline': [], 'migrations': []}


def _extract_site_lightbox_html() -> str:
    """從主站 index_local.html 直接複用原生 #lightbox-modal 結構，避免重複維護。"""
    idx = _ctx()[0] / 'index_local.html'
    if not idx.is_file():
        return ''
    text = idx.read_text(encoding='utf-8', errors='ignore')
    m = re.search(r'(<div id="lightbox-modal"[\s\S]*?<!-- ={5,}|<div id="lightbox-modal"[\s\S]*?</div>\s*\n\s*<!--)', text)
    if not m:
        return ''
    chunk = m.group(1)
    # Trim trailing comment marker
    chunk = re.sub(r'\s*<!--[\s\S]*$', '', chunk).strip()
    return chunk


def normalize_detail_data(detail: dict | None, *, copy_input: bool = True) -> tuple[dict, list[str]]:
    """正規化單筆 detail.json：固定鍵值順序，並將 tags 中的重複狀態旗標收斂至頂層鍵。"""
    if isinstance(detail, dict):
        src = copy.deepcopy(detail) if copy_input else detail
    else:
        src = {}
    orig_order_mismatch = list(canonicalize_detail(src).keys()) != list(src.keys())
    reasons: list[str] = []
    flag_set = set(site_cfg.METADATA_FLAG_TAGS)
    raw_tags = src.get('tags')
    if isinstance(raw_tags, list):
        kept: list = []
        moved: list[str] = []
        deduped: list[str] = []
        for t in raw_tags:
            if isinstance(t, str) and t.strip().lower() in flag_set:
                fl = t.strip().lower()
                cur_val = src.get(fl)
                if cur_val is None or cur_val is False or cur_val == '':
                    src[fl] = True
                    if fl not in moved:
                        moved.append(fl)
                else:
                    if fl not in deduped:
                        deduped.append(fl)
                continue
            kept.append(t)
        if len(kept) != len(raw_tags):
            src['tags'] = kept
        if moved:
            reasons.append('moved_flags:' + ','.join(moved))
        if deduped:
            reasons.append('deduped_flags:' + ','.join(deduped))
    if orig_order_mismatch:
        reasons.append('key_order')
    return canonicalize_detail(src), reasons


def _iter_project_detail_files() -> list[Path]:
    _, proj_root, _ = _ctx()
    proj_res = proj_root.resolve()
    if not proj_res.is_dir():
        return []
    skip_parts = SKIP_SCAN_DIRS
    out: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(proj_res):
        dirnames[:] = sorted(d for d in dirnames if d not in skip_parts and not d.startswith('.'))
        if 'detail.json' in filenames:
            out.append(Path(dirpath) / 'detail.json')
    return out


def _scan_normalize_candidates() -> tuple[int, list[tuple[Path, str, list[str], str]], list[dict]]:
    """掃描所有 detail.json，回傳 (總掃描數, 待更新候選清單, 解析錯誤清單)。"""
    files = _iter_project_detail_files()
    candidates: list[tuple[Path, str, list[str], str]] = []
    errors: list[dict] = []
    for dp in files:
        rel_norm = _norm_rel(dp.parent)
        try:
            raw_bytes = dp.read_bytes()
            has_bom = raw_bytes.startswith(b'\xef\xbb\xbf')
            raw_text = raw_bytes.decode('utf-8-sig')
            data = json.loads(raw_text)
            if not isinstance(data, dict):
                raise ValueError('detail.json 根節點必須為物件')
        except Exception as exc:
            errors.append({'rel_path': rel_norm, 'error': str(exc)})
            continue
        has_crlf = '\r' in raw_text
        canon, reasons = normalize_detail_data(data, copy_input=False)
        new_text = json.dumps(canon, ensure_ascii=False, indent=2) + '\n'
        if has_bom:
            reasons.append('utf8_bom')
        if has_crlf:
            reasons.append('line_endings')
        if has_bom or raw_text != new_text:
            if not reasons:
                reasons.append('formatting')
            candidates.append((dp, rel_norm, reasons, new_text))
    return len(files), candidates, errors


def preview_normalize_all_details() -> dict:
    """掃描所有 projects/**/detail.json，回傳需要鍵序整理或旗標去重的項目清單（不寫入磁碟）。"""
    scanned, candidates, errors = _scan_normalize_candidates()
    items = [{'rel_path': rel, 'reasons': reasons} for _, rel, reasons, _ in candidates]
    return {
        'ok': True,
        'scanned': scanned,
        'changed_count': len(items),
        'items': items,
        'errors': errors,
    }


def apply_normalize_all_details() -> dict:
    """批次整理所有需更新的 detail.json；寫入前逐筆建立標準 Content Studio 備份快照。"""
    scanned, candidates, errors = _scan_normalize_candidates()
    updated: list[dict] = []
    for dp, rel_norm, reasons, new_text in candidates:
        backup_name = _snapshot_current_item(dp.parent, rel_norm)
        atomic_write(dp, new_text)
        updated.append({'rel_path': rel_norm, 'reasons': reasons, 'backup': backup_name})
    return {
        'ok': True,
        'scanned': scanned,
        'updated_count': len(updated),
        'updated': updated,
        'errors': errors,
        'tree': scan_content_tree(),
    }
