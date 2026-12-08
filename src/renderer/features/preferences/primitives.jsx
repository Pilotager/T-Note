import React, { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import {
  Archive,
  ChevronRight,
  Cloud,
  Eye,
  Keyboard,
  Palette,
  PenLine,
  Plug,
  Puzzle,
  Server,
  Settings2,
  Share2,
} from 'lucide-react';
import { MotionSurface } from '../../components/MotionSurfaces';

export const preferenceTabs = [
  ['General', Settings2],
  ['Themes', Palette],
  ['Editing', PenLine],
  ['Preview', Eye],
  ['Keybindings', Keyboard],
  ['Plugins', Puzzle],
  ['Integrations', Plug],
  ['Sync', Cloud],
  ['Backup', Archive],
  ['Local Server', Server],
  ['Sharing', Share2],
];

const aliases = {
  theme: 'Themes',
  appearance: 'Themes',
  synchronization: 'Sync',
  mcp: 'Local Server',
  ai: 'Integrations',
  keyboard: 'Keybindings',
  server: 'Local Server',
};

export function chooseTab(value) {
  const lower = String(value || '').toLowerCase();
  return preferenceTabs.find(([name]) => name.toLowerCase() === lower)?.[0] || aliases[lower] || 'General';
}

export function Field({ title, hint, children }) {
  return (
    <label className="fp-field">
      <span>
        <b>{title}</b>
        {hint && <small>{hint}</small>}
      </span>
      {children}
    </label>
  );
}

export function Section({ title, children, collapsible = false }) {
  const [open, setOpen] = useState(true);
  if (collapsible) {
    return (
      <section className="fp-section">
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
    <section className="fp-section">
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
