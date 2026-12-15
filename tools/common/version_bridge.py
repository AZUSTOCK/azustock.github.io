"""Unified dynamic bridge for calling AZUSTOCK/azu-workflows shared modules and tools.

Drop this file into any project (e.g. tools/common/azu_bridge.py or tools/common/version_bridge.py).
Discovery order:
  1. AZU_WORKFLOWS_DIR environment variable
  2. ~/.azu_workflows_path marker file (recorded automatically when azu-workflows runs)
  3. Sibling directories ../azu-workflows and ../azu-workflow

Accepts either tools/tool_runtime.py (e.g. CI sparse-checkout of tools/) or
scripts/version_log_studio/version_engine.py. Returns None cleanly when unavailable.
"""
from __future__ import annotations

import importlib.util
import os
from pathlib import Path
import sys
import threading

_BRIDGE_LOCK = threading.Lock()
_ENGINE_MOD = None
_ENGINE_PROBED = False
_ROOT_CACHE: dict[tuple[str, str, str], Path | None] = {}
_MODULE_CACHE: dict[tuple[str, str], object] = {}


def _read_home_workflows_marker(home_dir: Path) -> Path | None:
    """Read persisted azu-workflows directory from ~/.azu_workflows_path if present."""
    try:
        marker = home_dir / ".azu_workflows_path"
        if not marker.is_file():
            return None
        lines = marker.read_text(encoding="utf-8", errors="ignore").strip().splitlines()
        if lines and lines[0].strip():
            return Path(lines[0].strip()).expanduser()
    except OSError:
        pass
    return None


def _is_workflows_root(cand: Path) -> bool:
    return (cand / "tools" / "tool_runtime.py").is_file() or (
        cand / "scripts" / "version_log_studio" / "version_engine.py"
    ).is_file()


def find_azu_workflows_root(repo_root: Path | str | None = None) -> Path | None:
    """Locate azu-workflows via AZU_WORKFLOWS_DIR, ~/.azu_workflows_path, or sibling folders (cached)."""
    env_dir = os.environ.get("AZU_WORKFLOWS_DIR", "").strip()
    try:
        home_dir = Path.home()
    except RuntimeError:
        home_dir = Path("")
    repo_key = str(Path(repo_root).expanduser().resolve()) if repo_root is not None else ""
    cache_key = (env_dir, str(home_dir), repo_key)

    with _BRIDGE_LOCK:
        if cache_key in _ROOT_CACHE:
            cached = _ROOT_CACHE[cache_key]
            if cached is None or _is_workflows_root(cached):
                return cached
            _ROOT_CACHE.pop(cache_key, None)

    candidates: list[Path] = []
    if env_dir:
        candidates.append(Path(env_dir).expanduser())
    if str(home_dir):
        marker_dir = _read_home_workflows_marker(home_dir)
        if marker_dir is not None:
            candidates.append(marker_dir)
    if repo_key:
        parent = Path(repo_key).parent
        candidates.extend([parent / "azu-workflows", parent / "azu-workflow"])

    found: Path | None = None
    seen: set[str] = set()
    for cand in candidates:
        key = str(cand)
        if key in seen:
            continue
        seen.add(key)
        if _is_workflows_root(cand):
            found = cand.resolve()
            break

    with _BRIDGE_LOCK:
        _ROOT_CACHE[cache_key] = found
    return found


def _load_isolated_module(file_path: Path, isolated_name: str, *, fallback_sys_path: Path | None = None):
    """Load an external Python file via spec_from_file_location without polluting sys.path permanently."""
    if not file_path.is_file():
        return None
    spec = importlib.util.spec_from_file_location(isolated_name, file_path)
    if spec is None or spec.loader is None:
        return None

    def _exec(use_fallback_path: bool):
        added = False
        extra = str(fallback_sys_path) if (use_fallback_path and fallback_sys_path is not None) else ""
        if extra and extra not in sys.path:
            sys.path.append(extra)
            added = True
        mod = importlib.util.module_from_spec(spec)
        prev = sys.modules.get(isolated_name)
        sys.modules[isolated_name] = mod
        try:
            spec.loader.exec_module(mod)
            return mod
        except Exception:
            if prev is None:
                sys.modules.pop(isolated_name, None)
            else:
                sys.modules[isolated_name] = prev
            raise
        finally:
            if added and extra in sys.path:
                sys.path.remove(extra)

    try:
        return _exec(use_fallback_path=False)
    except ImportError:
        if fallback_sys_path is None:
            return None
        try:
            return _exec(use_fallback_path=True)
        except Exception:
            return None
    except Exception:
        return None


def clear_bridge_cache() -> None:
    """Reset cached root paths, modules, and version engine handles."""
    global _ENGINE_MOD, _ENGINE_PROBED
    with _BRIDGE_LOCK:
        _ROOT_CACHE.clear()
        _MODULE_CACHE.clear()
        if _ENGINE_MOD is not None and hasattr(_ENGINE_MOD, "clear_version_cache"):
            _ENGINE_MOD.clear_version_cache()
        _ENGINE_MOD = None
        _ENGINE_PROBED = False


def load_azu_module(module_name: str, *, repo_root: Path | str | None = None, subdir: str = "tools"):
    """Load azu-workflows/<subdir>/<module_name>.py (thread-safe, cached); returns None if absent."""
    wf_root = find_azu_workflows_root(repo_root)
    if wf_root is None:
        return None
    clean_name = module_name[:-3] if module_name.endswith(".py") else module_name
    cache_key = (str(wf_root), f"{subdir}/{clean_name}")
    with _BRIDGE_LOCK:
        if cache_key in _MODULE_CACHE:
            return _MODULE_CACHE[cache_key]
        target = wf_root / subdir / f"{clean_name}.py"
        mod = _load_isolated_module(
            target,
            f"_azu_wf_{subdir.replace('/', '_')}_{clean_name}",
            fallback_sys_path=wf_root / subdir,
        )
        if mod is not None:
            _MODULE_CACHE[cache_key] = mod
        return mod


def resolve_azu_asset(
    rel_path: str,
    *,
    repo_root: Path | str | None = None,
    subdir: str = "tools",
    fallback: Path | str | None = None,
) -> Path | None:
    """Resolve a shared asset file (e.g. diff_ui.js, markdown.js, shared_ui.js)
    from azu-workflows first, falling back to a local copy when unavailable."""
    wf_root = find_azu_workflows_root(repo_root)
    if wf_root is not None:
        cand = (wf_root / subdir / rel_path) if subdir else (wf_root / rel_path)
        if cand.is_file():
            return cand
    if fallback is not None:
        fb = Path(fallback)
        if fb.is_file():
            return fb
    return None


def bind_azu_module(
    module_name: str,
    target_globals: dict,
    *,
    repo_root: Path | str | None = None,
    subdir: str = "tools",
    fallback_module=None,
    fallback_loader=None,
    required: tuple[str, ...] = (),
) -> bool:
    """Re-export symbols from azu-workflows/<subdir>/<module_name>.py into target_globals.
    Falls back to fallback_module or lazy fallback_loader() when azu-workflows is unavailable
    or missing required symbols. Returns True if bridged."""
    mod = load_azu_module(module_name, repo_root=repo_root, subdir=subdir)
    if mod is not None and required and any(not hasattr(mod, attr) for attr in required):
        mod = None
    bridged = mod is not None
    if bridged:
        src = mod
    elif fallback_module is not None:
        src = fallback_module
    elif callable(fallback_loader):
        src = fallback_loader()
    else:
        src = None
    if src is None:
        return False
    skip = {
        "__name__", "__doc__", "__package__", "__loader__",
        "__spec__", "__file__", "__cached__", "__builtins__",
    }
    for key, val in vars(src).items():
        if key not in skip:
            target_globals[key] = val
    if hasattr(src, "__all__"):
        target_globals["__all__"] = list(src.__all__)
    target_globals["_AZU_BRIDGED"] = bridged
    target_globals["_AZU_SOURCE_FILE"] = getattr(src, "__file__", "")
    return bridged


def load_azu_tool(repo_root: Path | str, module_name: str):
    """Load azu-workflows/tools/<module_name>.py with cached root & isolated module loading."""
    return load_azu_module(module_name, repo_root=repo_root, subdir="tools")


def _get_engine_module(repo_root: Path | str):
    global _ENGINE_MOD, _ENGINE_PROBED
    with _BRIDGE_LOCK:
        if _ENGINE_PROBED:
            return _ENGINE_MOD
    wf_root = find_azu_workflows_root(repo_root)
    with _BRIDGE_LOCK:
        if _ENGINE_PROBED:
            return _ENGINE_MOD
        _ENGINE_PROBED = True
        if wf_root is None:
            return None
        engine_file = wf_root / "scripts" / "version_log_studio" / "version_engine.py"
        _ENGINE_MOD = _load_isolated_module(
            engine_file,
            "_azu_wf_version_engine",
            fallback_sys_path=wf_root,
        )
        return _ENGINE_MOD


def resolve_via_azu_workflows(repo_root: Path | str, item_id: str) -> dict | None:
    """Resolve a tracked item's version via azu-workflows version_engine, or None when unavailable."""
    mod = _get_engine_module(repo_root)
    if mod is None:
        return None
    try:
        contract = mod.resolve_project_versions(Path(repo_root), use_cache=True)
        rec = (contract.get("items") or {}).get(item_id)
        if isinstance(rec, dict) and rec.get("version"):
            return {
                "version": rec["version"],
                "site_version": rec.get("site_version") or contract.get("site_version") or "",
                "latest_tag": rec.get("latest_tag") or contract.get("latest_tag") or "",
                "status": rec.get("status") or "fallback",
            }
    except Exception:
        return None
    return None


def sync_snapshot_via_azu_workflows(repo_root: Path | str, *, target_version: str = ""):
    """Sync tools/tool_versions.json via azu-workflows version_engine, or None when unavailable."""
    mod = _get_engine_module(repo_root)
    if mod is None or not hasattr(mod, "sync_version_snapshot_for_build"):
        return None
    try:
        return mod.sync_version_snapshot_for_build(Path(repo_root), target_version=target_version)
    except Exception:
        return None


def run_azu_tool(
    repo_root: Path | str,
    module_name: str,
    *,
    argv=None,
    default_root: Path | str | None = None,
    value_flags: set[str] | None = None,
) -> int:
    """Delegate a local tool CLI/GUI execution to azu-workflows/tools/<module_name>.py."""
    mod = load_azu_tool(repo_root, module_name)
    if mod is None or not hasattr(mod, "main"):
        print(
            f"[ERROR] Could not find azu-workflows/tools/{module_name}.py. Set AZU_WORKFLOWS_DIR or place azu-workflows in a sibling directory.",
            file=sys.stderr,
        )
        return 2
    raw_args = list(sys.argv[1:] if argv is None else argv)
    if default_root is not None:
        vflags = value_flags if value_flags is not None else {"--port", "--root"}
        has_pos = False
        skip_next = False
        for a in raw_args:
            if skip_next:
                skip_next = False
                continue
            if a in vflags:
                skip_next = True
                continue
            if not a.startswith("-"):
                has_pos = True
                break
        if not has_pos and not any(a == "--root" or a.startswith("--root=") for a in raw_args):
            raw_args = ["--root", str(default_root), *raw_args]
    return int(mod.main(raw_args) or 0)


# Backward-compatible canonical aliases (shared by azustock tools/common/version_bridge.py)
load_azu_workflows_tool = load_azu_tool
run_azu_workflows_tool = run_azu_tool
