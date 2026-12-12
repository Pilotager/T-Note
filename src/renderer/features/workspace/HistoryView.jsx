import React, { useMemo, useState } from 'react';
import { fold } from '../../lib/bridge';
import { diffLines } from 'diff';
import { Copy, Eye, FileDiff } from 'lucide-react';
import { getLocale, tr } from '../../lib/locale';
import { parseNote } from '../../lib/markdown';
import { Dialog } from '../../components/Dialogs';

export function HistoryView({ note, revisions, tags = [], restore, onClose }) {
  const [index, setIndex] = useState(0);
  const [view, setView] = useState('diff');
  const [copied, setCopied] = useState(false);
  const [loaded, load] = useState(null);
  const [error, fail] = useState('');
  const [labels, setLabels] = useState({});
  const entry = revisions[index];
  const [label, setLabel] = useState('');
  React.useEffect(() => {
    if (!entry) return;
    let active = true;
    setLabel(labels[entry.id] ?? entry.label ?? '');
    fail('');
    fold
      .command('revision.get', { id: note.id, revisionId: entry.id })
      .then((snapshot) => {
        if (active) load({ ...entry, snapshot });
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [entry, note.id]);
  const revision = loaded?.id === entry?.id ? loaded : null;
  const diff = useMemo(
    () => (revision ? diffLines(revision.snapshot.body || '', note.body || '') : []),
    [revision, note.body],
  );
  const previewHTML = useMemo(
    () =>
      revision && view === 'preview' ? { __html: parseNote(revision.snapshot.body, (u) => u).html } : null,
    [revision, view],
  );
  const metaChanges = useMemo(() => {
    if (!revision) return [];
    const changes = [];
    if ((revision.snapshot.title || '') !== (note.title || '')) {
      changes.push(tr('Title changed'));
    }
    if ((revision.snapshot.status || 'none') !== (note.status || 'none')) {
      changes.push(
        tr('Status: {from} → {to}', {
          from: revision.snapshot.status || 'none',
          to: note.status || 'none',
        }),
      );
    }
    const oldTags = [...(revision.snapshot.tagIds || [])].sort().join(',');
    const newTags = [...(note.tagIds || [])].sort().join(',');
    if (oldTags !== newTags) {
      const names = (revision.snapshot.tagIds || [])
        .map((id) => tags.find((t) => t.id === id)?.name)
        .filter(Boolean);
      changes.push(tr('Tags: {list}', { list: names.join(', ') || tr('None') }));
    }
    return changes;
  }, [revision, note, tags]);

  async function copySnapshot() {
    if (!revision) return;
    try {
      await navigator.clipboard.writeText(revision.snapshot.body || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {}
  }

  return (
    <Dialog title="Revision History" onClose={onClose} wide>
      {revision ? (
        <div className="history-grid">
          <div className="revisions">
            {revisions.map((v, i) => (
              <button className={i === index ? 'picked' : ''} onClick={() => setIndex(i)} key={v.id}>
                <span>
                  {labels[v.id] ?? v.label} {new Date(v.createdAt).toLocaleString(getLocale())}
                </span>
              </button>
            ))}
          </div>
          <div className="rev-view">
            <div className="rev-toolbar">
              <b>{revision.snapshot.title || tr('Untitled')}</b>
              <div className="rev-modes">
                <button
                  type="button"
                  className={view === 'diff' ? 'active' : ''}
                  onClick={() => setView('diff')}
                >
                  <FileDiff size={13} /> {tr('Diff')}
                </button>
                <button
                  type="button"
                  className={view === 'preview' ? 'active' : ''}
                  onClick={() => setView('preview')}
                >
                  <Eye size={13} /> {tr('Preview')}
                </button>
                <button type="button" onClick={copySnapshot}>
                  <Copy size={13} /> {copied ? tr('Copied') : tr('Copy')}
                </button>
              </div>
            </div>
            {metaChanges.length > 0 && (
              <div className="rev-meta-changes">
                {metaChanges.map((item, idx) => (
                  <span key={idx}>{item}</span>
                ))}
              </div>
            )}
            {view === 'preview' && previewHTML ? (
              <div className="rev-preview ed-preview" dangerouslySetInnerHTML={previewHTML} />
            ) : (
              <pre>
                {diff.map((p, i) => (
                  <span className={p.added ? 'added' : p.removed ? 'removed' : ''} key={i}>
                    {p.value}
                  </span>
                ))}
              </pre>
            )}
            <div className="rev-actions">
              <input
                aria-label={tr('Revision name')}
                placeholder={tr('Revision name')}
                value={label}
                maxLength={120}
                onChange={(e) => setLabel(e.target.value)}
              />
              <button
                onClick={async () => {
                  try {
                    await fold.command('revision.name', { id: note.id, revisionId: revision.id, label });
                    setLabels({ ...labels, [revision.id]: label });
                  } catch (e) {
                    fail(e.message);
                  }
                }}
              >
                {tr('Save')}
              </button>
              {error && <small role="alert">{error}</small>}
              <button className="primary" onClick={() => restore(revision)}>
                {tr('Restore This Revision')}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <p className="no-results">
          {error || tr(entry ? 'Loading…' : 'No earlier revisions for this note.')}
        </p>
      )}
    </Dialog>
  );
}
