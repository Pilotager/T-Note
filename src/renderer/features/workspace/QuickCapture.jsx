import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Book, Send, Tag, X } from 'lucide-react';
import { fold } from '../../lib/bridge';
import { tr } from '../../lib/locale';
import { notebookPath } from '../../lib/notebooks';

export default function QuickCapture() {
  const [prefs, setPrefs] = useState({});
  const [books, setBooks] = useState([]);
  const [tags, setTags] = useState([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [bookId, setBookId] = useState('inbox');
  const [tagIds, setTagIds] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [osDark, setOsDark] = useState(() => matchMedia('(prefers-color-scheme:dark)').matches);

  const titleRef = useRef(null);
  const bodyRef = useRef(null);

  useEffect(() => {
    const q = matchMedia('(prefers-color-scheme:dark)');
    const fn = (e) => setOsDark(e.matches);
    q.addEventListener('change', fn);
    return () => q.removeEventListener('change', fn);
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all([fold.command('prefs.get'), fold.command('tag.list')])
      .then(([prefData, tagList]) => {
        if (!alive) return;
        const p = prefData?.prefs || {};
        const b = prefData?.books || [];
        setPrefs(p);
        setBooks(b);
        setTags(Array.isArray(tagList) ? tagList : []);
        const defaultBook = p.defaultBookId && b.some((item) => item.id === p.defaultBookId)
          ? p.defaultBookId
          : b[0]?.id || 'inbox';
        setBookId(defaultBook);
      })
      .catch(() => {});
    requestAnimationFrame(() => titleRef.current?.focus());
    return () => {
      alive = false;
    };
  }, []);

  const theme = prefs.theme || 'kanagawa';
  const actualTheme = theme === 'system' ? (osDark ? 'dark' : 'light') : theme;

  const closeWindow = () => {
    void fold.system('closeQuickCapture').catch(() => window.close());
  };

  async function save(openMain = false) {
    if (saving) return;
    if (!title.trim() && !body.trim()) {
      closeWindow();
      return;
    }
    setSaving(true);
    setError('');
    try {
      const created = await fold.command('note.create', {
        title: title.trim(),
        body,
        bookId,
        tagIds,
      });
      if (openMain && created?.id) {
        await fold.system('openInMain', { id: created.id });
      }
      closeWindow();
    } catch (err) {
      setError(String(err?.message || err));
      setSaving(false);
    }
  }

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeWindow();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        void save(e.shiftKey);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const bookOptions = useMemo(
    () => books.map((b) => ({ id: b.id, label: notebookPath(books, b.id) })),
    [books],
  );

  const toggleTag = (id) => {
    setTagIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className={'quick-capture theme-' + actualTheme}>
      <header className="qc-header drag">
        <span className="qc-title">{tr('Quick Capture')}</span>
        <span className="qc-hint">⌘↵ {tr('Save')} · Esc</span>
        <button
          type="button"
          className="qc-close"
          aria-label={tr('Close')}
          title={tr('Close')}
          onClick={closeWindow}
        >
          <X size={14} />
        </button>
      </header>

      <div className="qc-body">
        <input
          ref={titleRef}
          className="qc-note-title"
          type="text"
          placeholder={tr('Untitled')}
          aria-label={tr('Note title')}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (!e.nativeEvent?.isComposing && e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
              e.preventDefault();
              bodyRef.current?.focus();
            }
          }}
        />
        <textarea
          ref={bodyRef}
          className="qc-textarea"
          placeholder={tr('Write something…')}
          aria-label={tr('Note body')}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </div>

      {tags.length > 0 && (
        <div className="qc-tags" aria-label={tr('Tags')}>
          <Tag size={12} className="qc-tags-icon" />
          {tags.slice(0, 12).map((t) => {
            const active = tagIds.includes(t.id);
            return (
              <button
                key={t.id}
                type="button"
                className={'qc-tag' + (active ? ' active' : '')}
                style={{ '--tag': t.color }}
                aria-pressed={active}
                onClick={() => toggleTag(t.id)}
              >
                {t.name}
              </button>
            );
          })}
        </div>
      )}

      {error && <div className="qc-error">{error}</div>}

      <footer className="qc-footer">
        <label className="qc-book-select">
          <Book size={13} />
          <select
            aria-label={tr('Notebook')}
            value={bookId}
            onChange={(e) => setBookId(e.target.value)}
          >
            {bookOptions.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
        <div className="qc-actions">
          <button type="button" disabled={saving} onClick={() => void save(true)}>
            {tr('Save & Open')}
          </button>
          <button type="button" className="primary" disabled={saving} onClick={() => void save(false)}>
            <Send size={13} /> {tr('Save Note')}
          </button>
        </div>
      </footer>
    </div>
  );
}
