"""安全同步 projects/ 下 Markdown 與 JSON 的本機圖片副檔名為 .webp。"""
import json
import os
from pathlib import PurePosixPath
import re
from urllib.parse import unquote, urlsplit

from tools.build.expiration_check import _transform_markdown_outside_code
from tools.common.build_cache import atomic_write
from tools.common.cout import cout
from tools.common.paths import PROJECTS_DIR, SKIP_SCAN_DIRS, is_ori_stem

DEFAULT_DIR = str(PROJECTS_DIR)

_RASTER_EXT_RE = re.compile(r"\.(?:png|jpe?g)$", re.IGNORECASE)
_EXTERNAL_SCHEMES = frozenset({"http", "https", "data", "blob", "mailto", "javascript", "tel"})
_MD_LINK_RE = re.compile(
    r"""(!?\[[^\]\n]*\]\(\s*)(?:<([^>\n]+)>|((?:[^\s()]|\([^()\n]*\))+))((?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\))"""
)
_HTML_ATTR_RE = re.compile(
    r"""(\b(?:src|href|poster|data-full)\s*=\s*)(["'])([^"'\r\n]+)(\2)""",
    re.IGNORECASE,
)
_AUX_FRAG_RE = re.compile(r"""((?:#|%23)(?:full|poster)=)([^#&\s"'<>]+)""", re.IGNORECASE)
_JSON_STR_RE = re.compile(r'"(?:\\.|[^"\\])*"')


def _is_assets_path(path_part: str) -> bool:
    norm = path_part.replace("\\", "/").lstrip("/")
    while norm.startswith("./"):
        norm = norm[2:]
    parts = [p for p in PurePosixPath(norm).parts if p not in ("", ".", "..")]
    return bool(parts) and parts[0].lower() == "assets"


def _rewrite_single_url(url: str) -> str:
    """僅將本機非 assets/、非 _ori 的 .png/.jpg/.jpeg 路徑副檔名改為 .webp。"""
    if not url or any(ch in url for ch in ("\r", "\n")):
        return url
    stripped = url.strip()
    if stripped.startswith("//"):
        return url
    parsed = urlsplit(stripped)
    if parsed.scheme.lower() in _EXTERNAL_SCHEMES or parsed.netloc:
        return url

    cut = len(url)
    for sep in ("?", "#"):
        idx = url.find(sep)
        if idx != -1 and idx < cut:
            cut = idx
    path_part, tail = url[:cut], url[cut:]

    if path_part and _RASTER_EXT_RE.search(path_part) and not _is_assets_path(path_part):
        leaf_name = PurePosixPath(unquote(path_part.replace("\\", "/"))).name
        stem = _RASTER_EXT_RE.sub("", leaf_name)
        if stem and not is_ori_stem(stem):
            path_part = _RASTER_EXT_RE.sub(".webp", path_part)

    if tail:
        tail = _AUX_FRAG_RE.sub(lambda m: m.group(1) + _rewrite_single_url(m.group(2)), tail)

    return path_part + tail


def rewrite_markdown_image_paths(content: str) -> str:
    """僅替換 Markdown 程式碼區塊與行內程式碼以外的圖片／連結與 HTML 媒體屬性。"""

    def _transform_chunk(chunk: str) -> str:
        def _sub_md(match: re.Match) -> str:
            prefix, angle_url, bare_url, suffix = match.groups()
            if angle_url is not None:
                return f"{prefix}<{_rewrite_single_url(angle_url)}>{suffix}"
            return f"{prefix}{_rewrite_single_url(bare_url)}{suffix}"

        def _sub_html(match: re.Match) -> str:
            prefix, quote_ch, url, _ = match.groups()
            return f"{prefix}{quote_ch}{_rewrite_single_url(url)}{quote_ch}"

        return _HTML_ATTR_RE.sub(_sub_html, _MD_LINK_RE.sub(_sub_md, chunk))

    return _transform_markdown_outside_code(content, _transform_chunk)


def rewrite_json_image_paths(content: str) -> str:
    """僅替換 JSON 字串值（不動 key 與縮排格式）中的本機非 _ori 圖片路徑。"""
    n = len(content)

    def _sub_str(match: re.Match) -> str:
        pos = match.end()
        while pos < n and content[pos] in " \t\r\n":
            pos += 1
        if pos < n and content[pos] == ":":
            return match.group(0)
        raw_literal = match.group(0)
        try:
            value = json.loads(raw_literal)
        except ValueError:
            return raw_literal
        if not isinstance(value, str):
            return raw_literal
        updated = _rewrite_single_url(value)
        if updated == value:
            return raw_literal
        return json.dumps(updated, ensure_ascii=False)

    return _JSON_STR_RE.sub(_sub_str, content)


def update_extensions_to_webp(directory=DEFAULT_DIR):
    """掃描指定目錄下的 .md 與 .json，安全將本機非 _ori 圖片副檔名替換為 .webp。"""
    cout.info(f"開始掃描 {os.path.relpath(directory)} 目錄下的 Markdown 與 JSON 檔案...", icon_key='search')

    target_files = []
    for walk_root, dirs, files in os.walk(directory):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_SCAN_DIRS)
        for fname in sorted(files):
            if fname.lower().endswith((".md", ".json")):
                target_files.append(os.path.join(walk_root, fname))

    if not target_files:
        cout.skip("沒有找到需要掃描的 .md 或 .json 檔案。", indent=0)
        return

    success_count = 0
    error_count = 0
    for file_path in target_files:
        try:
            with open(file_path, 'r', encoding='utf-8') as f:
                content = f.read()

            low = content.lower()
            if '.png' not in low and '.jpg' not in low and '.jpeg' not in low:
                continue

            if file_path.lower().endswith('.json'):
                new_content = rewrite_json_image_paths(content)
            else:
                new_content = rewrite_markdown_image_paths(content)

            if new_content != content:
                atomic_write(file_path, new_content)
                cout.action("路徑更新", os.path.relpath(file_path), icon_key='edit', color='green', tree=True)
                success_count += 1
        except Exception as e:
            cout.error(f"更新檔案失敗 {os.path.relpath(file_path)}: {e}")
            error_count += 1

    if error_count > 0:
        cout.error(f"系統路徑升級完成但有錯誤！成功修改: {success_count} 個 | 失敗: {error_count} 個檔案。")
    elif success_count > 0:
        cout.success(f"系統路徑升級完成！共修改了 {success_count} 個檔案。", icon_key='party')
    else:
        cout.skip("所有檔案內文路徑皆已為 .webp，無須修改。", indent=0)


if __name__ == "__main__":
    update_extensions_to_webp()
