import { layoutKey } from '../../lib/window-layout';
import { noteMarkdownLink } from '../../lib/note-links';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  Bookmark,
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
import { queryTerms } from '../../lib/catalog';
import { getLocale, tr } from '../../lib/locale';
import { countMarkdownTasks } from '../../lib/markdown-helpers';
import { useContentReveal } from '../../components/ContentMotion';
import { TaskProgressBar } from '../../components/TaskProgressBar';
import { MotionSurface } from '../../components/MotionSurfaces';
import { formatRelativeTime, notebookPath, StateIcon } from './helpers';

function sectionLabelForNote(note, field, now, hasQuery) {
  if (note.pinned) return tr('Pinned');
  if (field === 'relevance') {
    if (hasQuery) return '';
    field = 'updatedAt';
  }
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

const VIRTUAL_THRESHOLD = 60;
const PIN_STRIP_HEIGHT = 28;
const SECTION_HEADER_HEIGHT = 26;

function findItemAtOffset(items, offset) {
  let lo = 0;
  let hi = items.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].top + items[mid].height < offset) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export const NoteList = React.memo(function NoteList({
  db,
  rows,
  selected,
  activeId,
  scope,
  workspace,
  scopeName,
  sidebar,
  prefetch,
  chooseNote,
  action,
  query,
  onQuery,
  global,
  onGlobal,
  sort,
  onSort,
  searching,
  loadMore,
  ftsHits = null,
  ftsTruncated = false,
  context,
  activity = [],
}) {
  const scrollRef = useRef(null);
  useContentReveal(scrollRef, scope, !searching);
  const scrollFrame = useRef(0);
  const listKey = !global && !query ? JSON.stringify([workspace, scope, sort.field, sort.desc]) : null;
  const positions = useRef(null);
  if (!positions.current) {
    try {
      positions.current = new Map(JSON.parse(localStorage.getItem(layoutKey('t-note-list-positions')) || '[]'));
    } catch {
      positions.current = new Map();
    }
  }
  const restore = useRef(null);
  const [height, setHeight] = useState(800);
  const [visibleRange, setVisibleRange] = useState({ start: 0, end: 40 });
  const large = rows.length > VIRTUAL_THRESHOLD;
  const showPath = global || !scope.startsWith('book:') || rows.some((n) => n.bookId !== scope.slice(5));
  const rowHeight = showPath ? 100 : 82;
  const hasQuery = Boolean(query && query.trim());

  const {
    items: virtualItems,
    totalHeight,
    noteItemIndex,
  } = useMemo(() => {
    const now = new Date();
    const items = [];
    const noteIndex = new Map();
    let y = 0;
    let prevSection = '';
    for (let i = 0; i < rows.length; i++) {
      const n = rows[i];
      if (n.pinned && (i === 0 || !rows[i - 1].pinned)) {
        items.push({ kind: 'pin', key: 'pin-strip', top: y, height: PIN_STRIP_HEIGHT });
        y += PIN_STRIP_HEIGHT;
      }
      const section = sectionLabelForNote(n, sort.field, now, hasQuery);
      if (!n.pinned && section && section !== prevSection) {
        items.push({
          kind: 'section',
          key: 'sec:' + i + ':' + section,
          label: section,
          top: y,
          height: SECTION_HEADER_HEIGHT,
        });
        y += SECTION_HEADER_HEIGHT;
      }
      prevSection = section;
      noteIndex.set(n.id, items.length);
      items.push({ kind: 'note', key: n.sessionKey || n.id, note: n, top: y, height: rowHeight });
      y += rowHeight;
    }
    return { items, totalHeight: y, noteItemIndex: noteIndex };
  }, [rows, sort.field, rowHeight, hasQuery]);

  const computeRange = (scrollTop, viewportHeight) => {
    if (!large || !virtualItems.length) return { start: 0, end: virtualItems.length };
    const first = findItemAtOffset(virtualItems, scrollTop);
    const startIdx = Math.max(0, first - 6);
    const bottomEdge = scrollTop + viewportHeight;
    let endIdx = first;
    while (endIdx < virtualItems.length && virtualItems[endIdx].top < bottomEdge) endIdx++;
    return { start: startIdx, end: Math.min(virtualItems.length, endIdx + 8) };
  };

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    setHeight(el.clientHeight || 800);
    const observer = new ResizeObserver(() => setHeight(el.clientHeight || 800));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const list = scrollRef.current;
    if (!list || !rows.length) return;
    const saved = listKey && positions.current.get(listKey);
    restore.current = saved?.id || null;
    list.scrollTop = saved?.top || 0;
    setVisibleRange(computeRange(list.scrollTop, list.clientHeight || height));
  }, [listKey, query, !!rows.length]);

  useEffect(() => {
    const persist = () => {
      try {
        localStorage.setItem(layoutKey('t-note-list-positions'), JSON.stringify([...positions.current]));
      } catch {}
    };
    window.addEventListener('pagehide', persist);
    return () => {
      window.removeEventListener('pagehide', persist);
      persist();
    };
  }, []);

  useLayoutEffect(() => {
    if (!large) return;
    const top = scrollRef.current?.scrollTop || 0;
    const next = computeRange(top, height);
    setVisibleRange((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
  }, [large, virtualItems.length, height]);

  useLayoutEffect(() => {
    return () => cancelAnimationFrame(scrollFrame.current);
  }, []);

  useEffect(() => {
    if (!activeId || !scrollRef.current || !noteItemIndex.has(activeId)) return;
    if (restore.current === activeId) return;
    restore.current = null;
    const list = scrollRef.current;
    const existing = list.querySelector('[data-note-id="' + CSS.escape(activeId) + '"]');
    if (existing) {
      const listRect = list.getBoundingClientRect();
      const rowRect = existing.getBoundingClientRect();
      if (rowRect.top < listRect.top || rowRect.bottom > listRect.bottom) {
        existing.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (large) {
      const idx = noteItemIndex.get(activeId);
      if (idx != null) {
        const item = virtualItems[idx];
        if (item.top < list.scrollTop) {
          list.scrollTop = Math.max(0, item.top - 16);
        } else if (item.top + item.height > list.scrollTop + list.clientHeight) {
          list.scrollTop = Math.max(0, item.top + item.height - list.clientHeight + 16);
        }
      }
    }
    // A body fetch or a metadata refresh must not snap a manually scrolled list back.
  }, [activeId, large, listKey, noteItemIndex.has(activeId)]);

  const start = large ? Math.min(visibleRange.start, virtualItems.length) : 0;
  const end = large ? Math.min(visibleRange.end, virtualItems.length) : virtualItems.length;

  const handleScroll = large
    ? () => {
        if (scrollFrame.current) return;
        scrollFrame.current = requestAnimationFrame(() => {
          scrollFrame.current = 0;
          const el = scrollRef.current;
          if (!el) return;
          const next = computeRange(el.scrollTop, el.clientHeight || height);
          setVisibleRange((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
        });
      }
    : undefined;

  const terms = useMemo(
    () =>
      queryTerms(String(query || ''))
        .filter((t) => !t.exclude && (t.field === null || t.field === 'title' || t.field === 'body'))
        .map((t) => t.value)
        .filter(Boolean),
    [query],
  );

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
        [
          'read_note',
          'create_note',
          'update_note',
          'patch_note',
          'update_section',
          'toggle_task',
          'batch_update_notes',
        ].includes(event.action)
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

  const renderItem = (item) => {
    if (item.kind === 'pin') {
      return (
        <div key={item.key} className="pin-strip">
          <Pin size={11} /> {tr('Pinned')}
        </div>
      );
    }
    if (item.kind === 'section') {
      return (
        <div key={item.key} className="note-section-header">
          {item.label}
        </div>
      );
    }
    const n = item.note;
    const { total, checked, excerpt } = noteMetrics(n);
    const ftsSnippet = hasQuery ? ftsHits?.get(n.id)?.snippet : '';
    const displayExcerpt = ftsSnippet || excerpt;
    const latest = latestActivityByNote.get(n.id);
    const since = latest ? Date.now() - latest.time : Infinity;
    const content = (
      <button
        className={'note-row ' + (selectedSet.has(n.id) || activeId === n.id ? 'selected' : '')}
        data-note-id={n.id}
        data-draft={n.isDraft ? 'true' : undefined}
        style={large ? { height: rowHeight } : undefined}
        aria-current={activeId === n.id ? 'page' : undefined}
        draggable={!n.isDraft}
        onDragStart={(e) => {
          if (n.isDraft) return;
          const ids = selectedSet.has(n.id) ? selected : [n.id];
          const byId = new Map(rows.map((row) => [row.id, row]));
          const dragged = ids.map((id) => byId.get(id)).filter((row) => row && !row.isDraft);
          e.dataTransfer.effectAllowed = 'copyMove';
          e.dataTransfer.setData('application/x-t-note-notes', JSON.stringify(dragged.map((row) => row.id)));
          const markdown = dragged.map((row) => noteMarkdownLink(row)).join('\n');
          e.dataTransfer.setData('text/plain', markdown);
          e.dataTransfer.setData('text/markdown', markdown);
        }}
        onPointerEnter={() => prefetch?.(n)}
        onPointerLeave={() => prefetch?.(null)}
        onClick={(e) => chooseNote(n.id, e)}
        onAuxClick={(e) => {
          if (e.button === 1 && !n.isDraft && !n.trashed) {
            e.preventDefault();
            action('openInTab', { id: n.id });
          }
        }}
        onContextMenu={(e) => {
          if (n.isDraft) {
            e.preventDefault();
            return;
          }
          if (!selectedSet.has(n.id)) chooseNote(n.id, {});
          context(e, { type: 'note', id: n.id, originId: activeId });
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
        {showPath && (
          <div className="note-book">
            <span
              role="link"
              tabIndex={0}
              title={bookPathById.get(n.bookId)}
              onClick={(event) => {
                event.stopPropagation();
                action('openBook', { id: n.bookId });
              }}
              onKeyDown={(event) => {
                if (['Enter', ' '].includes(event.key)) {
                  event.preventDefault();
                  event.stopPropagation();
                  action('openBook', { id: n.bookId });
                }
              }}
            >
              <Notebook />
              {bookPathById.get(n.bookId) || ''}
            </span>
          </div>
        )}
        <strong>
          {unreadSet.has(n.id) && <i className="unread" title={tr('Updated by an agent')} />}
          {n.status !== 'none' && <StateIcon status={n.status} />}
          <span>{n.title ? highlight(n.title) : ''}</span>
        </strong>
        <div className="note-meta">
          <time title={new Date(n.updatedAt).toLocaleString(getLocale())}>
            {formatRelativeTime(n.updatedAt)}
          </time>
          {total > 0 && (
            <small className={'list-task-progress' + (checked === total ? ' completed' : '')}>
              <TaskProgressBar compact total={total} checked={checked} />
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
        <div className="excerpt">{displayExcerpt ? highlight(displayExcerpt) : ''}</div>
      </button>
    );
    if (large) {
      return (
        <div key={item.key} className="note-motion-row">
          {content}
        </div>
      );
    }
    return (
      <MotionSurface key={item.key} effect="note" className="note-motion-row">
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
          <MotionSurface as="span" layout="position" layoutDependency={sidebar} className="scope-title-label">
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
          list="note-search-options"
          autoComplete="off"
          type="text"
          placeholder={global || scope === 'all' ? tr('Search') : tr('Filter')}
          aria-label={global ? tr('Search all notes') : tr('Filter notes')}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
        <datalist id="note-search-options">
          {[
            ...new Set([
              ...JSON.parse(localStorage.getItem('t-note-search-history') || '[]'),
              'body:',
              'title:',
              'is:recent',
              'has:tasks',
              'has:attachment',
              'has:broken',
              'status:active',
              ...db.tags.map((t) => 'tag:"' + t.name + '"'),
              ...db.books.map((b) => 'book:"' + b.name + '"'),
            ]),
          ].map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        {query && (
          <button title={tr('Save Search')} aria-label={tr('Save Search')} onClick={() => action('saveView')}>
            <Bookmark />
          </button>
        )}
        {query && (
          <button title={tr('Clear')} aria-label={tr('Clear')} onClick={() => onQuery('')}>
            <X />
          </button>
        )}
      </div>
      <div className="sortbar">
        <button className="sort-chip" onClick={(e) => context(e, { type: 'sort' })}>
          {tr(
            {
              updatedAt: 'Date Updated',
              createdAt: 'Date Created',
              title: 'Title',
              relevance: 'Relevance',
            }[sort.field] || 'Date Updated',
          )}{' '}
          {sort.desc ? <ArrowDown /> : <ArrowUp />}
        </button>
        {hasQuery && ftsHits && ftsHits.size > 0 && sort.field !== 'relevance' && onSort && (
          <button
            className="sort-chip relevance-chip"
            onClick={() => onSort({ field: 'relevance', desc: true })}
          >
            {tr('Relevance')}
          </button>
        )}
      </div>
      <div
        className="note-scroll"
        data-row-height={large ? rowHeight : undefined}
        tabIndex={0}
        ref={scrollRef}
        onScroll={(event) => {
          if (listKey && activeId) {
            const memory = positions.current;
            memory.delete(listKey);
            memory.set(listKey, { top: event.currentTarget.scrollTop, id: activeId });
            if (memory.size > 200) memory.delete(memory.keys().next().value);
          }
          handleScroll?.();
        }}
      >
        {large && start > 0 && virtualItems[start] && (
          <div aria-hidden="true" style={{ height: virtualItems[start].top }} />
        )}
        {large ? (
          virtualItems.length ? (
            virtualItems.slice(start, end).map(renderItem)
          ) : (
            <div className="list-empty">
              {searching ? tr('Searching…') : query ? tr('No matching notes') : tr('No notes')}
            </div>
          )
        ) : (
          <AnimatePresence
            initial={false}
            mode="popLayout"
            key={JSON.stringify([scope, global, sort.field, sort.desc])}
          >
            {virtualItems.length ? (
              virtualItems.map(renderItem)
            ) : (
              <div className="list-empty">
                {searching ? tr('Searching…') : query ? tr('No matching notes') : tr('No notes')}
              </div>
            )}
          </AnimatePresence>
        )}
        {large && end < virtualItems.length && virtualItems[end - 1] && (
          <div
            aria-hidden="true"
            style={{
              height: Math.max(0, totalHeight - (virtualItems[end - 1].top + virtualItems[end - 1].height)),
            }}
          />
        )}
        {hasQuery && ftsTruncated && (
          <div className="list-truncated">
            <button onClick={loadMore}>{tr('Load more results')}</button>
          </div>
        )}
      </div>
    </section>
  );
});
