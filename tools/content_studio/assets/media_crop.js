/* Azustock Content Studio — 視覺選圖器與 Canvas 裁切／縮放／WebP 轉換精靈 */

/* ---- Visual Media Picker (Grouped by Subfolder) & Interactive Crop/Resize/WebP Wizard ---- */
let pickerTarget = null; // "cover" | "block:i" | "gal:i:gi"
let cropImg = null;
let cropRect = null; // { x, y, w, h } in natural image coordinates
let cropDragStart = null;

function setPickerTab(tab) {
  const isBrowse = tab === "browse";
  $("pickerTabBrowse").classList.toggle("active-mode", isBrowse);
  $("pickerTabCrop").classList.toggle("active-mode", !isBrowse);
  $("pickerBrowsePane").style.display = isBrowse ? "block" : "none";
  $("pickerCropPane").style.display = isBrowse ? "none" : "flex";
}

function applyPickedMediaPath(relWebpPath) {
  if (!pickerTarget || !relWebpPath) return;
  const cleanRel = relWebpPath.replace(/^\.\//, "");
  if (pickerTarget === "cover") {
    draftDetail.cover = cleanRel;
    $("f_cover").value = cleanRel;
    renderMediaGrid();
    markChanged(-1, "已更換封面圖片");
  } else if (pickerTarget === "watermark") {
    draftDetail.watermark_url = cleanRel;
    $("f_watermark_url").value = cleanRel;
    markChanged(-1, "已更換分類浮水印圖片");
  } else if (pickerTarget.startsWith("block:")) {
    const i = Number(pickerTarget.split(":")[1]);
    if (parsedBlocks[i]) {
      parsedBlocks[i].src = "./" + cleanRel;
      syncFromVisualBlocks(i, `已更換圖片 #${i + 1}`, true);
    }
  } else if (pickerTarget.startsWith("gal:")) {
    const [, iStr, giStr] = pickerTarget.split(":");
    const i = Number(iStr), gi = Number(giStr);
    if (parsedBlocks[i] && parsedBlocks[i].items && parsedBlocks[i].items[gi]) {
      parsedBlocks[i].items[gi].src = "./" + cleanRel;
      syncFromVisualBlocks(i, `已更換圖庫圖片 #${i + 1}`, true);
    }
  } else if (pickerTarget.startsWith("pgroup:")) {
    const gid = pickerTarget.slice("pgroup:".length);
    if (draftDetail && draftDetail.groups && draftDetail.groups[gid]) {
      draftDetail.groups[gid].cover = cleanRel;
      renderProjectGroupsEditor();
      markChanged(-1, `已更換群組縮圖：${gid}`);
      scrollPreviewToGroup(gid, `已更換群組縮圖：${gid}`);
    }
  }
  $("mediaPickerModal").classList.remove("open");
}

function renderPickerFolders() {
  const q = $("pickerSearch").value.trim().toLowerCase();
  const media = (currentItem && currentItem.media) || [];
  const groups = new Map();
  for (const m of media) {
    if (q && !m.name.toLowerCase().includes(q) && !m.webp_name.toLowerCase().includes(q)) continue;
    const slash = m.name.lastIndexOf("/");
    const folderKey = slash >= 0 ? m.name.slice(0, slash) + "/" : "(根目錄)";
    if (!groups.has(folderKey)) groups.set(folderKey, []);
    groups.get(folderKey).push(m);
  }
  const mount = $("pickerFoldersMount");
  if (!groups.size) {
    mount.innerHTML = '<div style="color:var(--muted);font-size:12px;padding:18px;text-align:center;">找不到符合的圖片，可切換上方分頁匯入並裁切新圖。</div>';
    return;
  }
  mount.innerHTML = Array.from(groups.entries()).map(([dir, list]) => `
    <div class="picker-folder-title">${svgIcon("folderOpen")}<span>${esc(dir)}</span><span class="pill">${list.length}</span></div>
    <div class="picker-grid">
      ${list.map((m) => `
        <div class="picker-card${m.is_ori ? " is-ori" : ""}" data-pick-webp="${esc(m.webp_name)}" data-pick-ori="${m.is_ori ? "1" : "0"}">
          ${m.is_ori ? '<span class="media-badge ori">ORI 原圖</span>' : (m.pending_webp ? '<span class="media-badge">待轉</span>' : "")}
          <img src="${esc(m.url)}" alt="" loading="lazy" />
          <div class="cap" title="${esc(m.name)}">${esc(m.name.split("/").pop())}</div>
        </div>`).join("")}
    </div>`).join("");
}

function openMediaPicker(target) {
  if (!currentItem) { toast("請先選擇專案或文章", true); return; }
  pickerTarget = target;
  setPickerTab("browse");
  $("pickerSearch").value = "";
  renderPickerFolders();
  $("mediaPickerModal").classList.add("open");
}

$("pickCoverBtn").addEventListener("click", () => openMediaPicker("cover"));
$("pickWatermarkBtn").addEventListener("click", () => openMediaPicker("watermark"));
$("closePickerBtn").addEventListener("click", () => $("mediaPickerModal").classList.remove("open"));
$("pickerTabBrowse").addEventListener("click", () => { setPickerTab("browse"); renderPickerFolders(); });
$("pickerTabCrop").addEventListener("click", () => setPickerTab("crop"));
$("pickerSearch").addEventListener("input", renderPickerFolders);
$("pickerFoldersMount").addEventListener("click", (e) => {
  const card = e.target.closest("[data-pick-webp]");
  if (!card) return;
  if (card.dataset.pickOri === "1") { toast("含 _ori 的原圖受保護，不可直接引用於公開頁面", true); return; }
  applyPickedMediaPath(card.dataset.pickWebp);
});

function drawCropCanvas() {
  const cv = $("cropCanvas");
  const ctx = cv.getContext("2d");
  if (!cropImg) { ctx.clearRect(0, 0, cv.width, cv.height); return; }
  cv.width = cropImg.naturalWidth;
  cv.height = cropImg.naturalHeight;
  ctx.drawImage(cropImg, 0, 0);
  if (cropRect) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(cropRect.x, cropRect.y, cropRect.w, cropRect.h);
    ctx.clip();
    ctx.drawImage(cropImg, 0, 0);
    ctx.restore();
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = Math.max(2, Math.round(cv.width / 260));
    ctx.strokeRect(cropRect.x, cropRect.y, cropRect.w, cropRect.h);
    $("cropInfoText").textContent = `裁切尺寸：${Math.round(cropRect.w)} × ${Math.round(cropRect.h)} px（原圖 ${cv.width} × ${cv.height}）`;
  }
}

function loadCropFile(file) {
  if (!file) return;
  const stem = file.name.replace(/\.[^.]+$/, "");
  if (!$("cropStem").value.trim()) $("cropStem").value = stem;
  const fr = new FileReader();
  fr.onload = () => {
    const img = new Image();
    img.onload = () => {
      cropImg = img;
      cropRect = { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight };
      $("cropEmptyHint").style.display = "none";
      $("cropApplyBtn").disabled = false;
      drawCropCanvas();
    };
    img.src = fr.result;
  };
  fr.readAsDataURL(file);
}

$("cropPickFileBtn").addEventListener("click", () => $("cropFileInput").click());
$("cropFileInput").addEventListener("change", (e) => { loadCropFile(e.target.files[0]); e.target.value = ""; });
const cdz = $("cropDropzone");
cdz.addEventListener("dragover", (e) => { e.preventDefault(); cdz.classList.add("dragover"); });
cdz.addEventListener("dragleave", () => cdz.classList.remove("dragover"));
cdz.addEventListener("drop", (e) => { e.preventDefault(); cdz.classList.remove("dragover"); loadCropFile(e.dataTransfer.files[0]); });

$("cropCanvas").addEventListener("mousedown", (e) => {
  if (!cropImg) return;
  const cv = $("cropCanvas");
  const r = cv.getBoundingClientRect();
  const sx = cv.width / r.width, sy = cv.height / r.height;
  cropDragStart = { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy };
});
window.addEventListener("mousemove", (e) => {
  if (!cropDragStart || !cropImg) return;
  const cv = $("cropCanvas");
  const r = cv.getBoundingClientRect();
  const sx = cv.width / r.width, sy = cv.height / r.height;
  const cx = Math.max(0, Math.min(cv.width, (e.clientX - r.left) * sx));
  const cy = Math.max(0, Math.min(cv.height, (e.clientY - r.top) * sy));
  let x = Math.min(cropDragStart.x, cx), y = Math.min(cropDragStart.y, cy);
  let w = Math.abs(cx - cropDragStart.x), h = Math.abs(cy - cropDragStart.y);
  const asp = $("cropAspect").value;
  if (asp !== "free") {
    const ratio = Number(asp);
    if (w / (h || 1) > ratio) h = w / ratio; else w = h * ratio;
    if (x + w > cv.width) { w = cv.width - x; h = w / ratio; }
    if (y + h > cv.height) { h = cv.height - y; w = h * ratio; }
  }
  if (w > 8 && h > 8) { cropRect = { x, y, w, h }; drawCropCanvas(); }
});
window.addEventListener("mouseup", () => { cropDragStart = null; });
$("cropResetBtn").addEventListener("click", () => {
  if (!cropImg) return;
  cropRect = { x: 0, y: 0, w: cropImg.naturalWidth, h: cropImg.naturalHeight };
  drawCropCanvas();
});

$("cropApplyBtn").addEventListener("click", async () => {
  if (!cropImg || !cropRect || !currentItem) return;
  const stem = $("cropStem").value.trim();
  if (!stem) { toast("請輸入自訂檔名", true); return; }
  const outCv = document.createElement("canvas");
  let tw = Math.max(1, Math.round(cropRect.w));
  let th = Math.max(1, Math.round(cropRect.h));
  const maxW = Number($("cropMaxW").value);
  if (maxW > 0 && tw > maxW) { th = Math.max(1, Math.round(th * (maxW / tw))); tw = maxW; }
  outCv.width = tw; outCv.height = th;
  outCv.getContext("2d").drawImage(cropImg, cropRect.x, cropRect.y, cropRect.w, cropRect.h, 0, 0, tw, th);
  const dataUrl = outCv.toDataURL("image/png");
  $("cropApplyBtn").disabled = true;
  try {
    const res = await apiPost("/api/media/process", {
      rel_path: currentItem.rel_path,
      subfolder: $("cropSubfolder").value.trim(),
      stem,
      data_b64: dataUrl,
      as_ori: $("cropAsOri").checked,
      convert_webp: $("cropConvertWebp").checked,
    });
    currentItem.media = res.item.media;
    treeData = res.tree;
    renderMediaGrid(); renderTree();
    toast(res.converted ? `已儲存 ${res.png_rel} 並轉檔為 ${res.webp_rel}` : `已儲存 ${res.png_rel}`);
    if (!res.is_ori) applyPickedMediaPath(res.webp_rel);
    else $("mediaPickerModal").classList.remove("open");
  } catch (err) {
    toast(err.message, true);
  } finally {
    $("cropApplyBtn").disabled = false;
  }
});

/* ---- Bootstrap ---- */
hydrateUserSvgs();
renderPalette();
fetchBlocksSchema();
fetchTree();
