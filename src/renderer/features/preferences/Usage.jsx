import React, { useEffect, useState } from 'react';
import { fold } from '../../lib/bridge';
import { tr } from '../../lib/locale';
import labels from '../../../shared/usage.cjs';
import { Section, Field, Toggle } from './primitives';

export function Usage({ run }) {
  const [summary, set] = useState(null);
  useEffect(() => {
    const refresh = () =>
      fold
        .system('usage.get')
        .then(set)
        .catch(() => {});
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);
  if (!summary) return null;
  return (
    <Section id="usage" title={tr('Local usage')}>
      <Field
        title={tr('Count feature usage')}
        hint={tr(
          'Daily counts for 30 days on this Mac. No note content. Turning this off deletes the counts.',
        )}
      >
        <Toggle
          text={tr('Count feature usage')}
          value={summary.enabled}
          change={(enabled) => run(async () => set(await fold.system('usage.enable', { enabled })))}
        />
      </Field>
      {summary.enabled && (
        <details
          onToggle={(e) => {
            if (e.currentTarget.open)
              fold
                .system('usage.get')
                .then(set)
                .catch(() => {});
          }}
        >
          <summary>{tr('Last 30 days')}</summary>
          {Object.entries(labels).map(([key, label]) => (
            <div className="fp-field" key={key}>
              <span>{tr(label)}</span>
              <b>{summary.counts[key]}</b>
            </div>
          ))}
        </details>
      )}
    </Section>
  );
}
