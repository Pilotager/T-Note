import React, { useMemo } from 'react';
import { ArrowUpRight, CornerDownLeft, Hash, Link2, X } from 'lucide-react';
import { tr } from '../../lib/locale';
import { scanNoteOutline } from '../workspace/telescope';
import {
  activeHeadingLine,
  computeDocumentStats,
  extractBacklinkContext,
  extractOutgoingNoteIds,
} from './inspector-helpers';

export const EditorInspector = React.memo(function EditorInspector({
  note,
  body,
  notes,
  backlinks,
  activeLine,
  openNote,
  goTo,
  onClose,
}) {
  const stats = useMemo(() => computeDocumentStats(body), [body]);
  const headings = useMemo(() => scanNoteOutline(body).filter((item) => !item.task), [body]);
  const currentHeadingLine = useMemo(
    () => activeHeadingLine(headings, activeLine),
    [headings, activeLine],
  );
  const minLevel = useMemo(
    () => (headings.length ? Math.min(...headings.map((h) => h.level)) : 1),
    [headings],
  );

  const notesById = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);
  const outgoing = useMemo(() => {
    const ids = extractOutgoingNoteIds(body, note?.id);
    return ids.map((id) => {
      const target = notesById.get(id);
      return {
        id,
        title: target && !target.trashed ? target.title || tr('Untitled') : tr('Broken link'),
        broken: !target || target.trashed,
      };
    });
  }, [body, note?.id, notesById]);

  const backlinkItems = useMemo(
    () =>
      (backlinks || []).map((b) => ({
        id: b.id,
        title: b.title || tr('Untitled'),
        context: extractBacklinkContext(b.context||b.body,note?.id),line:b.line,
      })),
    [backlinks, note?.id],
  );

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
            <strong>
              {stats.readMinutes > 0 ? tr('{min} min', { min: stats.readMinutes }) : '—'}
            </strong>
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
                  className={
                    'ed-inspector-heading' + (currentHeadingLine === h.line ? ' active' : '')
                  }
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

        <section className="ed-inspector-section">
          <h3>
            <CornerDownLeft size={12} />
            <span>{tr('Backlinks')}</span>
            {backlinkItems.length > 0 && <small>{backlinkItems.length}</small>}
          </h3>
          {backlinkItems.length ? (
            <div className="ed-inspector-links">
              {backlinkItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="ed-inspector-link"
                  onClick={() => openNote(item.id,item.line?'L'+item.line:null)}
                >
                  <strong>{item.title}</strong>
                  {item.context && <span className="ed-inspector-context">{item.context}</span>}
                </button>
              ))}
            </div>
          ) : (
            <p className="ed-inspector-empty">{tr('No backlinks')}</p>
          )}
        </section>

        <section className="ed-inspector-section">
          <h3>
            <Link2 size={12} />
            <span>{tr('Outgoing Links')}</span>
            {outgoing.length > 0 && <small>{outgoing.length}</small>}
          </h3>
          {outgoing.length ? (
            <div className="ed-inspector-links">
              {outgoing.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={'ed-inspector-link compact' + (item.broken ? ' broken' : '')}
                  disabled={item.broken}
                  onClick={() => !item.broken && openNote(item.id)}
                >
                  <strong>{item.title}</strong>
                  {!item.broken && <ArrowUpRight size={12} />}
                </button>
              ))}
            </div>
          ) : (
            <p className="ed-inspector-empty">{tr('No outgoing links')}</p>
          )}
        </section>
      </div>
    </aside>
  );
});
