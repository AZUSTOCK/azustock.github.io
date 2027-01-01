/* ============================================================
   Content Studio — Central State Registry & Lifecycle Facade
   Provides an explicit window.CSState contract for cross-module
   reads/writes without relying on implicit global ordering.
   ============================================================ */
window.CSState = (() => {
  const _bindings = {};
  return {
    register(name, getter, setter) {
      Object.defineProperty(this, name, {
        configurable: true,
        enumerable: true,
        get: getter,
        set: setter || (() => {}),
      });
      _bindings[name] = true;
    },
    hasUnsavedChanges() {
      const dirty = Boolean(this.isDirty);
      const drafts = this.stagedDrafts ? this.stagedDrafts.size : 0;
      const ops = this.stagedOps ? this.stagedOps.size : 0;
      const media = this.stagedMedia ? this.stagedMedia.size : 0;
      return dirty || drafts > 0 || ops > 0 || media > 0;
    },
    listBindings() {
      return Object.keys(_bindings);
    },
  };
})();
