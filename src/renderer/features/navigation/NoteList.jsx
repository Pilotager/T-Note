import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Filter,
  Notebook,
  PanelLeft,
  Pin,
  Search,
  SquarePen,
  X,
} from 'lucide-react';
import { getLocale, tr } from '../../lib/locale';
import { countMarkdownTasks } from '../../lib/markdown-helpers';
import { MotionSurface } from '../../components/MotionSurfaces';
import { formatRelativeTime, notebookPath, StateIcon } from './helpers';

function sectionLabelForNote(note, field, now) {
  if (note.pinned) return tr('Pinned');
  if (field === 'title') {
    const ch = (note.title || '').trim()[0];
    return ch ? ch.toLocaleUpperCase() : '#';
  }
  const ts = note[field] || note.updatedAt || note.createdAt || 0;
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return tr('Earlier');
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 86400000;
  if (ts >= startToday) return tr('Today');
  if (ts >= startToday - dayMs) return tr('Yesterday');
  if (ts >= startToday - 7 * dayMs) return tr('Previous 7 Days');
  if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth()) {
    return tr('Earlier This Month');
  }
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
}

export const NoteList = React.memo(function NoteList({
  db,
  rows,
  selected,
  activeId,
  scope,
  scopeName,
  sidebar,
  chooseNote,
  action,
  query,
  onQuery,
  global,
  onGlobal,
  sort,
  context,
  activity = [],
}) {
  const scrollRef = useRef(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(800);
  const large = rows.length > 120;
  const rowHeight = scope.startsWith('book:') ? 82 : 100;
  const start = large ? Math.max(0, Math.min(rows.length - 1, Math.floor(scrollTop / rowHeight) - 6)) : 0;
  const end = large ? Math.min(rows.length, start + Math.ceil(height / rowHeight) + 13) : rows.length;

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setHeight(el.clientHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    setScrollTop(0);
  }, [scope, query, sort.field, sort.desc]);

  const terms =
    query
      .match(/"[^"]+"|[^\s]+/g)
      ?.filter((t) => !t.startsWith('-') && !t.includes(':'))
      .map((t) => t.replace(/^"|"$/g, ''))
      .filter(Boolean) || [];

  function highlight(text) {
    if (!terms.length) return text;
    const lower = text.toLocaleLowerCase();
    const found = [];
    for (const term of terms) {
      let pos = 0;
      let index;
      while ((index = lower.indexOf(term.toLocaleLowerCase(), pos)) !== -1) {
        found.push([index, index + term.length]);
        pos = index + term.length;
      }
    }
    if (!found.length) return text;
    const pieces = [];
    let last = 0;
    for (const [l, r] of found.sort((a, b) => a[0] - b[0])) {
      if (l < last) continue;
      pieces.push(text.slice(last, l), <mark key={l}>{text.slice(l, r)}</mark>);
      last = r;
    }
    return [...pieces, text.slice(last)];
  }

  const tagById = useMemo(() => new Map(db.tags.map((t) => [t.id, t])), [db.tags]);
  const bookPathById = useMemo(() => {
    const map = new Map();
    for (const b of db.books) map.set(b.id, notebookPath(db.books, b.id));
    return map;
  }, [db.books]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const unreadSet = useMemo(() => new Set(db.prefs.agentUnread || []), [db.prefs.agentUnread]);
  const latestActivityByNote = useMemo(() => {
    const map = new Map();
    for (const event of activity) {
      if (
        event.id &&
        !map.has(event.id) &&
        ['read_note', 'create_note', 'update_note', 'patch_note'].includes(event.action)
      ) {
        map.set(event.id, event);
      }
    }
    return map;
  }, [activity]);
  const metricsCache = useRef(new WeakMap());
  function noteMetrics(n) {
    if (
      typeof n.excerpt === 'string' &&
      Number.isFinite(n.numOfTasks) &&
      Number.isFinite(n.numOfCheckedTasks)
    ) {
      return { total: n.numOfTasks, checked: n.numOfCheckedTasks, excerpt: n.excerpt };
    }
    const cached = metricsCache.current.get(n);
    if (cached) return cached;
    const { total, checked } = countMarkdownTasks(n.body);
    const excerpt = String(n.body || '')
      .split('\n')
      .filter((s) => s.trim())
      .join(' ')
      .slice(0, 250);
    const computed = { total, checked, excerpt };
    metricsCache.current.set(n, computed);
    return computed;
  }

  const now = new Date();
  const renderRow = (n, offset) => {
    const i = start + offset;
    const { total, checked, excerpt } = noteMetrics(n);
    const section = !large ? sectionLabelForNote(n, sort.field, now) : '';
    const prevSection = !large && i > 0 ? sectionLabelForNote(rows[i - 1], sort.field, now) : '';
    const showSection = !large && !n.pinned && section && section !== prevSection;
    const latest = latestActivityByNote.get(n.id);
    const since = latest ? Date.now() - latest.time : Infinity;
    const content = (
      <>
        {!large && n.pinned && (i === 0 || !rows[i - 1].pinned) && (
          <div className="pin-strip">
            <Pin size={11} /> {tr('Pinned')}
          </div>
        )}
        {showSection && <div className="note-section-header">{section}</div>}
        <button
          className={'note-row ' + (selectedSet.has(n.id) || activeId === n.id ? 'selected' : '')}
          data-note-id={n.id}
          data-draft={n.isDraft ? 'true' : undefined}
          style={large ? { height: rowHeight } : undefined}
          aria-current={activeId === n.id ? 'page' : undefined}
          draggable={!n.isDraft}
          onDragStart={(e) => {
            if (n.isDraft) return;
            e.dataTransfer.setData(
              'application/x-t-note-notes',
              JSON.stringify(selectedSet.has(n.id) ? selected : [n.id]),
            );
            e.dataTransfer.setData(
              'text/plain',
              '[' + (n.title || 'Untitled') + '](t-note://note/' + n.id + ')',
            );
          }}
          onClick={(e) => chooseNote(n.id, e)}
          onContextMenu={(e) => {
            if (n.isDraft) {
              e.preventDefault();
              return;
            }
            if (!selectedSet.has(n.id)) chooseNote(n.id, {});
            context(e, { type: 'note', id: n.id });
          }}
        >
          {since >= 0 && since < 1600 && (
            <i
              key={latest.action + latest.time}
              aria-hidden="true"
              className={'agent-flash ' + (latest.action === 'read_note' ? 'read' : 'write')}
              style={{ animationDelay: -since + 'ms' }}
            />
          )}
          {!scope.startsWith('book:') && (
            <div className="note-book">
              <Notebook />
              {bookPathById.get(n.bookId) || ''}
            </div>
          )}
          <strong>
            {unreadSet.has(n.id) && (
              <i className="unread" title={tr('Updated by an agent')} />
            )}
            {n.status !== 'none' && <StateIcon status={n.status} />}
            <span>{n.title ? highlight(n.title) : ''}</span>
          </strong>
          <div className="note-meta">
            <time title={new Date(n.updatedAt).toLocaleString(getLocale())}>
              {formatRelativeTime(n.updatedAt)}
            </time>
            {total > 0 && (
              <small className={'list-task-progress' + (checked === total ? ' completed' : '')}>
                <span className="list-task-bar" aria-hidden="true">
                  <span className="progress" style={{ width: (checked / total) * 28 + 'px' }} />
                  <span className="progress-remaining" />
                </span>
                {tr('{done} of {total}', { done: checked, total })}
              </small>
            )}
            {n.tagIds.map((tagId) => {
              const tag = tagById.get(tagId);
              return tag ? (
                <span className="mini-tag" key={tagId} style={{ '--tag': tag.color }}>
                  {tag.name}
                </span>
              ) : null;
            })}
          </div>
          <div className="excerpt">{excerpt ? highlight(excerpt) : ''}</div>
        </button>
      </>
    );
    if (large) {
      return (
        <div key={n.sessionKey || n.id} className="note-motion-row">
          {content}
        </div>
      );
    }
    return (
      <MotionSurface
        key={n.sessionKey || n.id}
        effect="note"
        layout="position"
        layoutDependency={i}
        className="note-motion-row"
      >
        {content}
      </MotionSurface>
    );
  };

  return (
    <section className="notepane pane" aria-label={tr('Note list')}>
      <header className={'macbar list-top ' + (!sidebar ? 'lights' : '')}>
        <MotionSurface
          as="button"
          layout="position"
          layoutDependency={sidebar}
          className="icon-button sidebar-toggle"
          aria-controls="workspace-sidebar"
          aria-expanded={sidebar}
          title={tr('Toggle Sidebar (⌘ /)')}
          aria-label={tr('Toggle Sidebar')}
          onClick={() => action('sidebar')}
        >
          <PanelLeft />
        </MotionSurface>
        <button
          className="scope-title"
          onClick={() => action('telescope', { source: 'books' })}
          title={scopeName}
        >
          <MotionSurface
            as="span"
            layout="position"
            layoutDependency={sidebar}
            className="scope-title-label"
          >
            {scope.startsWith('book:') ? <Notebook /> : null}
            <span>{scopeName}</span>
          </MotionSurface>
        </button>
        <button
          className="icon-button"
          aria-label={tr('New Note')}
          title={tr('New Note (⌘ N)')}
          onClick={() => action('newNote')}
        >
          <SquarePen />
        </button>
      </header>
      <div className="filter-box">
        <button
          title={global ? tr('Switch to current list') : tr('Search across all notebooks')}
          aria-label={tr('Switch search scope')}
          onClick={() => onGlobal(!global)}
        >
          {global ? <Search /> : <Filter />}
        </button>
        <input
          id="note-search"
          type="text"
          placeholder={global || scope === 'all' ? tr('Search') : tr('Filter')}
          aria-label={global ? tr('Search all notes') : tr('Filter notes')}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
        {query && (
          <button title={tr('Clear')} onClick={() => onQuery('')}>
            <X />
          </button>
        )}
      </div>
      <div className="sortbar">
        <button className="sort-chip" onClick={(e) => context(e, { type: 'sort' })}>
          {tr({ updatedAt: 'Date Updated', createdAt: 'Date Created', title: 'Title' }[sort.field])}{' '}
          {sort.desc ? <ArrowDown /> : <ArrowUp />}
        </button>
      </div>
      <div
        className="note-scroll"
        data-row-height={large ? rowHeight : undefined}
        tabIndex={0}
        ref={scrollRef}
        onScroll={large ? (e) => setScrollTop(e.currentTarget.scrollTop) : undefined}
      >
        {large && start > 0 && <div aria-hidden="true" style={{ height: start * rowHeight }} />}
        {large ? (
          rows.length ? (
            rows.slice(start, end).map(renderRow)
          ) : (
            <div className="list-empty">{query ? tr('No matching notes') : tr('No notes')}</div>
          )
        ) : (
          <AnimatePresence
            initial={false}
            mode="popLayout"
            key={JSON.stringify([scope, global, query, sort.field, sort.desc])}
          >
            {rows.length ? (
              rows.slice(start, end).map(renderRow)
            ) : (
              <div className="list-empty">{query ? tr('No matching notes') : tr('No notes')}</div>
            )}
          </AnimatePresence>
        )}
        {large && end < rows.length && (
          <div aria-hidden="true" style={{ height: (rows.length - end) * rowHeight }} />
        )}
      </div>
    </section>
  );
});
