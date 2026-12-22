import { CalendarDays, ListChecks, FolderSearch, Bookmark } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  ChevronRight,
  CirclePlus,
  Cloud,
  FolderInput,
  Search,
  Settings,
  SquareMenu,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { bookName, tr } from '../../lib/locale';
import { MotionSurface, useReducedWorkspaceMotion } from '../../components/MotionSurfaces';
import { AgentPanel } from './AgentPanel';
import { NotebookIcon } from '../../components/NotebookIcon';
import { bookBranch, StateIcon, statuses } from './helpers';

function dropPosition(event, book) {
  if (!book) return 'inside';
  const rect = event.currentTarget.getBoundingClientRect();
  const fraction = (event.clientY - rect.top) / rect.height;
  return fraction < 0.25 ? 'before' : fraction > 0.75 ? 'after' : 'inside';
}

function RailShortcut({ icon: Icon, children, onClick, title }) {
  return (
    <div className="navline">
      <button className="railitem rail-shortcut" title={title} onClick={onClick}>
        <Icon />
        <span>{children}</span>
      </button>
    </div>
  );
}

function NavigationGroup({ id, open, children }) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <MotionSurface key={id} id={id} effect="navigationGroup" className="nav-group">
          <div className="nav-group-content">{children}</div>
        </MotionSurface>
      )}
    </AnimatePresence>
  );
}

export const Rail = React.memo(function Rail({
  db,
  scope,
  choose,
  workspace,
  changeWorkspace,
  action,
  collapsed,
  toggle,
  context,
  syncLabel,
  activity,
  sessions,
}) {
  const { notes, childrenByParent, bookCounts, statusCounts, tagCounts, trashCount } = useMemo(() => {
    const pool = workspace ? bookBranch(db.books, workspace) : null;
    const notes = db.notes.filter((n) => !n.trashed && (!pool || pool.has(n.bookId)));
    const childrenByParent = new Map(),
      bookCounts = new Map(),
      statusCounts = new Map(),
      tagCounts = new Map();
    for (const book of db.books) {
      const parent = book.parentId || null;
      if (!childrenByParent.has(parent)) childrenByParent.set(parent, []);
      childrenByParent.get(parent).push(book);
    }
    for (const note of notes) {
      bookCounts.set(note.bookId, (bookCounts.get(note.bookId) || 0) + 1);
      statusCounts.set(note.status, (statusCounts.get(note.status) || 0) + 1);
      for (const id of note.tagIds) tagCounts.set(id, (tagCounts.get(id) || 0) + 1);
    }
    return {
      notes,
      childrenByParent,
      bookCounts,
      statusCounts,
      tagCounts,
      trashCount: db.notes.filter((n) => n.trashed).length,
    };
  }, [db.books, db.notes, workspace]);
  const booksLayoutKey = useMemo(
    () => db.books.map((b) => b.id + ':' + (b.parentId || '')).join('|'),
    [db.books],
  );
  const [dropTarget, setDropTarget] = useState(null);
  const reduced = useReducedWorkspaceMotion();
  const draggedBranch = useRef(null);
  useEffect(() => {
    const reset = () => {
      setDropTarget(null);
      draggedBranch.current = null;
    };
    window.addEventListener('dragend', reset);
    window.addEventListener('drop', reset);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('dragend', reset);
      window.removeEventListener('drop', reset);
      window.removeEventListener('blur', reset);
    };
  }, []);
  const enteredWorkspace = Boolean(workspace);
  const navigationTransition = {
    initial: { opacity: 0, x: enteredWorkspace ? 18 : -18 },
    animate: { opacity: 1, x: 0 },
    exit: { opacity: 0, x: enteredWorkspace ? 0 : -18 },
    transition: { duration: 0.18, ease: [0.22, 0.75, 0.25, 1] },
  };

  const row = (key, name, icon, count, ctx, indent = 0, extra = null) => {
    const isBook = key.startsWith('book:');
    const dropZone = dropTarget?.key === key ? dropTarget.zone : null;
    return (
      <MotionSurface
        effect="row"
        layout="position"
        layoutDependency={booksLayoutKey}
        key={key}
        className={'navline ' + (scope === key ? 'picked' : '') + (dropZone ? ' drop-' + dropZone : '')}
        onContextMenu={ctx ? (e) => context(e, ctx) : undefined}
        onDragOver={
          isBook
            ? (e) => {
                const types = Array.from(e.dataTransfer.types);
                const book = types.includes('application/x-t-note-book');
                if (!book && !types.includes('application/x-t-note-notes')) return;
                if (book && draggedBranch.current?.has(key.slice(5))) {
                  e.dataTransfer.dropEffect = 'none';
                  setDropTarget(null);
                  return;
                }
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                const scroller = e.currentTarget.closest('.rail-scroll');
                if (scroller) {
                  const edge = scroller.getBoundingClientRect();
                  const dy =
                    Math.max(0, 40 - (edge.bottom - e.clientY)) - Math.max(0, 40 - (e.clientY - edge.top));
                  if (dy) scroller.scrollBy(0, dy);
                }
                const zone = dropPosition(e, book);
                setDropTarget((prev) =>
                  prev?.key === key && prev.zone === zone ? prev : { key, zone, name },
                );
              }
            : undefined
        }
        onDragLeave={
          isBook
            ? (e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) {
                  setDropTarget((prev) => (prev?.key === key ? null : prev));
                }
              }
            : undefined
        }
        onDrop={
          isBook
            ? (e) => {
                e.preventDefault();
                setDropTarget(null);
                const ids = e.dataTransfer.getData('application/x-t-note-notes');
                const book = e.dataTransfer.getData('application/x-t-note-book');
                if (ids) {
                  try {
                    const parsed = JSON.parse(ids);
                    if (Array.isArray(parsed) && parsed.length) {
                      action('dropNotes', { ids: parsed, bookId: key.slice(5) });
                    }
                  } catch {}
                }
                if (book && !bookBranch(db.books, book).has(key.slice(5))) {
                  const zone = dropPosition(e, true);
                  action('dropBook', {
                    id: book,
                    parentId: key.slice(5),
                    sibling: zone === 'inside' ? null : key.slice(5),
                    after: zone === 'after',
                  });
                }
              }
            : undefined
        }
      >
        {scope === key && (
          <motion.span
            className="rail-selection"
            aria-hidden="true"
            layoutId={reduced ? undefined : 'rail-selection-' + (workspace || 'root')}
            transition={{ duration: reduced ? 0 : 0.17, ease: [0.22, 0.75, 0.25, 1] }}
          />
        )}
        {extra}
        <button
          className="railitem"
          data-scope={key}
          style={indent ? { '--rail-indent': indent + 'px' } : undefined}
          onClick={() => choose(key)}
          draggable={key.startsWith('book:')}
          onDragStart={
            key.startsWith('book:')
              ? (e) => {
                  draggedBranch.current = bookBranch(db.books, key.slice(5));
                  e.dataTransfer.setData('application/x-t-note-book', key.slice(5));
                  e.dataTransfer.setData('text/plain', name);
                }
              : undefined
          }
        >
          {icon}
          <span>{key.startsWith('tag:') || key.startsWith('book:') ? name : tr(name)}</span>
          {count !== undefined && <small>{count}</small>}
        </button>
      </MotionSurface>
    );
  };

  const heading = (key, label, tools) => (
    <div key={key} className="nav-heading">
      <button
        className="section-name"
        aria-expanded={!collapsed[key]}
        aria-controls={'rail-group-' + key}
        onClick={() => toggle(key)}
      >
        {tr(label)}
      </button>
      <div>
        {tools}
        {key !== 'books' && (
          <button
            className="section-toggle"
            aria-label={tr('Toggle {name}', { name: tr(label) })}
            aria-expanded={!collapsed[key]}
            aria-controls={'rail-group-' + key}
            onClick={() => toggle(key)}
          >
            <ChevronRight />
          </button>
        )}
      </div>
    </div>
  );

  function branch(parent, depth) {
    return (childrenByParent.get(parent) || []).flatMap((b) => {
      const children = childrenByParent.has(b.id);
      const key = 'book:' + b.id;
      return [
        row(
          key,
          bookName(b),
          <NotebookIcon name={b.icon} />,
          bookCounts.get(b.id) || 0,
          { type: 'book', id: b.id },
          14 + depth * 13,
          children ? (
            <button
              className="disclose"
              aria-expanded={!collapsed[key]}
              aria-controls={'rail-group-' + key}
              style={{ left: 4 + depth * 13 }}
              title={tr('Toggle {name}', { name: bookName(b) })}
              onClick={() => toggle(key)}
            >
              <ChevronRight />
            </button>
          ) : null,
        ),
        children && (
          <NavigationGroup key={'children:' + b.id} id={'rail-group-' + key} open={!collapsed[key]}>
            {!collapsed[key] && branch(b.id, depth + 1)}
          </NavigationGroup>
        ),
      ];
    });
  }

  return (
    <aside id="workspace-sidebar" className="rail pane" aria-label={tr('Navigation')}>
      <header className="macbar rail-top">
        <button
          className="icon-button"
          title={tr('Preferences')}
          aria-label={tr('Preferences')}
          onClick={() => action('preferences')}
        >
          <Settings />
        </button>
      </header>
      <div className="rail-scroll">
        <AnimatePresence initial={false} mode="popLayout">
          <MotionSurface key={workspace || 'root'} effect={navigationTransition} className="rail-navigation">
            <div className="rail-navigation-content">
              {workspace && (
                <button
                  key="workspace-header"
                  className="workspace-heading"
                  onClick={() => changeWorkspace(null)}
                  title={tr('Leave Workspace')}
                >
                  <BookOpen />
                  <ChevronRight />
                  {bookName(db.books.find((b) => b.id === workspace))}
                </button>
              )}
              {row('all', 'All Notes', <SquareMenu />, notes.length)}
              <RailShortcut icon={ListChecks} onClick={() => action('tasks')}>
                {tr('Task Center')}
              </RailShortcut>
              <RailShortcut icon={CalendarDays} onClick={() => action('daily')}>
                {tr('Open Daily Note')}
              </RailShortcut>
              <RailShortcut icon={FolderSearch} onClick={() => action('views')}>
                {tr('Smart Notebooks')}
              </RailShortcut>
              {db.prefs.savedSearches?.map((v) => (
                <RailShortcut
                  key={v.name}
                  icon={Bookmark}
                  title={v.query}
                  onClick={() => action('runView', v)}
                >
                  {v.name}
                </RailShortcut>
              ))}
              {heading(
                'books',
                'Notebooks',
                <>
                  <button
                    title={tr('Find Notebook')}
                    aria-label={tr('Find Notebook')}
                    onClick={() => action('telescope', { source: 'books' })}
                  >
                    <Search />
                  </button>
                  <button
                    title={tr('New Notebook')}
                    aria-label={tr('New Notebook')}
                    onClick={() => action('newBook', { parentId: workspace })}
                  >
                    <CirclePlus />
                  </button>
                </>,
              )}
              <NavigationGroup id="rail-group-books" open={!collapsed.books}>
                {!collapsed.books && branch(workspace || null, 0)}
              </NavigationGroup>
              {heading('status', 'Status')}
              <NavigationGroup id="rail-group-status" open={!collapsed.status}>
                {!collapsed.status &&
                  Object.entries(statuses).map(([key, name]) =>
                    row(
                      'status:' + key,
                      name,
                      <StateIcon status={key} />,
                      statusCounts.get(key) || 0,
                      null,
                      13,
                    ),
                  )}
              </NavigationGroup>
              {heading(
                'tags',
                'Tags',
                <button
                  title={tr('Find Tag')}
                  aria-label={tr('Find Tag')}
                  onClick={() => action('telescope', { source: 'tags' })}
                >
                  <Search />
                </button>,
              )}
              <NavigationGroup id="rail-group-tags" open={!collapsed.tags}>
                {!collapsed.tags &&
                  db.tags
                    .filter((t) => !workspace || tagCounts.has(t.id))
                    .map((t) =>
                      row(
                        'tag:' + t.id,
                        t.name,
                        <i className="tagdot" style={{ '--tag': t.color }} />,
                        tagCounts.get(t.id) || 0,
                        { type: 'tag', id: t.id },
                        13,
                      ),
                    )}
              </NavigationGroup>
              {row('trash', 'Trash', <Trash2 />, trashCount)}
            </div>
          </MotionSurface>
        </AnimatePresence>
      </div>
      <AgentPanel db={db} action={action} sessions={sessions} activity={activity} />
      <button
        className="sync-status"
        onClick={() => action('preferences', { tab: 'sync' })}
        title={tr('Synchronization settings')}
      >
        {dropTarget ? <FolderInput /> : syncLabel ? <Cloud /> : <WifiOff />}
        {dropTarget ? (
          <span className="drop-description" role="status">
            {tr(
              { inside: 'Move to {name}', before: 'Place above {name}', after: 'Place below {name}' }[
                dropTarget.zone
              ],
              { name: dropTarget.name },
            )}
          </span>
        ) : syncLabel === 'Syncing' ? (
          <span className="sync-in-progress">{tr('Syncing')}</span>
        ) : (
          tr(syncLabel || 'Local only')
        )}
      </button>
    </aside>
  );
});
