import { tr, commandLabel as commandName, feedback } from '../../lib/locale';
import { fold } from '../../lib/bridge';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, RotateCcw } from 'lucide-react';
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
    [editing, setEditing] = useState(null),
    [input, setInput] = useState(''),
    [recording, setRecording] = useState(false),
    [message, setMessage] = useState(''),
    [limit, setLimit] = useState(60);
  const rows = useMemo(() => catalog(prefs), [prefs]);
  const filtered = rows.filter(
    (r) =>
      (!scope || r.scope === scope) &&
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
        .includes(filter.toLowerCase()),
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
    <div className="fp-keys">
      <h3>{tr('Keyboard shortcuts')}</h3>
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
      <div className="fp-key-tools">
        <label>
          <Search size={14} />
          <input
            aria-label={tr('Search keybindings')}
            placeholder={tr('Search commands or shortcuts…')}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setLimit(60);
            }}
          />
        </label>
        <select
          value={scope}
          aria-label={tr('Keybinding scope')}
          onChange={(e) => {
            setScope(e.target.value);
            setLimit(60);
          }}
        >
          <option value="">{tr('All contexts')}</option>
          {[...new Set(rows.map((r) => r.scope))].map((s) => (
            <option key={s} value={s}>
              {tr(scopeNames[s] || s)}
            </option>
          ))}
        </select>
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
          {conflict && <p>{tr('Also assigned here to {name}.', { name: commandName(conflict.command) })}</p>}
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
        {filtered.slice(0, limit).map((row) => (
          <button
            type="button"
            className={'fp-key-row' + (row.shadowed ? ' overridden' : '')}
            key={row.id}
            title={row.selector + ' · ' + row.command}
            disabled={['user', 'native'].includes(row.source) || row.command === 'unset!'}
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
            <kbd>{keySymbol(row.sequence) || tr('Unassigned')}</kbd>
          </button>
        ))}
      </div>
      {filtered.length > limit && (
        <button onClick={() => setLimit((n) => n + 80)}>{tr('Show more bindings')}</button>
      )}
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
