"""主站 Text & Encoding Inspector 薄橋接層（動態委派至 azu-workflows/tools/text_inspector.py）。"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from tools.common.version_bridge import run_azu_workflows_tool  # noqa: E402


def main(argv=None) -> int:
    return run_azu_workflows_tool(ROOT_DIR, 'text_inspector', argv=argv, default_root=ROOT_DIR)


if __name__ == '__main__':
    raise SystemExit(main())
