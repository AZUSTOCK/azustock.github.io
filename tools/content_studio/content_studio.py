"""Azustock Content Studio — 文章與專案視覺化管理、縮圖挑選、Key/Tag 整合與真實樣式預覽。"""
from __future__ import annotations

import argparse
import base64
import json
import mimetypes
import os
import re
import secrets
import subprocess
import sys
from datetime import datetime, timezone
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlsplit

from tools.common.backup_store import build_unified_diff
from tools.common.build_cache import atomic_write
from tools.common.cout import cout
from tools.common.json_utils import read_strict_json
from tools.common.paths import PROJECTS_DIR, ROOT_DIR
from tools.common.web_server import LocalToolHandler, build_local_csp, read_site_version, serve_local_http
from tools.config import site_config as site_cfg

HERE = Path(__file__).resolve().parent
HTML_PATH = HERE / 'content_studio.html'
BACKUP_DIR = HERE / 'backups'
MAX_BACKUPS = 30

IMAGE_EXTS = {'.webp', '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.svg'}
FALLBACK_RASTER_EXTS = ('.png', '.jpg', '.jpeg', '.gif', '.bmp')
RE_FOLDER_META = re.compile(r'^(-?\d+)_+(.*)$')


# ---- 統一輔助函式（路徑、媒體 fallback、排序與節點建構） ----

def parse_folder_meta(name: str) -> tuple[int, str]:
    m = RE_FOLDER_META.match(name)
    return (int(m.group(1)), m.group(2)) if m else (999, name)


def _norm_rel(path: Path) -> str:
    return path.resolve().relative_to(ROOT_DIR.resolve()).as_posix()


def _safe_rel_path(raw_rel: str) -> Path:
    clean = str(raw_rel or '').replace('\\', '/').strip().strip('/')
    if not clean or '..' in Path(clean).parts:
        raise ValueError('無效的專案路徑。')
    target = (ROOT_DIR / clean).resolve()
    proj_root = PROJECTS_DIR.resolve()
    if target != proj_root and not target.is_relative_to(proj_root):
        raise ValueError('只能存取 projects/ 目錄內的內容。')
    return target


def _resolve_media_with_fallback(candidate: Path) -> tuple[Path | None, bool]:
    """解析媒體檔案路徑；若為缺少的 .webp，自動回退同名點陣圖（回傳 (檔案路徑, 是否為待轉檔 fallback)）。"""
    root_res = ROOT_DIR.resolve()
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

    has_api_thumb = bool(api_thumb_rel and (ROOT_DIR / api_thumb_rel).is_file())
    candidate = (
        ROOT_DIR / raw_cover.lstrip('./')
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
    return read_site_version(ROOT_DIR)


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
        is_ori = '_ori' in stem.lower()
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
    css_file = ROOT_DIR / 'style.css'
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

    if PROJECTS_DIR.is_dir():
        for cat_dir in sorted(PROJECTS_DIR.iterdir()):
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
                if p_key := _extract_key(p_detail):
                    known_keys.add(p_key)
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
                        if a_key := _extract_key(a_detail):
                            known_keys.add(a_key)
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
        'known_keys': sorted(known_keys),
        'sensitive_templates': sensitive_templates,
        'tag_expire_days': site_cfg.TAG_EXPIRE_DAYS,
        'themes': list(themes.keys()),
        'site_version': _read_site_version(),
        'group_colors': group_colors,
    }


def _backup_slug(rel_path: str) -> str:
    return re.sub(r'[^A-Za-z0-9_-]+', '_', rel_path.strip('/'))[:80]


def list_item_backups(rel_path: str) -> list[dict]:
    if not BACKUP_DIR.is_dir():
        return []
    prefix = _backup_slug(rel_path) + '__'
    files = sorted(BACKUP_DIR.glob(f'{prefix}*.json'), key=lambda p: p.stat().st_mtime, reverse=True)
    return [
        {
            'name': p.name,
            'size': p.stat().st_size,
            'modified': datetime.fromtimestamp(p.stat().st_mtime).strftime('%Y-%m-%d %H:%M:%S'),
        }
        for p in files[:MAX_BACKUPS]
    ]


def write_item_backup(rel_path: str, detail_text: str, md_name: str, md_text: str | None) -> str:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime('%Y%m%d_%H%M%S_%f')[:-3]
    prefix = _backup_slug(rel_path) + '__'
    path = BACKUP_DIR / f'{prefix}{stamp}.json'
    payload = {
        'rel_path': rel_path,
        'created_at': datetime.now(timezone.utc).isoformat(),
        'detail_text': detail_text,
        'md_name': md_name,
        'md_text': md_text,
    }
    atomic_write(path, json.dumps(payload, ensure_ascii=False, indent=2) + '\n')
    stale = sorted(BACKUP_DIR.glob(f'{prefix}*.json'), key=lambda p: p.stat().st_mtime, reverse=True)[MAX_BACKUPS:]
    for old in stale:
        old.unlink(missing_ok=True)
    return path.name


def _snapshot_current_item(folder: Path, rel_norm: str) -> str:
    detail_path = folder / 'detail.json'
    md_path = _find_md_file(folder)
    cur_detail = detail_path.read_text(encoding='utf-8-sig') if detail_path.is_file() else '{}\n'
    cur_md = md_path.read_text(encoding='utf-8-sig') if md_path else None
    return write_item_backup(rel_norm, cur_detail, md_path.name if md_path else '', cur_md)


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
    available_groups = {}
    default_group = ''
    if kind == 'article' and 'articles' in parts:
        art_idx = parts.index('articles')
        proj_folder = ROOT_DIR.joinpath(*parts[:art_idx])
        p_det = _read_detail(proj_folder / 'detail.json')
        if isinstance(p_det.get('groups'), dict):
            available_groups = p_det['groups']
            default_group = next((gid for gid, gi in available_groups.items() if isinstance(gi, dict) and gi.get('default')), '')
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
        **_resolve_cover_media(folder, str(detail.get('cover') or ''), allow_auto=('cover' not in detail and kind != 'category')),
    }


def _item_state_response(rel_norm: str, **extra) -> dict:
    return {'ok': True, 'item': load_item(rel_norm), 'tree': scan_content_tree(), **extra}


def compute_item_diff(rel_path: str, new_detail: dict, new_md: str | None) -> dict:
    folder = _safe_rel_path(rel_path)
    rel_norm = _norm_rel(folder)
    detail_path = folder / 'detail.json'
    old_detail = _read_detail(detail_path)
    old_detail_text = detail_path.read_text(encoding='utf-8-sig') if detail_path.is_file() else '{}\n'
    new_detail_text = json.dumps(new_detail, ensure_ascii=False, indent=2) + '\n'

    field_changes = [
        {'field': k, 'before': old_detail.get(k), 'after': new_detail.get(k)}
        for k in sorted(set(old_detail.keys()) | set(new_detail.keys()))
        if old_detail.get(k) != new_detail.get(k)
    ]
    detail_diff = build_unified_diff(old_detail_text, new_detail_text, f'{rel_norm}/detail.json')

    md_path = _find_md_file(folder)
    md_diff, md_changed, md_added, md_removed = '', False, 0, 0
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
        'md_diff': md_diff,
        'md_added': md_added,
        'md_removed': md_removed,
    }


def save_item(rel_path: str, new_detail: dict, new_md: str | None) -> dict:
    if not isinstance(new_detail, dict):
        raise ValueError('detail.json 內容必須為 JSON 物件。')
    folder = _safe_rel_path(rel_path)
    if not folder.is_dir():
        raise FileNotFoundError(f'找不到目錄：{rel_path}')
    rel_norm = _norm_rel(folder)
    backup_name = _snapshot_current_item(folder, rel_norm)

    atomic_write(folder / 'detail.json', json.dumps(new_detail, ensure_ascii=False, indent=2) + '\n')
    md_path = _find_md_file(folder)
    if new_md is not None and md_path is not None:
        atomic_write(md_path, str(new_md).replace('\r\n', '\n'))
    return _item_state_response(rel_norm, backup_name=backup_name)


def restore_item_backup(rel_path: str, backup_name: str) -> dict:
    folder = _safe_rel_path(rel_path)
    rel_norm = _norm_rel(folder)
    clean = Path(str(backup_name or '')).name
    target = (BACKUP_DIR / clean).resolve()
    if not clean or target.parent != BACKUP_DIR.resolve() or not target.is_file():
        raise FileNotFoundError('找不到指定的備份檔案。')
    snap = json.loads(target.read_text(encoding='utf-8'))
    if snap.get('rel_path') != rel_norm:
        raise ValueError('此備份不屬於目前的專案／文章。')

    _snapshot_current_item(folder, rel_norm)
    atomic_write(folder / 'detail.json', snap.get('detail_text') or '{}\n')
    if snap.get('md_name') and snap.get('md_text') is not None:
        atomic_write(folder / snap['md_name'], snap['md_text'])
    return _item_state_response(rel_norm)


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
        base_parent = PROJECTS_DIR.resolve()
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

    # 排序留空時自動排在最後（既有最大序號 + 1），並依慣例加上 {order}_{名稱} 資料夾前綴
    eff_order = _next_sibling_order(base_parent) if order is None else order
    if not RE_FOLDER_META.match(raw_slug):
        try:
            ord_int = int(float(eff_order))
            folder_name = f'{ord_int:02d}_{raw_slug}' if ord_int >= 0 else f'{ord_int}_{raw_slug}'
        except (TypeError, ValueError):
            folder_name = raw_slug
    else:
        folder_name = raw_slug

    target = (base_parent / folder_name).resolve()
    if not target.is_relative_to(PROJECTS_DIR.resolve()):
        raise ValueError('目標路徑超出 projects/ 範圍。')
    if target.exists():
        raise FileExistsError(f'目錄已存在：{folder_name}')

    target.mkdir(parents=True, exist_ok=False)
    detail: dict = {'title': title_clean}
    if description.strip():
        detail['description'] = description.strip()
    detail['order'] = int(eff_order) if float(eff_order).is_integer() else float(eff_order)
    if kind_clean == 'article':
        detail['date'] = datetime.now().strftime('%Y-%m-%d')
        if str(group or '').strip():
            detail['group'] = str(group).strip()

    atomic_write(target / 'detail.json', json.dumps(detail, ensure_ascii=False, indent=2) + '\n')
    if kind_clean == 'project':
        (target / 'articles').mkdir(exist_ok=True)
    elif kind_clean == 'article':
        atomic_write(target / 'index.md', f'# {title_clean}\n\n在此撰寫文章內容...\n')

    rel_norm = _norm_rel(target)
    return _item_state_response(rel_norm, rel_path=rel_norm)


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
    if as_ori and '_ori' not in Path(clean_name).stem.lower():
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

    is_ori = '_ori' in dest.stem.lower()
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


def delete_media_file(rel_path: str, filename: str) -> dict:
    folder = _safe_rel_path(rel_path)
    clean_name = str(filename or '').replace('\\', '/').strip().strip('/')
    if not clean_name or '..' in Path(clean_name).parts:
        raise ValueError('無效的圖片路徑。')
    target = (folder / clean_name).resolve()
    if not target.is_relative_to(folder.resolve()) or not target.is_file():
        raise FileNotFoundError(f'找不到圖片：{clean_name}')
    if target.suffix.lower() not in IMAGE_EXTS:
        raise ValueError('只能刪除圖片檔案。')
    target.unlink()
    return _item_state_response(_norm_rel(folder), deleted=clean_name)



BLOCKS_SCHEMA_PATH = ROOT_DIR / 'tools' / 'config' / 'markdown_blocks.json'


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


SITE_JS_MODULES = (
    '01_config.js',
    '02_core_utils.js',
    '03_keys_sensitive.js',
    '04_ui_controls.js',
    '05_media_engines.js',
    '06_markdown_tabs.js',
)


def _extract_site_lightbox_html() -> str:
    """從主站 index_local.html 直接複用原生 #lightbox-modal 結構，避免重複維護。"""
    idx = ROOT_DIR / 'index_local.html'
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


PREVIEW_FRAME_HTML = r"""<!DOCTYPE html>
<html lang="zh-Hant" data-theme="dark">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Preview</title>
<link rel="stylesheet" href="/site-assets/style.css" />
<style>
  html { overflow-x: hidden; scrollbar-width: thin; scrollbar-gutter: stable; }
  body {
    margin: 0 !important; padding: 54px 18px 120px !important; min-height: 100vh;
    overflow-x: hidden !important; scroll-behavior: smooth;
    background: var(--bg-color, #0f141c) !important; background-image: none !important;
  }
  body::before, body::after { display: none !important; content: none !important; }
  *::-webkit-scrollbar { width: 7px; height: 7px; }
  *::-webkit-scrollbar-track { background: transparent; }
  *::-webkit-scrollbar-thumb { background: rgba(148,163,184,0.35); border-radius: 999px; }
  #lightbox-modal:not(.active):not(.show) { display: none !important; }
  #pv-top-strip {
    position: fixed; top: 0; left: 0; right: 0; height: 44px; z-index: 900;
    display: flex; align-items: center; padding: 0 12px;
    background: rgba(15, 20, 28, 0.86); backdrop-filter: blur(8px);
    border-bottom: 1px solid rgba(148, 163, 184, 0.14);
  }
  #toc-mount-point { margin-left: auto; display: flex; align-items: center; justify-content: flex-end; }
  #toc-mount-point .toc-dropdown { right: 0; left: auto; }
  #pv-pwa-pill {
    display: none; font: 700 11px/1 system-ui, sans-serif; padding: 4px 9px; border-radius: 999px;
    background: rgba(56, 189, 248, 0.18); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.45);
  }
  html.is-debug-pwa #pv-pwa-pill { display: inline-flex; align-items: center; gap: 5px; }
  html.is-debug-pwa body { padding-top: 64px !important; }
  html.is-debug-pwa #pv-top-strip { padding-top: 10px; height: 52px; }
  .pv-groups-preview { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; margin: 14px 0; }
  .pv-grp-card {
    padding: 11px 13px; border-radius: 10px; background: var(--card, #161d28);
    border: 1px solid var(--border, #2a3649); border-left: 4px solid var(--accent, #38bdf8);
  }
  .pv-card {
    position: relative; border: 1px solid var(--border, #2a3649); border-radius: 12px; overflow: hidden;
    background: var(--card, #161d28); max-width: 440px; margin: 0 auto 18px;
    transition: opacity .2s, border-color .2s;
  }
  .pv-card-watermark {
    position: absolute; top: -8px; right: 10px; width: 130px; height: 130px;
    opacity: 0.16; z-index: 0; pointer-events: none;
    background-color: var(--accent, #38bdf8);
    -webkit-mask: var(--pv-wm) no-repeat right top / contain;
    mask: var(--pv-wm) no-repeat right top / contain;
    transform: rotate(-10deg);
  }
  .pv-card-body { position: relative; z-index: 1; }
  .pv-card.is-card-locked { border-color: rgba(245, 158, 11, 0.55); }
  .pv-card.is-card-hidden-locked { opacity: 0.45; border-style: dashed; }
  .pv-card-img { width: 100%; height: 190px; object-fit: cover; display: block; background: #121722; }
  .pv-card-body { padding: 12px 14px; }
  .pv-tags { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 6px; }
  .pv-tag { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; color: #fff; }
  .pv-lock-banner {
    display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 700;
    padding: 2px 8px; border-radius: 6px; margin-bottom: 8px;
    background: rgba(245, 158, 11, 0.16); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.45);
  }
  .pv-lock-banner.unlocked {
    background: rgba(16, 185, 129, 0.16); color: #34d399; border-color: rgba(16, 185, 129, 0.45);
  }
  .tab-section-wrapper {
    position: relative; outline: 1px dashed rgba(56, 189, 248, 0.45);
    outline-offset: 6px; border-radius: 8px; margin: 22px 0 16px; padding-top: 14px;
  }
  .tab-section-wrapper::before {
    content: "Tab 內部範圍（結束於 .md-tab-end）";
    position: absolute; top: -10px; right: 10px; z-index: 60;
    font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 4px;
    background: #0f172a; color: #7dd3fc; border: 1px solid rgba(56,189,248,0.55);
    box-shadow: 0 2px 8px rgba(0,0,0,0.45); pointer-events: none;
  }
  .pv-block-anchor { display: block; height: 0; overflow: hidden; margin: 0; padding: 0; }
  body.pv-inspect-on, body.pv-inspect-on * { cursor: crosshair !important; }
  .pv-inspect-hover { outline: 2px dashed #38bdf8 !important; outline-offset: 3px; background: rgba(56,189,248,0.08) !important; }
  .pv-active-flash {
    outline: 2px solid #38bdf8 !important; outline-offset: 4px; border-radius: 6px;
    box-shadow: 0 0 0 6px rgba(56, 189, 248, 0.18); transition: outline-color .4s, box-shadow .4s;
  }
  #pv-hud {
    position: fixed; top: 10px; left: 12px; z-index: 9999;
    padding: 5px 11px; border-radius: 999px; font: 700 11.5px/1.3 system-ui, sans-serif;
    background: rgba(14, 116, 144, 0.92); color: #e0f2fe; border: 1px solid rgba(56, 189, 248, 0.65);
    box-shadow: 0 8px 20px rgba(0,0,0,0.4); opacity: 0; transform: translateY(-6px);
    transition: opacity .2s, transform .2s; pointer-events: none;
  }
  #pv-hud.show { opacity: 1; transform: translateY(0); }
  .pv-err-box {
    padding: 12px 14px; border-radius: 9px; background: rgba(127,29,29,0.28);
    border: 1px solid rgba(239,68,68,0.5); color: #fecaca; font-size: 12.5px;
  }
  .pv-err-box button {
    margin-top: 8px; padding: 5px 10px; border-radius: 6px; border: 1px solid #fca5a5;
    background: rgba(239,68,68,0.25); color: #fff; cursor: pointer; font-weight: 700;
  }
</style>
<script src="https://cdn.jsdelivr.net/npm/marked/marked.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/mermaid/dist/mermaid.min.js"></script>
<script src="/site-assets/js/01_config.js"></script>
<script src="/site-assets/js/02_core_utils.js"></script>
<script src="/site-assets/js/03_keys_sensitive.js"></script>
<script src="/site-assets/js/04_ui_controls.js"></script>
<script src="/site-assets/js/05_media_engines.js"></script>
<script src="/site-assets/js/06_markdown_tabs.js"></script>
<script>
  // 僅覆寫金鑰解鎖判定，使其受 Content Studio 右上角模擬器控制；其餘解析、Mermaid、PDF、燈箱、畫廊、TOC 全面復用主站原生 01~06 模組！
  window._previewKeyMode = 'locked';
  window._previewUnlockedKeys = new Set();
  window._currentRenderPlace = 'content_studio_preview';
  window.isSecretUnlocked = (secretId) => {
    if (!secretId || !String(secretId).trim()) return true;
    if (window._previewKeyMode === 'unlocked') return true;
    if (window._previewKeyMode === 'locked') return false;
    const raw = String(secretId).trim();
    return raw.split('||').some(orGrp =>
      orGrp.split(/[+&]/).every(k => window._previewUnlockedKeys.has(k.trim()))
    );
  };
  window.handleSpaLink = (e) => { if (e && e.preventDefault) e.preventDefault(); return false; };
  window.getSecretRenderState = (secretId) => {
    const isUnlocked = window.isSecretUnlocked(secretId);
    const placeId = window._currentRenderPlace + '_' + secretId;
    return { placeId, statusClass: isUnlocked ? 'is-unlocked already-unlocked' : 'is-locked' };
  };
  window.updateSystemModalUrl = () => {};
  window.getActiveScrollContainer = () => document.scrollingElement || document.documentElement;
  window.executeAnchorScroll = (targetHash) => {
    const id = String(targetHash || '').replace(/^#/, '');
    if (!id) return;
    let el = document.getElementById(id);
    if (!el) {
      try { el = document.getElementById(decodeURIComponent(id)); } catch {}
    }
    if (el) {
      const y = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 20);
      window.scrollTo({ top: y, behavior: 'smooth' });
      el.classList.add('pv-active-flash');
      setTimeout(() => el.classList.remove('pv-active-flash'), 1400);
    }
  };
</script>
</head>
<body>
  <div id="pv-hud"></div>
  <div id="pv-top-strip"><span id="pv-pwa-pill">PWA Standalone · 375px 安全區模擬中</span><div id="toc-mount-point"></div></div>
  <div id="pv-card-mount"></div>
  <div id="pv-article-mount" class="markdown-body"></div>
  __SITE_LIGHTBOX_HTML__
<script>
  let _lastMsg = null;
  let _hudTimer = null;
  let _inspectOn = false;
  let _hoverEl = null;

  fetch('/site-assets/mermaid_styles.txt').then(r => r.ok ? r.text() : '').then(t => {
    window.cachedMermaidStyles = t || '';
    if (_lastMsg) renderPreviewMsg(_lastMsg);
  }).catch(() => {});

  function esc(s) { return window.escapeHtml ? window.escapeHtml(s) : String(s ?? ''); }
  function showHud(text) {
    if (!text) return;
    const el = document.getElementById('pv-hud');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(_hudTimer);
    _hudTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }
  function _resolveSingleUrl(u, relPath) {
    const s = String(u || '').trim();
    if (!s || /^(https?:|data:|#|\/media\/)/i.test(s)) return s;
    const qIdx = s.indexOf('?');
    const base = (qIdx >= 0 ? s.slice(0, qIdx) : s).replace(/^\.\//, '');
    const query = qIdx >= 0 ? s.slice(qIdx) : '';
    if (base.startsWith('projects/') || base.startsWith('assets/')) return '/media/' + encodeURI(base) + query;
    return '/media/' + encodeURI((relPath ? relPath + '/' : '') + base) + query;
  }
  function resolveMediaUrl(raw, relPath) {
    const s = String(raw || '').trim();
    if (!s) return s;
    const parts = s.split('#');
    const head = _resolveSingleUrl(parts[0], relPath);
    if (parts.length === 1) return head;
    const tail = parts.slice(1).map((seg) => {
      if (seg.startsWith('poster=')) return 'poster=' + _resolveSingleUrl(seg.slice(7), relPath);
      if (seg.startsWith('full=')) return 'full=' + _resolveSingleUrl(seg.slice(5), relPath);
      return seg;
    });
    return head + '#' + tail.join('#');
  }
  function rewriteMdMedia(md, relPath) {
    let out = String(md || '');
    out = out.replace(/!\[([^\]]*)\]\(([^)\n]+)\)/g, (m, alt, inner) => {
      const mTitle = inner.match(/^(.*?)(\s+["'][^"']*["'])$/);
      const urlPart = (mTitle ? mTitle[1] : inner).trim();
      const titlePart = mTitle ? mTitle[2] : '';
      return `![${alt}](${resolveMediaUrl(urlPart, relPath)}${titlePart})`;
    });
    out = out.replace(/(<img\b[^>]*\bsrc=["'])([^"']+)(["'])/gi, (m, pre, src, post) => pre + resolveMediaUrl(src, relPath) + post);
    return out;
  }
  function renderCardInline(raw) {
    const text = String(raw ?? '');
    if (!text) return '';
    if (typeof marked !== 'undefined' && typeof marked.parseInline === 'function') {
      try { return marked.parseInline(text); } catch {}
    }
    return typeof window.parseDynamicText === 'function' ? window.parseDynamicText(esc(text)) : esc(text);
  }
  function scrollToBlockAnchor(idx, label) {
    const artMount = document.getElementById('pv-article-mount');
    if (!artMount || typeof idx !== 'number' || idx < 0) return;
    if (label) showHud(label);
    const anchor = artMount.querySelector(`.pv-block-anchor[data-block-idx="${idx}"]`);
    const target = anchor ? (anchor.nextElementSibling || anchor.parentElement) : null;
    if (target) {
      try {
        const y = Math.max(0, target.getBoundingClientRect().top + window.scrollY - 20);
        window.scrollTo({ top: y, behavior: 'smooth' });
      } catch {}
      target.classList.add('pv-active-flash');
      setTimeout(() => target.classList.remove('pv-active-flash'), 1600);
    }
  }
  function scrollToGroupCard(groupId, label) {
    const artMount = document.getElementById('pv-article-mount');
    if (!artMount || !groupId) return;
    if (label) showHud(label);
    const card = Array.from(artMount.querySelectorAll('.pv-grp-card')).find((el) => el.dataset.groupId === groupId);
    if (card) {
      try {
        const y = Math.max(0, card.getBoundingClientRect().top + window.scrollY - 60);
        window.scrollTo({ top: y, behavior: 'smooth' });
      } catch {}
      card.classList.add('pv-active-flash');
      setTimeout(() => card.classList.remove('pv-active-flash'), 1600);
    }
  }
  function findAnchorIdxForNode(node) {
    const artMount = document.getElementById('pv-article-mount');
    if (!artMount || !node || !artMount.contains(node)) return -1;
    let topEl = node;
    while (topEl && topEl.parentElement && topEl.parentElement !== artMount) topEl = topEl.parentElement;
    let cur = topEl;
    while (cur) {
      if (cur.classList && cur.classList.contains('pv-block-anchor') && cur.dataset.blockIdx !== undefined) {
        return Number(cur.dataset.blockIdx);
      }
      cur = cur.previousElementSibling;
    }
    return -1;
  }

  function renderPreviewMsg(msg) {
    _lastMsg = msg;
    const theme = msg.theme || 'dark';
    document.documentElement.dataset.theme = theme;
    window.DEBUG_FORCE_PWA = Boolean(msg.pwaMode);
    window.DEBUG_FORCE_TOUCH = Boolean(msg.pwaMode);
    document.documentElement.classList.toggle('is-debug-pwa', window.DEBUG_FORCE_PWA);
    document.documentElement.classList.toggle('is-touch-device', window.DEBUG_FORCE_PWA);
    window._previewKeyMode = msg.keyMode || 'locked';
    window._previewUnlockedKeys = new Set(msg.unlockedKeys || []);

    const detail = msg.detail || {};
    const relPath = msg.relPath || '';
    const statusTags = msg.statusTags || {};
    const effCover = detail.cover || msg.autoCoverName || '';
    const coverUrl = effCover ? resolveMediaUrl(effCover, relPath) : '';

    const tagsHtml = (Array.isArray(detail.tags) ? detail.tags : []).map(t => {
      const base = String(t).split(':')[0].toUpperCase();
      const cfg = statusTags[base];
      const col = (typeof cfg === 'string' && cfg.startsWith('#')) ? cfg : ((cfg && cfg.color && cfg.color.startsWith('#')) ? cfg.color : '#334155');
      return `<span class="pv-tag" style="background:${col}">${esc(t)}</span>`;
    }).join('');

    const reqKey = String(detail.required_key || detail.key || '').trim();
    const cardUnlocked = !reqKey || window.isSecretUnlocked(reqKey);
    const lockMode = String(detail.lock_mode || 'visible').trim();
    const cardCls = ['pv-card'];
    if (reqKey && !cardUnlocked) {
      cardCls.push('is-card-locked');
      if (lockMode === 'hidden') cardCls.push('is-card-hidden-locked');
    }

    const sens = detail.sensitive;
    let sensLabel = '';
    if (sens && typeof sens === 'object' && !Array.isArray(sens)) {
      const ks = Object.keys(sens).filter(k => sens[k] !== false);
      if (ks.length) sensLabel = '⚠ 敏感: ' + ks.join(', ');
    } else if (Array.isArray(sens) && sens.length) {
      sensLabel = '⚠ 敏感: ' + sens.join(', ');
    } else if (sens) {
      sensLabel = '⚠ 敏感: ' + String(sens);
    }

    const flags = [detail.pinned ? '📌 置頂' : '', detail.hidden ? '🙈 隱藏' : '', sensLabel ? esc(sensLabel) : ''].filter(Boolean).join(' · ');
    const lockBanner = reqKey
      ? (cardUnlocked
          ? `<div class="pv-lock-banner unlocked">🔓 已解鎖金鑰：${esc(reqKey)}</div>`
          : `<div class="pv-lock-banner">🔒 需金鑰解鎖：${esc(reqKey)}（${esc(lockMode)}）</div>`)
      : '';

    const wmRaw = String(detail.watermark_url || '').trim();
    const wmUrl = wmRaw ? resolveMediaUrl(wmRaw, relPath) : '';
    const wmHtml = wmUrl
      ? `<div class="pv-card-watermark" style="--pv-wm:url('${esc(wmUrl)}');" title="watermark_url: ${esc(wmRaw)}"></div>`
      : '';
    const metaHtml = detail.meta
      ? `<div style="font-size:11px;font-weight:700;color:var(--accent,#38bdf8);letter-spacing:.04em;margin-bottom:4px;">${renderCardInline(detail.meta)}</div>`
      : '';
    const cardMount = document.getElementById('pv-card-mount');
    cardMount.innerHTML = `
      <div class="${cardCls.join(' ')}">
        ${wmHtml}
        ${coverUrl ? `<img class="pv-card-img" src="${esc(coverUrl)}" alt="" style="position:relative;z-index:1;" />` : ''}
        <div class="pv-card-body">
          ${lockBanner}
          ${tagsHtml ? `<div class="pv-tags">${tagsHtml}</div>` : ''}
          ${metaHtml}
          <div style="font-size:16px;font-weight:800;margin-bottom:4px;">${renderCardInline(detail.title || msg.folder || '')}</div>
          <div style="font-size:12.5px;opacity:.82;margin-bottom:6px;">${renderCardInline(detail.description || '')}</div>
          ${flags ? `<div style="font-size:11px;opacity:.75;">${flags}</div>` : ''}
        </div>
      </div>`;
    if (typeof window.revealUnlockedSecretNodes === 'function') window.revealUnlockedSecretNodes(cardMount);
    if (typeof window.syncSpoilerLayout === 'function') window.syncSpoilerLayout(cardMount);

    const artMount = document.getElementById('pv-article-mount');
    const mdSource = typeof msg.previewMdText === 'string' ? msg.previewMdText : msg.mdText;
    if (typeof mdSource === 'string') {
      const rewritten = rewriteMdMedia(mdSource, relPath);
      try {
        window._lastMarkdownHeadings = [];
        artMount.innerHTML = (typeof marked !== 'undefined' && marked.parse) ? marked.parse(rewritten) : `<pre>${esc(rewritten)}</pre>`;
        if (typeof window.initArticleGalleries === 'function') window.initArticleGalleries(artMount);
        if (typeof window.initTabSections === 'function') window.initTabSections(artMount);
        if (typeof window.revealUnlockedSecretNodes === 'function') window.revealUnlockedSecretNodes(artMount);
        if (typeof window.syncSpoilerLayout === 'function') window.syncSpoilerLayout(artMount);
        artMount.querySelectorAll('.vertical-wrapper').forEach(el => {
          if (typeof window.applyIndentToVerticalWrapper === 'function') window.applyIndentToVerticalWrapper(el);
        });
        if (typeof window.initMermaidWithTheme === 'function') window.initMermaidWithTheme(theme);
        if (typeof window.renderAllMermaidCharts === 'function') window.renderAllMermaidCharts(artMount);
      } catch (err) {
        artMount.innerHTML = `<div class="pv-err-box"><div>預覽渲染錯誤：${esc(err.message || err)}</div><button type="button" id="pvRetryBtn">重新渲染預覽</button></div>`;
        const rb = document.getElementById('pvRetryBtn');
        if (rb) rb.onclick = () => { if (_lastMsg) renderPreviewMsg(_lastMsg); };
        return;
      }
    } else if (detail.groups && typeof detail.groups === 'object' && Object.keys(detail.groups).length) {
      const grpCards = Object.entries(detail.groups).map(([gid, g]) => {
        const col = (g && g.color) ? g.color : 'var(--accent, #38bdf8)';
        const gCov = (g && g.cover) ? resolveMediaUrl(g.cover, relPath) : '';
        const flags = [g && g.default ? '預設群組' : '', g && g.highlight ? '高光' : ''].filter(Boolean).join(' · ');
        return `<div class="pv-grp-card" data-group-id="${esc(gid)}" style="border-left-color:${esc(col)};">
          ${gCov ? `<img src="${esc(gCov)}" alt="" style="width:100%;height:110px;object-fit:cover;border-radius:6px;margin-bottom:8px;display:block;background:#0f141c;" />` : ''}
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
            <strong style="color:${esc(col)};font-size:14px;">${renderCardInline((g && g.title) || gid)}</strong>
            <code style="font-size:10.5px;opacity:.7;">${esc(gid)}</code>
          </div>
          <div style="font-size:12px;opacity:.82;">${renderCardInline((g && g.description) || '')}</div>
          ${flags ? `<div style="font-size:10.5px;margin-top:6px;opacity:.75;">${esc(flags)}</div>` : ''}
        </div>`;
      }).join('');
      artMount.innerHTML = `<h3 style="margin:6px 0 8px;font-size:13.5px;opacity:.85;">專案群組預覽 (groups)</h3><div class="pv-groups-preview">${grpCards}</div>`;
    } else {
      artMount.innerHTML = '';
    }

    // 直接復用主站原生 04_ui_controls.js 的 renderTocMenu！
    if (typeof window.renderTocMenu === 'function') {
      const tocItems = Array.from(artMount.querySelectorAll('h1, h2, h3, h4')).map((h, hi) => {
        if (!h.id) h.id = 'pv-h-' + hi;
        return { label: h.innerHTML, targetHash: '#' + h.id, className: `toc-${h.tagName.toLowerCase()}` };
      });
      window.renderTocMenu(tocItems, '文章目錄');
    }

    if (typeof msg.restoreScrollY === 'number' && msg.restoreScrollY > 0) {
      requestAnimationFrame(() => { window.scrollTo({ top: msg.restoreScrollY, behavior: 'instant' }); });
      setTimeout(() => { window.scrollTo({ top: msg.restoreScrollY, behavior: 'instant' }); }, 250);
    } else if (typeof msg.activeBlockIdx === 'number' && msg.activeBlockIdx >= 0) {
      scrollToBlockAnchor(msg.activeBlockIdx, msg.activeActionLabel || '');
    } else if (msg.activeActionLabel) {
      showHud(msg.activeActionLabel);
    }
  }

  document.addEventListener('mouseover', (e) => {
    if (!_inspectOn) return;
    const artMount = document.getElementById('pv-article-mount');
    if (!artMount || !artMount.contains(e.target) || e.target === artMount) return;
    const grpCard = e.target.closest('.pv-grp-card[data-group-id]');
    let topEl = grpCard || e.target;
    if (!grpCard) {
      while (topEl.parentElement && topEl.parentElement !== artMount) topEl = topEl.parentElement;
    }
    if (_hoverEl && _hoverEl !== topEl) _hoverEl.classList.remove('pv-inspect-hover');
    _hoverEl = topEl;
    _hoverEl.classList.add('pv-inspect-hover');
  });
  document.addEventListener('click', (e) => {
    if (!_inspectOn) return;
    const grpCard = e.target.closest('.pv-grp-card[data-group-id]');
    if (grpCard) {
      e.preventDefault(); e.stopPropagation();
      window.parent.postMessage({ type: 'select-group', groupId: grpCard.dataset.groupId }, window.location.origin);
      return;
    }
    const idx = findAnchorIdxForNode(e.target);
    if (idx >= 0) {
      e.preventDefault(); e.stopPropagation();
      window.parent.postMessage({ type: 'select-block', blockIdx: idx }, window.location.origin);
    }
  }, true);
  window.addEventListener('message', (ev) => {
    if (ev.origin !== window.location.origin) return;
    const msg = ev.data || {};
    if (msg.type === 'render-preview') renderPreviewMsg(msg);
    else if (msg.type === 'scroll-to-block') scrollToBlockAnchor(Number(msg.blockIdx), msg.label || '');
    else if (msg.type === 'scroll-to-group') scrollToGroupCard(String(msg.groupId || ''), msg.label || '');
    else if (msg.type === 'set-inspect-mode') {
      _inspectOn = Boolean(msg.enabled);
      document.body.classList.toggle('pv-inspect-on', _inspectOn);
      if (!_inspectOn && _hoverEl) { _hoverEl.classList.remove('pv-inspect-hover'); _hoverEl = null; }
      if (_inspectOn) showHud('選取模式：點擊預覽區塊即可跳轉對應積木');
    }
  });
  window.parent.postMessage({ type: 'preview-ready' }, window.location.origin);
</script>
</body>
</html>
"""

def create_handler():
    csrf_token = secrets.token_urlsafe(24)
    csp_header = build_local_csp(allow_local_frame=True)
    pv_csp = (
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: https:; "
        "frame-ancestors 'self' http://127.0.0.1:* http://localhost:*;"
    )

    class ContentStudioHandler(LocalToolHandler):
        def _common_headers(self):
            return {'Content-Security-Policy': csp_header}

        def do_GET(self):
            parsed = urlsplit(self.path)
            path = parsed.path
            qs = parse_qs(parsed.query)

            if path in ('/', '/index.html'):
                html = HTML_PATH.read_text(encoding='utf-8').replace('__CSRF_TOKEN__', csrf_token)
                self._send_html(html.encode('utf-8'), extra_headers=self._common_headers())
                return

            if path == '/preview-frame':
                rendered_pv = PREVIEW_FRAME_HTML.replace('__SITE_LIGHTBOX_HTML__', _extract_site_lightbox_html())
                self._send_bytes(200, 'text/html; charset=utf-8', rendered_pv.encode('utf-8'), extra_headers={'Content-Security-Policy': pv_csp})
                return

            if path.startswith('/site-assets/js/') and Path(path).name in SITE_JS_MODULES:
                js_file = ROOT_DIR / 'src' / 'js' / Path(path).name
                self._send_bytes(200, 'application/javascript; charset=utf-8', js_file.read_bytes() if js_file.is_file() else b'', extra_headers=self._common_headers())
                return

            if path == '/site-assets/style.css':
                css_file = ROOT_DIR / 'style.css'
                self._send_bytes(200, 'text/css; charset=utf-8', css_file.read_bytes() if css_file.is_file() else b'', extra_headers=self._common_headers())
                return

            if path == '/site-assets/mermaid_styles.txt':
                mf = ROOT_DIR / 'config' / 'mermaid_styles.txt'
                self._send_bytes(200, 'text/plain; charset=utf-8', mf.read_bytes() if mf.is_file() else b'', extra_headers=self._common_headers())
                return

            if path.startswith('/media/'):
                rel = unquote(path[len('/media/'):]).lstrip('/')
                target, _ = _resolve_media_with_fallback(ROOT_DIR / rel)
                if target is None:
                    self.send_error(404)
                    return
                ctype = mimetypes.guess_type(target.name)[0] or 'application/octet-stream'
                self._send_bytes(200, ctype, target.read_bytes(), extra_headers=self._common_headers())
                return

            if path == '/api/session':
                if not self._is_local_request():
                    self._send_json(403, {'error': 'Forbidden origin'})
                    return
                self._send_json(200, {'ok': True, 'csrf_token': csrf_token}, extra_headers=self._common_headers())
                return

            if path == '/api/guide':
                gf = ROOT_DIR / 'guide' / 'content_studio_guide.md'
                self._send_json(200, {
                    'ok': True,
                    'version': _read_site_version(),
                    'markdown': gf.read_text(encoding='utf-8') if gf.is_file() else '# 使用說明\n\n尚未建立指南檔案。',
                }, extra_headers=self._common_headers())
                return

            if path == '/api/blocks-schema':
                self._send_json(200, load_blocks_schema(), extra_headers=self._common_headers())
                return

            if path == '/api/tree':
                self._send_json(200, scan_content_tree(), extra_headers=self._common_headers())
                return

            if path == '/api/item':
                try:
                    self._send_json(200, load_item((qs.get('path') or [''])[0]), extra_headers=self._common_headers())
                except Exception as exc:
                    self._send_json(400, {'error': str(exc)}, extra_headers=self._common_headers())
                return

            self._send_json(404, {'error': 'Not Found'}, extra_headers=self._common_headers())

        def do_POST(self):
            if not self._is_local_request():
                self._send_json(403, {'error': 'Forbidden origin'})
                return
            parsed = urlsplit(self.path)
            try:
                body = self._read_json_body(
                    token_header='X-Content-Studio-Token',
                    expected_token=csrf_token,
                    max_bytes=22 * 1024 * 1024,
                    require_content_type=True,
                )
            except PermissionError as exc:
                self._send_json(403, {'error': str(exc)})
                return
            except ValueError as exc:
                self._send_json(400, {'error': str(exc)})
                return

            try:
                if parsed.path == '/api/create':
                    raw_ord = body.get('order')
                    ord_val = None if raw_ord in (None, '') else float(raw_ord)
                    self._send_json(200, create_content_item(
                        body.get('kind', ''),
                        body.get('parent_rel', ''),
                        body.get('folder_slug', ''),
                        body.get('title', ''),
                        order=ord_val,
                        description=str(body.get('description', '')),
                        group=str(body.get('group', '')),
                    ))
                elif parsed.path == '/api/diff':
                    self._send_json(200, compute_item_diff(body.get('rel_path', ''), body.get('detail') or {}, body.get('md_text')))
                elif parsed.path == '/api/save':
                    self._send_json(200, save_item(body.get('rel_path', ''), body.get('detail') or {}, body.get('md_text')))
                elif parsed.path == '/api/restore':
                    self._send_json(200, restore_item_backup(body.get('rel_path', ''), body.get('backup_name', '')))
                elif parsed.path == '/api/media/upload':
                    self._send_json(200, upload_media_file(
                        body.get('rel_path', ''), body.get('filename', ''), body.get('data_b64', ''),
                        as_ori=bool(body.get('as_ori', False)),
                        subfolder=str(body.get('subfolder', '')),
                    ))
                elif parsed.path == '/api/media/process':
                    self._send_json(200, process_media_file(
                        body.get('rel_path', ''),
                        str(body.get('subfolder', '')),
                        str(body.get('stem', '')),
                        str(body.get('data_b64', '')),
                        as_ori=bool(body.get('as_ori', False)),
                        convert_webp=bool(body.get('convert_webp', True)),
                    ))
                elif parsed.path == '/api/media/delete':
                    self._send_json(200, delete_media_file(body.get('rel_path', ''), body.get('filename', '')))
                elif parsed.path == '/api/rebuild':
                    proc = subprocess.run(
                        [sys.executable, '-u', 'generate_projects.py', '--skip-github'],
                        cwd=str(ROOT_DIR), capture_output=True, text=True,
                        encoding='utf-8', errors='replace', timeout=120,
                    )
                    self._send_json(200, {
                        'ok': proc.returncode == 0,
                        'returncode': proc.returncode,
                        'output': (proc.stdout or '') + (('\n' + proc.stderr) if proc.stderr else ''),
                        'tree': scan_content_tree(),
                    })
                else:
                    self._send_json(404, {'error': 'Not Found'})
            except Exception as exc:
                self._send_json(400, {'error': str(exc)})

    return ContentStudioHandler


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description='Azustock Content Studio（文章與專案管理工具）')
    parser.add_argument('--port', type=int, default=8769, help='監聽埠號（預設 8769）')
    parser.add_argument('--no-open', action='store_true', help='啟動後不自動開啟瀏覽器')
    args = parser.parse_args(argv)
    return serve_local_http(
        lambda p: ThreadingHTTPServer(('127.0.0.1', p), create_handler()),
        port=args.port,
        open_browser=not args.no_open,
        banner_fn=lambda srv, url: cout.stage('Content Studio', f'文章與專案管理工具已啟動：{url}', icon_key='rocket'),
        stop_message='Content Studio 已停止。',
    )


if __name__ == '__main__':
    raise SystemExit(main())
