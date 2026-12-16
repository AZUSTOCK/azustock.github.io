"""Thin bridge forwarder for markdown_code (live-loads azu-workflows/tools/markdown_code.py with offline fallback)."""

from __future__ import annotations

import importlib
from pathlib import Path

from . import version_bridge as _vb

_vb.bind_azu_module(
    "markdown_code",
    globals(),
    repo_root=Path(__file__).resolve().parents[2],
    required=('mask_markdown_code', 'strip_markdown_code', 'mask_fenced_code_chars'),
    fallback_loader=lambda: importlib.import_module("._fallback.markdown_code", __package__),
)
