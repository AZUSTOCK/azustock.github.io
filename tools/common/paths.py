"""Canonical repository paths and shared filename/date constants; no dependency on cwd."""
from __future__ import annotations

from pathlib import Path
import re
import unicodedata

from tools.common.version_bridge import load_azu_workflows_tool

ROOT_DIR = Path(__file__).resolve().parents[2]
TOOLS_DIR = ROOT_DIR / "tools"
PROJECTS_DIR = ROOT_DIR / "projects"
API_DIR = ROOT_DIR / "api"
CACHE_REL = Path("tools") / ".cache"
BUILD_LOCK_REL = CACHE_REL / "site_build.lock"
WEBP_MANIFEST_REL = CACHE_REL / "webp_manifest.json"
INVENTORY_REL = Path("tools") / "public-site-inventory"

LOGS_DIR = ROOT_DIR / "logs"
CACHE_DIR = ROOT_DIR / CACHE_REL
CONFIG_DIR = TOOLS_DIR / "config"
INVENTORY_DIR = ROOT_DIR / INVENTORY_REL

# 統一掃描時略過的內部／備份／依賴目錄名稱
SKIP_SCAN_DIRS = frozenset({
    "backups", ".backups", ".azu-backups", ".git", "__pycache__", "node_modules",
})

# 統一日期格式正規表示式
RE_DATE_ISO = re.compile(r"^\d{4}[-/]\d{2}[-/]\d{2}$")
RE_DATE_YMD = re.compile(r"^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$")

# 統一 _ori 原圖標記比對（支援 photo_ori、_ori_photo、photo_ori2、photo_ori-v2，避免誤判 origin／original）
RE_ORI_STEM = re.compile(r"_ori(?:$|[^a-z])")

# 統一資料夾排序前綴解析（例如 01_demo -> (1, 'demo')，-2_pin -> (-2, 'pin')）
RE_FOLDER_META = re.compile(r"^(-?\d+)_+(.*)$")

RE_BRACKET_PREFIX = re.compile(r"^\[([^\]]+)\]\s*(.*)$")


def _wf_path_utils():
    return load_azu_workflows_tool(ROOT_DIR, "path_utils")


def is_ori_stem(stem: str) -> bool:
    """判定檔名主體（不含副檔名）是否帶有受保護的 _ori 原圖標記。"""
    wf = _wf_path_utils()
    if wf is not None and hasattr(wf, "is_ori_stem"):
        return wf.is_ori_stem(stem)
    return bool(RE_ORI_STEM.search(str(stem or "").lower()))


def parse_folder_meta(folder_name: str) -> tuple[int, str]:
    """解析資料夾編號前綴，回傳 (order, clean_id)；無前綴時 order 預設 999。"""
    wf = _wf_path_utils()
    if wf is not None and hasattr(wf, "parse_folder_meta"):
        return wf.parse_folder_meta(folder_name)
    match = RE_FOLDER_META.match(folder_name)
    return (int(match.group(1)), match.group(2)) if match else (999, folder_name)


def parse_folder_id(folder_name: str) -> str:
    """移除資料夾開頭數字排序前綴，回傳對外 ID。"""
    wf = _wf_path_utils()
    if wf is not None and hasattr(wf, "parse_folder_id"):
        return wf.parse_folder_id(folder_name)
    return parse_folder_meta(folder_name)[1]


def normalize_lookup_text(value: object) -> str:
    """NFKC 正規化並去除前後空白與大小寫差異，供本機工具目錄／關鍵字比對使用。"""
    wf = _wf_path_utils()
    if wf is not None and hasattr(wf, "normalize_lookup_text"):
        return wf.normalize_lookup_text(value)
    return unicodedata.normalize("NFKC", str(value)).strip().casefold()


def folder_lookup_terms(name: str) -> set[str]:
    """從資料夾名稱展開可供模糊篩選的正規化別名集合（含方括號代碼與編號前綴）。"""
    wf = _wf_path_utils()
    if wf is not None and hasattr(wf, "folder_lookup_terms"):
        return wf.folder_lookup_terms(name)
    text = normalize_lookup_text(name)
    terms = {text}
    bracket = RE_BRACKET_PREFIX.match(text)
    code = bracket[1] if bracket else text
    terms.add(code)
    if bracket and bracket[2]:
        terms.add(bracket[2])
    numbered = RE_FOLDER_META.match(code)
    if numbered:
        terms.update((numbered[1], str(int(numbered[1])), numbered[2]))
    return terms - {""}
