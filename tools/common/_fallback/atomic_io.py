"""Zero-dependency atomic file write helpers (Python 3.9+ stdlib only)."""
from __future__ import annotations

import json
import os
from pathlib import Path
import tempfile


def atomic_write_bytes(
    path: Path | str,
    data: bytes,
    *,
    default_mode: int = 0o644,
    prefix: str | None = None,
) -> bool:
    """Atomically write bytes if content changed; returns True when written."""
    p = Path(path)
    if p.is_file() and p.read_bytes() == data:
        return False
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp_prefix = prefix if prefix is not None else f".{p.name}."
    fd, tmp_name = tempfile.mkstemp(dir=str(p.parent), prefix=tmp_prefix, suffix=".tmp")
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
        try:
            mode = (p.stat().st_mode & 0o777) if p.exists() else default_mode
            tmp_path.chmod(mode)
        except OSError:
            pass
        os.replace(tmp_path, p)
    except BaseException:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise
    return True


def atomic_write_text(
    path: Path | str,
    text: str,
    *,
    encoding: str = "utf-8",
    newline: str = "\n",
    default_mode: int = 0o644,
) -> bool:
    """Atomically write normalized text if content changed; returns True when written."""
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    if newline != "\n":
        normalized = normalized.replace("\n", newline)
    return atomic_write_bytes(path, normalized.encode(encoding), default_mode=default_mode)


def atomic_write_json(path: Path | str, data, *, indent: int = 2) -> bool:
    """Atomically write formatted UTF-8 JSON with a trailing newline."""
    rendered = json.dumps(data, ensure_ascii=False, indent=indent) + "\n"
    return atomic_write_text(path, rendered)
