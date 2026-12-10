import React, { useMemo } from 'react';
import { getLocale, tr } from '../../lib/locale';
import { Dialog } from '../../components/Dialogs';

function localDayKey(d) {
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

export function StatsDialog({ notes, onClose }) {
  const locale = getLocale();
  const { days, activeCount, completedCount } = useMemo(() => {
    const counts = new Map();
    let activeCount = 0;
    let completedCount = 0;
    for (const n of notes) {
      const k = localDayKey(new Date(n.createdAt));
      counts.set(k, (counts.get(k) || 0) + 1);
      if (!n.trashed) {
        activeCount++;
        if (n.status === 'completed') completedCount++;
      }
    }
    const fmt = new Intl.DateTimeFormat(locale);
    const today = new Date();
    const days = Array.from({ length: 364 }, (_, i) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 363 + i);
      const k = localDayKey(d);
      return {
        key: k,
        date: fmt.format(d),
        count: counts.get(k) || 0,
      };
    });
    return { days, activeCount, completedCount };
  }, [notes, locale]);

  return (
    <Dialog title="Activity Stats" onClose={onClose} wide>
      <div className="stats">
        <p>{tr('Notes created in the past 52 weeks')}</p>
        <div className="heatmap">
          {days.map((d) => (
            <i
              key={d.key}
              title={d.date + ' · ' + tr('{n} notes', { n: d.count })}
              style={{ opacity: d.count ? Math.min(1, 0.48 + d.count * 0.12) : 0.12 }}
            />
          ))}
        </div>
        <p>
          {tr('{n} notes · {done} completed', {
            n: activeCount,
            done: completedCount,
          })}
        </p>
      </div>
    </Dialog>
  );
}
