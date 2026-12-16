import React, { useState, useEffect, useMemo } from 'react';
import { diffLines } from 'diff';
import { fold } from '../../lib/bridge';
import { activityLabel } from '../../lib/agent-activity';
import { tr } from '../../lib/locale';
import { Dialog } from '../../components/Dialogs';
export default function AgentReview({ initialId, onClose, reload }) {
  const [rows, set] = useState([]),
    [id, pick] = useState(''),
    [data, load] = useState(),
    [excluded, exclude] = useState([]),
    [error, fail] = useState('');
  const refresh = async (requested) => {
    const r = await fold.command('agent.list');
    if (requested && !r.some((row) => row.id === requested)) {
      fail(tr('This change is no longer pending.'));
      return;
    }
    set(r);
    pick(requested || r[0]?.id || '');
  };
  useEffect(() => {
    refresh(initialId).catch((e) => fail(e.message));
  }, []);
  useEffect(() => {
    let live = true;
    load(null);
    exclude([]);
    if (id)
      fold
        .command('agent.detail', { id })
        .then((x) => {
          if (live) load({ ...x, reviewId: id });
        })
        .catch((e) => fail(e.message));
    return () => {
      live = false;
    };
  }, [id]);
  const chunks = useMemo(() => {
    if (!data) return [];
    const parts = diffLines(data.before?.body || '', data.current.body, { timeout: 400 });
    if (!parts) return null;
    const groups = [];
    for (const p of parts) {
      const change = !!(p.added || p.removed);
      if (!change || !groups.at(-1)?.change) groups.push({ change, old: '', next: '' });
      if (!p.added) groups.at(-1).old += p.value;
      if (!p.removed) groups.at(-1).next += p.value;
    }
    return groups;
  }, [data]);
  async function resolve(p) {
    try {
      await fold.command('agent.resolve', { id, ...p });
      await reload();
      await refresh();
      fail('');
    } catch (e) {
      fail(e.message);
    }
  }
  return (
    <Dialog title="Review AI Changes" wide onClose={onClose}>
      <div className="work-panel">
        {!rows.length ? (
          <p>{tr('Nothing to review')}</p>
        ) : (
          <select value={id} onChange={(e) => pick(e.target.value)}>
            {rows.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title || tr('Untitled')} · {r.client} · {activityLabel(r)} ·{' '}
                {new Date(r.time).toLocaleString()}
              </option>
            ))}
          </select>
        )}
        {data && data.reviewId === id && (
          <>
            {data.stale && <p>{tr('Edited again. Undo is disabled to preserve later changes.')}</p>}
            <div className="work-results">
              {['title', 'status', 'bookId', 'tagIds', 'pinned', 'trashed'].map(
                (k) =>
                  String(data.before?.[k]) !== String(data.current[k]) && (
                    <p key={k}>
                      {k} · {String(data.before?.[k] ?? '')} → {String(data.current[k])}
                    </p>
                  ),
              )}
              {chunks
                ? chunks.map((p, i) => (
                    <div className="review-part" key={i}>
                      {p.change ? (
                        <>
                          <label>
                            <input
                              type="checkbox"
                              disabled={data.stale}
                              checked={!excluded.includes(i)}
                              onChange={(e) =>
                                exclude(e.target.checked ? excluded.filter((x) => x !== i) : [...excluded, i])
                              }
                            />
                            {tr('Keep this change')}
                          </label>
                          <del>{p.old}</del>
                          <ins>{p.next}</ins>
                        </>
                      ) : (
                        p.next
                      )}
                    </div>
                  ))
                : tr('Diff is too large')}
            </div>
            <div className="work-controls">
              <button onClick={() => resolve({})}>{tr('Accept all')}</button>
              <button
                disabled={!excluded.length || data.stale}
                onClick={() =>
                  resolve({ body: chunks.map((p, i) => (excluded.includes(i) ? p.old : p.next)).join('') })
                }
              >
                {tr('Keep selected changes')}
              </button>
              <button disabled={data.stale} onClick={() => resolve({ reject: true })}>
                {tr('Undo AI edit')}
              </button>
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}
