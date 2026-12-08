const test = require('node:test'),
  assert = require('node:assert/strict');
const { installClipboardReader } = require('../../src/main/platform/clipboard-bridge.cjs');
test('Vim pasteboard IPC replies only with resolved strings, including denied or missing text', async () => {
  for (const [read, expected, allowed] of [
    [async () => '剪贴板回归', '剪贴板回归', true],
    [async () => null, '', true],
    [
      async () => {
        throw Error('unavailable');
      },
      '',
      true,
    ],
    [
      () => {
        throw Error('should never access pasteboard');
      },
      '',
      false,
    ],
  ]) {
    let handle,
      value,
      reads = 0;
    installClipboardReader(
      { on: (name, fn) => (handle = fn) },
      {
        readText: () => {
          reads++;
          return read();
        },
      },
      () => allowed,
    );
    await handle({
      sender: { isDestroyed: () => false },
      set returnValue(v) {
        value = structuredClone(v);
      },
    });
    assert.equal(value, expected);
    assert.equal(reads, allowed ? 1 : 0);
  }
});
