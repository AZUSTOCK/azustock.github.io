// Verify getReadingMeterInfo and ReadingProgress extracted directly from main.js.
'use strict';

const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const code = fs.readFileSync('main.js', 'utf8');
const START = '// ✨ 文章閱讀時間格式化與續讀進度儲存 (Reading Progress)';
const END = '// END READING PROGRESS HELPERS';
const startIdx = code.indexOf(START);
const endIdx = code.indexOf(END, startIdx);
assert(startIdx >= 0 && endIdx > startIdx, 'Missing ReadingProgress block in main.js');
const snippet = code.slice(startIdx, endIdx);

function makeStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { map.set(k, String(v)); },
        removeItem(k) { map.delete(k); },
        keys() { return [...map.keys()]; },
    };
}

function boot(storage = makeStorage(), extraWindow = {}) {
    const win = Object.assign({}, extraWindow);
    const ctx = vm.createContext({
        window: win,
        localStorage: storage,
        Number,
        Math,
        Date,
        JSON,
        Array,
        String,
        Boolean,
        Object,
    });
    vm.runInContext(snippet, ctx);
    return { win, storage };
}

// 1. getReadingMeterInfo (5 tiers: LV1..LV5)
{
    const { win } = boot();
    assert.equal(win.getReadingMeterInfo(null), null);
    assert.equal(win.getReadingMeterInfo({}), null);
    assert.equal(win.getReadingMeterInfo({ word_count: 0 }), null);
    assert.equal(win.getReadingMeterInfo({ word_count: -5 }), null);
    const info = (wc) => ({ ...win.getReadingMeterInfo({ word_count: wc }) });
    assert.deepEqual(info(15), { strokes: 0, label: 'LV1' });
    assert.deepEqual(info(29), { strokes: 0, label: 'LV1' });
    assert.deepEqual(info(30), { strokes: 1, label: 'LV2' });
    assert.deepEqual(info(99), { strokes: 1, label: 'LV2' });
    assert.deepEqual(info(100), { strokes: 3, label: 'LV3' });
    assert.deepEqual(info(999), { strokes: 3, label: 'LV3' });
    assert.deepEqual(info(1000), { strokes: 5, label: 'LV4' });
    assert.deepEqual(info(1999), { strokes: 5, label: 'LV4' });
    assert.deepEqual(info(2000), { strokes: 6, label: 'LV5' });
}

// 2. Eligibility checks (hidden, lock_mode, required_key, pending sensitive)
{
    const { win } = boot(makeStorage(), {
        getPendingSensitiveWarning(flag) {
            return flag === 'UNCONFIRMED' ? { type: 'INSIDE' } : null;
        },
        getMainAgreementScope() { return ''; },
    });
    const rp = win.ReadingProgress;
    const pub = { id: 'p1', title: 'P1' };
    const art = { id: 'a1', title: 'A1' };

    assert.equal(rp.isEligible(pub, art), true);
    assert.equal(rp.isEligible({ id: 'p', is_hidden: true }, art), false);
    assert.equal(rp.isEligible({ id: 'p', lock_mode: 'hidden' }, art), false);
    assert.equal(rp.isEligible({ id: 'p', required_key: 'kimeta' }, art), false);
    assert.equal(rp.isEligible(pub, { id: 'a', is_hidden: true }), false);
    assert.equal(rp.isEligible(pub, { id: 'a', required_key: 'K1' }), false);

    // Sensitive pending -> excluded; confirmed -> allowed
    assert.equal(rp.isEligible(pub, { id: 'a', is_sensitive: 'UNCONFIRMED' }), false);
    assert.equal(rp.isEligible(pub, { id: 'a', is_sensitive: 'UNCONFIRMED' }, { sensitiveConfirmed: false }), false);
    assert.equal(rp.isEligible(pub, { id: 'a', is_sensitive: 'CONFIRMED' }, { sensitiveConfirmed: true }), true);
    assert.equal(rp.isEligible(pub, { id: 'a', is_sensitive: 'UNCONFIRMED' }, { sensitiveConfirmed: true }), true);
}

// 3. Save, thresholds, completion removal, LRU cap=10, isolation from SysStorage keys
{
    const storage = makeStorage({ sys_unlocked_keys: '["K1"]' });
    const { win } = boot(storage);
    const rp = win.ReadingProgress;

    // Short article ignored (< 400px scrollable)
    assert.equal(rp.save({ projectId: 'p', articleId: 'short', title: 'S', projectTitle: 'P', scrollTop: 150, maxScroll: 300 }), 'ignored');
    assert.equal(rp.get('p', 'short'), null);

    // Normal save
    assert.equal(rp.save({ projectId: 'p', articleId: 'a1', title: 'A1', projectTitle: 'P', scrollTop: 620, maxScroll: 1000, updatedAt: 1000 }), 'saved');
    const rec = rp.get('p', 'a1');
    assert.equal(rec.scrollRatio, 0.62);
    assert.equal(rec.scrollTop, 620);

    // Near bottom (>= 0.90) clears completed entry
    assert.equal(rp.save({ projectId: 'p', articleId: 'a1', title: 'A1', projectTitle: 'P', scrollTop: 910, maxScroll: 1000 }), 'completed');
    assert.equal(rp.get('p', 'a1'), null);

    // Vertical wrapper progress save & completion
    assert.equal(rp.save({ projectId: 'p', articleId: 'v1', title: 'V1', projectTitle: 'P', scrollTop: 220, maxScroll: 500, pageScrollTop: 120, verticalIndex: 0 }), 'saved');
    const vrec = rp.get('p', 'v1');
    assert.equal(vrec.verticalIndex, 0);
    assert.equal(vrec.scrollRatio, 0.44);
    assert.equal(vrec.scrollTop, 120);
    assert.equal(rp.save({ projectId: 'p', articleId: 'v1', title: 'V1', projectTitle: 'P', scrollTop: 460, maxScroll: 500, pageScrollTop: 120, verticalIndex: 0 }), 'completed');
    assert.equal(rp.get('p', 'v1'), null);

    // Save then return near top (< 0.15) clears entry
    rp.save({ projectId: 'p', articleId: 'a2', title: 'A2', projectTitle: 'P', scrollTop: 400, maxScroll: 1000 });
    assert.equal(rp.save({ projectId: 'p', articleId: 'a2', title: 'A2', projectTitle: 'P', scrollTop: 100, maxScroll: 1000 }), 'cleared');
    assert.equal(rp.get('p', 'a2'), null);

    // LRU cap of 10
    for (let i = 1; i <= 12; i++) {
        rp.save({ projectId: 'p', articleId: `art_${i}`, title: `T${i}`, projectTitle: 'P', scrollTop: 500, maxScroll: 1000, updatedAt: i });
    }
    const items = rp.list();
    assert.equal(items.length, 10);
    assert.equal(items[0].articleId, 'art_12');
    assert.equal(items[9].articleId, 'art_3');
    assert.equal(rp.get('p', 'art_1'), null);

    // Updating existing moves it to front without duplicating
    rp.save({ projectId: 'p', articleId: 'art_5', title: 'T5', projectTitle: 'P', scrollTop: 750, maxScroll: 1000, updatedAt: 99 });
    assert.equal(rp.list().length, 10);
    assert.equal(rp.list()[0].articleId, 'art_5');
    assert.equal(rp.list()[0].scrollRatio, 0.75);

    // Isolated storage key; untouched SysStorage key
    assert.deepEqual(storage.keys().sort(), ['azu_reading_progress_v1', 'sys_unlocked_keys']);
    assert.equal(storage.getItem('sys_unlocked_keys'), '["K1"]');
}

// 4. Corrupt JSON and throwing localStorage resilience
{
    const corrupt = makeStorage({ azu_reading_progress_v1: '{broken-json' });
    const { win } = boot(corrupt);
    assert.equal(win.ReadingProgress.list().length, 0);

    const throwing = {
        getItem() { throw new Error('denied'); },
        setItem() { throw new Error('quota'); },
    };
    const { win: win2 } = boot(throwing);
    assert.equal(win2.ReadingProgress.list().length, 0);
    assert.equal(win2.ReadingProgress.save({ projectId: 'p', articleId: 'a', title: 'A', projectTitle: 'P', scrollTop: 500, maxScroll: 1000 }), 'saved');
}

console.log('ReadingProgress formatting, eligibility, LRU cap, threshold and storage isolation passed.');
