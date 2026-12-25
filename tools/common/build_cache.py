"""Thin bridge forwarder for build_cache (live-loads azu-workflows/tools/build_cache.py with offline fallback)."""

from __future__ import annotations

import importlib
from pathlib import Path

from . import version_bridge as _vb

_vb.bind_azu_module(
    "build_cache",
    globals(),
    repo_root=Path(__file__).resolve().parents[2],
    required=('atomic_write', 'file_hash', 'file_lock', 'stat_key', 'signature', 'invalidate', 'configure_hash_cache', 'flush_hash_cache'),
    fallback_loader=lambda: importlib.import_module("._fallback.build_cache", __package__),
)
