const test = require('node:test'),
  assert = require('node:assert/strict');
const { translate, resolveLanguage } = require('../../src/shared/locale.cjs'),
  { catalog } = require('../../src/shared/keybindings.cjs');
test('system language, explicit preferences and parameterized interface text', () => {
  assert.equal(resolveLanguage('system', ['zh-Hans-CN', 'en-US']), 'zh-CN');
  assert.equal(resolveLanguage('system', ['en-CN', 'zh-CN']), 'en');
  assert.equal(resolveLanguage(undefined, ['de-DE']), 'en');
  assert.equal(resolveLanguage('en', ['zh-Hans']), 'en');
  assert.equal(translate('zh-CN', 'Enable {name}', { name: 'General' }), '启用General');
  assert.equal(translate('en', '{n} notes selected', { n: 4 }), '4 notes selected');
});
test('all built-in Mac, Vim and Sublime shortcut command IDs have Chinese descriptions', () => {
  for (const row of catalog({ vimMode: true, sublimeKeymap: true }))
    assert.notEqual(translate('zh-CN', row.command), row.command, row.command);
});
