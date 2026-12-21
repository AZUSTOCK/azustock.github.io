"""Unified test runner for Azustock main site with grouped subcategories and emoji-free structured output."""
from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
from contextlib import contextmanager, redirect_stderr, redirect_stdout
import ast
import hashlib
import io
import json
import os
os.environ.setdefault("AZU_ICON_MODE", "text")
from pathlib import Path
import re
import sys
import time
import unicodedata
import unittest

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



_LAST_FAILED_CACHE = ROOT / ".azu-backups" / ".last_failed_tests.json"
_REQUIRED_CORE_FILES = (
    "tools/common/assets/shared_ui.js",
    "tools/config/site_config.json",
    "tools/content_studio/content_studio.py",
    "tools/content_studio/studio_ops.py",
    "tools/tracker/tracker_common.py",
    "tools/build/bundle_frontend.py",
)
_REQUIRED_CONTENT_STUDIO_EXPORTS = ("ROOT_DIR", "PROJECTS_DIR", "BACKUP_DIR", "_item_sort_key")


def _find_adjacent_azuworkflows() -> Path | None:
    candidates = [
        ROOT.parent / "azu-workflows",
        ROOT.parent / "AzuWorkflows",
        ROOT / "azu-workflows",
    ]
    cfg_path = ROOT / ".azuworkflows" / "hub_config.json"
    if cfg_path.is_file():
        try:
            cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
            raw = cfg.get("azu_workflows_dir") or cfg.get("workflows_dir")
            if isinstance(raw, str) and raw.strip():
                p_cfg = Path(raw.strip())
                candidates.insert(0, p_cfg if p_cfg.is_absolute() else (ROOT / p_cfg))
        except Exception:
            pass
    for c in candidates:
        if (c / "tools" / "shared_ui.js").is_file():
            return c
    return None


def _run_preflight_checks() -> list[str]:
    """Fast (<50ms) repository integrity, re-export contract & shared_ui.js sync check."""
    warnings: list[str] = []
    missing = [rel for rel in _REQUIRED_CORE_FILES if not (ROOT / rel).is_file()]
    if missing:
        warnings.append(f"Missing required core file(s): {', '.join(missing)}")

    cs_path = ROOT / "tools" / "content_studio" / "content_studio.py"
    if cs_path.is_file():
        try:
            tree = ast.parse(cs_path.read_text(encoding="utf-8"))
            defined: set[str] = set()
            for node in tree.body:
                if isinstance(node, ast.Assign):
                    for tgt in node.targets:
                        if isinstance(tgt, ast.Name):
                            defined.add(tgt.id)
                elif isinstance(node, ast.ImportFrom):
                    for alias in node.names:
                        defined.add(alias.asname or alias.name)
            missing_exp = [sym for sym in _REQUIRED_CONTENT_STUDIO_EXPORTS if sym not in defined]
            if missing_exp:
                warnings.append(
                    f"content_studio.py missing test-patched re-export(s): {', '.join(missing_exp)} "
                    "(may have been stripped by IDE Organize Imports)"
                )
        except Exception:
            pass

    azu_dir = _find_adjacent_azuworkflows()
    local_ui = ROOT / "tools" / "common" / "assets" / "shared_ui.js"
    if azu_dir and local_ui.is_file():
        try:
            h_local = hashlib.sha256(local_ui.read_bytes()).hexdigest()
            h_up = hashlib.sha256((azu_dir / "tools" / "shared_ui.js").read_bytes()).hexdigest()
            if h_local != h_up:
                warnings.append(
                    f"tools/common/assets/shared_ui.js differs from {azu_dir.name}/tools/shared_ui.js (sync recommended)"
                )
        except Exception:
            pass
    return warnings


def _load_last_failed() -> set[str]:
    try:
        data = json.loads(_LAST_FAILED_CACHE.read_text(encoding="utf-8"))
        if isinstance(data, list):
            return {str(x) for x in data if isinstance(x, str)}
    except Exception:
        pass
    return set()


def _save_last_failed(failed_ids: list[str], *, full_run: bool) -> None:
    try:
        if failed_ids:
            _LAST_FAILED_CACHE.parent.mkdir(parents=True, exist_ok=True)
            _LAST_FAILED_CACHE.write_text(json.dumps(sorted(set(failed_ids)), indent=2) + "\n", encoding="utf-8")
        elif full_run and _LAST_FAILED_CACHE.is_file():
            _LAST_FAILED_CACHE.unlink()
    except Exception:
        pass


def _extract_error_signature(tb: str) -> tuple[str, str]:
    lines = [ln.strip() for ln in tb.strip().splitlines() if ln.strip()]
    last = lines[-1] if lines else "UnknownError"
    exc_type = last.split(":", 1)[0].strip() if ":" in last else last
    return exc_type, last


def _diagnose_error_hint(exc_type: str, last_line: str) -> str:
    low = last_line.lower()
    if exc_type == "FileNotFoundError" or "no such file or directory" in low:
        return "Hint: Missing file on disk — check if a patch/ZIP was not extracted or a build step was skipped."
    if exc_type in ("ModuleNotFoundError", "ImportError"):
        return "Hint: Missing module or import — check sys.path, virtual environment, or deleted helper files."
    if exc_type == "AttributeError" and "does not have the attribute" in low:
        return "Hint: Missing module attribute/re-export — check if an IDE or linter removed an 'unused' import."
    if exc_type == "JSONDecodeError":
        return "Hint: Invalid JSON syntax — check trailing commas or unescaped characters in config/data files."
    if exc_type == "PermissionError":
        return "Hint: File locked or permission denied — close any process holding the file and retry."
    return ""


def _categorize_skip_reason(reason: str) -> str:
    low = (reason or "").strip().lower()
    if "node" in low:
        return "Env: Node.js unavailable"
    if "symlink" in low:
        return "Env: Symlinks unavailable"
    if "gh " in low or "github cli" in low:
        return "Env: gh CLI unavailable"
    if "windows" in low or "posix" in low or "linux" in low:
        return "Env: OS-specific"
    return f"Other: {reason.strip() or 'unspecified'}"


def _print_skip_breakdown(skip_reasons: list[tuple[str, str]]) -> None:
    if not skip_reasons:
        return
    counts: dict[str, int] = {}
    for _, reason in skip_reasons:
        label = _categorize_skip_reason(reason)
        counts[label] = counts.get(label, 0) + 1
    parts = [f"{k} ({v})" for k, v in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))]
    cout.info(f"Skipped breakdown ({len(skip_reasons)}): {', '.join(parts)}")


def _print_grouped_failures(fail_err_list: list[tuple[str, str]], *, all_tracebacks: bool = False) -> None:
    def _emit_single(tid: str, tb: str) -> None:
        exc_type, last_line = _extract_error_signature(tb)
        cout.error(tid)
        hint = _diagnose_error_hint(exc_type, last_line)
        if hint:
            cout.warn(hint)
        print(tb, flush=True)

    if all_tracebacks or len(fail_err_list) <= 1:
        for tid, tb in fail_err_list:
            _emit_single(tid, tb)
        return
    groups: dict[tuple[str, str], list[tuple[str, str]]] = {}
    for tid, tb in fail_err_list:
        sig = _extract_error_signature(tb)
        groups.setdefault(sig, []).append((tid, tb))
    for (exc_type, last_line), items in groups.items():
        if len(items) == 1:
            _emit_single(*items[0])
        else:
            cout.error(f"[x{len(items)} tests with identical root cause] {last_line}")
            hint = _diagnose_error_hint(exc_type, last_line)
            if hint:
                cout.warn(hint)
            for tid, _ in items:
                print(f"  - {tid}", flush=True)
            print(f"{styled('Representative traceback (use --all-tracebacks to show all):', 'gray')}", flush=True)
            print(items[0][1], flush=True)


def _group_suite(
    suite: unittest.TestSuite,
    category_filter: str = "",
    keyword_filter: str = "",
    only_ids: set[str] | None = None,
) -> unittest.TestSuite:
    filt = category_filter.strip().lower()
    kw = keyword_filter.strip().lower()
    cases = list(_iter_test_cases(suite))
    if filt:
        cases = [
            tc for tc in cases
            if filt in _module_category(tc.__class__.__module__.split(".")[-1]).lower()
            or filt in tc.__class__.__module__.split(".")[-1].lower()
        ]
    if kw:
        cases = [
            tc for tc in cases
            if kw in tc.id().lower()
            or kw in _module_category(tc.__class__.__module__.split(".")[-1]).lower()
        ]
    if only_ids is not None:
        cases = [tc for tc in cases if tc.id() in only_ids]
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

    def __init__(self, *, quiet: bool = False, on_progress=None) -> None:
        super().__init__()
        self.quiet = quiet
        self._on_progress = on_progress
        self.module_stats: dict[str, dict] = {}
        self._test_t0: float = 0.0
        self._current_category: str = ""

    def stopTest(self, test: unittest.TestCase) -> None:
        super().stopTest(test)
        if callable(self._on_progress):
            ok_n = sum(st["ok"] for st in self.module_stats.values())
            fail_n = sum(st["fail"] + st["err"] for st in self.module_stats.values())
            self._on_progress(self._mod_key(test), self.testsRun, ok_n, fail_n, len(self.skipped), 0)

    def _mod_key(self, test: unittest.TestCase) -> str:
        return test.__class__.__module__.split(".")[-1]

    def _bucket(self, test: unittest.TestCase) -> dict:
        key = self._mod_key(test)
        return self.module_stats.setdefault(
            key,
            {"category": _module_category(key), "ok": 0, "skip": 0, "fail": 0, "err": 0, "time": 0.0, "tests": []},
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

    def _record_result(self, test: unittest.TestCase, status: str, reason: str = "") -> float:
        dt = self._record_time(test)
        b = self._bucket(test)
        b[status] += 1
        rec = {"id": test.id(), "status": status, "time": round(dt, 3)}
        if reason:
            rec["reason"] = reason
        b["tests"].append(rec)
        return dt

    def addSuccess(self, test: unittest.TestCase) -> None:
        super().addSuccess(test)
        dt = self._record_result(test, "ok")
        if not self.quiet:
            print(f"  {styled('OK  ', 'green', 'bold')} {test.id()} {styled(f'({dt:.2f}s)', 'gray')}", flush=True)

    def addSkip(self, test: unittest.TestCase, reason: str) -> None:
        super().addSkip(test, reason)
        self._record_result(test, "skip", str(reason))
        print(f"  {styled('SKIP', 'yellow', 'bold')} {test.id()} ({reason})", flush=True)

    def addFailure(self, test: unittest.TestCase, err) -> None:
        super().addFailure(test, err)
        dt = self._record_result(test, "fail")
        print(f"  {styled('FAIL', 'red', 'bold')} {test.id()} {styled(f'({dt:.2f}s)', 'gray')}", flush=True)

    def addError(self, test: unittest.TestCase, err) -> None:
        super().addError(test, err)
        dt = self._record_result(test, "err")
        print(f"  {styled('ERR ', 'red', 'bold')} {test.id()} {styled(f'({dt:.2f}s)', 'gray')}", flush=True)


class _WorkerResult(unittest.TestResult):
    """Lightweight serializable collector used inside parallel worker processes."""

    def __init__(self) -> None:
        super().__init__()
        self.events: list[tuple[str, str, float, str]] = []
        self.fail_items: list[tuple[str, str]] = []
        self.err_items: list[tuple[str, str]] = []
        self._t0: float = 0.0

    def startTest(self, test: unittest.TestCase) -> None:
        super().startTest(test)
        self._t0 = time.perf_counter()

    def addSuccess(self, test: unittest.TestCase) -> None:
        super().addSuccess(test)
        self.events.append(("ok", test.id(), time.perf_counter() - self._t0, ""))

    def addSkip(self, test: unittest.TestCase, reason: str) -> None:
        super().addSkip(test, reason)
        self.events.append(("skip", test.id(), time.perf_counter() - self._t0, str(reason)))

    def addFailure(self, test: unittest.TestCase, err) -> None:
        super().addFailure(test, err)
        tb = self._exc_info_to_string(err, test)
        self.events.append(("fail", test.id(), time.perf_counter() - self._t0, ""))
        self.fail_items.append((test.id(), tb))

    def addError(self, test: unittest.TestCase, err) -> None:
        super().addError(test, err)
        tb = self._exc_info_to_string(err, test)
        self.events.append(("err", test.id(), time.perf_counter() - self._t0, ""))
        self.err_items.append((test.id(), tb))


def _run_module_worker(mod_name: str, tests_dir: str, root_dir: str, test_ids: list[str] | None = None) -> dict:
    """Execute a single test module (or filtered test IDs) in an isolated worker process."""
    for p_dir in (tests_dir, root_dir):
        if p_dir not in sys.path:
            sys.path.insert(0, p_dir)
    loader = unittest.TestLoader()
    if test_ids:
        suite = loader.loadTestsFromNames(test_ids)
    else:
        suite = loader.discover(start_dir=tests_dir, pattern=f"{mod_name}.py")
    res = _WorkerResult()
    buf = io.StringIO()
    t0 = time.perf_counter()
    with redirect_stdout(buf), redirect_stderr(buf):
        suite.run(res)
    wall = time.perf_counter() - t0
    ok_n = sum(1 for st, *_ in res.events if st == "ok")
    skip_n = sum(1 for st, *_ in res.events if st == "skip")
    fail_n = sum(1 for st, *_ in res.events if st == "fail")
    err_n = sum(1 for st, *_ in res.events if st == "err")
    return {
        "module": mod_name,
        "category": _module_category(mod_name),
        "ok": ok_n,
        "skip": skip_n,
        "fail": fail_n,
        "err": err_n,
        "time": sum(dt for _, _, dt, _ in res.events) or wall,
        "tests_run": res.testsRun,
        "events": res.events,
        "failures": res.fail_items,
        "errors": res.err_items,
    }


_CHUNK_THRESHOLD = 6
_CHUNK_SIZE = 5


def _build_work_chunks(suite: unittest.TestSuite, *, filtered: bool = False) -> list[tuple[str, list[str] | None]]:
    """Split large test modules into balanced test-ID chunks while keeping setUpClass classes intact."""
    mod_cases: dict[str, list[unittest.TestCase]] = {}
    for tc in _iter_test_cases(suite):
        m = tc.__class__.__module__.split(".")[-1]
        mod_cases.setdefault(m, []).append(tc)

    ordered_mods = sorted(mod_cases.keys(), key=lambda m: (-len(mod_cases[m]), m))
    chunks: list[tuple[str, list[str] | None]] = []
    for mod in ordered_mods:
        cases = mod_cases[mod]
        if len(cases) <= _CHUNK_THRESHOLD:
            chunks.append((mod, [tc.id() for tc in cases] if filtered else None))
            continue
        base_setup = getattr(unittest.TestCase.setUpClass, "__func__", unittest.TestCase.setUpClass)
        base_teardown = getattr(unittest.TestCase.tearDownClass, "__func__", unittest.TestCase.tearDownClass)
        has_class_fixture = any(
            getattr(getattr(tc.__class__, "setUpClass", None), "__func__", None) is not base_setup
            or getattr(getattr(tc.__class__, "tearDownClass", None), "__func__", None) is not base_teardown
            for tc in cases
        )
        if has_class_fixture:
            chunks.append((mod, [tc.id() for tc in cases] if filtered else None))
            continue
        ids = [tc.id() for tc in cases]
        for i in range(0, len(ids), _CHUNK_SIZE):
            chunks.append((mod, ids[i : i + _CHUNK_SIZE]))
    return chunks


def _resolve_jobs(requested: int, work_count: int) -> int:
    if work_count <= 1:
        return 1
    if requested > 0:
        return min(requested, work_count)
    env_raw = (os.environ.get("AZU_TEST_JOBS") or "").strip()
    if env_raw.isdigit() and int(env_raw) > 0:
        return min(int(env_raw), work_count)
    cpu = os.cpu_count() or 1
    return min(work_count, max(1, cpu), 6)


def _print_module_events(mod: str, cat_name: str, events: list[tuple[str, str, float, str]], quiet: bool) -> None:
    if not quiet:
        print(f"\n{styled(f'-- [{cat_name}] {mod} --', 'cyan', 'bold')}", flush=True)
    for st, tid, dt, extra in events:
        if st == "ok" and not quiet:
            print(f"  {styled('OK  ', 'green', 'bold')} {tid} {styled(f'({dt:.2f}s)', 'gray')}", flush=True)
        elif st == "skip":
            print(f"  {styled('SKIP', 'yellow', 'bold')} {tid} ({extra})", flush=True)
        elif st == "fail":
            print(f"  {styled('FAIL', 'red', 'bold')} {tid} {styled(f'({dt:.2f}s)', 'gray')}", flush=True)
        elif st == "err":
            print(f"  {styled('ERR ', 'red', 'bold')} {tid} {styled(f'({dt:.2f}s)', 'gray')}", flush=True)


def _run_parallel_modules(
    chunks: list[tuple[str, list[str] | None]],
    tests_dir: str,
    root_dir: str,
    jobs: int,
    quiet: bool,
    on_progress=None,
) -> tuple[dict[str, dict], int, int, list[tuple[str, str]], list[tuple[str, str]]]:
    module_stats: dict[str, dict] = {}
    pending_chunks: dict[str, int] = {}
    buffered_events: dict[str, list[tuple[str, str, float, str]]] = {}
    for mod, _ in chunks:
        pending_chunks[mod] = pending_chunks.get(mod, 0) + 1
    failures_and_errors: list[tuple[str, str]] = []
    skip_reasons: list[tuple[str, str]] = []
    tests_run = 0
    skipped = 0
    done_ok = 0
    done_fail = 0
    done_chunks = 0
    with ProcessPoolExecutor(max_workers=jobs) as pool:
        futs = {
            pool.submit(_run_module_worker, mod, tests_dir, root_dir, tids): mod
            for mod, tids in chunks
        }
        for fut in as_completed(futs):
            rec = fut.result()
            mod = rec["module"]
            st = module_stats.setdefault(
                mod,
                {"category": rec["category"], "ok": 0, "skip": 0, "fail": 0, "err": 0, "time": 0.0, "tests": []},
            )
            st["ok"] += rec["ok"]
            st["skip"] += rec["skip"]
            st["fail"] += rec["fail"]
            st["err"] += rec["err"]
            st["time"] += rec["time"]
            tests_run += rec["tests_run"]
            skipped += rec["skip"]
            failures_and_errors.extend(rec["failures"])
            failures_and_errors.extend(rec["errors"])
            buffered_events.setdefault(mod, []).extend(rec["events"])
            for st_ev, tid_ev, dt_ev, reason_ev in rec["events"]:
                entry = {"id": tid_ev, "status": st_ev, "time": round(float(dt_ev or 0.0), 3)}
                if reason_ev:
                    entry["reason"] = reason_ev
                st["tests"].append(entry)
                if st_ev == "skip":
                    skip_reasons.append((tid_ev, reason_ev))
            done_ok += rec["ok"]
            done_fail += rec["fail"] + rec["err"]
            done_chunks += 1
            if callable(on_progress):
                on_progress(mod, tests_run, done_ok, done_fail, skipped, done_chunks)
            pending_chunks[mod] -= 1
            if pending_chunks[mod] == 0:
                evs = sorted(buffered_events.pop(mod, []), key=lambda e: e[1])
                _print_module_events(mod, st["category"], evs, quiet)
    return module_stats, tests_run, skipped, failures_and_errors, skip_reasons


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
    ap.add_argument("-k", "--keyword", default="", help="Filter tests by module/class/method substring")
    ap.add_argument("--lf", "--last-failed", dest="last_failed", action="store_true", help="Re-run only tests that failed in the previous run")
    ap.add_argument("--no-preflight", action="store_true", help="Skip fast repository integrity & sync preflight check")
    ap.add_argument("--all-tracebacks", action="store_true", help="Print every individual traceback without root-cause grouping")
    ap.add_argument("-p", "--pattern", default="test_*.py", help="Test file glob pattern (default: test_*.py)")
    ap.add_argument("-j", "--jobs", type=int, default=0, help="Parallel worker processes (0=auto, 1=sequential)")
    ap.add_argument("--no-bundle", action="store_true", help="Skip auto-bundling src/js/*.js into main.js before running tests")
    ap.add_argument("--json-report", action="store_true", help="Emit structured JSON summary to stdout (for Hub Visual Test Runner)")
    ap.add_argument("--json-progress", action="store_true", help="Stream NDJSON progress events to stdout during --json-report")
    ap.add_argument(
        "--output",
        choices=("azucout", "table", "unittest"),
        default=default_output,
        help="Output renderer: table (default, built-in table), azucout (no-emoji text mode), or unittest (stdlib).",
    )
    ap.add_argument("filter_terms", nargs="*", help="Optional positional keyword filter(s)")
    args, _ = ap.parse_known_args(argv)
    mode = args.output if args.output in ("azucout", "table", "unittest") else "table"
    icon_mode = (os.environ.get("AZU_TEST_ICON_MODE") or "text").strip().lower()

    if args.no_bundle:
        bundled_main_js = False
    elif args.json_report:
        with redirect_stdout(io.StringIO()):
            bundled_main_js = _ensure_frontend_bundle()
    else:
        bundled_main_js = _ensure_frontend_bundle()

    kw_filter = args.keyword.strip() or (" ".join(args.filter_terms).strip() if args.filter_terms else "")
    only_ids: set[str] | None = None
    if args.last_failed:
        only_ids = _load_last_failed()

    loader = unittest.TestLoader()
    raw_suite = loader.discover(start_dir=str(TESTS_DIR), pattern=args.pattern)
    suite = _group_suite(raw_suite, args.category, kw_filter, only_ids if only_ids else None)

    if args.json_report:
        is_filtered = bool(args.category or kw_filter or (args.last_failed and only_ids))
        work_chunks = _build_work_chunks(suite, filtered=is_filtered)
        jobs = _resolve_jobs(args.jobs, len(work_chunks))
        total_tests = suite.countTestCases()
        t0 = time.perf_counter()
        module_stats: dict[str, dict] = {}
        tests_run = 0
        skipped = 0
        fail_err_list: list[tuple[str, str]] = []
        skip_reasons: list[tuple[str, str]] = []
        real_stdout = sys.stdout
        stream_prog = bool(args.json_progress)

        def _emit_prog(obj: dict) -> None:
            if not stream_prog:
                return
            try:
                real_stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
                real_stdout.flush()
            except OSError:
                pass

        if stream_prog:
            _emit_prog({
                "event": "start",
                "total_tests": total_tests,
                "total_chunks": len(work_chunks),
                "jobs": jobs,
            })

        def _on_prog(mod: str, done_t: int, ok_n: int, fail_n: int, skip_n: int, done_c: int) -> None:
            _emit_prog({
                "event": "progress",
                "module": mod,
                "done_tests": done_t,
                "total_tests": total_tests,
                "done_chunks": done_c,
                "total_chunks": len(work_chunks),
                "passed": ok_n,
                "failed": fail_n,
                "skipped": skip_n,
                "elapsed": round(time.perf_counter() - t0, 2),
            })

        if total_tests > 0:
            used_parallel = False
            sink = io.StringIO()
            with redirect_stdout(sink):
                if jobs > 1:
                    try:
                        module_stats, tests_run, skipped, fail_err_list, skip_reasons = _run_parallel_modules(
                            work_chunks, str(TESTS_DIR), str(ROOT), jobs, True,
                            on_progress=_on_prog if stream_prog else None,
                        )
                        used_parallel = True
                    except (OSError, PermissionError):
                        used_parallel = False
                if not used_parallel:
                    result = CoutTestResult(quiet=True, on_progress=_on_prog if stream_prog else None)
                    suite.run(result)
                    module_stats = result.module_stats
                    tests_run = result.testsRun
                    skipped = len(result.skipped)
                    skip_reasons = [(t.id(), r) for t, r in result.skipped]
                    fail_err_list = [(t.id(), tb) for t, tb in result.failures + result.errors]
        wall_time = round(time.perf_counter() - t0, 3)
        _save_last_failed([tid for tid, _ in fail_err_list], full_run=not is_filtered)
        ordered = sorted(module_stats.items(), key=lambda kv: (_category_rank(kv[1]["category"]), kv[0]))
        modules_out = [
            {
                "category": st["category"],
                "module": mod,
                "ok": st["ok"],
                "skip": st["skip"],
                "fail": st["fail"],
                "err": st["err"],
                "time": round(st["time"], 3),
                "tests": sorted(st.get("tests") or [], key=lambda t: t["id"]),
            }
            for mod, st in ordered
        ]
        passed_n = sum(m["ok"] for m in modules_out)
        fail_n = sum(m["fail"] for m in modules_out)
        err_n = sum(m["err"] for m in modules_out)
        cats = list(dict.fromkeys(m["category"] for m in modules_out))
        payload = {
            "ok": not fail_err_list,
            "exit_code": 1 if fail_err_list else 0,
            "wall_time": wall_time,
            "jobs": jobs,
            "chunks": len(work_chunks),
            "tests_run": tests_run,
            "passed": passed_n,
            "skipped": skipped,
            "failed": fail_n,
            "errors": err_n,
            "categories": cats,
            "modules": modules_out,
            "failures": [{"id": tid, "traceback": tb} for tid, tb in fail_err_list],
            "skip_reasons": [{"id": tid, "reason": rsn} for tid, rsn in skip_reasons],
        }
        if stream_prog:
            payload["event"] = "done"
        print(json.dumps(payload, ensure_ascii=False), flush=True)
        return payload["exit_code"]

    if mode == "unittest":
        print(f"[Output: unittest] Tests dir: {TESTS_DIR}", flush=True)
        res = unittest.TextTestRunner(stream=sys.stdout, verbosity=2 if args.verbose else 1).run(suite)
        return 0 if res.wasSuccessful() else 1

    cout, styled, BACKEND_TAG = _init_cout(mode, icon_mode)
    cout.stage("AZUSTOCK SITE UNIT TESTS", f"Engine: {BACKEND_TAG}", icon_key="stage")

    if not args.no_preflight:
        for w in _run_preflight_checks():
            cout.warn(f"[Preflight] {w}")

    if args.last_failed and not only_ids:
        cout.info("No previously failed tests recorded — running full discovered suite.")

    is_filtered = bool(args.category or kw_filter or (args.last_failed and only_ids))
    work_chunks = _build_work_chunks(suite, filtered=is_filtered)

    jobs = _resolve_jobs(args.jobs, len(work_chunks))
    total_tests = suite.countTestCases()
    cat_note = f" | Filter: {args.category}" if args.category else ""
    kw_note = f" | Keyword: {kw_filter}" if kw_filter else ""
    lf_note = f" | Last-Failed: {len(only_ids)}" if (args.last_failed and only_ids) else ""
    par_note = f" | Parallel: {jobs} workers" if jobs > 1 else ""
    cout.info(f"Tests dir: {TESTS_DIR} | Discovered {total_tests} test(s){cat_note}{kw_note}{lf_note}{par_note}")
    if bundled_main_js:
        cout.info("Auto-bundled main.js from src/js/*.js")

    if total_tests == 0:
        cout.warn("No tests matched the current filter.")
        return 0

    module_stats: dict[str, dict] = {}
    tests_run = 0
    skipped = 0
    fail_err_list: list[tuple[str, str]] = []
    skip_reasons: list[tuple[str, str]] = []
    used_parallel = False

    with cout.timer("Total Duration", icon_key="timer"):
        if jobs > 1:
            try:
                module_stats, tests_run, skipped, fail_err_list, skip_reasons = _run_parallel_modules(
                    work_chunks, str(TESTS_DIR), str(ROOT), jobs, args.quiet
                )
                used_parallel = True
            except (OSError, PermissionError):
                used_parallel = False
        if not used_parallel:
            result = CoutTestResult(quiet=args.quiet)
            suite.run(result)
            module_stats = result.module_stats
            tests_run = result.testsRun
            skipped = len(result.skipped)
            skip_reasons = [(t.id(), r) for t, r in result.skipped]
            fail_err_list = [(t.id(), tb) for t, tb in result.failures + result.errors]

    cout.table(
        headers=["Category", "Module", "Passed", "Skipped", "Failed", "Errors", "Duration"],
        rows=_build_summary_rows(module_stats),
        title="Category & Module Summary",
        aligns=["left", "left", "right", "right", "right", "right", "right"],
    )
    _print_skip_breakdown(skip_reasons)

    _save_last_failed([tid for tid, _ in fail_err_list], full_run=not is_filtered)

    if fail_err_list:
        fail_n = sum(st["fail"] for st in module_stats.values())
        err_n = sum(st["err"] for st in module_stats.values())
        cout.stage("FAILURES & ERRORS", icon_key="error")
        _print_grouped_failures(fail_err_list, all_tracebacks=args.all_tracebacks)
        cout.error(f"Ran {tests_run} test(s): {fail_n} failed, {err_n} errors, {skipped} skipped (re-run with --lf)")
        return 1

    cout.success(f"All {tests_run} test(s) passed ({skipped} skipped)", icon_key="success")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
