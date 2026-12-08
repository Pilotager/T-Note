import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { fold } from '../../lib/bridge';
import { feedback, tr } from '../../lib/locale';
import { ShortcutPreferences } from './ShortcutPreferences';
import { chooseTab, Field, preferenceTabs } from './primitives';
import { EditingTab, GeneralTab, PreviewTab, ThemesTab } from './tabs/GeneralTabs';
import {
  BackupTab,
  IntegrationsTab,
  LocalServerTab,
  PluginsTab,
  SharingTab,
  SyncTab,
} from './tabs/ServiceTabs';
import '../../styles/preferences.css';

export default function Preferences({
  initialTab,
  onClose,
  prefs = {},
  onPrefs,
  onAction,
  nativeWindow = false,
}) {
  const [tab, setTab] = useState(() => chooseTab(initialTab));
  const [settings, setSettings] = useState(null);
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [plugins, setPlugins] = useState([]);
  const [books, setBooks] = useState([]);
  const alive = useRef(true);
  const box = useRef(null);
  const statusTimer = useRef(null);

  function say(text) {
    setMessage(String(text || ''));
  }

  useEffect(() => {
    alive.current = true;
    const prior = document.activeElement;
    box.current?.focus();
    Promise.all([fold.service('settings:get'), fold.service('plugins:list'), fold.load()])
      .then(([s, p, db]) => {
        if (alive.current) {
          setSettings(s);
          setPlugins(p);
          setBooks(db.books || []);
        }
      })
      .catch((e) => alive.current && say(e.message));
    return () => {
      alive.current = false;
      clearTimeout(statusTimer.current);
      prior?.focus?.();
    };
  }, []);

  useEffect(() => {
    if (initialTab) setTab(chooseTab(initialTab));
  }, [initialTab]);

  async function run(fn, success) {
    if (busy) return;
    setBusy(true);
    say('');
    try {
      const value = await fn();
      if (alive.current && success) say(typeof success === 'function' ? success(value) : success);
      return value;
    } catch (e) {
      if (alive.current) say(e.message || String(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const service = (n, p) => fold.service(n, p);
  const copy = (text) => fold.copyText(text);
  const value = (k) => (Object.hasOwn(draft, k) ? draft[k] : (settings?.[k] ?? ''));
  const edit = (k, v) => setDraft((d) => ({ ...d, [k]: v }));

  async function write(p) {
    const next = await service('settings:set', p);
    if (alive.current) {
      setSettings(next);
      setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !Object.hasOwn(p, k))));
    }
    return next;
  }

  function saveButton(keys, extra) {
    return (
      <div className="fp-actions">
        <button
          className="fp-primary"
          disabled={busy}
          onClick={() =>
            run(
              () =>
                write({
                  ...Object.fromEntries(
                    keys.filter((k) => Object.hasOwn(draft, k)).map((k) => [k, draft[k]]),
                  ),
                  ...extra,
                }),
              'Settings saved.',
            )
          }
        >
          {tr('Apply changes')}
        </button>
      </div>
    );
  }

  function input(k, label, opts = {}) {
    const { type = 'text', placeholder, secret = false, hint } = opts;
    return (
      <Field title={tr(label)} hint={tr(hint)}>
        <input
          type={type}
          value={secret ? (draft[k] ?? '') : value(k)}
          spellCheck="false"
          autoComplete={secret ? 'new-password' : 'off'}
          placeholder={secret && settings?.[k + 'Set'] ? tr('Saved with macOS Keychain') : tr(placeholder)}
          onChange={(e) => edit(k, type === 'number' ? Number(e.target.value) : e.target.value)}
        />
      </Field>
    );
  }

  const updatePrefs = (patch) =>
    run(async () => {
      await onPrefs?.(patch);
    }, 'Preference saved.');

  function switchTab(t) {
    setTab(t);
    say('');
  }

  function closeKeys(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const buttons = [
      ...box.current.querySelectorAll(
        'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]',
      ),
    ].filter((n) => n.getClientRects().length);
    if (!buttons.length) return;
    if (e.shiftKey && document.activeElement === buttons[0]) {
      e.preventDefault();
      buttons.at(-1).focus();
    } else if (!e.shiftKey && document.activeElement === buttons.at(-1)) {
      e.preventDefault();
      buttons[0].focus();
    }
  }

  return (
    <div
      className={'fp-overlay' + (nativeWindow ? ' fp-native' : '')}
      onMouseDown={(e) => {
        if (!nativeWindow && e.target === e.currentTarget) onClose();
      }}
    >
      {nativeWindow &&
        plugins.filter((x) => x.enabled && x.kind === 'theme').map((x) => <style key={x.id}>{x.css}</style>)}
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={tr('Preferences')}
        tabIndex={-1}
        className="fp-window"
        onKeyDown={closeKeys}
      >
        <div className="fp-titlebar">
          {!nativeWindow && (
            <button
              className="fp-close"
              aria-label={tr('Close preferences')}
              title={tr('Close')}
              onClick={onClose}
            >
              <X size={9} />
            </button>
          )}
          <span>{tr('Preferences')}</span>
        </div>
        <aside className="fp-nav">
          {preferenceTabs.map(([name, Icon]) => (
            <button key={name} className={tab === name ? 'current' : ''} onClick={() => switchTab(name)}>
              {tr(name)}
              <Icon size={15} />
            </button>
          ))}
        </aside>
        <main className="fp-content">
          <fieldset className="fp-scroll" disabled={busy}>
            {!settings ? (
              <p>{tr('Loading preferences…')}</p>
            ) : (
              <>
                {tab === 'General' && (
                  <GeneralTab
                    prefs={prefs}
                    books={books}
                    updatePrefs={updatePrefs}
                    onAction={onAction}
                    switchTab={switchTab}
                  />
                )}
                {tab === 'Themes' && <ThemesTab prefs={prefs} plugins={plugins} updatePrefs={updatePrefs} />}
                {tab === 'Editing' && <EditingTab prefs={prefs} updatePrefs={updatePrefs} say={say} />}
                {tab === 'Preview' && <PreviewTab prefs={prefs} updatePrefs={updatePrefs} />}
                {tab === 'Sync' && (
                  <SyncTab
                    settings={settings}
                    busy={busy}
                    value={value}
                    edit={edit}
                    input={input}
                    saveButton={saveButton}
                    run={run}
                    service={service}
                    setSettings={setSettings}
                  />
                )}
                {tab === 'Backup' && (
                  <BackupTab
                    settings={settings}
                    busy={busy}
                    run={run}
                    service={service}
                    write={write}
                    setSettings={setSettings}
                    onAction={onAction}
                  />
                )}
                {tab === 'Keybindings' && <ShortcutPreferences prefs={prefs} onPrefs={onPrefs} />}
                {tab === 'Local Server' && (
                  <LocalServerTab
                    settings={settings}
                    draft={draft}
                    input={input}
                    saveButton={saveButton}
                    run={run}
                    service={service}
                    write={write}
                    copy={copy}
                    setSettings={setSettings}
                  />
                )}
                {tab === 'Integrations' && (
                  <IntegrationsTab
                    value={value}
                    edit={edit}
                    input={input}
                    saveButton={saveButton}
                    prefs={prefs}
                    updatePrefs={updatePrefs}
                  />
                )}
                {tab === 'Plugins' && (
                  <PluginsTab
                    plugins={plugins}
                    setPlugins={setPlugins}
                    busy={busy}
                    run={run}
                    service={service}
                  />
                )}
                {tab === 'Sharing' && <SharingTab input={input} saveButton={saveButton} />}
              </>
            )}
          </fieldset>
          {(busy || message || settings?.lastError) && (
            <div className="fp-message" role="status">
              {busy ? tr('Working…') : feedback(message || settings.lastError)}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
