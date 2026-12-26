import { Usage } from './Usage';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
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
  SyncTab,
} from './tabs/ServiceTabs';

const SETTINGS_INDEX = [
  { id: 'usage', tab: 'General', label: 'Local usage', keywords: 'counts 使用统计 本机' },
  { id: 'language', tab: 'General', label: 'Language', keywords: 'language locale 语言 中文 english' },
  { id: 'defaultBook', tab: 'General', label: 'Default notebook', keywords: 'notebook inbox 默认 笔记本' },
  { id: 'pinTasks', tab: 'General', label: 'Pin Task Center to sidebar', keywords: 'tasks sidebar 任务中心 侧栏' },
  { id: 'pinDaily', tab: 'General', label: 'Pin Daily Note to sidebar', keywords: 'journal daily sidebar 日记 侧栏' },
  { id: 'quickNote', tab: 'General', label: 'Global Quick Note', keywords: 'quick note global 快捷键 全局' },
  { id: 'background', tab: 'General', label: 'Menu bar background mode', keywords: 'tray background dock 后台 菜单栏' },
  { id: 'privacy', tab: 'General', label: 'Privacy protection', keywords: 'screenshot privacy 隐私 截屏' },
  { id: 'theme', tab: 'Themes', label: 'Interface theme', keywords: 'theme dark light kanagawa 主题 外观 深色 浅色' },
  { id: 'livePreview', tab: 'Editing', label: 'Live Preview', keywords: 'markdown 实时编辑' },
  { id: 'autoCloseBrackets', tab: 'Editing', label: 'Auto-close brackets and quotes', keywords: '括号 引号 配对' },
  { id: 'writing', tab: 'Editing', label: 'Writing Preferences', keywords: 'paste caret typewriter 光标 聚焦 打字机 粘贴' },
  { id: 'toolbar', tab: 'Editing', label: 'Customize Formatting Toolbar', keywords: 'format 工具栏 格式' },
  { id: 'editorFontSize', tab: 'Editing', label: 'Font size', keywords: 'editor font size px 字号 字体 大小' },
  { id: 'editorLineHeight', tab: 'Editing', label: 'Line height', keywords: 'line height spacing 行高 行距' },
  { id: 'tabSize', tab: 'Editing', label: 'Tab size', keywords: 'tab indent spaces 缩进 制表符' },
  { id: 'vim', tab: 'Editing', label: 'Vim keybindings', keywords: 'vim modal relative line numbers 快捷键' },
  { id: 'lineNumbers', tab: 'Editing', label: 'Line numbers', keywords: 'line numbers gutter 行号' },
  { id: 'readableWidth', tab: 'Editing', label: 'Readable line length', keywords: 'readable width wrap 行宽 换行' },
  { id: 'previewFontSize', tab: 'Preview', label: 'Reading font size', keywords: 'preview reading font size 预览 字号' },
  { id: 'keybindings', tab: 'Keybindings', label: 'Keyboard shortcuts', keywords: 'keybindings shortcut sublime vim keymap 快捷键 键位' },
  { id: 'sync', tab: 'Data', label: 'CouchDB', keywords: 'sync couchdb database url 同步 数据库' },
  { id: 'backup', tab: 'Data', label: 'Continuous backup', keywords: 'backup snapshot restore folder 备份 快照 恢复 目录' },
  { id: 'attachments', tab: 'Data', label: 'Attachments & Storage', keywords: 'attachments storage orphan blob cleanup 附件 存储 清理 空间' },
  { id: 'ai', tab: 'Integrations', label: 'AI Integrations', keywords: 'ai openai anthropic model key prompt 模型 智能' },
  { id: 'mcp', tab: 'Integrations', label: 'MCP and local HTTP server', keywords: 'mcp port token server agent claude codex cursor 端口 令牌 本地服务' },
  { id: 'github', tab: 'Integrations', label: 'GitHub', keywords: 'github token snippet 代码片段' },
  { id: 'plugins', tab: 'Integrations', label: 'Installed plugins', keywords: 'plugins theme folder 插件 扩展' },
];

export default function Preferences({
  initialTab,
  onClose,
  prefs = {},
  books: externalBooks,
  plugins: externalPlugins,
  onPluginsChange,
  onPrefs,
  onAction,
  nativeWindow = false,
}) {
  const [tab, setTab] = useState(() => chooseTab(initialTab));
  const [settings, setSettings] = useState(null);
  const [draft, setDraft] = useState({});
  const [fieldStatus, setFieldStatus] = useState({});
  const [searchQuery, setSearchQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [localPlugins, setLocalPlugins] = useState(externalPlugins || []);
  const [localBooks, setLocalBooks] = useState(externalBooks || []);
  const plugins = externalPlugins ?? localPlugins;
  const books = externalBooks ?? localBooks;
  const setPlugins = (next) => {
    setLocalPlugins(next);
    onPluginsChange?.(next);
  };
  const alive = useRef(true);
  const box = useRef(null);
  const scrollRef = useRef(null);
  const draftRef = useRef({});
  const settingsRef = useRef(null);
  const debounceTimers = useRef(new Map());
  const statusTimers = useRef(new Map());
  draftRef.current = draft;
  settingsRef.current = settings;

  function say(text) {
    setMessage(String(text || ''));
  }

  function flushPendingDrafts() {
    if (!debounceTimers.current.size) return Promise.resolve();
    const patch = {};
    for (const [k, timer] of debounceTimers.current.entries()) {
      clearTimeout(timer);
      if (Object.hasOwn(draftRef.current, k) && draftRef.current[k] !== settingsRef.current?.[k]) {
        patch[k] = draftRef.current[k];
      }
    }
    debounceTimers.current.clear();
    if (!Object.keys(patch).length) return Promise.resolve();
    return fold.service('settings:set', patch).catch(() => {});
  }

  function closeNow() {
    void flushPendingDrafts().finally(() => onClose());
  }

  function markField(k, state, text, autoClearMs = 0) {
    clearTimeout(statusTimers.current.get(k));
    setFieldStatus((prev) => ({ ...prev, [k]: { state, text } }));
    if (autoClearMs > 0) {
      statusTimers.current.set(
        k,
        setTimeout(() => {
          if (alive.current) {
            setFieldStatus((prev) => {
              const next = { ...prev };
              delete next[k];
              return next;
            });
          }
        }, autoClearMs),
      );
    }
  }

  useEffect(() => {
    alive.current = true;
    const prior = document.activeElement;
    box.current?.focus();
    const tasks = [
      fold.service('settings:get'),
      externalPlugins ? Promise.resolve(null) : fold.service('plugins:list'),
      externalBooks ? Promise.resolve(null) : fold.command('prefs.get'),
    ];
    Promise.all(tasks)
      .then(([s, p, meta]) => {
        if (!alive.current) return;
        setSettings(s);
        if (p) setLocalPlugins(p);
        if (meta?.books) setLocalBooks(meta.books);
      })
      .catch((e) => alive.current && say(e.message));
    const onUnload = () => {
      void flushPendingDrafts();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      alive.current = false;
      window.removeEventListener('beforeunload', onUnload);
      void flushPendingDrafts();
      for (const timer of statusTimers.current.values()) clearTimeout(timer);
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
      setDraft((d) =>
        Object.fromEntries(
          Object.entries(d).filter(([k, currentVal]) => !Object.hasOwn(p, k) || currentVal !== p[k]),
        ),
      );
    }
    return next;
  }

  async function commitField(k, rawValue) {
    clearTimeout(debounceTimers.current.get(k));
    debounceTimers.current.delete(k);
    if (settingsRef.current && settingsRef.current[k] === rawValue) {
      setDraft((d) => {
        if (!Object.hasOwn(d, k)) return d;
        const next = { ...d };
        delete next[k];
        return next;
      });
      return;
    }
    markField(k, 'saving', tr('Saving…'));
    try {
      await write({ [k]: rawValue });
      if (alive.current) markField(k, 'saved', tr('Saved ✓'), 2000);
    } catch (e) {
      if (alive.current) markField(k, 'error', feedback(e.message || String(e)));
    }
  }

  function scheduleAutoSave(k, nextValue) {
    clearTimeout(debounceTimers.current.get(k));
    debounceTimers.current.set(
      k,
      setTimeout(() => {
        if (alive.current) void commitField(k, nextValue);
      }, 600),
    );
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
    const { type = 'text', placeholder, secret = false, hint, id = k } = opts;
    return (
      <Field id={id} title={tr(label)} hint={tr(hint)} status={fieldStatus[k]}>
        <input
          type={type}
          value={secret ? (draft[k] ?? '') : value(k)}
          spellCheck="false"
          autoComplete={secret ? 'new-password' : 'off'}
          placeholder={secret && settings?.[k + 'Set'] ? tr('Saved with macOS Keychain') : tr(placeholder)}
          onChange={(e) => {
            const nextVal = type === 'number' ? Number(e.target.value) : e.target.value;
            edit(k, nextVal);
            if (!secret) scheduleAutoSave(k, nextVal);
          }}
          onBlur={(e) => {
            if (secret || !Object.hasOwn(draftRef.current, k)) return;
            const nextVal = type === 'number' ? Number(e.target.value) : e.target.value;
            void commitField(k, nextVal);
          }}
        />
      </Field>
    );
  }

  const updatePrefs = (patch) =>
    run(async () => {
      await onPrefs?.(patch);
    }, 'Preference saved.');

  function switchTab(t, focusId) {
    const resolved = chooseTab(t);
    setTab(resolved);
    say('');
    if (focusId) {
      requestAnimationFrame(() => {
        const el = scrollRef.current?.querySelector(`[data-setting-id="${CSS.escape(focusId)}"]`);
        if (!el) return;
        if (el.tagName === 'DETAILS') el.open = true;
        const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ behavior: reduceMotion ? 'instant' : 'smooth', block: 'center' });
        el.classList.remove('fp-jump-highlight');
        void el.offsetWidth;
        el.classList.add('fp-jump-highlight');
        setTimeout(() => el.classList.remove('fp-jump-highlight'), 1500);
      });
    }
  }

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return SETTINGS_INDEX.filter((item) =>
      [item.label, tr(item.label), item.tab, tr(item.tab), item.keywords].join(' ').toLowerCase().includes(q),
    );
  }, [searchQuery]);

  function closeKeys(e) {
    if (e.key === 'Escape') {
      if (searchQuery) {
        e.preventDefault();
        e.stopPropagation();
        setSearchQuery('');
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      closeNow();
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
        if (!nativeWindow && e.target === e.currentTarget) closeNow();
      }}
    >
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
              onClick={closeNow}
            >
              <X size={9} />
            </button>
          )}
          <span>{tr('Preferences')}</span>
        </div>
        <aside className="fp-nav">
          <div className="fp-nav-search">
            <Search size={13} aria-hidden="true" />
            <input
              type="text"
              aria-label={tr('Search settings')}
              placeholder={tr('Search settings…')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchMatches.length > 0) {
                  e.preventDefault();
                  const hit = searchMatches[0];
                  switchTab(hit.tab, hit.id);
                  setSearchQuery('');
                }
              }}
            />
            {searchQuery && (
              <button
                type="button"
                className="fp-nav-clear"
                aria-label={tr('Clear')}
                onClick={() => setSearchQuery('')}
              >
                <X size={11} />
              </button>
            )}
          </div>
          {searchQuery.trim() ? (
            <div className="fp-nav-results" role="list">
              {searchMatches.length ? (
                searchMatches.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="fp-nav-hit"
                    onClick={() => {
                      switchTab(item.tab, item.id);
                      setSearchQuery('');
                    }}
                  >
                    <span>{tr(item.label)}</span>
                    <small>{tr(item.tab)}</small>
                  </button>
                ))
              ) : (
                <p className="fp-nav-empty">{tr('No matching settings')}</p>
              )}
            </div>
          ) : (
            preferenceTabs.map(([name, Icon]) => (
              <button key={name} className={tab === name ? 'current' : ''} onClick={() => switchTab(name)}>
                {tr(name)}
                <Icon size={15} />
              </button>
            ))
          )}
        </aside>
        <main className="fp-content">
          <fieldset className="fp-scroll" ref={scrollRef} disabled={busy}>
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
                {tab === 'General' && <Usage run={run}/>}
                {tab === 'Themes' && <ThemesTab prefs={prefs} plugins={plugins} updatePrefs={updatePrefs} />}
                {tab === 'Editing' && <EditingTab aiEnabled={settings.aiEnabled} prefs={prefs} updatePrefs={updatePrefs} say={say} />}
                {tab === 'Preview' && <PreviewTab prefs={prefs} updatePrefs={updatePrefs} />}
                {tab === 'Keybindings' && <ShortcutPreferences prefs={prefs} onPrefs={onPrefs} />}
                {tab === 'Data' && (
                  <>
                    <SyncTab
                      settings={settings}
                      busy={busy}
                      value={value}
                      edit={edit}
                      write={write}
                      input={input}
                      saveButton={saveButton}
                      run={run}
                      service={service}
                      setSettings={setSettings}
                    />
                    <BackupTab
                      settings={settings}
                      busy={busy}
                      run={run}
                      service={service}
                      write={write}
                      setSettings={setSettings}
                      onAction={onAction}
                    />
                  </>
                )}
                {tab === 'Integrations' && (
                  <>
                    <IntegrationsTab
                      value={value}
                      edit={edit}
                      write={write}
                      run={run}
                      input={input}
                      saveButton={saveButton}
                      prefs={prefs}
                      updatePrefs={updatePrefs}
                    />
                    <LocalServerTab
                      settings={settings}
                      input={input}
                      run={run}
                      service={service}
                      write={write}
                      copy={copy}
                      setSettings={setSettings}
                    />
                    <PluginsTab
                      plugins={plugins}
                      setPlugins={setPlugins}
                      busy={busy}
                      run={run}
                      service={service}
                    />
                  </>
                )}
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
