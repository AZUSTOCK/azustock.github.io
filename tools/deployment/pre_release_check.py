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

from tools.common.version_bridge import find_azu_workflows_root


def _run_step(label: str, cmd: list[str], *, env: dict[str, str] | None = None) -> tuple[str, bool, float]:
    print(f"\n[STEP] {label}", flush=True)
    print(f"       $ {' '.join(cmd)}", flush=True)
    t0 = time.perf_counter()
    proc_env = os.environ.copy()
    proc_env.setdefault("PYTHONUTF8", "1")
    proc_env.setdefault("AZU_TEST_OUTPUT", "table")
    proc_env.setdefault("AZU_ICON_MODE", "text")
    if env:
        proc_env.update(env)
    res = subprocess.run(cmd, cwd=str(ROOT_DIR), env=proc_env)
    dt = time.perf_counter() - t0
    ok = res.returncode == 0
    print(f"[{'PASS' if ok else 'FAIL'}] {label} ({dt:.2f}s)", flush=True)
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

    print("============================================================", flush=True)
    print("AZUSTOCK PRE-RELEASE CHECK", flush=True)
    print("============================================================", flush=True)

    results: list[tuple[str, bool, float]] = []
    for label, cmd in steps:
        res = _run_step(label, cmd)
        results.append(res)
        if not res[1]:
            break

    print("\n------------------------------------------------------------", flush=True)
    print("Pre-Release Summary:", flush=True)
    for label, ok, dt in results:
        print(f"  [{'PASS' if ok else 'FAIL'}] {label} ({dt:.2f}s)", flush=True)
    all_ok = len(results) == len(steps) and all(ok for _, ok, _ in results)
    print("------------------------------------------------------------", flush=True)
    print("[PASS] Ready to commit & push!" if all_ok else "[FAIL] Pre-release check stopped on failure.", flush=True)
    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
