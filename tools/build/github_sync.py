"""GitHub 遠端儲存庫 Metadata 同步與私人儲存庫偵測引擎。"""
import json
import os
import re
import threading
from concurrent.futures import ThreadPoolExecutor
import urllib.error
import urllib.request
from urllib.parse import quote, urlencode

from tools.common.cout import cout
from tools.common.paths import RE_DATE_ISO as RE_DATE_STR

GITHUB_API_BASE = "https://api.github.com"
GITHUB_API_TIMEOUT = 10
GITHUB_TOKEN_ENV_KEYS = ("GH_SYNC_TOKEN", "GH_TOKEN", "GITHUB_SYNC_TOKEN", "GITHUB_TOKEN")
GITHUB_LOCAL_SECRET_FILES = (".github_sync.json", "tools/.secrets.json")
GITHUB_DEFAULT_SYNC_FIELDS = ("version", "date", "updated")
GITHUB_DATE_SYNC_FIELDS = ("date", "updated", "new")
GITHUB_REMOTE_JSON_RESERVED_KEYS = frozenset({"github", "order", "category", "cover", "groups", "hide_link"})

RE_GITHUB_REPO_URL = re.compile(r'^https?://(?:www\.)?github\.com/([^/\s]+)/([^/\s#?]+?)(?:\.git)?/?$', re.IGNORECASE)

_UNSET = object()
_GITHUB_API_MEMO = {}
_GITHUB_API_LOCK = threading.Lock()
_SKIP_GITHUB_SYNC = False


def clear_github_cache():
    with _GITHUB_API_LOCK:
        _GITHUB_API_MEMO.clear()


def set_skip_github_sync(flag: bool):
    global _SKIP_GITHUB_SYNC
    _SKIP_GITHUB_SYNC = bool(flag)


def _get_github_token(cout_obj=cout):
    """依序從環境變數與本地私密 JSON 檔取得 GitHub Token（環境變數優先，供 GitHub Actions 使用）"""
    for env_key in GITHUB_TOKEN_ENV_KEYS:
        token = os.getenv(env_key, "").strip()
        if token:
            return token

    for secret_path in GITHUB_LOCAL_SECRET_FILES:
        if not os.path.isfile(secret_path):
            continue
        try:
            with open(secret_path, "r", encoding="utf-8") as f:
                secret_data = json.load(f)
            if isinstance(secret_data, dict):
                for key in (*GITHUB_TOKEN_ENV_KEYS, "token"):
                    val = secret_data.get(key)
                    if isinstance(val, str) and val.strip():
                        return val.strip()
        except Exception as e:
            cout_obj.warn(f"無法讀取本地私密設定檔 {secret_path}：{e}")
    return ""


def _parse_github_repo(*candidates):
    """依序解析 'owner/repo' 或 GitHub 網址（如 github.repo / link / hide_link）為標準 'owner/repo' 字串"""
    for candidate in candidates:
        if not isinstance(candidate, str):
            continue
        text = candidate.strip()
        if not text:
            continue
        url_match = RE_GITHUB_REPO_URL.match(text)
        if url_match:
            return f"{url_match.group(1)}/{url_match.group(2)}"
        parts = [p for p in text.strip('/').split('/') if p]
        if len(parts) == 2 and all(parts):
            repo_name = parts[1][:-4] if parts[1].endswith('.git') else parts[1]
            return f"{parts[0]}/{repo_name}"
    return None


def _github_api_get(endpoint, *, raw=False, allow_404=False, cout_obj=cout):
    """對 GitHub REST API 發送 GET 請求（含單次建置記憶體快取）"""
    cache_key = (endpoint, raw)
    with _GITHUB_API_LOCK:
        if cache_key in _GITHUB_API_MEMO:
            cached = _GITHUB_API_MEMO[cache_key]
            if cached is None and not allow_404:
                raise RuntimeError(f"GitHub API 404 Not Found: {endpoint}")
            return cached

    url = f"{GITHUB_API_BASE}{endpoint}"
    headers = {
        "User-Agent": "Azustock-Site-Builder",
        "X-GitHub-Api-Version": "2022-11-28",
        "Accept": "application/vnd.github.raw+json" if raw else "application/vnd.github+json",
    }
    token = _get_github_token(cout_obj=cout_obj)
    if token:
        if not token.isascii():
            raise RuntimeError("GitHub Token 包含非 ASCII 字元，請確認已將範例文字替換為實際的 Token。")
        headers["Authorization"] = f"Bearer {token}"

    req = urllib.request.Request(url, headers=headers, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=GITHUB_API_TIMEOUT) as resp:
            payload = resp.read().decode("utf-8")
            result = json.loads(payload)
            with _GITHUB_API_LOCK:
                _GITHUB_API_MEMO[cache_key] = result
            return result
    except urllib.error.HTTPError as e:
        if e.code == 404 and allow_404:
            with _GITHUB_API_LOCK:
                _GITHUB_API_MEMO[cache_key] = None
            return None
        hint = "（若為 Private Repo，請確認環境變數 GH_SYNC_TOKEN 具備該儲存庫讀取權限）" if e.code in (401, 403, 404) else ""
        raise RuntimeError(f"HTTP {e.code} {e.reason}: {endpoint}{hint}") from e
    except (urllib.error.URLError, TimeoutError) as e:
        raise RuntimeError(f"連線失敗 ({endpoint}): {e}") from e
    except json.JSONDecodeError as e:
        raise RuntimeError(f"JSON 解析失敗 ({endpoint}): {e}") from e


def _iso_to_date_str(iso_text):
    if not isinstance(iso_text, str) or len(iso_text) < 10:
        return None
    date_part = iso_text[:10]
    return date_part if RE_DATE_STR.match(date_part) else None


def _merge_tags(local_tags, remote_tags, mode="merge"):
    clean_remote = [str(t).strip() for t in (remote_tags or []) if str(t).strip()]
    if mode == "replace":
        return clean_remote
    result = list(local_tags) if isinstance(local_tags, list) else []
    existing_lower = {str(t).split(':')[0].strip().lower() for t in result}
    for tag in clean_remote:
        tag_key = tag.split(':', 1)[0].strip().lower()
        if tag_key not in existing_lower:
            result.append(tag)
            existing_lower.add(tag_key)
    return result


def normalize_github_version(raw_version):
    """遠端版號僅在以數字開頭時補上小寫 v；保留既有前綴及大小寫。"""
    version = str(raw_version).strip() if raw_version is not None else ""
    return f"v{version}" if version.startswith(tuple("0123456789")) else version


def _apply_remote_source_file(
    merged, synced, *, repo, repo_api_base, source_file, branch, sync_fields, tags_mode, context, cout_obj
):
    """從遠端儲存庫 JSON 檔同步欄位至 merged / synced。"""
    file_endpoint = f"{repo_api_base}/contents/{quote(source_file, safe='/')}"
    if branch:
        file_endpoint += f"?{urlencode({'ref': branch})}"
    remote_json = _github_api_get(file_endpoint, raw=True, allow_404=True, cout_obj=cout_obj)
    if remote_json is None:
        cout_obj.warn(f"{context} 在 {repo} 找不到遠端檔案 '{source_file}'。")
        return
    if not isinstance(remote_json, dict):
        cout_obj.warn(f"{context} 的遠端檔案 '{source_file}' 頂層不是 JSON 物件，已略過。")
        return

    candidate_keys = (
        [k for k in remote_json.keys() if k not in GITHUB_REMOTE_JSON_RESERVED_KEYS]
        if sync_fields is None
        else [k for k in sync_fields if k in remote_json and k != "github"]
    )
    for key in candidate_keys:
        val = remote_json.get(key)
        if val is None or val == "":
            continue
        if key == "tags" and isinstance(val, list):
            merged["tags"] = _merge_tags(merged.get("tags"), val, mode=tags_mode)
            synced["tags"] = merged["tags"]
        elif key == "version":
            clean_ver = normalize_github_version(val)
            if clean_ver:
                merged["version"] = clean_ver
                synced["version"] = clean_ver
        else:
            merged[key] = val
            synced[key] = val


def _resolve_github_sync_date(
    *, repo_api_base, target_file, branch, date_source, get_latest_release, get_repo_info, cout_obj
):
    """依目標檔案 commit、latest release 或 repo push 時間解析同步日期字串。"""
    if target_file:
        commit_params = {"path": target_file, "per_page": 1}
        if branch:
            commit_params["sha"] = branch
        commits = _github_api_get(f"{repo_api_base}/commits?{urlencode(commit_params)}", allow_404=True, cout_obj=cout_obj)
        if isinstance(commits, list) and commits:
            commit_info = commits[0].get("commit", {})
            iso = (commit_info.get("committer") or commit_info.get("author") or {}).get("date")
            return _iso_to_date_str(iso)
        return None

    synced_date = None
    if date_source != "push":
        rel = get_latest_release()
        if isinstance(rel, dict):
            synced_date = _iso_to_date_str(rel.get("published_at") or rel.get("created_at"))
    if not synced_date:
        info = get_repo_info()
        if isinstance(info, dict):
            synced_date = _iso_to_date_str(info.get("pushed_at") or info.get("updated_at"))
    return synced_date


def _apply_github_api_fields(
    merged, synced, *, api_needed, repo_api_base, target_file, branch, date_source, tags_mode, cout_obj
):
    """透過 GitHub REST API 補齊尚未同步的 version / date / updated / description / tags。"""
    repo_info = None
    latest_release = _UNSET

    def get_repo_info():
        nonlocal repo_info
        if repo_info is None:
            repo_info = _github_api_get(repo_api_base, cout_obj=cout_obj)
        return repo_info

    def get_latest_release():
        nonlocal latest_release
        if latest_release is _UNSET:
            latest_release = _github_api_get(f"{repo_api_base}/releases/latest", allow_404=True, cout_obj=cout_obj)
        return latest_release

    if "version" in api_needed:
        rel = get_latest_release()
        clean_ver = normalize_github_version(rel.get("tag_name") if isinstance(rel, dict) else None)
        if not clean_ver:
            tags_resp = _github_api_get(f"{repo_api_base}/tags?per_page=1", allow_404=True, cout_obj=cout_obj)
            if isinstance(tags_resp, list) and tags_resp:
                clean_ver = normalize_github_version(tags_resp[0].get("name"))
        if clean_ver:
            merged["version"] = clean_ver
            synced["version"] = clean_ver

    synced_date = synced.get("date")
    if any(k in api_needed for k in GITHUB_DATE_SYNC_FIELDS) and not synced_date:
        synced_date = _resolve_github_sync_date(
            repo_api_base=repo_api_base,
            target_file=target_file,
            branch=branch,
            date_source=date_source,
            get_latest_release=get_latest_release,
            get_repo_info=get_repo_info,
            cout_obj=cout_obj,
        )
    if synced_date:
        for field in GITHUB_DATE_SYNC_FIELDS:
            if field in api_needed:
                merged[field] = synced_date
                synced[field] = synced_date

    if "description" in api_needed:
        info = get_repo_info()
        desc = (info.get("description") or "").strip() if isinstance(info, dict) else ""
        if desc:
            merged["description"] = desc
            synced["description"] = desc

    if "tags" in api_needed:
        info = get_repo_info()
        topics = info.get("topics") if isinstance(info, dict) else None
        if isinstance(topics, list) and topics:
            merged["tags"] = _merge_tags(merged.get("tags"), topics, mode=tags_mode)
            synced["tags"] = merged["tags"]


def sync_github_metadata(raw_data, context, *, cout_obj=cout):
    """
    依 detail.json 內的 'github' 設定，從外部 GitHub 儲存庫同步 Metadata。
    同時支援遠端 JSON 檔模式 (github.source_file) 與 GitHub REST API 模式。
    任何網路或權限錯誤皆自動降級為本地 detail.json 數值，不中斷建置。
    """
    if _SKIP_GITHUB_SYNC:
        return raw_data, {}
    gh_cfg = raw_data.get("github")
    if not gh_cfg:
        return raw_data, {}

    if isinstance(gh_cfg, str):
        gh_cfg = {"repo": gh_cfg}
    elif not isinstance(gh_cfg, dict):
        cout_obj.warn(f"{context} 的 github 設定格式無效，已略過。")
        return raw_data, {}

    repo = _parse_github_repo(gh_cfg.get("repo"), raw_data.get("link"), raw_data.get("hide_link"))
    if not repo:
        cout_obj.warn(f"{context} 的 github.repo 無法解析，已略過遠端同步。")
        return raw_data, {}

    owner, repo_name = repo.split('/', 1)
    repo_api_base = f"/repos/{quote(owner, safe='')}/{quote(repo_name, safe='')}"
    branch = str(gh_cfg.get("branch") or "").strip() or None
    source_file = str(gh_cfg.get("source_file") or "").strip().lstrip('/') or None
    target_file = str(gh_cfg.get("file") or "").strip().lstrip('/') or None
    date_source = str(gh_cfg.get("date_source") or "release").strip().lower()
    tags_mode = str(gh_cfg.get("tags_mode") or "merge").strip().lower()

    explicit_sync = gh_cfg.get("sync")
    if isinstance(explicit_sync, list):
        sync_fields = [str(f).strip() for f in explicit_sync if str(f).strip()]
    elif source_file:
        sync_fields = None
    else:
        sync_fields = list(GITHUB_DEFAULT_SYNC_FIELDS)

    merged = dict(raw_data)
    synced = {}
    try:
        if source_file:
            _apply_remote_source_file(
                merged, synced,
                repo=repo, repo_api_base=repo_api_base, source_file=source_file,
                branch=branch, sync_fields=sync_fields, tags_mode=tags_mode,
                context=context, cout_obj=cout_obj,
            )

        api_needed = set(sync_fields or []) - set(synced.keys())
        if api_needed:
            _apply_github_api_fields(
                merged, synced,
                api_needed=api_needed, repo_api_base=repo_api_base, target_file=target_file,
                branch=branch, date_source=date_source, tags_mode=tags_mode, cout_obj=cout_obj,
            )

        effective_date = synced.get("date") or synced.get("updated")
        clean_eff = effective_date.strip().replace("/", "-") if isinstance(effective_date, str) else ""
        if clean_eff and RE_DATE_STR.match(clean_eff) and "new" not in synced:
            local_new_key = "new" if "new" in merged else ("NEW" if "NEW" in merged else None)
            local_new_val = merged.get(local_new_key) if local_new_key else None
            if isinstance(local_new_val, str):
                clean_new = local_new_val.strip().replace("/", "-")
                if RE_DATE_STR.match(clean_new) and clean_eff < clean_new:
                    if local_new_key == "NEW":
                        merged.pop("NEW", None)
                    merged["new"] = clean_eff
                    synced["new"] = clean_eff

        if synced:
            summary = ", ".join(f"{k}={synced[k]}" for k in synced if k != "tags")
            if "tags" in synced:
                summary = f"{summary}, tags({len(synced['tags'])})" if summary else f"tags({len(synced['tags'])})"
            cout_obj.action("GitHub 同步", f"{context} ← {repo} ({summary})", icon_key='refresh', color='cyan', tree=True)
    except Exception as error:
        cout_obj.warn(f"GitHub 同步失敗 ({context} / {repo})，將沿用本地 detail.json：{error}")
        return raw_data, {}

    return merged, synced


def _is_ci_environment():
    return (
        os.getenv("GITHUB_ACTIONS", "").strip().lower() == "true"
        or os.getenv("CI", "").strip().lower() == "true"
    )


def writeback_github_sync_detail(detail_path, raw_data, synced, *, write_fn=None, cout_obj=cout):
    """在本地環境將 GitHub 同步後有變動的欄位回寫至 detail.json（CI 環境自動略過）。"""
    if _is_ci_environment() or not detail_path or not synced or not isinstance(raw_data, dict):
        return False
    updated_doc = dict(raw_data)
    changed_keys = []
    for key, val in synced.items():
        upper_key = key.upper()
        if key in ("new", "updated") and upper_key in updated_doc and upper_key != key:
            updated_doc.pop(upper_key, None)
        if updated_doc.get(key) != val:
            updated_doc[key] = val
            changed_keys.append(key)
    if not changed_keys:
        return False
    encoded = json.dumps(updated_doc, ensure_ascii=False, indent=2) + "\n"
    if write_fn is not None:
        changed = write_fn(detail_path, encoded)
    else:
        with open(detail_path, "w", encoding="utf-8") as f:
            f.write(encoded)
        changed = True
    if changed:
        cout_obj.action(
            "回寫本地設定",
            f"{detail_path} ({', '.join(changed_keys)})",
            icon_key='refresh',
            color='green',
            tree=True,
        )
    return bool(changed)


def _is_github_repo_private(repo, context="", *, cout_obj=cout):
    """透過 GitHub API 查詢指定儲存庫是否為私人儲存庫（沿用 _GITHUB_API_MEMO 快取）"""
    if _SKIP_GITHUB_SYNC or not repo or '/' not in repo:
        return None
    owner, repo_name = repo.split('/', 1)
    endpoint = f"/repos/{quote(owner, safe='')}/{quote(repo_name, safe='')}"
    try:
        info = _github_api_get(endpoint, allow_404=True, cout_obj=cout_obj)
        if isinstance(info, dict) and isinstance(info.get("private"), bool):
            return info["private"]
    except Exception as error:
        if context:
            cout_obj.warn(f"無法檢查 {context} ({repo}) 的公開狀態，將依本地設定處理：{error}")
    return None


def _should_omit_project_link(raw_proj_data, context, *, cout_obj=cout):
    """判斷是否應從 all_projects.json 中略過 link 欄位。"""
    link = raw_proj_data.get("link")
    if not link:
        return False

    explicit = raw_proj_data.get("hide_link")
    if isinstance(explicit, bool):
        return explicit
    if isinstance(explicit, str) and explicit.strip():
        return True

    gh_cfg = raw_proj_data.get("github")
    if isinstance(gh_cfg, dict):
        gh_hide = gh_cfg.get("hide_link")
        if isinstance(gh_hide, bool):
            return gh_hide
        if gh_cfg.get("private") is True:
            return True

    link_repo = _parse_github_repo(link)
    if link_repo and _is_github_repo_private(link_repo, context, cout_obj=cout_obj) is True:
        cout_obj.action(
            "隱藏私人連結",
            f"{context} 的 link 指向私人儲存庫 ({link_repo})，已略過寫入 all_projects.json。",
            icon_key='skip', color='yellow', tree=True,
        )
        return True

    return False


def prefetch_github_repos(raw_items, *, cout_obj=cout, max_workers: int = 8) -> int:
    """平行預抓所有不重複 GitHub repo 的基本資訊與最新 release 進記憶體快取。"""
    if _SKIP_GITHUB_SYNC:
        return 0
    repos = []
    seen = set()
    for item in raw_items or ():
        if not isinstance(item, dict):
            continue
        gh_cfg = item.get("github")
        candidates = []
        if isinstance(gh_cfg, dict):
            if gh_cfg.get("repo"):
                candidates.append(gh_cfg.get("repo"))
        elif isinstance(gh_cfg, str):
            candidates.append(gh_cfg)
        for key in ("link", "hide_link"):
            if item.get(key):
                candidates.append(item.get(key))
        repo_slug = _parse_github_repo(*candidates)
        if repo_slug and repo_slug not in seen:
            seen.add(repo_slug)
            repos.append(repo_slug)
    if len(repos) < 2:
        return len(repos)

    def _warm(slug):
        try:
            _github_api_get(f"/repos/{slug}", allow_404=True, cout_obj=cout_obj)
        except Exception:
            pass
        try:
            _github_api_get(f"/repos/{slug}/releases/latest", allow_404=True, cout_obj=cout_obj)
        except Exception:
            pass

    workers = min(max_workers, len(repos))
    cout_obj.info(f"平行預抓 {len(repos)} 個 GitHub 儲存庫資訊（{workers} 執行緒）...", icon_key='rocket')
    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(_warm, repos))
    return len(repos)
