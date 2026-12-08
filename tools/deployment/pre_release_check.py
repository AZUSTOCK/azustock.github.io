"""One-click pre-release check runner for AZUSTOCK SITE HUB."""
from __future__ import annotations

import os
import re
import subprocess
import sys
import time
import unicodedata
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

try:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

from tools.common.version_bridge import find_azu_workflows_root

_ANSI = {
    "reset": "\033[0m",
    "bold": "\033[1m",
    "dim": "\033[2m",
    "red": "\033[31m",
    "green": "\033[32m",
    "yellow": "\033[33m",
    "cyan": "\033[36m",
    "gray": "\033[90m",
}
_ANSI_RE = re.compile(r"\033\[[0-9;]*m")


def _use_color() -> bool:
    if os.environ.get("NO_COLOR"):
        return False
    if os.environ.get("FORCE_COLOR") or os.environ.get("AZUCOUT_FORCE_COLOR"):
        return True
    try:
        return bool(sys.stdout.isatty())
    except Exception:
        return False


def _styled(text: object, *styles: str) -> str:
    s = str(text)
    if not _use_color() or not styles:
        return s
    codes = "".join(_ANSI.get(st, "") for st in styles)
    return f"{codes}{s}{_ANSI['reset']}" if codes else s


def _disp_width(s: str) -> int:
    clean = _ANSI_RE.sub("", str(s))
    return sum(2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1 for ch in clean)


def _pad(s: str, width: int, align: str = "left") -> str:
    gap = max(0, width - _disp_width(s))
    return ((" " * gap) + s) if align == "right" else (s + (" " * gap))


def _print_summary_table(results: list[tuple[str, bool, float]]) -> None:
    headers = ["Step", "Status", "Duration"]
    aligns = ["left", "left", "right"]
    total_dt = sum(dt for _, _, dt in results)
    all_ok = bool(results) and all(ok for _, ok, _ in results)
    rows: list[list[str]] = []
    for label, ok, dt in results:
        status = _styled("PASS", "green", "bold") if ok else _styled("FAIL", "red", "bold")
        rows.append([label, status, _styled(f"{dt:.2f}s", "gray")])
    rows.append([
        _styled("TOTAL", "bold"),
        _styled("PASS", "green", "bold") if all_ok else _styled("FAIL", "red", "bold"),
        _styled(f"{total_dt:.2f}s", "bold"),
    ])

    widths = [_disp_width(h) for h in headers]
    for r in rows:
        for i, cell in enumerate(r):
            widths[i] = max(widths[i], _disp_width(cell))

    print(f"\n{_styled('Pre-Release Summary', 'bold')}", flush=True)
    top = _styled("┌" + "┬".join("─" * (w + 2) for w in widths) + "┐", "gray")
    mid = _styled("├" + "┼".join("─" * (w + 2) for w in widths) + "┤", "gray")
    bot = _styled("└" + "┴".join("─" * (w + 2) for w in widths) + "┘", "gray")
    sep = _styled("│", "gray")
    hdr = sep + sep.join(f" {_styled(_pad(h, widths[i], aligns[i]), 'bold')} " for i, h in enumerate(headers)) + sep
    print(top, flush=True)
    print(hdr, flush=True)
    print(mid, flush=True)
    for idx, r in enumerate(rows):
        if idx == len(rows) - 1:
            print(mid, flush=True)
        line = sep + sep.join(f" {_pad(r[i], widths[i], aligns[i])} " for i in range(len(headers))) + sep
        print(line, flush=True)
    print(bot, flush=True)


def _run_step(label: str, cmd: list[str], *, env: dict[str, str] | None = None) -> tuple[str, bool, float]:
    print(f"\n{_styled('[STEP]', 'cyan', 'bold')} {_styled(label, 'bold')}", flush=True)
    print(_styled(f"       $ {' '.join(cmd)}", "gray"), flush=True)
    t0 = time.perf_counter()
    proc_env = os.environ.copy()
    proc_env.setdefault("PYTHONUTF8", "1")
    proc_env.setdefault("AZU_TEST_OUTPUT", "table")
    proc_env.setdefault("AZU_ICON_MODE", "text")
    if _use_color():
        proc_env.setdefault("FORCE_COLOR", "1")
        proc_env.setdefault("AZUCOUT_FORCE_COLOR", "1")
    if env:
        proc_env.update(env)
    res = subprocess.run(cmd, cwd=str(ROOT_DIR), env=proc_env)
    dt = time.perf_counter() - t0
    ok = res.returncode == 0
    badge = _styled("[PASS]", "green", "bold") if ok else _styled("[FAIL]", "red", "bold")
    print(f"{badge} {label} {_styled(f'({dt:.2f}s)', 'gray')}", flush=True)
    return label, ok, dt


def main() -> int:
    py = sys.executable
    steps: list[tuple[str, list[str]]] = [
        ("1. Sync Config & SVG Injection (site_config)", [py, "-u", "-m", "tools.config.site_config"]),
        ("2. Build Static Site (generate_projects.py --skip-github)", [py, "generate_projects.py", "--skip-github"]),
        ("3. Run Site Unit Tests", [py, "-m", "tools.tests.run_tests", "--output", "table", "-q"]),
        ("4. Stage & Verify Public Site (prepare_public_site)", [py, "-m", "tools.deployment.prepare_public_site"]),
    ]
    wf_root = find_azu_workflows_root(ROOT_DIR)
    if wf_root is not None and (wf_root / "scripts" / "site_health_check.py").is_file():
        steps.append((
            "5. Site Health & WebP Threshold Check",
            [py, str(wf_root / "scripts" / "site_health_check.py"), "--publish-dir", ".gh-pages-temp", "--site-health", "--check-webp"],
        ))

    banner_line = "=" * 60
    print(_styled(banner_line, "cyan"), flush=True)
    print(_styled("AZUSTOCK PRE-RELEASE CHECK", "cyan", "bold"), flush=True)
    print(_styled(banner_line, "cyan"), flush=True)

    results: list[tuple[str, bool, float]] = []
    for label, cmd in steps:
        res = _run_step(label, cmd)
        results.append(res)
        if not res[1]:
            break

    _print_summary_table(results)
    all_ok = len(results) == len(steps) and all(ok for _, ok, _ in results)
    if all_ok:
        print(f"{_styled('[PASS]', 'green', 'bold')} Ready to commit & push!", flush=True)
    else:
        print(f"{_styled('[FAIL]', 'red', 'bold')} Pre-release check stopped on failure.", flush=True)
    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
