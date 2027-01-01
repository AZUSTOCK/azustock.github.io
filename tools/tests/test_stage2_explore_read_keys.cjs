const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '../..');

function createMockEnv() {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        clear: () => store.clear(),
    };
    const sessionStore = new Map();
    const sessionStorage = {
        getItem: (k) => (sessionStore.has(k) ? sessionStore.get(k) : null),
        setItem: (k, v) => sessionStore.set(k, String(v)),
        removeItem: (k) => sessionStore.delete(k),
        clear: () => sessionStore.clear(),
    };

    const toasts = [];
    const haptics = [];
    let homeRefreshes = 0;
    let revealedNodes = 0;
    let openedProjects = [];
    const rafQueue = [];

    const mockBody = {
        children: [],
        contains: (el) => mockBody.children.includes(el),
    };

    const document = {
        body: mockBody,
        getElementById: () => null,
        querySelectorAll: () => [],
    };

    const sandbox = {
        console,
        localStorage,
        sessionStorage,
        document,
        setTimeout: (fn) => { fn(); return 1; },
        clearTimeout: () => {},
        requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
        window: null,
        GLOBAL_SVGS: { refreshLg: '<svg/>', trashLg: '<svg/>' },
    };
    sandbox.window = sandbox;
    sandbox.window.isSystemOverrideActive = () => false;
    sandbox.window.escapeHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    sandbox.window.stripHtml = (s) => String(s || '').replace(/<[^>]+>/g, '');
    sandbox.window.showSystemToast = (title, msg, subMsg, dur, type) => toasts.push({ title, msg, subMsg, dur, type });
    sandbox.window.triggerHaptic = (kind) => haptics.push(kind);
    sandbox.window.refreshHomeKeysUI = () => { homeRefreshes++; };
    sandbox.window.openProjectIndex = (pid) => { openedProjects.push(pid); };
    sandbox.window.STATUS_LIST = [['NEW', 'UPDATED', 'LATEST']];
    sandbox.window.SENSITIVE_TEMPLATES = { DEFAULT: { title: 'Warning' } };
    sandbox.window.SysStorage = {
        getSet: (key, storage = localStorage) => {
            try { return new Set(JSON.parse(storage.getItem(key) || '[]')); }
            catch (_) { return new Set(); }
        },
        has: (key, val, storage = localStorage) => sandbox.window.SysStorage.getSet(key, storage).has(val),
        add: (key, val, storage = localStorage) => {
            const s = sandbox.window.SysStorage.getSet(key, storage);
            if (s.has(val)) return false;
            s.add(val);
            storage.setItem(key, JSON.stringify(Array.from(s)));
            return true;
        },
    };
    sandbox.window.isItemLocked = (item) => !!(item && item.required_key && !sandbox.window.isSecretUnlocked(item.required_key));

    const code03 = fs.readFileSync(path.join(ROOT, 'src/js/03_keys_sensitive.js'), 'utf8');
    vm.runInNewContext(code03, sandbox, { filename: '03_keys_sensitive.js' });

    const origReveal = sandbox.window.revealUnlockedSecretNodes;
    sandbox.window.revealUnlockedSecretNodes = (root) => { revealedNodes++; return origReveal(root); };

    return {
        window: sandbox.window,
        toasts,
        haptics,
        getHomeRefreshes: () => homeRefreshes,
        getRevealedNodes: () => revealedNodes,
        openedProjects,
        flushRaf: () => { while (rafQueue.length) rafQueue.shift()(); },
    };
}

let passed = 0;
function test(name, fn) {
    fn();
    passed++;
    console.log(`  ok - ${name}`);
}

console.log('Running Stage 2 READ: key & Exploration tests...');

test('parseReadKeySpec parses article, project_count, project_all and SILENT', () => {
    const { window } = createMockEnv();
    assert.deepEqual(window.parseReadKeySpec('READ:p1:a1'), {
        type: 'article', projectId: 'p1', articleId: 'a1', silent: false, raw: 'READ:p1:a1',
    });
    assert.deepEqual(window.parseReadKeySpec('READ:p1:a1|SILENT'), {
        type: 'article', projectId: 'p1', articleId: 'a1', silent: true, raw: 'READ:p1:a1|SILENT',
    });
    assert.deepEqual(window.parseReadKeySpec('READ:serial|3'), {
        type: 'project_count', projectId: 'serial', count: 3, silent: false, raw: 'READ:serial|3',
    });
    assert.deepEqual(window.parseReadKeySpec('READ:serial|3|SILENT'), {
        type: 'project_count', projectId: 'serial', count: 3, silent: true, raw: 'READ:serial|3|SILENT',
    });
    assert.deepEqual(window.parseReadKeySpec('READ:done:*'), {
        type: 'project_all', projectId: 'done', silent: false, raw: 'READ:done:*',
    });
    assert.strictEqual(window.parseReadKeySpec('NORMAL_KEY'), null);
    assert.strictEqual(window.parseReadKeySpec('READ:'), null);
    assert.strictEqual(window.parseReadKeySpec('READ:p1|0'), null);
});

test('READ: single article, retroactive unlock, project_count and project_all (no self-deadlock)', () => {
    const { window } = createMockEnv();
    window.siteProjects = [
        {
            id: 'story',
            title: '故事集',
            articles: [
                { id: 'ep1', title: '第一章' },
                { id: 'ep2', title: '第二章', required_key: 'READ:story:ep1' },
                { id: 'bonus', title: '完結番外', required_key: 'READ:story:*' },
            ],
        },
        {
            id: 'extra_proj',
            title: '特典專案',
            required_key: 'READ:story|2',
            articles: [{ id: 'ex1', title: '特典一' }],
        },
    ];

    assert.strictEqual(window.isSecretUnlocked('READ:story:ep1'), false);
    assert.strictEqual(window.isSecretUnlocked('READ:story|2'), false);
    assert.strictEqual(window.isSecretUnlocked('READ:story:*'), false);

    // Retroactive: pre-existing read record in storage immediately unlocks
    window.SysStorage.add('sys_read_articles', 'story:ep1');
    assert.strictEqual(window.isSecretUnlocked('READ:story:ep1'), true);
    assert.strictEqual(window.isSecretUnlocked('READ:story|2'), false);

    // Reading ep2 unlocks both READ:story|2 AND READ:story:* (bonus excludes itself)
    window.SysStorage.add('sys_read_articles', 'story:ep2');
    assert.strictEqual(window.isSecretUnlocked('READ:story|2'), true);
    assert.strictEqual(window.isSecretUnlocked('READ:story:*'), true);

    // Compound DNF with normal keys works
    assert.strictEqual(window.isSecretUnlocked('READ:story:ep1 && KEY_X'), false);
    window.unlockSecret('KEY_X');
    assert.strictEqual(window.isSecretUnlocked('READ:story:ep1 && KEY_X'), true);
    assert.strictEqual(window.isSecretUnlocked('READ:story:ep99 || KEY_X'), true);
});

test('getLockPromptText formats friendly Chinese prompts and avoids spoilers', () => {
    const { window } = createMockEnv();
    window.siteProjects = [
        {
            id: 's1',
            title: '物語',
            articles: [
                { id: 'c1', title: '序章' },
                { id: 'c2', title: '秘密章節', is_hidden: true },
                { id: 'c3', title: '後記', required_key: 'READ:s1:c1' },
            ],
        },
    ];
    assert.strictEqual(window.getLockPromptText({ required_key: 'READ:s1:c1' }), '需要先閱讀「序章」');
    assert.strictEqual(window.getLockPromptText({ required_key: 'READ:s1:c2' }), '需要閱讀指定前置文章');
    assert.strictEqual(window.getLockPromptText({ required_key: 'READ:s1|2' }), '需要在「物語」閱讀 2 篇文章 (0/2)');
    assert.strictEqual(window.getLockPromptText({ required_key: 'READ:s1:*' }), '需要讀完「物語」所有章節 (0/1)');
});

test('markArticleRead triggers live refresh and Toast on first unlock, respects SILENT and no duplicate Toast', () => {
    const env = createMockEnv();
    const { window, toasts, flushRaf } = env;
    window.siteProjects = [
        {
            id: 'p1',
            title: '主線',
            articles: [
                { id: 'a1', title: '第一話' },
                { id: 'a2', title: '第二話', required_key: 'READ:p1:a1' },
                { id: 'a3', title: '靜默番外', required_key: 'READ:p1:a1|SILENT' },
            ],
        },
    ];

    const added = window.markArticleRead('p1', window.siteProjects[0].articles[0], 0);
    assert.strictEqual(added, true);
    flushRaf();
    assert.strictEqual(env.getHomeRefreshes(), 1);
    assert.strictEqual(env.getRevealedNodes(), 1);
    assert.strictEqual(toasts.length, 1);
    assert.strictEqual(toasts[0].title, '>_ ACCESS_GRANTED');
    assert.strictEqual(toasts[0].msg, '已解鎖新文章');
    assert.ok(toasts[0].subMsg.includes('第二話'));
    assert.ok(!toasts[0].subMsg.includes('靜默番外'));

    // Re-reading same article does nothing
    const addedAgain = window.markArticleRead('p1', window.siteProjects[0].articles[0], 0);
    assert.strictEqual(addedAgain, false);
    assert.strictEqual(toasts.length, 1);
});

test('08b_system_modals.js contains streamlined console, memory menu, and exploration modal', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/js/08b_system_modals.js'), 'utf8');
    assert.ok(src.includes('sys-btn-explore-log'));
    assert.ok(src.includes('sys-btn-memory-menu'));
    assert.ok(src.includes('window.showSystemMemoryMenuModal = function'));
    assert.ok(src.includes('window.showExplorationModal = function'));
    assert.ok(src.includes('window.refreshActiveExplorationModal = function'));
    assert.ok(src.includes('返回系統記憶管理'));
});

test('grantDetailKeys splits comma-separated strings and KEY|N accepts any N distinct fragments', () => {
    const { window, toasts } = createMockEnv();
    assert.strictEqual(window.grantDetailKeys('KEY_A, KEY_B|SILENT'), true);
    assert.strictEqual(window.isSecretUnlocked('KEY_A'), true);
    assert.strictEqual(window.isSecretUnlocked('KEY_B'), true);
    assert.strictEqual(toasts.length, 1);
    assert.ok(toasts[0].subMsg.includes('KEY_A') && !toasts[0].subMsg.includes('KEY_B'));

    // Non-consecutive fragments (#2 and #4) satisfy FRAG|2
    window.grantDetailKeys('FRAG#2|SILENT');
    assert.strictEqual(window.isSecretUnlocked('FRAG|2'), false);
    assert.strictEqual(window.getLockPromptText({ required_key: 'FRAG|2' }), '需要收集 [FRAG] 碎片 (1/2)');
    window.grantDetailKeys('FRAG#4|SILENT');
    assert.strictEqual(window.isSecretUnlocked('FRAG|2'), true);
});

test('READ:<proj>@<group>|N and :* only count articles in the specified group', () => {
    const { window } = createMockEnv();
    window.siteProjects = [
        {
            id: 'storyOFdiary',
            title: '日記的故事',
            groups: {
                main: { title: '主線', default: true },
                extra: { title: '設定集' },
            },
            articles: [
                { id: 'intro', title: '人物設定', group: 'extra' },
                { id: 'ep1', title: '#1 開始', group: 'main' },
                { id: 'ep2', title: '#2 拜訪' }, // inherits default group 'main'
            ],
        },
    ];
    // Reading an 'extra' article must NOT satisfy @main|1
    window.SysStorage.add('sys_read_articles', 'storyOFdiary:intro');
    assert.strictEqual(window.isSecretUnlocked('READ:storyOFdiary@main|1'), false);
    assert.strictEqual(window.getLockPromptText({ required_key: 'READ:storyOFdiary@main|1' }), '需要在「日記的故事・主線」閱讀 1 篇文章 (0/1)');

    // Reading one 'main' article unlocks @main|1, but not @main:*
    window.SysStorage.add('sys_read_articles', 'storyOFdiary:ep1');
    assert.strictEqual(window.isSecretUnlocked('READ:storyOFdiary@main|1'), true);
    assert.strictEqual(window.isSecretUnlocked('READ:storyOFdiary@main:*'), false);
    assert.strictEqual(window.getLockPromptText({ required_key: 'READ:storyOFdiary@main:*' }), '需要讀完「日記的故事・主線」所有章節 (1/2)');

    // Reading default-grouped ep2 completes @main:*
    window.SysStorage.add('sys_read_articles', 'storyOFdiary:ep2');
    assert.strictEqual(window.isSecretUnlocked('READ:storyOFdiary@main:*'), true);
});

test('findFirstUnreadArticleForMain resolves READ:<proj>@<group>|N and cross-project READ:<proj>:<art>', () => {
    const { window } = createMockEnv();
    window.siteProjects = [
        {
            id: 'storyOFdiary',
            title: '日記的故事',
            groups: { extra: { title: '設定集' }, main: { title: '主線' } },
            articles: [
                { id: 'intro', title: '人物設定', group: 'extra' },
                { id: 'ep1', title: '#1 開始', group: 'main' },
                { id: 'ep2', title: '#2 拜訪', group: 'main' },
            ],
        },
        {
            id: 'azusa',
            title: 'Azusa',
            articles: [
                { id: 'kimeta', title: '決定了' },
            ],
        },
    ];
    // For @main|1 on ep2 (idx=2), must jump to ep1 (idx=1 in @main), NOT intro (idx=0 in extra)
    const jumpGroup = window.findFirstUnreadArticleForMain('storyOFdiary', 2, 'READ:storyOFdiary@main|1');
    assert.ok(jumpGroup);
    assert.strictEqual(jumpGroup.projectId, 'storyOFdiary');
    assert.strictEqual(jumpGroup.article.id, 'ep1');

    // For cross-project READ:azusa:kimeta, must jump directly to azusa:kimeta
    const jumpCross = window.findFirstUnreadArticleForMain('storyOFdiary', 2, 'READ:azusa:kimeta');
    assert.ok(jumpCross);
    assert.strictEqual(jumpCross.projectId, 'azusa');
    assert.strictEqual(jumpCross.article.id, 'kimeta');
});

console.log(`All ${passed} Stage 2 JS tests passed.`);
