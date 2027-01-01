/* ============================================================
   Content Studio — Pure Tree Ordering & Folder Slug Helpers
   ============================================================ */
function sortByLiveOrder(
  items,
  {
    includePinned = true,
    desc = false,
    byGroup = false,
    getOrder = (n) => (typeof getEffectiveNodeOrder === "function" ? getEffectiveNodeOrder(n) : 999),
    getTieKey = (n) => n.folder || n.rel_path,
  } = {}
) {
  return [...(items || [])].sort((a, b) => {
    if (byGroup) {
      const ga = a._group_rank ?? 9999;
      const gb = b._group_rank ?? 9999;
      if (ga !== gb) return ga - gb;
    }
    if (includePinned) {
      const pa = a.pinned ? 0 : 1;
      const pb = b.pinned ? 0 : 1;
      if (pa !== pb) return pa - pb;
    }
    const oa = getOrder(a);
    const ob = getOrder(b);
    const cmp = desc ? (ob - oa) : (oa - ob);
    if (cmp !== 0) return cmp;
    return String(getTieKey(a) || "").localeCompare(String(getTieKey(b) || ""));
  });
}

function getStagedOpParentRel(op) {
  if (!op) return "";
  return op.parent_rel !== undefined ? op.parent_rel : ((op.payload && op.payload.parent_rel) || "");
}

function _cleanMidpointFloat(n) {
  const r = Math.round(Number(n) * 10000) / 10000;
  return Object.is(r, -0) ? 0 : r;
}

function slugifyTitleForFolder(title, kind = "article") {
  const ascii = String(title || "")
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase()
    .slice(0, 36);
  if (ascii) return ascii;
  const prefix = kind === "category" ? "cat" : (kind === "project" ? "proj" : "art");
  return prefix;
}
