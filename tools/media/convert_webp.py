"""主站 WebP 轉檔與版權 EXIF 介面（本機優先委派 azu-workflows/tools/webp_converter.py，CI 無相鄰 repo 時自動降級）。"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
import os
import time

try:
    from PIL import Image  # type: ignore
    HAS_PIL = True
except Exception:
    Image = None  # type: ignore
    HAS_PIL = False

from tools.common.cout import cout
from tools.common.paths import PROJECTS_DIR, ROOT_DIR, SKIP_SCAN_DIRS, is_ori_stem
from tools.common.version_bridge import load_azu_workflows_tool

DEFAULT_DIR = str(PROJECTS_DIR)
MAX_SIZE = (1920, 1920)
RATIO = 0.8
AUTHOR_NAME = "風川梓 (Azustock)"
ARTIST_NAME = "Azustock"


def _wf_webp():
    return load_azu_workflows_tool(ROOT_DIR, "webp_converter")


def get_copyright_exif(img) -> bytes:
    """產生帶有專屬版權宣告的 EXIF 數位簽章位元組。"""
    wf = _wf_webp()
    if wf is not None:
        return wf.build_copyright_exif(img, author=AUTHOR_NAME, artist=ARTIST_NAME)
    current_year = datetime.now().year
    copyright_text = f"Copyright (c) {current_year} {AUTHOR_NAME}. All rights reserved."
    clean_exif = img.getexif()
    clean_exif.clear()
    clean_exif[40093] = (AUTHOR_NAME + "\x00").encode("utf-16le")
    clean_exif[40092] = (copyright_text + "\x00").encode("utf-16le")
    clean_exif[315] = ARTIST_NAME
    return clean_exif.tobytes()


def _convert_single_worker(img_path, force_overwrite, quality, max_size, ratio):
    """單張圖片轉檔 Worker（供 ThreadPoolExecutor / webp_manifest / Content Studio 共用）。"""
    wf = _wf_webp()
    if wf is not None:
        return wf.convert_single_image(
            img_path,
            force_overwrite=bool(force_overwrite),
            quality=int(quality),
            max_size=max_size,
            ratio=float(ratio),
            skip_token="_ori",
            author=AUTHOR_NAME,
            artist=ARTIST_NAME,
        )
    try:
        file_name, _ = os.path.splitext(img_path)
        if is_ori_stem(os.path.basename(file_name)):
            return ("IGNORE", img_path, None, None)
        webp_path = f"{file_name}.webp"
        existed_before = os.path.exists(webp_path)
        if existed_before and not force_overwrite:
            return ("SKIPPED", img_path, webp_path, None)
        if not HAS_PIL or Image is None:
            return ("ERROR", img_path, None, "缺少 Pillow (PIL)，請執行 pip install Pillow")
        with Image.open(img_path) as img:
            clean_img = img.convert("RGBA")
            clean_img.info.clear()
            orig_w, orig_h = clean_img.size
            if orig_w > 300 and orig_h > 300:
                clean_img.thumbnail(
                    (min(int(orig_w * ratio), max_size[0]), min(int(orig_h * ratio), max_size[1])),
                    Image.Resampling.LANCZOS,
                )
            else:
                clean_img.thumbnail(max_size, Image.Resampling.LANCZOS)
            clean_img.save(webp_path, "WEBP", quality=quality, exif=get_copyright_exif(clean_img))
        return ("OVERWRITTEN" if (existed_before and force_overwrite) else "CONVERTED", img_path, webp_path, None)
    except Exception as exc:
        return ("ERROR", img_path, None, str(exc))


def convert_to_webp_with_protection(directory=DEFAULT_DIR, quality=90, auto_mode=None, max_size=MAX_SIZE, ratio=RATIO):
    """掃描目錄下的圖片，利用多核心平行降解析度、寫入版權 EXIF 並轉換為 WebP。"""
    cout.stage("第一階段", "啟動 WebP 多核心轉檔與防禦系統...", icon_key="search")

    if auto_mode is not None:
        force_overwrite = bool(auto_mode)
        mode_text = "複寫" if force_overwrite else "跳過"
        cout.info(f"系統自動執行中：已設定遇到舊檔時「{mode_text}」。", icon_key="config")
    else:
        user_choice = cout.menu(
            "遇到已經存在的 .webp 檔案時，您希望如何處理？",
            [
                ("1", "跳過 (保留舊檔案，速度最快 - 預設)"),
                ("2", "複寫 (強制重新轉檔並覆蓋舊檔案)"),
            ],
            prompt_text="請選擇 [1 或 2]",
            default="1",
        )
        force_overwrite = user_choice == "2"
        if force_overwrite:
            cout.warn("已選擇「複寫」模式：將使用多核心強制重新轉檔所有圖片！")
        else:
            cout.success("已選擇「跳過」模式：只會處理尚未轉檔的新圖片。")

    def _log_item(status, img_path, webp_path, err):
        if status == "OVERWRITTEN":
            cout.file_size_action("複寫成功", img_path, webp_path, icon_key="refresh", tree=True)
        elif status == "CONVERTED":
            cout.file_size_action("轉換成功", img_path, webp_path, icon_key="success", tree=True)
        elif status == "ERROR":
            cout.error(f"處理失敗 {img_path}: {err}")

    wf = _wf_webp()
    if wf is not None:
        res = wf.convert_directory(
            str(directory),
            quality=int(quality),
            force_overwrite=force_overwrite,
            max_size=max_size,
            ratio=float(ratio),
            skip_token="_ori",
            author=AUTHOR_NAME,
            artist=ARTIST_NAME,
            backup_overwritten=False,
            on_result=_log_item,
        )
        c = res.get("counts") or {}
        converted_count = int(c.get("converted", 0))
        updated_count = int(c.get("overwritten", 0))
        success_count = converted_count + updated_count
        skip_count = int(c.get("skipped", 0))
        ignored_count = int(c.get("ignored", 0))
        error_count = int(c.get("error", 0))
        elapsed = float(res.get("elapsed") or 0.0)
        if success_count + skip_count + ignored_count + error_count == 0:
            cout.skip("沒有找到需要轉換的圖片。", indent=0)
            return {"converted": 0, "updated": 0, "skipped": 0, "ignored": 0, "errors": 0}
    else:
        t_start = time.perf_counter()
        image_files: list[str] = []
        for walk_root, dirs, files in os.walk(directory):
            dirs[:] = sorted(d for d in dirs if d not in SKIP_SCAN_DIRS)
            for fname in sorted(files):
                if fname.lower().endswith((".png", ".jpg", ".jpeg")):
                    image_files.append(os.path.join(walk_root, fname))
        if not image_files:
            cout.skip("沒有找到需要轉換的圖片。", indent=0)
            return {"converted": 0, "updated": 0, "skipped": 0, "ignored": 0, "errors": 0}
        converted_count = updated_count = skip_count = ignored_count = error_count = 0
        max_workers = min(32, (os.cpu_count() or 4) + 4)
        with ThreadPoolExecutor(max_workers=max_workers) as executor:
            futures = [
                executor.submit(_convert_single_worker, p, force_overwrite, quality, max_size, ratio)
                for p in image_files
            ]
            for fut in as_completed(futures):
                status, img_path, webp_path, err = fut.result()
                _log_item(status, img_path, webp_path, err)
                if status == "IGNORE":
                    ignored_count += 1
                elif status == "SKIPPED":
                    skip_count += 1
                elif status == "CONVERTED":
                    converted_count += 1
                elif status == "OVERWRITTEN":
                    updated_count += 1
                elif status == "ERROR":
                    error_count += 1
        success_count = converted_count + updated_count
        elapsed = time.perf_counter() - t_start

    if error_count > 0:
        cout.error(
            f"WebP 處理完成但有錯誤！成功: {success_count} 張 | 略過: {skip_count} 張 | 排除: {ignored_count} 張 | 失敗: {error_count} 張 (耗時 {elapsed:.2f}s)。"
        )
    elif success_count > 0:
        cout.success(
            f"WebP 系統處理完成！成功轉檔/複寫: {success_count} 張 | 略過已存在圖: {skip_count} 張 | 排除: {ignored_count} 張 (耗時 {elapsed:.2f}s)。",
            icon_key="party",
        )
    else:
        cout.skip(
            f"圖片皆已為最新 WebP 格式，共略過 {skip_count} 張 | 排除 {ignored_count} 張 (耗時 {elapsed:.2f}s)。",
            indent=0,
        )
    return {
        "converted": converted_count,
        "updated": updated_count,
        "skipped": skip_count,
        "ignored": ignored_count,
        "errors": error_count,
    }


def generate_cover_thumbnail(src_path, dest_path, max_width=320, quality=80) -> bool:
    """讀取原始圖片，等比例縮小並轉換為 WebP，存入 api 資料夾。"""
    wf = _wf_webp()
    if wf is not None:
        ok, err = wf.generate_thumbnail(
            src_path,
            dest_path,
            max_width=int(max_width),
            quality=int(quality),
            author=AUTHOR_NAME,
            artist=ARTIST_NAME,
        )
        if not ok:
            if "not found" in err.lower():
                cout.warn(f"找不到來源圖片: {src_path}")
            else:
                cout.error(f"縮圖生成失敗 {src_path}: {err}")
        return ok
    if not os.path.exists(src_path):
        cout.warn(f"找不到來源圖片: {src_path}")
        return False
    if not HAS_PIL or Image is None:
        cout.error("縮圖生成失敗：缺少 Pillow (PIL)，請執行 pip install Pillow")
        return False
    try:
        with Image.open(src_path) as img:
            if img.mode in ("RGBA", "P"):
                img = img.convert("RGBA")
            elif img.mode != "RGB":
                img = img.convert("RGB")
            if img.width > max_width:
                scale = max_width / img.width
                img = img.resize((max_width, max(1, int(img.height * scale))), Image.Resampling.LANCZOS)
            os.makedirs(os.path.dirname(dest_path) or ".", exist_ok=True)
            img.save(dest_path, "WEBP", quality=quality, exif=get_copyright_exif(img))
        return True
    except Exception as exc:
        cout.error(f"縮圖生成失敗 {src_path}: {exc}")
        return False


if __name__ == "__main__":
    convert_to_webp_with_protection(quality=90)
