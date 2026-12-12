import React, { useState } from 'react';
import { Dialog } from '../../components/Dialogs';
import { tr } from '../../lib/locale';
import { fold } from '../../lib/bridge';
export default function ReplaceAll({ command, onClose }) {
  const [find, input] = useState(''),
    [replacement, output] = useState(''),
    [results, set] = useState(null),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const selected = results?.filter((r) => !r.skip) || [];
  async function run(fn) {
    wait(true);
    fail('');
    try {
      await fn();
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <Dialog wide title="Replace Across Notes" onClose={onClose}>
      <div className="work-panel">
        <div className="work-controls">
          <input
            aria-label={tr('Find')}
            placeholder={tr('Find')}
            disabled={busy}
            value={find}
            onChange={(e) => {
              input(e.target.value);
              set(null);
            }}
          />
          <input
            aria-label={tr('Replace')}
            placeholder={tr('Replace')}
            disabled={busy}
            value={replacement}
            onChange={(e) => output(e.target.value)}
          />
          <button
            disabled={busy || !find}
            onClick={() => run(async () => set(await fold.command('replace.preview', { find })))}
          >
            {tr('Preview')}
          </button>
        </div>
        <div className="work-results">
          {results?.map((r) => (
            <label className="work-row" key={r.id}>
              <input
                type="checkbox"
                checked={!r.skip}
                onChange={() => set(results.map((x) => (x === r ? { ...x, skip: !x.skip } : x)))}
              />
              <b>
                {r.title || tr('Untitled')} × {r.count}
              </b>
              <span>
                {r.left}
                <del>{find}</del> <mark>{replacement}</mark>
                {r.right}
              </span>
            </label>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        {results && (
          <button
            disabled={busy || !selected.length || find === replacement}
            onClick={() =>
              run(async () => {
                await command('note.apply', {
                  find,
                  replacement,
                  notes: selected.map((r) => ({ id: r.id, expectedVersion: r.version })),
                });
                onClose();
              })
            }
          >
            {tr('Replace in {n} notes', { n: selected.length })}
          </button>
        )}
      </div>
    </Dialog>
  );
}
