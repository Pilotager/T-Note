import { tr } from '../lib/locale';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Book,
  BookOpen,
  Bookmark,
  Briefcase,
  Camera,
  Code,
  Compass,
  FileText,
  Folder,
  Globe,
  GraduationCap,
  Heart,
  Home,
  Inbox,
  Layers,
  Lightbulb,
  Music,
  Notebook,
  Rocket,
  Sparkles,
  Star,
  Terminal,
  Wrench,
} from 'lucide-react';

const BUILTIN_ICONS = {
  archive: Archive,
  book: Book,
  'book-open': BookOpen,
  bookmark: Bookmark,
  briefcase: Briefcase,
  camera: Camera,
  code: Code,
  compass: Compass,
  'file-text': FileText,
  folder: Folder,
  globe: Globe,
  'graduation-cap': GraduationCap,
  heart: Heart,
  home: Home,
  inbox: Inbox,
  layers: Layers,
  lightbulb: Lightbulb,
  music: Music,
  notebook: Notebook,
  rocket: Rocket,
  sparkles: Sparkles,
  star: Star,
  terminal: Terminal,
  wrench: Wrench,
};

let fullPack = null;
let packPromise = null;
const packListeners = new Set();

function loadIconPack() {
  if (fullPack) return Promise.resolve(fullPack);
  if (!packPromise) {
    packPromise = import('./notebook-icon-pack')
      .then((mod) => {
        fullPack = mod.allIconChoices;
        for (const fn of packListeners) fn(fullPack);
        return fullPack;
      })
      .catch(() => {
        packPromise = null;
        return null;
      });
  }
  return packPromise;
}

export function NotebookIcon({ name, ...props }) {
  const needsPack = Boolean(name && !BUILTIN_ICONS[name] && !fullPack);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!needsPack) return;
    const onLoad = () => setTick((n) => n + 1);
    packListeners.add(onLoad);
    void loadIconPack();
    return () => packListeners.delete(onLoad);
  }, [needsPack]);
  const Glyph = (name && (BUILTIN_ICONS[name] || fullPack?.[name])) || Notebook;
  return <Glyph {...props} />;
}

export function IconPicker({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(84);
  const [pack, setPack] = useState(() => fullPack);

  useEffect(() => {
    if (!open || pack) return;
    let alive = true;
    loadIconPack().then((loaded) => {
      if (alive && loaded) setPack(loaded);
    });
    return () => {
      alive = false;
    };
  }, [open, pack]);

  const choices = pack || BUILTIN_ICONS;
  const names = useMemo(() => {
    if (!open) return [];
    const q = search.trim().toLowerCase();
    const keys = Object.keys(choices);
    return q ? keys.filter((n) => n.includes(q)) : keys;
  }, [open, choices, search]);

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
