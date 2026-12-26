import React, { useState, useEffect, useRef } from 'react';
import {
  Command,
  Layers3,
  FileText,
  AlignLeft,
  FileCode2,
  Code2,
  Hash,
  ListChecks,
  CircleHelp,
} from 'lucide-react';
import { fold } from '../lib/bridge';
import { tr } from '../lib/locale';

const filters = [
  ['', 'All', Layers3],
  ['n', 'Notes', FileText],
  ['p', 'Content', AlignLeft],
  ['>', 'Commands', Command],
];
export const resultIcons = { p: AlignLeft, s: Hash, a: ListChecks, d: CircleHelp, f: FileCode2, c: Code2 };

export function DiscoveryFilters({ source, select }) {
  return (
    <div className="discovery-filters">
      {filters.map(([id, title, Icon]) => (
        <button
          type="button"
          key={id}
          aria-pressed={id === (source || '')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => select(id)}
        >
          <Icon size={13} />
          {tr(title)}
          {id && <kbd>{id}</kbd>}
        </button>
      ))}
    </div>
  );
}

const none = [];
export function useDiscovery(enabled, source, query, projectBooks) {
  const [results, setResults] = useState(null);
  const active = enabled && (source ? ['f', 'c', 's', 'a', 'd', 'p'].includes(source) : !!query.trim());
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      fold
        .command('note.discover', { source, query, projectBooks })
        .then((items) => {
          if (!cancelled) setResults({ source, query, items });
        })
        .catch(() => {
          if (!cancelled) setResults({ source, query, error: true, items: [] });
        });
    }, 75);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, source, query, projectBooks]);
  if (!active) return { items: none };
  return results && results.source === source && results.query === query
    ? results
    : { items: none, loading: true };
}

export function DiscoveryPreview({ item, label, detail }) {
  const id = item?.noteId || item?.previewId;
  const line = item?.line;
  const selected = useRef(null);
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      fold
        .command('note.peek', { id, line })
        .then((data) => {
          if (!cancelled) setPreview({ id, line, data });
        })
        .catch(() => {
          if (!cancelled) setPreview({ id, line, data: null });
        });
    }, 45);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id, line]);
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' });
  }, [preview]);
  const current = preview?.id === id && preview?.line === line;
  const data = current ? preview?.data : null;
  if (!id)
    return (
      <aside className="discovery-preview discovery-help">
        <strong>{label || tr('Search your library')}</strong>
        {detail && <p>{detail}</p>}
        <dl>
          {[
            ['>', 'Commands'],
            ['b', 'Notebooks'],
            ['t', 'Tags'],
            ['#', 'Current outline'],
            ['a', 'Tasks'],
            ['s', 'Headings'],
            ['d', 'Pending decisions'],
            ['f', 'Files'],
            ['c', 'Code'],
          ].map(([k, v]) => (
            <div key={k}>
              <dt>
                <kbd>{k}</kbd>
              </dt>
              <dd>{tr(v)}</dd>
            </div>
          ))}
        </dl>
      </aside>
    );
  return (
    <aside className="discovery-preview" aria-label={tr('Note preview')}>
      {!data ? (
        <p>{tr(current ? 'Unavailable note' : 'Loading…')}</p>
      ) : (
        <>
          <header>
            <strong>{data.title || tr('Untitled')}</strong>
            <small>
              {data.status !== 'none' &&
                tr(
                  { active: 'Active', onHold: 'On Hold', completed: 'Completed', dropped: 'Dropped' }[
                    data.status
                  ],
                )}
              {data.tasks > 0 && (
                <span>
                  <ListChecks size={12} />
                  {data.checked}/{data.tasks}
                </span>
              )}
              {line && <span>L{line}</span>}
            </small>
          </header>
          <div className="discovery-snippet" key={id + '-' + line}>
            {data.lines.map(({ text, type }, i) => {
              const n = data.start + i;

              return (
                <div
                  key={n}
                  ref={n === line ? selected : null}
                  className={type + (n === line ? ' target' : '')}
                >
                  <small>{n}</small>
                  {type === 'heading' ? <strong>{text}</strong> : <span>{text || ' '}</span>}
                </div>
              );
            })}
          </div>
        </>
      )}
    </aside>
  );
}
