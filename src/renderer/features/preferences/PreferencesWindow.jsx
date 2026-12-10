import { feedback, tr, useLanguage } from '../../lib/locale';
import { fold as api } from '../../lib/bridge';
import React, { useEffect, useRef, useState } from 'react';
import Preferences from './Preferences';
export default function PreferencesWindow() {
  const locale = useLanguage();
  useEffect(() => {
    document.title = tr('Preferences');
  }, [locale]);
  const [plugins, setPlugins] = useState([]);
  const [db, setDB] = useState(null),
    [error, setError] = useState(''),
    [tab, setTab] = useState(new URLSearchParams(location.hash.split('?')[1]).get('tab') || 'general');
  const [osDark, setOsDark] = useState(matchMedia('(prefers-color-scheme:dark)').matches);
  const refreshTicket = useRef(0);
  const mounted = useRef(true);
  async function refresh() {
    const ticket = ++refreshTicket.current;
    const [state, items] = await Promise.all([api.command('prefs.get'), api.service('plugins:list')]);
    if (ticket !== refreshTicket.current || !mounted.current) return;
    setDB(state);
    setPlugins(items);
  }
  useEffect(() => {
    mounted.current = true;
    refresh().catch((e) => setError(e.message));
    const off = api.onChanged((info) => {
      if (info?.type === 'note' || info?.type === 'agent') return;
      refresh().catch((e) => setError(e.message));
    });
    const offAction = api.onCommand((a) => {
      if (a.name === 'preferences') setTab(a.payload?.tab || 'general');
    });
    const m = matchMedia('(prefers-color-scheme:dark)'),
      change = (e) => setOsDark(e.matches);
    m.addEventListener('change', change);
    return () => {
      mounted.current = false;
      off();
      offAction();
      m.removeEventListener('change', change);
    };
  }, []);
  async function save(patch) {
    for (const [key, value] of Object.entries(patch)) await api.command('prefs.set', { key, value });
    await refresh();
  }
  async function action(name) {
    try {
      if (name === 'openClipper' || name === 'openData') await api.system(name);
      else if (['backup', 'restoreBackup'].includes(name)) {
        await api.file(name);
        await refresh();
      }
    } catch (e) {
      setError(e.message);
    }
  }
  const theme = db?.prefs.theme || 'kanagawa';
  return (
    <div className={'desktop prefs-host theme-' + (theme === 'system' ? (osDark ? 'dark' : 'light') : theme)}>
      {plugins
        .filter((p) => p.enabled && p.css)
        .map((p) => (
          <style key={p.id}>{p.css}</style>
        ))}
      {db && (
        <Preferences
          nativeWindow
          initialTab={tab}
          onClose={() => api.system('closePreferences')}
          prefs={db.prefs}
          books={db.books}
          plugins={plugins}
          onPluginsChange={setPlugins}
          onPrefs={save}
          notify={setError}
          onAction={action}
        />
      )}
      {error && (
        <div className="toast" role="status" onClick={() => setError('')}>
          {feedback(error)}
        </div>
      )}
    </div>
  );
}
