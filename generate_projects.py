import copy
import os
import sys
import json
import re
import time
import hashlib
import html as html_lib
import posixpath
from collections import Counter
from dataclasses import dataclass, field
from typing import Optional
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode, unquote, quote

from tools.common.build_cache import stat_key, atomic_write, signature, file_lock, file_hash, configure_hash_cache, flush_hash_cache
from tools.media.convert_webp import generate_cover_thumbnail
from tools.build.update_paths import update_extensions_to_webp
from tools.build.seo_feeds import generate_seo_files, is_public_indexable
from tools.build.reading_stats import estimate_reading_stats
from tools.build.github_sync import (
    clear_github_cache,
    set_skip_github_sync,
    prefetch_github_repos,
    sync_github_metadata,
    writeback_github_sync_detail,
    _should_omit_project_link,
)
from tools.build.expiration_check import (
    _transform_markdown_outside_code,
    check_expiration_reminders,
    check_markdown_highlight_expirations,
)
from tools.build.media_pipeline import (
    IMAGE_PROFILES,
    OG_OUTPUT_SIZE,
    OG_CONTENT_SIZE,
    OG_QUALITY,
    PDF_RENDER_SCALE,
    PDF_RENDER_OVERSAMPLE,
    PDF_RENDER_STRATEGY,
    ImageTask,
    clear_media_caches,
    convert_project_images,
    get_image_dimensions,
    has_webp_changes,
    create_og_image,
    generate_pdf_thumbnail,
    run_image_tasks as _run_image_tasks_impl,
)
from tools.build.debug_overrides import (
    apply_local_debug_overrides,
    build_debug_opts,
    parse_cli_args,
    prompt_local_debug_menu,
)
from tools.common.cout import cout
try:
    from tools.config.site_config import (
        SITE_URL, BANNER_PATH, BANNER_URL, SYS_TAGS, TAG_EXPIRE_DAYS, METADATA_FLAG_TAGS, inject, minify_js_css,
    )
except Exception as _cfg_err:
    cout.error(f"讀取或驗證 tools/config/site_config.json 失敗：{_cfg_err}")
    raise
from tools.common.paths import BUILD_LOCK_REL, CACHE_DIR, CACHE_REL, RE_FOLDER_META, ROOT_DIR, SKIP_SCAN_DIRS, parse_folder_meta
from tools.common.web_server import sync_version_snapshot_for_build
from tools.deployment.release_validation import (
    HASH_HEX_LENGTH, DATA_VERSION_FILES, collect_log_entries,
    is_public_log, public_log_record, load_log_groups, validate_version, replace_config_version,
)

# ==========================================
# 🧠 細項 Hash 快取與版本控制設定
# ==========================================
API_LOGIC_VERSION = "U2026-11-18"
HTML_LOGIC_VERSION = "U2026-12-08"
IMAGE_LOGIC_VERSION = "U2026-12-08"

BASE_URL = SITE_URL
API_DIR = "api"
JS_SOURCE_PATH = "main.js"
HASH_CHUNK_SIZE = 1024 * 1024
_UNSET = object()

VALID_IMAGE_EXTS = frozenset({'.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg'})
RASTER_IMAGE_EXTS = VALID_IMAGE_EXTS - {'.svg'}
VALID_MEDIA_EXTS = VALID_IMAGE_EXTS | frozenset({'.mp4', '.webm', '.ogg', '.mp3', '.wav', '.pdf'})
META_FLAG_KEYS = ('pinned', *METADATA_FLAG_TAGS, 'hidden', 'sensitive', 'required_key', 'lock_mode', 'key')

RE_LANG_CODE = re.compile(r'[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*')
RE_DYNAMIC_TEXT = re.compile(r'\?\?\[(.*?)\](?:[ \t]*"([^"]+)")?\s*([\s\S]*?)\s*\?\?')
RE_MD_IMG = re.compile(r'(?<!\\)!\[([^\]]*)\]\(((?:[^()\n]|\([^()\n]*\))+)\)')
RE_HTML_IMG = re.compile(r'(<img[^>]+src=["\'])([^"\']+)(["\'][^>]*>)')
RE_IMG_TITLE = re.compile(r'(.*?)\s+(["\'])(.*?)\2$')

SHARE_HTML_TEMPLATE = """<!DOCTYPE html>
<html lang="zh-TW">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
{robots_meta}{canonical_meta}    <title>{title}</title>
    <meta name="description" content="{description}">
    <meta property="og:type" content="article">
    <meta property="og:url" content="{share_url}">
    <meta property="og:title" content="{title}">
    <meta property="og:description" content="{description}">
    <meta property="og:image" content="{image}">
    <meta property="og:image:type" content="{image_type}">
    <meta property="og:image:width" content="{image_width}">
    <meta property="og:image:height" content="{image_height}">
    <meta property="og:image:alt" content="{title}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="{title}">
    <meta name="twitter:description" content="{description}">
    <meta name="twitter:image" content="{image}">
    <script>window.location.replace({target_url_js});</script>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; text-align: center; padding-top: 15vh; background: #f4f4f5; color: #3f3f46; margin: 0;">
    <div style="max-width: 500px; margin: 0 auto; padding: 2.5rem 2rem; background: #ffffff; border-radius: 16px; box-shadow: 0 10px 30px rgba(0,0,0,0.05);">
        <h1 style="font-size: 1.25rem; font-weight: 800; letter-spacing: 0.1em; margin-bottom: 1.5rem; color: #18181b;">梓本投資控股</h1>
        <p style="font-size: 0.95rem; margin-bottom: 0.5rem;">System is routing to:</p>
        <p style="font-size: 1.1rem; font-weight: 600; color: #000; margin-top: 0;">{title}</p>
        <div style="margin: 2.5rem 0 1.5rem 0; width: 100%; height: 1px; background: #e4e4e7;"></div>
        <p style="color: #71717a; font-size: 0.85rem; line-height: 1.6;">
            若系統未自動跳轉，請 <a href="{target_url}" style="color: #3b82f6; text-decoration: none; font-weight: 600;">點擊此處前往</a>。<br>
            If not redirected, click the link above.
        </p>
        <p style="font-family: monospace; font-size: 0.75rem; color: #a1a1aa; margin-top: 1.5rem;">— 風川梓 | Azustock —</p>
    </div>
</body>
</html>"""

_FILE_HASH_MEMO = {}
_DETAIL_JSON_MEMO = {}
valid_api_files = set()
stats = Counter()


# ==========================================
# 📦 延遲任務資料結構
# ==========================================
@dataclass
class ContentWriteTask:
    path: str
    raw_content: str
    replacements: list
    previous_content: Optional[str]
    article: dict
    force_overwrite: bool = False


@dataclass
class ShareHtmlTask:
    html_path: str
    title: str
    description: str
    target_url: str
    share_url: str
    og_local: Optional[str] = None
    og_url: Optional[str] = None
    fallback_local: Optional[str] = None
    fallback_url: Optional[str] = None
    group_owner: Optional[dict] = None
    group_id: Optional[str] = None
    proj_og_local: Optional[str] = None
    proj_cover_local: Optional[str] = None
    proj_img_base: Optional[str] = None
    project_title: object = _UNSET
    noindex: bool = False

    def render(self):
        if self.og_local and self.og_url:
            image_url = resolve_hashed_asset(self.og_local, self.og_url, self.fallback_local, self.fallback_url)
        else:
            group_og = (
                self.group_owner.get('groups', {}).get(self.group_id, {}).get('og_image')
                if self.group_owner and self.group_id else None
            )
            if group_og:
                image_url = group_og
            elif self.proj_cover_local:
                image_url = resolve_hashed_asset(
                    self.proj_og_local, self.proj_img_base,
                    self.proj_cover_local, f"{BASE_URL}/{quote(self.proj_cover_local, safe='/')}",
                )
            else:
                image_url = resolve_hashed_asset(BANNER_PATH, self.proj_img_base or BANNER_URL)
        title = clean_dynamic_text(self.title)
        if self.project_title is not _UNSET:
            title = f"{title} | {clean_dynamic_text(self.project_title)}"
        if self.noindex:
            robots_meta = '    <meta name="robots" content="noindex, nofollow">\n'
            canonical_meta = ''
        else:
            robots_meta = '    <meta name="robots" content="noindex, follow">\n'
            canonical_href = self.target_url if str(self.target_url).startswith(('http://', 'https://')) else f"{BASE_URL.rstrip('/')}{self.target_url}"
            canonical_meta = f'    <link rel="canonical" href="{html_lib.escape(canonical_href, quote=True)}">\n'
        img_path = urlsplit(str(image_url)).path.lower()
        if img_path.endswith(('.jpg', '.jpeg')):
            image_type = 'image/jpeg'
        elif img_path.endswith('.png'):
            image_type = 'image/png'
        elif img_path.endswith('.gif'):
            image_type = 'image/gif'
        else:
            image_type = 'image/webp'
        return SHARE_HTML_TEMPLATE.format(
            robots_meta=robots_meta,
            canonical_meta=canonical_meta,
            title=html_lib.escape(str(title or ''), quote=True),
            description=html_lib.escape(str(clean_dynamic_text(self.description) or ''), quote=True),
            image=html_lib.escape(str(image_url), quote=True),
            image_type=image_type,
            image_width=OG_OUTPUT_SIZE[0],
            image_height=OG_OUTPUT_SIZE[1],
            target_url=html_lib.escape(str(self.target_url), quote=True),
            target_url_js=json.dumps(self.target_url).replace("</", r"<\/"),
            share_url=html_lib.escape(str(self.share_url), quote=True),
        )


@dataclass
class BuildState:
    og_settings: dict = field(default_factory=lambda: {
        'size': OG_OUTPUT_SIZE, 'content_size': OG_CONTENT_SIZE, 'quality': OG_QUALITY,
    })
    img_tasks: list = field(default_factory=list)
    scheduled_dests: set = field(default_factory=set)
    scheduled_recipes: dict = field(default_factory=dict)
    deferred_meta_writes: list = field(default_factory=list)
    deferred_html_writes: list = field(default_factory=list)
    deferred_content_writes: list = field(default_factory=list)
    deferred_asset_bindings: list = field(default_factory=list)
    scan_failures: list = field(default_factory=list)

    def schedule_image(self, task: ImageTask):
        abs_dest = os.path.abspath(task.dest)
        recipe = (task.fn, repr((task.args[0], task.args[2:])))
        if abs_dest in self.scheduled_recipes and self.scheduled_recipes[abs_dest] != recipe:
            raise ValueError('不同來源或設定會覆寫同一產物：' + task.dest)
        self.scheduled_recipes[abs_dest] = recipe
        if abs_dest not in self.scheduled_dests:
            self.scheduled_dests.add(abs_dest)
            self.img_tasks.append(task)

    def register_image_asset(
        self, *, stat_prefix, fn, args, tag, src_path, dest_path, context,
        cache_dict, current_hashes, force_overwrite, dependencies=None, settings=None,
    ):
        stats[f"{stat_prefix}_total"] += 1
        source_id = source_identity(src_path)
        output_id = source_identity(dest_path)
        asset_key = f"asset:{source_id}->{output_id}"
        current_hashes.setdefault('_sources', {})[output_id] = {
            'source': source_id, 'folder': posixpath.dirname(source_id),
            'output': output_id, 'kind': stat_prefix,
        }
        status, file_hash = check_hash_status(
            src_path, dest_path, cache_dict, asset_key, force_overwrite,
            logic_version=IMAGE_LOGIC_VERSION, dependencies=dependencies, settings=settings,
        )
        current_hashes[asset_key] = file_hash
        needs_update = status in ('NEW', 'UPDATED')
        if needs_update:
            self.schedule_image(ImageTask(fn, args, tag, src_path, dest_path, context, stat_prefix, status))
        else:
            stats[f"{stat_prefix}_skipped"] += 1
        valid_api_files.add(os.path.abspath(dest_path))
        return needs_update

    def register_cover_pair(
        self, *, src_path, og_dest, thumb_dest, bg_path, context,
        og_tag, thumb_tag, thumb_profile_key,
        cache_dict, current_hashes, overwrite_og, overwrite_thumb,
        og_stat_prefix="og", thumb_stat_prefix="thumb",
    ):
        """統一註冊單一封面來源對應的 OG 圖與縮圖任務，回傳是否有任何產物需更新。"""
        changed = False
        if self.register_image_asset(
            stat_prefix=og_stat_prefix, fn=create_og_image,
            args=(src_path, og_dest, bg_path),
            tag=og_tag, src_path=src_path, dest_path=og_dest,
            context=context, cache_dict=cache_dict, current_hashes=current_hashes,
            force_overwrite=overwrite_og, dependencies=[bg_path], settings=self.og_settings,
        ):
            changed = True
        if self.register_image_asset(
            stat_prefix=thumb_stat_prefix, fn=generate_cover_thumbnail,
            args=(src_path, thumb_dest, *IMAGE_PROFILES[thumb_profile_key]),
            tag=thumb_tag, src_path=src_path, dest_path=thumb_dest,
            context=context, cache_dict=cache_dict, current_hashes=current_hashes,
            force_overwrite=overwrite_thumb, settings={'profile': IMAGE_PROFILES[thumb_profile_key]},
        ):
            changed = True
        return changed

    def schedule_share_html(
        self, *, stat_prefix, detail_path, html_path, cache_dict, current_hashes,
        hash_key, force_overwrite, dependencies, github_synced, extra_needs_update,
        task_kwargs,
    ):
        """統一檢查分享頁 HTML 快取、排程寫入並更新 new/updated/skipped 計數。"""
        html_settings = {
            'template': SHARE_HTML_TEMPLATE,
            'base_url': BASE_URL,
            'noindex': bool(task_kwargs.get('noindex', False)),
        }
        if github_synced:
            html_settings['github_sync'] = github_synced
        html_status, detail_hash = check_hash_status(
            detail_path, html_path, cache_dict, hash_key, force_overwrite,
            logic_version=HTML_LOGIC_VERSION, dependencies=dependencies, settings=html_settings,
        )
        current_hashes[hash_key] = detail_hash
        if html_status in ('NEW', 'UPDATED') or extra_needs_update:
            self.deferred_html_writes.append((stat_prefix, html_status, ShareHtmlTask(html_path=html_path, **task_kwargs)))
            return True
        stats[f"{stat_prefix}_skipped"] += 1
        return False


def run_image_tasks(img_tasks):
    return _run_image_tasks_impl(img_tasks, stats_counter=stats, hash_memo=_FILE_HASH_MEMO, cout_obj=cout)


# ==========================================
# 🛠️ 通用輔助、Hash 與路徑解析
# ==========================================
def safe_int(val, default=999):
    if isinstance(val, bool):
        return default
    try:
        return int(val)
    except (ValueError, TypeError):
        return default


def is_targeted(target_folders, *names):
    return bool(target_folders and any(n in target_folders for n in names if n))


def register_api_id(identifier, source_dir, seen_ids):
    if identifier.strip() in ('', '.', '..'):
        raise ValueError(f"來源資料夾 {source_dir!r} 的 ID {identifier!r} 無法作為獨立的 API 目錄。")
    if identifier in seen_ids:
        raise ValueError(f"重複的 API ID {identifier!r} (路徑: {source_dir})，產物會互相覆寫。")
    seen_ids.add(identifier)


def load_detail_json(json_path, *, required=False, use_cache=True):
    absolute = os.path.abspath(json_path)
    st_key = None
    if use_cache:
        try:
            st_key = (absolute, *stat_key(absolute))
        except FileNotFoundError:
            if required:
                raise
            return {}
        cached = _DETAIL_JSON_MEMO.get(st_key)
        if cached is not None:
            return copy.deepcopy(cached)
    try:
        with open(absolute, encoding='utf-8') as stream:
            data = json.load(stream)
    except FileNotFoundError:
        if required:
            raise
        return {}
    except ValueError as error:
        raise ValueError(f"無法解析 {json_path}：{error}") from error
    if not isinstance(data, dict):
        raise ValueError(f"{json_path} 的頂層必須是 JSON 物件")
    if use_cache and st_key is not None:
        _DETAIL_JSON_MEMO[st_key] = copy.deepcopy(data)
    return data


def load_cache_json(json_path):
    try:
        return load_detail_json(json_path, use_cache=False)
    except (OSError, ValueError) as error:
        cout.warn(f"將重新產生 {json_path}（{error}）")
        return {}


def get_content_language(data, context):
    value = data.get('lang')
    if value is None or value == '':
        return None
    if isinstance(value, str):
        value = value.strip()
        if not value:
            return None
        if RE_LANG_CODE.fullmatch(value):
            return value
    cout.warn(f"{context} 的 lang 語言代碼無效，已略過：{value!r}")
    return None


def get_sort_direction(data, context, default='asc'):
    value = data.get('default_sort')
    if value is None or value == '':
        return default
    if isinstance(value, str):
        normalized = value.strip().lower()
        if normalized in ('asc', 'desc'):
            return normalized
    cout.warn(f"{context} 的 default_sort 無效，將使用預設值 '{default}'：{value!r}")
    return default


def apply_normalized_meta(src_data, target_dict):
    if src_data.get('tags'):
        target_dict['tags'] = [
            str(t).upper() if str(t).split(':')[0].upper() in SYS_TAGS else t
            for t in src_data['tags']
        ]
    for key in META_FLAG_KEYS:
        val = src_data.get(key)
        if val is None:
            val = src_data.get(key.upper())
        if val is not None:
            if key in ('required_key', 'lock_mode', 'key'):
                target_dict[key] = val
            elif key == 'sensitive':
                target_dict['is_sensitive'] = val
            else:
                target_dict[f'is_{key}' if key != 'pinned' else 'pinned'] = val


def clean_dynamic_text(text):
    if not text or not isinstance(text, str):
        return text
    return RE_DYNAMIC_TEXT.sub(lambda m: m.group(2).strip() if m.group(2) else '***', text)


def get_tag_expire_days():
    return TAG_EXPIRE_DAYS


def get_file_hash(filepath, logic_version=""):
    if not filepath or not os.path.isfile(filepath):
        return ""
    absolute = os.path.abspath(filepath)
    before = stat_key(absolute)
    key = (absolute, *before, logic_version)
    if key in _FILE_HASH_MEMO:
        return _FILE_HASH_MEMO[key]
    if not logic_version:
        full_hex = file_hash(absolute, chunk_size=HASH_CHUNK_SIZE)
        if before != stat_key(absolute):
            raise OSError(f'計算 Hash 時檔案變動：{absolute}')
        result = full_hex[:HASH_HEX_LENGTH]
    else:
        digest = hashlib.sha256()
        with open(absolute, 'rb') as stream:
            for chunk in iter(lambda: stream.read(HASH_CHUNK_SIZE), b''):
                digest.update(chunk)
        if before != stat_key(absolute):
            raise OSError(f'計算 Hash 時檔案變動：{absolute}')
        digest.update(b'\0' + logic_version.encode('utf-8'))
        result = digest.hexdigest()[:HASH_HEX_LENGTH]
    _FILE_HASH_MEMO[key] = result
    return result


def get_hash_url(local_path, base_url):
    return with_version_hash(base_url, get_file_hash(local_path))


def with_version_hash(base_url, version):
    if not version:
        return base_url
    parts = urlsplit(base_url)
    query = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if k != 'v']
    query.append(('v', version))
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))


def source_identity(path):
    try:
        return os.path.relpath(os.path.abspath(path), os.getcwd()).replace('\\', '/')
    except ValueError:
        return os.path.abspath(path).replace('\\', '/')


def thumbnail_name(source, base_dir, prefix='thumb'):
    relative = os.path.relpath(os.path.abspath(source), os.path.abspath(base_dir)).replace('\\', '/')
    if relative == '..' or relative.startswith('../'):
        identity = source_identity(source)
        if identity == '..' or identity.startswith('../') or os.path.isabs(identity):
            absolute = os.path.abspath(source).replace('\\', '/').replace(':', '')
            relative = '_external/' + absolute.lstrip('/')
        else:
            relative = '_shared/' + identity
    parent, filename = posixpath.split(relative)
    stem, extension = posixpath.splitext(filename)
    out_ext = '.jpg' if prefix == 'group_og' else '.webp'
    parts = [extension.lstrip('.').lower() or 'file', parent, stem + out_ext]
    if prefix == 'group_og':
        parts.insert(0, 'group_og')
    return posixpath.join(*parts)


def resolve_media_reference(url, base_dir):
    parts = urlsplit(url)
    if parts.scheme or parts.netloc or not parts.path:
        return None, url
    raw_path = unquote(parts.path).replace('\\', '/')
    if raw_path.startswith('/'):
        clean_path = posixpath.normpath(raw_path)
        local_path = clean_path.lstrip('/')
        web_path = quote(clean_path, safe='/')
    elif raw_path.startswith(('projects/', './projects/')):
        clean_path = posixpath.normpath(raw_path)
        local_path = clean_path
        web_path = ('./' if raw_path.startswith('./') else '') + quote(clean_path, safe='/')
    else:
        joined = posixpath.normpath(posixpath.join(str(base_dir).replace('\\', '/'), raw_path))
        local_path = joined
        clean_joined = joined[2:] if joined.startswith('./') else joined.lstrip('/')
        web_path = './' + quote(clean_joined, safe='/')
    return os.path.normpath(local_path), urlunsplit(('', '', web_path, parts.query, parts.fragment))


def resolve_content_tokens(content, replacements):
    if not replacements:
        return content
    values = {token: resolver() for token, resolver in replacements}
    pattern = re.compile('|'.join(re.escape(token) for token in values))
    return pattern.sub(lambda match: values[match.group(0)], content)


def resolve_hashed_asset(primary_local, primary_url, fallback_local=None, fallback_url=None):
    if primary_local and os.path.exists(primary_local):
        return get_hash_url(primary_local, primary_url)
    if fallback_local and os.path.exists(fallback_local):
        return get_hash_url(fallback_local, fallback_url or fallback_local)
    return fallback_url or primary_url


def check_hash_status(source_path, target_path, old_hash_dict, key, force_overwrite,
                      logic_version=_UNSET, dependencies=None, settings=None):
    if logic_version is None:
        if isinstance(dependencies, dict) and settings is None:
            settings, dependencies = dependencies, None
        logic_version = _UNSET
    elif logic_version is not _UNSET and not isinstance(logic_version, str):
        if dependencies is not None and settings is None:
            settings = dependencies
        dependencies, logic_version = logic_version, _UNSET
    if logic_version is _UNSET:
        filename = os.fspath(target_path)
        if filename.endswith('contents.json'):
            logic_version = API_LOGIC_VERSION
        elif filename.endswith('index.html'):
            logic_version = HTML_LOGIC_VERSION
        else:
            logic_version = IMAGE_LOGIC_VERSION
    current_hash = signature(source_path, dependencies, settings, logic_version, get_file_hash)
    if not os.path.isfile(target_path):
        return 'NEW', current_hash
    if force_overwrite or old_hash_dict.get(key) != current_hash:
        return 'UPDATED', current_hash
    return 'SKIPPED', current_hash


# ==========================================
# 🗜️ 自動化壓縮、版號與版本日誌
# ==========================================
def stamp_homepage_og_image(html):
    """為首頁 HTML 的 og:image / og:image:secure_url / twitter:image 掛上內容 Hash (?v=...) 以破除社群快取。"""
    def _stamp_meta(match):
        tag = match.group(0)
        if not re.search(
            r'\b(?:property|name)\s*=\s*(["\'])(?:og:image|og:image:secure_url|twitter:image)\1',
            tag,
            flags=re.IGNORECASE,
        ):
            return tag
        cm = re.search(r'(\bcontent\s*=\s*)(["\'])([^"\']+)\2', tag, flags=re.IGNORECASE)
        if not cm:
            return tag
        raw_url = cm.group(3)
        parts = urlsplit(raw_url)
        base_parts = urlsplit(BASE_URL)
        local_path = None
        if parts.scheme and parts.netloc:
            if parts.netloc.lower() == base_parts.netloc.lower():
                local_path = unquote(parts.path).lstrip('/')
        elif parts.path:
            local_path = unquote(parts.path).lstrip('/').removeprefix('./')
        if not local_path or not os.path.isfile(local_path):
            if raw_url.split('?', 1)[0] == BANNER_URL and os.path.isfile(BANNER_PATH):
                local_path = BANNER_PATH
            else:
                return tag
        stamped = get_hash_url(local_path, raw_url)
        if stamped == raw_url:
            return tag
        return tag[:cm.start(3)] + stamped + tag[cm.end(3):]

    return re.sub(r'<meta\b[^>]*>', _stamp_meta, html, flags=re.IGNORECASE)


def render_release_homepage(latest_version):
    with open('index_local.html', encoding='utf-8') as stream:
        html = stream.read()
    html = re.sub(r'(\.(?:css|js)\?u=)[^"]+(")', lambda m: m[1] + str(latest_version) + m[2], html)
    html = re.sub(
        r'(<(?P<tag>[a-zA-Z][\w-]*)\b[^>]*\bid=(["\'])sys-version\3[^>]*>)[^<]*(</(?P=tag)>)',
        lambda m: m.group(1) + html_lib.escape(str(latest_version), quote=False) + m.group(4),
        html,
    )
    html = re.sub(r'<!--[\s\S]*?-->', '', html)
    def _strip_block_comments(match):
        open_tag, body, close_tag = match.group(1), match.group(2), match.group(3)
        cleaned = re.sub(r'/\*[\s\S]*?\*/', '', body)
        if open_tag.lower().startswith('<script'):
            cleaned = re.sub(r'^\s*//.*$', '', cleaned, flags=re.MULTILINE)
        return open_tag + cleaned + close_tag
    html = re.sub(r'(<(?:style|script)\b[^>]*>)([\s\S]*?)(</(?:style|script)\s*>)', _strip_block_comments, html, flags=re.IGNORECASE)
    html = re.sub(r'\n\s*\n', '\n', html)
    return stamp_homepage_og_image(html)


def minify_assets(latest_version=None):
    cout.stage("壓縮階段", "開始壓縮 JS 與 CSS 檔案...", icon_key='compress')
    try:
        with open('main.js', 'r', encoding='utf-8') as f:
            js_content = f.read()
        with open('style.css', 'r', encoding='utf-8') as f:
            css_content = f.read()

        min_cache_path = str(CACHE_REL / 'minify_cache.json')
        min_cache = load_cache_json(min_cache_path)
        js_sig = get_file_hash('main.js')
        css_sig = get_file_hash('style.css')
        need_js = not (os.path.isfile('main.min.js') and min_cache.get('main.js') == js_sig)
        need_css = not (os.path.isfile('style.min.css') and min_cache.get('style.css') == css_sig)
        if not need_js and not need_css:
            cout.skip("main.js 與 style.css 內容未變更，略過重複壓縮。", indent=1)
        else:
            _, _, min_stats = minify_js_css(
                os.getcwd(),
                js_text=js_content if need_js else None,
                css_text=css_content if need_css else None,
                hash_memo=_FILE_HASH_MEMO,
                strict=True,
            )
            if 'main.min.js' in min_stats:
                js_orig, js_min = min_stats['main.min.js']
                cout.size_action("JS 壓縮成功", "main.min.js", js_orig / 1024, js_min / 1024, icon_key='stage')
                min_cache['main.js'] = js_sig
            if 'style.min.css' in min_stats:
                css_orig, css_min = min_stats['style.min.css']
                cout.size_action("CSS 壓縮成功", "style.min.css", css_orig / 1024, css_min / 1024, icon_key='stage')
                min_cache['style.css'] = css_sig
            atomic_write(min_cache_path, json.dumps(min_cache, ensure_ascii=False, indent=2), _FILE_HASH_MEMO)

        if latest_version and os.path.isfile('index_local.html'):
            source_html = 'index_local.html'
            html = render_release_homepage(latest_version)
        elif os.path.isfile('index.html'):
            source_html = 'index.html'
            with open(source_html, 'r', encoding='utf-8') as f:
                html = f.read()
        else:
            raise FileNotFoundError("沒有可使用的正式首頁，停止建置。")

        html = re.sub(r'src="(\./)?main\.js([?"#])', r'src="\g<1>main.min.js\g<2>', html)
        html = re.sub(r'href="(\./)?style\.css([?"#])', r'href="\g<1>style.min.css\g<2>', html)

        for resource in ('main.min.js', 'style.min.css'):
            pattern = r'((?:src|href)=")((?:\./)?' + re.escape(resource) + r'(?:\?[^"#]*)?(?:#[^"]*)?)(")'
            html = re.sub(pattern, lambda m: m.group(1) + get_hash_url(resource, m.group(2)) + m.group(3), html)

        html = stamp_homepage_og_image(html)
        atomic_write('index.html', html, _FILE_HASH_MEMO)
        cout.action("網頁掛載成功", f"已從 {source_html} 輸出帶內容 Hash 的正式版 index.html。", color='green')
    except Exception as e:
        cout.warn(f"壓縮失敗: {e}")
        raise RuntimeError("資源壓縮失敗，停止發布版本清單。") from e


def update_data_version():
    cout.stage("快取引擎", "開始計算細項 Hash 值...", icon_key='cache')
    items = {key: get_file_hash(path) for key, path in DATA_VERSION_FILES.items()}
    old_versions = load_cache_json('data_version.json')
    changed_items = [k for k, v in items.items() if old_versions.get(k) != v]

    if changed_items:
        cout.info(f"偵測到以下項目內容變更: {cout.styled(', '.join(changed_items), 'bold', 'yellow')}", icon_key='refresh')
    else:
        cout.skip("內容無任何變更，維持現有快取。", indent=0)

    if not items['projects']:
        raise FileNotFoundError('all_projects.json 尚未成功生成，停止發布版本清單。')

    encoded = json.dumps(items, ensure_ascii=False, sort_keys=True, indent=2)
    atomic_write('data_version.json', encoded, _FILE_HASH_MEMO)
    return changed_items


def generate_changelogs_json(overwrite_json=False, target_folders=None):
    cout.stage("版本紀錄", "開始打包系統日誌 (Changelog)...", icon_key='stage')
    base_dir = 'logs'
    target_folders = target_folders or set()
    changelog_api_dir = os.path.join(API_DIR, '_changelogs')
    changelog_meta_path = os.path.join(changelog_api_dir, 'meta.json')
    output_logs = []

    if not os.path.exists(base_dir):
        os.makedirs(base_dir, exist_ok=True)
        cout.info(f"已自動建立 '{base_dir}' 資料夾。", icon_key='folder')
        return None

    os.makedirs(changelog_api_dir, exist_ok=True)
    log_cache = load_cache_json(changelog_meta_path)
    current_log_hashes = {'_source_dir': source_identity(base_dir)}
    groups_config = load_log_groups(base_dir)
    entries, latest = collect_log_entries(base_dir)
    for folder_path, version, detail in entries:
        version_folder = os.path.basename(folder_path)
        if 'version' in detail and detail['version'] != version_folder:
            cout.action(
                "版本覆寫提示", f"日誌目錄 '{version_folder}' 與內部版號 (同對外版號) '{detail['version']}' 不一致。",
                icon_key='pin', color='yellow', tree=False, indent=1,
            )
        if detail.get('no_track'):
            cout.skip(f"略過不追蹤版本: {version}", indent=1)
        if not is_public_log(folder_path, version, detail):
            cout.skip(f"隱藏內部紀錄: 目錄 {version_folder} (對外版號: {version})", indent=1)
            continue
        record = public_log_record(folder_path, version, detail)
        if record is not None:
            stats['log_total'] += 1
            chunk_filename = f"{record['id']}.json"
            chunk_path = os.path.join(changelog_api_dir, chunk_filename)
            md_src = next((os.path.join(folder_path, n) for n in sorted(os.listdir(folder_path)) if n.endswith('.md')), folder_path)
            is_log_targeted = is_targeted(target_folders, version_folder, version)
            log_key = f"log:{record['id']}"
            log_status, log_hash = check_hash_status(
                md_src, chunk_path, log_cache, log_key, overwrite_json or is_log_targeted,
                logic_version=API_LOGIC_VERSION,
            )
            current_log_hashes[log_key] = log_hash
            if log_status in ('NEW', 'UPDATED'):
                changed = atomic_write(chunk_path, json.dumps({'content': record['content']}, ensure_ascii=False), _FILE_HASH_MEMO)
                stats[f"log_{'new' if log_status == 'NEW' else ('updated' if changed else 'skipped')}"] += 1
            else:
                stats['log_skipped'] += 1
            valid_api_files.add(os.path.abspath(chunk_path))
            content_url = f"./api/_changelogs/{quote(chunk_filename, safe='')}"
            log_entry = {
                'id': record['id'], 'version': record['version'], 'date': record['date'],
                'status': record['status'], 'description': record['description'], 'group': record['group'],
                'content_path': get_hash_url(chunk_path, content_url),
            }
            word_count, read_minutes = estimate_reading_stats(record['content'])
            if word_count > 0:
                log_entry['word_count'] = word_count
                log_entry['read_minutes'] = read_minutes
            output_logs.append(log_entry)

    valid_api_files.add(os.path.abspath(changelog_meta_path))
    if current_log_hashes != log_cache or not os.path.isfile(changelog_meta_path):
        atomic_write(changelog_meta_path, json.dumps(current_log_hashes, ensure_ascii=False, sort_keys=True), _FILE_HASH_MEMO)

    index_payload = {'groups': groups_config, 'logs': output_logs}
    atomic_write('changelogs.json', json.dumps(index_payload, ensure_ascii=False, indent=2), _FILE_HASH_MEMO)
    cout.success(f"升級版版本日誌 (Changelog) 分片打包完成，共發布 {len(output_logs)} 筆紀錄。")
    return latest


def generate_seo_outputs(projects_doc=None, logs_doc=None, root_dir='.'):
    cout.stage("SEO 與訂閱", "開始產生 robots.txt、sitemap.xml、feed.xml 與 notifications.json...", icon_key='stage')
    root_path = os.path.abspath(root_dir)
    if projects_doc is None:
        projects_doc = load_cache_json(os.path.join(root_path, 'all_projects.json'))
    if logs_doc is None:
        logs_doc = load_cache_json(os.path.join(root_path, 'changelogs.json'))
    from tools.config.site_config import load_config as _load_site_config
    cfg_file = os.path.join(root_path, 'tools', 'config', 'site_config.json')
    site_cfg = _load_site_config(cfg_file) if os.path.isfile(cfg_file) else {}
    seo_cfg = site_cfg.get('seo')
    notif_expire_days = (site_cfg.get('status') or {}).get('expire_days', 14)
    report = generate_seo_files(
        root_path,
        projects_doc,
        logs_doc,
        BASE_URL,
        seo_config=seo_cfg,
        expire_days=notif_expire_days,
        write_fn=lambda path, text: atomic_write(path, text, _FILE_HASH_MEMO),
    )
    sm = report['sitemap']
    fd = report['feed']
    rb = report['robots']
    nf = report['notifications']
    if sm['changed'] or fd['changed'] or rb['changed'] or nf['changed']:
        cout.action(
            "SEO 與訂閱已更新",
            f"sitemap.xml ({sm['count']} 網址)、feed.xml ({fd['count']} 項目)、notifications.json ({nf['count']} 則)、robots.txt",
            color='green',
        )
    else:
        cout.skip(
            f"SEO 與訂閱檔內容未變更（sitemap {sm['count']} 網址、feed {fd['count']} 項目、notifications {nf['count']} 則）。",
            indent=1,
        )
    return report


def generate_version_json(latest_version=_UNSET, is_github_actions=False, *, precomputed_latest=_UNSET):
    cout.stage("系統設定", "開始同步全站版號...", icon_key='config')
    legacy_call = latest_version is _UNSET or isinstance(latest_version, bool)
    if isinstance(latest_version, bool):
        ci_flag = latest_version
        latest_version = _UNSET if isinstance(is_github_actions, bool) else is_github_actions
        is_github_actions = ci_flag
    if precomputed_latest is not _UNSET:
        if latest_version is not _UNSET:
            raise TypeError("請只提供一個版號")
        latest_version = precomputed_latest
    if latest_version is _UNSET:
        _, latest_version = collect_log_entries()
    if not latest_version:
        raise ValueError('找不到任何有效的版號，停止建置！')
    validate_version(latest_version, 'latest tracked log')

    try:
        with open(JS_SOURCE_PATH, 'r', encoding='utf-8') as f:
            js_content = f.read()
        new_js_content = replace_config_version(js_content, latest_version)
        if js_content != new_js_content:
            atomic_write(JS_SOURCE_PATH, new_js_content, _FILE_HASH_MEMO)
            cfg_mod_path = ROOT_DIR / 'src' / 'js' / '01_config.js'
            if cfg_mod_path.is_file():
                cfg_mod_txt = cfg_mod_path.read_text(encoding='utf-8')
                new_cfg_mod = replace_config_version(cfg_mod_txt, latest_version)
                if new_cfg_mod != cfg_mod_txt:
                    atomic_write(cfg_mod_path, new_cfg_mod, _FILE_HASH_MEMO)
            cout.success(f"成功將 {JS_SOURCE_PATH} 版號同步更新為 {latest_version}")
        else:
            cout.skip(f"{JS_SOURCE_PATH} 設定已是最新，無須修改。", indent=0)
        atomic_write('version.json', json.dumps({"version": latest_version}, indent=2), _FILE_HASH_MEMO)
        cout.success(f"成功提取最新系統版號 ({latest_version}) 並寫入 version.json")
        if legacy_call and os.path.isfile('index_local.html'):
            atomic_write('index.html', render_release_homepage(latest_version), _FILE_HASH_MEMO)
    except Exception as e:
        cout.warn(f"系統版本號同步失敗: {e}")
        raise RuntimeError("系統版本號同步失敗，停止建置。") from e


# ==========================================
# 📄 單篇文章解析與排程
# ==========================================
def _sync_and_writeback_github_detail(detail_path, orig_data, context):
    merged_data, github_synced = sync_github_metadata(orig_data, context, cout_obj=cout)
    if github_synced:
        stats["gh_writeback_total"] += 1
        if writeback_github_sync_detail(
            detail_path, orig_data, github_synced,
            write_fn=lambda p, txt: atomic_write(p, txt, _FILE_HASH_MEMO),
            cout_obj=cout,
        ):
            stats["gh_writeback_updated"] += 1
        else:
            stats["gh_writeback_skipped"] += 1
    return merged_data, github_synced


def process_article(
    *, state: BuildState, item_path, proj_path, proj_folder, proj_id, proj_title, proj_desc,
    proj_detail_path, proj_api_dir, proj_api_url, proj_data, proj_og_local_path, local_proj_cover,
    proj_img_base, bg_image_path, proj_needs_update, seen_art_ids,
    p_overwrite_json, p_overwrite_og, p_overwrite_thumb, overwrite_pdf_thumb,
    is_proj_targeted, target_folders, expire_days,
):
    item = os.path.basename(item_path)
    art_detail_path = os.path.join(item_path, 'detail.json')
    md_file_path = None

    try:
        orig_art_data = load_detail_json(art_detail_path, required=True)
        skip_expiration_reminders = orig_art_data.get('skip_expiration_reminders') is True
        sub_data, art_github_synced = _sync_and_writeback_github_detail(
            art_detail_path, orig_art_data, f"文章 {proj_folder}/{item}",
        )
        default_art_order, clean_art_title = parse_folder_meta(item)

        is_art_targeted = is_targeted(target_folders, item, clean_art_title)
        a_overwrite_json = p_overwrite_json or is_art_targeted
        a_overwrite_og = p_overwrite_og or is_art_targeted
        a_overwrite_thumb = p_overwrite_thumb or is_art_targeted
        a_overwrite_pdf = overwrite_pdf_thumb or is_proj_targeted or is_art_targeted

        meta_title = sub_data.get('title', clean_art_title)
        meta_desc = sub_data.get('description')
        meta_order = sub_data.get('order', default_art_order)
        has_explicit_cover = 'cover' in sub_data
        meta_cover = sub_data.get('cover')

        if not skip_expiration_reminders:
            art_gh_ignore = ("updated",) if "updated" in art_github_synced else None
            check_expiration_reminders(meta_title, "文章", sub_data, art_detail_path, expire_days, cout_obj=cout, ignore_keys=art_gh_ignore)

        rel_base = item_path.replace(os.sep, '/')
        for sub_item in sorted(os.listdir(item_path)):
            if sub_item.endswith('.md') and md_file_path is None:
                md_file_path = os.path.join(item_path, sub_item)
            elif not has_explicit_cover and meta_cover is None and sub_item.lower() in ('basic.webp', 'architecture.webp'):
                meta_cover = sub_item

        if not md_file_path:
            cout.warn(f"略過文章 {proj_folder}/{item}：資料夾內找不到 .md 檔。")
            return None

        stats["art_total"] += 1
        art_id = clean_art_title
        register_api_id(art_id, item_path, seen_art_ids)
        art_dir = os.path.join(proj_api_dir, art_id)
        art_api_url = f"{proj_api_url}/{quote(art_id, safe='')}"
        os.makedirs(art_dir, exist_ok=True)

        content_filename = "contents.json"
        content_filepath = os.path.join(art_dir, content_filename)
        article_meta_path = os.path.join(art_dir, 'meta.json')
        previous_document = load_cache_json(content_filepath)
        art_cache = load_cache_json(article_meta_path)
        current_hashes = {'_source_dir': source_identity(item_path)}
        art_needs_update = False

        with open(md_file_path, 'r', encoding='utf-8') as md_file:
            raw_md_content = md_file.read()

        if sub_data.get('title') is None and raw_md_content.startswith('# '):
            meta_title = raw_md_content.split('\n', 1)[0].replace('# ', '').strip()

        if skip_expiration_reminders:
            cout.skip(f"跳過文章過期提醒：{proj_folder}/{item} (skip_expiration_reminders: true)", indent=1)
        else:
            check_markdown_highlight_expirations(meta_title, raw_md_content, md_file_path, expire_days, cout_obj=cout)

        real_path = f"./{rel_base}/"
        pending_replacements = []

        def register_inline_image(local_img_path, orig_url, token_prefix):
            nonlocal art_needs_update
            thumb_dir = os.path.join(art_dir, "thumbnails")
            os.makedirs(thumb_dir, exist_ok=True)
            thumb_filename = thumbnail_name(local_img_path, item_path)
            thumb_local_path = os.path.join(thumb_dir, thumb_filename)

            if state.register_image_asset(
                stat_prefix="inline_thumb", fn=generate_cover_thumbnail,
                args=(local_img_path, thumb_local_path, *IMAGE_PROFILES['inline_thumb']),
                tag="🖼️ [內文縮圖]", src_path=local_img_path, dest_path=thumb_local_path,
                context=f"{proj_id} / {art_id}", cache_dict=art_cache, current_hashes=current_hashes,
                force_overwrite=a_overwrite_thumb, settings={'profile': IMAGE_PROFILES['inline_thumb']},
            ):
                art_needs_update = True

            orig_url_t = get_hash_url(local_img_path, orig_url)
            dims = get_image_dimensions(local_img_path)
            base_thumb_url = f"./{art_api_url}/thumbnails/{quote(thumb_filename, safe='/')}"
            token = f"__{token_prefix}_{len(pending_replacements)}__"
            pending_replacements.append((token, lambda t_p=thumb_local_path, b_u=base_thumb_url: get_hash_url(t_p, b_u)))
            return token, orig_url_t, dims

        def replace_md_img(match):
            nonlocal art_needs_update
            alt_text, url_part = match.group(1), match.group(2).strip()
            title_match = RE_IMG_TITLE.search(url_part)
            if title_match:
                url = title_match.group(1)
                title_str = f' {title_match.group(2)}{title_match.group(3)}{title_match.group(2)}'
            else:
                url, title_str = url_part, ""

            local_main_path, fixed_url = resolve_media_reference(url, real_path)
            if local_main_path is None:
                return f"![{alt_text}]({url_part})"

            ext = os.path.splitext(local_main_path)[1].lower()
            if ext not in VALID_MEDIA_EXTS:
                return f"![{alt_text}]({fixed_url}{title_str})"

            parts = fixed_url.split('#')
            main_url = parts[0]
            stamped_parts = []
            poster_ar_str = ""

            for part_index, part in enumerate(parts):
                if part.startswith('poster='):
                    poster_path, poster_url = resolve_media_reference(part[7:], real_path)
                    stamped_parts.append(f"poster={get_hash_url(poster_path, poster_url) if poster_path else poster_url}")
                    dims = get_image_dimensions(poster_path)
                    if dims:
                        poster_ar_str = f"&w={dims[0]}&h={dims[1]}"
                elif part.startswith('full='):
                    full_path, full_url = resolve_media_reference(part[5:], real_path)
                    stamped_parts.append(f"full={get_hash_url(full_path, full_url) if full_path else full_url}")
                else:
                    stamped_parts.append(get_hash_url(local_main_path, part) if part_index == 0 else part)

            final_stamped_url = '#'.join(stamped_parts)

            if ext in RASTER_IMAGE_EXTS and os.path.exists(local_main_path):
                token, orig_url_t, dims = register_inline_image(local_main_path, main_url, "THUMB_URL")
                ar_str = f"&w={dims[0]}&h={dims[1]}" if dims else ""
                if '#full=' in final_stamped_url:
                    return f"![{alt_text}]({token}#{final_stamped_url.split('#', 1)[1]}{ar_str}{title_str})"
                return f"![{alt_text}]({token}#full={orig_url_t}{ar_str}{title_str})"

            if ext == '.pdf' and os.path.exists(local_main_path):
                if '#poster=' not in final_stamped_url:
                    thumb_dir = os.path.join(art_dir, "thumbnails")
                    os.makedirs(thumb_dir, exist_ok=True)
                    thumb_filename = thumbnail_name(local_main_path, item_path)
                    thumb_local_path = os.path.join(thumb_dir, thumb_filename)

                    if state.register_image_asset(
                        stat_prefix="pdf_thumb", fn=generate_pdf_thumbnail,
                        args=(local_main_path, thumb_local_path, *IMAGE_PROFILES['pdf_thumb']),
                        tag="📄 [PDF縮圖]", src_path=local_main_path, dest_path=thumb_local_path,
                        context=f"{proj_id} / {art_id}", cache_dict=art_cache, current_hashes=current_hashes,
                        force_overwrite=a_overwrite_pdf,
                        settings={
                            'profile': IMAGE_PROFILES['pdf_thumb'],
                            'render_scale': PDF_RENDER_SCALE,
                            'oversample': PDF_RENDER_OVERSAMPLE,
                            'strategy': PDF_RENDER_STRATEGY,
                        },
                    ):
                        art_needs_update = True

                    base_thumb_url = f"./{art_api_url}/thumbnails/{quote(thumb_filename, safe='/')}"
                    token = f"__PDF_POSTER_{len(pending_replacements)}__"

                    def _resolve_pdf_poster(t_p=thumb_local_path, b_u=base_thumb_url):
                        if not os.path.exists(t_p):
                            return ""
                        t_url = get_hash_url(t_p, b_u)
                        d = get_image_dimensions(t_p)
                        ar = f"&w={d[0]}&h={d[1]}" if d else ""
                        return f"#poster={t_url}{ar}"

                    pending_replacements.append((token, _resolve_pdf_poster))
                    final_stamped_url += token
                else:
                    final_stamped_url += poster_ar_str
                return f"![{alt_text}]({final_stamped_url}{title_str})"

            return f"![{alt_text}]({final_stamped_url}{poster_ar_str}{title_str})"

        def replace_html_img(match):
            try:
                prefix, url, suffix = match.group(1), match.group(2), match.group(3)
                local_img_path, orig_url = resolve_media_reference(url, real_path)
                if local_img_path is None:
                    return match.group(0)

                img_ext = os.path.splitext(local_img_path)[1].lower()
                if img_ext not in VALID_IMAGE_EXTS:
                    return f"{prefix}{orig_url}{suffix}"

                if os.path.exists(local_img_path):
                    if img_ext not in RASTER_IMAGE_EXTS:
                        return f"{prefix}{get_hash_url(local_img_path, orig_url)}{suffix}"
                    token, orig_url_t, dims = register_inline_image(local_img_path, orig_url, "HTML_THUMB")
                    size_attrs = f' width="{dims[0]}" height="{dims[1]}" style="aspect-ratio: {dims[0]}/{dims[1]};"' if dims else ""
                    closing_quote = prefix[-1]
                    return f'{prefix}{token}{closing_quote} data-full="{orig_url_t}"{size_attrs}{suffix[1:]}'

                return f"{prefix}{url}{suffix}"
            except Exception as inner_e:
                cout.warn(f"HTML 圖片替換發生錯誤 ({url}): {inner_e}", indent=2)
                return match.group(0)

        content = _transform_markdown_outside_code(
            raw_md_content,
            lambda chunk: RE_HTML_IMG.sub(replace_html_img, RE_MD_IMG.sub(replace_md_img, chunk)),
        )

        stats["json_total"] += 1
        json_status, md_hash = check_hash_status(
            md_file_path, content_filepath, art_cache, 'md_source', a_overwrite_json,
            logic_version=API_LOGIC_VERSION,
        )
        current_hashes['md_source'] = md_hash
        if json_status in ('NEW', 'UPDATED'):
            art_needs_update = True

        art_title = meta_title
        art_desc = meta_desc if meta_desc else proj_desc
        og_local_path = os.path.join(art_dir, "og.jpg")

        art_group = sub_data.get('group')
        if not art_group and 'groups' in proj_data:
            art_group = next((gid for gid, ginfo in proj_data['groups'].items() if ginfo.get('default')), None)

        local_cover_path = os.path.join(item_path, meta_cover) if meta_cover else None
        art_thumb_filename = "cover_thumb.webp"
        art_thumb_local_path = os.path.join(art_dir, art_thumb_filename)

        if meta_cover:
            if not local_cover_path or not os.path.isfile(local_cover_path):
                cout.warn(f"文章 {proj_folder}/{item} 指定的封面圖不存在：{meta_cover}")
                meta_cover = None
                local_cover_path = None
            else:
                if state.register_cover_pair(
                    src_path=local_cover_path, og_dest=og_local_path, thumb_dest=art_thumb_local_path,
                    # 文章 OG 底圖刻意維持全站 banner (assets/og.png)
                    bg_path=BANNER_PATH, context=f"{proj_id} / {art_id}",
                    og_tag="🖼️ [文章OG圖]", thumb_tag="🖼️ [文章縮圖]", thumb_profile_key='article_thumb',
                    cache_dict=art_cache, current_hashes=current_hashes,
                    overwrite_og=a_overwrite_og, overwrite_thumb=a_overwrite_thumb,
                ):
                    art_needs_update = True

        grp_cover_dep = None
        if art_group and 'groups' in proj_data:
            g_cov_rel = proj_data['groups'].get(art_group, {}).get('cover')
            if g_cov_rel:
                grp_cover_dep = os.path.normpath(os.path.join(proj_path, g_cov_rel))

        art_flags = {}
        apply_normalized_meta(sub_data, art_flags)
        art_noindex = not is_public_indexable(proj_data, art_flags, include_wip=True)
        art_html_path = os.path.join(art_dir, "index.html")
        if state.schedule_share_html(
            stat_prefix="art", detail_path=art_detail_path, html_path=art_html_path,
            cache_dict=art_cache, current_hashes=current_hashes, hash_key='art_detail',
            force_overwrite=a_overwrite_json,
            dependencies=[md_file_path, proj_detail_path, local_cover_path, grp_cover_dep, local_proj_cover, bg_image_path, BANNER_PATH],
            github_synced=art_github_synced, extra_needs_update=(art_needs_update or proj_needs_update),
            task_kwargs=dict(
                title=art_title, project_title=proj_title, description=art_desc,
                target_url="/?" + urlencode({'p': proj_id, 'a': art_id}),
                share_url=f"{BASE_URL}/{art_api_url}/index.html",
                og_local=og_local_path if meta_cover else None,
                og_url=f"{BASE_URL}/{art_api_url}/og.jpg" if meta_cover else None,
                fallback_local=local_cover_path,
                fallback_url=f"{BASE_URL}/{quote(f'{rel_base}/{meta_cover}', safe='/')}" if meta_cover else None,
                group_owner=proj_data, group_id=art_group, proj_og_local=proj_og_local_path,
                proj_cover_local=local_proj_cover, proj_img_base=proj_img_base,
                noindex=art_noindex,
            ),
        ):
            art_needs_update = True

        valid_api_files.add(os.path.abspath(art_html_path))
        valid_api_files.add(os.path.abspath(article_meta_path))
        valid_api_files.add(os.path.abspath(content_filepath))

        if art_needs_update or current_hashes != art_cache or not os.path.isfile(article_meta_path):
            state.deferred_meta_writes.append((article_meta_path, current_hashes))

        article_obj = {
            "id": art_id, "sort_order": meta_order, "title": meta_title,
            "content_path": f"./{art_api_url}/{content_filename}",
        }
        state.deferred_content_writes.append(ContentWriteTask(
            content_filepath, content, pending_replacements, previous_document.get('content'),
            article_obj, force_overwrite=a_overwrite_json,
        ))

        article_lang = get_content_language(sub_data, f"文章 {proj_folder}/{item}")
        if article_lang:
            article_obj['lang'] = article_lang
        if sub_data.get('min_sys_version'):
            article_obj["min_sys_version"] = str(sub_data['min_sys_version'])
        if sub_data.get('version'):
            article_obj["version"] = str(sub_data['version'])
        if meta_desc:
            article_obj["description"] = meta_desc
        if meta_cover:
            state.deferred_asset_bindings.append((
                article_obj, 'cover_image',
                lambda t_l=art_thumb_local_path, t_u=f"./{art_api_url}/{art_thumb_filename}",
                       l_c=local_cover_path, r_c=quote(f"{rel_base}/{meta_cover}", safe='/'):
                    resolve_hashed_asset(t_l, t_u, l_c, r_c),
            ))
        if sub_data.get('date'):
            article_obj["date"] = sub_data['date']

        apply_normalized_meta(sub_data, article_obj)
        if 'groups' in proj_data and art_group:
            article_obj['group'] = art_group

        return article_obj
    except Exception as e:
        failed_target = md_file_path or art_detail_path
        state.scan_failures.append(f"{failed_target}: {e}")
        cout.warn(f"處理文章失敗 {failed_target}: {e}")
        return None


def _resolve_category_cover(cat_path, cat_folder, cat_cover):
    if not cat_cover:
        return None
    literal_path = os.path.join(cat_path, cat_cover)
    if not os.path.isabs(cat_cover) and os.path.isfile(literal_path):
        cat_cover = quote(literal_path.replace(os.sep, '/'), safe='/')
    cat_cover_path, cover_url = resolve_media_reference(cat_cover, cat_path)
    if cat_cover_path and not os.path.isfile(cat_cover_path):
        cout.warn(f"分類 {cat_folder} 指定的封面圖不存在：{cat_cover}")
    if cover_url.startswith('./'):
        cover_url = cover_url[2:]
    return get_hash_url(cat_cover_path, cover_url)


def _process_project_groups(
    raw_groups, *, state: BuildState, proj_path, proj_folder, proj_id,
    proj_api_dir, proj_api_url, bg_image_path, proj_cache, current_proj_hashes,
    p_overwrite_og, p_overwrite_thumb,
):
    processed_groups = {}
    changed = False
    for g_id, g_info in raw_groups.items():
        group_obj = dict(g_info)
        g_cover = g_info.get('cover')
        if g_cover:
            g_cover_local_path = os.path.normpath(os.path.join(proj_path, g_cover))
            if not os.path.exists(g_cover_local_path):
                cout.warn(f"專案 {proj_folder} 群組 '{g_id}' 指定的封面圖不存在：{g_cover}")
            else:
                thumb_dir = os.path.join(proj_api_dir, "thumbnails")
                os.makedirs(thumb_dir, exist_ok=True)
                thumb_filename = thumbnail_name(g_cover_local_path, proj_path, 'group_thumb')
                thumb_local_path = os.path.join(thumb_dir, thumb_filename)
                og_filename = thumbnail_name(g_cover_local_path, proj_path, 'group_og')
                og_local_path = os.path.join(proj_api_dir, og_filename)
                if state.register_cover_pair(
                    src_path=g_cover_local_path, og_dest=og_local_path, thumb_dest=thumb_local_path,
                    bg_path=bg_image_path, context=f"{proj_id} / {g_id}",
                    og_tag="🖼️ [群組OG圖]", thumb_tag="🖼️ [群組縮圖]", thumb_profile_key='group_thumb',
                    cache_dict=proj_cache, current_hashes=current_proj_hashes,
                    overwrite_og=p_overwrite_og, overwrite_thumb=p_overwrite_thumb,
                    og_stat_prefix="group_og", thumb_stat_prefix="group_thumb",
                ):
                    changed = True
                state.deferred_asset_bindings.extend([
                    (group_obj, 'cover_image', lambda p=thumb_local_path, u=f"./{proj_api_url}/thumbnails/{quote(thumb_filename, safe='/')}": get_hash_url(p, u)),
                    (group_obj, 'og_image', lambda p=og_local_path, u=f"{BASE_URL}/{proj_api_url}/{quote(og_filename, safe='/')}": get_hash_url(p, u)),
                ])
        processed_groups[g_id] = group_obj
    return processed_groups, changed


def _sort_output_catalog(output_data, proj_has_order):
    output_data["categories"].sort(key=lambda x: safe_int(x.get('order', 999)))
    cat_order_map = {cat['id']: safe_int(cat.get('order', 999)) for cat in output_data["categories"]}
    cat_sort_map = {cat['id']: cat.get('default_sort', 'asc') for cat in output_data["categories"]}

    def project_sort_key(proj):
        cat_id = proj.get('category')
        sort_dir = cat_sort_map.get(cat_id, 'asc')
        order_val = safe_int(proj.get('order', 999))
        directed_order = -order_val if sort_dir == 'desc' else order_val
        return (
            cat_order_map.get(cat_id, 999),
            -1 if proj.get('pinned', False) else 0,
            0 if proj_has_order.get(proj.get('id'), False) else 1,
            directed_order,
            proj.get('id', ''),
        )

    output_data["projects"].sort(key=project_sort_key)


# ==========================================
# 🚀 主生成器邏輯
# ==========================================
def generate_projects_json(
    overwrite_json=False, overwrite_og=False, overwrite_thumb=False,
    overwrite_pdf_thumb=False, target_folders=None, expire_days=None,
):
    base_dir = 'projects'
    cat_folders = sorted(os.listdir(base_dir)) if os.path.isdir(base_dir) else []
    target_folders = target_folders or set()
    if expire_days is None:
        expire_days = get_tag_expire_days()

    _FILE_HASH_MEMO.clear()
    _DETAIL_JSON_MEMO.clear()
    clear_media_caches()
    clear_github_cache()
    if os.path.isdir(base_dir):
        _prefetch_items = []
        for _r, _d, _f in os.walk(base_dir):
            _d[:] = [dn for dn in _d if dn not in SKIP_SCAN_DIRS]
            if 'detail.json' in _f:
                _raw_d = load_detail_json(os.path.join(_r, 'detail.json'))
                if isinstance(_raw_d, dict):
                    _prefetch_items.append(_raw_d)
        prefetch_github_repos(_prefetch_items, cout_obj=cout)
    stats.clear()
    valid_api_files.clear()

    os.makedirs(API_DIR, exist_ok=True)
    output_data = {"categories": [], "projects": []}
    state = BuildState()
    seen_proj_ids = set()
    proj_has_order = {}
    bg_image_path = os.path.join("assets", "og_base.png")

    def raise_scan_error(error):
        raise error

    for cat_folder in cat_folders:
        cat_path = os.path.join(base_dir, cat_folder)
        if not os.path.isdir(cat_path):
            continue

        default_order, clean_title = parse_folder_meta(cat_folder)
        cat_data = load_detail_json(os.path.join(cat_path, 'detail.json'))
        cat_cover_url = _resolve_category_cover(cat_path, cat_folder, cat_data.get('cover'))

        output_data["categories"].append({
            "order": cat_data.get('order', default_order),
            "id": cat_folder,
            "title": cat_data.get('title', clean_title),
            "meta": cat_data.get('meta', ''),
            "description": cat_data.get('description', ''),
            "watermark_url": cat_data.get('watermark_url', ''),
            "cover_image": cat_cover_url,
            "default_sort": get_sort_direction(cat_data, f"分類 {cat_folder}", default='asc'),
        })

        proj_folders = []
        for root, dirs, files in os.walk(cat_path, onerror=raise_scan_error):
            dirs[:] = [d for d in dirs if d != 'articles' and d not in SKIP_SCAN_DIRS]
            if 'detail.json' in files and root != cat_path:
                proj_folders.append(root)

        for proj_path in sorted(proj_folders):
            proj_folder = os.path.basename(proj_path)
            stats["proj_total"] += 1
            proj_detail_path = os.path.join(proj_path, 'detail.json')
            orig_proj_data = load_detail_json(proj_detail_path, required=True)
            proj_skip_expiration_reminders = orig_proj_data.get('skip_expiration_reminders') is True
            raw_proj_data, proj_github_synced = _sync_and_writeback_github_detail(
                proj_detail_path, orig_proj_data, f"專案 {proj_folder}",
            )
            default_proj_order, clean_proj_title = parse_folder_meta(proj_folder)

            is_proj_targeted = is_targeted(target_folders, proj_folder, clean_proj_title)
            p_overwrite_json = overwrite_json or is_proj_targeted
            p_overwrite_og = overwrite_og or is_proj_targeted
            p_overwrite_thumb = overwrite_thumb or is_proj_targeted

            if proj_skip_expiration_reminders:
                cout.skip(f"跳過專案過期提醒：{proj_folder} (skip_expiration_reminders: true)", indent=1)
            else:
                proj_gh_ignore = ("updated",) if "updated" in proj_github_synced else None
                check_expiration_reminders(raw_proj_data.get('title', clean_proj_title), "專案", raw_proj_data, proj_detail_path, expire_days, cout_obj=cout, ignore_keys=proj_gh_ignore)

            proj_id = clean_proj_title
            register_api_id(proj_id, proj_path, seen_proj_ids)

            raw_proj_order = raw_proj_data.get('order')
            explicit_proj_order = safe_int(raw_proj_order, None) if raw_proj_order is not None else None
            has_prefix_order = RE_FOLDER_META.match(proj_folder) is not None
            proj_has_order[proj_id] = explicit_proj_order is not None or has_prefix_order
            final_proj_order = explicit_proj_order if explicit_proj_order is not None else default_proj_order

            proj_data = {
                'id': proj_id,
                'category': cat_folder,
                'title': raw_proj_data.get('title', clean_proj_title),
                'order': final_proj_order,
                'default_sort': get_sort_direction(raw_proj_data, f"專案 {proj_folder}", default='desc'),
            }

            project_lang = get_content_language(raw_proj_data, f"專案 {proj_folder}")
            if project_lang:
                proj_data['lang'] = project_lang
            omit_link = _should_omit_project_link(raw_proj_data, f"專案 {proj_folder}", cout_obj=cout)
            for key in ('min_sys_version', 'meta', 'description', 'date', 'version', 'link'):
                if key == 'link' and omit_link:
                    continue
                value = raw_proj_data.get(key)
                if value:
                    proj_data[key] = str(value) if key in ('min_sys_version', 'version') else value

            apply_normalized_meta(raw_proj_data, proj_data)

            proj_title = proj_data['title']
            proj_desc = raw_proj_data.get('description', '查看專案內容')
            proj_api_dir = os.path.join(API_DIR, proj_id)
            proj_api_url = f"api/{quote(proj_id, safe='')}"
            os.makedirs(proj_api_dir, exist_ok=True)

            proj_meta_path = os.path.join(proj_api_dir, "meta.json")
            proj_cache = load_cache_json(proj_meta_path)
            current_proj_hashes = {'_source_dir': source_identity(proj_path)}
            proj_needs_update = False

            if raw_proj_data.get('groups'):
                processed_groups, grp_changed = _process_project_groups(
                    raw_proj_data['groups'],
                    state=state, proj_path=proj_path, proj_folder=proj_folder, proj_id=proj_id,
                    proj_api_dir=proj_api_dir, proj_api_url=proj_api_url, bg_image_path=bg_image_path,
                    proj_cache=proj_cache, current_proj_hashes=current_proj_hashes,
                    p_overwrite_og=p_overwrite_og, p_overwrite_thumb=p_overwrite_thumb,
                )
                if grp_changed:
                    proj_needs_update = True
                proj_data['groups'] = processed_groups

            proj_cover = raw_proj_data.get('cover')
            local_proj_cover = f"{proj_path.replace(os.sep, '/')}/{proj_cover}" if proj_cover else None
            proj_og_local_path = os.path.join(proj_api_dir, "og.jpg")

            if local_proj_cover and not os.path.isfile(local_proj_cover):
                cout.warn(f"專案 {proj_folder} 指定的封面圖不存在：{proj_cover}")
                local_proj_cover = None

            if local_proj_cover:
                proj_img_base = f"{BASE_URL}/{proj_api_url}/og.jpg"
                proj_thumb_filename = "cover_thumb.webp"
                proj_thumb_local_path = os.path.join(proj_api_dir, proj_thumb_filename)
                if state.register_cover_pair(
                    src_path=local_proj_cover, og_dest=proj_og_local_path, thumb_dest=proj_thumb_local_path,
                    bg_path=bg_image_path, context=proj_title,
                    og_tag="🖼️ [專案OG圖]", thumb_tag="🖼️ [專案縮圖]", thumb_profile_key='project_thumb',
                    cache_dict=proj_cache, current_hashes=current_proj_hashes,
                    overwrite_og=p_overwrite_og, overwrite_thumb=p_overwrite_thumb,
                ):
                    proj_needs_update = True
                state.deferred_asset_bindings.append((
                    proj_data, 'cover_image',
                    lambda t_l=proj_thumb_local_path, t_u=f"./{proj_api_url}/{proj_thumb_filename}", o_c=local_proj_cover:
                        resolve_hashed_asset(t_l, t_u, o_c, quote(o_c, safe='/')),
                ))
            else:
                proj_img_base = BANNER_URL

            proj_html_path = os.path.join(proj_api_dir, "index.html")
            if state.schedule_share_html(
                stat_prefix="proj", detail_path=proj_detail_path, html_path=proj_html_path,
                cache_dict=proj_cache, current_hashes=current_proj_hashes, hash_key='detail',
                force_overwrite=p_overwrite_json,
                dependencies=[local_proj_cover, bg_image_path, BANNER_PATH],
                github_synced=proj_github_synced, extra_needs_update=proj_needs_update,
                task_kwargs=dict(
                    title=proj_title, description=proj_desc,
                    target_url="/?" + urlencode({'p': proj_id}),
                    share_url=f"{BASE_URL}/{proj_api_url}/index.html",
                    og_local=proj_og_local_path if local_proj_cover else None,
                    og_url=proj_img_base if local_proj_cover else None,
                    fallback_local=local_proj_cover,
                    fallback_url=f"{BASE_URL}/{quote(local_proj_cover, safe='/')}" if local_proj_cover else None,
                    proj_img_base=proj_img_base,
                    noindex=not is_public_indexable(proj_data, include_wip=True),
                ),
            ):
                proj_needs_update = True

            valid_api_files.add(os.path.abspath(proj_html_path))
            valid_api_files.add(os.path.abspath(proj_meta_path))
            if proj_needs_update or current_proj_hashes != proj_cache or not os.path.exists(proj_meta_path):
                state.deferred_meta_writes.append((proj_meta_path, current_proj_hashes))

            articles = []
            articles_dir = os.path.join(proj_path, 'articles')
            if os.path.isdir(articles_dir):
                seen_art_ids = set()
                art_folders = []
                for root, dirs, files in os.walk(articles_dir, onerror=raise_scan_error):
                    dirs[:] = [d for d in dirs if d not in SKIP_SCAN_DIRS]
                    if 'detail.json' in files:
                        art_folders.append(root)
                for item_path in sorted(art_folders):
                    article_obj = process_article(
                        state=state, item_path=item_path, proj_path=proj_path,
                        proj_folder=proj_folder, proj_id=proj_id, proj_title=proj_title,
                        proj_desc=proj_desc, proj_detail_path=proj_detail_path,
                        proj_api_dir=proj_api_dir, proj_api_url=proj_api_url,
                        proj_data=proj_data, proj_og_local_path=proj_og_local_path,
                        local_proj_cover=local_proj_cover, proj_img_base=proj_img_base,
                        bg_image_path=bg_image_path, proj_needs_update=proj_needs_update,
                        seen_art_ids=seen_art_ids, p_overwrite_json=p_overwrite_json,
                        p_overwrite_og=p_overwrite_og, p_overwrite_thumb=p_overwrite_thumb,
                        overwrite_pdf_thumb=overwrite_pdf_thumb, is_proj_targeted=is_proj_targeted,
                        target_folders=target_folders, expire_days=expire_days,
                    )
                    if article_obj:
                        articles.append(article_obj)

            if articles:
                articles.sort(key=lambda x: (-1 if x.get('pinned', False) else 0, safe_int(x.get('sort_order', 999))))
                for art in articles:
                    art.pop('sort_order', None)
                proj_data['articles'] = articles

            output_data["projects"].append(proj_data)

    if state.scan_failures:
        cout.error(f"共有 {len(state.scan_failures)} 篇文章解析失敗，已中止建置。")
        raise RuntimeError('文章解析失敗，停止提交生成快取：' + '; '.join(state.scan_failures))

    run_image_tasks(state.img_tasks)

    for target_dict, field_name, resolver in state.deferred_asset_bindings:
        target_dict[field_name] = resolver()

    resolved_html = [(stat_prefix, html_status, task.html_path, task.render()) for stat_prefix, html_status, task in state.deferred_html_writes]
    for task in state.deferred_content_writes:
        content = resolve_content_tokens(task.raw_content, task.replacements)
        word_count, read_minutes = estimate_reading_stats(content)
        if word_count > 0:
            task.article['word_count'] = word_count
            task.article['read_minutes'] = read_minutes
        if not task.force_overwrite and task.previous_content == content:
            stats['json_skipped'] += 1
        else:
            status = 'new' if not os.path.isfile(task.path) else 'updated'
            changed = atomic_write(task.path, json.dumps({'content': content}, ensure_ascii=False), _FILE_HASH_MEMO)
            stats[f"json_{status if changed else 'skipped'}"] += 1
        task.article['content_path'] = get_hash_url(task.path, task.article['content_path'])
    for stat_prefix, html_status, path, html in resolved_html:
        changed = atomic_write(path, html, _FILE_HASH_MEMO)
        stats[f"{stat_prefix}_{'new' if html_status == 'NEW' else ('updated' if changed else 'skipped')}"] += 1
    for path, hashes in state.deferred_meta_writes:
        atomic_write(path, json.dumps(hashes, ensure_ascii=False, sort_keys=True), _FILE_HASH_MEMO)

    _sort_output_catalog(output_data, proj_has_order)

    cout.success(f"JSON 結構掃描與打包完成，包含 {len(output_data['projects'])} 個專案。")
    atomic_write('all_projects.json', json.dumps(output_data, ensure_ascii=False, indent=2), _FILE_HASH_MEMO)


def cleanup_old_api_files(api_dir=API_DIR, *, keep_dirs=()):
    cout.stage("清理階段", "開始刪除無效與舊版 API 資料...", icon_key='clean')
    if not os.path.exists(api_dir):
        cout.skip("沒有找到 api 資料夾，略過清理。", indent=0)
        return

    deleted_files = 0
    deleted_dirs = 0
    kept = {os.path.normcase(os.path.abspath(path)) for path in keep_dirs}
    kept_prefixes = tuple(os.path.join(path, '') for path in kept)

    for root, dirs, files in os.walk(os.path.abspath(api_dir), topdown=False):
        if kept:
            directory = os.path.normcase(root)
            if directory in kept or directory.startswith(kept_prefixes):
                continue
        for name in files:
            file_path = os.path.abspath(os.path.join(root, name))
            if file_path not in valid_api_files:
                os.remove(file_path)
                deleted_files += 1
                cout.action("刪除廢棄檔案", os.path.relpath(file_path), icon_key='delete', color='yellow', tree=True)
        for name in dirs:
            dir_path = os.path.join(root, name)
            if os.path.normcase(dir_path) in kept:
                continue
            if not os.listdir(dir_path):
                os.rmdir(dir_path)
                deleted_dirs += 1
                cout.action("刪除空資料夾", os.path.relpath(dir_path), icon_key='folder', color='gray', tree=True)

    cout.success(f"清理完成！共刪除 {deleted_files} 個檔案, {deleted_dirs} 個資料夾。")


def resolve_build_mode_flags(hub_build_mode: str, debug_opts: dict) -> tuple[bool, dict]:
    """合併 AZU_BUILD_MODE 與 CLI debug_opts，避免同時傳入 --skip-github 等旗標時忽略 force／fast。"""
    mode = (hub_build_mode or "").strip().lower()
    merged = dict(debug_opts)
    force_all = False
    if mode == "force":
        force_all = True
    elif mode == "skip_github":
        merged["skip_github"] = True
    elif mode == "fast":
        merged["skip_github"] = True
        merged["skip_minify"] = True
    return force_all, merged


if __name__ == "__main__":
    cli_args = parse_cli_args()
    os.chdir(ROOT_DIR)
    try:
      with file_lock(BUILD_LOCK_REL):
        is_github_actions = os.getenv("GITHUB_ACTIONS") == "true"
        from tools.build.bundle_frontend import bundle_js, has_js_modules, list_js_modules
        if has_js_modules(ROOT_DIR):
            cout.stage("前端模組合併", "從 src/js/*.js 合併輸出 main.js...", icon_key='stage')
            with cout.timer("前端模組合併"):
                if bundle_js(ROOT_DIR, hash_memo=_FILE_HASH_MEMO):
                    cout.success(f"已從 {len(list_js_modules(ROOT_DIR))} 個模組重新合併 main.js", icon_key='stage')
                else:
                    cout.skip("main.js 與 src/js/*.js 已完全同步，無須重新合併。", indent=0)
        cout.stage("設定檢查與注入", "驗證 site_config.json / svgs.json 並同步至 main.js、style.css 與 index_local.html...", icon_key='config')
        changed_cfg = inject(ROOT_DIR, ci=is_github_actions, minify=False)
        if changed_cfg:
            cout.success(f"已同步更新設定區塊：{', '.join(changed_cfg)}")
        else:
            cout.skip("main.js、style.css 與 index_local.html 設定區塊已是最新，無須更新。", indent=0)

        overwrite_webp = overwrite_json = overwrite_og = overwrite_thumb = overwrite_pdf_thumb = False
        target_folders = set()

        debug_opts = build_debug_opts(cli_args, ci=is_github_actions)
        has_cli_test_flags = any(v not in (None, False) for v in debug_opts.values())

        hub_build_mode = (os.getenv("AZU_BUILD_MODE") or "").strip().lower()
        is_non_interactive = (os.getenv("AZU_HUB_TASK") == "1") or (not sys.stdin.isatty())

        if is_github_actions:
            cout.stage("CI/CD 模式", "偵測到 GitHub Actions 環境", icon_key='bot')
            cout.info("自動停用互動提問，啟用【全域智慧跳過】以加速佈署流程 (僅更新修改過的檔案)。\n", indent=1, tree=True)
        elif hub_build_mode or has_cli_test_flags or is_non_interactive:
            mode = hub_build_mode or "smart"
            mode_labels = {
                "smart": "全域智慧跳過（僅更新異動項目）",
                "force": "全域強制複寫（重新產生全部快取與縮圖）",
                "skip_github": "全域智慧跳過＋略過 GitHub API 同步",
                "fast": "快速建置（智慧跳過＋略過 GitHub 與壓縮）",
            }
            force_all, debug_opts = resolve_build_mode_flags(mode, debug_opts)
            if force_all:
                overwrite_webp = overwrite_json = overwrite_og = overwrite_thumb = overwrite_pdf_thumb = True
            if has_cli_test_flags and hub_build_mode:
                cout.stage("本地測試模式 (CLI + Hub)", f"{mode_labels.get(mode, mode)}，並套用命令列測試參數", icon_key='config')
            elif has_cli_test_flags:
                cout.stage("本地測試模式 (CLI)", "已透過命令列參數啟用本地測試設定（自動套用智慧跳過）", icon_key='config')
            else:
                cout.stage("非互動建置模式", mode_labels.get(mode, f"模式：{mode}"), icon_key='bot')
        else:
            choice = cout.menu(
                "請選擇整體作業模式？ (包含圖片轉檔與 JSON 打包)",
                [
                    ("1", "全域智慧跳過 (遇到舊檔且無修改則跳過，速度最快 - 預設)"),
                    ("2", "全域強制複寫 (多核心平行重新處理所有檔案與縮圖)"),
                    ("3", "自訂義 (針對各項處理分別選擇)"),
                    ("4", "指定資料夾強制更新 (僅強制重刷特定專案或文章)"),
                    ("5", "本地測試模式 (延遲/失敗/逾時/冷卻/PWA/觸控/解封/回退/舊版號/略過項目)"),
                ],
                prompt_text="請選擇 [1, 2, 3, 4 或 5]", default="1",
            )
            if choice == '2':
                overwrite_webp = overwrite_json = overwrite_og = overwrite_thumb = overwrite_pdf_thumb = True
            elif choice == '3':
                cout.info("\n-- 自訂義細項設定 --", icon_key='config')
                overwrite_webp = input("  [A] 處理選項 (1/5): 專案原圖轉 WebP [1]智慧跳過 [2]強制複寫 (預設 1): ").strip() == '2'
                overwrite_json = input("  [B] 處理選項 (2/5): Markdown轉JSON與HTML [1]智慧跳過 [2]強制複寫 (預設 1): ").strip() == '2'
                overwrite_og = input("  [C] 處理選項 (3/5): OG 分享圖生成 [1]智慧跳過 [2]強制複寫 (預設 1): ").strip() == '2'
                overwrite_thumb = input("  [D] 處理選項 (4/5): 封面與內文圖片縮圖生成 [1]智慧跳過 [2]強制複寫 (預設 1): ").strip() == '2'
                overwrite_pdf_thumb = input("  [E] 處理選項 (5/5): PDF 封面預覽縮圖生成 [1]智慧跳過 [2]強制複寫 (預設 1): ").strip() == '2'
            elif choice == '4':
                targets = input(f"\n{cout.icon('target')} 請輸入要強制更新的資料夾名稱 (多個以空白分隔，如 '02_mind 24_create'): ").strip()
                if targets:
                    target_folders = set(targets.split())
                    cout.action("指定更新模式", f"將強制重刷以下項目及其內容: {', '.join(target_folders)}", icon_key='target', color='magenta', tree=False)
            elif choice == '5':
                debug_opts = prompt_local_debug_menu(cout, TAG_EXPIRE_DAYS)

        set_skip_github_sync(debug_opts['skip_github'])
        if debug_opts['skip_github']:
            cout.skip("已啟用 --skip-github，本次建置將略過所有 GitHub API 同步與私人儲存庫檢查。", indent=0)

        configure_hash_cache(CACHE_DIR / 'asset_hash_cache.json')
        build_start_time = time.perf_counter()

        webp_report = convert_project_images(is_github_actions, overwrite_webp, target_folders)
        if overwrite_webp or target_folders or has_webp_changes(webp_report):
            cout.stage("路徑同步階段", "更新文章與設定檔內之圖片副檔名為 WebP...", icon_key='stage')
            update_extensions_to_webp()
        else:
            cout.skip("本次無新轉檔 WebP 圖片，略過副檔名路徑掃描。", indent=0)

        cout.stage("第二階段", "開始解析 Markdown 並打包 JSON 資料庫...", icon_key='stage')
        generate_projects_json(
            overwrite_json=overwrite_json, overwrite_og=overwrite_og,
            overwrite_thumb=overwrite_thumb, overwrite_pdf_thumb=overwrite_pdf_thumb,
            target_folders=target_folders,
            expire_days=debug_opts['expire_days'],
        )

        latest_ver = generate_changelogs_json(overwrite_json=overwrite_json, target_folders=target_folders)

        cout.stats_table(stats, [
            ("專案 HTML (index)", "proj"),
            ("文章 HTML (index)", "art"),
            ("內文 JSON (contents)", "json"),
            ("GitHub 回寫 (detail)", "gh_writeback"),
            ("版本日誌 JSON (logs)", "log"),
            ("專案與文章 OG 圖", "og"),
            ("專案與文章封面縮圖", "thumb"),
            ("群組分享圖 (group_og)", "group_og"),
            ("群組縮圖 (group_thumb)", "group_thumb"),
            ("內文縮圖 (inline_thumb)", "inline_thumb"),
            ("PDF 預覽圖 (pdf_thumb)", "pdf_thumb"),
        ])

        cleanup_old_api_files()
        generate_seo_outputs()
        generate_version_json(latest_ver, is_github_actions=is_github_actions)
        if not is_github_actions:
            cout.info('正在掃描工具版本快照 (tool_versions.json)...', icon_key='config')
            _snap_changed, _snap_path = sync_version_snapshot_for_build(ROOT_DIR, target_version=latest_ver)
            if _snap_changed and _snap_path:
                cout.action('版本快照已同步', f'{_snap_path.name} -> {latest_ver}', icon_key='config', color='cyan', tree=False)

        applied_debug, _ = apply_local_debug_overrides(
            JS_SOURCE_PATH,
            delay_ms=debug_opts['delay_ms'],
            force_fail=debug_opts['force_fail'],
            force_pwa=debug_opts['force_pwa'],
            force_pwa_prompt=debug_opts.get('force_pwa_prompt', ''),
            fetch_timeout_ms=debug_opts['fetch_timeout_ms'],
            bg_cooldown_ms=debug_opts['bg_cooldown_ms'],
            force_override=debug_opts['force_override'],
            force_touch=debug_opts['force_touch'],
            force_revert=debug_opts['force_revert'],
            debug_version=debug_opts['debug_version'],
            expire_days=debug_opts['expire_days'],
            ci=is_github_actions,
            hash_memo=_FILE_HASH_MEMO,
        )
        if applied_debug:
            cout.action("本地測試覆寫已套用", "、".join(applied_debug) + "（不動 site_config.json）", icon_key='config', color='yellow', tree=False)
            cout.warn("提醒：main.js 目前含本地測試覆寫（與 src/js/ 不同步）；執行單元測試或 git push 前請重跑一般建置或於 Site Config Editor 還原。")

        if debug_opts['skip_minify']:
            cout.skip("已啟用 --skip-minify，略過 JS/CSS 壓縮與正式 index.html 輸出（data_version.json 的 .min Hash 將維持舊值或空白，發布前請執行完整建置）。", indent=0)
        else:
            minify_assets(latest_version=latest_ver)
        update_data_version()

        cout.flush_reminders("過期 tag / highlight 提示")

        flush_hash_cache()
        total_elapsed = time.perf_counter() - build_start_time
        cout.success(f"全站建置流程執行完畢！總耗時: {total_elapsed:.2f} 秒。", icon_key='party')
    except Exception as _build_err:
        cout.error(f"建置中止：{_build_err}")
        raise