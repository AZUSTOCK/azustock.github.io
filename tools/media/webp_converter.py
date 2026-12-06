"""主站 WebP 批次轉檔工具薄橋接層（動態委派至 azu-workflows/tools/webp_converter.py）。"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from tools.common.paths import PROJECTS_DIR  # noqa: E402
from tools.common.version_bridge import run_azu_workflows_tool  # noqa: E402

_VALUE_FLAGS = {'--port', '--root', '--quality', '--max-size', '--ratio', '--skip-token', '--author', '--artist'}


def main(argv=None) -> int:
    return run_azu_workflows_tool(
        ROOT_DIR,
        'webp_converter',
        argv=argv,
        default_root=PROJECTS_DIR,
        value_flags=_VALUE_FLAGS,
    )


if __name__ == '__main__':
    raise SystemExit(main())
