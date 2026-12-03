"""主站與 azu-workflows 通用版本引擎的薄橋接層（無 azu-workflows 時自動降級回本機快照／計算）。"""
from __future__ import annotations

import os
import sys
from pathlib import Path

_ENGINE_MOD = None
_ENGINE_PROBED = False


def find_azu_workflows_root(repo_root: Path) -> Path | None:
    """依序從 AZU_WORKFLOWS_DIR、../azu-workflows、../azu-workflow 尋找 azu-workflows 目錄。"""
    candidates = []
    env_dir = os.environ.get('AZU_WORKFLOWS_DIR', '').strip()
    if env_dir:
        candidates.append(Path(env_dir).expanduser())
    parent = repo_root.resolve().parent
    candidates.extend([parent / 'azu-workflows', parent / 'azu-workflow'])
    for cand in candidates:
        if (cand / 'scripts' / 'version_log_studio' / 'version_engine.py').is_file():
            return cand.resolve()
    return None


def _get_engine_module(repo_root: Path):
    global _ENGINE_MOD, _ENGINE_PROBED
    if _ENGINE_PROBED:
        return _ENGINE_MOD
    _ENGINE_PROBED = True
    wf_root = find_azu_workflows_root(repo_root)
    if wf_root is None:
        return None
    wf_str = str(wf_root)
    if wf_str not in sys.path:
        sys.path.insert(0, wf_str)
    try:
        from scripts.version_log_studio import version_engine  # type: ignore
        _ENGINE_MOD = version_engine
    except Exception:
        _ENGINE_MOD = None
    return _ENGINE_MOD


def clear_bridge_cache() -> None:
    if _ENGINE_MOD is not None and hasattr(_ENGINE_MOD, 'clear_version_cache'):
        _ENGINE_MOD.clear_version_cache()


def resolve_via_azu_workflows(repo_root: Path, item_id: str) -> dict | None:
    """若本機存在 azu-workflows 且已追蹤 item_id，回傳標準版號物件；否則回傳 None 由呼叫端降級處理。"""
    mod = _get_engine_module(repo_root)
    if mod is None:
        return None
    try:
        contract = mod.resolve_project_versions(repo_root, use_cache=True)
        rec = (contract.get('items') or {}).get(item_id)
        if isinstance(rec, dict) and rec.get('version'):
            return {
                'version': rec['version'],
                'site_version': rec.get('site_version') or contract.get('site_version') or '',
                'latest_tag': rec.get('latest_tag') or contract.get('latest_tag') or '',
                'status': rec.get('status') or 'fallback',
            }
    except Exception:
        return None
    return None


def sync_snapshot_via_azu_workflows(repo_root: Path, *, target_version: str = '') -> tuple[bool, Path | None] | None:
    """若本機存在 azu-workflows，改由其建置期快照函式同步 tools/tool_versions.json；否則回傳 None。"""
    mod = _get_engine_module(repo_root)
    if mod is None or not hasattr(mod, 'sync_version_snapshot_for_build'):
        return None
    try:
        return mod.sync_version_snapshot_for_build(repo_root, target_version=target_version)
    except Exception:
        return None
