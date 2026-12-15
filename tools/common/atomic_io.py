"""Thin bridge forwarder for atomic_io (live-loads azu-workflows/tools/atomic_io.py with offline fallback)."""

from __future__ import annotations

import importlib
from pathlib import Path

from . import version_bridge as _vb

_vb.bind_azu_module(
    "atomic_io",
    globals(),
    repo_root=Path(__file__).resolve().parents[2],
    required=('atomic_write_bytes', 'atomic_write_text'),
    fallback_loader=lambda: importlib.import_module("._fallback.atomic_io", __package__),
)
