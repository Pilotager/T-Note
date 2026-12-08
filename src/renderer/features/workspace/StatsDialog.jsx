import React from 'react';
import { getLocale, tr } from '../../lib/locale';
import { Dialog } from '../../components/Dialogs';

export function StatsDialog({ notes, onClose }) {
  const days = Array.from({ length: 364 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 363 + i);
    const k = d.toLocaleDateString(getLocale());
    return {
      date: k,
      count: notes.filter((n) => new Date(n.createdAt).toLocaleDateString(getLocale()) === k).length,
    };
  });
  return (
    <Dialog title="Activity Stats" onClose={onClose} wide>
      <div className="stats">
        <p>{tr('Notes created in the past 52 weeks')}</p>
        <div className="heatmap">
          {days.map((d) => (
            <i
              key={d.date}
              title={d.date + ' · ' + tr('{n} notes', { n: d.count })}
              style={{ opacity: d.count ? Math.min(1, 0.48 + d.count * 0.12) : 0.12 }}
            />
          ))}
        </div>
        <p>
          {tr('{n} notes · {done} completed', {
            n: notes.filter((n) => !n.trashed).length,
            done: notes.filter((n) => !n.trashed && n.status === 'completed').length,
          })}
        </p>
      </div>
    </Dialog>
  );
}
