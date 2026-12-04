"""建置快取的內容簽章與原子寫入；不涉及使用者狀態。"""
import hashlib
import json
import os
from pathlib import Path
import tempfile
from contextlib import contextmanager


def _is_pid_alive(pid):
    """檢查指定 PID 程序是否仍在執行（跨 Windows / POSIX）。"""
    if not isinstance(pid, int) or pid <= 0:
        return False
    if os.name == 'nt':
        try:
            import ctypes
            kernel32 = ctypes.windll.kernel32
            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            STILL_ACTIVE = 259
            handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
            if not handle:
                return ctypes.GetLastError() == 5  # ERROR_ACCESS_DENIED 表示程序存在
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


def _try_clear_stale_lock(path):
    """若鎖定檔記錄的 PID 已結束或內容毀損，自動清除殘留鎖定檔。"""
    import time
    raw = ''
    for attempt in range(2):
        try:
            raw = path.read_text(encoding='utf-8').strip()
        except FileNotFoundError:
            return True, None
        except OSError:
            return False, None
        if raw or attempt == 1:
            break
        time.sleep(0.05)
    pid = None
    try:
        data = json.loads(raw) if raw else {}
        if isinstance(data, dict) and isinstance(data.get('pid'), int):
            pid = data['pid']
    except (ValueError, TypeError):
        pid = None
    if pid is not None and _is_pid_alive(pid):
        return False, pid
    try:
        path.unlink(missing_ok=True)
        return True, pid
    except OSError:
        return False, pid


@contextmanager
def file_lock(path, label='網站建置'):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor = None
    for attempt in range(2):
        try:
            descriptor = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            break
        except FileExistsError as error:
            cleared, holder_pid = _try_clear_stale_lock(path)
            if cleared and attempt == 0:
                continue
            pid_note = f'（PID {holder_pid}）' if holder_pid else ''
            raise RuntimeError(f'{label}已在執行{pid_note}；若先前程序已中止，請確認後移除鎖定檔：{path}') from error
    identity = os.fstat(descriptor)
    try:
        with os.fdopen(descriptor, 'w', encoding='utf-8') as stream:
            json.dump({'pid': os.getpid()}, stream)
            stream.flush()
        yield
    finally:
        try:
            current = path.stat()
            if (current.st_dev, current.st_ino) == (identity.st_dev, identity.st_ino):
                path.unlink()
        except FileNotFoundError:
            pass


def stat_key(path):
    stat = Path(path).stat()
    return (stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns)


def invalidate(path, *memos):
    absolute = os.path.abspath(path)
    for memo in memos:
        for key in list(memo):
            if key[0] == absolute:
                memo.pop(key, None)


def atomic_write(path, content, *memos):
    path = Path(path)
    data = content.encode('utf-8') if isinstance(content, str) else content
    if path.is_file() and path.read_bytes() == data:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode='wb', dir=path.parent, prefix='.build-cache-', delete=False) as stream:
            temporary = Path(stream.name)
            stream.write(data)
        temporary.chmod(path.stat().st_mode & 0o777 if path.exists() else 0o644)
        os.replace(temporary, path)
        temporary = None
        invalidate(path, *memos)
        return True
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def signature(primary, dependencies, settings, logic_version, hash_file):
    if not primary or not Path(primary).is_file():
        raise FileNotFoundError('建置來源不存在：' + str(primary))
    paths = [primary, *(dependencies or ())]
    values = []
    for path in paths:
        if path is None:
            values.append(None)
        else:
            name = os.path.normpath(path).replace('\\', '/')
            values.append([name, hash_file(path) if Path(path).is_file() else '(missing)'])
    encoded = json.dumps(dict(inputs=values, settings=settings or {}, logic=logic_version),
                         sort_keys=True, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
    return hashlib.sha256(encoded.encode('utf-8')).hexdigest()[:16]


_ASSET_HASH_CACHE_PATH = Path('tools') / '.cache' / 'asset_hash_cache.json'
_ASSET_HASH_CACHE: dict | None = None
_ASSET_HASH_DIRTY = False


def _flush_asset_hash_cache():
    global _ASSET_HASH_DIRTY
    if not _ASSET_HASH_DIRTY or _ASSET_HASH_CACHE is None or os.getenv('GITHUB_ACTIONS') == 'true':
        return
    try:
        atomic_write(_ASSET_HASH_CACHE_PATH, json.dumps(_ASSET_HASH_CACHE, ensure_ascii=False, separators=(',', ':')))
        _ASSET_HASH_DIRTY = False
    except OSError:
        pass


def file_hash(path, chunk_size=1024 * 1024):
    """計算檔案完整 SHA-256 雜湊值（搭配 mtime+size 磁碟快取加速本機建置）。"""
    global _ASSET_HASH_CACHE, _ASSET_HASH_DIRTY
    p = Path(path)
    st = p.stat()
    use_disk = os.getenv('GITHUB_ACTIONS') != 'true'
    if use_disk and _ASSET_HASH_CACHE is None:
        import atexit
        try:
            loaded = json.loads(_ASSET_HASH_CACHE_PATH.read_text(encoding='utf-8')) if _ASSET_HASH_CACHE_PATH.is_file() else {}
            _ASSET_HASH_CACHE = loaded if isinstance(loaded, dict) else {}
        except (OSError, ValueError):
            _ASSET_HASH_CACHE = {}
        atexit.register(_flush_asset_hash_cache)
    cache_key = os.path.abspath(p).replace('\\', '/')
    if use_disk and _ASSET_HASH_CACHE is not None:
        hit = _ASSET_HASH_CACHE.get(cache_key)
        if isinstance(hit, list) and len(hit) == 3 and hit[0] == st.st_size and hit[1] == st.st_mtime_ns:
            return hit[2]
    digest = hashlib.sha256()
    with open(p, 'rb') as stream:
        for chunk in iter(lambda: stream.read(chunk_size), b''):
            digest.update(chunk)
    hex_val = digest.hexdigest()
    if use_disk and _ASSET_HASH_CACHE is not None:
        _ASSET_HASH_CACHE[cache_key] = [st.st_size, st.st_mtime_ns, hex_val]
        _ASSET_HASH_DIRTY = True
    return hex_val
