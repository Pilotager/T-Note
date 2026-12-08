import React from 'react';
import { AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Book,
  Check,
  ChevronDown,
  Columns2,
  EllipsisVertical,
  Eye,
  Hash,
  Maximize2,
  Minimize2,
  Pencil,
  Pin,
} from 'lucide-react';
import { tr } from '../../lib/locale';
import { notebookPath } from '../../lib/notebooks';
import { TagChoices } from '../../components/ControlKeys';
import { MotionSurface } from '../../components/MotionSurfaces';
import { statuses } from './constants';
import { Button, Menu } from './EditorPrimitives';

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
}) {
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
          <Button label={tr('Back')} onClick={() => act('back')}>
            <ArrowLeft />
          </Button>
          <Button label={tr('Forward')} onClick={() => act('forward')}>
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
          value={note.title || ''}
          readOnly={readonly}
          onChange={(e) => onEdit({ title: e.target.value })}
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
              <Menu key="books" name="books">
                <h4>{tr('Move to Notebook')}</h4>
                {books.map((b) => (
                  <button
                    key={b.id}
                    onClick={() => {
                      onEdit({ bookId: b.id });
                      setPanel('');
                    }}
                  >
                    <Book />
                    {notebookPath(books, b.id)}
                    {b.id === book?.id && <Check />}
                  </button>
                ))}
              </Menu>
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
