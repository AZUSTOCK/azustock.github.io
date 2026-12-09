"""影像縮圖、OG 分享圖合成、PDF 封面渲染與平行任務執行管線。"""
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
import os
import re
import tempfile
import threading

from PIL import Image

from tools.common.build_cache import invalidate, stat_key
from tools.common.cout import cout
from tools.media.convert_webp import (
    MAX_SIZE,
    RATIO,
    convert_to_webp_with_protection,
    get_copyright_exif,
)

WEBP_LOGIC_VERSION = "1"
WEBP_QUALITY = 90
WEBP_MAX_SIZE = MAX_SIZE
WEBP_RATIO = RATIO

IMAGE_PROFILES = {
    'group_thumb': (200, 85),
    'project_thumb': (180, 90),
    'article_thumb': (160, 90),
    'inline_thumb': (800, 85),
    'pdf_thumb': (800, 85),
}
OG_OUTPUT_SIZE = (1200, 630)
OG_CONTENT_SIZE = (1100, 600)
OG_QUALITY = 90

PDF_RENDER_SCALE = 4
PDF_RENDER_OVERSAMPLE = 2
PDF_RENDER_STRATEGY = 'target-width-2x-v1'

RE_CLEAN_TAG = re.compile(r'^.*?\[(.*?)\]$')

_IMG_DIM_MEMO = {}
_OG_BG_MEMO = {}
_OG_BG_LOCK = threading.Lock()


@dataclass
class ImageTask:
    fn: object
    args: tuple
    tag: str
    src: str
    dest: str
    context: str
    stat_prefix: str
    status: str


def clear_media_caches():
    _IMG_DIM_MEMO.clear()
    with _OG_BG_LOCK:
        for image in _OG_BG_MEMO.values():
            image.close()
        _OG_BG_MEMO.clear()


def convert_project_images(is_github_actions, overwrite_webp=False, target_folders=None):
    if is_github_actions:
        report = convert_to_webp_with_protection(directory="projects", quality=90, auto_mode=overwrite_webp)
        if isinstance(report, dict) and report.get('errors'):
            raise RuntimeError("CI WebP 處理失敗，已停止後續生成；請修正錯誤後重試。")
        return report
    from tools.media.webp_manifest import convert_local_webp
    report = convert_local_webp(
        directory="projects", quality=WEBP_QUALITY, max_size=WEBP_MAX_SIZE,
        ratio=WEBP_RATIO, logic_version=WEBP_LOGIC_VERSION,
        force_overwrite=overwrite_webp, target_folders=target_folders,
    )
    if report['errors']:
        raise RuntimeError("本地 WebP 處理失敗，已停止後續生成；請修正錯誤後重試。")
    return report


def has_webp_changes(report) -> bool:
    """判斷本次 WebP 轉檔是否有新增或更新任何圖片。"""
    if isinstance(report, dict):
        return bool(report.get('converted') or report.get('updated'))
    return bool(report)


def get_image_dimensions(img_path):
    if not img_path or not os.path.isfile(img_path):
        return None
    if os.path.splitext(img_path)[1].lower() == '.svg':
        return None
    absolute = os.path.abspath(img_path)
    key = (absolute, *stat_key(absolute))
    if key not in _IMG_DIM_MEMO:
        with Image.open(absolute) as image:
            _IMG_DIM_MEMO[key] = (image.width, image.height)
    return _IMG_DIM_MEMO[key]


def print_conversion(tag, src_path, dest_path, context="", *, cout_obj=cout):
    """透過 Cout 印出圖片轉換前後的檔案大小、壓縮率與所屬專案/文章"""
    clean_tag = RE_CLEAN_TAG.sub(r'\1', tag)
    icon_key = 'pdf' if 'PDF' in tag else 'image'
    cout_obj.file_size_action(clean_tag, src_path, dest_path, context=context, icon_key=icon_key)


def _get_og_background(bg_path, og_size):
    """只初始化一次底圖；複製後交給各工作者，避免共享可變圖片。"""
    abs_bg = os.path.abspath(bg_path) if bg_path and os.path.isfile(bg_path) else None
    key = (abs_bg, *stat_key(abs_bg), og_size) if abs_bg else (None, og_size)
    with _OG_BG_LOCK:
        if key not in _OG_BG_MEMO:
            if abs_bg:
                with Image.open(abs_bg) as raw:
                    _OG_BG_MEMO[key] = raw.convert('RGBA').resize(og_size, Image.Resampling.LANCZOS)
            else:
                _OG_BG_MEMO[key] = Image.new('RGBA', og_size, (30, 41, 59, 255))
        return _OG_BG_MEMO[key].copy()


def create_og_image(original_path, output_path, bg_path=None, *, cout_obj=cout):
    """將任意尺寸的圖片疊加到 1200x630 的背景圖中央，生成 OG 分享圖"""
    try:
        bg = _get_og_background(bg_path, OG_OUTPUT_SIZE)
        with Image.open(original_path) as raw_img:
            img = raw_img.convert("RGBA")

        max_w, max_h = OG_CONTENT_SIZE
        ratio = min(max_w / img.width, max_h / img.height)
        new_size = (int(img.width * ratio), int(img.height * ratio))
        img = img.resize(new_size, Image.Resampling.LANCZOS)

        x = (OG_OUTPUT_SIZE[0] - new_size[0]) // 2
        y = (OG_OUTPUT_SIZE[1] - new_size[1]) // 2
        bg.paste(img, (x, y), img)

        final_img = bg.convert("RGB")
        exif_bytes = get_copyright_exif(final_img)

        os.makedirs(os.path.dirname(output_path), exist_ok=True)
        out_ext = os.path.splitext(output_path)[1].lower()
        if out_ext in ('.jpg', '.jpeg'):
            final_img.save(output_path, "JPEG", quality=OG_QUALITY, optimize=True, progressive=True, exif=exif_bytes)
        else:
            final_img.save(output_path, "WEBP", quality=OG_QUALITY, exif=exif_bytes)
        return True
    except Exception as e:
        cout_obj.warn(f"生成 OG 圖片失敗 {original_path}: {e}")
        return False


def generate_pdf_thumbnail(pdf_path, output_path, max_width=1600, quality=90, *, cout_obj=cout):
    """依目標寬度以 2 倍取樣渲染第一頁；PyMuPDF 僅由主執行緒呼叫。"""
    try:
        import pymupdf  # type: ignore
    except ImportError:
        cout_obj.warn("未安裝 PyMuPDF，無法自動生成 PDF 縮圖。請執行: pip install PyMuPDF")
        return False
    try:
        with pymupdf.open(pdf_path) as doc:
            if not len(doc):
                return False
            page = doc.load_page(0)
            scale = min(PDF_RENDER_SCALE, max_width * PDF_RENDER_OVERSAMPLE / max(page.rect.width, 1))
            pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), alpha=False)
            img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
        del pix
        with img:
            if img.width > max_width:
                new_size = (max_width, max(1, round(img.height * max_width / img.width)))
                resized = img.resize(new_size, Image.Resampling.LANCZOS)
            else:
                resized = img.copy()
        with resized:
            os.makedirs(os.path.dirname(output_path), exist_ok=True)
            resized.save(output_path, "WEBP", quality=quality, exif=get_copyright_exif(resized))
        return True
    except Exception as e:
        cout_obj.warn(f"PDF 縮圖生成失敗 {pdf_path}: {e}")
        return False


def _execute_img_task(task: ImageTask, *, hash_memo=None, cout_obj=cout):
    temporary = None
    try:
        directory = os.path.dirname(os.path.abspath(task.dest))
        os.makedirs(directory, exist_ok=True)
        dest_ext = os.path.splitext(task.dest)[1].lower()
        expected_formats = ('JPEG',) if dest_ext in ('.jpg', '.jpeg') else ('WEBP',)
        with tempfile.NamedTemporaryFile(dir=directory, prefix='.image-build-', suffix=(dest_ext or '.webp'), delete=False) as stream:
            temporary = stream.name
        staged_args = list(task.args)
        staged_args[1] = temporary
        ok = task.fn(*staged_args)
        if not ok or not os.path.isfile(temporary) or not os.path.getsize(temporary):
            raise OSError('影像任務未成功生成檔案')
        with Image.open(temporary, formats=expected_formats) as image:
            image.load()
        try:
            mode = os.stat(task.dest).st_mode & 0o777
        except FileNotFoundError:
            mode = 0o644
        os.chmod(temporary, mode)
        os.replace(temporary, task.dest)
        temporary = None
        if hash_memo is not None:
            invalidate(task.dest, hash_memo, _IMG_DIM_MEMO)
        else:
            invalidate(task.dest, _IMG_DIM_MEMO)
        return True, task
    except Exception as error:
        cout_obj.warn(f'影像任務失敗 {task.src} → {task.dest}: {error}')
        return False, task
    finally:
        if temporary is not None and os.path.exists(temporary):
            os.unlink(temporary)


def run_image_tasks(img_tasks, *, stats_counter, hash_memo=None, cout_obj=cout):
    """平行處理一般圖片任務，並於主執行緒依序處理 PyMuPDF 任務（維持既有 stats 計數與 Cout 輸出）"""
    if not img_tasks:
        return

    image_failures = []

    def record_result(ok, task: ImageTask):
        if ok:
            print_conversion(task.tag, task.src, task.dest, context=task.context, cout_obj=cout_obj)
            stats_counter[f"{task.stat_prefix}_{'new' if task.status == 'NEW' else 'updated'}"] += 1
        else:
            image_failures.append(task.dest)
            stats_counter[f"{task.stat_prefix}_skipped"] += 1

    parallel_tasks = [t for t in img_tasks if t.fn is not generate_pdf_thumbnail]
    pdf_tasks = [t for t in img_tasks if t.fn is generate_pdf_thumbnail]

    if parallel_tasks:
        max_workers = min(32, (os.cpu_count() or 4) + 4)
        cout_obj.info(f"啟動多執行緒平行渲染 ({len(parallel_tasks)} 項影像任務, {max_workers} 執行緒)...", icon_key='rocket')
        with ThreadPoolExecutor(max_workers=max_workers) as executor:
            futures = [executor.submit(_execute_img_task, t, hash_memo=hash_memo, cout_obj=cout_obj) for t in parallel_tasks]
            for future in as_completed(futures):
                record_result(*future.result())

    if pdf_tasks:
        cout_obj.info(f"主執行緒依序渲染 PDF 封面縮圖 ({len(pdf_tasks)} 項任務)...", icon_key='pdf')
    for task in pdf_tasks:
        record_result(*_execute_img_task(task, hash_memo=hash_memo, cout_obj=cout_obj))

    if image_failures:
        cout_obj.error(f"共有 {len(image_failures)} 項影像生成失敗，已中止寫入快取與資料庫。")
        raise RuntimeError('影像生成失敗，快取紀錄與資料庫尚未提交：' + ', '.join(image_failures))
