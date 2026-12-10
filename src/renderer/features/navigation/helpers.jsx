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

const rtfCache = new Map();
const dtfCache = new Map();

function getRelativeFormatter(locale) {
  let fmt = rtfCache.get(locale);
  if (!fmt) {
    fmt = new Intl.RelativeTimeFormat(locale, { numeric: 'always' });
    rtfCache.set(locale, fmt);
  }
  return fmt;
}

function getShortDateFormatter(locale) {
  let fmt = dtfCache.get(locale);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' });
    dtfCache.set(locale, fmt);
  }
  return fmt;
}

export function formatRelativeTime(when) {
  const minutes = Math.max(0, Math.floor((Date.now() - when) / 60000));
  if (minutes === 0) return tr('just now');
  const locale = getLocale();
  if (minutes < 10080) {
    const [n, unit] =
      minutes < 60
        ? [minutes, 'minute']
        : minutes < 1440
          ? [Math.floor(minutes / 60), 'hour']
          : [Math.floor(minutes / 1440), 'day'];
    return getRelativeFormatter(locale).format(-n, unit);
  }
  return getShortDateFormatter(locale).format(new Date(when));
}
