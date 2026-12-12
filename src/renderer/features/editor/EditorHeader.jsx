import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Book,
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  EllipsisVertical,
  Eye,
  Hash,
  Maximize2,
  Minimize2,
  PanelRight,
  TextCursorInput,
  Pencil,
  Pin,
} from 'lucide-react';
import { tr } from '../../lib/locale';
import { flattenBookTree } from '../../lib/notebooks';
import { TagChoices } from '../../components/ControlKeys';
import { MotionSurface } from '../../components/MotionSurfaces';
import { statuses } from './constants';
import { Button, Menu } from './EditorPrimitives';

function BookTreeMenu({ books, currentId, onPick, onClose }) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState({});
  const tree = useMemo(() => flattenBookTree(books), [books]);
  const q = query.trim().toLowerCase();

  const visible = useMemo(() => {
    if (q) {
      return tree.filter(
        (node) => node.name.toLowerCase().includes(q) || node.path.toLowerCase().includes(q),
      );
    }
    const hidden = new Set();
    return tree.filter((node) => {
      if (node.parentId && (collapsed[node.parentId] || hidden.has(node.parentId))) {
        hidden.add(node.book.id);
        return false;
      }
      return true;
    });
  }, [tree, collapsed, q]);

  return (
    <Menu key="books" name="books">
      <h4>{tr('Move to Notebook')}</h4>
      <input
        type="text"
        className="ed-book-filter"
        aria-label={tr('Filter notebooks…')}
        placeholder={tr('Filter notebooks…')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.isComposing || e.keyCode === 229) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          } else if (e.key === 'Enter' && visible.length) {
            e.preventDefault();
            onPick(visible[0].book.id);
          }
        }}
      />
      <div className="ed-book-tree" role="tree">
        {visible.length ? (
          visible.map((node) => {
            const isCollapsed = !!collapsed[node.book.id];
            const isCurrent = node.book.id === currentId;
            return (
              <div
                key={node.book.id}
                role="treeitem"
                aria-expanded={node.hasChildren ? !isCollapsed : undefined}
                aria-selected={isCurrent}
                className={
                  'ed-book-row' + (isCurrent ? ' current' : '') + (node.depth > 0 && !q ? ' nested' : '')
                }
                style={!q && node.depth > 0 ? { '--book-depth': node.depth } : undefined}
              >
                {!q &&
                  (node.hasChildren ? (
                    <button
                      type="button"
                      className="ed-book-toggle"
                      aria-label={isCollapsed ? tr('Expand') : tr('Collapse')}
                      onClick={(e) => {
                        e.stopPropagation();
                        setCollapsed((prev) => ({ ...prev, [node.book.id]: !prev[node.book.id] }));
                      }}
                    >
                      <ChevronRight className={isCollapsed ? '' : 'open'} />
                    </button>
                  ) : (
                    <span className="ed-book-leaf-spacer" aria-hidden="true" />
                  ))}
                <button
                  type="button"
                  className="ed-book-pick"
                  title={node.path}
                  onClick={() => onPick(node.book.id)}
                >
                  <Book />
                  <span className="ed-book-label">{q ? node.path : node.name}</span>
                  {isCurrent && <Check className="ed-book-check" />}
                </button>
              </div>
            );
          })
        ) : (
          <p>{tr('No matching notebooks')}</p>
        )}
      </div>
    </Menu>
  );
}

export function EditorHeader({
  note,
  books,
  book,
  statusId,
  statusName,
  StatusIcon,
  chosenTags,
  matchingTags,
  tagInput,
  setTagInput,
  addTag,
  panel,
  setPanel,
  togglePanel,
  mode,
  onMode,
  focusMode,
  onFocusMode,
  readonly,
  titleInput,
  chipKeys,
  onEdit,
  act,
  command,
  canBack = true,
  canForward = true,
  inspectorOpen = false,
  onToggleInspector,
  onToggleLive,
  prefs = {},
}) {
  const [composingTitle, setComposingTitle] = useState(null);
  const titleComposingRef = useRef(false);
  useEffect(() => {
    titleComposingRef.current = false;
    setComposingTitle(null);
  }, [note?.id]);

  return (
    <>
      <div className="ed-top drag">
        <div className="ed-top-start">
          <Button
            label={focusMode ? tr('Exit distraction free mode') : tr('Distraction free mode')}
            active={focusMode}
            onClick={() => onFocusMode?.(!focusMode)}
          >
            {focusMode ? <Minimize2 /> : <Maximize2 />}
          </Button>
          <Button label={tr('Back')} disabled={!canBack} onClick={() => act('back')}>
            <ArrowLeft />
          </Button>
          <Button label={tr('Forward')} disabled={!canForward} onClick={() => act('forward')}>
            <ArrowRight />
          </Button>
        </div>
        <div className="ed-modes" aria-label={tr('View mode')}>
          {[
            ['edit', 'Editor', Pencil],
            ['split', 'Side-by-side', Columns2],
            ['preview', 'Preview', Eye],
          ].map(([id, label, Icon]) => (
            <Button
              key={id}
              label={tr(label)}
              active={mode === id}
              data-view={id}
              aria-pressed={mode === id}
              onClick={() => onMode(id)}
            >
              <Icon />
            </Button>
          ))}
        </div>
        <div className="ed-top-end">
          <Button
            label={tr('Live Preview')}
            active={!!prefs.livePreview}
            aria-pressed={!!prefs.livePreview}
            onClick={() => {
              if (mode === 'preview') onMode('edit');
              onToggleLive();
            }}
          >
            <TextCursorInput />
          </Button>
          <button
            type="button"
            className="ed-button ed-menu-trigger"
            title={tr('Table of contents')}
            aria-label={tr('Table of contents')}
            onClick={() => command('outline')}
          >
            <Hash />
          </button>
          <button
            type="button"
            className={'ed-button' + (inspectorOpen ? ' active' : '')}
            title={tr('Toggle Inspector (⌘⇧I)')}
            aria-label={tr('Toggle Inspector')}
            aria-pressed={inspectorOpen}
            onClick={() => onToggleInspector?.()}
          >
            <PanelRight />
          </button>
          <button
            type="button"
            className="ed-button ed-menu-trigger ed-note-actions-trigger"
            title={tr('Note actions (⌘J)')}
            aria-label={tr('Note actions')}
            aria-haspopup="menu"
            aria-expanded={panel === 'actions'}
            aria-controls={panel === 'actions' ? 'note-actions-menu' : undefined}
            onClick={() => togglePanel('actions')}
          >
            <EllipsisVertical />
          </button>
        </div>
      </div>
      <div className="ed-titlebar">
        {note.pinned && <Pin size={16} />}
        <input
          ref={titleInput}
          className="ed-title"
          aria-label={tr('Note title')}
          placeholder={tr('Untitled')}
          value={composingTitle !== null ? composingTitle : note.title || ''}
          readOnly={readonly}
          onCompositionStart={(e) => {
            titleComposingRef.current = true;
            setComposingTitle(e.currentTarget.value);
          }}
          onCompositionEnd={(e) => {
            titleComposingRef.current = false;
            const next = e.currentTarget.value;
            setComposingTitle(null);
            if (next !== (note.title || '')) onEdit({ title: next });
          }}
          onChange={(e) => {
            if (titleComposingRef.current || e.nativeEvent?.isComposing) {
              setComposingTitle(e.target.value);
              return;
            }
            onEdit({ title: e.target.value });
          }}
        />
      </div>
      <div className="ed-meta" ref={chipKeys}>
        <div className="ed-relative">
          <button
            disabled={readonly}
            className="ed-pill ed-menu-trigger"
            data-book-pill={book?.id || ''}
            title={tr('Move to notebook')}
            onClick={() => togglePanel('books')}
          >
            <Book />
            <span>{book?.name || tr('Notebook')}</span>
            <ChevronDown className="ed-caret" />
          </button>
          <AnimatePresence initial={false}>
            {panel === 'books' && (
              <BookTreeMenu
                books={books}
                currentId={book?.id}
                onPick={(bookId) => {
                  onEdit({ bookId });
                  setPanel('');
                }}
                onClose={() => setPanel('')}
              />
            )}
          </AnimatePresence>
        </div>
        <div className="ed-relative">
          <button
            disabled={readonly}
            className={'ed-pill ed-menu-trigger status-' + statusId}
            title={tr('Set note status')}
            onClick={() => togglePanel('status')}
          >
            <StatusIcon />
            <span>{statusId === 'none' ? tr('Status') : tr(statusName)}</span>
            <ChevronDown className="ed-caret" />
          </button>
          <AnimatePresence initial={false}>
            {panel === 'status' && (
              <Menu key="status" name="status">
                <h4>{tr('Note Status')}</h4>
                {statuses.map(([id, label, Icon]) => (
                  <button
                    key={id}
                    onClick={() => {
                      onEdit({ status: id });
                      setPanel('');
                    }}
                  >
                    <Icon />
                    {tr(label)}
                    {statusId === id && <Check />}
                  </button>
                ))}
              </Menu>
            )}
          </AnimatePresence>
        </div>
        <AnimatePresence initial={false} mode="popLayout">
          {chosenTags.map((t) => (
            <MotionSurface
              as="button"
              effect="tag"
              layout
              disabled={readonly}
              type="button"
              key={t.id}
              className="ed-tag ed-menu-trigger"
              style={{ '--tag-color': /^#[0-9a-f]{3,8}$/i.test(t.color || '') ? t.color : 'var(--ed-muted)' }}
              onClick={() => togglePanel('tags')}
            >
              {t.name}
            </MotionSurface>
          ))}
        </AnimatePresence>
        <div className="ed-relative">
          <button
            disabled={readonly}
            type="button"
            className="ed-add-tag ed-menu-trigger"
            onClick={() => togglePanel('tags')}
          >
            {tr('Add Tags')}
          </button>
          <AnimatePresence initial={false}>
            {panel === 'tags' && (
              <Menu key="tags" name="tags">
                <TagChoices
                  value={tagInput}
                  change={setTagInput}
                  matches={matchingTags}
                  chosen={note.tagIds || []}
                  apply={addTag}
                  close={() => setPanel('')}
                />
              </Menu>
            )}
          </AnimatePresence>
        </div>
      </div>
      {note.trashed && (
        <div className="ed-trash">
          {tr('This note is in Trash.')}
          <button onClick={() => act('restore')}>{tr('Restore to Notebook')}</button>
        </div>
      )}
    </>
  );
}
