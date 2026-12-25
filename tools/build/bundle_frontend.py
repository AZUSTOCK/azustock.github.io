"""前端多檔原始碼（src/js/*.js）合併工具：開發多檔、發布單檔（main.js -> main.min.js）。"""
import argparse
from pathlib import Path

import sys
from pathlib import Path as _BootstrapPath
_REPO_ROOT = str(_BootstrapPath(__file__).resolve().parents[2])
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from tools.common.build_cache import atomic_write
from tools.common.cout import cout
from tools.common.paths import ROOT_DIR
from tools.common.version_bridge import load_azu_workflows_tool

JS_SRC_REL = Path('src') / 'js'
JS_CONFIG_MODULE = '01_config.js'


def _wf_bf():
    return load_azu_workflows_tool(ROOT_DIR, 'bundle_frontend')


def list_js_modules(root=ROOT_DIR) -> list[Path]:
    """依檔名順序回傳 src/js/*.js 模組清單；優先委派 azu-workflows（CI 無相鄰 repo 時降級）。"""
    wf = _wf_bf()
    if wf is not None and hasattr(wf, 'list_js_modules'):
        return wf.list_js_modules(root, src_rel=JS_SRC_REL)
    src_dir = Path(root) / JS_SRC_REL
    if not src_dir.is_dir():
        return []
    return sorted(p for p in src_dir.iterdir() if p.is_file() and p.suffix == '.js')


def has_js_modules(root=ROOT_DIR) -> bool:
    """檢查專案是否啟用 src/js/ 多檔開發結構（需包含 01_config.js）。"""
    wf = _wf_bf()
    if wf is not None and hasattr(wf, 'has_js_modules'):
        return wf.has_js_modules(root, src_rel=JS_SRC_REL, marker=JS_CONFIG_MODULE)
    return (Path(root) / JS_SRC_REL / JS_CONFIG_MODULE).is_file()


def assemble_js(root=ROOT_DIR, *, overrides: dict | None = None) -> str:
    """依序合併 src/js/*.js 內容；優先委派 azu-workflows（不插入額外標題註解）。"""
    wf = _wf_bf()
    if wf is not None and hasattr(wf, 'assemble_js'):
        try:
            return wf.assemble_js(root, src_rel=JS_SRC_REL, overrides=overrides, add_headers=False)
        except TypeError:
            pass
    modules = list_js_modules(root)
    if not modules:
        raise FileNotFoundError(f'找不到前端模組目錄或檔案：{Path(root) / JS_SRC_REL}')
    overrides = overrides or {}
    return ''.join(
        overrides[p.name] if p.name in overrides else p.read_text(encoding='utf-8')
        for p in modules
    )


def bundle_js(root=ROOT_DIR, *, check: bool = False, hash_memo=None) -> bool:
    """將 src/js/*.js 合併輸出至 main.js。check=True 時僅驗證是否同步，不寫檔。"""
    root = Path(root)
    if not has_js_modules(root):
        return False
    assembled = assemble_js(root)
    target = root / 'main.js'
    current = target.read_text(encoding='utf-8') if target.is_file() else ''
    if assembled == current:
        return False
    if check:
        raise ValueError('Stale main.js bundle: src/js/*.js 與 main.js 不同步，請執行合併。')
    memos = (hash_memo,) if hash_memo is not None else ()
    return atomic_write(target, assembled, *memos)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description='合併 src/js/*.js 至 main.js（可選同步壓縮 main.min.js）')
    parser.add_argument('--check', action='store_true', help='僅檢查 main.js 是否與 src/js/*.js 同步')
    parser.add_argument('--minify', action='store_true', help='合併後同步壓縮 main.min.js')
    args = parser.parse_args(argv)

    with cout.timer('前端模組合併'):
        changed = bundle_js(ROOT_DIR, check=args.check)
        if args.check:
            cout.skip('main.js 與 src/js/*.js 已完全同步。', indent=0)
            return 0
        if changed:
            cout.success(f'已從 {len(list_js_modules(ROOT_DIR))} 個模組重新合併 main.js', icon_key='stage')
            if args.minify:
                from tools.config.site_config import minify_assets
                written, notes = minify_assets(ROOT_DIR, js_text=(ROOT_DIR / 'main.js').read_text(encoding='utf-8'))
                if written:
                    cout.success('已同步壓縮：' + '、'.join(written), icon_key='compress')
                for note in notes:
                    cout.warn(note)
        else:
            cout.skip('main.js 已是最新，無須重新合併。', indent=0)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
