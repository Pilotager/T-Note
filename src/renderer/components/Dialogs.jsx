import { tr, getLocale, commandLabel } from '../lib/locale';
import { useControlKeys, moveIndex } from './ControlKeys';
import { MotionSurface } from './MotionSurfaces';
import { useIsPresent } from 'motion/react';
import { IconPicker } from './NotebookIcon';
import React, { useEffect, useRef, useState } from 'react';
import { Search, X, Command, Notebook, Tag, FileText, Hash, CheckSquare } from 'lucide-react';
export function Dialog({ title, onClose, children, wide = false, animated = true, className = '' }) {
  const ref = useRef(null);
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
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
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
    el.addEventListener('keydown', trap);
    return () => {
      el.removeEventListener('keydown', trap);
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
      <MotionSurface
        effect="backdrop"
        enabled={animated}
        className="modal-backdrop"
        aria-hidden="true"
      />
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
      if (buf) out.push(marking ? <mark className="picker-match" key={i}>{buf}</mark> : buf);
      buf = '';
      marking = hit;
    }
    buf += text[i];
  }
  if (buf) out.push(marking ? <mark className="picker-match" key="end">{buf}</mark> : buf);
  return out;
}

export function Picker({ title, items, onChoose, onClose, initial = '', placeholder = 'Search…' }) {
  const [query, setQuery] = useState(initial),
    [index, setIndex] = useState(0),
    active = useRef(null);
  const source = query.match(/^([>nbth#])\s+/)?.[1],
    search = query.replace(/^([>nbth#])\s+/, '').toLocaleLowerCase();
  const itemLabel = (item) =>
    item.labelKey
      ? tr(item.labelKey)
      : item.commandId && getLocale() !== 'en'
        ? commandLabel(item.commandId)
        : item.label;
  const itemDetail = (item) => (item.detailKey ? tr(item.detailKey) : item.detail);
  const scored = [];
  for (const item of items) {
    if (source && item.source !== source) continue;
    const label = itemLabel(item);
    const detail = itemDetail(item);
    const labelHit = fuzzyMatch(label, search);
    if (labelHit.matched) {
      scored.push({ item, label, detail, score: labelHit.score + 5, indices: labelHit.indices });
      continue;
    }
    const combinedHit = fuzzyMatch([item.label, item.detail, label, detail].filter(Boolean).join(' '), search);
    if (combinedHit.matched) {
      scored.push({ item, label, detail, score: combinedHit.score, indices: [] });
    }
  }
  if (search) scored.sort((a, b) => b.score - a.score);
  const rows = scored.map((entry) => entry.item);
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
  }, [index, query]);
  return (
    <Dialog title={title} onClose={onClose} animated={title !== 'Telescope'} className="picker-modal">
      <div className="picker-input" data-key-scope={scope} ref={control}>
        <Search size={17} />
        <input
          autoFocus
          value={query}
          placeholder={tr(placeholder)}
          aria-label={tr('{title} search', { title: tr(title) })}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
        />
      </div>
      <div className="picker-items">
        {scored.map(({ item, label, detail, indices }, i) => (
          <button
            className={index === i ? 'picked' : ''}
            ref={i === index ? active : null}
            key={item.key || item.label}
            title={detail ? `${label} — ${detail}` : label}
            onMouseEnter={() => setIndex(i)}
            onClick={(e) => onChoose(item, e)}
          >
            {item.source === 'b' ? (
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
        {!scored.length && <p className="no-results">{tr('No matches')}</p>}
      </div>
      <footer className="picker-footer">
        {tr('↑ ↓ to select')} <span>{tr('↵ to open')}</span>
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
