/* ============================================================
   Content Studio — Staged Media Store Module
   Manages pending image uploads (Blob URLs) & staged deletes.
   ============================================================ */
/* ---- Staged Media Store (Uploads & Deletes committed on Save) ---- */
const stagedMedia = new Map(); // relPath -> { uploads: Map<filename, { filename, data_b64, as_ori, blobUrl }>, deletes: Set<filename> }

function getStagedMediaBucket(relPath, create = false) {
  if (!relPath) return null;
  let b = stagedMedia.get(relPath);
  if (!b && create) {
    b = { uploads: new Map(), deletes: new Set() };
    stagedMedia.set(relPath, b);
  }
  return b || null;
}

function cleanupEmptyStagedMediaBucket(relPath) {
  const b = stagedMedia.get(relPath);
  if (b && b.uploads.size === 0 && b.deletes.size === 0) stagedMedia.delete(relPath);
}

function clearStagedMediaFor(relPath) {
  const b = stagedMedia.get(relPath);
  if (!b) return;
  for (const item of b.uploads.values()) {
    if (item && item.blobUrl) {
      try { URL.revokeObjectURL(item.blobUrl); } catch {}
    }
  }
  stagedMedia.delete(relPath);
}

function hasStagedMediaFor(relPath) {
  const b = stagedMedia.get(relPath);
  return Boolean(b && (b.uploads.size > 0 || b.deletes.size > 0));
}

function countStagedMediaEntries() {
  let n = 0;
  for (const [relPath, b] of stagedMedia.entries()) {
    if (b.uploads.size === 0 && b.deletes.size === 0) continue;
    if (stagedOps.has(relPath)) continue; // counted as part of staged create/duplicate op
    n++;
  }
  return n;
}

function getEffectiveMediaList(item) {
  if (!item) return [];
  const base = Array.isArray(item.media) ? item.media : [];
  const b = stagedMedia.get(item.rel_path);
  if (!b) return base;
  const list = base.map((m) => (b.deletes.has(m.name) ? { ...m, _stagedDelete: true } : m));
  for (const up of b.uploads.values()) {
    const idx = list.findIndex((m) => m.name === up.filename);
    const entry = {
      name: up.filename,
      webp_name: up.filename,
      url: up.blobUrl,
      is_ori: Boolean(up.as_ori),
      pending_webp: false,
      _stagedUpload: true,
    };
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);
  }
  return list;
}

async function flushStagedMediaBucket(bucketKey, targetRelPath) {
  const b = stagedMedia.get(bucketKey);
  if (!b || (b.uploads.size === 0 && b.deletes.size === 0)) return null;
  let lastData = null;
  for (const up of b.uploads.values()) {
    lastData = await apiPost("/api/media/upload", {
      rel_path: targetRelPath,
      filename: up.filename,
      data_b64: up.data_b64,
      as_ori: Boolean(up.as_ori),
    });
  }
  for (const fname of b.deletes.values()) {
    lastData = await apiPost("/api/media/delete", {
      rel_path: targetRelPath,
      filename: fname,
    });
  }
  clearStagedMediaFor(bucketKey);
  return lastData;
}
