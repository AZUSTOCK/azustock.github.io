const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const rootDir = path.resolve(__dirname, '..', '..');
const uxPath = path.join(rootDir, 'tools', 'content_studio', 'assets', 'studio_ux.js');
const appPath = path.join(rootDir, 'tools', 'content_studio', 'assets', 'app.js');
const widgetsPath = path.join(rootDir, 'tools', 'common', 'assets', 'shared_ui_widgets.js');
const isPath = path.join(rootDir, 'tools', 'content_studio', 'assets', 'studio_intellisense.js');
const cssPath = path.join(rootDir, 'tools', 'content_studio', 'assets', 'studio.css');

const uxSrc = fs.readFileSync(uxPath, 'utf8');
const appSrc = fs.readFileSync(appPath, 'utf8');
const widgetsSrc = fs.readFileSync(widgetsPath, 'utf8');
const isSrc = fs.readFileSync(isPath, 'utf8');
const cssSrc = fs.readFileSync(cssPath, 'utf8');

// 1. Syntax checks
new vm.Script(uxSrc, { filename: 'studio_ux.js' });
new vm.Script(appSrc, { filename: 'app.js' });
new vm.Script(widgetsSrc, { filename: 'shared_ui_widgets.js' });
new vm.Script(isSrc, { filename: 'studio_intellisense.js' });
console.log('PASS [1/8] Syntax check: shared_ui_widgets.js, app.js, studio_ux.js, studio_intellisense.js');

// 2. Load studio_ux.js in a minimal browser sandbox
const sandbox = {
  window: {},
  document: {
    getElementById: () => null,
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
  },
  console,
  setTimeout,
  clearTimeout,
  Map,
  Set,
};
sandbox.window = sandbox;
vm.runInNewContext(uxSrc, sandbox);
assert.ok(sandbox.StudioUX && typeof sandbox.StudioUX.runPreSaveChecks === 'function', 'StudioUX.runPreSaveChecks missing');

const mockTree = {
  known_keys: ['KEY_REAL_1', 'READ:story:ch01'],
  categories: [
    {
      rel_path: '01_novels',
      projects: [
        {
          id: 'story',
          folder: '01_story',
          title: '日記物語',
          rel_path: '01_novels/01_story',
          groups: { main: { title: '主線', default: true }, extra: { title: '番外' } },
          articles: [
            { id: 'ch01', folder: '01_ch01', title: '第一章 序幕', group: 'main', rel_path: '01_novels/01_story/articles/01_ch01' },
            { id: 'ch02', folder: '02_ch02', title: '第二章 秘密', group: 'extra', rel_path: '01_novels/01_story/articles/02_ch02' },
          ],
        },
        {
          id: 'experiment',
          folder: '02_experiment',
          title: '実験',
          rel_path: '01_novels/02_experiment',
          articles: [
            { id: 'body', folder: '01_body', title: '內文測試', rel_path: '01_novels/02_experiment/articles/01_body' },
            { id: 'say', folder: '02_say', title: '對話測試', rel_path: '01_novels/02_experiment/articles/02_say' },
          ],
        },
      ],
    },
  ],
};

// 3. Valid READ: tokens in sensitive & required_key produce zero warnings
{
  const staged = new Map([
    ['01_novels/01_story/articles/02_ch02', {
      md: 'hello',
      detail: {
        title: '第二章',
        required_key: 'READ:story:ch01 || (READ:story|2 && READ:experiment:*|SILENT)',
        sensitive: {
          MAIN: 'READ:story:ch01, READ:story:*, READ:story|1|SILENT, KEY_REAL_1',
        },
      },
    }],
  ]);
  const warnings = sandbox.StudioUX.runPreSaveChecks(staged, mockTree, null);
  assert.deepStrictEqual(Array.from(warnings), [], `Expected 0 warnings for valid READ keys, got: ${JSON.stringify(warnings)}`);
  console.log('PASS [2/8] Valid READ: tokens in sensitive & required_key produce 0 warnings');
}

// 3b. Inline ++[KEY:sara] in staged Markdown & KEY#1|SILENT base normalization produce 0 warnings
{
  const staged = new Map([
    ['01_novels/01_story/articles/01_ch01', {
      md: '這段文字包含 ++[KEY:sara]隱藏線索++ 與 ++KEY:bonus#1|SILENT++。',
      detail: { title: '第一章', key: 'StoryOFDiary#2|SILENT' },
    }],
    ['01_novels/01_story/articles/02_ch02', {
      md: '',
      detail: {
        title: '第二章',
        sensitive: { MAIN: 'sara, bonus, StoryOFDiary' },
      },
    }],
  ]);
  const warnings = sandbox.StudioUX.runPreSaveChecks(staged, mockTree, null);
  assert.deepStrictEqual(Array.from(warnings), [], `Expected 0 warnings for inline/fragment keys, got: ${JSON.stringify(warnings)}`);
}

// 4. Invalid READ: targets & bad syntax trigger accurate warnings
{
  const staged = new Map([
    ['01_novels/01_story/articles/02_ch02', {
      md: '',
      detail: {
        title: '壞掉的章節',
        required_key: 'READ:story:ch99 || READ:ghost|2 || READ:story|0',
        sensitive: {
          MAIN: ['READ:story:missing_art', 'UNKNOWN_PHYS_KEY', 'StoryOFDiarry|1'],
        },
      },
    }],
  ]);
  const warnings = sandbox.StudioUX.runPreSaveChecks(staged, mockTree, null);
  assert.strictEqual(warnings.length, 3, `Expected 3 warnings, got ${warnings.length}: ${JSON.stringify(warnings)}`);
  assert.ok(warnings.some((w) => w.includes('UNKNOWN_PHYS_KEY') && w.includes('StoryOFDiarry|1')));
  assert.ok(warnings.some((w) => w.includes('READ:story:missing_art') && w.includes('找不到文章')));
  assert.ok(warnings.some((w) => w.includes('READ:story:ch99') && w.includes('READ:ghost|2') && w.includes('READ:story|0')));
  console.log('PASS [3/8] Invalid READ: targets and unknown physical keys warn accurately');
}

// 4b. Strict case check for READ: & pre-save validation on required_key + Markdown inline/block secrets
{
  const staged = new Map([
    ['01_novels/01_story/articles/02_ch02', {
      md: '測試 !![BAD_INLINE_KEY] "鎖" 密 !! 與 :::secret[READ:Story:ch01]\n內容\n:::',
      detail: {
        title: '嚴格檢查測試',
        required_key: 'MISSING_REQ_KEY || READ:story:CH01',
      },
    }],
  ]);
  const warnings = sandbox.StudioUX.runPreSaveChecks(staged, mockTree, null);
  assert.strictEqual(warnings.length, 4, `Expected 4 warnings, got ${warnings.length}: ${JSON.stringify(warnings)}`);
  assert.ok(warnings.some((w) => w.includes('MISSING_REQ_KEY')));
  assert.ok(warnings.some((w) => w.includes('READ:story:CH01') && w.includes('大小寫不符') && w.includes('READ:story:ch01')));
  assert.ok(warnings.some((w) => w.includes('BAD_INLINE_KEY')));
  assert.ok(warnings.some((w) => w.includes('READ:Story:ch01') && w.includes('大小寫不符') && w.includes('READ:story:ch01')));
}

// 5. Guardrail: READ: placed in detail.key (grant field) triggers warning
{
  const staged = new Map([
    ['01_novels/01_story/articles/01_ch01', {
      md: '',
      detail: {
        title: '誤填授予欄',
        key: ['KEY_REAL_1', 'READ:story:ch01'],
      },
    }],
  ]);
  const warnings = sandbox.StudioUX.runPreSaveChecks(staged, mockTree, null);
  assert.strictEqual(warnings.length, 1);
  assert.ok(warnings[0].includes('授予金鑰 (key)') && warnings[0].includes('READ:story:ch01'));
  console.log('PASS [4/8] Grant-field guardrail warns when READ: is placed in detail.key');
}

// 6. Test app.js two-tier queryConditionKeyItems & grant isolation
let queryConditionKeyItems;
{
  const startIdx = appSrc.indexOf('function collectKnownKeys()');
  const endIdx = appSrc.indexOf('function renderPreviewKeyCheckboxes()');
  assert.ok(startIdx !== -1 && endIdx > startIdx, 'Could not locate suggestion helpers in app.js');
  const helperCode = appSrc.slice(startIdx, endIdx);
  const ctx = {
    window: {},
    treeData: mockTree,
    currentItem: { rel_path: '01_novels/02_experiment/articles/01_body' },
    draftDetail: { required_key: 'READ:story:ch01 || KEY_REAL_1', key: 'StoryOFDiary#2|SILENT' },
    draftMd: '內文 ++[KEY:sara]高光++ 與 !![READ:story:ch01 && KEY_INLINE] "遮" 密 !!',
    sortKeysNewestFirst: (a) => [...a].sort(),
    grantKeyTagInput: null,
    sensBypassTagInput: null,
  };
  vm.runInNewContext(helperCode, ctx);
  queryConditionKeyItems = ctx.window.azuQueryConditionKeyItems;
  assert.strictEqual(typeof queryConditionKeyItems, 'function');

  // Grant suggestions exclude READ:
  assert.deepStrictEqual(Array.from(ctx.getGrantKeySuggestions()), ['KEY_REAL_1']);
  const collected = Array.from(ctx.collectKnownKeys());
  assert.ok(collected.includes('sara') && collected.includes('KEY_INLINE') && collected.includes('StoryOFDiary#2'));
  assert.ok(!collected.some((k) => /^READ:/i.test(k)), `collectKnownKeys must exclude READ:, got: ${JSON.stringify(collected)}`);
  assert.ok(!appSrc.includes('function getReadKeySuggestions(') && !appSrc.includes('function updateReqKeySuggestions('), 'Dead key suggestion helpers should be removed');

  // Tier 1: typing "READ" shows 1 entry per project (active project first), keepOpen=true
  const t1 = Array.from(queryConditionKeyItems('READ'));
  assert.strictEqual(t1.length, 2, `Expected 2 project entries in Tier 1, got: ${JSON.stringify(t1)}`);
  assert.strictEqual(t1[0].value, 'READ:experiment:');
  assert.strictEqual(t1[0].keepOpen, true);
  assert.strictEqual(t1[1].value, 'READ:story:');

  // Tier 1: search by project title ("実験")
  const byTitle = Array.from(queryConditionKeyItems('実験'));
  assert.strictEqual(byTitle.length, 1);
  assert.strictEqual(byTitle[0].value, 'READ:experiment:');

  // Tier 2: "READ:experiment:" lists back, :*, |1, and its articles
  const t2 = Array.from(queryConditionKeyItems('READ:experiment:'));
  assert.strictEqual(t2[0].isBack, true);
  assert.strictEqual(t2[0].keepOpen, true);
  assert.ok(t2.some((x) => x.value === 'READ:experiment:*' && !x.keepOpen));
  assert.ok(t2.some((x) => x.value === 'READ:experiment|1' && !x.keepOpen));
  assert.ok(t2.some((x) => x.value === 'READ:experiment:body' && x.meta === '內文測試'));
  assert.ok(t2.some((x) => x.value === 'READ:experiment:say' && x.meta === '對話測試'));

  // Tier 2: filter by article title ("對話")
  const byArtTitle = Array.from(queryConditionKeyItems('READ:experiment:對話'));
  assert.strictEqual(byArtTitle.length, 1);
  assert.strictEqual(byArtTitle[0].value, 'READ:experiment:say');

  // Tier 2: threshold "READ:experiment|3"
  const t2Thresh = Array.from(queryConditionKeyItems('READ:experiment|3'));
  assert.ok(t2Thresh.some((x) => x.value === 'READ:experiment|3'));
  assert.ok(t2Thresh.some((x) => x.value === 'READ:experiment|3|SILENT'));

  // Tier 2: @group suggestions & strict group validation
  const t2Story = Array.from(queryConditionKeyItems('READ:story:'));
  assert.ok(t2Story.some((x) => x.value === 'READ:story@main|1'));
  assert.ok(t2Story.some((x) => x.value === 'READ:story@main:*'));
  const t2At = Array.from(queryConditionKeyItems('READ:story@main|2'));
  assert.ok(t2At.some((x) => x.value === 'READ:story@main|2'));
  assert.ok(t2At.some((x) => x.value === 'READ:story@main|2|SILENT'));
  const grpWarns = sandbox.StudioUX.runPreSaveChecks(new Map([
    ['01_novels/01_story/articles/02_ch02', {
      md: '',
      detail: { title: '群組驗證', sensitive: { MAIN: 'READ:story@main|1, READ:story@MAIN|1, READ:story@ghost|1' } },
    }],
  ]), mockTree, null);
  assert.strictEqual(grpWarns.length, 1);
  assert.ok(grpWarns[0].includes('READ:story@MAIN|1') && grpWarns[0].includes('大小寫不符') && grpWarns[0].includes('READ:story@ghost|1'));
  console.log('PASS [5/8] Two-tier queryConditionKeyItems (Project -> Article, title search, thresholds)');
}

// 7. Test studio_intellisense.js token extraction & inline/block READ: completion
{
  const startFn = isSrc.indexOf('function extractLastConditionToken(');
  const endFn = isSrc.indexOf('function buildContext(');
  assert.ok(startFn !== -1 && endFn > startFn, 'Could not locate intellisense helpers');
  const ctx = {
    window: { azuQueryConditionKeyItems: queryConditionKeyItems },
    treeData: mockTree,
    rankFilter: (l) => l,
    getKnownKeys: () => ['KEY_REAL_1'],
  };
  vm.runInNewContext(isSrc.slice(startFn, endFn), ctx);

  // Compound condition token extraction (must NOT split single |)
  const tok1 = ctx.extractLastConditionToken('KEY_REAL_1 && READ:experiment|2');
  assert.strictEqual(tok1.token, 'READ:experiment|2');
  assert.strictEqual(tok1.tokenStartOffset, 'KEY_REAL_1 && '.length);

  const tok2 = ctx.extractLastConditionToken('(KEY_A || READ:story:ch');
  assert.strictEqual(tok2.token, 'READ:story:ch');

  // Tier 1 intellisense item sets retrigger=true and does NOT append "]"
  const isT1 = Array.from(ctx.getConditionKeyCompletions('READ', ']'));
  assert.strictEqual(isT1[0].insert, 'READ:experiment:');
  assert.strictEqual(isT1[0].retrigger, true);

  // Tier 2 intellisense item appends "]" and sets retrigger=false
  const isT2 = Array.from(ctx.getConditionKeyCompletions('READ:experiment:say', ']'));
  assert.strictEqual(isT2[0].insert, 'READ:experiment:say]');
  assert.strictEqual(isT2[0].retrigger, false);

  // Ensure old broken inlineSecCover regex is removed
  assert.ok(!isSrc.includes('inlineSecCover'), 'Old inlineSecCover regex should be removed');
  assert.ok(isSrc.includes('++[KEY:]高光文字++') && !isSrc.includes('++KEY:++'), 'studio_intellisense.js must use bracketed ++[KEY:...] syntax');
  console.log('PASS [6/8] studio_intellisense.js supports compound &&/||, single | thresholds, and 2-tier READ:');
}

// 8. Verify studio.css tree badge wrap & action alignment + shared_ui_widgets.js keepOpen
{
  assert.ok(/\.tree-badges\s*\{[^}]*flex-wrap:\s*wrap/s.test(cssSrc), '.tree-badges must wrap');
  assert.ok(/\.tree-row-actions\s*\{[^}]*top:\s*4px/s.test(cssSrc), '.tree-row-actions must align to top');
  assert.ok(!widgetsSrc.includes('getSuggestions: null'), 'shared_ui_widgets.js should stay unforked from azu-workflows');
  console.log('PASS [7/8] studio.css tree layout & shared_ui_widgets.js dynamic combobox verified');
  // Verify canonicalJson helper exists in app.js and produces key-order-independent JSON
  const cStart = appSrc.indexOf('function _canonicalizeNested(');
  const cEnd = appSrc.indexOf('function _normMdForSnapshot(');
  assert.ok(cStart !== -1 && cEnd > cStart, 'Could not locate canonicalJson helper in app.js');
  const cCtx = {};
  vm.runInNewContext(appSrc.slice(cStart, cEnd), cCtx);
  assert.strictEqual(typeof cCtx.canonicalJson, 'function', 'canonicalJson must be defined');
  assert.strictEqual(
    cCtx.canonicalJson({ b: 1, a: { y: 2, x: [3, { k2: 'v', k1: 'u' }] } }),
    cCtx.canonicalJson({ a: { x: [3, { k1: 'u', k2: 'v' }], y: 2 }, b: 1, c: undefined }),
    'canonicalJson must be deterministic regardless of key order or undefined properties'
  );
  // Verify smart tree search (folder/path, whitespace AND, prefix dir:/key:/tag:, -negate, staged rename)
  const sStart = appSrc.indexOf('function parseTreeSearchQuery(');
  const sEnd = appSrc.indexOf('function parseFolderMetaJS(');
  assert.ok(sStart !== -1 && sEnd > sStart, 'Could not locate tree search helpers in app.js');
  const sCtx = {
    activeFilter: 'all',
    stagedDrafts: new Map(),
    stagedOps: new Map([['ren:01_novels/04_storyOFdiary/articles/10_dessert', { payload: { new_folder_name: '10_cake_renamed' } }]]),
    isNodeDirty: () => false,
    $: () => ({ value: '' }),
  };
  vm.runInNewContext(appSrc.slice(sStart, sEnd), sCtx);
  const sampleNode = {
    id: 'dessert',
    folder: '10_dessert',
    rel_path: '01_novels/04_storyOFdiary/articles/10_dessert',
    title: '#10 甜點',
    description: '',
    tags: ['NEW'],
    required_key: 'READ:azusa:kimeta',
    search_keys: 'READ:azusa:kimeta sara',
    group: 'main',
    group_title: '主線',
  };
  assert.strictEqual(sCtx.matchesFilter(sampleNode, sCtx.parseTreeSearchQuery('04_storyOFdiary 10_dessert')), true);
  assert.strictEqual(sCtx.matchesFilter(sampleNode, sCtx.parseTreeSearchQuery('dir:storyOFdiary/articles/10')), true);
  assert.strictEqual(sCtx.matchesFilter(sampleNode, sCtx.parseTreeSearchQuery('dir:cake_renamed')), true);
  assert.strictEqual(sCtx.matchesFilter(sampleNode, sCtx.parseTreeSearchQuery('key:sara tag:NEW')), true);
  assert.strictEqual(sCtx.matchesFilter(sampleNode, sCtx.parseTreeSearchQuery('dir:dessert -tag:NEW')), false);
  assert.strictEqual(sCtx.matchesFilter(sampleNode, sCtx.parseTreeSearchQuery('dir:dessert -tag:WIP')), true);
  // Verify buildNextEpisodeDetail keeps READ: inside sensitive intact (does NOT bump |1 -> |2)
  const nextEp = sandbox.StudioUX.buildNextEpisodeDetail({
    title: '#2 拜訪',
    key: 'StoryOFDiary#2|SILENT',
    sensitive: { MAIN: 'READ:storyOFdiary@main|1, sara' },
  }, 3, '03_ep');
  assert.strictEqual(nextEp.title, '#3 ');
  assert.strictEqual(nextEp.key, 'StoryOFDiary#3|SILENT');
  assert.strictEqual(nextEp.sensitive.MAIN, 'READ:storyOFdiary@main|1, sara');

  // Verify findReadKeyRefsForRename warns on slug rename but stays silent on numeric prefix reorder
  const rStart = appSrc.indexOf('function findReadKeyRefsForRename(');
  const rEnd = appSrc.indexOf('$("f_folder_name").addEventListener("change"');
  assert.ok(rStart !== -1 && rEnd > rStart, 'Could not locate findReadKeyRefsForRename in app.js');
  const rCtx = {
    parseFolderMetaJS: sCtx.parseFolderMetaJS || ((f) => { const m = String(f).match(/^(-?\d+)_+(.*)$/); return m ? { slug: m[2] } : { slug: f }; }),
    getActiveProjectIdForSuggestions: () => 'story',
    flattenValToSearchStr: sCtx.flattenValToSearchStr,
    treeData: {
      categories: [{
        projects: [{
          id: 'story', folder: '01_story', title: '日記', rel_path: '01_novels/01_story',
          articles: [
            { id: 'ch01', folder: '01_ch01', title: '第一章', rel_path: '01_novels/01_story/articles/01_ch01' },
            { id: 'ch02', folder: '02_ch02', title: '第二章', rel_path: '01_novels/01_story/articles/02_ch02', required_key: 'READ:story:ch01', search_keys: 'READ:story:ch01' },
          ],
        }],
      }],
    },
    stagedDrafts: new Map(),
  };
  vm.runInNewContext(appSrc.slice(rStart, rEnd), rCtx);
  const artItem = { kind: 'article', rel_path: '01_novels/01_story/articles/01_ch01' };
  assert.deepStrictEqual(Array.from(rCtx.findReadKeyRefsForRename(artItem, '01_ch01', '05_ch01')), []);
  assert.deepStrictEqual(Array.from(rCtx.findReadKeyRefsForRename(artItem, '01_ch01', '01_prologue')), ['第二章']);
  console.log('PASS [8/8] canonicalJson, smart tree search, next-ep READ: preservation & rename ref guard passed');
}
