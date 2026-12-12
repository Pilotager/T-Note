import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Book, Send, Tag, X } from 'lucide-react';
import { fold } from '../../lib/bridge';
import { tr } from '../../lib/locale';
import { notebookPath } from '../../lib/notebooks';

const DRAFT = 't-note-capture-v1';
function readDraft() {
  try {
    return JSON.parse(localStorage.getItem(DRAFT)) || {};
  } catch {
    return {};
  }
}

export default function QuickCapture() {
  const [draft] = useState(readDraft);
  const done = useRef(false);
  const [prefs, setPrefs] = useState({});
  const [books, setBooks] = useState([]);
  const [tags, setTags] = useState([]);
  const [title, setTitle] = useState(draft.title || '');
  const [body, setBody] = useState(draft.body || '');
  const [bookId, setBookId] = useState(draft.bookId || 'inbox');
  const [tagIds, setTagIds] = useState(draft.tagIds || []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [osDark, setOsDark] = useState(() => matchMedia('(prefers-color-scheme:dark)').matches);

  const [tagQuery, findTag] = useState('');
  const [destination, choose] = useState(draft.destination || '');
  const [targets, list] = useState([]);
  const [pasting, upload] = useState(false);
  useEffect(() => {
    if (destination === 'pick' || destination.startsWith('note:'))
      fold
        .command('library.catalog')
        .then((db) => list(db.notes.filter((n) => !n.trashed)))
        .catch((e) => setError(e.message));
  }, [destination]);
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
        if (p.captureClipboard && !draft.title && !draft.body) {
          fold
            .system('readClipboardText')
            .then((text) => {
              if (alive) setBody((prev) => prev || text);
            })
            .catch(() => {});
        }
        setBooks(b);
        setTags(Array.isArray(tagList) ? tagList : []);
        const defaultBook =
          p.defaultBookId && b.some((item) => item.id === p.defaultBookId)
            ? p.defaultBookId
            : b[0]?.id || 'inbox';
        const lastBook = draft.bookId || localStorage.getItem('qc-book');
        setBookId(b.some((x) => x.id === lastBook) ? lastBook : defaultBook);
        setTagIds((prev) => prev.filter((id) => tagList.some((t) => t.id === id)));
      })
      .catch(() => {});
    requestAnimationFrame(() => titleRef.current?.focus());
    return () => {
      alive = false;
    };
  }, []);

  function persistDraft() {
    if (done.current) return;
    try {
      if (title || body || tagIds.length)
        localStorage.setItem(DRAFT, JSON.stringify({ title, body, bookId, tagIds, destination }));
      else localStorage.removeItem(DRAFT);
      return true;
    } catch {
      setError(tr('Could not keep draft. Save the note before closing.'));
      return false;
    }
  }
  useEffect(() => {
    persistDraft();
    window.addEventListener('pagehide', persistDraft);
    return () => window.removeEventListener('pagehide', persistDraft);
  }, [title, body, bookId, tagIds, destination]);

  const theme = prefs.theme || 'kanagawa';
  const actualTheme = theme === 'system' ? (osDark ? 'dark' : 'light') : theme;

  const closeWindow = () => {
    if (!done.current && (saving || !persistDraft())) return;
    void fold.system('closeQuickCapture').catch(() => window.close());
  };

  async function save(openMain = false) {
    if (saving || done.current || pasting || destination === 'pick') return;
    if (!title.trim() && !body.trim()) {
      closeWindow();
      return;
    }
    setSaving(true);
    setError('');
    try {
      const created = await fold.command('capture.save', {
        title: title.trim(),
        body,
        bookId,
        tagIds,
        destination,
      });
      done.current = true;
      localStorage.removeItem(DRAFT);
      localStorage.setItem('qc-book', bookId);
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
        {(body || title) && (
          <button
            className="qc-discard"
            disabled={saving}
            onClick={() => {
              done.current = true;
              localStorage.removeItem(DRAFT);
              closeWindow();
            }}
          >
            {tr('Discard draft')}
          </button>
        )}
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
          disabled={saving}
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
          onPaste={async (e) => {
            const file = Array.from(e.clipboardData.files).find((x) => x.type.startsWith('image/'));
            if (!file) return;
            e.preventDefault();
            const area = e.currentTarget,
              at = area.selectionStart,
              end = area.selectionEnd;
            upload(true);
            try {
              const a = await fold.command('attachment.add', {
                name: file.name,
                mime: file.type,
                data: new Uint8Array(await file.arrayBuffer()),
              });
              setBody((prev) => prev.slice(0, at) + '![image](' + a.url + ')' + prev.slice(end));
            } catch (e) {
              setError(e.message);
            } finally {
              upload(false);
            }
          }}
          onKeyDown={(e) => {
            const key = e.key.toLowerCase();
            if (e.nativeEvent.isComposing || !e.metaKey || !['b', 'i', 'k'].includes(key)) return;
            e.preventDefault();
            const el = e.currentTarget,
              s = el.selectionStart,
              t = el.selectionEnd;
            const [left, right] = key === 'k' ? ['[', ']()'] : key === 'b' ? ['**', '**'] : ['*', '*'];
            setBody(body.slice(0, s) + left + body.slice(s, t) + right + body.slice(t));
            requestAnimationFrame(() => el.setSelectionRange(s + left.length, t + left.length));
          }}
          className="qc-textarea"
          disabled={saving || pasting}
          placeholder={tr('Write something…')}
          aria-label={tr('Note body')}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </div>

      <div className="qc-options">
        <select aria-label={tr('Save to')} value={destination} onChange={(e) => choose(e.target.value)}>
          <option value="">{tr('New Note')}</option>
          <option value="today">{tr('Append to today')}</option>
          <option value="pick">{tr('Append to note…')}</option>
          {targets.map((n) => (
            <option key={n.id} value={'note:' + n.id}>
              {n.title || tr('Untitled')}
            </option>
          ))}
        </select>
        <input
          placeholder={tr('Find or add tag')}
          value={tagQuery}
          onChange={(e) => findTag(e.target.value)}
          onKeyDown={async (e) => {
            if (e.key !== 'Enter' || e.metaKey || e.nativeEvent.isComposing || !tagQuery.trim()) return;
            e.preventDefault();
            try {
              const tag = await fold.command('tag.create', { name: tagQuery.trim() });
              setTags((list) => [tag, ...list.filter((t) => t.id !== tag.id)]);
              setTagIds((list) => [...new Set([...list, tag.id])]);
              findTag('');
            } catch (e) {
              setError(e.message);
            }
          }}
        />
      </div>
      {tags.length > 0 && (
        <div className="qc-tags" aria-label={tr('Tags')}>
          <Tag size={12} className="qc-tags-icon" />
          {tags
            .filter((t) => t.name.toLowerCase().includes(tagQuery.toLowerCase()) || tagIds.includes(t.id))
            .map((t) => {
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
        <label className="qc-book-select" style={{ visibility: destination ? 'hidden' : 'visible' }}>
          <Book size={13} />
          <select aria-label={tr('Notebook')} value={bookId} onChange={(e) => setBookId(e.target.value)}>
            {bookOptions.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
        <div className="qc-actions">
          <button
            type="button"
            disabled={saving || pasting || destination === 'pick'}
            onClick={() => void save(true)}
          >
            {tr('Save & Open')}
          </button>
          <button
            type="button"
            className="primary"
            disabled={saving || pasting || destination === 'pick'}
            onClick={() => void save(false)}
          >
            <Send size={13} /> {tr('Save Note')}
          </button>
        </div>
      </footer>
    </div>
  );
}
