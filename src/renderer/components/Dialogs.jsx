import { tr, getLocale, commandLabel } from '../lib/locale';
import { useControlKeys, moveIndex } from './ControlKeys';
import { DiscoveryFilters, DiscoveryPreview, useDiscovery, resultIcons } from './Discovery';
import { MotionSurface } from './MotionSurfaces';
import { useIsPresent } from 'motion/react';
import { IconPicker } from './NotebookIcon';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Search, X, Command, Notebook, Tag, FileText, Hash, CheckSquare } from 'lucide-react';
export function Dialog({ title, onClose, children, wide = false, animated = true, className = '' }) {
  const ref = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const returnFocus = useRef(null),
    present = useIsPresent();
  useEffect(() => {
    const last = document.activeElement,
      el = ref.current;
    returnFocus.current = last;
    const first =
      el.querySelector('input:not([type=color]),select,textarea,[data-autofocus]') ||
      el.querySelector('button');
    first?.focus();
    function trap(e) {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (e.key !== 'Tab') return;
      const all = [
        ...el.querySelectorAll('button:not([disabled]),input,textarea,select,[tabindex="0"]'),
      ].filter((x) => x.offsetParent !== null);
      if (!all.length) return;
      const first = all[0],
        last = all.at(-1);
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    function fallback(e) {
      if (!e.isComposing && !el.closest('[inert]') && e.target === document.body && e.key === 'Escape')
        trap(e);
    }
    document.addEventListener('keydown', fallback);
    el.addEventListener('keydown', trap);
    return () => {
      el.removeEventListener('keydown', trap);
      document.removeEventListener('keydown', fallback);
      if (
        last?.isConnected &&
        (el.contains(document.activeElement) || document.activeElement === document.body)
      )
        last.focus();
    };
  }, []);
  useEffect(() => {
    if (
      !present &&
      returnFocus.current?.isConnected &&
      (ref.current?.contains(document.activeElement) || document.activeElement === document.body)
    )
      returnFocus.current.focus();
  }, [present]);
  return (
    <MotionSurface
      enabled={animated}
      className="modal-shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <MotionSurface effect="backdrop" enabled={animated} className="modal-backdrop" aria-hidden="true" />
      <MotionSurface
        as="section"
        effect="dialog"
        enabled={animated}
        className={['modal', wide ? 'wide' : '', className].filter(Boolean).join(' ')}
        role="dialog"
        aria-modal="true"
        aria-label={tr(title)}
        ref={ref}
      >
        <div className="modal-header">
          <h2>{tr(title)}</h2>
          <button aria-label={tr('Close')} onClick={onClose}>
            <X size={17} />
          </button>
        </div>
        {children}
      </MotionSurface>
    </MotionSurface>
  );
}
function fuzzyMatch(text, needle) {
  const hay = String(text || '');
  if (!needle) return { matched: true, score: 0, indices: [] };
  const lower = hay.toLocaleLowerCase();
  const indices = [];
  let pos = 0;
  let score = 0;
  let streak = 0;
  for (let i = 0; i < lower.length && pos < needle.length; i++) {
    if (lower[i] === needle[pos]) {
      indices.push(i);
      const boundary = i === 0 || /[\s/_.:-]/.test(lower[i - 1]);
      score += 10 + (boundary ? 12 : 0) + streak * 6 - i * 0.05;
      streak++;
      pos++;
    } else {
      streak = 0;
    }
  }
  if (pos !== needle.length) return { matched: false, score: -Infinity, indices: [] };
  score -= hay.length * 0.02;
  return { matched: true, score, indices };
}

function renderHighlighted(text, indices) {
  if (!indices?.length) return text;
  const set = new Set(indices);
  const out = [];
  let buf = '';
  let marking = false;
  for (let i = 0; i < text.length; i++) {
    const hit = set.has(i);
    if (hit !== marking) {
      if (buf)
        out.push(
          marking ? (
            <mark className="picker-match" key={i}>
              {buf}
            </mark>
          ) : (
            buf
          ),
        );
      buf = '';
      marking = hit;
    }
    buf += text[i];
  }
  if (buf)
    out.push(
      marking ? (
        <mark className="picker-match" key="end">
          {buf}
        </mark>
      ) : (
        buf
      ),
    );
  return out;
}

const PICKER_VISIBLE_LIMIT = 120;

export function Picker({
  title,
  items,
  onChoose,
  onClose,
  initial = '',
  placeholder = 'Search…',
  projectBooks,
}) {
  const [query, setQuery] = useState(initial),
    [index, setIndex] = useState(0),
    active = useRef(null),
    inputRef = useRef(null);
  const listId = useId();
  const locale = getLocale();
  const telescope = title === 'Telescope';
  const prefix = telescope && query.match(/^([>nbtp#fsacd])\s+/);
  const source = prefix?.[1];
  const term = prefix ? query.slice(prefix[0].length) : query;
  const search = term.toLocaleLowerCase();
  const showRecent = telescope && !source && !search;
  const remote = useDiscovery(telescope, source, search, projectBooks);
  const preferred = useMemo(() => new Set(projectBooks), [projectBooks]);

  const indexed = useMemo(() => {
    return items.map((item) => {
      const label = item.labelKey
        ? tr(item.labelKey)
        : item.commandId && locale !== 'en'
          ? commandLabel(item.commandId)
          : item.label;
      const detail = item.detailKey ? tr(item.detailKey) : item.detail;
      const combined = [item.label, item.detail, label, detail].filter(Boolean).join(' ');
      return { item, label, detail, combined };
    });
  }, [items, locale]);

  const { visible, totalMatched } = useMemo(() => {
    if (showRecent) {
      const recent = indexed
        .filter((x) => x.item.source === 'n')
        .sort((a, b) => (a.item.recent ?? Infinity) - (b.item.recent ?? Infinity))
        .slice(0, 8)
        .map((entry) => ({ ...entry, indices: [] }));
      return { visible: recent, totalMatched: recent.length };
    }
    const scored = [];
    for (const entry of indexed) {
      if (source && entry.item.source !== source) continue;
      if (!search) {
        scored.push({ ...entry, score: 0, indices: [] });
        continue;
      }
      const labelHit = fuzzyMatch(entry.label, search);
      if (labelHit.matched) {
        scored.push({ ...entry, score: labelHit.score + 5, indices: labelHit.indices });
        continue;
      }
      const combinedHit = fuzzyMatch(entry.combined, search);
      if (combinedHit.matched) {
        scored.push({ ...entry, score: combinedHit.score, indices: [] });
      }
    }
    const localHeadings = new Set(
      scored.filter((r) => r.item.source === '#').map((r) => r.item.previewId + '-' + r.item.line),
    );
    for (const item of remote.items) {
      if (localHeadings.has(item.noteId + '-' + item.line)) continue;
      const at = item.label.toLocaleLowerCase().indexOf(search);
      const indices = at < 0 ? [] : Array.from({ length: search.length }, (_, i) => at + i);
      scored.push({
        item,
        label: item.label,
        detail: item.detail,
        score: search ? search.length * 4 + (at === 0 ? 6 : 0) : 0,
        indices,
      });
    }
    if (telescope && search) {
      for (const entry of scored) if (preferred.has(entry.item.bookId)) entry.score += 10;
    }
    if (search || telescope) scored.sort((a, b) => b.score - a.score);
    return {
      visible: scored.length > PICKER_VISIBLE_LIMIT ? scored.slice(0, PICKER_VISIBLE_LIMIT) : scored,
      totalMatched: scored.length,
    };
  }, [indexed, source, search, remote.items, preferred, telescope, showRecent]);

  const rows = useMemo(() => visible.map((entry) => entry.item), [visible]);
  const scope = title === 'Telescope' ? 'telescope' : 'notebookPicker';
  const control = useControlKeys((cmd, e) => {
    const move = moveIndex(cmd, index, rows.length);
    if (move !== null) {
      setIndex(move);
      return true;
    }
    if (cmd === 'core:submit') {
      if (rows[index]) onChoose(rows[index], e);
      return true;
    }
    if (cmd === 'core:cancel') {
      if (title === 'Telescope' && !initial && query) {
        setQuery(source && search ? source + ' ' : '');
        setIndex(0);
      } else onClose();
      return true;
    }
    return false;
  });
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' });
  }, [index, query, rows]);
  const activeOptionId = rows[index] ? `${listId}-opt-${index}` : undefined;
  return (
    <Dialog
      title={title}
      onClose={onClose}
      animated={title !== 'Telescope'}
      className={telescope ? 'picker-modal discovery' : 'picker-modal'}
    >
      <div className="picker-input" data-key-scope={scope} ref={control}>
        <Search size={17} />
        <input
          autoFocus
          ref={inputRef}
          aria-controls={listId}
          aria-activedescendant={activeOptionId}
          aria-autocomplete="list"
          value={query}
          placeholder={tr(telescope ? 'Search notes, content or commands…' : placeholder)}
          aria-label={tr('{title} search', { title: tr(title) })}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
        />
      </div>
      {telescope && (
        <DiscoveryFilters
          source={source}
          select={(id) => {
            setQuery((id ? id + ' ' : '') + term);
            setIndex(0);
            inputRef.current?.focus();
          }}
        />
      )}
      <div className={telescope ? 'discovery-body' : 'picker-body'}>
        <div className="picker-items" id={listId} aria-label={tr(title)}>
          {showRecent && visible.length > 0 && (
            <div className="note-section-header">{tr('Recent Notes')}</div>
          )}
          {visible.map(({ item, label, detail, indices }, i) => (
            <button
              id={`${listId}-opt-${i}`}
              aria-current={index === i ? 'true' : undefined}
              className={index === i ? 'picked' : ''}
              ref={i === index ? active : null}
              key={item.key || item.label}
              title={detail ? `${label} — ${detail}` : label}
              onMouseMove={() => {
                if (index !== i) setIndex(i);
              }}
              onClick={(e) => onChoose(item, e)}
            >
              {item.line && item.source !== '#' ? (
                React.createElement(resultIcons[item.source] || FileText)
              ) : item.source === 'b' ? (
                <Notebook />
              ) : item.source === 't' ? (
                <Tag />
              ) : item.source === '>' ? (
                <Command />
              ) : item.source === '#' ? (
                item.detailKey === 'Task' ? (
                  <CheckSquare />
                ) : (
                  <Hash />
                )
              ) : (
                <FileText />
              )}
              <span>{renderHighlighted(label, indices)}</span>
              <small>{detail}</small>
            </button>
          ))}
          {!visible.length && (
            <p className="no-results">
              {tr(remote.loading ? 'Searching…' : remote.error ? 'Search failed' : 'No matches')}
            </p>
          )}
        </div>
        {telescope && <DiscoveryPreview {...visible[index]} />}
      </div>
      <footer className="picker-footer">
        {tr('↑ ↓ to select')} <span>{tr('↵ to open')}</span>
        {telescope && rows[index]?.noteId && <span>{tr('⌘ ↵ new tab')}</span>}
        {totalMatched > visible.length && (
          <span>
            {' '}
            · {visible.length}/{totalMatched}
          </span>
        )}
      </footer>
    </Dialog>
  );
}
export function Fields({ title, fields, submit = 'Save', onSubmit, onClose, detail }) {
  const [values, setValues] = useState(Object.fromEntries(fields.map((f) => [f.key, f.value ?? ''])));
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        className="fieldform"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(values);
        }}
      >
        {detail && <p>{tr(detail)}</p>}
        {fields.map((f) =>
          f.type === 'notebookIcon' ? (
            <div className="field-icon" key={f.key}>
              {tr(f.label)}
              <IconPicker
                value={values[f.key]}
                onChange={(value) => setValues({ ...values, [f.key]: value })}
              />
            </div>
          ) : f.type === 'checkbox' ? (
            <label key={f.key} className="field-check">
              <input
                type="checkbox"
                checked={Boolean(values[f.key])}
                onChange={(e) => setValues({ ...values, [f.key]: e.target.checked })}
              />
              <span>{tr(f.label)}</span>
            </label>
          ) : (
            <label key={f.key}>
              {tr(f.label)}
              {f.options ? (
                <select
                  value={values[f.key]}
                  onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                >
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.labelKey ? tr(o.labelKey) : o.label}
                    </option>
                  ))}
                </select>
              ) : f.multiline ? (
                <textarea
                  value={values[f.key]}
                  rows={8}
                  onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                />
              ) : (
                <input
                  type={f.type || 'text'}
                  autoFocus={fields[0] === f}
                  required={f.required}
                  value={values[f.key]}
                  onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                />
              )}
            </label>
          ),
        )}
        <footer>
          <button type="button" onClick={onClose}>
            {tr('Cancel')}
          </button>
          <button type="submit" className="primary">
            {tr(submit)}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
