"""Unified test runner for Azustock main site with grouped subcategories and emoji-free structured output."""
from __future__ import annotations

import argparse
import os
os.environ.setdefault("AZU_ICON_MODE", "text")
import re
import sys
import time
import unicodedata
import unittest
from contextlib import contextmanager
from pathlib import Path

TESTS_DIR = Path(__file__).resolve().parent
ROOT = TESTS_DIR.parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

try:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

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

CATEGORY_ORDER = (
    "Build & SEO",
    "Frontend & UI",
    "Content & Tracker",
    "Tools & Core",
    "Other",
)
MODULE_CATEGORIES = {
    "test_build_pipeline": "Build & SEO",
    "test_seo_feeds": "Build & SEO",
    "test_reading_stats": "Build & SEO",
    "test_expiration_reminders": "Build & SEO",
    "test_public_site": "Build & SEO",
    "test_public_resources": "Build & SEO",
    "test_gallery_scroll": "Frontend & UI",
    "test_listing_visibility": "Frontend & UI",
    "test_multi_theme": "Frontend & UI",
    "test_site_config": "Frontend & UI",
    "test_content_studio": "Content & Tracker",
    "test_content_studio_phase4": "Content & Tracker",
    "test_tracker_phase3": "Content & Tracker",
    "test_tools_suite": "Tools & Core",
    "test_refactor_phase12": "Tools & Core",
}


def _module_category(mod_name: str) -> str:
    return MODULE_CATEGORIES.get(mod_name, "Other")


def _category_rank(cat: str) -> tuple[int, str]:
    try:
        return (CATEGORY_ORDER.index(cat), cat)
    except ValueError:
        return (len(CATEGORY_ORDER), cat)


def _iter_test_cases(suite: unittest.TestSuite):
    for item in suite:
        if isinstance(item, unittest.TestSuite):
            yield from _iter_test_cases(item)
        else:
            yield item


def _group_suite(suite: unittest.TestSuite, category_filter: str = "") -> unittest.TestSuite:
    filt = category_filter.strip().lower()
    cases = list(_iter_test_cases(suite))
    if filt:
        cases = [
            tc for tc in cases
            if filt in _module_category(tc.__class__.__module__.split(".")[-1]).lower()
            or filt in tc.__class__.__module__.split(".")[-1].lower()
        ]
    cases.sort(
        key=lambda tc: (
            _category_rank(_module_category(tc.__class__.__module__.split(".")[-1])),
            tc.__class__.__module__.split(".")[-1],
            tc.id(),
        )
    )
    return unittest.TestSuite(cases)


def _use_color() -> bool:
    if os.environ.get("NO_COLOR"):
        return False
    if os.environ.get("FORCE_COLOR") or os.environ.get("AZUCOUT_FORCE_COLOR"):
        return True
    try:
        return bool(sys.stdout.isatty())
    except Exception:
        return False


def _fallback_styled(text: object, *styles: str) -> str:
    s = str(text)
    if not _use_color() or not styles:
        return s
    codes = "".join(_ANSI.get(st, "") for st in styles)
    return f"{codes}{s}{_ANSI['reset']}" if codes else s


class _FallbackCout:
    """Zero-dependency emoji-free compact renderer mirroring azu-workflows Hub test output."""

    def stage(self, title: str, subtitle: str = "", icon_key: str = "") -> None:
        line = "-" * 60
        print(f"\n{_fallback_styled(line, 'cyan')}", flush=True)
        head = f"[STAGE] {title}" + (f"  ({subtitle})" if subtitle else "")
        print(_fallback_styled(head, "cyan", "bold"), flush=True)
        print(_fallback_styled(line, "cyan"), flush=True)

    def info(self, msg: str, icon_key: str = "") -> None:
        print(f"{_fallback_styled('[INFO]', 'cyan', 'bold')} {msg}", flush=True)

    def success(self, msg: str, icon_key: str = "") -> None:
        print(f"{_fallback_styled('[PASS]', 'green', 'bold')} {msg}", flush=True)

    def warn(self, msg: str, icon_key: str = "") -> None:
        print(f"{_fallback_styled('[WARN]', 'yellow', 'bold')} {msg}", flush=True)

    def error(self, msg: str, icon_key: str = "") -> None:
        print(f"{_fallback_styled('[FAIL]', 'red', 'bold')} {msg}", flush=True)

    @contextmanager
    def timer(self, label: str, icon_key: str = ""):
        t0 = time.perf_counter()
        try:
            yield
        finally:
            dt = time.perf_counter() - t0
            self.info(f"{label}: {dt:.2f}s")

    @classmethod
    def _disp_width(cls, s: str) -> int:
        clean = _ANSI_RE.sub("", str(s))
        return sum(2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1 for ch in clean)

    @classmethod
    def _pad(cls, s: str, width: int, align: str = "left") -> str:
        gap = max(0, width - cls._disp_width(s))
        return ((" " * gap) + s) if align == "right" else (s + (" " * gap))

    def table(
        self,
        headers: list[str],
        rows: list[list[object]],
        title: str = "",
        aligns: list[str] | None = None,
    ) -> None:
        aligns = aligns or ["left"] * len(headers)
        str_rows = [[str(c) for c in r] for r in rows]
        widths = [self._disp_width(h) for h in headers]
        for r in str_rows:
            for i, c in enumerate(r):
                if i < len(widths):
                    widths[i] = max(widths[i], self._disp_width(c))
        if title:
            print(f"\n{_fallback_styled(title, 'bold')}", flush=True)
        top = "┌" + "┬".join("─" * (w + 2) for w in widths) + "┐"
        mid = "├" + "┼".join("─" * (w + 2) for w in widths) + "┤"
        bot = "└" + "┴".join("─" * (w + 2) for w in widths) + "┘"
        hdr = "│" + "│".join(f" {self._pad(h, widths[i], aligns[i])} " for i, h in enumerate(headers)) + "│"
        print(top, flush=True)
        print(hdr, flush=True)
        print(mid, flush=True)
        for r in str_rows:
            line = "│" + "│".join(f" {self._pad(r[i], widths[i], aligns[i])} " for i in range(len(headers))) + "│"
            print(line, flush=True)
        print(bot, flush=True)


def _init_cout(mode: str = "azucout", icon_mode: str = "text"):
    clean_icon = icon_mode if icon_mode in ("text", "none") else "text"
    if mode == "azucout":
        try:
            import azucout  # type: ignore

            try:
                c = azucout.Cout(mode=clean_icon)
            except TypeError:
                c = azucout.Cout()
                if callable(getattr(c, "set_icon_mode", None)):
                    c.set_icon_mode(clean_icon)
            if all(callable(getattr(c, m, None)) for m in ("stage", "timer", "table", "success", "error")):
                st_fn = getattr(azucout, "styled", None) or _fallback_styled
                ver = getattr(azucout, "__version__", "")
                return c, st_fn, f"azucout {ver} ({clean_icon})".strip()
        except Exception:
            pass
        return _FallbackCout(), _fallback_styled, f"built-in table (azucout not installed in Python {sys.version_info.major}.{sys.version_info.minor})"
    return _FallbackCout(), _fallback_styled, "built-in table"


cout, styled, BACKEND_TAG = _init_cout("table", "text")


class CoutTestResult(unittest.TestResult):
    """Per-category and per-module timing/status collector with emoji-free progress output."""

    def __init__(self, *, quiet: bool = False) -> None:
        super().__init__()
        self.quiet = quiet
        self.module_stats: dict[str, dict] = {}
        self._test_t0: float = 0.0
        self._current_category: str = ""

    def _mod_key(self, test: unittest.TestCase) -> str:
        return test.__class__.__module__.split(".")[-1]

    def _bucket(self, test: unittest.TestCase) -> dict:
        key = self._mod_key(test)
        return self.module_stats.setdefault(
            key,
            {"category": _module_category(key), "ok": 0, "skip": 0, "fail": 0, "err": 0, "time": 0.0},
        )

    def startTest(self, test: unittest.TestCase) -> None:
        super().startTest(test)
        cat = _module_category(self._mod_key(test))
        if not self.quiet and cat != self._current_category:
            self._current_category = cat
            print(f"\n{styled(f'-- [{cat}] --', 'cyan', 'bold')}", flush=True)
        self._test_t0 = time.perf_counter()

    def _record_time(self, test: unittest.TestCase) -> float:
        dt = time.perf_counter() - self._test_t0
        self._bucket(test)["time"] += dt
        return dt

    def addSuccess(self, test: unittest.TestCase) -> None:
        super().addSuccess(test)
        dt = self._record_time(test)
        self._bucket(test)["ok"] += 1
        if not self.quiet:
            print(f"  {styled('OK  ', 'green', 'bold')} {test.id()} {styled(f'({dt:.2f}s)', 'gray')}", flush=True)

    def addSkip(self, test: unittest.TestCase, reason: str) -> None:
        super().addSkip(test, reason)
        self._record_time(test)
        self._bucket(test)["skip"] += 1
        print(f"  {styled('SKIP', 'yellow', 'bold')} {test.id()} ({reason})", flush=True)

    def addFailure(self, test: unittest.TestCase, err) -> None:
        super().addFailure(test, err)
        dt = self._record_time(test)
        self._bucket(test)["fail"] += 1
        print(f"  {styled('FAIL', 'red', 'bold')} {test.id()} {styled(f'({dt:.2f}s)', 'gray')}", flush=True)

    def addError(self, test: unittest.TestCase, err) -> None:
        super().addError(test, err)
        dt = self._record_time(test)
        self._bucket(test)["err"] += 1
        print(f"  {styled('ERR ', 'red', 'bold')} {test.id()} {styled(f'({dt:.2f}s)', 'gray')}", flush=True)


def _build_summary_rows(module_stats: dict[str, dict]) -> list[list[object]]:
    ordered = sorted(module_stats.items(), key=lambda kv: (_category_rank(kv[1]["category"]), kv[0]))
    rows: list[list[object]] = []
    tot_ok = tot_skip = tot_fail = tot_err = 0
    tot_time = 0.0
    for mod, st in ordered:
        tot_ok += st["ok"]
        tot_skip += st["skip"]
        tot_fail += st["fail"]
        tot_err += st["err"]
        tot_time += st["time"]
        rows.append([
            st["category"],
            mod,
            styled(st["ok"], "green", "bold") if st["ok"] else styled(0, "gray"),
            styled(st["skip"], "yellow") if st["skip"] else styled(0, "gray"),
            styled(st["fail"], "red", "bold") if st["fail"] else styled(0, "gray"),
            styled(st["err"], "red", "bold") if st["err"] else styled(0, "gray"),
            f"{st['time']:.2f}s",
        ])
    rows.append([
        styled("TOTAL", "bold"),
        styled(f"{len(ordered)} module(s)", "bold"),
        styled(tot_ok, "green", "bold") if tot_ok else styled(0, "gray"),
        styled(tot_skip, "yellow", "bold") if tot_skip else styled(0, "gray"),
        styled(tot_fail, "red", "bold") if tot_fail else styled(0, "gray"),
        styled(tot_err, "red", "bold") if tot_err else styled(0, "gray"),
        styled(f"{tot_time:.2f}s", "bold"),
    ])
    return rows



def _ensure_frontend_bundle() -> bool:
    """Ensure gitignored main.js is freshly bundled from src/js/*.js before tests run."""
    from tools.build.bundle_frontend import bundle_js, has_js_modules

    if not has_js_modules(ROOT):
        return False
    return bool(bundle_js(ROOT))


def main(argv: list[str] | None = None) -> int:
    global cout, styled, BACKEND_TAG
    default_output = (os.environ.get("AZU_TEST_OUTPUT") or "table").strip().lower()
    if default_output not in ("azucout", "table", "unittest"):
        default_output = "table"

    ap = argparse.ArgumentParser(description="Run Azustock site unit tests with grouped subcategories.")
    ap.add_argument("-v", "--verbose", action="store_true", help="Verbose unittest output when using --output unittest")
    ap.add_argument("-q", "--quiet", action="store_true", help="Hide per-test OK lines and show summary table only")
    ap.add_argument("-c", "--category", default="", help="Filter tests by subcategory or module substring")
    ap.add_argument("-p", "--pattern", default="test_*.py", help="Test file glob pattern (default: test_*.py)")
    ap.add_argument("--no-bundle", action="store_true", help="Skip auto-bundling src/js/*.js into main.js before running tests")
    ap.add_argument(
        "--output",
        choices=("azucout", "table", "unittest"),
        default=default_output,
        help="Output renderer: table (default, built-in table), azucout (no-emoji text mode), or unittest (stdlib).",
    )
    args, _ = ap.parse_known_args(argv)
    mode = args.output if args.output in ("azucout", "table", "unittest") else "table"
    icon_mode = (os.environ.get("AZU_TEST_ICON_MODE") or "text").strip().lower()

    bundled_main_js = False if args.no_bundle else _ensure_frontend_bundle()

    loader = unittest.TestLoader()
    raw_suite = loader.discover(start_dir=str(TESTS_DIR), pattern=args.pattern)
    suite = _group_suite(raw_suite, args.category)

    if mode == "unittest":
        print(f"[Output: unittest] Tests dir: {TESTS_DIR}", flush=True)
        res = unittest.TextTestRunner(stream=sys.stdout, verbosity=2 if args.verbose else 1).run(suite)
        return 0 if res.wasSuccessful() else 1

    cout, styled, BACKEND_TAG = _init_cout(mode, icon_mode)
    cout.stage("AZUSTOCK SITE UNIT TESTS", f"Engine: {BACKEND_TAG}", icon_key="stage")

    total_tests = suite.countTestCases()
    cat_note = f" | Filter: {args.category}" if args.category else ""
    cout.info(f"Tests dir: {TESTS_DIR} | Discovered {total_tests} test(s){cat_note}")
    if bundled_main_js:
        cout.info("Auto-bundled main.js from src/js/*.js")

    result = CoutTestResult(quiet=args.quiet)
    with cout.timer("Total Duration", icon_key="timer"):
        suite.run(result)

    cout.table(
        headers=["Category", "Module", "Passed", "Skipped", "Failed", "Errors", "Duration"],
        rows=_build_summary_rows(result.module_stats),
        title="Category & Module Summary",
        aligns=["left", "left", "right", "right", "right", "right", "right"],
    )

    if result.failures or result.errors:
        cout.stage("FAILURES & ERRORS", icon_key="error")
        for test, tb in result.failures + result.errors:
            cout.error(test.id())
            print(tb, flush=True)
        cout.error(
            f"Ran {result.testsRun} test(s): {len(result.failures)} failed, {len(result.errors)} errors, {len(result.skipped)} skipped"
        )
        return 1

    cout.success(
        f"All {result.testsRun} test(s) passed ({len(result.skipped)} skipped)",
        icon_key="success",
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
