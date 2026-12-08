"""Azustock 孤兒媒體清理器（CLI 與 Tracker Web 共用模組，Python 3.9+ stdlib only）。

預設採 --dry-run 唯讀掃描；執行 --apply 時一律先打包 timestamp .zip 並驗證完整性，
移入 tools/tracker/backups/media/ 後才移除原檔，絕不直接永久刪除。
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import fnmatch
import hashlib
from html import unescape as _html_unescape
from html.parser import HTMLParser
import json
import os
from pathlib import Path, PurePosixPath
import re
import secrets
import sys
import tempfile
from typing import Any, Iterable, Mapping, Sequence
from urllib.parse import unquote, urlsplit
import zipfile

if not __package__:
    _sys_root = str(Path(__file__).resolve().parents[2])
    if _sys_root not in sys.path:
        sys.path.insert(0, _sys_root)

from tools.common.markdown_code import strip_markdown_code
from tools.common.paths import (
    ROOT_DIR,
    SKIP_SCAN_DIRS,
    WEBP_MANIFEST_REL,
    is_ori_stem,
)
from tools.config.site_config import SITE_URL
from tools.media.webp_manifest import read_manifest as _read_webp_manifest

IMAGE_EXTENSIONS = frozenset({".webp", ".png", ".jpg", ".jpeg", ".gif", ".avif"})
VIDEO_EXTENSIONS = frozenset({".mp4", ".webm"})
AUDIO_EXTENSIONS = frozenset({".mp3", ".wav", ".ogg"})
DOC_EXTENSIONS = frozenset({".pdf"})
RAW_SOURCE_EXTENSIONS = frozenset({".png", ".jpg", ".jpeg"})
MEDIA_EXTENSIONS = IMAGE_EXTENSIONS | VIDEO_EXTENSIONS | AUDIO_EXTENSIONS | DOC_EXTENSIONS

MIME_TYPES = {
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".avif": "image/avif",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".pdf": "application/pdf",
}

IGNORE_FILE_CANDIDATES = (
    ".orphan_ignore",
    "tools/config/orphan_media_ignore.txt",
)
BACKUP_SUBDIR = Path("tools/tracker/backups/media")
ARCHIVE_NAME_RE = re.compile(r"^orphan_\d{8}T\d{6}Z_[0-9a-f]{8}\.zip$")
_SKIP_DIR_NAMES = frozenset(SKIP_SCAN_DIRS) | frozenset({"backups", "node_modules", "__pycache__"})
_RE_MD_REF = re.compile(
    r"(?<!\\)!?\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|((?:[^\s()]|\([^()\n]*\))+))(?:\s+[\"'][^\n]*?[\"'])?\s*\)"
)
_RE_CSS_URL = re.compile(r"url\(\s*(?:(['\"])(.*?)\1|([^)'\"\s]+))\s*\)", re.IGNORECASE)
_RE_ORI_STRIP = re.compile(r"(?:^_ori[_-]*|_ori\d*(?=$|[^a-z]))", re.IGNORECASE)
_HTML_MEDIA_ATTRS = frozenset({"src", "href", "poster", "data-full", "data-src"})
_EXTERNAL_SCHEMES = ("data:", "blob:", "mailto:", "javascript:", "tel:")


class _HtmlRefExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.refs: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        for name, value in attrs:
            if not name or not value:
                continue
            lname = name.lower()
            if lname in _HTML_MEDIA_ATTRS:
                self.refs.append(value)
            elif lname == "style":
                for match in _RE_CSS_URL.finditer(value):
                    raw = match.group(2) if match.group(2) is not None else match.group(3)
                    if raw:
                        self.refs.append(raw)


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _has_symlink_ancestor(path: Path, stop_at: Path) -> bool:
    cur = path
    stop_abs = Path(os.path.abspath(stop_at))
    while True:
        if cur.is_symlink():
            return True
        if Path(os.path.abspath(cur)) == stop_abs or cur.parent == cur:
            break
        cur = cur.parent
    return False


def safe_media_path(root_dir: Path, rel_path: str, *, projects_dir: Path | None = None) -> tuple[Path, str]:
    """Validate and resolve a projects-relative media path without following symlinks."""
    if not isinstance(rel_path, str) or not rel_path.strip() or "\x00" in rel_path:
        raise ValueError("請提供有效的媒體檔案路徑。")
    root = Path(os.path.abspath(Path(root_dir).expanduser()))
    projects = Path(os.path.abspath(projects_dir)) if projects_dir else (root / "projects")
    raw = rel_path.replace("\\", "/").strip()
    if raw.startswith("projects/"):
        raw = raw[len("projects/"):]
    raw = raw.lstrip("/")
    parts = PurePosixPath(raw).parts
    if not parts or ".." in parts or "." in parts:
        raise ValueError(f"無效的相對路徑：{rel_path}")
    candidate = Path(os.path.abspath(projects / Path(*parts)))
    if _has_symlink_ancestor(candidate, projects.parent):
        raise ValueError(f"不操作符號連結：{rel_path}")
    if not candidate.resolve().is_relative_to(projects.resolve()):
        raise ValueError(f"路徑超出 projects 目錄：{rel_path}")
    if candidate.suffix.lower() not in MEDIA_EXTENSIONS:
        raise ValueError(f"不支援的媒體副檔名：{candidate.suffix}")
    norm_rel = PurePosixPath(*parts).as_posix()
    return candidate, norm_rel


def load_ignore_patterns(root_dir: Path, extra_ignore: Sequence[str] = ()) -> list[str]:
    patterns: list[str] = []
    root = Path(root_dir)
    for rel in IGNORE_FILE_CANDIDATES:
        p = root / rel
        if not p.is_file() or p.is_symlink():
            continue
        try:
            for line in p.read_text(encoding="utf-8-sig").splitlines():
                stripped = line.strip()
                if not stripped or stripped.startswith("#"):
                    continue
                patterns.append(stripped.replace("\\", "/"))
        except (OSError, UnicodeError):
            continue
    for item in extra_ignore:
        s = str(item or "").strip().replace("\\", "/")
        if s and not s.startswith("#"):
            patterns.append(s)
    return patterns


def _matches_ignore(rel_in_projects: str, patterns: Sequence[str]) -> bool:
    full_rel = f"projects/{rel_in_projects}"
    basename = PurePosixPath(rel_in_projects).name
    for pat in patterns:
        norm = pat.lstrip("/")
        if norm.endswith("/"):
            prefix = norm.rstrip("/")
            if rel_in_projects.startswith(prefix + "/") or full_rel.startswith(prefix + "/"):
                return True
        if fnmatch.fnmatch(rel_in_projects, norm) or fnmatch.fnmatch(full_rel, norm):
            return True
        if "/" not in norm and fnmatch.fnmatch(basename, norm):
            return True
    return False


def _iter_json_strings(obj: Any) -> Iterable[str]:
    if isinstance(obj, str):
        yield obj
    elif isinstance(obj, list):
        for item in obj:
            yield from _iter_json_strings(item)
    elif isinstance(obj, Mapping):
        for val in obj.values():
            yield from _iter_json_strings(val)


def _extract_markdown_refs(markdown_text: str) -> list[str]:
    cleaned = strip_markdown_code(markdown_text)
    refs: list[str] = []
    for match in _RE_MD_REF.finditer(cleaned):
        raw = match.group(1) or match.group(2)
        if raw:
            refs.append(raw)
    parser = _HtmlRefExtractor()
    try:
        parser.feed(cleaned)
        parser.close()
    except Exception:
        pass
    refs.extend(parser.refs)
    return refs


def _expand_ref_targets(raw_value: str, site_origin: str) -> list[str]:
    if not isinstance(raw_value, str):
        return []
    text = _html_unescape(raw_value.strip())
    if not text or "\x00" in text or "\n" in text:
        return []
    low = text.lower()
    if low.startswith(_EXTERNAL_SCHEMES):
        return []
    # 處理自訂複合媒體參數 (#full=... / #poster=...)
    text = re.sub(r"%23(?=(?:full|poster)=)", "#", text, flags=re.IGNORECASE)
    parts = re.split(r"#(?:full|poster)=", text, flags=re.IGNORECASE)
    origin_host = (urlsplit(site_origin).hostname or "").lower()
    targets: list[str] = []
    for part in parts:
        token = part.strip()
        if not token:
            continue
        parsed = urlsplit(token)
        if parsed.scheme:
            if parsed.scheme.lower() in ("http", "https") and origin_host and (parsed.hostname or "").lower() == origin_host:
                token = parsed.path
            else:
                continue
        else:
            token = parsed.path
        token = unquote(token).replace("\\", "/").strip()
        if token:
            targets.append(token)
    return targets


def _resolve_candidate_rel(
    token: str,
    source_dir: Path,
    root_dir: Path,
    projects_dir: Path,
) -> list[str]:
    """Resolve a reference token relative to both the referencing file's folder and repo root."""
    candidates: list[str] = []
    raw_paths: list[Path] = []
    if token.startswith("/"):
        stripped = token.lstrip("/")
        raw_paths.append(root_dir / stripped)
        if not stripped.startswith("projects/"):
            raw_paths.append(projects_dir / stripped)
    else:
        raw_paths.append(source_dir / token)
        if token.startswith("./projects/") or token.startswith("projects/"):
            raw_paths.append(root_dir / token.lstrip("./"))
    proj_abs = Path(os.path.abspath(projects_dir))
    for path in raw_paths:
        norm = Path(os.path.abspath(path))
        try:
            rel = norm.relative_to(proj_abs).as_posix()
        except ValueError:
            continue
        if rel and rel not in candidates:
            candidates.append(rel)
    return candidates


def _ori_companion_stem(stem: str) -> str:
    stripped = _RE_ORI_STRIP.sub("", stem).strip("_-")
    return stripped.lower()


def format_bytes(size: int) -> str:
    if size < 1024:
        return f"{size} B"
    if size < 1024 * 1024:
        return f"{size / 1024:.1f} KB"
    return f"{size / (1024 * 1024):.2f} MB"


def scan_media(
    root_dir: Path | str = ROOT_DIR,
    *,
    projects_dir: Path | str | None = None,
    extra_ignore: Sequence[str] = (),
    site_url: str = SITE_URL,
) -> dict[str, Any]:
    """Scan projects/ for media files and classify referenced vs related vs ignored vs orphan."""
    root = Path(os.path.abspath(Path(root_dir).expanduser()))
    projects = Path(os.path.abspath(Path(projects_dir).expanduser())) if projects_dir else (root / "projects")
    errors: list[str] = []
    if not projects.is_dir():
        return {
            "root": str(root),
            "projects": str(projects),
            "scanned_at": datetime.now(timezone.utc).isoformat(),
            "ignore_patterns": [],
            "summary": {
                "total": 0,
                "referenced": 0,
                "related_original": 0,
                "related_source": 0,
                "ignored": 0,
                "orphan": 0,
                "orphan_bytes": 0,
                "orphan_size_label": "0 B",
            },
            "items": [],
            "orphans": [],
            "errors": [f"找不到專案目錄：{projects}"],
        }

    ignore_patterns = load_ignore_patterns(root, extra_ignore=extra_ignore)
    media_files: dict[str, dict[str, Any]] = {}
    ref_sources: dict[str, list[str]] = {}
    text_files: list[Path] = []

    for cur_root, dirs, files in os.walk(projects, onerror=lambda e: errors.append(str(e))):
        cur_path = Path(cur_root)
        dirs[:] = sorted(
            d for d in dirs
            if not d.startswith(".") and d not in _SKIP_DIR_NAMES and not (cur_path / d).is_symlink()
        )
        for name in sorted(files):
            if name.startswith("."):
                continue
            fpath = cur_path / name
            if fpath.is_symlink():
                errors.append(f"略過符號連結：{fpath}")
                continue
            ext = fpath.suffix.lower()
            rel = fpath.relative_to(projects).as_posix()
            if ext in MEDIA_EXTENSIONS:
                try:
                    st = fpath.stat()
                except OSError as exc:
                    errors.append(f"無法讀取 {rel}：{exc}")
                    continue
                media_files[rel] = {
                    "path": rel,
                    "full_path": f"projects/{rel}",
                    "name": name,
                    "folder": PurePosixPath(rel).parent.as_posix() if "/" in rel else "",
                    "ext": ext,
                    "size": st.st_size,
                    "size_label": format_bytes(st.st_size),
                    "mtime": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
                    "is_image": ext in IMAGE_EXTENSIONS,
                    "is_ori": is_ori_stem(fpath.stem),
                }
            elif name == "detail.json" or ext in (".md", ".markdown"):
                text_files.append(fpath)

    # 讀取 webp_manifest 映射（原圖 -> webp）
    manifest_sources: dict[str, str] = {}
    manifest_path = root / WEBP_MANIFEST_REL
    if manifest_path.is_file() and not manifest_path.is_symlink():
        try:
            manifest = _read_webp_manifest(manifest_path)
            for key in (manifest.get("files") or {}):
                norm_key = str(key).replace("\\", "/").lstrip("/")
                if norm_key.startswith("projects/"):
                    norm_key = norm_key[len("projects/"):]
                stem_webp = str(PurePosixPath(norm_key).with_suffix(".webp"))
                manifest_sources[norm_key] = stem_webp
        except Exception as exc:
            errors.append(f"讀取 webp_manifest 失敗（已略過）：{exc}")

    # 掃描 detail.json 與 Markdown 內所有引用
    for tf in text_files:
        tf_rel = tf.relative_to(projects).as_posix()
        try:
            raw_text = tf.read_text(encoding="utf-8-sig")
        except (OSError, UnicodeError) as exc:
            errors.append(f"讀取 {tf_rel} 失敗：{exc}")
            continue
        raw_refs: list[str] = []
        if tf.name == "detail.json":
            try:
                data = json.loads(raw_text)
            except ValueError as exc:
                errors.append(f"JSON 解析失敗 {tf_rel}：{exc}")
                continue
            for leaf in _iter_json_strings(data):
                # 僅針對可能含路徑或副檔名的字串展開，避免一般描述誤掃
                if "." in leaf:
                    raw_refs.append(leaf)
        else:
            raw_refs.extend(_extract_markdown_refs(raw_text))

        for raw_ref in raw_refs:
            for token in _expand_ref_targets(raw_ref, site_url):
                if PurePosixPath(token).suffix.lower() not in MEDIA_EXTENSIONS:
                    continue
                for cand in _resolve_candidate_rel(token, tf.parent, root, projects):
                    if cand in media_files:
                        lst = ref_sources.setdefault(cand, [])
                        if tf_rel not in lst:
                            lst.append(tf_rel)

    referenced_set = set(ref_sources.keys())

    # 依資料夾建立已引用檔名主體索引，辨識 _ori 原圖與已轉 WebP 的來源原圖
    folder_ref_stems: dict[str, set[str]] = {}
    folder_ref_webp_stems: dict[str, set[str]] = {}
    for ref_rel in referenced_set:
        pp = PurePosixPath(ref_rel)
        folder = pp.parent.as_posix() if "/" in ref_rel else ""
        stem_low = pp.stem.lower()
        folder_ref_stems.setdefault(folder, set()).add(stem_low)
        if pp.suffix.lower() == ".webp":
            folder_ref_webp_stems.setdefault(folder, set()).add(stem_low)

    counts = {
        "referenced": 0,
        "related_original": 0,
        "related_source": 0,
        "ignored": 0,
        "orphan": 0,
    }
    orphan_bytes = 0
    items: list[dict[str, Any]] = []
    orphans: list[dict[str, Any]] = []

    for rel in sorted(media_files.keys()):
        info = dict(media_files[rel])
        folder = info["folder"]
        stem = PurePosixPath(rel).stem
        ext = info["ext"]
        if rel in referenced_set:
            status = "referenced"
            info["refs"] = ref_sources[rel]
            info["reason"] = f"被 {len(ref_sources[rel])} 個檔案引用"
        elif _matches_ignore(rel, ignore_patterns):
            status = "ignored"
            info["refs"] = []
            info["reason"] = "符合忽略規則"
        elif info["is_ori"] and _ori_companion_stem(stem) in folder_ref_stems.get(folder, set()):
            status = "related_original"
            info["refs"] = []
            info["reason"] = "已引用檔案之 _ori 關聯原圖"
        elif ext in RAW_SOURCE_EXTENSIONS and (
            stem.lower() in folder_ref_webp_stems.get(folder, set())
            or manifest_sources.get(rel) in referenced_set
        ):
            status = "related_source"
            info["refs"] = []
            info["reason"] = "已引用 WebP 之來源原圖"
        else:
            status = "orphan"
            info["refs"] = []
            info["reason"] = "未在任何 detail.json 或 Markdown 中引用"
            orphan_bytes += info["size"]
            orphans.append(info)
        info["status"] = status
        counts[status] += 1
        items.append(info)

    return {
        "root": str(root),
        "projects": str(projects),
        "scanned_at": datetime.now(timezone.utc).isoformat(),
        "ignore_patterns": ignore_patterns,
        "summary": {
            "total": len(items),
            **counts,
            "orphan_bytes": orphan_bytes,
            "orphan_size_label": format_bytes(orphan_bytes),
        },
        "items": items,
        "orphans": orphans,
        "errors": errors,
    }


def _safe_backup_dir(root_dir: Path, backup_dir: Path | str | None = None) -> Path:
    root = Path(os.path.abspath(Path(root_dir).expanduser()))
    target = Path(os.path.abspath(Path(backup_dir).expanduser())) if backup_dir else (root / BACKUP_SUBDIR)
    if _has_symlink_ancestor(target, root.parent):
        raise ValueError("備份目錄不可包含符號連結。")
    return target


def quarantine_orphans(
    root_dir: Path | str,
    rel_paths: Sequence[str],
    *,
    projects_dir: Path | str | None = None,
    backup_dir: Path | str | None = None,
    label: str = "孤兒媒體隔離備份",
) -> dict[str, Any]:
    """Pack selected media files into a verified timestamp .zip before removing originals."""
    if not rel_paths:
        raise ValueError("請至少選擇一個要隔離的媒體檔案。")
    root = Path(os.path.abspath(Path(root_dir).expanduser()))
    projects = Path(os.path.abspath(Path(projects_dir).expanduser())) if projects_dir else (root / "projects")
    bdir = _safe_backup_dir(root, backup_dir)

    targets: list[tuple[Path, str, int, str]] = []
    seen: set[str] = set()
    for raw in rel_paths:
        abs_path, norm_rel = safe_media_path(root, raw, projects_dir=projects)
        if norm_rel in seen:
            continue
        if not abs_path.is_file():
            raise FileNotFoundError(f"找不到媒體檔案：{norm_rel}")
        seen.add(norm_rel)
        targets.append((abs_path, norm_rel, abs_path.stat().st_size, _sha256_file(abs_path)))

    created_at = datetime.now(timezone.utc)
    stamp = created_at.strftime("%Y%m%dT%H%M%SZ")
    archive_name = f"orphan_{stamp}_{secrets.token_hex(4)}.zip"
    bdir.mkdir(parents=True, exist_ok=True)
    archive_path = bdir / archive_name

    manifest = {
        "schema": 1,
        "archive": archive_name,
        "label": str(label),
        "created_at": created_at.isoformat(),
        "total_bytes": sum(t[2] for t in targets),
        "files": [
            {
                "path": norm_rel,
                "arcname": f"projects/{norm_rel}",
                "size": size,
                "sha256": sha,
            }
            for _, norm_rel, size, sha in targets
        ],
    }

    fd, tmp_name = tempfile.mkstemp(dir=str(bdir), prefix=".orphan_", suffix=".zip.tmp")
    os.close(fd)
    tmp_path = Path(tmp_name)
    try:
        with zipfile.ZipFile(tmp_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for abs_path, norm_rel, _, _ in targets:
                zf.write(abs_path, arcname=f"projects/{norm_rel}")
            zf.writestr("_manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8"))
        # 驗證壓縮檔完整性後再原子替換與移除原檔
        with zipfile.ZipFile(tmp_path, "r") as zf:
            bad = zf.testzip()
            if bad is not None:
                raise IOError(f"備份壓縮檔驗證失敗（損毀項目：{bad}），已取消移除原檔。")
        os.replace(tmp_path, archive_path)
    except Exception:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass
        raise

    removed: list[str] = []
    for abs_path, norm_rel, _, _ in targets:
        abs_path.unlink()
        removed.append(norm_rel)

    return {
        "archive": archive_name,
        "archive_path": str(archive_path),
        "created_at": created_at.isoformat(),
        "count": len(removed),
        "total_bytes": manifest["total_bytes"],
        "total_size_label": format_bytes(manifest["total_bytes"]),
        "files": removed,
    }


def list_quarantine_archives(
    root_dir: Path | str = ROOT_DIR,
    *,
    backup_dir: Path | str | None = None,
) -> list[dict[str, Any]]:
    root = Path(os.path.abspath(Path(root_dir).expanduser()))
    bdir = _safe_backup_dir(root, backup_dir)
    if not bdir.is_dir():
        return []
    archives: list[dict[str, Any]] = []
    for path in sorted(bdir.glob("orphan_*.zip"), key=lambda p: p.name, reverse=True):
        if path.is_symlink() or not ARCHIVE_NAME_RE.fullmatch(path.name):
            continue
        entry: dict[str, Any] = {
            "archive": path.name,
            "zip_bytes": path.stat().st_size,
            "zip_size_label": format_bytes(path.stat().st_size),
            "created_at": datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc).isoformat(),
            "label": "孤兒媒體隔離備份",
            "count": 0,
            "total_bytes": 0,
            "total_size_label": "0 B",
            "files": [],
        }
        try:
            with zipfile.ZipFile(path, "r") as zf:
                meta = json.loads(zf.read("_manifest.json").decode("utf-8"))
                files = meta.get("files") if isinstance(meta, dict) else []
                if isinstance(files, list):
                    entry["files"] = [str(f.get("path", "")) for f in files if isinstance(f, dict)]
                    entry["count"] = len(entry["files"])
                if isinstance(meta, dict):
                    entry["created_at"] = str(meta.get("created_at") or entry["created_at"])
                    entry["label"] = str(meta.get("label") or entry["label"])
                    tb = int(meta.get("total_bytes") or 0)
                    entry["total_bytes"] = tb
                    entry["total_size_label"] = format_bytes(tb)
        except Exception:
            entry["corrupt"] = True
        archives.append(entry)
    return archives


def restore_quarantine_archive(
    root_dir: Path | str,
    archive_name: str,
    *,
    projects_dir: Path | str | None = None,
    backup_dir: Path | str | None = None,
    overwrite: bool = False,
) -> dict[str, Any]:
    """Restore files from a quarantine .zip archive with sha256 verification."""
    if not isinstance(archive_name, str) or not ARCHIVE_NAME_RE.fullmatch(archive_name):
        raise ValueError("無效的隔離備份檔名。")
    root = Path(os.path.abspath(Path(root_dir).expanduser()))
    projects = Path(os.path.abspath(Path(projects_dir).expanduser())) if projects_dir else (root / "projects")
    bdir = _safe_backup_dir(root, backup_dir)
    archive_path = bdir / archive_name
    if not archive_path.is_file() or archive_path.is_symlink():
        raise FileNotFoundError(f"找不到隔離備份：{archive_name}")

    with zipfile.ZipFile(archive_path, "r") as zf:
        meta = json.loads(zf.read("_manifest.json").decode("utf-8"))
        entries = meta.get("files") if isinstance(meta, dict) else None
        if not isinstance(entries, list) or not entries:
            raise ValueError("備份清單為空或格式損毀。")

        plan: list[tuple[Path, str, bytes]] = []
        for item in entries:
            if not isinstance(item, dict):
                raise ValueError("備份清單項目格式錯誤。")
            norm_rel_raw = str(item.get("path") or "")
            arcname = str(item.get("arcname") or f"projects/{norm_rel_raw}")
            expected_sha = str(item.get("sha256") or "")
            dest_path, norm_rel = safe_media_path(root, norm_rel_raw, projects_dir=projects)
            if dest_path.exists() and not overwrite:
                raise FileExistsError(f"目標檔案已存在，請改用覆寫還原：{norm_rel}")
            raw_bytes = zf.read(arcname)
            actual_sha = hashlib.sha256(raw_bytes).hexdigest()
            if expected_sha and actual_sha != expected_sha:
                raise ValueError(f"備份雜湊值不符，停止還原：{norm_rel}")
            plan.append((dest_path, norm_rel, raw_bytes))

    restored: list[str] = []
    total_bytes = 0
    for dest_path, norm_rel, raw_bytes in plan:
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp_name = tempfile.mkstemp(dir=str(dest_path.parent), prefix=f".{dest_path.name}.", suffix=".tmp")
        try:
            with os.fdopen(fd, "wb") as stream:
                stream.write(raw_bytes)
                stream.flush()
            os.replace(tmp_name, dest_path)
        except Exception:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
            raise
        restored.append(norm_rel)
        total_bytes += len(raw_bytes)

    return {
        "archive": archive_name,
        "count": len(restored),
        "total_bytes": total_bytes,
        "total_size_label": format_bytes(total_bytes),
        "files": restored,
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Azustock 孤兒媒體清理器（預設 --dry-run，--apply 會先打包隔離備份）")
    parser.add_argument("--root", type=Path, default=ROOT_DIR, help="網站根目錄")
    parser.add_argument("--projects", type=Path, default=None, help="自訂 projects 目錄")
    parser.add_argument("--file", default="", help="僅篩選符合 glob 的孤兒路徑（例如 */old_*.webp）")
    parser.add_argument("--dry-run", action="store_true", help="唯讀預覽（預設行為）")
    parser.add_argument("--apply", action="store_true", help="打包隔離 .zip 後移除孤兒媒體")
    parser.add_argument("--list-backups", action="store_true", help="列出所有隔離備份 .zip")
    parser.add_argument("--restore", metavar="ARCHIVE", help="從指定隔離備份 .zip 還原檔案")
    parser.add_argument("--overwrite", action="store_true", help="搭配 --restore 允許覆寫既有檔案")
    parser.add_argument("--json", action="store_true", help="以 JSON 格式輸出")
    args = parser.parse_args(argv)

    try:
        if args.list_backups:
            archives = list_quarantine_archives(args.root)
            if args.json:
                print(json.dumps({"backups": archives}, ensure_ascii=False, indent=2))
            elif not archives:
                print("目前沒有孤兒媒體隔離備份。")
            else:
                for arc in archives:
                    print(f"- {arc['archive']} ({arc['count']} 檔, {arc['total_size_label']}, {arc['created_at']})")
            return 0

        if args.restore:
            res = restore_quarantine_archive(
                args.root,
                args.restore,
                projects_dir=args.projects,
                overwrite=args.overwrite,
            )
            if args.json:
                print(json.dumps(res, ensure_ascii=False, indent=2))
            else:
                print(f"已從 {res['archive']} 還原 {res['count']} 個檔案（{res['total_size_label']}）。")
            return 0

        report = scan_media(args.root, projects_dir=args.projects)
        orphans = report["orphans"]
        if args.file:
            pat = args.file.replace("\\", "/")
            orphans = [o for o in orphans if fnmatch.fnmatch(o["path"], pat) or fnmatch.fnmatch(o["name"], pat)]

        if args.apply and not args.dry_run:
            if not orphans:
                payload = {"applied": False, "reason": "無符合條件的孤兒媒體檔案。", "summary": report["summary"]}
                print(json.dumps(payload, ensure_ascii=False, indent=2) if args.json else payload["reason"])
                return 0
            res = quarantine_orphans(args.root, [o["path"] for o in orphans], projects_dir=args.projects)
            payload = {"applied": True, **res}
            if args.json:
                print(json.dumps(payload, ensure_ascii=False, indent=2))
            else:
                print(f"已隔離 {res['count']} 個孤兒媒體（{res['total_size_label']}）至 {res['archive']}。")
            return 0

        if args.json:
            print(json.dumps({**report, "selected_orphans": orphans, "dry_run": True}, ensure_ascii=False, indent=2))
        else:
            s = report["summary"]
            print(
                f"[DRY-RUN] 共掃描 {s['total']} 個媒體檔："
                f"已引用 {s['referenced']}、關聯 _ori {s['related_original']}、"
                f"WebP 來源 {s['related_source']}、忽略 {s['ignored']}、"
                f"孤兒 {s['orphan']}（{s['orphan_size_label']}）"
            )
            for item in orphans:
                print(f"  - {item['path']} ({item['size_label']})")
            if orphans:
                print("提示：確認無誤後可加上 --apply 打包隔離備份並移除原檔。")
        return 0
    except Exception as exc:
        print(f"操作失敗：{exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
