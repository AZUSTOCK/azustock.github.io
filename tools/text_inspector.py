"""主站 Text & Encoding Inspector 薄橋接層（動態委派至 azu-workflows/tools/text_inspector.py）。"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from tools.common.version_bridge import find_azu_workflows_root  # noqa: E402


def main(argv=None) -> int:
    wf_root = find_azu_workflows_root(ROOT_DIR)
    if wf_root is None or not (wf_root / "tools" / "text_inspector.py").is_file():
        print(
            "[ERROR] 找不到 ../azu-workflows/tools/text_inspector.py，請確認 azu-workflows 已更新並位於相鄰目錄（或設定 AZU_WORKFLOWS_DIR）。",
            file=sys.stderr,
        )
        return 2
    wf_tools = str(wf_root / "tools")
    if wf_tools not in sys.path:
        sys.path.insert(0, wf_tools)
    import text_inspector as wf_ti  # type: ignore

    raw_args = list(sys.argv[1:] if argv is None else argv)
    # Default GUI --root to main_page root when not specified and not running CLI target mode
    value_flags = {"--port", "--root"}
    has_pos = False
    skip_next = False
    for a in raw_args:
        if skip_next:
            skip_next = False
            continue
        if a in value_flags:
            skip_next = True
            continue
        if not a.startswith("-"):
            has_pos = True
            break
    if not has_pos and not any(a == "--root" or a.startswith("--root=") for a in raw_args):
        raw_args = ["--root", str(ROOT_DIR), *raw_args]
    return int(wf_ti.main(raw_args) or 0)


if __name__ == "__main__":
    raise SystemExit(main())
