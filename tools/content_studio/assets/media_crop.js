/* Azustock Content Studio — 視覺選圖器與 Canvas 中心基準裁切／縮放／WebP 轉換精靈 */

/* ---- Visual Media Picker (Grouped by Subfolder) & Interactive Crop/Resize/WebP Wizard ---- */
let pickerTarget = null; // "cover" | "block:i" | "gal:i:gi" | "mdimg:i" | "pgroup:id" | null (standalone edit)
let cropImg = null;
let cropRect = null; // { x, y, w, h } in natural image coordinates
let cropDragState = null; // { mode: 'draw' | 'move', startX, startY, origX, origY }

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
  } else if (pickerTarget.startsWith("mdimg:")) {
    const i = Number(pickerTarget.split(":")[1]);
    if (parsedBlocks[i] && parsedBlocks[i].type === "text") {
      const ctx = window._pendingMdImgInsert && window._pendingMdImgInsert.blockIdx === i
        ? window._pendingMdImgInsert
        : null;
      const raw = parsedBlocks[i].text || "";
      const s = ctx ? Math.min(ctx.start, raw.length) : raw.length;
      const en = ctx ? Math.min(ctx.end, raw.length) : raw.length;
      const stem = cleanRel.split("/").pop().replace(/\.[^.]+$/, "") || "image";
      const alt = (ctx && ctx.selected) ? ctx.selected : stem;
      const mdTag = `![${alt}](./${cleanRel})`;
      commitHistory();
      parsedBlocks[i].text = raw.slice(0, s) + mdTag + raw.slice(en);
      syncFromVisualBlocks(i, `已插入 Markdown 圖片 #${i + 1}`, true);
      commitHistory();
      window._pendingMdImgInsert = null;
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

function _syncCropStandaloneUi() {
  const wrap = $("cropSetCoverWrap");
  if (wrap) wrap.style.display = pickerTarget ? "none" : "inline-flex";
  const applyBtn = $("cropApplyBtn");
  if (applyBtn) applyBtn.textContent = pickerTarget ? "儲存 PNG 並套用" : "儲存並更新圖片";
}

function openMediaPicker(target) {
  if (!currentItem) { toast("請先選擇專案或文章", true); return; }
  pickerTarget = target;
  _syncCropStandaloneUi();
  setPickerTab("browse");
  $("pickerSearch").value = "";
  renderPickerFolders();
  $("mediaPickerModal").classList.add("open");
}

function openCropForExistingMedia(mediaItem) {
  if (!currentItem || !mediaItem) return;
  pickerTarget = null;
  _syncCropStandaloneUi();
  setPickerTab("crop");
  const fullName = String(mediaItem.name || "");
  const slash = fullName.lastIndexOf("/");
  const sub = slash >= 0 ? fullName.slice(0, slash) : "";
  const base = slash >= 0 ? fullName.slice(slash + 1) : fullName;
  const stem = base.replace(/\.[^.]+$/, "");
  $("cropSubfolder").value = sub;
  $("cropStem").value = stem;
  $("cropAsOri").checked = Boolean(mediaItem.is_ori);
  $("cropConvertWebp").checked = !mediaItem.is_ori;
  if ($("cropSetCover")) $("cropSetCover").checked = false;
  $("cropOutW").value = "";
  $("cropOutH").value = "";
  $("mediaPickerModal").classList.add("open");
  loadCropImageFromSrc(mediaItem.url);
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

/* ---- Center-Anchored Crop Geometry & Precision Controls ---- */
function clampCropRect(r) {
  if (!cropImg || !r) return null;
  const maxW = cropImg.naturalWidth;
  const maxH = cropImg.naturalHeight;
  const w = Math.max(8, Math.min(maxW, Math.round(r.w)));
  const h = Math.max(8, Math.min(maxH, Math.round(r.h)));
  const x = Math.max(0, Math.min(maxW - w, Math.round(r.x)));
  const y = Math.max(0, Math.min(maxH - h, Math.round(r.y)));
  return { x, y, w, h };
}

function getCropCenterOffset(r) {
  if (!cropImg || !r) return { dx: 0, dy: 0 };
  return {
    dx: Math.round((r.x + r.w / 2) - cropImg.naturalWidth / 2),
    dy: Math.round((r.y + r.h / 2) - cropImg.naturalHeight / 2),
  };
}

function syncOutputResizeDim(axis) {
  if (!cropRect || cropRect.w <= 0 || cropRect.h <= 0) return;
  const wEl = $("cropOutW"), hEl = $("cropOutH");
  if (!wEl || !hEl) return;
  const locked = Boolean($("cropLockOutRatio")?.checked);
  if (axis === "w") {
    const ow = Number(wEl.value);
    if (locked && ow > 0) hEl.value = String(Math.max(1, Math.round(ow * (cropRect.h / cropRect.w))));
    else if (!ow && locked) hEl.value = "";
  } else if (axis === "h") {
    const oh = Number(hEl.value);
    if (locked && oh > 0) wEl.value = String(Math.max(1, Math.round(oh * (cropRect.w / cropRect.h))));
    else if (!oh && locked) wEl.value = "";
  }
}

function syncCropInputsFromRect(syncLockedOut = true) {
  if (!cropImg || !cropRect) return;
  const rw = Math.round(cropRect.w);
  const rh = Math.round(cropRect.h);
  const { dx, dy } = getCropCenterOffset(cropRect);
  if ($("cropW")) $("cropW").value = String(rw);
  if ($("cropH")) $("cropH").value = String(rh);
  if ($("cropCx")) $("cropCx").value = String(dx);
  if ($("cropCy")) $("cropCy").value = String(dy);
  if ($("cropOutW")) $("cropOutW").placeholder = String(rw);
  if ($("cropOutH")) $("cropOutH").placeholder = String(rh);
  if (syncLockedOut && $("cropLockOutRatio")?.checked) {
    if (Number($("cropOutW")?.value) > 0) syncOutputResizeDim("w");
    else if (Number($("cropOutH")?.value) > 0) syncOutputResizeDim("h");
  }
  const outW = Number($("cropOutW")?.value) || rw;
  const outH = Number($("cropOutH")?.value) || rh;
  const resizeTag = (outW !== rw || outH !== rh) ? ` → 輸出 ${outW} × ${outH} px` : "";
  $("cropInfoText").textContent = `裁切：${rw} × ${rh} px（中心偏移 ΔX ${dx >= 0 ? "+" : ""}${dx}, ΔY ${dy >= 0 ? "+" : ""}${dy}｜原圖 ${cropImg.naturalWidth} × ${cropImg.naturalHeight}）${resizeTag}`;
}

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

    const lw = Math.max(2, Math.round(cv.width / 260));
    // Subtle image-center crosshair guide
    ctx.save();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.lineWidth = Math.max(1, Math.round(lw * 0.5));
    ctx.setLineDash([lw * 3, lw * 3]);
    ctx.beginPath();
    ctx.moveTo(cv.width / 2, 0); ctx.lineTo(cv.width / 2, cv.height);
    ctx.moveTo(0, cv.height / 2); ctx.lineTo(cv.width, cv.height / 2);
    ctx.stroke();
    ctx.restore();

    // Crop box border + crop center dot
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = lw;
    ctx.strokeRect(cropRect.x, cropRect.y, cropRect.w, cropRect.h);
    ctx.fillStyle = "#38bdf8";
    ctx.beginPath();
    ctx.arc(cropRect.x + cropRect.w / 2, cropRect.y + cropRect.h / 2, Math.max(3, lw * 1.4), 0, Math.PI * 2);
    ctx.fill();

    syncCropInputsFromRect();
  }
}

function applyCropInputs(changedAxis = "") {
  if (!cropImg || !cropRect) return;
  const maxW = cropImg.naturalWidth;
  const maxH = cropImg.naturalHeight;
  let w = Math.max(8, Math.min(maxW, Math.round(Number($("cropW").value) || cropRect.w)));
  let h = Math.max(8, Math.min(maxH, Math.round(Number($("cropH").value) || cropRect.h)));
  const asp = $("cropAspect").value;
  if (asp !== "free") {
    const ratio = Number(asp);
    if (changedAxis === "h") {
      w = Math.max(8, Math.min(maxW, Math.round(h * ratio)));
      h = Math.max(8, Math.min(maxH, Math.round(w / ratio)));
    } else if (changedAxis === "w" || changedAxis === "aspect") {
      h = Math.max(8, Math.min(maxH, Math.round(w / ratio)));
      if (h > maxH) { h = maxH; w = Math.round(h * ratio); }
    }
  }
  const dx = Number($("cropCx").value) || 0;
  const dy = Number($("cropCy").value) || 0;
  const x = maxW / 2 + dx - w / 2;
  const y = maxH / 2 + dy - h / 2;
  cropRect = clampCropRect({ x, y, w, h });
  drawCropCanvas();
}

function alignCropRect(ax, ay) {
  if (!cropImg || !cropRect) return;
  const maxW = cropImg.naturalWidth;
  const maxH = cropImg.naturalHeight;
  const x = ax < 0 ? 0 : (ax > 0 ? maxW - cropRect.w : (maxW - cropRect.w) / 2);
  const y = ay < 0 ? 0 : (ay > 0 ? maxH - cropRect.h : (maxH - cropRect.h) / 2);
  cropRect = clampCropRect({ x, y, w: cropRect.w, h: cropRect.h });
  drawCropCanvas();
}

function loadCropImageFromSrc(srcUrl) {
  const img = new Image();
  img.onload = () => {
    cropImg = img;
    cropRect = { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight };
    $("cropEmptyHint").style.display = "none";
    $("cropApplyBtn").disabled = false;
    drawCropCanvas();
  };
  img.onerror = () => toast("無法載入圖片來源", true);
  img.src = srcUrl;
}

function loadCropFile(file) {
  if (!file) return;
  const stem = file.name.replace(/\.[^.]+$/, "");
  if (!$("cropStem").value.trim()) $("cropStem").value = stem;
  $("cropOutW").value = "";
  $("cropOutH").value = "";
  const fr = new FileReader();
  fr.onload = () => loadCropImageFromSrc(fr.result);
  fr.readAsDataURL(file);
}

$("cropPickFileBtn").addEventListener("click", () => $("cropFileInput").click());
$("cropFileInput").addEventListener("change", (e) => { loadCropFile(e.target.files[0]); e.target.value = ""; });
const cdz = $("cropDropzone");
cdz.addEventListener("dragover", (e) => { e.preventDefault(); cdz.classList.add("dragover"); });
cdz.addEventListener("dragleave", () => cdz.classList.remove("dragover"));
cdz.addEventListener("drop", (e) => { e.preventDefault(); cdz.classList.remove("dragover"); loadCropFile(e.dataTransfer.files[0]); });

function _canvasPointFromEvent(e) {
  const cv = $("cropCanvas");
  const r = cv.getBoundingClientRect();
  const sx = cv.width / (r.width || 1), sy = cv.height / (r.height || 1);
  return {
    x: Math.max(0, Math.min(cv.width, (e.clientX - r.left) * sx)),
    y: Math.max(0, Math.min(cv.height, (e.clientY - r.top) * sy)),
  };
}

function _isPointInsideCrop(pt) {
  if (!cropImg || !cropRect) return false;
  const isFull = cropRect.w >= cropImg.naturalWidth - 2 && cropRect.h >= cropImg.naturalHeight - 2;
  if (isFull) return false;
  return pt.x >= cropRect.x && pt.x <= cropRect.x + cropRect.w && pt.y >= cropRect.y && pt.y <= cropRect.y + cropRect.h;
}

$("cropCanvas").addEventListener("mousemove", (e) => {
  if (!cropImg || cropDragState) return;
  const pt = _canvasPointFromEvent(e);
  $("cropCanvas").style.cursor = _isPointInsideCrop(pt) ? "move" : "crosshair";
});

$("cropCanvas").addEventListener("mousedown", (e) => {
  if (!cropImg) return;
  const pt = _canvasPointFromEvent(e);
  if (_isPointInsideCrop(pt)) {
    cropDragState = { mode: "move", startX: pt.x, startY: pt.y, origX: cropRect.x, origY: cropRect.y };
  } else {
    cropDragState = { mode: "draw", startX: pt.x, startY: pt.y, origX: 0, origY: 0 };
  }
});

window.addEventListener("mousemove", (e) => {
  if (!cropDragState || !cropImg) return;
  const cv = $("cropCanvas");
  const pt = _canvasPointFromEvent(e);
  if (cropDragState.mode === "move") {
    const nx = cropDragState.origX + (pt.x - cropDragState.startX);
    const ny = cropDragState.origY + (pt.y - cropDragState.startY);
    cropRect = clampCropRect({ x: nx, y: ny, w: cropRect.w, h: cropRect.h });
    drawCropCanvas();
    return;
  }
  let x = Math.min(cropDragState.startX, pt.x), y = Math.min(cropDragState.startY, pt.y);
  let w = Math.abs(pt.x - cropDragState.startX), h = Math.abs(pt.y - cropDragState.startY);
  const asp = $("cropAspect").value;
  if (asp !== "free") {
    const ratio = Number(asp);
    if (w / (h || 1) > ratio) h = w / ratio; else w = h * ratio;
    if (x + w > cv.width) { w = cv.width - x; h = w / ratio; }
    if (y + h > cv.height) { h = cv.height - y; w = h * ratio; }
  }
  if (w > 8 && h > 8) { cropRect = clampCropRect({ x, y, w, h }); drawCropCanvas(); }
});

window.addEventListener("mouseup", () => { cropDragState = null; });

// Numeric inputs & 9-grid alignment & aspect lock
["cropW", "cropH", "cropCx", "cropCy"].forEach((id) => {
  const el = $(id);
  if (!el) return;
  el.addEventListener("change", () => applyCropInputs(id === "cropW" ? "w" : (id === "cropH" ? "h" : "pos")));
});
$("cropAspect").addEventListener("change", () => applyCropInputs("aspect"));
if ($("cropAlignGrid")) {
  $("cropAlignGrid").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-crop-align]");
    if (!btn) return;
    const [ax, ay] = btn.dataset.cropAlign.split(",").map(Number);
    alignCropRect(ax, ay);
  });
}

// Output Resize (exact W x H with aspect lock)
$("cropOutW")?.addEventListener("input", () => { syncOutputResizeDim("w"); syncCropInputsFromRect(false); });
$("cropOutH")?.addEventListener("input", () => { syncOutputResizeDim("h"); syncCropInputsFromRect(false); });
$("cropLockOutRatio")?.addEventListener("change", () => { syncCropInputsFromRect(true); });

// Arrow key 1px / Shift+Arrow 10px crop nudge
document.addEventListener("keydown", (e) => {
  if (!$("mediaPickerModal")?.classList.contains("open")) return;
  if ($("pickerCropPane")?.style.display === "none") return;
  if (!cropImg || !cropRect) return;
  const tag = (document.activeElement?.tagName || "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  const step = e.shiftKey ? 10 : 1;
  let dx = 0, dy = 0;
  if (e.key === "ArrowLeft") dx = -step;
  else if (e.key === "ArrowRight") dx = step;
  else if (e.key === "ArrowUp") dy = -step;
  else if (e.key === "ArrowDown") dy = step;
  else return;
  e.preventDefault();
  cropRect = clampCropRect({ x: cropRect.x + dx, y: cropRect.y + dy, w: cropRect.w, h: cropRect.h });
  drawCropCanvas();
});

$("cropResetBtn").addEventListener("click", () => {
  if (!cropImg) return;
  cropRect = { x: 0, y: 0, w: cropImg.naturalWidth, h: cropImg.naturalHeight };
  $("cropOutW").value = "";
  $("cropOutH").value = "";
  drawCropCanvas();
});

$("cropApplyBtn").addEventListener("click", async () => {
  if (!cropImg || !cropRect || !currentItem) return;
  const stem = $("cropStem").value.trim();
  if (!stem) { toast("請輸入自訂檔名", true); return; }
  const outCv = document.createElement("canvas");
  const cw = Math.max(1, Math.round(cropRect.w));
  const ch = Math.max(1, Math.round(cropRect.h));
  const reqW = Math.round(Number($("cropOutW")?.value) || 0);
  const reqH = Math.round(Number($("cropOutH")?.value) || 0);
  let tw = cw, th = ch;
  if (reqW > 0 && reqH > 0) {
    tw = reqW; th = reqH;
  } else if (reqW > 0) {
    tw = reqW; th = Math.max(1, Math.round(ch * (reqW / cw)));
  } else if (reqH > 0) {
    th = reqH; tw = Math.max(1, Math.round(cw * (reqH / ch)));
  }
  outCv.width = tw; outCv.height = th;
  const octx = outCv.getContext("2d");
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = "high";
  octx.drawImage(cropImg, cropRect.x, cropRect.y, cropRect.w, cropRect.h, 0, 0, tw, th);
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
    if (mdEditorMode === "blocks") renderVisualBlocks();
    pushPreview(-1, "已更新圖片");
    toast(res.converted ? `已儲存 ${res.png_rel}（${tw}×${th}）並轉檔為 ${res.webp_rel}` : `已儲存 ${res.png_rel}（${tw}×${th}）`);
    if (pickerTarget) {
      if (!res.is_ori) applyPickedMediaPath(res.webp_rel);
      else $("mediaPickerModal").classList.remove("open");
    } else {
      if (!res.is_ori && $("cropSetCover")?.checked) {
        draftDetail.cover = res.webp_rel.replace(/^\.\//, "");
        $("f_cover").value = draftDetail.cover;
        renderMediaGrid();
        markChanged(-1, "已更新圖片並設為封面");
      }
      $("mediaPickerModal").classList.remove("open");
    }
  } catch (err) {
    toast(err.message, true);
  } finally {
    $("cropApplyBtn").disabled = false;
  }
});

/* ---- Bootstrap ---- */
if (typeof window.azuHydrateSvgs === "function") window.azuHydrateSvgs();
renderPalette();
fetchBlocksSchema();
fetchTree();
