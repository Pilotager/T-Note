import React, { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  ChevronRight,
  Database,
  Eye,
  Keyboard,
  Palette,
  PenLine,
  Plug,
  Settings2,
} from 'lucide-react';
import { MotionSurface } from '../../components/MotionSurfaces';

export const preferenceTabs = [
  ['General', Settings2],
  ['Themes', Palette],
  ['Editing', PenLine],
  ['Preview', Eye],
  ['Keybindings', Keyboard],
  ['Data', Database],
  ['Integrations', Plug],
];

const aliases = {
  theme: 'Themes',
  appearance: 'Themes',
  editor: 'Editing',
  synchronization: 'Data',
  sync: 'Data',
  backup: 'Data',
  data: 'Data',
  mcp: 'Integrations',
  server: 'Integrations',
  'local server': 'Integrations',
  plugins: 'Integrations',
  ai: 'Integrations',
  keyboard: 'Keybindings',
};

export function chooseTab(value) {
  const lower = String(value || '').toLowerCase();
  return preferenceTabs.find(([name]) => name.toLowerCase() === lower)?.[0] || aliases[lower] || 'General';
}

export function Field({ id, title, hint, status, children }) {
  return (
    <label className="fp-field" data-setting-id={id}>
      <span className="fp-field-label">
        <b className="fp-field-title">
          {title}
          {status?.state && (
            <em className={'fp-save-badge ' + status.state}>{status.text}</em>
          )}
        </b>
        {hint && <small>{hint}</small>}
      </span>
      <span className="fp-field-control">{children}</span>
    </label>
  );
}

export function Section({ id, title, children, collapsible = false }) {
  const [open, setOpen] = useState(true);
  if (collapsible) {
    return (
      <section className="fp-section" data-setting-id={id}>
        <h3>
          <button
            type="button"
            className="fp-accordion-title"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            <ChevronRight size={14} />
            {title}
          </button>
        </h3>
        <AnimatePresence initial={false}>
          {open && (
            <MotionSurface key="options" effect="accordion" style={{ overflow: 'hidden' }}>
              {children}
            </MotionSurface>
          )}
        </AnimatePresence>
      </section>
    );
  }
  return (
    <section className="fp-section" data-setting-id={id}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

export function Toggle({ value, change, text }) {
  return (
    <input
      type="checkbox"
      role="switch"
      aria-label={text}
      checked={!!value}
      onChange={(e) => change(e.target.checked)}
    />
  );
}
