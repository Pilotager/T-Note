import { tr, commandLabel as commandName, feedback } from '../../lib/locale';
import { fold } from '../../lib/bridge';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronRight, RotateCcw, Search } from 'lucide-react';
import { catalog, scopeNames, keySymbol, keyEvent, normalize } from '../../lib/key-router';
import '../../styles/shortcuts.css';

const sources = {
  mac: 'macOS',
  print: 'Print',
  vim: 'Vim',
  sublime: 'Sublime Text',
  native: 'macOS text',
  user: 'keymap.json',
};

export function ShortcutPreferences({ prefs, onPrefs }) {
  const [filter, setFilter] = useState(''),
    [scope, setScope] = useState(''),
    [modifiedOnly, setModifiedOnly] = useState(false),
    [collapsed, setCollapsed] = useState({}),
    [editing, setEditing] = useState(null),
    [input, setInput] = useState(''),
    [recording, setRecording] = useState(false),
    [message, setMessage] = useState('');

  const rows = useMemo(() => catalog(prefs), [prefs]);

  const conflictsByKey = useMemo(() => {
    const byKey = new Map();
    for (const r of rows) {
      if (!r.sequence || r.command === 'unset!' || r.command === 'native!') continue;
      const k = r.scope + '|' + r.sequence;
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(r);
    }
    const conflicts = new Map();
    for (const group of byKey.values()) {
      if (group.length > 1 && group.some((r) => r.modified || r.source === 'user')) {
        for (const r of group) {
          const other = group.find((x) => x.id !== r.id);
          if (other) conflicts.set(r.id, other);
        }
      }
    }
    return conflicts;
  }, [rows]);

  const filtered = useMemo(() => {
    const q = filter.toLowerCase().trim();
    return rows.filter(
      (r) =>
        (!scope || r.scope === scope) &&
        (!modifiedOnly || r.modified || r.source === 'user') &&
        (!q ||
          [
            r.command,
            commandName(r.command),
            tr(scopeNames[r.scope]),
            scopeNames[r.scope],
            r.sequence,
            keySymbol(r.sequence),
            tr(sources[r.source]),
          ]
            .join(' ')
            .toLowerCase()
            .includes(q)),
    );
  }, [rows, scope, modifiedOnly, filter]);

  const grouped = useMemo(() => {
    const map = new Map();
    for (const r of filtered) {
      if (!map.has(r.scope)) map.set(r.scope, []);
      map.get(r.scope).push(r);
    }
    return [...map.entries()];
  }, [filtered]);

  const modifiedCount = useMemo(
    () => rows.filter((r) => r.modified || r.source === 'user').length,
    [rows],
  );

  const inputRef = useRef(null);
  useEffect(() => {
    if (!recording) return;
    let strokes = [];
    function capture(e) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat || e.isComposing) return;
      const key = keyEvent(e);
      if (key) {
        strokes.push(key);
        setInput(strokes.join(' '));
      }
    }
    fold.system('recordShortcut', { enabled: true }).catch((e) => setMessage(e.message));
    window.addEventListener('keydown', capture, true);
    return () => {
      window.removeEventListener('keydown', capture, true);
      fold.system('recordShortcut', { enabled: false }).catch(() => {});
    };
  }, [recording]);

  function close() {
    setRecording(false);
    setEditing(null);
  }

  async function update(row, value) {
    try {
      const next = { ...prefs.shortcutOverrides };
      if (value === undefined) delete next[row.id];
      else next[row.id] = normalize(value);
      await onPrefs({ shortcutOverrides: next });
      close();
      setMessage('');
    } catch (e) {
      setMessage(e.message);
    }
  }

  const chosen = rows.find((row) => row.id === editing);
  const conflict =
    chosen &&
    rows.find(
      (r) =>
        r.id !== chosen.id &&
        r.scope === chosen.scope &&
        r.sequence === normalize(input) &&
        !r.shadowed &&
        r.sequence,
    );

  return (
    <div className="fp-keys" data-setting-id="keybindings">
      <h3>{tr('Keyboard shortcuts')}</h3>
      <div className="fp-key-profiles">
        <label className="fp-key-profile">
          <span>{tr('Vim keymap')}</span>
          <input
            type="checkbox"
            role="switch"
            aria-label={tr('Vim keymap')}
            checked={!!prefs.vimMode}
            onChange={(e) => onPrefs({ vimMode: e.target.checked })}
          />
        </label>
        <label className="fp-key-profile">
          <span>{tr('Sublime Text keymap')}</span>
          <input
            type="checkbox"
            role="switch"
            aria-label={tr('Sublime Text keymap')}
            checked={!!prefs.sublimeKeymap}
            onChange={(e) => onPrefs({ sublimeKeymap: e.target.checked })}
          />
        </label>
      </div>
      <div className="fp-key-tools">
        <label>
          <Search size={14} />
          <input
            aria-label={tr('Search keybindings')}
            placeholder={tr('Search commands or shortcuts…')}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <select
          value={scope}
          aria-label={tr('Keybinding scope')}
          onChange={(e) => setScope(e.target.value)}
        >
          <option value="">{tr('All contexts')}</option>
          {[...new Set(rows.map((r) => r.scope))].map((s) => (
            <option key={s} value={s}>
              {tr(scopeNames[s] || s)}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={'fp-filter-chip' + (modifiedOnly ? ' active' : '')}
          aria-pressed={modifiedOnly}
          onClick={() => setModifiedOnly((v) => !v)}
        >
          {tr('Modified only')} ({modifiedCount})
        </button>
      </div>
      {chosen && (
        <div className="fp-binding-editor" data-record-shortcut="true">
          <strong>{commandName(chosen.command)}</strong>
          <small>{tr(scopeNames[chosen.scope] || chosen.scope)}</small>
          <div>
            <input
              ref={inputRef}
              aria-label={tr('Shortcut sequence')}
              placeholder="cmd-k cmd-b"
              readOnly={recording}
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <button
              onClick={() => {
                if (!recording) setInput('');
                setRecording(!recording);
              }}
            >
              {recording ? tr('Stop recording') : tr('Record keys')}
            </button>
          </div>
          {conflict && (
            <p className="fp-conflict-note">
              <AlertTriangle size={12} />{' '}
              {tr('Also assigned here to {name}.', { name: commandName(conflict.command) })}
            </p>
          )}
          <div>
            <button onClick={close}>{tr('Cancel')}</button>
            <button onClick={() => update(chosen, undefined)}>{tr('Reset')}</button>
            <button onClick={() => update(chosen, '')}>{tr('Disable')}</button>
            <button disabled={!input.trim()} onClick={() => update(chosen, input)}>
              {tr('Save')}
            </button>
          </div>
        </div>
      )}
      <div className="fp-key-count">{tr('{n} bindings', { n: filtered.length })}</div>
      <div className="fp-key-rows">
        {grouped.map(([groupScope, items]) => {
          const isCollapsed = !filter.trim() && !!collapsed[groupScope];
          const groupConflicts = items.filter((r) => conflictsByKey.has(r.id)).length;
          return (
            <div className="fp-key-group" key={groupScope}>
              <button
                type="button"
                className="fp-key-group-head"
                aria-expanded={!isCollapsed}
                onClick={() => setCollapsed((c) => ({ ...c, [groupScope]: !isCollapsed }))}
              >
                <ChevronRight size={13} className={isCollapsed ? '' : 'open'} />
                <span>{tr(scopeNames[groupScope] || groupScope)}</span>
                <em className="fp-key-group-count">{items.length}</em>
                {groupConflicts > 0 && (
                  <em className="fp-conflict-badge">
                    <AlertTriangle size={11} /> {tr('{n} conflicts', { n: groupConflicts })}
                  </em>
                )}
              </button>
              {!isCollapsed &&
                items.map((row) => {
                  const rowConflict = conflictsByKey.get(row.id);
                  const editable = !['user', 'native'].includes(row.source) && row.command !== 'unset!';
                  return (
                    <div
                      className={
                        'fp-key-row-wrap' +
                        (row.modified ? ' modified' : '') +
                        (rowConflict ? ' has-conflict' : '')
                      }
                      key={row.id}
                    >
                      <button
                        type="button"
                        className={'fp-key-row' + (row.shadowed ? ' overridden' : '')}
                        title={row.selector + ' · ' + row.command}
                        disabled={!editable}
                        onClick={() => {
                          setEditing(row.id);
                          setInput(row.sequence);
                          setRecording(false);
                          setMessage('');
                        }}
                      >
                        <span>
                          {commandName(row.command)}
                          <small>
                            {tr(scopeNames[row.scope] || row.selector)} · {tr(sources[row.source])}
                          </small>
                        </span>
                        <span className="fp-key-row-end">
                          {rowConflict && (
                            <span
                              className="fp-conflict-pill"
                              title={tr('Conflicts with {name}', { name: commandName(rowConflict.command) })}
                            >
                              <AlertTriangle size={11} /> {tr('Conflict')}
                            </span>
                          )}
                          <kbd>{keySymbol(row.sequence) || tr('Unassigned')}</kbd>
                        </span>
                      </button>
                      {rowConflict && (
                        <button
                          type="button"
                          className="fp-row-action"
                          title={tr('Jump to conflicting binding')}
                          onClick={() => {
                            setScope(rowConflict.scope);
                            setFilter(rowConflict.sequence);
                            setModifiedOnly(false);
                          }}
                        >
                          {tr('View')}
                        </button>
                      )}
                      {row.modified && editable && (
                        <button
                          type="button"
                          className="fp-row-action fp-row-reset"
                          title={tr('Reset')}
                          onClick={() => update(row, undefined)}
                        >
                          <RotateCcw size={11} /> {tr('Reset')}
                        </button>
                      )}
                    </div>
                  );
                })}
            </div>
          );
        })}
      </div>
      <div className="fp-actions">
        <button onClick={() => fold.system('openKeymap').catch((e) => setMessage(e.message))}>
          {tr('Open keymap.json')}
        </button>
        <button
          onClick={async () => {
            try {
              await fold.system('reloadKeymap');
              setMessage('Keymap reloaded.');
            } catch (e) {
              setMessage(e.message);
            }
          }}
        >
          {tr('Reload file')}
        </button>
        <button
          onClick={() => {
            close();
            onPrefs({ keybindings: {}, shortcutOverrides: {} });
          }}
        >
          <RotateCcw size={12} /> {tr('Restore defaults')}
        </button>
      </div>
      {(message || prefs.userKeymapError) && (
        <p role="status">{feedback(message || prefs.userKeymapError)}</p>
      )}
    </div>
  );
}
