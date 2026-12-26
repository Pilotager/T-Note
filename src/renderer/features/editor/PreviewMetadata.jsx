import React, { memo, useEffect, useRef, useState } from 'react';
import { tr } from '../../lib/locale';
import { formatMetadataDateTime, parseMetadataDateTime } from './preview-metadata';
import { TaskProgressBar } from '../../components/TaskProgressBar';

export function MetadataDateTime({ field, value, readonly, onSubmit }) {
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

export const PreviewMetadata = memo(function PreviewMetadata({ note, tasks, decisions = [], goTo }) {
  const pending = decisions.filter((d) => d.selected === null);
  if (!pending.length && !tasks?.total) return null;
  return (
    <div className="ed-preview-metadata">
      {tasks?.total > 0 && (
        <span className="ed-metadata-tasks">
          <TaskProgressBar key={note.id} total={tasks.total} checked={tasks.checked} />
          {tr('{done} of {total} tasks', { done: tasks.checked, total: tasks.total })}
        </span>
      )}
      {pending.length > 0 && (
        <button className="decision-count" onClick={() => goTo('L' + pending[0].line)}>
          {tr('Pending decisions · {n}', { n: pending.length })}
        </button>
      )}
    </div>
  );
});
