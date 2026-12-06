"""Incremental build cache helpers: content hashing, signatures, file lock, and atomic writes (stdlib only)."""
from __future__ import annotations

import atexit
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import tempfile
import threading
import time

try:
    from . import atomic_io as _atomic_io
except ImportError:
    try:
        import atomic_io as _atomic_io  # type: ignore[no-redef]
    except ImportError:
        _atomic_io = None  # type: ignore[assignment]


def _is_pid_alive(pid: int) -> bool:
    """Return True if a process with the given PID is currently running (Windows / POSIX)."""
    if not isinstance(pid, int) or pid <= 0:
        return False
    if os.name == "nt":
        try:
            import ctypes
            kernel32 = ctypes.windll.kernel32
            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            STILL_ACTIVE = 259
            handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
            if not handle:
                return ctypes.GetLastError() == 5  # ERROR_ACCESS_DENIED => alive
            try:
                exit_code = ctypes.c_ulong(0)
                if kernel32.GetExitCodeProcess(handle, ctypes.byref(exit_code)):
                    return exit_code.value == STILL_ACTIVE
                return True
            finally:
                kernel32.CloseHandle(handle)
        except Exception:
            return False
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False


def _try_clear_stale_lock(p: Path) -> tuple[bool, int | None]:
    """Remove lock file if its recorded PID is no longer alive. Returns (cleared, pid)."""
    raw = ""
    for attempt in range(2):
        try:
            raw = p.read_text(encoding="utf-8").strip()
        except FileNotFoundError:
            return True, None
        except OSError:
            return False, None
        if raw or attempt == 1:
            break
        time.sleep(0.05)
    pid: int | None = None
    try:
        data = json.loads(raw) if raw else {}
        if isinstance(data, dict) and isinstance(data.get("pid"), int):
            pid = data["pid"]
    except (ValueError, TypeError):
        pid = None
    if pid is not None and _is_pid_alive(pid):
        return False, pid
    try:
        p.unlink(missing_ok=True)
        return True, pid
    except OSError:
        return False, pid


@contextmanager
def file_lock(path: Path | str, label: str = "Build"):
    """Exclusive PID lock file context manager with automatic stale-lock recovery."""
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    fd = None
    for attempt in range(2):
        try:
            fd = os.open(p, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            break
        except FileExistsError as exc:
            cleared, holder_pid = _try_clear_stale_lock(p)
            if cleared and attempt == 0:
                continue
            pid_note = f" (PID {holder_pid})" if holder_pid else ""
            raise RuntimeError(f"{label} is already running{pid_note}; remove lock file if stale: {p}") from exc
    assert fd is not None
    identity = os.fstat(fd)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            json.dump({"pid": os.getpid()}, stream)
            stream.flush()
        yield
    finally:
        try:
            cur = p.stat()
            if (cur.st_dev, cur.st_ino) == (identity.st_dev, identity.st_ino):
                p.unlink()
        except FileNotFoundError:
            pass


def stat_key(path: Path | str) -> tuple:
    st = Path(path).stat()
    return (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)


def sha256_file(path: Path | str, chunk_size: int = 1024 * 1024) -> str:
    """Compute raw SHA-256 hex digest of a file without consulting disk cache."""
    h = hashlib.sha256()
    with open(path, "rb") as stream:
        for chunk in iter(lambda: stream.read(chunk_size), b""):
            h.update(chunk)
    return h.hexdigest()


_HASH_CACHE_LOCK = threading.Lock()
_ASSET_HASH_CACHE_PATH: Path | None = None
_ASSET_HASH_CACHE_RESOLVED: Path | None = None
_ASSET_HASH_CACHE: dict | None = None
_ASSET_HASH_DIRTY = False
_ATEXIT_REGISTERED = False


def configure_hash_cache(cache_path: Path | str | None) -> None:
    """Configure optional persistent mtime+size SHA-256 disk cache for file_hash()."""
    global _ASSET_HASH_CACHE_PATH, _ASSET_HASH_CACHE_RESOLVED, _ASSET_HASH_CACHE, _ASSET_HASH_DIRTY
    with _HASH_CACHE_LOCK:
        _ASSET_HASH_CACHE_PATH = Path(cache_path) if cache_path is not None else None
        _ASSET_HASH_CACHE_RESOLVED = None
        _ASSET_HASH_CACHE = None
        _ASSET_HASH_DIRTY = False


def flush_hash_cache() -> None:
    """Persist dirty in-memory file_hash() entries to disk (skipped in GitHub Actions)."""
    global _ASSET_HASH_DIRTY
    if os.getenv("GITHUB_ACTIONS") == "true":
        return
    with _HASH_CACHE_LOCK:
        if not _ASSET_HASH_DIRTY or _ASSET_HASH_CACHE is None:
            return
        if _ASSET_HASH_CACHE_RESOLVED is None and _ASSET_HASH_CACHE_PATH is None:
            return
        snapshot = dict(_ASSET_HASH_CACHE)
        target = _ASSET_HASH_CACHE_RESOLVED or _ASSET_HASH_CACHE_PATH.resolve()  # type: ignore[union-attr]
        _ASSET_HASH_DIRTY = False
    try:
        atomic_write(target, json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")))
    except OSError:
        pass


_flush_asset_hash_cache = flush_hash_cache


def invalidate(path: Path | str, *memos) -> None:
    """Drop path from in-memory memo dicts (Path/str keys or tuple keys) and the disk hash cache."""
    global _ASSET_HASH_DIRTY
    p = Path(path)
    key_str = str(p)
    absolute = os.path.abspath(p)
    for memo in memos:
        if not isinstance(memo, dict):
            continue
        memo.pop(p, None)
        memo.pop(key_str, None)
        for key in list(memo):
            if isinstance(key, tuple) and key and key[0] == absolute:
                memo.pop(key, None)
    cache_key = absolute.replace("\\", "/")
    with _HASH_CACHE_LOCK:
        if _ASSET_HASH_CACHE is not None and cache_key in _ASSET_HASH_CACHE:
            _ASSET_HASH_CACHE.pop(cache_key, None)
            _ASSET_HASH_DIRTY = True


def atomic_write(path: str | Path, content: str | bytes, *memos, encoding: str = "utf-8") -> bool:
    """Atomically write str or bytes if changed, preserve mode, and invalidate memos."""
    p = Path(path)
    data = content.encode(encoding) if isinstance(content, str) else bytes(content)
    if _atomic_io is not None:
        written = _atomic_io.atomic_write_bytes(p, data, prefix=".build-cache-")
    else:
        if p.is_file() and p.read_bytes() == data:
            return False
        p.parent.mkdir(parents=True, exist_ok=True)
        temporary: Path | None = None
        try:
            with tempfile.NamedTemporaryFile(mode="wb", dir=p.parent, prefix=".build-cache-", delete=False) as stream:
                temporary = Path(stream.name)
                stream.write(data)
            try:
                temporary.chmod(p.stat().st_mode & 0o777 if p.exists() else 0o644)
            except OSError:
                pass
            os.replace(temporary, p)
            temporary = None
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
        written = True
    if written:
        invalidate(p, *memos)
    return written


def signature(primary, dependencies, settings, logic_version, hash_file=None) -> str:
    """Return deterministic 16-hex SHA-256 build signature over primary, dependencies, settings, and logic version."""
    if not primary or not Path(primary).is_file():
        raise FileNotFoundError("Build source does not exist: " + str(primary))
    hasher = hash_file if callable(hash_file) else file_hash
    paths = [primary, *(dependencies or ())]
    values = []
    for path in paths:
        if path is None:
            values.append(None)
        else:
            name = os.path.normpath(path).replace("\\", "/")
            values.append([name, hasher(path) if Path(path).is_file() else "(missing)"])
    encoded = json.dumps(
        dict(inputs=values, settings=settings or {}, logic=logic_version),
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
    )
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()[:16]


def file_hash(path: Path | str, chunk_size: int = 1024 * 1024, *, cache_path: Path | str | None = None) -> str:
    """Thread-safe full SHA-256 digest with optional mtime+size disk cache (disabled on GitHub Actions)."""
    global _ASSET_HASH_CACHE, _ASSET_HASH_CACHE_RESOLVED, _ASSET_HASH_DIRTY, _ATEXIT_REGISTERED
    p = Path(path)
    st = p.stat()
    configured_path = Path(cache_path) if cache_path is not None else _ASSET_HASH_CACHE_PATH
    use_disk = configured_path is not None and os.getenv("GITHUB_ACTIONS") != "true"
    cache_key = os.path.abspath(p).replace("\\", "/")
    if use_disk and configured_path is not None:
        with _HASH_CACHE_LOCK:
            target = configured_path.resolve()
            if _ASSET_HASH_CACHE is None or _ASSET_HASH_CACHE_RESOLVED != target:
                _ASSET_HASH_CACHE_RESOLVED = target
                try:
                    loaded = json.loads(target.read_text(encoding="utf-8")) if target.is_file() else {}
                    _ASSET_HASH_CACHE = loaded if isinstance(loaded, dict) else {}
                except (OSError, ValueError):
                    _ASSET_HASH_CACHE = {}
                if not _ATEXIT_REGISTERED:
                    atexit.register(flush_hash_cache)
                    _ATEXIT_REGISTERED = True
            hit = _ASSET_HASH_CACHE.get(cache_key)
            if isinstance(hit, list) and len(hit) == 3 and hit[0] == st.st_size and hit[1] == st.st_mtime_ns:
                return hit[2]
    hex_val = sha256_file(p, chunk_size=chunk_size)
    if use_disk:
        with _HASH_CACHE_LOCK:
            if _ASSET_HASH_CACHE is not None:
                _ASSET_HASH_CACHE[cache_key] = [st.st_size, st.st_mtime_ns, hex_val]
                _ASSET_HASH_DIRTY = True
    return hex_val


try:
    from tools.common.paths import CACHE_REL as _AZU_CACHE_REL
    configure_hash_cache(_AZU_CACHE_REL / "asset_hash_cache.json")
except Exception:
    pass
