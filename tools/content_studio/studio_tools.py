"""Content Studio Phase 4 編輯效率工具模組（Python 3.9+ stdlib only）。

提供：
1. 標籤目錄與自動補全（重用 tools.tracker.track_tags.collect_tags）
2. 跨專案標籤批次改名預覽／套用（重用 track_tags.plan_tag_changes + build_unified_diff）
3. 跨文章搜尋與取代（支援 Regex、排除程式碼區塊、diff 預覽、單檔勾選與整批備份還原）
4. 站內文章與標題錨點選擇器（對齊前端 buildHeadingTocMenu 規則）
5. 內容健康度檢查（缺封面、缺簡介、空標籤、異常日期、過期狀態標籤、缺 Markdown）
"""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import threading
from typing import Any, Sequence
from urllib.parse import parse_qs, quote, unquote, urlparse

from tools.build.seo_feeds import parse_iso_date
from tools.common.atomic_io import atomic_write_bytes
from tools.common.backup_store import build_unified_diff
from tools.common.markdown_code import mask_markdown_code
from tools.common.paths import SKIP_SCAN_DIRS, parse_folder_meta
from tools.config import site_config as site_cfg
from tools.content_studio import studio_ops as ops
from tools.tracker import track_tags

_TAG_LOCK = threading.RLock()
MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024
MAX_BATCH_BACKUPS = 25
BATCH_BACKUP_RE = re.compile(r"^batch_\d{8}T\d{6}Z_[0-9a-f]{8}\.json$")

_RE_DATE_RANGE = re.compile(r"^(\d{4}-\d{2}-\d{2})\s*[~～\-]\s*(\d{4}-\d{2}-\d{2})?$")
_RE_HEADING = re.compile(r"^[ \t]*(#{1,3})[ \t]+(.+?)(?:[ \t]+#+[ \t]*)?$")
_RE_EXPLICIT_ID = re.compile(r"\s+\{#([^{}\s]+)\}\s*$")
_RE_HTML_TAG = re.compile(r"<[^>]+>")
_RE_MD_LINK_INLINE = re.compile(r"\[([^\]\n]+)\]\([^)\n]+\)")
_RE_MD_DECOR = re.compile(r"(\*\*|__|~~|\+\+|`|\*)")
_RE_SLUG_WS = re.compile(r"\s+")
_SKIP_DIRS = frozenset(SKIP_SCAN_DIRS) | frozenset({"backups", "node_modules", "__pycache__", "private"})


def _normalize_lf(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n")


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _batch_backup_dir() -> Path:
    _, _, backup_dir = ops._ctx()
    return Path(backup_dir) / "batch"


def _write_batch_backup(label: str, snapshots: list[dict[str, str]]) -> str:
    """Save a single transaction backup covering all files touched in one batch apply."""
    bdir = _batch_backup_dir()
    bdir.mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone.utc)
    name = f"batch_{now.strftime('%Y%m%dT%H%M%SZ')}_{secrets.token_hex(4)}.json"
    payload = {
        "schema": 1,
        "name": name,
        "label": label,
        "created_at": now.isoformat(),
        "count": len(snapshots),
        "files": snapshots,
    }
    atomic_write_bytes(bdir / name, (json.dumps(payload, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
    stale = sorted(bdir.glob("batch_*.json"), key=lambda p: p.name, reverse=True)[MAX_BATCH_BACKUPS:]
    for old in stale:
        old.unlink(missing_ok=True)
    return name


def list_batch_backups() -> list[dict[str, Any]]:
    bdir = _batch_backup_dir()
    if not bdir.is_dir():
        return []
    out: list[dict[str, Any]] = []
    for p in sorted(bdir.glob("batch_*.json"), key=lambda x: x.name, reverse=True):
        if p.is_symlink() or not BATCH_BACKUP_RE.fullmatch(p.name):
            continue
        try:
            meta = json.loads(p.read_text(encoding="utf-8"))
            files = meta.get("files") if isinstance(meta, dict) else []
            out.append({
                "name": p.name,
                "label": str(meta.get("label") or "批次修改"),
                "created_at": str(meta.get("created_at") or ""),
                "count": len(files) if isinstance(files, list) else 0,
                "paths": [str(f.get("rel_path") or "") for f in files if isinstance(f, dict)],
            })
        except (OSError, ValueError):
            continue
    return out


def restore_batch_backup(batch_name: str, *, force: bool = False) -> dict[str, Any]:
    """Restore every file recorded in a batch transaction backup (LF-normalized UTF-8)."""
    if not isinstance(batch_name, str) or not BATCH_BACKUP_RE.fullmatch(batch_name):
        raise ValueError("無效的批次備份名稱。")
    root_dir, proj_dir, _ = ops._ctx()
    bpath = _batch_backup_dir() / batch_name
    if not bpath.is_file() or bpath.is_symlink():
        raise FileNotFoundError(f"找不到批次備份：{batch_name}")
    meta = json.loads(bpath.read_text(encoding="utf-8"))
    entries = meta.get("files") if isinstance(meta, dict) else None
    if not isinstance(entries, list) or not entries:
        raise ValueError("批次備份內容為空。")

    root_resolved = Path(root_dir).resolve()
    proj_resolved = Path(proj_dir).resolve()
    plan: list[tuple[Path, str, bytes]] = []
    for item in entries:
        rel_path = str(item.get("rel_path") or "").replace("\\", "/").strip().strip("/")
        if not rel_path or ".." in Path(rel_path).parts:
            raise ValueError(f"備份包含無效路徑：{rel_path}")
        target = (root_resolved / rel_path).resolve()
        if not target.is_relative_to(proj_resolved) or target.is_symlink():
            raise ValueError(f"備份路徑超出 projects 範圍：{rel_path}")
        before_text = str(item.get("before_text") or "")
        restored_bytes = _normalize_lf(before_text).encode("utf-8")
        restored_sha = _sha256_bytes(restored_bytes)
        if not force and target.is_file():
            cur_sha = _sha256_bytes(target.read_bytes())
            after_sha = str(item.get("after_sha256") or "")
            before_sha = str(item.get("before_sha256") or "")
            if cur_sha not in (after_sha, before_sha, restored_sha):
                raise ValueError(f"檔案在批次修改後已有其他變動，已停止還原：{rel_path}")
        plan.append((target, rel_path, restored_bytes))

    restored: list[str] = []
    for target, rel_path, data in plan:
        atomic_write_bytes(target, data)
        restored.append(rel_path)

    return {
        "ok": True,
        "name": batch_name,
        "restored_count": len(restored),
        "files": restored,
        "tree": ops.scan_content_tree(),
    }


def _snapshot_folder_once(folder: Path, snapped: set[Path]) -> None:
    resolved = folder.resolve()
    if resolved in snapped:
        return
    snapped.add(resolved)
    try:
        rel_norm = ops._norm_rel(resolved)
        ops._snapshot_current_item(resolved, rel_norm)
    except Exception:
        pass


def _validate_detail_json_text(rel_path: str, text: str) -> None:
    try:
        parsed = json.loads(text)
        if not isinstance(parsed, dict):
            raise ValueError("頂層必須為 JSON 物件")
    except ValueError as exc:
        raise ValueError(f"取代後 {rel_path} 不是合法 JSON，已取消整批寫入：{exc}") from exc


def _commit_batch_writes(
    label: str,
    staged: list[tuple[Path, str, bytes, str, bytes]],
) -> tuple[list[str], str]:
    """Atomically snapshot and write all pre-validated batch edits, returning (files, batch_backup)."""
    snapped_folders: set[Path] = set()
    batch_snaps: list[dict[str, str]] = []
    updated: list[str] = []
    for fpath, rel_path, before_raw, before_text_lf, after_bytes in staged:
        _snapshot_folder_once(fpath.parent, snapped_folders)
        atomic_write_bytes(fpath, after_bytes)
        batch_snaps.append({
            "rel_path": rel_path,
            "before_text": before_text_lf,
            "before_sha256": _sha256_bytes(before_raw),
            "after_sha256": _sha256_bytes(after_bytes),
        })
        updated.append(rel_path)
    batch_name = _write_batch_backup(label, batch_snaps) if batch_snaps else ""
    return updated, batch_name


# ==========================================================
# 1. 標籤自動補全目錄（重用 track_tags.collect_tags）
# ==========================================================
def list_tags_catalog() -> dict[str, Any]:
    site_root_dir, proj_dir, _ = ops._ctx()
    site_root_path = Path(site_root_dir)
    proj_path = Path(proj_dir)
    sys_upper = {t.upper() for t in (getattr(site_cfg, "SYS_TAGS", ()) or ())}
    flag_upper = {t.upper() for t in (getattr(site_cfg, "METADATA_FLAG_TAGS", ()) or ())}
    system_set = sys_upper | flag_upper

    if not proj_path.is_dir():
        return {"ok": True, "tags": [], "total_unique": 0, "system_tags": sorted(system_set)}

    with _TAG_LOCK:
        prev_dir = track_tags.PROJECTS_DIR
        try:
            track_tags.PROJECTS_DIR = str(proj_path)
            raw = track_tags.collect_tags()
        finally:
            track_tags.PROJECTS_DIR = prev_dir

    catalog: list[dict[str, Any]] = []
    for name, bucket in raw.items():
        if not isinstance(bucket, dict):
            continue
        proj_recs = list(bucket.get("projects") or ())
        art_recs = list(bucket.get("articles") or ())
        md_recs = list(bucket.get("markdown") or ())
        all_recs = proj_recs + art_recs + md_recs
        total = len(all_recs)
        expired = sum(1 for r in all_recs if r.get("expired"))
        is_sys = name.upper() in system_set or track_tags.tag_category(name) in ("status", "system", "flag")
        catalog.append({
            "name": name,
            "count": total,
            "project_count": len(proj_recs),
            "article_count": len(art_recs),
            "markdown_count": len(md_recs),
            "expired_count": expired,
            "category": "system" if is_sys else "custom",
            "is_system": is_sys,
        })

    catalog.sort(key=lambda it: (-it["count"], 0 if it["is_system"] else 1, it["name"].casefold()))
    return {
        "ok": True,
        "total_unique": len(catalog),
        "system_tags": sorted(system_set),
        "tags": catalog,
    }


# ==========================================================
# 2. 跨專案標籤批次改名（重用 track_tags.plan_tag_changes）
# ==========================================================
def _collect_tag_rename_plans(old_tag: str, new_tag: str, *, file_filter: str = "", kind: str = "all") -> list[dict[str, Any]]:
    old_clean = str(old_tag or "").strip()
    new_clean = str(new_tag or "").strip()
    if not old_clean or not new_clean:
        raise ValueError("請同時填寫原標籤名稱與新標籤名稱。")
    if old_clean == new_clean:
        raise ValueError("新舊標籤名稱相同，無需變更。")
    if kind not in ("all", "projects", "articles", "markdown"):
        raise ValueError(f"不支援的範圍類型：{kind}")

    _, proj_dir, _ = ops._ctx()
    proj_path = Path(proj_dir)
    if not proj_path.is_dir():
        return []

    with _TAG_LOCK:
        prev_dir = track_tags.PROJECTS_DIR
        try:
            track_tags.PROJECTS_DIR = str(proj_path)
            plans = track_tags.plan_tag_changes(
                "replace",
                target_tag=old_clean,
                new_tag=new_clean,
                file_filter=str(file_filter or "").strip(),
                kind=kind,
            )
        finally:
            track_tags.PROJECTS_DIR = prev_dir
    return plans


def preview_tag_rename(old_tag: str, new_tag: str, *, file_filter: str = "", kind: str = "all") -> dict[str, Any]:
    plans = _collect_tag_rename_plans(old_tag, new_tag, file_filter=file_filter, kind=kind)
    items: list[dict[str, Any]] = []
    for pl in plans:
        path = Path(pl["path"])
        rel_path = ops._norm_rel(path)
        before_text = _normalize_lf(pl["before"].decode("utf-8-sig"))
        after_text = _normalize_lf(pl["after"].decode("utf-8-sig"))
        diff_text = build_unified_diff(before_text, after_text, label=rel_path)
        items.append({
            "rel_path": rel_path,
            "item_rel": ops._norm_rel(path.parent),
            "target_id": str(pl.get("target_id") or ""),
            "title": str(pl.get("title") or path.parent.name),
            "kind": str(pl.get("kind") or ""),
            "change": str(pl.get("change") or ""),
            "diff": diff_text,
        })
    return {
        "ok": True,
        "old_tag": str(old_tag).strip(),
        "new_tag": str(new_tag).strip(),
        "count": len(items),
        "items": items,
    }


def apply_tag_rename(
    old_tag: str,
    new_tag: str,
    *,
    file_filter: str = "",
    kind: str = "all",
    selected_paths: Sequence[str] | None = None,
) -> dict[str, Any]:
    plans = _collect_tag_rename_plans(old_tag, new_tag, file_filter=file_filter, kind=kind)
    selected_set = {str(p).replace("\\", "/").strip().strip("/") for p in selected_paths} if selected_paths is not None else None

    staged: list[tuple[Path, str, bytes, str, bytes]] = []
    for pl in plans:
        path = Path(pl["path"])
        rel_path = ops._norm_rel(path)
        if selected_set is not None and rel_path not in selected_set:
            continue
        before_raw = path.read_bytes()
        before_text = _normalize_lf(before_raw.decode("utf-8-sig"))
        after_text = _normalize_lf(pl["after"].decode("utf-8-sig"))
        after_bytes = after_text.encode("utf-8")
        if before_raw == after_bytes:
            continue
        if path.name == "detail.json":
            _validate_detail_json_text(rel_path, after_text)
        staged.append((path, rel_path, before_raw, before_text, after_bytes))

    updated, batch_name = _commit_batch_writes(
        f"標籤改名：{str(old_tag).strip()} → {str(new_tag).strip()}",
        staged,
    )

    return {
        "ok": True,
        "updated_count": len(updated),
        "files": updated,
        "batch_backup": batch_name,
        "tree": ops.scan_content_tree(),
    }


# ==========================================================
# 3. 跨文章搜尋與取代（Regex 防呆、排除程式碼區塊、Diff 預覽）
# ==========================================================
def _compile_search_pattern(query: str, *, use_regex: bool, case_sensitive: bool) -> re.Pattern[str]:
    if not isinstance(query, str) or not query:
        raise ValueError("請輸入要搜尋的文字或正規表達式。")
    flags = 0 if case_sensitive else re.IGNORECASE
    if use_regex:
        try:
            return re.compile(query, flags)
        except re.error as exc:
            raise ValueError(f"正規表達式語法錯誤：{exc}") from exc
    return re.compile(re.escape(query), flags)


def _iter_searchable_files(scope: str = "all", project_filter: str = "") -> list[Path]:
    if scope not in ("all", "md", "detail"):
        raise ValueError(f"不支援的搜尋範圍：{scope}")
    root_dir, proj_dir, _ = ops._ctx()
    proj_path = Path(proj_dir)
    if not proj_path.is_dir():
        return []
    pf = str(project_filter or "").replace("\\", "/").strip().strip("/").casefold()
    found: list[Path] = []
    for cur_root, dirs, files in os.walk(proj_path):
        cp = Path(cur_root)
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d not in _SKIP_DIRS and not (cp / d).is_symlink())
        for name in sorted(files):
            if name.startswith("."):
                continue
            is_detail = name == "detail.json"
            is_md = name.lower().endswith((".md", ".markdown"))
            if scope == "md" and not is_md:
                continue
            if scope == "detail" and not is_detail:
                continue
            if not (is_detail or is_md):
                continue
            fpath = cp / name
            if fpath.is_symlink():
                continue
            try:
                if fpath.stat().st_size > MAX_TEXT_FILE_BYTES:
                    continue
            except OSError:
                continue
            if pf:
                rel_cf = ops._norm_rel(fpath).casefold()
                if pf not in rel_cf:
                    continue
            found.append(fpath)
    return found


def _find_matches_in_text(
    text: str,
    pattern: re.Pattern[str],
    *,
    is_markdown: bool,
    exclude_code: bool,
) -> tuple[list[re.Match[str]], str]:
    search_surface = mask_markdown_code(text) if (is_markdown and exclude_code) else text
    matches = [m for m in pattern.finditer(search_surface) if m.end() > m.start()]
    return matches, search_surface


def _replace_matches(
    original: str,
    matches: list[re.Match[str]],
    replacement: str,
    *,
    use_regex: bool,
) -> str:
    if not matches:
        return original
    parts: list[str] = []
    cursor = 0
    for m in matches:
        parts.append(original[cursor:m.start()])
        if use_regex:
            try:
                parts.append(m.expand(replacement))
            except re.error as exc:
                raise ValueError(f"取代字串語法錯誤：{exc}") from exc
        else:
            parts.append(replacement)
        cursor = m.end()
    parts.append(original[cursor:])
    return "".join(parts)


def _line_snippets(text: str, matches: list[re.Match[str]], limit: int = 8) -> list[dict[str, Any]]:
    snippets: list[dict[str, Any]] = []
    lines = text.splitlines()
    for m in matches[:limit]:
        line_no = text.count("\n", 0, m.start()) + 1
        line_text = lines[line_no - 1] if 0 <= line_no - 1 < len(lines) else ""
        snippets.append({
            "line": line_no,
            "match": text[m.start():m.end()],
            "text": line_text[:200],
        })
    return snippets


def search_content(
    query: str,
    *,
    use_regex: bool = False,
    case_sensitive: bool = False,
    exclude_code: bool = True,
    scope: str = "all",
    project_filter: str = "",
) -> dict[str, Any]:
    pattern = _compile_search_pattern(query, use_regex=use_regex, case_sensitive=case_sensitive)
    files = _iter_searchable_files(scope=scope, project_filter=project_filter)
    results: list[dict[str, Any]] = []
    total_matches = 0
    for fpath in files:
        try:
            text = _normalize_lf(fpath.read_text(encoding="utf-8-sig"))
        except (OSError, UnicodeError):
            continue
        is_md = fpath.suffix.lower() in (".md", ".markdown")
        matches, _ = _find_matches_in_text(text, pattern, is_markdown=is_md, exclude_code=exclude_code)
        if not matches:
            continue
        total_matches += len(matches)
        results.append({
            "rel_path": ops._norm_rel(fpath),
            "item_rel": ops._norm_rel(fpath.parent),
            "file_kind": "markdown" if is_md else "detail",
            "match_count": len(matches),
            "snippets": _line_snippets(text, matches),
        })
    return {
        "ok": True,
        "scanned_files": len(files),
        "matched_files": len(results),
        "total_matches": total_matches,
        "items": results,
    }


def preview_search_replace(
    query: str,
    replacement: str,
    *,
    use_regex: bool = False,
    case_sensitive: bool = False,
    exclude_code: bool = True,
    scope: str = "all",
    project_filter: str = "",
) -> dict[str, Any]:
    pattern = _compile_search_pattern(query, use_regex=use_regex, case_sensitive=case_sensitive)
    rep = str(replacement if replacement is not None else "")
    files = _iter_searchable_files(scope=scope, project_filter=project_filter)
    items: list[dict[str, Any]] = []
    total_matches = 0
    for fpath in files:
        try:
            text = _normalize_lf(fpath.read_text(encoding="utf-8-sig"))
        except (OSError, UnicodeError):
            continue
        is_md = fpath.suffix.lower() in (".md", ".markdown")
        matches, _ = _find_matches_in_text(text, pattern, is_markdown=is_md, exclude_code=exclude_code)
        if not matches:
            continue
        after = _replace_matches(text, matches, rep, use_regex=use_regex)
        if after == text:
            continue
        rel_path = ops._norm_rel(fpath)
        total_matches += len(matches)
        items.append({
            "rel_path": rel_path,
            "item_rel": ops._norm_rel(fpath.parent),
            "file_kind": "markdown" if is_md else "detail",
            "match_count": len(matches),
            "snippets": _line_snippets(text, matches, limit=4),
            "diff": build_unified_diff(text, after, label=rel_path),
        })
    return {
        "ok": True,
        "scanned_files": len(files),
        "matched_files": len(items),
        "total_matches": total_matches,
        "items": items,
    }


def apply_search_replace(
    query: str,
    replacement: str,
    *,
    use_regex: bool = False,
    case_sensitive: bool = False,
    exclude_code: bool = True,
    scope: str = "all",
    project_filter: str = "",
    selected_paths: Sequence[str] | None = None,
) -> dict[str, Any]:
    pattern = _compile_search_pattern(query, use_regex=use_regex, case_sensitive=case_sensitive)
    rep = str(replacement if replacement is not None else "")
    selected_set = {str(p).replace("\\", "/").strip().strip("/") for p in selected_paths} if selected_paths is not None else None
    files = _iter_searchable_files(scope=scope, project_filter=project_filter)

    staged: list[tuple[Path, str, bytes, str, bytes]] = []
    total_replacements = 0
    for fpath in files:
        rel_path = ops._norm_rel(fpath)
        if selected_set is not None and rel_path not in selected_set:
            continue
        before_raw = fpath.read_bytes()
        text = _normalize_lf(before_raw.decode("utf-8-sig"))
        is_md = fpath.suffix.lower() in (".md", ".markdown")
        matches, _ = _find_matches_in_text(text, pattern, is_markdown=is_md, exclude_code=exclude_code)
        if not matches:
            continue
        after = _replace_matches(text, matches, rep, use_regex=use_regex)
        after_bytes = _normalize_lf(after).encode("utf-8")
        if after == text or after_bytes == before_raw:
            continue
        if fpath.name == "detail.json":
            _validate_detail_json_text(rel_path, after)
        staged.append((fpath, rel_path, before_raw, text, after_bytes))
        total_replacements += len(matches)

    short_q = query if len(query) <= 24 else query[:23] + "…"
    updated, batch_name = _commit_batch_writes(f"搜尋取代：{short_q} ({total_replacements} 處)", staged)

    return {
        "ok": True,
        "updated_count": len(updated),
        "total_replacements": total_replacements,
        "files": updated,
        "batch_backup": batch_name,
        "tree": ops.scan_content_tree(),
    }


# ==========================================================
# 4. 站內文章與標題錨點選擇器（對齊 buildHeadingTocMenu 規則）
# ==========================================================
def heading_to_anchor_id(raw_text: str, index: int = 0, fallback_prefix: str = "article-heading") -> tuple[str, str]:
    """Return (clean_title, anchor_id) matching 08_routing_modals.js buildHeadingTocMenu."""
    explicit_match = _RE_EXPLICIT_ID.search(raw_text)
    explicit_id = explicit_match.group(1).strip() if explicit_match else ""
    body = raw_text[:explicit_match.start()] if explicit_match else raw_text
    body = _RE_MD_LINK_INLINE.sub(r"\1", body)
    body = _RE_HTML_TAG.sub("", body)
    body = _RE_MD_DECOR.sub("", body).strip()
    if explicit_id:
        return body or explicit_id, explicit_id
    slug = _RE_SLUG_WS.sub("-", body.lower())
    if not slug:
        slug = f"{fallback_prefix}-{index}"
    return body or slug, slug


def extract_markdown_headings(markdown_text: str, *, fallback_prefix: str = "article-heading") -> list[dict[str, Any]]:
    text = _normalize_lf(markdown_text or "")
    masked = mask_markdown_code(text)
    orig_lines = text.splitlines()
    masked_lines = masked.splitlines()
    headings: list[dict[str, Any]] = []
    for line_idx, mline in enumerate(masked_lines):
        match = _RE_HEADING.match(mline)
        if not match:
            continue
        level = len(match.group(1))
        orig_match = _RE_HEADING.match(orig_lines[line_idx]) if line_idx < len(orig_lines) else None
        raw_title = orig_match.group(2) if orig_match else match.group(2)
        clean_title, anchor_id = heading_to_anchor_id(raw_title, index=len(headings), fallback_prefix=fallback_prefix)
        headings.append({
            "level": level,
            "text": clean_title,
            "id": anchor_id,
            "line": line_idx + 1,
        })
    return headings


def _derive_ids_for_folder(folder: Path) -> tuple[str, str, str, str]:
    """Return (kind, project_id, article_id, title) for a project or article directory."""
    _, proj_root, _ = ops._ctx()
    rel = folder.resolve().relative_to(Path(proj_root).resolve()).as_posix()
    parts = [p for p in rel.split("/") if p]
    detail = ops._read_detail(folder / "detail.json") if (folder / "detail.json").is_file() else {}
    if "articles" in parts:
        idx = parts.index("articles")
        p_folder = Path(proj_root).joinpath(*parts[:idx])
        p_detail = ops._read_detail(p_folder / "detail.json") if (p_folder / "detail.json").is_file() else {}
        proj_id = str(p_detail.get("id") or parse_folder_meta(p_folder.name)[1] or p_folder.name)
        art_id = str(detail.get("id") or parse_folder_meta(folder.name)[1] or folder.name)
        title = str(detail.get("title") or art_id)
        return "article", proj_id, art_id, title
    proj_id = str(detail.get("id") or parse_folder_meta(folder.name)[1] or folder.name)
    title = str(detail.get("title") or proj_id)
    return "project", proj_id, "", title


def list_article_anchors(rel_path: str = "") -> dict[str, Any]:
    clean = str(rel_path or "").strip()
    if not clean:
        tree = ops.scan_content_tree()
        entries: list[dict[str, Any]] = []
        for cat in tree.get("categories") or ():
            for proj in cat.get("projects") or ():
                pid = str(proj.get("id") or "")
                ptitle = str(proj.get("title") or pid)
                prel = str(proj.get("rel_path") or "")
                entries.append({
                    "kind": "project",
                    "rel_path": prel,
                    "project_id": pid,
                    "project_title": ptitle,
                    "article_id": "",
                    "title": ptitle,
                    "base_link": f"/?p={quote(pid, safe='')}",
                })
                for art in proj.get("articles") or ():
                    aid = str(art.get("id") or "")
                    atitle = str(art.get("title") or aid)
                    arel = str(art.get("rel_path") or "")
                    entries.append({
                        "kind": "article",
                        "rel_path": arel,
                        "project_id": pid,
                        "project_title": ptitle,
                        "article_id": aid,
                        "title": atitle,
                        "base_link": f"/?p={quote(pid, safe='')}&a={quote(aid, safe='')}",
                    })
        return {"ok": True, "items": entries}

    folder = ops._safe_rel_path(clean)
    if not folder.is_dir():
        raise FileNotFoundError(f"找不到項目目錄：{clean}")
    kind, proj_id, art_id, title = _derive_ids_for_folder(folder)
    base_link = (
        f"/?p={quote(proj_id, safe='')}&a={quote(art_id, safe='')}"
        if kind == "article"
        else f"/?p={quote(proj_id, safe='')}"
    )
    md_path = ops._find_md_file(folder)
    headings: list[dict[str, Any]] = []
    if md_path and md_path.is_file():
        md_text = md_path.read_text(encoding="utf-8-sig")
        for h in extract_markdown_headings(md_text):
            link = f"{base_link}#{quote(h['id'], safe='-_.')}"
            headings.append({
                **h,
                "link": link,
                "markdown": f"[{h['text']}]({link})",
            })
    return {
        "ok": True,
        "rel_path": ops._norm_rel(folder),
        "kind": kind,
        "project_id": proj_id,
        "article_id": art_id,
        "title": title,
        "base_link": base_link,
        "base_markdown": f"[{title}]({base_link})",
        "headings": headings,
    }


# ==========================================================
# 5. 內容健康度檢查
# ==========================================================
def _is_valid_date_field(raw: Any) -> bool:
    if raw is None or raw == "":
        return True
    if not isinstance(raw, str):
        return False
    text = raw.strip()
    if not text:
        return True
    if parse_iso_date(text) is not None:
        return True
    rm = _RE_DATE_RANGE.fullmatch(text)
    if rm:
        return parse_iso_date(rm.group(1)) is not None and (
            rm.group(2) is None or parse_iso_date(rm.group(2)) is not None
        )
    return False



_RE_MD_IMG_REF = re.compile(r'!\[[^\]]*\]\(([^)\s]+)(?:\s+["\'][^"\']*["\'])?\)')
_RE_MD_LINK_REF = re.compile(r'(?<!!)\[[^\]]*\]\(([^)\s]+)(?:\s+["\'][^"\']*["\'])?\)')
_RE_HTML_IMG_SRC_REF = re.compile(r'<img\b[^>]*\bsrc\s*=\s*["\']([^"\']+)["\']', re.I)
_RE_HTML_HREF_REF = re.compile(r'<a\b[^>]*\bhref\s*=\s*["\']([^"\']+)["\']', re.I)
_RE_AZU_IMG_ATTR = re.compile(r'\b(?:img|image|poster)\s*=\s*["\']([^"\']+)["\']', re.I)
_RE_IMG_EXT = re.compile(r'\.(?:png|jpe?g|webp|gif|svg|avif|bmp|ico)$', re.I)


def _check_relative_media_exists(folder: Path, proj_root: Path, site_root: Path, raw_target: str) -> bool:
    clean = unquote(str(raw_target or "").strip().split("#", 1)[0].split("?", 1)[0]).strip()
    if not clean:
        return True
    low = clean.lower()
    if low.startswith(("http://", "https://", "data:", "blob:", "mailto:", "tel:", "javascript:", "#")):
        return True
    # Site-root relative path (e.g. /assets/... or /projects/...)
    if clean.startswith("/"):
        cand = Path(os.path.normpath(site_root / clean.lstrip("/")))
        try:
            if not cand.resolve().is_relative_to(site_root.resolve()):
                return False
        except OSError:
            return False
        return ops._resolve_media_with_fallback(cand)[0] is not None or cand.is_file()
    # Folder-relative path
    cand = Path(os.path.normpath(folder / clean))
    try:
        in_scope = cand.resolve().is_relative_to(proj_root.resolve())
    except OSError:
        in_scope = False
    if not in_scope:
        return False
    return ops._resolve_media_with_fallback(cand)[0] is not None or cand.is_file()


def _audit_markdown_refs(
    md_text: str,
    folder: Path,
    proj_root: Path,
    site_root: Path,
    own_anchors: set[str],
    valid_projects: set[str],
    valid_articles: dict[tuple[str, str], set[str]],
    project_anchors: dict[str, set[str]],
) -> tuple[list[dict[str, str]], int, int]:
    masked = mask_markdown_code(_normalize_lf(md_text or ""))
    issues: list[dict[str, str]] = []
    seen_img: set[str] = set()
    seen_lnk: set[str] = set()
    broken_img_cnt = 0
    broken_lnk_cnt = 0

    # 1. Images (Markdown ![](), HTML <img src>, and explicit image attrs with image extension)
    img_targets: list[tuple[str, bool]] = []
    for rx in (_RE_MD_IMG_REF, _RE_HTML_IMG_SRC_REF):
        for m in rx.finditer(masked):
            t = m.group(1).strip()
            if t:
                img_targets.append((t, False))
    for m in _RE_AZU_IMG_ATTR.finditer(masked):
        t = m.group(1).strip()
        if t:
            img_targets.append((t, True))
    for raw_t, require_img_ext in img_targets:
        clean_key = raw_t.split("#", 1)[0].split("?", 1)[0].strip()
        if not clean_key or clean_key in seen_img:
            continue
        low = clean_key.lower()
        if low.startswith(("http://", "https://", "data:", "blob:", "#")):
            continue
        if require_img_ext and not _RE_IMG_EXT.search(low):
            continue
        seen_img.add(clean_key)
        if not _check_relative_media_exists(folder, proj_root, site_root, raw_t):
            broken_img_cnt += 1
            issues.append({"code": "broken_image", "severity": "error", "message": f"內文圖片不存在：{clean_key}"})

    # 2. Internal links & heading anchors
    lnk_targets: list[str] = []
    for rx in (_RE_MD_LINK_REF, _RE_HTML_HREF_REF):
        for m in rx.finditer(masked):
            t = m.group(1).strip()
            if t:
                lnk_targets.append(t)
    for raw_t in lnk_targets:
        if raw_t in seen_lnk:
            continue
        low = raw_t.lower()
        if low.startswith(("http://", "https://", "mailto:", "tel:", "javascript:")):
            continue
        # Same-page heading anchor
        if raw_t.startswith("#"):
            frag = unquote(raw_t[1:]).strip()
            if not frag:
                continue
            seen_lnk.add(raw_t)
            if frag not in own_anchors:
                broken_lnk_cnt += 1
                issues.append({"code": "broken_link", "severity": "warn", "message": f"本頁錨點不存在：#{frag}"})
            continue
        # Site internal query route: /?p=... or ?p=... (optional &a=... and #anchor)
        if raw_t.startswith(("/?", "?")):
            parsed = urlparse(raw_t)
            qs = parse_qs(parsed.query)
            pid = (qs.get("p") or [""])[0].strip()
            aid = (qs.get("a") or [""])[0].strip()
            frag = unquote(parsed.fragment or "").strip()
            if not pid:
                continue
            seen_lnk.add(raw_t)
            if aid:
                key = (pid, aid)
                if key not in valid_articles:
                    broken_lnk_cnt += 1
                    issues.append({"code": "broken_link", "severity": "error", "message": f"站內文章連結失效：{raw_t}"})
                elif frag and frag not in valid_articles[key]:
                    broken_lnk_cnt += 1
                    issues.append({"code": "broken_link", "severity": "warn", "message": f"站內文章錨點失效：{raw_t}"})
            else:
                if pid not in valid_projects:
                    broken_lnk_cnt += 1
                    issues.append({"code": "broken_link", "severity": "error", "message": f"站內專案連結失效：{raw_t}"})
                elif frag and frag not in project_anchors.get(pid, set()):
                    broken_lnk_cnt += 1
                    issues.append({"code": "broken_link", "severity": "warn", "message": f"站內專案錨點失效：{raw_t}"})

    return issues, broken_lnk_cnt, broken_img_cnt


def audit_content_health() -> dict[str, Any]:
    site_root_dir, proj_dir, _ = ops._ctx()
    site_root_path = Path(site_root_dir)
    proj_path = Path(proj_dir)
    summary = {
        "scanned_items": 0,
        "items_with_issues": 0,
        "missing_cover": 0,
        "missing_description": 0,
        "empty_tags": 0,
        "invalid_date": 0,
        "expired_tag": 0,
        "missing_markdown": 0,
        "broken_link": 0,
        "broken_image": 0,
        "invalid_json": 0,
    }
    if not proj_path.is_dir():
        return {"ok": True, "summary": summary, "items": []}

    expire_days = track_tags.detect_tag_expire_days()
    flagged: list[dict[str, Any]] = []

    # 單次走訪建立全站專案／文章 ID、錨點與內文快取，避免重複 os.walk 與重複讀檔
    valid_projects: set[str] = set()
    valid_articles: dict[tuple[str, str], set[str]] = {}
    project_anchors: dict[str, set[str]] = {}
    scanned_records: list[dict[str, Any]] = []

    for cur_root, dirs, files in os.walk(proj_path):
        cp = Path(cur_root)
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d not in _SKIP_DIRS and not (cp / d).is_symlink())
        if "detail.json" not in files:
            continue
        rel_in_proj = cp.relative_to(proj_path).as_posix()
        parts = [p for p in rel_in_proj.split("/") if p]
        if len(parts) <= 1:
            continue  # 略過分類資料夾
        kind = "article" if "articles" in parts else "project"
        rel_norm = ops._norm_rel(cp)

        md_file = ops._find_md_file(cp)
        md_body: str | None = None
        anchors_set: set[str] = set()
        if md_file is not None and md_file.is_file():
            try:
                md_body = md_file.read_text(encoding="utf-8-sig")
                anchors_set = {h["id"] for h in extract_markdown_headings(md_body)}
            except (OSError, UnicodeError):
                md_body = None

        try:
            item_kind, pid, aid, _ = _derive_ids_for_folder(cp)
            if item_kind == "article" and pid and aid:
                valid_projects.add(pid)
                valid_articles[(pid, aid)] = anchors_set
            elif pid:
                valid_projects.add(pid)
                project_anchors[pid] = anchors_set
        except Exception:
            pass

        scanned_records.append({
            "cp": cp,
            "kind": kind,
            "rel_norm": rel_norm,
            "md_file": md_file,
            "md_body": md_body,
            "anchors": anchors_set,
        })

    proj_resolved = proj_path.resolve()
    for rec in scanned_records:
        cp = rec["cp"]
        kind = rec["kind"]
        rel_norm = rec["rel_norm"]
        summary["scanned_items"] += 1
        issues: list[dict[str, str]] = []

        dpath = cp / "detail.json"
        try:
            data = json.loads(dpath.read_text(encoding="utf-8-sig"))
            if not isinstance(data, dict):
                raise ValueError("detail.json 頂層必須為物件")
        except (OSError, UnicodeError, ValueError) as exc:
            summary["invalid_json"] += 1
            summary["items_with_issues"] += 1
            flagged.append({
                "rel_path": rel_norm,
                "kind": kind,
                "title": cp.name,
                "issues": [{"code": "invalid_json", "severity": "error", "message": f"JSON 解析失敗：{exc}"}],
            })
            continue

        title = str(data.get("title") or data.get("id") or cp.name).strip()

        # 缺封面或封面檔不存在
        cover_val = str(data.get("cover") or data.get("cover_image") or "").strip()
        if not cover_val:
            issues.append({"code": "missing_cover", "severity": "warn", "message": "未設定封面圖（cover）"})
            summary["missing_cover"] += 1
        elif not cover_val.lower().startswith(("http://", "https://")):
            cover_candidate = Path(os.path.normpath(cp / cover_val))
            try:
                in_scope = cover_candidate.resolve().is_relative_to(proj_resolved)
            except OSError:
                in_scope = False
            resolved_cover = ops._resolve_media_with_fallback(cover_candidate)[0] if in_scope else None
            if resolved_cover is None:
                issues.append({"code": "missing_cover", "severity": "error", "message": f"封面圖不存在：{cover_val}"})
                summary["missing_cover"] += 1

        # 缺簡介
        desc = str(data.get("description") or "").strip()
        if not desc:
            issues.append({"code": "missing_description", "severity": "warn", "message": "缺少簡介（description）"})
            summary["missing_description"] += 1

        # 空標籤 & 過期狀態標籤
        raw_tags = data.get("tags")
        tag_list = [str(t).strip() for t in raw_tags if str(t or "").strip()] if isinstance(raw_tags, list) else []
        if not tag_list:
            issues.append({"code": "empty_tags", "severity": "info", "message": "尚未設定任何標籤（tags）"})
            summary["empty_tags"] += 1
        else:
            for t in tag_list:
                _, _, _, is_expired = track_tags.normalize_tag(t, expire_days)
                if is_expired:
                    issues.append({"code": "expired_tag", "severity": "warn", "message": f"狀態標籤已過期：{t}"})
                    summary["expired_tag"] += 1

        # 日期格式
        if "date" in data and not _is_valid_date_field(data.get("date")):
            issues.append({"code": "invalid_date", "severity": "error", "message": f"日期格式不合法：{data.get('date')!r}"})
            summary["invalid_date"] += 1

        # 文章缺少 Markdown / 掃描站內連結、錨點與圖片斷連
        if kind == "article" and rec["md_file"] is None:
            issues.append({"code": "missing_markdown", "severity": "error", "message": "文章資料夾缺少 .md 內文檔"})
            summary["missing_markdown"] += 1
        elif rec["md_body"] is not None:
            ref_issues, b_lnk, b_img = _audit_markdown_refs(
                rec["md_body"],
                cp,
                proj_path,
                site_root_path,
                rec["anchors"],
                valid_projects,
                valid_articles,
                project_anchors,
            )
            if ref_issues:
                issues.extend(ref_issues)
                summary["broken_link"] += b_lnk
                summary["broken_image"] += b_img

        if issues:
            summary["items_with_issues"] += 1
            flagged.append({
                "rel_path": rel_norm,
                "kind": kind,
                "title": title,
                "issues": issues,
            })

    return {"ok": True, "summary": summary, "items": flagged}
