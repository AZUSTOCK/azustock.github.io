"""Strict JSON parsing, formatting, and atomic writes (Python 3.9+ stdlib only)."""
from __future__ import annotations

import json
from pathlib import Path

try:
    from . import atomic_io as _atomic_io
except ImportError:
    try:
        import atomic_io as _atomic_io  # type: ignore[no-redef]
    except ImportError:
        _atomic_io = None  # type: ignore[assignment]


def _reject_non_json_constant(value: str):
    raise ValueError(f"Non-JSON numeric constant: {value}")


def strict_json(
    text: str,
    *,
    expected_type=None,
    source: str = "JSON",
    object_pairs_hook=None,
):
    """Parse strict RFC 8259 JSON while rejecting NaN, Infinity, and -Infinity."""
    try:
        data = json.loads(
            text,
            parse_constant=_reject_non_json_constant,
            object_pairs_hook=object_pairs_hook,
        )
    except ValueError as exc:
        raise ValueError(f"Invalid JSON in {source}: {exc}") from exc
    if expected_type is not None and not isinstance(data, expected_type):
        expected_name = expected_type.__name__ if isinstance(expected_type, type) else str(expected_type)
        raise ValueError(f"Invalid JSON structure in {source}: expected {expected_name}")
    return data


def read_strict_json(
    path: Path | str,
    expected_type=None,
    *,
    encoding: str = "utf-8-sig",
    object_pairs_hook=None,
):
    """Read and parse a strict JSON file with optional top-level type validation."""
    target = Path(path)
    try:
        raw = target.read_text(encoding=encoding)
        value = strict_json(raw, source=str(target), object_pairs_hook=object_pairs_hook)
    except (OSError, ValueError) as exc:
        raise ValueError(f"Cannot read JSON {target}: {exc}") from exc
    if expected_type is not None and not isinstance(value, expected_type):
        expected_name = expected_type.__name__ if isinstance(expected_type, type) else str(expected_type)
        raise ValueError(f"Invalid JSON structure in {target}: expected {expected_name}")
    return value


def format_json_pretty(data, *, indent: int = 2) -> str:
    """Serialize JSON with UTF-8 Unicode output, consistent indentation, and trailing newline."""
    return json.dumps(data, ensure_ascii=False, indent=indent) + "\n"


def atomic_write_text(path: Path | str, text: str, *, encoding: str = "utf-8", newline: str = "\n") -> bool:
    """Atomically write UTF-8 text if content changed; returns True when written."""
    if _atomic_io is None:
        raise RuntimeError("tools.atomic_io is required for atomic_write_text")
    return _atomic_io.atomic_write_text(path, text, encoding=encoding, newline=newline)


def atomic_write_json(path: Path | str, data, *, indent: int = 2) -> bool:
    """Atomically write formatted JSON with trailing newline."""
    return atomic_write_text(path, format_json_pretty(data, indent=indent))
