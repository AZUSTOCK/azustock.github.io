"""使用 tools.common.cout（優先橋接 azucout）呈現結構化單元測試報表的執行器。"""
import argparse
import sys
import time
import unittest
from collections import defaultdict
from pathlib import Path

from tools.common.cout import AZUCOUT_AVAILABLE, COUT_BACKEND, cout, styled


class CoutTestResult(unittest.TestResult):
    def __init__(self, *, verbose: bool = False):
        super().__init__()
        self.verbose = verbose
        self.module_stats = defaultdict(lambda: {'ok': 0, 'skip': 0, 'fail': 0, 'err': 0, 'time': 0.0})
        self._test_t0 = {}

    def _mod_name(self, test) -> str:
        return test.__class__.__module__.split('.')[-1]

    def startTest(self, test):
        super().startTest(test)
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
            cout.info(f"OK   {test.id()} ({dt:.2f}s)", icon_key='success', indent=1)

    def addSkip(self, test, reason):
        super().addSkip(test, reason)
        dt = self._elapsed(test)
        st = self.module_stats[self._mod_name(test)]
        st['skip'] += 1
        st['time'] += dt
        if self.verbose:
            cout.skip(f"SKIP {test.id()} — {reason}", indent=1)

    def addFailure(self, test, err):
        super().addFailure(test, err)
        dt = self._elapsed(test)
        st = self.module_stats[self._mod_name(test)]
        st['fail'] += 1
        st['time'] += dt
        cout.error(f"FAIL {test.id()} ({dt:.2f}s)", indent=1)

    def addError(self, test, err):
        super().addError(test, err)
        dt = self._elapsed(test)
        st = self.module_stats[self._mod_name(test)]
        st['err'] += 1
        st['time'] += dt
        cout.error(f"ERR  {test.id()} ({dt:.2f}s)", indent=1)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description='Azustock Python 單元測試執行器（支援 azucout 報表輸出）')
    parser.add_argument('-v', '--verbose', action='store_true', help='顯示每一項通過與略過的測試')
    parser.add_argument('-p', '--pattern', default='test_*.py', help='測試檔案比對樣式（預設 test_*.py）')
    args = parser.parse_args(argv)

    tests_dir = Path(__file__).resolve().parent
    backend_tag = 'azucout' if AZUCOUT_AVAILABLE else f'{COUT_BACKEND} fallback'
    cout.stage('Python 單元測試', f'輸出引擎：{backend_tag}', icon_key='rocket')

    loader = unittest.defaultTestLoader
    suite = loader.discover(str(tests_dir), pattern=args.pattern)
    result = CoutTestResult(verbose=args.verbose)

    with cout.timer('測試總耗時', icon_key='timer'):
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
    cout.table(
        headers=['測試模組', '通過', '略過', '失敗', '錯誤', '耗時'],
        rows=rows,
        title='各模組測試統計',
        aligns=['left', 'right', 'right', 'right', 'right', 'right'],
    )

    if result.failures or result.errors:
        cout.stage('失敗與錯誤詳情', icon_key='error')
        for test, tb in result.failures + result.errors:
            cout.error(test.id())
            print(tb, flush=True)
        cout.error(
            f"共執行 {result.testsRun} 項：失敗 {len(result.failures)}、錯誤 {len(result.errors)}、略過 {len(result.skipped)}"
        )
        return 1

    cout.success(
        f"共執行 {result.testsRun} 項全數通過（略過 {len(result.skipped)} 項）",
        icon_key='party',
    )
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
