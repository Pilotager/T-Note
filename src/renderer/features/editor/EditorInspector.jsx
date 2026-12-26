import React, { useMemo } from 'react';
import { ArrowUpRight, CornerDownLeft, Hash, Link2, Network, X } from 'lucide-react';
import { MetadataDateTime } from './PreviewMetadata';
import { tr } from '../../lib/locale';
import { createPortal } from 'react-dom';
import { fold } from '../../lib/bridge';
import { activeHeadingLine, inspectMarkdown, extractBacklinkContext } from './inspector-helpers';

export const EditorInspector = React.memo(function EditorInspector({
  note,
  projectBooks,
  body,
  notes,
  backlinks,
  activeLine,
  openNote,
  goTo,
  onClose,
  act,
  onEdit,
  readonly,
}) {
  const [stable, setStable] = React.useState(body);
  React.useEffect(() => {
    const t = setTimeout(() => setStable(body), body.length > 50000 ? 200 : 65);
    return () => clearTimeout(t);
  }, [body]);
  const { stats, headings, ids } = useMemo(() => inspectMarkdown(stable, note?.id), [stable, note?.id]);
  const currentHeadingLine = useMemo(() => activeHeadingLine(headings, activeLine), [headings, activeLine]);
  const minLevel = useMemo(
    () => (headings.length ? Math.min(...headings.map((h) => h.level)) : 1),
    [headings],
  );

  const notesById = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);
  const outgoing = useMemo(() => {
    return ids.map((id) => {
      const target = notesById.get(id);
      return {
        id,
        title: target && !target.trashed ? target.title || tr('Untitled') : tr('Broken link'),
        broken: !target || target.trashed,
      };
    });
  }, [ids, notesById]);

  const backlinkItems = useMemo(
    () =>
      (backlinks || []).map((b) => ({
        id: b.id,
        title: b.title || tr('Untitled'),
        context: extractBacklinkContext(b.context || b.body, note?.id),
        line: b.line,
      })),
    [backlinks, note?.id],
  );

  const [suggestions, setSuggestions] = React.useState(null);
  React.useEffect(() => {
    if (!note?.id || note.isDraft || note.trashed) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      fold
        .command('note.suggest', { id: note.id, projectBooks })
        .then((items) => {
          if (!cancelled) setSuggestions({ id: note.id, items });
        })
        .catch(() => {
          if (!cancelled) setSuggestions(null);
        });
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [note?.id, note?.isDraft, note?.trashed, notes, projectBooks]);
  const suggested = useMemo(() => {
    if (!suggestions || suggestions.id !== note?.id) return [];
    const linked = new Set([...ids, ...backlinkItems.map((b) => b.id)]);
    return suggestions.items.filter((item) => !linked.has(item.id));
  }, [note?.id, suggestions, ids, backlinkItems]);
  const labels = {
    file: 'Same file',
    tag: 'Shared tag',
    incoming: 'Backlinks',
    outgoing: 'Outgoing Links',
    topic: 'Similar text',
    project: 'Same project',
  };

  const [hover, show] = React.useState(null);
  const [snippet, setSnippet] = React.useState('');
  React.useEffect(() => {
    setSnippet('');
    if (!hover) return;
    let active = true;
    const timer = setTimeout(() => {
      fold
        .command('note.get', { id: hover.id })
        .then((n) => {
          if (!active) return;
          const lines = n.body.split(/\r?\n/);
          const source = hover.line
            ? lines[hover.line - 1]
            : lines.find((s) => s.trim() && !s.startsWith('#'));
          setSnippet((source || n.body).slice(0, 1200));
        })
        .catch(() => {});
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [hover]);
  const hoverProps = (item) => ({
    onPointerEnter: (e) => {
      if (!item.broken) show({ ...item, top: e.currentTarget.getBoundingClientRect().top });
    },
    onPointerLeave: () => show(null),
    onClick: (e) => {
      if (!item.broken) openNote(item.id, item.line ? 'L' + item.line : undefined);
    },
  });
  return (
    <aside className="ed-inspector" aria-label={tr('Inspector')}>
      <header className="ed-inspector-header">
        <span>{tr('Inspector')}</span>
        <button
          type="button"
          className="ed-button"
          title={tr('Close')}
          aria-label={tr('Close')}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </header>

      <div className="ed-inspector-scroll">
        <section className="ed-inspector-section">
          <h3>
            <Hash size={12} />
            <span>{tr('Outline')}</span>
            {headings.length > 0 && <small>{headings.length}</small>}
          </h3>
          {headings.length ? (
            <nav className="ed-inspector-outline" aria-label={tr('Outline')}>
              {headings.map((h) => (
                <button
                  key={h.line + ':' + h.label}
                  type="button"
                  className={'ed-inspector-heading' + (currentHeadingLine === h.line ? ' active' : '')}
                  style={{ '--depth': Math.max(0, h.level - minLevel) }}
                  aria-current={currentHeadingLine === h.line ? 'location' : undefined}
                  title={h.label}
                  onClick={() => goTo('L' + h.line)}
                >
                  <span>{h.label}</span>
                </button>
              ))}
            </nav>
          ) : (
            <p className="ed-inspector-empty">{tr('No headings yet')}</p>
          )}
        </section>

        {backlinkItems.length > 0 && (
          <section className="ed-inspector-section">
            <h3>
              <CornerDownLeft size={12} />
              <span>{tr('Backlinks')}</span>
              <small>{backlinkItems.length}</small>
            </h3>
            <div className="ed-inspector-links">
              {backlinkItems.map((item) => (
                <button key={item.id} type="button" className="ed-inspector-link" {...hoverProps(item)}>
                  <strong>{item.title}</strong>
                  {item.context && <span className="ed-inspector-context">{item.context}</span>}
                </button>
              ))}
            </div>
          </section>
        )}

        {outgoing.length > 0 && (
          <section className="ed-inspector-section">
            <h3>
              <Link2 size={12} />
              <span>{tr('Outgoing Links')}</span>
              <small>{outgoing.length}</small>
            </h3>
            <div className="ed-inspector-links">
              {outgoing.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={'ed-inspector-link compact' + (item.broken ? ' broken' : '')}
                  disabled={item.broken}
                  {...hoverProps(item)}
                >
                  <strong>{item.title}</strong>
                  {!item.broken && <ArrowUpRight size={12} />}
                </button>
              ))}
            </div>
          </section>
        )}
        {suggested.length > 0 && (
          <section className="ed-inspector-section ed-suggestions">
            <h3>
              <Network size={12} />
              <span>{tr('Related notes')}</span>
              <small>{suggested.length}</small>
            </h3>
            <div className="ed-inspector-links">
              {suggested.map((item) => {
                const evidence = item.reasons.map(([key, value]) =>
                  [tr(labels[key]), value].filter(Boolean).join(' · '),
                );
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="ed-inspector-link"
                    title={evidence.join(' / ')}
                    {...hoverProps(item)}
                  >
                    <strong>{item.title || tr('Untitled')}</strong>
                    <span className="ed-inspector-context">{evidence.slice(0, 2).join(' / ')}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
        {!note.isDraft && !readonly && (
          <button className="ed-inspector-link compact" onClick={() => act('connections')}>
            {tr('Manage links…')}
          </button>
        )}
        <section className="ed-inspector-section">
          <h3>{tr('Document Stats')}</h3>
          {['createdAt', 'updatedAt'].map((field) =>
            note[field] ? (
              <div className="inspector-date" key={field}>
                <span>{tr(field === 'createdAt' ? 'Created at' : 'Updated at')}</span>
                <MetadataDateTime
                  field={field}
                  value={note[field]}
                  readonly={readonly}
                  onSubmit={(value) => onEdit({ [field]: value })}
                />
              </div>
            ) : null,
          )}
          {!note.isDraft && (
            <button className="ed-inspector-link compact" onClick={() => act('history')}>
              {tr('Revision History…')}
            </button>
          )}
        </section>
        <section className="ed-inspector-stats" aria-label={tr('Document Stats')}>
          <div className="ed-stat-tile">
            <strong>{stats.words.toLocaleString()}</strong>
            <span>{tr('Words')}</span>
          </div>
          <div className="ed-stat-tile">
            <strong>{stats.chars.toLocaleString()}</strong>
            <span>{tr('Characters')}</span>
          </div>
          <div className="ed-stat-tile">
            <strong>{stats.readMinutes > 0 ? tr('{min} min', { min: stats.readMinutes }) : '—'}</strong>
            <span>{tr('Read time')}</span>
          </div>
          <div className="ed-stat-tile">
            <strong>
              {stats.tasks.total > 0
                ? stats.tasks.checked + '/' + stats.tasks.total
                : stats.lines.toLocaleString()}
            </strong>
            <span>{stats.tasks.total > 0 ? tr('Tasks') : tr('Lines')}</span>
          </div>
        </section>
      </div>
      {hover &&
        snippet &&
        createPortal(
          <div className="link-peek" style={{ top: Math.max(50, Math.min(innerHeight - 240, hover.top)) }}>
            <strong>{hover.title}</strong>
            <p>{snippet}</p>
          </div>,
          document.querySelector('.desktop'),
        )}
    </aside>
  );
});
