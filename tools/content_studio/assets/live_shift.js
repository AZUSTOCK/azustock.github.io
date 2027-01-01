/* ============================================================
   Content Studio — Shared Full-Row Live-Shift Engine
   Used by sidebar tree, visual blocks, and gallery rows.
   ============================================================ */
window.csLiveShift = {
  create(container, items, fromIdx, opts = {}) {
    if (!container || !Array.isArray(items) || fromIdx < 0 || items.length < 2) return null;
    const cRect = container.getBoundingClientRect();
    const scrollOffset = opts.useScrollTop ? container.scrollTop : 0;
    const measured = items.map((item) => {
      const r = item.el.getBoundingClientRect();
      return { ...item, relTop: r.top - cRect.top + scrollOffset, height: r.height };
    });
    let gap = opts.defaultGap ?? 6;
    const sIdx = fromIdx + 1 < measured.length ? fromIdx : fromIdx - 1;
    const a = measured[Math.min(sIdx, sIdx + 1)];
    const b = measured[Math.max(sIdx, sIdx + 1)];
    const rawGap = b.relTop - (a.relTop + a.height);
    if (Number.isFinite(rawGap) && rawGap >= 0 && rawGap <= 36) gap = rawGap;

    const shiftClass = opts.shiftClass || "vb-shifting";
    const slotClass = opts.slotClass || "vb-source-slot";
    const previewAttr = opts.previewAttr || "data-vb-drop-preview";
    const inBucketClass = opts.inBucketClass || "";
    const pausedClass = opts.pausedClass || "";
    const activeContainerClass = opts.activeContainerClass || "";

    if (activeContainerClass) container.classList.add(activeContainerClass);
    measured.forEach((it, idx) => {
      const targetSlotEl = it.slotEl || it.el;
      it.el.classList.add(shiftClass);
      if (inBucketClass) targetSlotEl.classList.add(inBucketClass);
      if (idx === fromIdx) {
        targetSlotEl.classList.add(slotClass);
        if (opts.initialPreview) targetSlotEl.setAttribute(previewAttr, opts.initialPreview);
      }
    });
    return {
      container,
      items: measured,
      fromIdx,
      targetIdx: fromIdx,
      gap,
      slotStep: measured[fromIdx].height + gap,
      useScrollTop: Boolean(opts.useScrollTop),
      shiftClass,
      slotClass,
      previewAttr,
      inBucketClass,
      pausedClass,
      activeContainerClass,
      active: true,
    };
  },
  update(s, pointerY, formatPreview) {
    if (!s || !s.container || !s.items.length) return;
    const cRect = s.container.getBoundingClientRect();
    const relY = pointerY - cRect.top + (s.useScrollTop ? s.container.scrollTop : 0);
    const items = s.items;
    const fromIdx = s.fromIdx;
    let targetIdx = fromIdx;
    if (relY < items[fromIdx].relTop) {
      for (let i = fromIdx - 1; i >= 0; i--) {
        if (relY < items[i].relTop + items[i].height / 2) targetIdx = i;
        else break;
      }
    } else if (relY > items[fromIdx].relTop + items[fromIdx].height) {
      for (let i = fromIdx + 1; i < items.length; i++) {
        if (relY > items[i].relTop + items[i].height / 2) targetIdx = i;
        else break;
      }
    }
    s.targetIdx = targetIdx;
    s.active = true;
    const gap = s.gap;
    const slotStep = s.slotStep;
    let srcShift = 0;
    if (targetIdx > fromIdx) {
      for (let i = fromIdx + 1; i <= targetIdx; i++) srcShift += items[i].height + gap;
    } else if (targetIdx < fromIdx) {
      for (let i = targetIdx; i < fromIdx; i++) srcShift -= items[i].height + gap;
    }
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (i === fromIdx) {
        const slotEl = it.slotEl || it.el;
        if (s.pausedClass) slotEl.classList.remove(s.pausedClass);
        slotEl.classList.add(s.slotClass);
        it.el.style.transform = srcShift ? `translateY(${srcShift}px)` : "";
        if (typeof formatPreview === "function") {
          slotEl.setAttribute(s.previewAttr, formatPreview(targetIdx, fromIdx, items[targetIdx]));
        }
      } else if (targetIdx > fromIdx && i > fromIdx && i <= targetIdx) {
        it.el.style.transform = `translateY(${-slotStep}px)`;
      } else if (targetIdx < fromIdx && i >= targetIdx && i < fromIdx) {
        it.el.style.transform = `translateY(${slotStep}px)`;
      } else {
        it.el.style.transform = "";
      }
    }
  },
  pause(s) {
    if (!s || !s.active) return;
    s.active = false;
    s.targetIdx = s.fromIdx;
    s.items.forEach((it, idx) => {
      it.el.style.transform = "";
      if (idx === s.fromIdx) {
        const slotEl = it.slotEl || it.el;
        slotEl.classList.remove(s.slotClass);
        slotEl.removeAttribute(s.previewAttr);
        if (s.pausedClass) slotEl.classList.add(s.pausedClass);
      }
    });
  },
  clear(s) {
    if (!s) return;
    if (s.activeContainerClass && s.container) s.container.classList.remove(s.activeContainerClass);
    s.items.forEach((it) => {
      const slotEl = it.slotEl || it.el;
      it.el.classList.remove(s.shiftClass);
      it.el.style.transform = "";
      slotEl.classList.remove(s.slotClass);
      if (s.inBucketClass) slotEl.classList.remove(s.inBucketClass);
      if (s.pausedClass) slotEl.classList.remove(s.pausedClass);
      slotEl.removeAttribute(s.previewAttr);
    });
    s.active = false;
  },
};
