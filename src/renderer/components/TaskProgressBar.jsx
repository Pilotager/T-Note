import React from 'react';

export function TaskProgressBar({ total, checked, compact = false }) {
  const fraction = total ? Math.min(1, Math.max(0, checked / total)) : 0;
  const style = compact ? 'list-task-bar' : 'ed-task-progress-bar';
  return (
    <span className={style + (fraction === 1 ? ' completed' : '')} aria-hidden="true">
      <span className="progress" style={{ transform: 'scaleX(' + fraction + ')' }} />
    </span>
  );
}
