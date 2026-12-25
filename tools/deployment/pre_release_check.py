"""One-click pre-release check runner for AZUSTOCK SITE HUB."""
from __future__ import annotations

import os
import subprocess
import sys
import time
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

from tools.common.cout import render_box_table, styled, use_color
from tools.common.version_bridge import find_azu_workflows_root


def _print_summary_table(results: list[tuple[str, bool, float]]) -> None:
    total_dt = sum(dt for _, _, dt in results)
    all_ok = bool(results) and all(ok for _, ok, _ in results)
    rows: list[list[str]] = []
    for label, ok, dt in results:
        status = styled("PASS", "green", "bold") if ok else styled("FAIL", "red", "bold")
        rows.append([label, status, styled(f"{dt:.2f}s", "gray")])
    rows.append([
        styled("TOTAL", "bold"),
        styled("PASS", "green", "bold") if all_ok else styled("FAIL", "red", "bold"),
        styled(f"{total_dt:.2f}s", "bold"),
    ])
    render_box_table(
        ["Step", "Status", "Duration"],
        rows,
        title="Pre-Release Summary",
        aligns=["left", "left", "right"],
        divider_before_last=True,
    )


def _run_step(label: str, cmd: list[str], *, env: dict[str, str] | None = None) -> tuple[str, bool, float]:
    print(f"\n{styled('[STEP]', 'cyan', 'bold')} {styled(label, 'bold')}", flush=True)
    print(styled(f"       $ {' '.join(cmd)}", "gray"), flush=True)
    t0 = time.perf_counter()
    proc_env = os.environ.copy()
    proc_env.setdefault("PYTHONUTF8", "1")
    proc_env.setdefault("AZU_TEST_OUTPUT", "table")
    proc_env.setdefault("AZU_ICON_MODE", "text")
    if use_color():
        proc_env.setdefault("FORCE_COLOR", "1")
        proc_env.setdefault("AZUCOUT_FORCE_COLOR", "1")
    if env:
        proc_env.update(env)
    res = subprocess.run(cmd, cwd=str(ROOT_DIR), env=proc_env)
    dt = time.perf_counter() - t0
    ok = res.returncode == 0
    badge = styled("[PASS]", "green", "bold") if ok else styled("[FAIL]", "red", "bold")
    print(f"{badge} {label} {styled(f'({dt:.2f}s)', 'gray')}", flush=True)
    return label, ok, dt


def main() -> int:
    py = sys.executable
    steps: list[tuple[str, list[str]]] = [
        ("1. Sync Config & SVG Injection (site_config)", [py, "-u", "-m", "tools.config.site_config"]),
        ("2. Build Static Site (generate_projects.py --skip-github)", [py, "generate_projects.py", "--skip-github"]),
        ("3. Verify Frontend JS Bundle Sync (bundle_frontend --check)", [py, "-m", "tools.build.bundle_frontend", "--check"]),
        ("4. Run Site Unit Tests", [py, "-m", "tools.tests.run_tests", "--output", "table", "-q"]),
        ("5. Stage & Verify Public Site (prepare_public_site)", [py, "-m", "tools.deployment.prepare_public_site"]),
    ]
    wf_root = find_azu_workflows_root(ROOT_DIR)
    if wf_root is not None and (wf_root / "scripts" / "site_health_check.py").is_file():
        steps.append((
            "6. Site Health & WebP Threshold Check",
            [py, str(wf_root / "scripts" / "site_health_check.py"), "--publish-dir", ".gh-pages-temp", "--site-health", "--check-webp"],
        ))

    banner_line = "=" * 60
    print(styled(banner_line, "cyan"), flush=True)
    print(styled("AZUSTOCK PRE-RELEASE CHECK", "cyan", "bold"), flush=True)
    print(styled(banner_line, "cyan"), flush=True)

    results: list[tuple[str, bool, float]] = []
    for label, cmd in steps:
        res = _run_step(label, cmd)
        results.append(res)
        if not res[1]:
            break

    _print_summary_table(results)
    all_ok = len(results) == len(steps) and all(ok for _, ok, _ in results)
    if all_ok:
        print(f"{styled('[PASS]', 'green', 'bold')} Ready to commit & push!", flush=True)
    else:
        print(f"{styled('[FAIL]', 'red', 'bold')} Pre-release check stopped on failure.", flush=True)
    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
