import React from 'react';
import { Check, Pause, Play, X } from 'lucide-react';
import { getLocale, tr } from '../../lib/locale';
export { bookBranch, notebookPath } from '../../lib/notebooks';

export const statuses = {
  active: 'Active',
  onHold: 'On Hold',
  completed: 'Completed',
  dropped: 'Dropped',
};

export function StateIcon({ status, size = 13 }) {
  const Glyph = { active: Play, onHold: Pause, completed: Check, dropped: X }[status] || Check;
  return (
    <span className={'state-icon ' + status} style={{ width: size, height: size }}>
      <Glyph size={size - 4} strokeWidth={3} />
    </span>
  );
}

export function formatRelativeTime(when) {
  const minutes = Math.max(0, Math.floor((Date.now() - when) / 60000));
  if (minutes === 0) return tr('just now');
  if (minutes < 10080) {
    const [n, unit] =
      minutes < 60
        ? [minutes, 'minute']
        : minutes < 1440
          ? [Math.floor(minutes / 60), 'hour']
          : [Math.floor(minutes / 1440), 'day'];
    return new Intl.RelativeTimeFormat(getLocale(), { numeric: 'always' }).format(-n, unit);
  }
  return new Date(when).toLocaleDateString(getLocale(), { month: 'short', day: 'numeric' });
}
