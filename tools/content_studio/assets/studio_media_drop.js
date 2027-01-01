/* ============================================================
   Content Studio — Clipboard Image Paste & External File Drop
   Supports Ctrl+V image paste and desktop image drag-and-drop
   into visual blocks, gallery cards, and raw Markdown editor.
   ============================================================ */
(() => {
  const IMG_EXT_RE = /\.(?:png|jpe?g|webp|gif|svg|avif|bmp)$/i;

  function _isImageFile(file) {
    if (!file) return false;
    if (file.type && file.type.toLowerCase().startsWith("image/")) return true;
    return IMG_EXT_RE.test(String(file.name || ""));
  }

  function _stampPasteFilename(file, idx = 0) {
    const rawName = String(file.name || "").trim();
    const isGeneric = !rawName || /^(?:image|blob|clipboard)(?:\.\w+)?$/i.test(rawName);
    if (!isGeneric) return file;
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const ts = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const mime = String(file.type || "").toLowerCase();
    let ext = "png";
    if (mime.includes("jpeg") || mime.includes("jpg")) ext = "jpg";
    else if (mime.includes("webp")) ext = "webp";
    else if (mime.includes("gif")) ext = "gif";
    else if (mime.includes("svg")) ext = "svg";
    const suffix = idx > 0 ? `_${idx + 1}` : "";
    try {
      return new File([file], `paste_${ts}${suffix}.${ext}`, { type: file.type || `image/${ext}` });
    } catch {
      return file;
    }
  }

  function _extractClipboardImages(dt) {
    if (!dt) return [];
    const out = [];
    if (dt.items && dt.items.length) {
      let idx = 0;
      for (const item of Array.from(dt.items)) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (_isImageFile(f)) out.push(_stampPasteFilename(f, idx++));
        }
      }
    } else if (dt.files && dt.files.length) {
      Array.from(dt.files).forEach((f, idx) => {
        if (_isImageFile(f)) out.push(_stampPasteFilename(f, idx));
      });
    }
    return out;
  }

  function _canUploadIntoCurrent() {
    if (typeof currentItem === "undefined" || !currentItem) {
      if (typeof toast === "function") toast("請先選取一篇文章或專案再插入圖片", true);
      return false;
    }
    return typeof uploadMediaFiles === "function";
  }

  function _insertTextAtCaret(ta, snippet) {
    const start = typeof ta.selectionStart === "number" ? ta.selectionStart : ta.value.length;
    const end = typeof ta.selectionEnd === "number" ? ta.selectionEnd : start;
    ta.value = ta.value.slice(0, start) + snippet + ta.value.slice(end);
    const nextPos = start + snippet.length;
    try {
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(nextPos, nextPos);
    } catch {}
  }

  function _toMdImages(uploaded) {
    return uploaded.map((fn) => `![](./${fn})`).join("\n");
  }

  function _toGalleryItems(uploaded) {
    return uploaded.map((fn) => ({ src: `./${fn}`, alt: "", caption: "" }));
  }

  function _refreshAfterMediaInsert({ blockIdx = -1, msg = "", reRender = true } = {}) {
    if (typeof renderMediaGrid === "function") renderMediaGrid();
    if (typeof renderTree === "function") renderTree();
    if (blockIdx >= 0 && typeof syncFromVisualBlocks === "function") {
      syncFromVisualBlocks(blockIdx, msg, reRender);
    }
  }

  function _insertUploadedIntoRaw(rawTa, uploaded) {
    if (typeof commitHistory === "function") commitHistory();
    _insertTextAtCaret(rawTa, _toMdImages(uploaded));
    rawTa.dispatchEvent(new Event("input", { bubbles: true }));
    _refreshAfterMediaInsert();
  }

  // ---- 1. Clipboard Paste (Ctrl+V) for text blocks, gallery cards & raw editor ----
  document.addEventListener("paste", async (e) => {
    const target = e.target;
    if (!target || !(target instanceof HTMLElement)) return;
    const isRaw = target.id === "f_md";
    const vbTa = target.closest && target.closest("#visualBlocksMount textarea[data-vb-k='text']");
    const galCard = !vbTa && target.closest && target.closest("#visualBlocksMount [data-block-card]");
    const galIdx = galCard ? Number(galCard.dataset.blockCard) : -1;
    const isGalleryFocus = galIdx >= 0 && typeof parsedBlocks !== "undefined" && parsedBlocks[galIdx]?.type === "gallery";

    if (!isRaw && !vbTa && !isGalleryFocus) return;
    const imgFiles = _extractClipboardImages(e.clipboardData);
    if (!imgFiles.length) return;

    e.preventDefault();
    if (!_canUploadIntoCurrent()) return;

    const uploaded = await uploadMediaFiles(imgFiles, "已貼上並上傳圖片：");
    if (!uploaded.length) return;

    if (isRaw) {
      _insertUploadedIntoRaw(target, uploaded);
      return;
    }
    if (vbTa) {
      const idx = Number(vbTa.dataset.vbI);
      if (Number.isNaN(idx) || !parsedBlocks[idx]) return;
      if (typeof commitHistory === "function") commitHistory();
      _insertTextAtCaret(vbTa, _toMdImages(uploaded));
      parsedBlocks[idx].text = vbTa.value;
      if (typeof syncVisualTextSyntax === "function") syncVisualTextSyntax(vbTa);
      _refreshAfterMediaInsert({ blockIdx: idx, msg: `已貼上圖片至文字區塊 #${idx + 1}`, reRender: false });
      return;
    }
    if (isGalleryFocus) {
      parsedBlocks[galIdx].items.push(..._toGalleryItems(uploaded));
      _refreshAfterMediaInsert({ blockIdx: galIdx, msg: `已貼上 ${uploaded.length} 張圖片至圖庫 #${galIdx + 1}`, reRender: true });
    }
  });

  // ---- 2. External Image File Drag & Drop onto Visual Blocks & Raw Editor ----
  function _hasExternalFiles(e) {
    const dt = e.dataTransfer;
    return Boolean(dt && dt.types && Array.from(dt.types).includes("Files"));
  }

  let _activeDropEl = null;
  function _setDropHighlight(el) {
    if (_activeDropEl === el) return;
    if (_activeDropEl) _activeDropEl.classList.remove("vb-ext-drop-active");
    _activeDropEl = el;
    if (_activeDropEl) _activeDropEl.classList.add("vb-ext-drop-active");
  }

  function _wireExternalDrop() {
    const vbMount = document.getElementById("visualBlocksMount");
    const rawTa = document.getElementById("f_md");

    if (vbMount) {
      vbMount.addEventListener("dragover", (e) => {
        if (!_hasExternalFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        const card = e.target && e.target.closest ? e.target.closest("[data-block-card]") : null;
        _setDropHighlight(card || vbMount);
      });
      vbMount.addEventListener("dragleave", (e) => {
        if (!vbMount.contains(e.relatedTarget)) _setDropHighlight(null);
      });
      vbMount.addEventListener("drop", async (e) => {
        if (!_hasExternalFiles(e)) return;
        e.preventDefault();
        const card = e.target && e.target.closest ? e.target.closest("[data-block-card]") : null;
        _setDropHighlight(null);
        const files = Array.from(e.dataTransfer.files || []).filter(_isImageFile);
        if (!files.length || !_canUploadIntoCurrent()) return;

        const uploaded = await uploadMediaFiles(files, "已拖放上傳圖片：");
        if (!uploaded.length) return;

        const cardIdx = card ? Number(card.dataset.blockCard) : -1;
        const targetBlk = cardIdx >= 0 && typeof parsedBlocks !== "undefined" ? parsedBlocks[cardIdx] : null;

        if (targetBlk && targetBlk.type === "gallery") {
          targetBlk.items.push(..._toGalleryItems(uploaded));
          _refreshAfterMediaInsert({ blockIdx: cardIdx, msg: `已拖放加入 ${uploaded.length} 張圖片至圖庫 #${cardIdx + 1}`, reRender: true });
          return;
        }
        if (targetBlk && (targetBlk.type === "figure" || targetBlk.type === "image")) {
          targetBlk.src = `./${uploaded[0]}`;
          if (uploaded.length > 1) {
            const extra = uploaded.slice(1).map((fn) => ({ type: "figure", cls: "", src: `./${fn}`, alt: "", caption: "" }));
            parsedBlocks.splice(cardIdx + 1, 0, ...extra);
          }
          _refreshAfterMediaInsert({ blockIdx: cardIdx, msg: `已更新並加入 ${uploaded.length} 張圖片`, reRender: true });
          return;
        }

        const insertAt = cardIdx >= 0 ? cardIdx + 1 : parsedBlocks.length;
        const newBlock = uploaded.length === 1
          ? { type: "figure", cls: "", src: `./${uploaded[0]}`, alt: "", caption: "" }
          : { type: "gallery", width: "200px", rows: "1", ratio: "1/1", items: _toGalleryItems(uploaded) };
        parsedBlocks.splice(insertAt, 0, newBlock);
        _refreshAfterMediaInsert({
          blockIdx: insertAt,
          msg: uploaded.length === 1 ? `已拖放建立圖片積木 #${insertAt + 1}` : `已拖放建立圖庫積木（${uploaded.length} 張）`,
          reRender: true,
        });
      });
    }

    if (rawTa) {
      rawTa.addEventListener("dragover", (e) => {
        if (!_hasExternalFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        _setDropHighlight(rawTa);
      });
      rawTa.addEventListener("dragleave", () => _setDropHighlight(null));
      rawTa.addEventListener("drop", async (e) => {
        if (!_hasExternalFiles(e)) return;
        e.preventDefault();
        _setDropHighlight(null);
        const files = Array.from(e.dataTransfer.files || []).filter(_isImageFile);
        if (!files.length || !_canUploadIntoCurrent()) return;

        const uploaded = await uploadMediaFiles(files, "已拖放上傳圖片：");
        if (!uploaded.length) return;
        _insertUploadedIntoRaw(rawTa, uploaded);
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", _wireExternalDrop);
  } else {
    _wireExternalDrop();
  }
})();
