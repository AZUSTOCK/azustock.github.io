"""本地測試參數共用引擎（供 generate_projects.py 與 site_config_editor.py 共用，不動 site_config.json）。"""
import argparse
import json
from pathlib import Path
import re

from tools.common.build_cache import atomic_write, file_lock
from tools.common.cout import cout
from tools.common.paths import BUILD_LOCK_REL, ROOT_DIR
from tools.config import site_config as sc

BOOL_DEBUG_FLAGS = (
    ("force_fail", "DEBUG_FORCE_FETCH_FAIL"),
    ("force_pwa", "DEBUG_FORCE_PWA"),
    ("force_override", "DEBUG_FORCE_OVERRIDE"),
    ("force_touch", "DEBUG_FORCE_TOUCH"),
    ("force_revert", "DEBUG_FORCE_REVERT"),
)


def read_real_version(root=ROOT_DIR) -> str:
    ver_path = Path(root) / 'version.json'
    if ver_path.is_file():
        try:
            data = json.loads(ver_path.read_text(encoding='utf-8-sig'))
            if isinstance(data, dict) and isinstance(data.get('version'), str) and data['version'].strip():
                return data['version'].strip()
        except (OSError, ValueError):
            pass
    return ''


def read_local_debug_state(root=ROOT_DIR, config_path=None):
    root = Path(root)
    jp = root / 'main.js'
    if not jp.is_file():
        raise FileNotFoundError(f'找不到 {jp}')
    js = jp.read_text(encoding='utf-8')
    cfg = sc.load_config(config_path) if config_path else sc.load_config(root / 'tools' / 'config' / 'site_config.json')

    def _get_int(pattern, default=0):
        m = re.search(pattern, js)
        return int(m.group(1)) if m else default

    def _get_bool(flag):
        m = re.search(rf'window\.{flag}\s*=\s*(true|false)', js)
        return bool(m and m.group(1) == 'true')

    cd_match = re.search(r'window\.DEBUG_BG_COOLDOWN_MS\s*=\s*(null|\d+)', js)
    bg_cooldown = None if (not cd_match or cd_match.group(1) == 'null') else int(cd_match.group(1))
    ver_match = re.search(r'\bVERSION\s*:\s*"([^"\n]+)"', js)
    cur_ver = ver_match.group(1) if ver_match else ''
    real_ver = read_real_version(root) or cur_ver

    state = {
        'delay_ms': _get_int(r'DEBUG_FETCH_DELAY:\s*(\d+)', 0),
        'fetch_timeout_ms': _get_int(r'window\.DEBUG_FETCH_TIMEOUT\s*=\s*(\d+)', 0),
        'bg_cooldown_ms': bg_cooldown,
        'current_version': cur_ver,
        'real_version': real_ver,
        'expire_days': _get_int(r'TAG_EXPIRE_DAYS:\s*(\d+)', cfg['status']['expire_days']),
        'default_expire_days': cfg['status']['expire_days'],
    }
    for key, flag in BOOL_DEBUG_FLAGS:
        state[key] = _get_bool(flag)
    pm = re.search(r"window\.DEBUG_FORCE_PWA_PROMPT\s*=\s*['\"]([^'\"]*)['\"]", js)
    raw_prompt = pm.group(1) if pm else ''
    state['force_pwa_prompt'] = raw_prompt if raw_prompt in ('native', 'ios') else ''
    return state


def apply_local_debug_overrides(
    js_path='main.js',
    *,
    delay_ms=None,
    force_fail=False,
    force_pwa=False,
    force_pwa_prompt='',
    fetch_timeout_ms=None,
    bg_cooldown_ms=None,
    force_override=False,
    force_touch=False,
    force_revert=False,
    debug_version=None,
    expire_days=None,
    ci=False,
    hash_memo=None,
):
    """套用本地測試覆寫至 main.js（不動 site_config.json）；一般建置與 CI 一律還原安全值。"""
    jp = Path(js_path)
    js_content = jp.read_text(encoding='utf-8')
    new_js = js_content
    applied = []

    if ci:
        delay_ms = 0
        force_fail = False
        force_pwa = False
        force_pwa_prompt = ''
        fetch_timeout_ms = 0
        bg_cooldown_ms = None
        force_override = False
        force_touch = False
        force_revert = False
        debug_version = None
        expire_days = None

    if delay_ms is not None:
        clean_delay = max(0, int(delay_ms))
        new_js, count = re.subn(r'(DEBUG_FETCH_DELAY:\s*)\d+', rf'\g<1>{clean_delay}', new_js, count=1)
        if count == 0:
            raise ValueError(f"在 {jp} 找不到 DEBUG_FETCH_DELAY 欄位。")
        if not ci and clean_delay > 0:
            applied.append(f"DEBUG_FETCH_DELAY={clean_delay}ms")

    bool_values = {
        'force_fail': force_fail,
        'force_pwa': force_pwa,
        'force_override': force_override,
        'force_touch': force_touch,
        'force_revert': force_revert,
    }
    for key, flag_name in BOOL_DEBUG_FLAGS:
        val = bool(bool_values[key])
        literal = 'true' if val else 'false'
        new_js, cnt = re.subn(rf'(window\.{flag_name}\s*=\s*)(?:true|false)', rf'\g<1>{literal}', new_js, count=1)
        if val:
            if cnt == 0:
                raise ValueError(f"在 {jp} 找不到 window.{flag_name} 欄位。")
            applied.append(f"{flag_name}=true")

    clean_pwa_prompt = str(force_pwa_prompt or '').strip().lower()
    if clean_pwa_prompt not in ('', 'native', 'ios'):
        raise ValueError(f"無效的 DEBUG_FORCE_PWA_PROMPT 值：{force_pwa_prompt!r}")
    new_js, pp_cnt = re.subn(
        r"(window\.DEBUG_FORCE_PWA_PROMPT\s*=\s*)(?:'[^']*'|\"[^\"]*\")",
        rf"\g<1>'{clean_pwa_prompt}'",
        new_js,
        count=1,
    )
    if clean_pwa_prompt:
        if pp_cnt == 0:
            raise ValueError(f"在 {jp} 找不到 window.DEBUG_FORCE_PWA_PROMPT 欄位。")
        applied.append(f"DEBUG_FORCE_PWA_PROMPT={clean_pwa_prompt}")

    clean_timeout = max(0, int(fetch_timeout_ms)) if fetch_timeout_ms is not None else 0
    new_js, to_cnt = re.subn(r'(window\.DEBUG_FETCH_TIMEOUT\s*=\s*)\d+', rf'\g<1>{clean_timeout}', new_js, count=1)
    if fetch_timeout_ms is not None and clean_timeout > 0:
        if to_cnt == 0:
            raise ValueError(f"在 {jp} 找不到 window.DEBUG_FETCH_TIMEOUT 欄位。")
        applied.append(f"DEBUG_FETCH_TIMEOUT={clean_timeout}ms")

    cooldown_literal = str(max(0, int(bg_cooldown_ms))) if (bg_cooldown_ms is not None and str(bg_cooldown_ms).strip() != '') else 'null'
    new_js, cd_cnt = re.subn(r'(window\.DEBUG_BG_COOLDOWN_MS\s*=\s*)(?:null|\d+)', rf'\g<1>{cooldown_literal}', new_js, count=1)
    if cooldown_literal != 'null':
        if cd_cnt == 0:
            raise ValueError(f"在 {jp} 找不到 window.DEBUG_BG_COOLDOWN_MS 欄位。")
        applied.append(f"DEBUG_BG_COOLDOWN_MS={cooldown_literal}ms")

    if expire_days is not None and str(expire_days).strip() != '':
        clean_days = max(0, int(expire_days))
        new_js, days_count = re.subn(r'(TAG_EXPIRE_DAYS:\s*)\d+', rf'\g<1>{clean_days}', new_js, count=1)
        if days_count == 0:
            raise ValueError(f"在 {jp} 找不到 TAG_EXPIRE_DAYS 欄位。")
        applied.append(f"TAG_EXPIRE_DAYS={clean_days}天")

    if debug_version:
        clean_ver = str(debug_version).strip()
        if any(ch.isspace() or ch in '<>"\'&\\' for ch in clean_ver):
            raise ValueError('版本號包含不合法字元。')
        new_js, vc = re.subn(r'(\bVERSION\s*:\s*)"[^"\n]+"', lambda m: m.group(1) + json.dumps(clean_ver), new_js, count=1)
        if vc == 0:
            raise ValueError(f"在 {jp} 找不到 CONFIG.VERSION 欄位。")
        applied.append(f"CONFIG.VERSION={clean_ver}")

    if new_js != js_content:
        atomic_write(jp, new_js, *([hash_memo] if hash_memo is not None else []))
    return applied, new_js


def apply_and_maybe_minify(root, body: dict, *, lock_path=None, config_path=None):
    root = Path(root)
    jp = root / 'main.js'
    lock = Path(lock_path) if lock_path else (root / BUILD_LOCK_REL)
    minified = False
    minify_note = ''
    with file_lock(lock):
        _, new_js = apply_local_debug_overrides(
            jp,
            delay_ms=0 if (body.get('delay_ms') is None or str(body.get('delay_ms')).strip() == '') else body.get('delay_ms'),
            force_fail=bool(body.get('force_fail')),
            force_pwa=bool(body.get('force_pwa')),
            force_pwa_prompt=str(body.get('force_pwa_prompt') or '').strip().lower(),
            fetch_timeout_ms=0 if (body.get('fetch_timeout_ms') is None or str(body.get('fetch_timeout_ms')).strip() == '') else body.get('fetch_timeout_ms'),
            bg_cooldown_ms=body.get('bg_cooldown_ms'),
            force_override=bool(body.get('force_override')),
            force_touch=bool(body.get('force_touch')),
            force_revert=bool(body.get('force_revert')),
            debug_version=str(body.get('debug_version') or '').strip() or None,
            expire_days=body.get('expire_days'),
        )
        if bool(body.get('minify')):
            try:
                import rjsmin  # type: ignore
                atomic_write(root / 'main.min.js', rjsmin.jsmin(new_js))
                minified = True
            except Exception as exc:
                minify_note = f'未更新 main.min.js（{exc}）'
    return {'debug': read_local_debug_state(root, config_path=config_path), 'minified': minified, 'minify_note': minify_note}


def reset_local_debug_overrides(root=ROOT_DIR, *, minify: bool = False, lock_path=None, config_path=None):
    root = Path(root)
    cfg = sc.load_config(config_path) if config_path else sc.load_config(root / 'tools' / 'config' / 'site_config.json')
    return apply_and_maybe_minify(
        root,
        {
            'delay_ms': cfg['frontend']['DEBUG_FETCH_DELAY'],
            'fetch_timeout_ms': 0,
            'bg_cooldown_ms': None,
            'force_fail': False,
            'force_pwa': False,
            'force_pwa_prompt': '',
            'force_override': False,
            'force_touch': False,
            'force_revert': False,
            'expire_days': cfg['status']['expire_days'],
            'debug_version': read_real_version(root),
            'minify': minify,
        },
        lock_path=lock_path,
        config_path=config_path,
    )


def parse_cli_args(argv=None):
    parser = argparse.ArgumentParser(description="Azustock 全站建置與資源打包工具")
    parser.add_argument("--debug-delay", type=int, default=None, metavar="MS", help="本地測試：設定 DEBUG_FETCH_DELAY (毫秒)")
    parser.add_argument("--debug-fail", action="store_true", help="本地測試：模擬文章／日誌載入失敗")
    parser.add_argument("--debug-pwa", action="store_true", help="本地測試：模擬 PWA 模式（下拉重整／PDF／影片／樣式）")
    parser.add_argument("--debug-pwa-prompt", choices=("", "native", "ios"), default="", help="本地測試：強制顯示 PWA 安裝提示橫幅（native / ios）")
    parser.add_argument("--debug-timeout", type=int, default=None, metavar="MS", help="本地測試：覆寫 Fetch 逾時時間 (毫秒，預設 8000)")
    parser.add_argument("--debug-cooldown", type=int, default=None, metavar="MS", help="本地測試：覆寫背景更新檢查冷卻 (毫秒，0 代表無冷卻)")
    parser.add_argument("--debug-override", action="store_true", help="本地測試：啟動即啟用 system-override-active（隱藏內容解封）")
    parser.add_argument("--debug-touch", action="store_true", help="本地測試：強制啟用 is-touch-device 觸控裝置模式")
    parser.add_argument("--debug-revert", action="store_true", help="本地測試：模擬重啟回退上限 (sys_reboot_count >= 2)")
    parser.add_argument("--debug-version", type=str, default=None, metavar="VER", help="本地測試：暫時覆寫 main.js 的 CONFIG.VERSION（如 U1.0.0）")
    parser.add_argument("--expire-days", type=int, default=None, metavar="DAYS", help="本地測試：暫時覆寫過期天數 TAG_EXPIRE_DAYS")
    parser.add_argument("--skip-github", action="store_true", help="本地測試：略過 GitHub API 遠端同步以加速建置")
    parser.add_argument("--skip-minify", action="store_true", help="本地測試：略過 JS/CSS 壓縮與正式 index.html 輸出")
    return parser.parse_args(argv)


def prompt_local_debug_menu(cout_obj=cout, default_expire_days=14):
    """互動選單 [5] 本地測試模式提問，回傳設定字典。"""
    cout_obj.info("\n-- 本地測試模式設定（直接按 Enter 維持預設；也可用 start_config_editor.bat 網頁勾選）--", icon_key='config')

    def _ask_int(msg):
        raw = input(msg).strip()
        if not raw:
            return None
        try:
            return max(0, int(raw))
        except ValueError:
            cout_obj.warn(f"輸入值 {raw!r} 無效，已略過。")
            return None

    def _ask_bool(msg):
        return input(msg).strip().lower() in ('y', 'yes', '1')

    return {
        'delay_ms': _ask_int("  [1] DEBUG_FETCH_DELAY 載入延遲毫秒 (預設 0，例如 3000): "),
        'fetch_timeout_ms': _ask_int("  [2] DEBUG_FETCH_TIMEOUT 逾時毫秒 (預設 8000，留空略過): "),
        'force_fail': _ask_bool("  [3] 模擬文章／日誌載入失敗 (DEBUG_FORCE_FETCH_FAIL) [y/N]: "),
        'debug_version': input("  [4] 模擬前端舊版號 CONFIG.VERSION (留空略過，例如 U1.0.0): ").strip() or None,
        'force_revert': _ask_bool("  [5] 模擬重啟回退上限 (DEBUG_FORCE_REVERT，測落後版本提示) [y/N]: "),
        'bg_cooldown_ms': _ask_int("  [6] 背景更新冷卻毫秒 (預設 300000，輸入 0 代表無冷卻，留空略過): "),
        'force_pwa': _ask_bool("  [7] 模擬 PWA 模式 (DEBUG_FORCE_PWA) [y/N]: "),
        'force_touch': _ask_bool("  [8] 強制觸控裝置模式 (DEBUG_FORCE_TOUCH) [y/N]: "),
        'force_override': _ask_bool("  [9] 啟動自動解封隱藏內容 (DEBUG_FORCE_OVERRIDE) [y/N]: "),
        'expire_days': _ask_int(f" [10] 暫時覆寫過期天數 TAG_EXPIRE_DAYS (預設 {default_expire_days}，留空略過): "),
        'skip_github': _ask_bool(" [11] 略過 GitHub API 遠端同步以加速建置 [y/N]: "),
        'skip_minify': _ask_bool(" [12] 略過 JS/CSS 壓縮與正式 index.html 輸出 [y/N]: "),
    }


def build_debug_opts(cli_args, *, ci: bool = False):
    """將 CLI 參數整理為本地測試設定字典；CI 環境一律強制關閉會修改 main.js 的測試旗標。"""
    return {
        'delay_ms': None if ci else cli_args.debug_delay,
        'force_fail': False if ci else bool(cli_args.debug_fail),
        'force_pwa': False if ci else bool(cli_args.debug_pwa),
        'force_pwa_prompt': '' if ci else str(getattr(cli_args, 'debug_pwa_prompt', '') or '').strip().lower(),
        'fetch_timeout_ms': None if ci else cli_args.debug_timeout,
        'bg_cooldown_ms': None if ci else cli_args.debug_cooldown,
        'force_override': False if ci else bool(cli_args.debug_override),
        'force_touch': False if ci else bool(cli_args.debug_touch),
        'force_revert': False if ci else bool(cli_args.debug_revert),
        'debug_version': None if ci else cli_args.debug_version,
        'expire_days': None if ci else cli_args.expire_days,
        'skip_github': bool(cli_args.skip_github),
        'skip_minify': False if ci else bool(cli_args.skip_minify),
    }
