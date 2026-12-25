"""本機管理工具共用的 HTTP Server、安全標頭、SVG 圖示注入與斷線重連心跳基礎設施。"""
from http.server import BaseHTTPRequestHandler
import json
import mimetypes
import os
import re
import subprocess
from pathlib import Path
import secrets
import threading
import time
import webbrowser

from tools.common.cout import cout
from tools.common.json_utils import strict_json
from tools.common.paths import ROOT_DIR

SVGS_JSON_PATH = ROOT_DIR / 'tools' / 'config' / 'svgs.json'


def load_site_svgs() -> dict:
    """從 tools/config/svgs.json 讀取站點統一 SVG 圖示庫（單一真實來源）。"""
    if not SVGS_JSON_PATH.is_file():
        return {}
    try:
        data = json.loads(SVGS_JSON_PATH.read_text(encoding='utf-8-sig'))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}




_RE_SEMVER = re.compile(r'^[A-Za-z]?(?P<maj>\d+)\.(?P<min>\d+)\.(?P<pat>\d+)(?:\.(?P<rev>\d+))?$')
_VER_CACHE_TTL = 60.0
_REPO_META_CACHE: dict[str, tuple[float, dict]] = {}
_TOOL_VER_CACHE: dict[tuple[str, str, tuple[str, ...]], tuple[float, dict]] = {}


def clear_version_cache() -> None:
    _REPO_META_CACHE.clear()
    _TOOL_VER_CACHE.clear()
    try:
        from tools.common.version_bridge import clear_bridge_cache
        clear_bridge_cache()
    except Exception:
        pass


CLI_TASK_WATCH_PATHS: dict[str, tuple[str, ...]] = {
    'site_config': ('tools/config/site_config.py', 'tools/config/site_config.json', 'tools/config/svgs.json'),
    'build': ('generate_projects.py', 'tools/build'),
    'test': ('tools/tests',),
    'prepare': ('tools/deployment',),
    'svg_audit': ('tools/config/svgs.json', '.azuworkflows/hub_config.json'),
    'link_check': ('.azuworkflows/hub_config.json',),
    'site_health': ('tools/deployment', '.azuworkflows/hub_config.json'),
    'pre_release': ('tools/deployment/pre_release_check.py', '.azuworkflows/hub_config.json'),
}

VERSION_SNAPSHOT_REL = 'tools/tool_versions.json'


def _load_version_snapshot(root_dir: Path) -> dict:
    snap_path = root_dir / VERSION_SNAPSHOT_REL
    if not snap_path.is_file():
        return {}
    try:
        data = json.loads(snap_path.read_text(encoding='utf-8-sig'))
        if isinstance(data, dict) and isinstance(data.get('versions'), dict):
            return data
    except (OSError, ValueError):
        pass
    return {}


def _tracked_watch_roots(root: Path) -> list[str]:
    candidates = ('tools', 'guide', 'generate_projects.py', 'azu_project_hub.bat', '.azuworkflows/hub_config.json')
    return [p for p in candidates if (root / p).exists()]


def _get_repo_meta(root: Path) -> dict:
    key = str(root.resolve())
    now = time.monotonic()
    hit = _REPO_META_CACHE.get(key)
    if hit and (now - hit[0]) < _VER_CACHE_TTL:
        return hit[1]
    in_git = _run_git(root, ['rev-parse', '--is-inside-work-tree']) == 'true'
    log_ver = read_latest_log_version(root)
    all_tags = _read_git_semver_tags(root) if in_git else []
    latest_tag = all_tags[0] if all_tags else ''
    dirty_files: list[str] = []
    watch_roots = _tracked_watch_roots(root)
    if in_git and watch_roots:
        st_out = _run_git(root, ['status', '--porcelain', '--', *watch_roots], timeout=10) or ''
        for line in st_out.splitlines():
            parts = line.strip().split(None, 1)
            if len(parts) == 2:
                fp = parts[1].strip().strip('"').replace('\\', '/')
                if ' -> ' in fp:
                    fp = fp.split(' -> ', 1)[1].strip().strip('"')
                dirty_files.append(fp)
    meta = {
        'in_git': in_git,
        'log_ver': log_ver,
        'latest_tag': latest_tag,
        'all_tags_set': set(all_tags),
        'site_ver': log_ver or latest_tag or read_site_version(root) or 'dev',
        'dirty_files': dirty_files,
        'snapshot': _load_version_snapshot(root),
    }
    _REPO_META_CACHE[key] = (now, meta)
    return meta

TOOL_VERSION_WATCH_PATHS: dict[str, tuple[str, ...]] = {
    'hub': ('azu_project_hub.bat', '.azuworkflows/hub_config.json'),
    'content_studio': ('tools/content_studio',),
    'ui_studio': ('tools/ui_studio',),
    'config_editor': (
        'tools/config/site_config_editor.py',
        'tools/config/site_config_editor.html',
        'tools/config/start_config_editor.bat',
    ),
    'tracker': ('tools/tracker',),
}


def _semver_tuple(ver: str) -> tuple[int, int, int, int] | None:
    m = _RE_SEMVER.match(str(ver or '').strip())
    if not m:
        return None
    return (int(m.group('maj')), int(m.group('min')), int(m.group('pat')), int(m.group('rev') or 0))


def _run_git(root_dir: Path, args: list[str], *, timeout: float = 5) -> str | None:
    try:
        r = subprocess.run(
            ['git', '-c', 'core.quotepath=false', *args],
            cwd=str(root_dir),
            capture_output=True,
            text=True,
            encoding='utf-8',
            errors='replace',
            timeout=timeout,
        )
        if r.returncode != 0:
            return None
        return r.stdout.strip()
    except Exception:
        return None


def read_latest_log_version(root_dir: Path | str | None = None) -> str:
    """掃描 logs/ 目錄（優先排除 _archive），回傳語意化最高的日誌版號（如 U1.8.0）。"""
    logs_dir = (Path(root_dir) if root_dir is not None else ROOT_DIR) / 'logs'
    if not logs_dir.is_dir():
        return ''
    candidates: list[tuple[tuple[int, int, int], str]] = []
    archived: list[tuple[tuple[int, int, int], str]] = []
    for p in logs_dir.rglob('*'):
        if not p.is_dir():
            continue
        tup = _semver_tuple(p.name)
        if tup is None:
            continue
        if '_archive' in p.relative_to(logs_dir).parts:
            archived.append((tup, p.name))
        else:
            candidates.append((tup, p.name))
    pool = candidates or archived
    if not pool:
        return ''
    pool.sort(key=lambda item: item[0])
    return pool[-1][1]


def _read_git_semver_tags(root_dir: Path) -> list[str]:
    out = _run_git(root_dir, ['tag', '--list', '--sort=-version:refname'])
    if not out:
        return []
    return [t for line in out.splitlines() if (t := line.strip()) and _semver_tuple(t) is not None]


def _read_latest_git_tag(root_dir: Path) -> str:
    tags = _read_git_semver_tags(root_dir)
    return tags[0] if tags else ''


def read_site_version(root_dir: Path | str | None = None) -> str:
    """依序從 logs/ 最新日誌 → 最新 Git 版本 Tag → version.json 取得主站目前版號。"""
    root = Path(root_dir) if root_dir is not None else ROOT_DIR
    log_ver = read_latest_log_version(root)
    if log_ver:
        return log_ver
    tag_ver = _read_latest_git_tag(root)
    if tag_ver:
        return tag_ver
    vf = root / 'version.json'
    if vf.is_file():
        try:
            data = json.loads(vf.read_text(encoding='utf-8-sig'))
            return str(data.get('version') or '').strip() if isinstance(data, dict) else ''
        except (OSError, ValueError):
            pass
    return ''



def _build_path_commit_map(root_dir: Path, *, rev_range: str = '') -> dict[str, str]:
    """單次 git log 掃描所有檔案的最後提交雜湊，避免逐路徑重複啟動 git 子程序。"""
    watch_roots = _tracked_watch_roots(root_dir)
    cmd = ['log', '--no-renames', '--format=__AZU_C__%H', '--name-only']
    if rev_range:
        cmd.append(rev_range)
    if watch_roots:
        cmd.extend(['--', *watch_roots])
    out = _run_git(root_dir, cmd, timeout=15)
    if not out:
        return {}
    path_to_commit: dict[str, str] = {}
    cur_commit = ''
    for raw in out.splitlines():
        line = raw.strip()
        if not line:
            continue
        if line.startswith('__AZU_C__'):
            cur_commit = line[len('__AZU_C__'):].strip()
        elif cur_commit and line not in path_to_commit:
            path_to_commit[line] = cur_commit
    return path_to_commit


def _lookup_last_commit(meta: dict, root: Path, paths: tuple[str, ...]) -> str:
    if not meta.get('_path_commits_built'):
        meta['path_commits'] = _build_path_commit_map(root)
        meta['_path_commits_built'] = True
    cmap = meta.get('path_commits') or {}
    if cmap:
        norm = [p.rstrip('/') for p in paths]
        # Because git log is reverse-chronological, dict insertion order preserves newest commit first!
        for file_path, commit_hash in cmap.items():
            for np in norm:
                if file_path == np or file_path.startswith(np + '/'):
                    return commit_hash
        return ''
    return ''



def _build_commit_earliest_tag_map(root_dir: Path) -> dict[str, str]:
    """單次 git log 計算每個 commit 所屬的最早 semver Tag，避免逐一呼叫 git tag --contains。"""
    raw = _run_git(root_dir, ['log', 'HEAD', '--tags', '--format=%H%x09%P%x09%D', '--decorate-refs=refs/tags/*'], timeout=15)
    if not raw:
        return {}
    parents_map: dict[str, list[str]] = {}
    tag_to_commit: list[tuple[tuple[int, int, int, int], str, str]] = []
    for line in raw.splitlines():
        parts = line.split('\t')
        if not parts:
            continue
        chash = parts[0].strip()
        if not chash:
            continue
        parents_map[chash] = parts[1].strip().split() if len(parts) > 1 and parts[1].strip() else []
        if len(parts) > 2 and parts[2].strip():
            for dec in parts[2].split(','):
                dec = dec.strip()
                if dec.startswith('tag:'):
                    tname = dec[4:].strip()
                    tup = _semver_tuple(tname)
                    if tup is not None:
                        tag_to_commit.append((tup, tname, chash))
    tag_to_commit.sort(key=lambda x: x[0])
    commit_tag: dict[str, str] = {}
    for _, tname, start_hash in tag_to_commit:
        stack = [start_hash]
        while stack:
            cur = stack.pop()
            if cur in commit_tag:
                continue
            commit_tag[cur] = tname
            for p in parents_map.get(cur) or ():
                if p not in commit_tag:
                    stack.append(p)
    return commit_tag


def _lookup_release_tag(meta: dict, root: Path, commit_hash: str) -> str:
    tcache = meta.setdefault('tags_by_commit', {})
    if not meta.get('_tags_map_built'):
        tcache.update(_build_commit_earliest_tag_map(root))
        meta['_tags_map_built'] = True
    return tcache.get(commit_hash, '')


def get_cached_tool_version(
    tool_id: str,
    root_dir: Path | str | None = None,
    *,
    watch_paths: tuple[str, ...] | list[str] | None = None,
) -> dict | None:
    root = Path(root_dir) if root_dir is not None else ROOT_DIR
    paths = tuple(watch_paths) if watch_paths else tuple(TOOL_VERSION_WATCH_PATHS.get(tool_id, ()))
    ckey = (str(root.resolve()), tool_id, paths)
    hit = _TOOL_VER_CACHE.get(ckey)
    if hit and (time.monotonic() - hit[0]) < _VER_CACHE_TTL:
        return dict(hit[1])
    return None


def resolve_tool_version(
    tool_id: str,
    root_dir: Path | str | None = None,
    *,
    watch_paths: tuple[str, ...] | list[str] | None = None,
    _skip_bridge: bool = False,
) -> dict:
    """方案 B 動態工具版本解析（含 60 秒記憶體快取，避免重複啟動 git 子程序拖慢速度）。"""
    root = Path(root_dir) if root_dir is not None else ROOT_DIR
    paths = tuple(watch_paths) if watch_paths else tuple(TOOL_VERSION_WATCH_PATHS.get(tool_id, ()))
    ckey = (str(root.resolve()), tool_id, paths)
    now = time.monotonic()
    hit = _TOOL_VER_CACHE.get(ckey)
    if hit and (now - hit[0]) < _VER_CACHE_TTL:
        return dict(hit[1])

    if not _skip_bridge:
        try:
            from tools.common.version_bridge import resolve_via_azu_workflows
            bridged = resolve_via_azu_workflows(root, tool_id)
            if bridged:
                _TOOL_VER_CACHE[ckey] = (now, bridged)
                return dict(bridged)
        except Exception:
            pass

    meta = _get_repo_meta(root)
    log_ver = meta['log_ver']
    site_ver = meta['site_ver']
    if not meta['in_git'] or not paths or not meta['latest_tag']:
        snap = meta.get('snapshot')
        if snap is None:
            snap = _load_version_snapshot(root)
            meta['snapshot'] = snap
        snap_versions = snap.get('versions') if isinstance(snap, dict) else None
        if isinstance(snap_versions, dict) and tool_id in snap_versions:
            sv = snap_versions[tool_id]
            ver_str = sv.get('version') if isinstance(sv, dict) else str(sv)
            if ver_str:
                res = {
                    'tool_id': tool_id,
                    'version': ver_str,
                    'site_version': site_ver or str(snap.get('site_version') or ''),
                    'latest_tag': str(snap.get('release_tag') or snap.get('site_version') or ''),
                    'status': 'snapshot',
                }
                _TOOL_VER_CACHE[ckey] = (now, res)
                return dict(res)
        if not meta['in_git'] or not paths:
            res = {
                'tool_id': tool_id,
                'version': site_ver,
                'site_version': site_ver,
                'latest_tag': '',
                'status': 'fallback',
            }
            _TOOL_VER_CACHE[ckey] = (now, res)
            return dict(res)

    latest_tag = meta['latest_tag']
    norm_paths = [p.rstrip('/') for p in paths]
    is_dirty = any(
        df == np or df.startswith(np + '/') or (df.endswith('/') and (np + '/').startswith(df))
        for df in meta['dirty_files']
        for np in norm_paths
    )
    # Fast path: reuse verified historical release tag from existing snapshot when untouched since latest_tag
    if not is_dirty and latest_tag and not meta.get('_path_commits_built'):
        snap = meta.get('snapshot') or {}
        snap_rel_tup = _semver_tuple(str(snap.get('release_tag') or '')) if isinstance(snap, dict) else None
        latest_tup = _semver_tuple(latest_tag)
        if snap_rel_tup and latest_tup and snap_rel_tup >= latest_tup and isinstance(snap.get('versions'), dict):
            if '_since_tag_commits' not in meta:
                meta['_since_tag_commits'] = _build_path_commit_map(root, rev_range=f'{latest_tag}..HEAD')
            since_map = meta['_since_tag_commits']
            touched_since_tag = any(
                fp == np or fp.startswith(np + '/')
                for fp in since_map
                for np in norm_paths
            )
            if not touched_since_tag:
                sv = snap['versions'].get(tool_id)
                ver_str = (sv.get('version') if isinstance(sv, dict) else str(sv or '')).strip()
                sv_tup = _semver_tuple(ver_str)
                if ver_str and ver_str in meta.get('all_tags_set', ()) and sv_tup and sv_tup <= latest_tup:
                    res = {
                        'tool_id': tool_id,
                        'version': ver_str,
                        'site_version': site_ver,
                        'latest_tag': latest_tag,
                        'status': 'released',
                    }
                    _TOOL_VER_CACHE[ckey] = (now, res)
                    return dict(res)
            else:
                is_dirty = True  # Modified in latest_tag..HEAD -> skip full history scan, mark pending_release/dev

    if not is_dirty:
        last_commit = _lookup_last_commit(meta, root, paths)
    else:
        last_commit = ''

    if not is_dirty and last_commit:
        rel_tag = _lookup_release_tag(meta, root, last_commit)
        if rel_tag:
            res = {
                'tool_id': tool_id,
                'version': rel_tag,
                'site_version': site_ver,
                'latest_tag': latest_tag,
                'status': 'released',
            }
            _TOOL_VER_CACHE[ckey] = (now, res)
            return dict(res)

    log_tup = _semver_tuple(log_ver)
    tag_tup = _semver_tuple(latest_tag)
    if log_tup and (tag_tup is None or log_tup > tag_tup):
        res = {
            'tool_id': tool_id,
            'version': f'{log_ver}-dev',
            'site_version': site_ver,
            'latest_tag': latest_tag,
            'status': 'pending_release',
        }
        _TOOL_VER_CACHE[ckey] = (now, res)
        return dict(res)
    base_ver = latest_tag or log_ver or site_ver
    res = {
        'tool_id': tool_id,
        'version': f'{base_ver}+dev',
        'site_version': site_ver,
        'latest_tag': latest_tag,
        'status': 'dev',
    }
    _TOOL_VER_CACHE[ckey] = (now, res)
    return dict(res)


def resolve_all_tool_versions(root_dir: Path | str | None = None) -> dict[str, dict]:
    """一次計算所有已登錄本機工具的動態版本資訊。"""
    return {tid: resolve_tool_version(tid, root_dir) for tid in TOOL_VERSION_WATCH_PATHS}

def write_version_snapshot(root_dir: Path | str | None = None, *, release_tag: str = '', _skip_bridge: bool = False) -> Path:
    """產生 tools/tool_versions.json 靜態版本快照，供 Download ZIP / 淺層 clone 還原各工具獨立版本。

    若指定 release_tag（例如 U1.7.6），所有目前處於 dev / pending_release 的項目會寫入該發版號，
    未修改的舊工具則保留各自最後發版的歷史 Tag。
    """
    root = Path(root_dir).resolve() if root_dir is not None else ROOT_DIR
    rel_tag = str(release_tag or '').strip()
    _REPO_META_CACHE.pop(str(root), None)
    for k in [ck for ck in list(_TOOL_VER_CACHE) if ck[0] == str(root)]:
        _TOOL_VER_CACHE.pop(k, None)

    entries: dict[str, str] = {}

    def _pick_ver(info: dict) -> str:
        st = info.get('status') or ''
        if rel_tag and st in ('dev', 'pending_release', 'fallback'):
            return rel_tag
        return str(info.get('version') or rel_tag or '')

    for tid in sorted(TOOL_VERSION_WATCH_PATHS):
        entries[tid] = _pick_ver(resolve_tool_version(tid, root, _skip_bridge=_skip_bridge))
    for task_id, wpaths in sorted(CLI_TASK_WATCH_PATHS.items()):
        entries[task_id] = _pick_ver(resolve_tool_version(task_id, root, watch_paths=wpaths, _skip_bridge=_skip_bridge))
    guide_dir = root / 'guide'
    if guide_dir.is_dir():
        for p in sorted(guide_dir.iterdir(), key=lambda x: x.name.lower()):
            if p.is_file() and p.suffix.lower() == '.md':
                gid = f'guide:{p.name}'
                entries[gid] = _pick_ver(resolve_tool_version(gid, root, watch_paths=(f'guide/{p.name}',), _skip_bridge=_skip_bridge))

    site_ver = rel_tag or read_site_version(root)
    payload = {
        'schema_version': 1,
        'site_version': site_ver,
        'release_tag': rel_tag or _read_latest_git_tag(root) or site_ver,
        'versions': entries,
    }
    out_path = root / VERSION_SNAPSHOT_REL
    out_path.parent.mkdir(parents=True, exist_ok=True)
    rendered = json.dumps(payload, ensure_ascii=False, indent=2) + '\n'
    if not (out_path.is_file() and out_path.read_text(encoding='utf-8') == rendered):
        out_path.write_text(rendered, encoding='utf-8')
    return out_path


def sync_version_snapshot_for_build(root_dir: Path | str | None = None, *, target_version: str = '') -> tuple[bool, Path | None]:
    """供 generate_projects.py 在本機建置時自動同步版本快照。

    僅當 target_version（來自 logs/）大於目前最新 Git Tag 時，才會以該版號寫入 tools/tool_versions.json，
    確保平時開發中不會誤將未發版異動覆蓋為舊 Tag，且改名 logs/U1.7.6 -> logs/U1.8.0 後重跑建置會自動更新為 U1.8.0。
    """
    root = Path(root_dir).resolve() if root_dir is not None else ROOT_DIR
    try:
        from tools.common.version_bridge import sync_snapshot_via_azu_workflows
        bridged = sync_snapshot_via_azu_workflows(root, target_version=target_version)
        if bridged is not None:
            return bridged
    except Exception:
        pass
    if not _run_git(root, ['rev-parse', '--is-inside-work-tree']):
        return False, None
    ver = str(target_version or read_latest_log_version(root) or '').strip()
    latest_tag = _read_latest_git_tag(root)
    ver_tup = _semver_tuple(ver)
    tag_tup = _semver_tuple(latest_tag)
    if not ver_tup or (tag_tup is not None and ver_tup <= tag_tup):
        return False, None
    out_path = root / VERSION_SNAPSHOT_REL
    before = out_path.read_text(encoding='utf-8') if out_path.is_file() else ''
    written = write_version_snapshot(root, release_tag=ver, _skip_bridge=True)
    after = written.read_text(encoding='utf-8') if written.is_file() else ''
    return (after != before), written



_SHARED_SCRIPT_CACHE: dict[str, tuple[str, float, bytes]] = {}
_SHARED_THEME_CACHE = {'mtime': None, 'src': ''}

_SHARED_UI_OPTS_SNIPPET = (
    '<script data-azu-shared="shared-ui-opts">'
    'window.AZU_SHARED_UI_OPTS=Object.assign({'
    'heartbeat:false,i18nDom:false,autoHeaderBtns:false,autoHydrateSvgs:false,guideModal:false,hubIframeBridge:false,themeInit:false,'
    'labels:{confirm:"確定",cancel:"取消",input:"請輸入",notice:"提示",'
    'expandTextarea:"展開文字區塊",collapseTextarea:"收合文字區塊",copied:"已複製",copyFailed:"請反白路徑複製"},'
    'textareaWrapClass:"cs-md-hl-wrap",skipTextarea:function(ta){return Boolean((ta.closest&&ta.closest("#visualBlocksMount"))||(ta.id==="f_md"&&!ta.classList.contains("cs-md-hl-ta")));}'
    '},window.AZU_SHARED_UI_OPTS||{});'
    '</script>'
).encode('utf-8')


def _load_shared_theme_script_src() -> str:
    theme_path = Path(__file__).resolve().parent / 'assets' / 'tool_theme.js'
    try:
        mtime = theme_path.stat().st_mtime
        if _SHARED_THEME_CACHE['mtime'] == mtime and _SHARED_THEME_CACHE['src']:
            return _SHARED_THEME_CACHE['src']
        src = theme_path.read_text(encoding='utf-8').replace('</script>', r'<\/script>')
        _SHARED_THEME_CACHE['mtime'] = mtime
        _SHARED_THEME_CACHE['src'] = src
        return src
    except OSError:
        return ''


def _build_cached_script_tag(tag_name: str, path: Path | None, *, prefix: bytes = b'') -> bytes:
    """讀取 JS 檔案並依 (path, mtime) 快取為內聯 <script data-azu-shared=...> 位元組。"""
    if path is None:
        return b''
    try:
        mtime = path.stat().st_mtime
        cached = _SHARED_SCRIPT_CACHE.get(tag_name)
        if cached and cached[0] == str(path) and cached[1] == mtime:
            return cached[2]
        js_src = path.read_text(encoding='utf-8').replace('</script>', r'<\/script>')
        script = prefix + f'<script data-azu-shared="{tag_name}">{js_src}</script>'.encode('utf-8')
        _SHARED_SCRIPT_CACHE[tag_name] = (str(path), mtime, script)
        return script
    except OSError:
        return b''


def _build_cached_style_tag(tag_name: str, path: Path | None) -> bytes:
    """讀取 CSS 檔案並依 (path, mtime) 快取為內聯 <style data-azu-shared=...> 位元組。"""
    if path is None:
        return b''
    cache_key = f'style:{tag_name}'
    try:
        mtime = path.stat().st_mtime
        cached = _SHARED_SCRIPT_CACHE.get(cache_key)
        if cached and cached[0] == str(path) and cached[1] == mtime:
            return cached[2]
        css_src = path.read_text(encoding='utf-8').replace('</style>', r'<\/style>')
        tag = f'<style data-azu-shared="{tag_name}">{css_src}</style>'.encode('utf-8')
        _SHARED_SCRIPT_CACHE[cache_key] = (str(path), mtime, tag)
        return tag
    except OSError:
        return b''


_UNIFIED_TOPBAR_FALLBACK_CSS = (
    '\n@layer azu.components {'
    '.azu-unified-topbar{position:sticky;top:0;z-index:var(--z-topbar,30);flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 14px;min-height:44px;flex-wrap:nowrap;background:var(--panel);border-bottom:1px solid var(--border);}'
    '.azu-tb-zone{display:flex;align-items:center;gap:8px;min-width:0;}'
    '.azu-tb-left{flex:0 1 auto;overflow:hidden;}'
    '.azu-tb-mid{flex:1 1 auto;justify-content:center;overflow:hidden;}'
    '.azu-tb-right{flex:0 0 auto;justify-content:flex-end;gap:6px;flex-wrap:nowrap;}'
    '.azu-tb-back{display:inline-flex;align-items:center;gap:4px;flex-shrink:0;white-space:nowrap;}'
    '.azu-tb-divider{display:inline-block;width:1px;height:18px;background:var(--border);flex-shrink:0;margin:0 2px;}'
    '.azu-tb-brand{margin:0;display:inline-flex;align-items:baseline;gap:6px;font-size:14.5px;font-weight:700;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--text);}'
    '.azu-tb-brand-sub{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--accent);opacity:.9;flex-shrink:0;}'
    '.azu-tb-status{flex-shrink:0;white-space:nowrap;}'
    '.azu-tb-path{display:inline-block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px;font-family:var(--font-mono,ui-monospace,Consolas,monospace);color:var(--muted);}'
    '.azu-tb-icon-btn{display:inline-flex;align-items:center;justify-content:center;min-width:28px;height:28px;padding:0 7px;flex-shrink:0;}'
    '.azu-tb-save-group{display:inline-flex;align-items:center;gap:6px;padding-left:6px;margin-left:2px;border-left:1px solid var(--border);flex-shrink:0;}'
    'body.azu-embedded .azu-unified-topbar{padding:5px 12px;min-height:38px;gap:8px;}'
    'body.azu-embedded .azu-tb-back,body.azu-embedded .azu-tb-back+.azu-tb-divider{display:none;}'
    '@media (max-width:960px){.azu-tb-mid,.azu-tb-back-txt,.azu-tb-brand-sub{display:none;}}'
    '}'
)


def _build_shared_base_css_bytes() -> bytes:
    """優先即時讀取鄰近 azu-workflows 的 base_ui.css，找不到或版本過舊時自動補齊相容樣式並支援本地備份。"""
    local_css = Path(__file__).resolve().parent / 'assets' / 'base_ui.css'
    resolved = _resolve_shared_asset('base_ui.css', local_css)
    if resolved is None:
        return b''
    # 若解析到的外部 base_ui.css 缺少新版語意 Token（如 --code-bg / --accent-soft），優先回退本地完整版
    if resolved != local_css and local_css.is_file():
        try:
            head_txt = resolved.read_text(encoding='utf-8')
            if '--code-bg' not in head_txt or '--accent-soft' not in head_txt:
                resolved = local_css
        except OSError:
            resolved = local_css
    tag = _build_cached_style_tag('base-ui', resolved)
    if tag and b'.azu-unified-topbar' not in tag:
        tag = tag.replace(b'</style>', _UNIFIED_TOPBAR_FALLBACK_CSS.encode('utf-8') + b'</style>', 1)
    return tag


def _build_shared_ui_script_bytes() -> bytes:
    """優先即時讀取鄰近 azu-workflows 的 shared_ui.js（含拆分之 widgets/layout 模組），找不到時回退至本地備份。"""
    local_ui = Path(__file__).resolve().parent / 'assets' / 'shared_ui.js'
    resolved = _resolve_shared_asset('shared_ui.js', local_ui)
    if resolved is None:
        return b''
    parts = [resolved]
    for extra_name in ('shared_ui_widgets.js', 'shared_ui_layout.js'):
        cand = resolved.parent / extra_name
        if cand.is_file():
            parts.append(cand)
    if len(parts) == 1:
        return _build_cached_script_tag('shared-ui', resolved, prefix=_SHARED_UI_OPTS_SNIPPET)
    try:
        sig_key = '|'.join(str(p) for p in parts)
        sig_mtime = sum(p.stat().st_mtime for p in parts)
        cached = _SHARED_SCRIPT_CACHE.get('shared-ui')
        if cached and cached[0] == sig_key and cached[1] == sig_mtime:
            return cached[2]
        merged = '\n'.join(
            p.read_text(encoding='utf-8').replace('</script>', r'<\/script>')
            for p in parts
        )
        script = _SHARED_UI_OPTS_SNIPPET + f'<script data-azu-shared="shared-ui">{merged}</script>'.encode('utf-8')
        _SHARED_SCRIPT_CACHE['shared-ui'] = (sig_key, sig_mtime, script)
        return script
    except OSError:
        return _build_cached_script_tag('shared-ui', resolved, prefix=_SHARED_UI_OPTS_SNIPPET)


def _build_shared_core_script_bytes() -> bytes:
    core_path = Path(__file__).resolve().parent / 'assets' / 'tool_core.js'
    return _build_cached_script_tag('core', core_path)


def list_guide_docs(root_dir: Path | str | None = None, *, include_versions: bool = True) -> list[dict]:
    root = Path(root_dir).resolve() if root_dir else ROOT_DIR
    guide_dir = root / 'guide'
    if not guide_dir.is_dir():
        return []
    items = []
    files = sorted(
        (p for p in guide_dir.iterdir() if p.is_file() and p.suffix.lower() == '.md'),
        key=lambda p: (0 if p.name.upper() == 'README.MD' else 1, p.name.lower()),
    )
    for p in files:
        try:
            raw = p.read_text(encoding='utf-8')
        except OSError:
            continue
        title = p.stem
        summary = ''
        for line in raw.splitlines():
            s = line.strip()
            if not s:
                continue
            if s.startswith('# ') and title == p.stem:
                title = s[2:].strip()
                continue
            if not s.startswith('#') and not s.startswith('|') and not s.startswith('>') and not s.startswith('```'):
                summary = re.sub(r'[*`]', '', s)[:90]
                break
        items.append({
            'file': p.name,
            'title': title,
            'summary': summary or f'檢視 guide/{p.name}',
            'version_info': (resolve_tool_version(f'guide:{p.name}', root, watch_paths=(f'guide/{p.name}',)) if include_versions else get_cached_tool_version(f'guide:{p.name}', root, watch_paths=(f'guide/{p.name}',))),
        })
    return items


def read_guide_doc(root_dir: Path | str | None, filename: str) -> dict:
    root = Path(root_dir).resolve() if root_dir else ROOT_DIR
    clean = str(filename or '').strip()
    if not clean or '/' in clean or '\\' in clean or '..' in clean or not clean.lower().endswith('.md'):
        raise ValueError('無效的指南檔案名稱。')
    guide_dir = (root / 'guide').resolve()
    target = (guide_dir / clean).resolve()
    try:
        target.relative_to(guide_dir)
    except ValueError as exc:
        raise ValueError('只能讀取 guide/ 目錄內的文件。') from exc
    if not target.is_file():
        raise FileNotFoundError(f'找不到指南檔案：guide/{clean}')
    raw = target.read_text(encoding='utf-8')
    title = target.stem
    for line in raw.splitlines():
        s = line.strip()
        if s.startswith('# '):
            title = s[2:].strip()
            break
    return {
        'file': target.name,
        'title': title,
        'markdown': raw,
        'version_info': resolve_tool_version(f'guide:{target.name}', root, watch_paths=(f'guide/{target.name}',)),
    }


def _resolve_shared_asset(rel_name: str, fallback: Path) -> Path | None:
    try:
        from tools.common.version_bridge import resolve_azu_asset
        repo_root = Path(__file__).resolve().parents[2]
        resolved = resolve_azu_asset(rel_name, repo_root=repo_root, fallback=fallback)
        if resolved is not None:
            return resolved
    except Exception:
        pass
    return fallback if fallback.is_file() else None


def _build_shared_md_script_bytes() -> bytes:
    local_md = Path(__file__).resolve().parent / 'assets' / 'markdown.js'
    return _build_cached_script_tag('markdown', _resolve_shared_asset('markdown.js', local_md))


def _build_shared_diff_script_bytes() -> bytes:
    """回傳內聯的共用 Diff／Git 風格審查與視覺預覽模組（diff_ui.js）。"""
    local_diff = Path(__file__).resolve().parent / 'diff_ui.js'
    return _build_cached_script_tag('diff-ui', _resolve_shared_asset('diff_ui.js', local_diff))


def _build_svgs_script_bytes() -> bytes:
    svgs = load_site_svgs()
    payload = json.dumps(svgs, ensure_ascii=False).replace('</', '<\\/')
    return f'<script>window.AZU_SVGS={payload};</script>'.encode('utf-8')


def build_local_csp(*, allow_local_frame: bool = True, svg_sandbox: bool = False) -> str:
    """建構本機管理工具專用的 Content-Security-Policy。"""
    if svg_sandbox:
        return "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'"
    frame_ancestors = (
        "frame-ancestors 'self' http://127.0.0.1:* http://localhost:*"
        if allow_local_frame
        else "frame-ancestors 'none'"
    )
    return (
        "default-src 'self'; script-src 'self' 'unsafe-inline'; "
        "style-src 'self' 'unsafe-inline'; connect-src 'self'; "
        f"img-src 'self' data:; object-src 'none'; {frame_ancestors}; base-uri 'none'"
    )


class LocalToolHandler(BaseHTTPRequestHandler):
    """本機 Web 工具共用的 RequestHandler 基底類別。"""

    def log_message(self, format, *args):
        pass

    def _send_bytes(
        self,
        code: int,
        content_type: str,
        data: bytes,
        *,
        extra_headers: dict | None = None,
    ):
        if (
            code == 200
            and content_type.startswith('text/html')
            and self.path.split('?', 1)[0] in ('/', '/index.html')
            and b'data-azu-shared="theme"' not in data
        ):
            data = self._inject_version_snippet(data)
        self.send_response(code)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        if extra_headers:
            for key, value in extra_headers.items():
                self.send_header(key, value)
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _send_json(self, code: int, payload, *, extra_headers: dict | None = None):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self._send_bytes(
            code,
            'application/json; charset=utf-8',
            body,
            extra_headers=extra_headers,
        )

    def _serve_static_dir(
        self,
        base_dir: Path,
        rel_path: str,
        *,
        extra_headers: dict | None = None,
    ) -> bool:
        clean = str(rel_path or '').lstrip('/')
        if not clean or '\\' in clean or '..' in clean.split('/'):
            self._send_json(403, {'error': 'Forbidden'}, extra_headers=extra_headers)
            return True
        root_res = Path(base_dir).resolve()
        target = (root_res / clean).resolve()
        try:
            target.relative_to(root_res)
        except ValueError:
            self._send_json(403, {'error': 'Forbidden'}, extra_headers=extra_headers)
            return True
        if not target.is_file():
            self._send_json(404, {'error': f'Not Found: {clean}'}, extra_headers=extra_headers)
            return True
        ctype, _ = mimetypes.guess_type(str(target))
        ctype = ctype or 'application/octet-stream'
        if target.suffix == '.js':
            ctype = 'application/javascript; charset=utf-8'
        elif target.suffix == '.css':
            ctype = 'text/css; charset=utf-8'
        elif ctype.startswith('text/') or ctype in ('application/json', 'image/svg+xml'):
            ctype = f'{ctype}; charset=utf-8'
        self._send_bytes(200, ctype, target.read_bytes(), extra_headers=extra_headers)
        return True

    def _inject_version_snippet(self, html_bytes: bytes) -> bytes:
        if b'data-azu-shared="theme"' in html_bytes:
            return html_bytes
        if b'data-azu-shared="base-ui"' not in html_bytes and b'data-azu-wf-shared="css"' not in html_bytes:
            base_css = _build_shared_base_css_bytes()
            if base_css:
                head_m = re.search(rb'<head\b[^>]*>', html_bytes, flags=re.IGNORECASE)
                if head_m:
                    pos = head_m.end()
                    html_bytes = html_bytes[:pos] + b'\n' + base_css + html_bytes[pos:]
                elif b'</head>' in html_bytes:
                    html_bytes = html_bytes.replace(b'</head>', base_css + b'</head>', 1)
                else:
                    html_bytes = base_css + html_bytes
        tool_id = getattr(self.server, '_azu_tool_id', '')
        root_dir = getattr(self.server, '_azu_root_dir', None) or ROOT_DIR
        ver_prefix = ''
        if tool_id and b'window.AZU_VERSION=' not in html_bytes:
            info = resolve_tool_version(tool_id, root_dir)
            payload = json.dumps(info, ensure_ascii=False).replace('</', r'<\/')
            ver_prefix = f'window.AZU_VERSION={payload};'
        theme_src = _load_shared_theme_script_src()
        snippet = f'<script data-azu-shared="theme">{ver_prefix}\n{theme_src}</script>'.encode('utf-8')
        shared_ui_script = b'' if b'data-azu-shared="shared-ui"' in html_bytes else _build_shared_ui_script_bytes()
        core_script = b'' if b'data-azu-shared="core"' in html_bytes else _build_shared_core_script_bytes()
        md_script = b'' if b'data-azu-shared="markdown"' in html_bytes else _build_shared_md_script_bytes()
        diff_script = b'' if b'data-azu-shared="diff-ui"' in html_bytes else _build_shared_diff_script_bytes()
        bundle = snippet + shared_ui_script + core_script + md_script + diff_script
        if b'</head>' in html_bytes:
            return html_bytes.replace(b'</head>', bundle + b'</head>', 1)
        return bundle + html_bytes

    def _send_html(self, html_bytes: bytes, *, code: int = 200, extra_headers: dict | None = None):
        if b'window.AZU_SVGS=' not in html_bytes:
            svg_script = _build_svgs_script_bytes()
            if b'</head>' in html_bytes:
                html_bytes = html_bytes.replace(b'</head>', svg_script + b'</head>', 1)
            else:
                html_bytes = svg_script + html_bytes
        html_bytes = self._inject_version_snippet(html_bytes)
        if getattr(self.server, '_auto_close_enabled', False) and b'/__azu_heartbeat' not in html_bytes:
            if b'</body>' in html_bytes:
                html_bytes = html_bytes.replace(b'</body>', _HEARTBEAT_SNIPPET + b'</body>', 1)
            else:
                html_bytes = html_bytes + _HEARTBEAT_SNIPPET
        self._send_bytes(
            code,
            'text/html; charset=utf-8',
            html_bytes,
            extra_headers=extra_headers,
        )

    def _is_local_request(self) -> bool:
        port = self.server.server_port
        allowed_hosts = (f'127.0.0.1:{port}', f'localhost:{port}')
        host = self.headers.get('Host', '')
        origin = self.headers.get('Origin')
        if host not in allowed_hosts:
            return False
        if origin and origin not in tuple('http://' + h for h in allowed_hosts):
            return False
        return True

    def _drain_request_body(self, max_drain: int = 64 * 1024) -> None:
        """Drain small unread POST bodies before early 4xx replies to prevent Windows TCP RST (WinError 10053)."""
        try:
            length = int(self.headers.get('Content-Length') or '0')
        except (TypeError, ValueError):
            return
        if 0 < length <= max_drain:
            try:
                self.rfile.read(length)
            except OSError:
                pass

    def _read_json_body(
        self,
        *,
        max_bytes: int = 2 * 1024 * 1024,
        token_header: str | None = None,
        expected_token: str | None = None,
        require_content_type: bool = False,
        require_non_empty: bool = False,
        strict: bool = False,
    ):
        if token_header and expected_token is not None:
            token = self.headers.get(token_header, '')
            if not secrets.compare_digest(token, expected_token):
                self._drain_request_body()
                raise PermissionError('無效的安全性驗證權杖，請重新整理頁面。')
        length = int(self.headers.get('Content-Length') or '0')
        if require_non_empty and length <= 0:
            raise ValueError('請求內容不可為空。')
        if length < 0 or length > max_bytes:
            raise ValueError('請求內容超過大小上限。')
        if require_content_type:
            ctype = self.headers.get('Content-Type', '').split(';')[0].strip()
            if ctype != 'application/json':
                self._drain_request_body()
                raise ValueError('請使用 application/json 請求。')
        raw = self.rfile.read(length).decode('utf-8') if length else '{}'
        return strict_json(raw) if strict else json.loads(raw)


_HEARTBEAT_SNIPPET = (
    '<script>(function(){if(window.top!==window)return;'
    'var fail=0,down=false,bar=null,hideT=null;'
    'function ico(k){var s=(window.AZU_SVGS&&window.AZU_SVGS[k])||"";'
    'return s?"<span style=\\"display:inline-flex;width:15px;height:15px;align-items:center;justify-content:center;flex-shrink:0\\">"+s+"</span>":"";}'
    'function ensureBar(){if(bar)return bar;'
    'bar=document.createElement("div");bar.id="azu-conn-banner";'
    'bar.style.cssText="position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:99999;display:none;align-items:center;gap:8px;padding:8px 14px;border-radius:10px;font:600 12.5px/1.4 system-ui,sans-serif;box-shadow:0 12px 30px rgba(0,0,0,.45);border:1px solid rgba(239,68,68,.55);background:#2a1215;color:#fecaca;max-width:92vw;";'
    'document.body.appendChild(bar);return bar;}'
    'function showDown(){var b=ensureBar();clearTimeout(hideT);'
    'b.style.background="#2a1215";b.style.borderColor="rgba(239,68,68,.6)";b.style.color="#fecaca";b.style.display="flex";'
    'b.innerHTML=ico("errorAlert")+"<span>與本機服務斷線（.bat 已關閉），目前編輯進度仍保留，正在等待重新連線...</span>"'
    '+"<button type=\\"button\\" id=\\"azu-retry-btn\\" style=\\"display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:6px;border:1px solid rgba(254,202,202,.4);background:rgba(239,68,68,.22);color:#fff;cursor:pointer;font:600 11.5px inherit;\\">"+ico("retrySm")+"立即重試</button>";'
    'var btn=document.getElementById("azu-retry-btn");if(btn)btn.onclick=function(){ping(true);};}'
    'function showUp(){var b=ensureBar();'
    'b.style.background="#0d281f";b.style.borderColor="rgba(16,185,129,.6)";b.style.color="#a7f3d0";b.style.display="flex";'
    'b.innerHTML=ico("checkBold14")+"<span>已重新連線至本機服務，原有進度已保留！</span>";'
    'clearTimeout(hideT);hideT=setTimeout(function(){if(bar)bar.style.display="none";},3200);}'
    'function notifyFrames(){'
    'window.dispatchEvent(new CustomEvent("azu:reconnected"));'
    'document.querySelectorAll("iframe").forEach(function(f){try{f.contentWindow&&f.contentWindow.postMessage({type:"azu-reconnected"},"*");}catch(e){}});}'
    'var closing=false,hbTimer=null;'
    'function ping(manual){if(closing)return;'
    'fetch("/__azu_heartbeat",{method:"POST",keepalive:true,cache:"no-store"})'
    '.then(function(r){if(!r.ok)throw new Error("HTTP "+r.status);return r.json();})'
    '.then(function(){fail=0;if(down){down=false;showUp();notifyFrames();}})'
    '.catch(function(){if(closing)return;fail++;if(manual||fail>=2){down=true;showDown();}});}'
    'function sendBye(){if(closing)return;closing=true;if(hbTimer)clearInterval(hbTimer);'
    'try{navigator.sendBeacon("/__azu_bye","{}");}catch(e){}'
    'try{fetch("/__azu_bye",{method:"POST",body:"{}",keepalive:true,cache:"no-store"}).catch(function(){});}catch(e){}}'
    'ping(false);hbTimer=setInterval(function(){ping(false);},3500);'
    'document.addEventListener("visibilitychange",function(){if(!document.hidden&&!closing)ping(false);});'
    'window.addEventListener("pagehide",sendBye);'
    'window.addEventListener("beforeunload",sendBye);'
    '})();</script>'
).encode('utf-8')

def attach_auto_close(server, *, startup_grace: float = 45.0, bye_grace: float = 3.0, idle_timeout: float = 600.0, poll_interval: float = 0.5) -> None:
    """附加瀏覽器心跳偵測：分頁切換時不誤關（長 idle_timeout），僅在實際關閉分頁（pagehide）後優雅結束 .bat。"""
    if os.environ.get('AZU_HUB_MANAGED') == '1':
        server._auto_close_enabled = False
        return
    state = {
        'started_at': time.monotonic(),
        'last_seen': time.monotonic(),
        'connected': False,
        'bye_at': 0.0,
    }
    server._auto_close_enabled = True
    server._auto_close_state = state

    base_cls = server.RequestHandlerClass

    class _AutoCloseHandler(base_cls):
        def _touch_auto_close(self, *, cancel_bye: bool = False):
            now = time.monotonic()
            state['last_seen'] = now
            state['connected'] = True
            if cancel_bye:
                state['bye_at'] = 0.0

        def _send_bytes(self, code: int, content_type: str, body: bytes, *, extra_headers: dict | None = None):
            path_only = self.path.split('?', 1)[0]
            if (
                code == 200
                and content_type.startswith('text/html')
                and path_only in ('/', '/index.html')
                and b'/__azu_heartbeat' not in body
            ):
                if hasattr(self, '_inject_version_snippet'):
                    body = self._inject_version_snippet(body)
                if b'</body>' in body:
                    body = body.replace(b'</body>', _HEARTBEAT_SNIPPET + b'</body>', 1)
                else:
                    body = body + _HEARTBEAT_SNIPPET
            return super()._send_bytes(code, content_type, body, extra_headers=extra_headers)

        def do_GET(self):
            path_only = self.path.split('?', 1)[0]
            # 僅在真正重新載入主頁面（F5）時取消 bye_at，避免背景輪詢 /api/status 誤取消關閉！
            self._touch_auto_close(cancel_bye=(path_only in ('/', '/index.html')))
            return super().do_GET()

        def do_POST(self):
            path_only = self.path.split('?', 1)[0]
            if path_only in ('/__azu_heartbeat', '/__azu_bye'):
                if hasattr(self, '_drain_request_body'):
                    self._drain_request_body()
                if path_only == '/__azu_heartbeat':
                    self._touch_auto_close(cancel_bye=True)
                else:
                    state['bye_at'] = time.monotonic()
                self._send_json(200, {'ok': True})
                return
            self._touch_auto_close(cancel_bye=False)
            return super().do_POST()

    server.RequestHandlerClass = _AutoCloseHandler

    def _watchdog():
        sleep_sec = max(0.01, float(poll_interval))
        while True:
            time.sleep(sleep_sec)
            now = time.monotonic()
            if not state['connected']:
                if now - state['started_at'] > startup_grace:
                    server.shutdown()
                    return
                continue
            idle = now - state['last_seen']
            bye_at = state['bye_at']
            if (bye_at > 0.0 and now - bye_at >= bye_grace) or idle > idle_timeout:
                cout.info('偵測到瀏覽器分頁已關閉，自動結束本機服務...', icon_key='clean')
                server.shutdown()
                return

    threading.Thread(target=_watchdog, daemon=True).start()


def serve_local_http(
    server_factory,
    *,
    port: int = 0,
    fallback_random_port: bool = True,
    open_browser: bool = True,
    banner_fn=None,
    stop_message: str = '',
    tool_id: str = '',
    root_dir: Path | str | None = None,
    url_suffix: str = '',
    on_close=None,
) -> int:
    """啟動本機 HTTP 服務、處理埠號回退、瀏覽器開啟與優雅結束。"""
    try:
        server = server_factory(port)
    except OSError:
        if not port or not fallback_random_port:
            raise
        cout.warn(f'連接埠 {port} 無法使用，改用可用連接埠。')
        server = server_factory(0)

    if tool_id:
        server._azu_tool_id = tool_id
    if root_dir is not None:
        server._azu_root_dir = Path(root_dir)
    url = f'http://127.0.0.1:{server.server_port}/{url_suffix}'
    if banner_fn:
        banner_fn(server, url)
    else:
        cout.success(f'本機服務已啟動：{url}', icon_key='rocket')

    if open_browser and os.environ.get('AZUSTOCK_NO_BROWSER') != '1':
        attach_auto_close(server)
        timer = threading.Timer(0.3, lambda: webbrowser.open(url))
        timer.daemon = True
        timer.start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        if stop_message:
            cout.info(stop_message.strip(), icon_key='clean')
    finally:
        if on_close is not None:
            on_close()
        server.server_close()
    return 0


if __name__ == '__main__':
    import argparse

    _parser = argparse.ArgumentParser(description='Azustock 本機工具版本檢查器')
    _parser.add_argument('--versions', action='store_true', help='列出全站 6 支工具目前的動態版本與狀態')
    _parser.add_argument('--write-snapshot', action='store_true', help='產出 tools/tool_versions.json 版本快照（供 Download ZIP / Release 壓縮包使用）')
    _parser.add_argument('--release-tag', default='', help='搭配 --write-snapshot：將本次異動中的項目預先定版為指定 Tag（如 U1.7.6）')
    _parser.add_argument('--root', type=Path, default=ROOT_DIR, help='網站根目錄')
    _args = _parser.parse_args()
    if _args.write_snapshot:
        _out = write_version_snapshot(_args.root, release_tag=_args.release_tag)
        print(f'已寫入版本快照：{_out}')
    if _args.versions:
        _all = resolve_all_tool_versions(_args.root)
        _site = read_site_version(_args.root)
        print(f'主站最新日誌／版號：{_site}')
        print(f'{"工具 ID":<16} {"工具版本":<16} {"狀態":<16} {"最新 Tag"}')
        print('-' * 64)
        for _tid, _info in _all.items():
            print(f'{_tid:<16} {_info["version"]:<16} {_info["status"]:<16} {_info["latest_tag"] or "-"}')
