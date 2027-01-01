/**
 * Unit tests for Content Studio pure frontend modules (zero npm dependencies).
 * Run from content_studio/ directory:
 *   node --test tests/test_frontend_logic.mjs
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.resolve(__dirname, "../assets");

function loadScript(filename, sandbox = {}) {
  const code = fs.readFileSync(path.join(assetsDir, filename), "utf-8");
  const ctx = vm.createContext({ window: {}, ...sandbox });
  ctx.window = ctx.window || {};
  vm.runInContext(code, ctx, { filename });
  return ctx;
}

test("tree_ordering.js: sortByLiveOrder asc/desc/pinned/group & midpoint/slug", () => {
  const ctx = loadScript("tree_ordering.js");
  const items = [
    { folder: "03_c", order: 3, pinned: false },
    { folder: "01_a", order: 1, pinned: false },
    { folder: "02_b", order: 2, pinned: true },
  ];
  const asc = ctx.sortByLiveOrder(items, { includePinned: true, desc: false, getOrder: (n) => n.order });
  assert.deepEqual(Array.from(asc.map((x) => x.folder)), ["02_b", "01_a", "03_c"]);

  const desc = ctx.sortByLiveOrder(items, { includePinned: false, desc: true, getOrder: (n) => n.order });
  assert.deepEqual(Array.from(desc.map((x) => x.folder)), ["03_c", "02_b", "01_a"]);

  assert.equal(ctx._cleanMidpointFloat(1.5000000001), 1.5);
  assert.equal(ctx._cleanMidpointFloat(-0), 0);
  assert.equal(ctx.slugifyTitleForFolder("Hello World!", "article"), "hello_world");
  assert.equal(ctx.slugifyTitleForFolder("純中文標題", "article"), "art");
  assert.equal(ctx.getStagedOpParentRel({ payload: { parent_rel: "projects/writing" } }), "projects/writing");
});

test("live_shift.js: downward & upward midpoint drag shift without premature jump", () => {
  const ctx = loadScript("live_shift.js");
  const csLiveShift = ctx.window.csLiveShift;

  const makeEl = (top, height) => ({
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      has(c) { return this._s.has(c); },
    },
    style: { transform: "" },
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; },
    getBoundingClientRect: () => ({ top, height }),
  });

  const container = makeEl(100, 300);
  container.scrollTop = 0;
  // 3 items at relTop 0..40, 46..86, 92..132 (height 40, gap 6)
  const items = [
    { id: "a", el: makeEl(100, 40) },
    { id: "b", el: makeEl(146, 40) },
    { id: "c", el: makeEl(192, 40) },
  ];
  const s = csLiveShift.create(container, items, 0, { shiftClass: "s", slotClass: "slot" });
  assert.equal(s.gap, 6);
  assert.equal(s.targetIdx, 0);

  // Pointer still inside item 0 (relY = 30) -> must NOT jump early
  csLiveShift.update(s, 130);
  assert.equal(s.targetIdx, 0);

  // Pointer past midpoint of item 1 (relY = 70 > 46+20) -> shifts to index 1
  csLiveShift.update(s, 170);
  assert.equal(s.targetIdx, 1);
  assert.equal(items[1].el.style.transform, "translateY(-46px)");
  assert.equal(items[0].el.style.transform, "translateY(46px)");

  // Pause & clear reset transforms cleanly
  csLiveShift.pause(s);
  assert.equal(s.active, false);
  assert.equal(items[1].el.style.transform, "");
  csLiveShift.clear(s);
  assert.equal(items[0].el.classList.has("s"), false);
});

test("studio_state.js: hasUnsavedChanges reflects registered state accurately", () => {
  const ctx = loadScript("studio_state.js");
  const st = ctx.window.CSState;
  let dirty = false;
  const drafts = new Map();
  const ops = new Map();
  const media = new Map();
  st.register("isDirty", () => dirty, (v) => { dirty = v; });
  st.register("stagedDrafts", () => drafts);
  st.register("stagedOps", () => ops);
  st.register("stagedMedia", () => media);

  assert.equal(st.hasUnsavedChanges(), false);
  media.set("p/a", { uploads: new Map(), deletes: new Set(["x.png"]) });
  assert.equal(st.hasUnsavedChanges(), true);
  media.clear();
  assert.equal(st.hasUnsavedChanges(), false);
});
