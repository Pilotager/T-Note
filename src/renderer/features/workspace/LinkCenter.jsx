import React, { useEffect, useState } from 'react';
import { Dialog } from '../../components/Dialogs';
import { fold } from '../../lib/bridge';
import { tr } from '../../lib/locale';
export default function LinkCenter({ note, db, command, reveal, onClose }) {
  const [data, set] = useState({ related: [], missing: [], mentions: [] }),
    [target, pick] = useState(note.id),
    [plan, stage] = useState(null),
    [error, fail] = useState('');
  useEffect(() => {
    fold
      .command('links.inspect', { id: note.id })
      .then(set)
      .catch((e) => fail(e.message));
  }, [note.id]);
  async function preview(id, oldId) {
    try {
      stage(await fold.command('links.plan', { id, oldId }));
    } catch (e) {
      fail(e.message);
    }
  }
  const group = (dir) => (
    <div>
      {data.related
        .filter((n) => n.direction === dir)
        .map((n) => (
          <button
            key={n.id}
            title={n.excerpt}
            onClick={() => {
              onClose();
              reveal(n.id);
            }}
          >
            {n.title || tr('Untitled')}
          </button>
        ))}
    </div>
  );
  return (
    <Dialog wide title="Note Connections" onClose={onClose}>
      <div className="work-panel">
        {error && <p role="alert">{error}</p>}
        {plan ? (
          <>
            <h4>
              {tr('Affected notes')} · {plan.length}
            </h4>
            <div className="work-results">
              {plan.map((n) => (
                <div key={n.id} className="work-row">
                  {n.title || tr('Untitled')}
                </div>
              ))}
            </div>
            <div className="work-controls">
              <button onClick={() => stage(null)}>{tr('Back')}</button>
              <button
                disabled={!plan.length}
                onClick={async () => {
                  try {
                    await command('note.apply', { notes: plan });
                    onClose();
                  } catch (e) {
                    fail(e.message);
                  }
                }}
              >
                {tr('Apply')}
              </button>
            </div>
          </>
        ) : (
          <div className="work-results">
            <div className="link-network">
              {group('incoming')}
              <span>→</span>
              <strong>{note.title || tr('Untitled')}</strong>
              <span>→</span>
              {group('outgoing')}
            </div>
            <button onClick={() => preview(note.id)}>{tr('Refresh incoming link labels')}</button>
            <h4>
              {tr('Unlinked mentions')} · {data.mentions.length}
            </h4>
            {data.mentions.map((n) => (
              <div className="work-row" key={n.id}>
                <button
                  onClick={() => {
                    onClose();
                    reveal(n.id, 'L' + n.line);
                  }}
                >
                  {n.title || tr('Untitled')}
                  <small>{n.context}</small>
                </button>
              </div>
            ))}
            <h4>
              {tr('Repair broken links')} · {data.missing.length}
            </h4>
            {data.missing.length > 0 && (
              <select value={target} onChange={(e) => pick(e.target.value)}>
                {db.notes
                  .filter((n) => !n.trashed)
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title || tr('Untitled')}
                    </option>
                  ))}
              </select>
            )}
            {data.missing.map((n) => (
              <div key={n.id} className="work-row">
                <small>
                  {n.id} · {n.count}
                </small>
                <button onClick={() => preview(target, n.id)}>{tr('Preview repair')}</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
