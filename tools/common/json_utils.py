"""Thin bridge forwarder for json_utils (live-loads azu-workflows/tools/json_utils.py with offline fallback)."""

from __future__ import annotations

import importlib
from pathlib import Path

from . import version_bridge as _vb

_vb.bind_azu_module(
    "json_utils",
    globals(),
    repo_root=Path(__file__).resolve().parents[2],
    required=('strict_json', 'read_strict_json', 'format_json_pretty'),
    fallback_loader=lambda: importlib.import_module("._fallback.json_utils", __package__),
)
