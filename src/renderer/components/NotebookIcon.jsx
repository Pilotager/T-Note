import { tr } from '../lib/locale';
import React, { useState } from 'react';
import { icons, Notebook } from 'lucide-react';
const choices = Object.fromEntries(
  Object.entries(icons).map(([name, glyph]) => [
    name
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
      .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
      .toLowerCase(),
    glyph,
  ]),
);
export function NotebookIcon({ name, ...props }) {
  const Glyph = choices[name] || Notebook;
  return <Glyph {...props} />;
}
export function IconPicker({ value, onChange }) {
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState(''),
    [limit, setLimit] = useState(84);
  const names = Object.keys(choices).filter((n) => n.includes(search.trim().toLowerCase()));
  return (
    <div className="notebook-icon-picker">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <NotebookIcon name={value} size={16} />
        {value || 'notebook'}
      </button>
      {open && (
        <div className="icon-library">
          <input
            aria-label={tr('Find an icon')}
            value={search}
            placeholder={tr('Find an icon…')}
            onChange={(e) => {
              setSearch(e.target.value);
              setLimit(84);
            }}
          />
          <div className="icon-grid">
            {names.slice(0, limit).map((n) => (
              <button
                type="button"
                key={n}
                aria-label={n}
                aria-pressed={value === n}
                title={n}
                onClick={() => {
                  onChange(n);
                  setOpen(false);
                }}
              >
                <NotebookIcon name={n} size={17} />
              </button>
            ))}
          </div>
          {names.length > limit && (
            <button type="button" onClick={() => setLimit((n) => n + 84)}>
              {tr('Show more')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
