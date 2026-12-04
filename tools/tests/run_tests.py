"""使用 tools.common.cout（優先橋接 azucout）呈現結構化單元測試報表的執行器。"""
import argparse
import os
import sys
import time
import unittest
from collections import defaultdict
from pathlib import Path

from tools.common.cout import AZUCOUT_AVAILABLE, COUT_BACKEND, Cout, cout as _default_cout, styled


def _select_cout(mode: str):
    if mode == 'azucout' and AZUCOUT_AVAILABLE:
        return _default_cout, 'azucout'
    if mode == 'table':
        return Cout(), '內建表格'
    return _default_cout, ('azucout' if AZUCOUT_AVAILABLE else f'{COUT_BACKEND} fallback')


class CoutTestResult(unittest.TestResult):
    def __init__(self, *, verbose: bool = False, reporter=None):
        super().__init__()
        self.verbose = verbose
        self.reporter = reporter or _default_cout
        self.module_stats = defaultdict(lambda: {'ok': 0, 'skip': 0, 'fail': 0, 'err': 0, 'time': 0.0})
        self._test_t0 = {}

    def _mod_name(self, test) -> str:
        return test.__class__.__module__.split('.')[-1]

    def startTest(self, test):
        super().startTest(test)
        mod = self._mod_name(test)
        if getattr(self, '_current_mod', None) != mod:
            self._current_mod = mod
            print(f"▶ 執行模組：{mod} ...", flush=True)
        self._test_t0[test.id()] = time.perf_counter()

    def _elapsed(self, test) -> float:
        t0 = self._test_t0.pop(test.id(), None)
        return (time.perf_counter() - t0) if t0 is not None else 0.0

    def addSuccess(self, test):
        super().addSuccess(test)
        dt = self._elapsed(test)
        st = self.module_stats[self._mod_name(test)]
        st['ok'] += 1
        st['time'] += dt
        if self.verbose:
            self.reporter.info(f"OK   {test.id()} ({dt:.2f}s)", icon_key='success', indent=1)

    def addSkip(self, test, reason):
        super().addSkip(test, reason)
        dt = self._elapsed(test)
        st = self.module_stats[self._mod_name(test)]
        st['skip'] += 1
        st['time'] += dt
        if self.verbose:
            self.reporter.skip(f"SKIP {test.id()} — {reason}", indent=1)

    def addFailure(self, test, err):
        super().addFailure(test, err)
        dt = self._elapsed(test)
        st = self.module_stats[self._mod_name(test)]
        st['fail'] += 1
        st['time'] += dt
        self.reporter.error(f"FAIL {test.id()} ({dt:.2f}s)", indent=1)

    def addError(self, test, err):
        super().addError(test, err)
        dt = self._elapsed(test)
        st = self.module_stats[self._mod_name(test)]
        st['err'] += 1
        st['time'] += dt
        self.reporter.error(f"ERR  {test.id()} ({dt:.2f}s)", indent=1)


def main(argv=None) -> int:
    default_output = (os.environ.get('AZU_TEST_OUTPUT') or 'azucout').strip().lower()
    if default_output not in ('azucout', 'table', 'unittest'):
        default_output = 'azucout'

    parser = argparse.ArgumentParser(description='Azustock Python 單元測試執行器（支援 azucout／表格／unittest 輸出）')
    parser.add_argument('-v', '--verbose', action='store_true', help='顯示每一項通過與略過的測試')
    parser.add_argument('-p', '--pattern', default='test_*.py', help='測試檔案比對樣式（預設 test_*.py）')
    parser.add_argument(
        '--output',
        choices=('azucout', 'table', 'unittest'),
        default=default_output,
        help='輸出引擎：azucout（預設）、table（內建表格）、unittest（Python 原生輸出）',
    )
    args = parser.parse_args(argv)

    tests_dir = Path(__file__).resolve().parent
    loader = unittest.defaultTestLoader
    suite = loader.discover(str(tests_dir), pattern=args.pattern)

    if args.output == 'unittest':
        print(f"[輸出引擎：原生 unittest] 測試目錄：{tests_dir}", flush=True)
        res = unittest.TextTestRunner(stream=sys.stdout, verbosity=2 if args.verbose else 1).run(suite)
        return 0 if res.wasSuccessful() else 1

    reporter, backend_tag = _select_cout(args.output)
    reporter.stage('Python 單元測試', f'輸出引擎：{backend_tag}', icon_key='rocket')
    result = CoutTestResult(verbose=args.verbose, reporter=reporter)

    with reporter.timer('測試總耗時', icon_key='timer'):
        suite.run(result)

    rows = []
    for mod in sorted(result.module_stats):
        st = result.module_stats[mod]
        rows.append([
            mod,
            styled(st['ok'], 'green', 'bold') if st['ok'] else styled(0, 'gray'),
            styled(st['skip'], 'yellow') if st['skip'] else styled(0, 'gray'),
            styled(st['fail'], 'red', 'bold') if st['fail'] else styled(0, 'gray'),
            styled(st['err'], 'red', 'bold') if st['err'] else styled(0, 'gray'),
            f"{st['time']:.2f}s",
        ])
    reporter.table(
        headers=['測試模組', '通過', '略過', '失敗', '錯誤', '耗時'],
        rows=rows,
        title='各模組測試統計',
        aligns=['left', 'right', 'right', 'right', 'right', 'right'],
    )

    if result.failures or result.errors:
        reporter.stage('失敗與錯誤詳情', icon_key='error')
        for test, tb in result.failures + result.errors:
            reporter.error(test.id())
            print(tb, flush=True)
        reporter.error(
            f"共執行 {result.testsRun} 項：失敗 {len(result.failures)}、錯誤 {len(result.errors)}、略過 {len(result.skipped)}"
        )
        return 1

    reporter.success(
        f"共執行 {result.testsRun} 項全數通過（略過 {len(result.skipped)} 項）",
        icon_key='party',
    )
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
