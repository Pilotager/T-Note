import React, { useEffect, useState, useMemo } from 'react';
import { diffLines } from 'diff';
import { Dialog } from '../../components/Dialogs';
import { fold } from '../../lib/bridge';
import { tr } from '../../lib/locale';
export default function Conflicts({ db, command, onClose, reveal }) {
  const copies = db.notes.filter(
    (n) => !n.trashed && (/ \(conflict copy\)$/.test(n.title) || n.id.startsWith('conflict-')),
  );
  const [copyId, pick] = useState(copies[0]?.id || ''),
    [other, choose] = useState('');
  const [pair, load] = useState(null),
    [body, edit] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const copy = copies.find((n) => n.id === copyId);
  const choices = db.notes.filter((n) => !n.trashed && n.id !== copyId);
  const matches = choices.filter(
    (n) => (n.title || 'Untitled') === copy?.title.replace(/ \(conflict copy\)$/, ''),
  );
  const original = other || (matches.length === 1 ? matches[0].id : '');
  useEffect(() => {
    let alive = true;
    load(null);
    fail('');
    if (original && copyId)
      fold
        .command('note.getMany', { ids: [original, copyId] })
        .then((notes) => {
          if (!alive || notes.length !== 2) return;
          load(notes);
          edit(notes[0].body);
        })
        .catch((e) => fail(e.message));
    return () => {
      alive = false;
    };
  }, [original, copyId]);
  const changes = useMemo(
    () => (pair ? diffLines(pair[0].body, pair[1].body, { timeout: 350 }) : []),
    [pair],
  );
  async function resolve() {
    wait(true);
    try {
      await command('note.apply', {
        notes: [
          { id: original, body, expectedVersion: pair[0].version },
          { id: copyId, trashed: true, expectedVersion: pair[1].version },
        ],
      });
      onClose();
      reveal(original);
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <Dialog wide title="Resolve Conflicts" onClose={onClose}>
      <div className="work-panel">
        {error && <p role="alert">{error}</p>}
        {!copies.length ? (
          <p>{tr('No conflict copies')}</p>
        ) : (
          <>
            <select
              value={copyId}
              onChange={(e) => {
                pick(e.target.value);
                choose('');
              }}
            >
              {copies.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title} · {new Date(n.updatedAt).toLocaleString()}
                </option>
              ))}
            </select>
            <select value={original} onChange={(e) => choose(e.target.value)}>
              <option value="">{tr('Choose original note')}</option>
              {choices.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title || tr('Untitled')} · {db.books.find((b) => b.id === n.bookId)?.name} ·{' '}
                  {n.id.slice(0, 8)}
                </option>
              ))}
            </select>
            {pair && (
              <>
                <div className="work-results review-part">
                  {changes
                    ? changes.map((p, i) =>
                        p.added ? (
                          <ins key={i}>{p.value}</ins>
                        ) : p.removed ? (
                          <del key={i}>{p.value}</del>
                        ) : (
                          p.value
                        ),
                      )
                    : tr('Diff is too large')}
                </div>
                <div className="work-controls">
                  <button onClick={() => edit(pair[0].body)}>{tr('Keep original')}</button>
                  <button onClick={() => edit(pair[1].body)}>{tr('Use copy text')}</button>
                </div>
                <textarea rows={6} value={body} onChange={(e) => edit(e.target.value)} />
                <button disabled={busy} onClick={resolve}>
                  {tr('Save text to original and move copy to Trash')}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
