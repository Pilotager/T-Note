import React, { memo, useEffect, useRef, useState } from 'react';
import { ClipboardCheck, Clock, CornerDownLeft, FilePenLine } from 'lucide-react';
import { tr } from '../../lib/locale';
import { countMarkdownTasks } from '../../lib/markdown-helpers';
import { formatMetadataDateTime, parseMetadataDateTime } from './preview-metadata';

const BAR_WIDTH = 32;

function MetadataField({ Icon, label, children }) {
  return (
    <div className="ed-metadata-field">
      <div className="ed-metadata-icon" aria-hidden="true">
        <Icon />
      </div>
      <div className="ed-metadata-caption">
        <div className="ed-metadata-label">{label}</div>
        {children}
      </div>
    </div>
  );
}

function TaskProgressBar({ total, checked }) {
  const completed = total > 0 && total === checked;
  const fillWidth = total > 0 ? (checked / total) * BAR_WIDTH : 0;
  return (
    <span className={'ed-task-progress-bar' + (completed ? ' completed' : '')} aria-hidden="true">
      <span className="progress" style={{ width: fillWidth + 'px' }} />
      <span className="progress-remaining" />
    </span>
  );
}

function MetadataDateTime({ field, value, readonly, onSubmit }) {
  const [editing, setEditing] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    setEditing(false);
  }, [value, readonly]);

  if (editing && !readonly) {
    return (
      <input
        ref={inputRef}
        className="ed-input-datetime"
        data-metadata-input={field}
        type="text"
        autoFocus
        defaultValue={formatMetadataDateTime(value)}
        aria-label={tr(field === 'createdAt' ? 'Created at' : 'Updated at')}
        onFocus={(e) => e.target.select()}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => {
          if (e.isComposing || e.keyCode === 229) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            const parsed = parseMetadataDateTime(e.currentTarget.value);
            setEditing(false);
            if (!Number.isNaN(parsed) && parsed !== value) onSubmit(parsed);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setEditing(false);
          }
        }}
      />
    );
  }

  return (
    <span
      className={'ed-metadata-datetime' + (readonly ? ' readonly' : '')}
      data-metadata-field={field}
      onClick={() => {
        if (!readonly) setEditing(true);
      }}
    >
      {formatMetadataDateTime(value)}
    </span>
  );
}

export const PreviewMetadata = memo(function PreviewMetadata({
  note,
  tasks = { total: 0, checked: 0 },
  decisions = [],
  goTo,
  backlinks = [],
  tags = [],
  readonly = false,
  expandBacklinks = false,
  onExpandBacklinks,
  onEdit,
  openNote,
}) {
  const [open, setOpen] = useState(Boolean(expandBacklinks));

  useEffect(() => {
    setOpen(Boolean(expandBacklinks));
  }, [expandBacklinks]);

  if (!note || (!note.createdAt && !note.updatedAt)) return null;
  const pending = decisions.filter((d) => d.selected === null);

  return (
    <div className="ed-preview-metadata">
      <div className="ed-metadata-fields">
        {decisions.length > 0 && (
          <button className="decision-count" onClick={() => goTo('L' + (pending[0] || decisions[0]).line)}>
            {pending.length
              ? tr('Pending decisions · {n}', { n: pending.length })
              : tr('Decisions made · {n}', { n: decisions.length })}
          </button>
        )}
        {tasks.total > 0 && (
          <MetadataField Icon={ClipboardCheck} label={tr('Progress')}>
            <span className="ed-metadata-tasks">
              <TaskProgressBar total={tasks.total} checked={tasks.checked} />
              <span>{tr('{done} of {total} tasks', { done: tasks.checked, total: tasks.total })}</span>
            </span>
          </MetadataField>
        )}
        {note.createdAt ? (
          <MetadataField Icon={Clock} label={tr('Created at')}>
            <MetadataDateTime
              key={note.id + ':createdAt'}
              field="createdAt"
              value={note.createdAt}
              readonly={readonly}
              onSubmit={(createdAt) => onEdit?.({ createdAt })}
            />
          </MetadataField>
        ) : null}
        {note.updatedAt ? (
          <MetadataField Icon={FilePenLine} label={tr('Updated at')}>
            <MetadataDateTime
              key={note.id + ':updatedAt'}
              field="updatedAt"
              value={note.updatedAt}
              readonly={readonly}
              onSubmit={(updatedAt) => onEdit?.({ updatedAt })}
            />
          </MetadataField>
        ) : null}
      </div>
      {backlinks.length > 0 && (
        <div className="ed-metadata-backlinks">
          <details
            open={open}
            onToggle={(e) => {
              const next = e.currentTarget.open;
              setOpen(next);
              if (next !== Boolean(expandBacklinks)) onExpandBacklinks?.(next);
            }}
          >
            <summary className="ed-metadata-backlinks-header">
              <span>{tr('Linked to this note')}</span>
            </summary>
          </details>
          <div className={'ed-metadata-backlinks-body' + (open ? ' open' : '')} inert={!open || undefined}>
            <div className="ed-metadata-backlinks-list">
              {backlinks.map((n) => {
                const counts =
                  n.taskCount != null
                    ? { total: n.taskCount, checked: n.checkedTaskCount }
                    : countMarkdownTasks(n.body);
                const noteTags = (n.tagIds || []).map((id) => tags.find((t) => t.id === id)).filter(Boolean);
                return (
                  <div className="ed-metadata-backlink-item" key={n.id}>
                    <div className="ed-metadata-icon" aria-hidden="true">
                      <CornerDownLeft />
                    </div>
                    <div className="ed-metadata-caption">
                      <button
                        type="button"
                        className="ed-metadata-backlink-link"
                        onClick={() => openNote?.(n.id, n.line ? 'L' + n.line : null)}
                      >
                        {n.status && n.status !== 'none' && (
                          <span className={'note-link-status status-' + n.status} aria-hidden="true" />
                        )}
                        <span className="note-link-text">{n.title || tr('Untitled')}</span>
                        {counts.total > 0 && (
                          <span
                            className={
                              'note-link-progress' + (counts.checked === counts.total ? ' completed' : '')
                            }
                          >
                            <TaskProgressBar total={counts.total} checked={counts.checked} />
                            {counts.checked + '\u00a0of\u00a0' + counts.total}
                          </span>
                        )}
                        {noteTags.map((t) => (
                          <span
                            key={t.id}
                            className="note-link-tag"
                            style={{
                              '--tag-color': /^#[0-9a-f]{3,8}$/i.test(t.color || '')
                                ? t.color
                                : 'var(--ed-muted)',
                            }}
                          >
                            {t.name}
                          </span>
                        ))}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
