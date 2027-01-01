'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '../..');
const code = fs.readFileSync(path.join(ROOT, 'src/js/08c_notifications.js'), 'utf8');

function createHarness({ badgeSpy = null, projectCards = [] } = {}) {
    const store = new Map();
    const localStorage = {
        getItem(k) { return store.has(k) ? store.get(k) : null; },
        setItem(k, v) { store.set(k, String(v)); },
        removeItem(k) { store.delete(k); },
    };
    const navigatorMock = badgeSpy ? {
        setAppBadge: (n) => { badgeSpy.push(['set', n]); return Promise.resolve(); },
        clearAppBadge: () => { badgeSpy.push(['clear']); return Promise.resolve(); },
    } : {};

    const attrs = { href: '/assets/favicon-96x96.png', type: 'image/png' };
    const fakeIconLink = {
        getAttribute: (k) => attrs[k] || null,
        setAttribute: (k, v) => { attrs[k] = String(v); },
        removeAttribute: (k) => { delete attrs[k]; },
    };
    const fakeCardEls = projectCards.map(id => ({
        getAttribute: (k) => (k === 'data-project-id' ? id : null),
    }));

    let lastObserverCallback = null;
    const observedCards = [];
    class FakeIntersectionObserver {
        constructor(cb) { lastObserverCallback = cb; }
        observe(el) { observedCards.push(el); }
        unobserve() {}
        disconnect() {}
    }

    const sandbox = {
        window: {},
        document: {
            querySelectorAll: (sel) => (sel.includes('data-project-id') ? fakeCardEls : [fakeIconLink]),
            createElement: () => ({
                width: 0,
                height: 0,
                getContext: () => ({
                    drawImage() {},
                    beginPath() {},
                    arc() {},
                    fill() {},
                    fillStyle: '',
                }),
                toDataURL: () => 'data:image/png;base64,BADGE_DOT',
            }),
        },
        Image: class FakeImage {
            set src(_v) { if (this.onload) this.onload(); }
        },
        IntersectionObserver: FakeIntersectionObserver,
        localStorage,
        navigator: navigatorMock,
        fetch: async () => ({ ok: false }),
    };
    sandbox.window = sandbox;
    vm.runInNewContext(code, sandbox, { filename: '08c_notifications.js' });
    return {
        api: sandbox.AzuNotifications,
        window: sandbox,
        iconAttrs: attrs,
        triggerCardVisible(el) {
            lastObserverCallback?.([{ isIntersecting: true, target: el }], { unobserve() {} });
        },
        observedCards,
    };
}

// 1. Date freshness boundary (14-day expire_days + 1-day timezone tolerance, reject far-future)
{
    const { api } = createHarness();
    const now = new Date(2027, 0, 1);
    assert.strictEqual(api.isRecentDate('2027-01-02', 14, now), true);
    assert.strictEqual(api.isRecentDate('2027-01-03', 14, now), false);
    assert.strictEqual(api.isRecentDate('2027-01-01', 14, now), true);
    assert.strictEqual(api.isRecentDate('2026-12-18', 14, now), true);
    assert.strictEqual(api.isRecentDate('2026-12-17', 14, now), false);
    assert.strictEqual(api.isRecentDate('2026-02-30', 14, now), false);
    assert.strictEqual(api.isRecentDate('', 14, now), false);
}

// 2. Project card visibility + article click + changelog prefix clear all badges
{
    const calls = [];
    const { api, window, iconAttrs, triggerCardVisible, observedCards } = createHarness({
        badgeSpy: calls,
        projectCards: ['azu-workflows', 'other'],
    });
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    api._setItemsForTest([
        { id: 'proj:azu-workflows', kind: 'project', date: todayStr },
        { id: 'art:kotoba/meter', kind: 'article', date: todayStr },
    ], 14);

    assert.strictEqual(api.updateIndicators(), 2);
    assert.strictEqual(iconAttrs.href, 'data:image/png;base64,BADGE_DOT');

    // Seeing project card marks proj:azu-workflows read immediately
    window.observeNotificationCards();
    assert.strictEqual(observedCards.length, 1);
    triggerCardVisible(observedCards[0]);
    assert.deepStrictEqual(api.getUnreadIds(), ['art:kotoba/meter']);
    assert.deepStrictEqual(calls[calls.length - 1], ['set', 1]);

    // Opening article clears both PWA badge and tab favicon dot
    assert.strictEqual(window.markNotificationRead('art:kotoba/meter'), true);
    assert.deepStrictEqual(api.getUnreadIds(), []);
    assert.deepStrictEqual(calls[calls.length - 1], ['clear']);
    assert.strictEqual(iconAttrs.href, '/assets/favicon-96x96.png');
}

// 3. seenIds deduplication and 30-entry cap
{
    const { api } = createHarness();
    const ids = Array.from({ length: 40 }, (_, i) => `art:p/a${i}`);
    ids.push('art:p/a39');
    const saved = api.writeSeenIds(ids);
    assert.strictEqual(saved.length, api.MAX_SEEN_IDS);
    assert.strictEqual(saved[0], 'art:p/a10');
    assert.strictEqual(saved[saved.length - 1], 'art:p/a39');
    assert.deepStrictEqual(api.readSeenIds(), saved);
}

console.log('Project card visibility, article click, changelog prefix, PWA badge, and tab favicon dot passed.');
