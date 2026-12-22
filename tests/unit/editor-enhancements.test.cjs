'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { extractTitleFromHtml, fetchPageTitle } = require('../../src/main/services/page-title.cjs');
const { fetchGithubSnippet } = require('../../src/main/services/github-snippet.cjs');

async function loadEsm(rel) {
  return import(pathToFileURL(path.resolve(__dirname, rel)).href);
}

test('parseFenceMeta parses language, quoted attributes, and GitHub metadata', async () => {
  const { parseFenceMeta } = await loadEsm('../../src/renderer/lib/markdown-helpers.js');
  const parsed = parseFenceMeta(
    'typescript title="Auth flow" filename="src/auth.ts" url="https://github.com/acme/app/blob/main/src/auth.ts#L10-L24" line="10-24" branch=main',
  );
  assert.equal(parsed.lang, 'typescript');
  assert.equal(parsed.meta.title, 'Auth flow');
  assert.equal(parsed.meta.filename, 'src/auth.ts');
  assert.equal(parsed.meta.url, 'https://github.com/acme/app/blob/main/src/auth.ts#L10-L24');
  assert.equal(parsed.meta.line, '10-24');
  assert.equal(parsed.meta.branch, 'main');
});

test('image sizing helpers handle percentages, pixels, auto, and preserve alt text', async () => {
  const { parseImageSize, updateImageSizeInAlt, cssImageDimension } = await loadEsm(
    '../../src/renderer/lib/markdown-helpers.js',
  );
  assert.deepEqual(parseImageSize('Diagram w:50% h:240'), { width: '50%', height: '240' });
  assert.equal(cssImageDimension('50%'), '50%');
  assert.equal(cssImageDimension('240'), '240px');
  assert.equal(cssImageDimension('auto'), '');
  assert.equal(updateImageSizeInAlt('Diagram w:30%', { width: '50%' }), 'Diagram w:50%');
  assert.equal(updateImageSizeInAlt('Diagram w:50%', { width: 'auto' }), 'Diagram');
  assert.equal(updateImageSizeInAlt('Diagram', { width: '100%' }), 'Diagram w:100%');
});

test('countMarkdownTasks ignores checkboxes inside fenced code blocks', async () => {
  const { countMarkdownTasks, noteTaskCounts } = await loadEsm('../../src/renderer/lib/markdown-helpers.js');
  const body = [
    '- [x] done one',
    '- [ ] todo two',
    '```markdown',
    '- [x] fake done inside fence',
    '- [ ] fake todo inside fence',
    '```',
    '  - [X] nested done',
  ].join('\n');
  assert.deepEqual(countMarkdownTasks(body), { total: 3, checked: 2 });
  assert.deepEqual(noteTaskCounts({ numOfTasks: 5, numOfCheckedTasks: 3 }), { total: 5, checked: 3 });
  assert.deepEqual(noteTaskCounts({ body: '- [x] live', numOfTasks: 5, numOfCheckedTasks: 3 }), {
    total: 1,
    checked: 1,
  });
});

test('interpolateScroll maps fractional source lines smoothly across anchors', async () => {
  const { interpolateScroll } = await loadEsm('../../src/renderer/features/editor/scroll-sync.js');
  const anchors = [
    { line: 1, end: 2, top: 80, bottom: 120 },
    { line: 5, end: 8, top: 280, bottom: 420 },
    { line: 10, end: 12, top: 780, bottom: 900 },
  ];
  assert.equal(interpolateScroll(anchors, 1), 0);
  assert.equal(interpolateScroll(anchors, 3), 180);
  assert.equal(interpolateScroll(anchors, 5), 280);
  assert.equal(interpolateScroll(anchors, 7.5), 530);
});

test('fetchPageTitle extracts HTML title, decodes entities, and falls back to og:title', async () => {
  assert.equal(
    extractTitleFromHtml('<html><head><title>  Hello &amp; Welcome &#8212; Docs </title></head></html>'),
    'Hello & Welcome — Docs',
  );
  assert.equal(
    extractTitleFromHtml('<meta property="og:title" content="OpenGraph &quot;Title&quot;" />'),
    'OpenGraph "Title"',
  );

  const ok = await fetchPageTitle({
    payload: { url: 'https://example.com/guide' },
    fetcher: async () => ({
      ok: true,
      headers: { get: () => 'text/html; charset=utf-8' },
      text: async () => '<head><title>Example Guide</title></head>',
    }),
  });
  assert.equal(ok.title, 'Example Guide');

  await assert.rejects(() =>
    fetchPageTitle({ payload: { url: 'javascript:alert(1)' }, fetcher: async () => ({}) }),
  );
});

test('fetchGithubSnippet emits rich fenced codeblock metadata', async () => {
  const snippet = await fetchGithubSnippet({
    payload: { url: 'https://github.com/acme/repo/blob/main/src/app.ts#L2-L3' },
    readSecret: () => '',
    fetcher: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        type: 'file',
        encoding: 'base64',
        content: Buffer.from('line1\nconst a = 1;\nconst b = 2;\nline4').toString('base64'),
      }),
    }),
  });
  assert.equal(snippet.language, 'typescript');
  assert.match(
    snippet.markdown,
    /^```typescript filename="src\/app\.ts" url="https:\/\/github\.com\/acme\/repo\/blob\/main\/src\/app\.ts#L2-L3" line="2-3" branch="main"\nconst a = 1;\nconst b = 2;\n```$/,
  );
});

test('codeblock helpers detect balanced fences, strip fences on copy, and expose full language catalog', async () => {
  const { Text } = await import('@codemirror/state');
  const { hasClosingFence, extractInnerCode, getCodeLanguageCatalog } = await loadEsm(
    '../../src/renderer/features/editor/cm-codeblock-helpers.js',
  );

  const openOnly = Text.of(['```', 'some text']);
  assert.equal(hasClosingFence(openOnly, openOnly.line(1).to), false);

  const alreadyClosed = Text.of(['```', 'const a = 1;', '```']);
  assert.equal(hasClosingFence(alreadyClosed, alreadyClosed.line(1).to), true);

  const followedByAnotherBlock = Text.of(['```', '', '```js', 'const x = 1;', '```']);
  assert.equal(hasClosingFence(followedByAnotherBlock, followedByAnotherBlock.line(1).to), false);

  assert.equal(extractInnerCode('```ts\nconst a = 1;\nconst b = 2;\n```'), 'const a = 1;\nconst b = 2;');
  assert.equal(extractInnerCode('```\nhello\n```'), 'hello');

  const catalog = getCodeLanguageCatalog();
  assert.ok(catalog.length > 100, 'Expected full language catalog, got ' + catalog.length);
  assert.ok(catalog.some((e) => e.token === 'bash' && e.display === 'Shell'));
  assert.ok(catalog.some((e) => e.token === 'typescript' && e.display === 'TypeScript'));
  assert.ok(catalog.some((e) => e.token === 'mermaid' && e.display === 'Mermaid'));
});

test('inspector helpers compute CJK-aware stats, outgoing links, backlink context, and active heading', async () => {
  const { computeDocumentStats, extractOutgoingNoteIds, extractBacklinkContext, activeHeadingLine } =
    await loadEsm('../../src/renderer/features/editor/inspector-helpers.js');

  const body = [
    '# Intro 介绍',
    'Hello world 你好世界',
    '- [x] Done task',
    '- [ ] Open task',
    'See [Alpha](t-note://note/alpha1) and [Beta](t-note://note/beta2) and [Self](t-note://note/self0).',
  ].join('\n');

  const stats = computeDocumentStats(body);
  assert.equal(stats.tasks.total, 2);
  assert.equal(stats.tasks.checked, 1);
  assert.ok(stats.words >= 12);
  assert.equal(stats.readMinutes, 1);

  assert.deepEqual(extractOutgoingNoteIds(body, 'self0'), ['alpha1', 'beta2']);
  assert.equal(
    extractBacklinkContext(
      '- Referencing [Target Note](t-note://note/target9) for rollout details',
      'target9',
    ),
    'Referencing Target Note for rollout details',
  );

  const headings = [
    { line: 1, level: 1, label: 'Top' },
    { line: 12, level: 2, label: 'Middle' },
    { line: 30, level: 2, label: 'Bottom' },
  ];
  assert.equal(activeHeadingLine(headings, 1), 1);
  assert.equal(activeHeadingLine(headings, 18), 12);
  assert.equal(activeHeadingLine(headings, 45), 30);
});

test('table paste respects CSV quotes, pipes and CRLF', async () => {
  const { delimitedTable } = await import('../../src/renderer/features/editor/delimited.js');
  assert.equal(delimitedTable('A,B\r\n"x,y","a|b"'), '| A | B |\n| --- | --- |\n| x,y | a\\|b |');
  assert.equal(delimitedTable('one,two\nbad'), null);
});

test('inspector shares one scan and excludes fenced examples', async () => {
  const { inspectMarkdown } = await import('../../src/renderer/features/editor/inspector-helpers.js');
  const r = inspectMarkdown('## Go\n- [x] done\n~~~\n# ignore\n- [ ] skip\n~~~\n[go](t-note://note/other)');
  assert.equal(r.headings.length, 1);
  assert.deepEqual(r.ids, ['other']);
  assert.equal(r.stats.tasks.total, 1);
});

test('decision blocks require complete unambiguous choices outside examples', () => {
  const { listDecisions } = require('../../src/main/decisions.cjs');
  const { decisionContent } = require('../../src/shared/decisions.cjs');
  const block = '```decision\n' + decisionContent({ question: '缓存？', options: ['本地', '共享'] }) + '\n```';
  assert.equal(listDecisions(block)[0].selected, null);
  assert.deepEqual(listDecisions('````md\n' + block + '\n````'), []);
  assert.deepEqual(listDecisions(block.slice(0,-3)), []);
  assert.deepEqual(listDecisions(block.replaceAll('[ ]','[x]')), []);
  assert.deepEqual(listDecisions(block.replace('本地','共享')), []);
  assert.deepEqual(listDecisions(block.replace('共享','共享\nother content')), []);
});

test('external edits preserve selections between changes and keep remote changes out of local undo', async () => {
  const { EditorState, Transaction } = await import('@codemirror/state');
  const { applyExternalBody } = await loadEsm('../../src/renderer/features/editor/external-update.js');
  const host = {};
  const view = {
    state: EditorState.create({
      doc: 'first\nuntouched\nlast',
      selection: { anchor: 6, head: 15 },
    }),
    scrollSnapshot: () => ({ map: () => undefined }),
    dispatch(spec) {
      assert.equal(host.applyingExternal, true);
      const tr = this.state.update(spec);
      assert.equal(tr.annotation(Transaction.addToHistory), false);
      this.state = tr.state;
    },
  };
  applyExternalBody(view, host, '第一段 📝\r\nuntouched\r\n末尾');
  assert.equal(view.state.doc.toString(), '第一段 📝\nuntouched\n末尾');
  const { from, to } = view.state.selection.main;
  assert.equal(view.state.sliceDoc(from, to), 'untouched');
  assert.equal(host.applyingExternal, false);
});
