import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { ClipboardList } from 'lucide-react';
import { fold } from '../../lib/bridge';
import { filterNotes } from '../../lib/catalog';
import { dispatchEditorEvent, onPluginsChanged } from '../../lib/events';
import { disposeAllPlugins, syncPluginRuntime } from '../../lib/plugin-runtime';
import { catalog as bindingCatalog, installKeyRouter } from '../../lib/key-router';
import { bookName, feedback, getLocale, localizedTemplate, tr } from '../../lib/locale';
import { bookBranch, notebookPath } from '../../lib/notebooks';
import { builtinTemplates, expandTemplate } from '../../lib/templates';
import { dispatchWorkspaceKey } from '../../lib/workspace-commands';
import { Fields, Picker } from '../../components/Dialogs';
import { MotionSurface, useReducedWorkspaceMotion, workspaceSpring } from '../../components/MotionSurfaces';
import Editor from '../editor/Editor';
import { GettingStarted } from '../guide/GettingStarted';
import { NoteList, Rail, statuses } from '../navigation';
import { buildContextItems } from './context-menu';
import { HistoryView } from './HistoryView';
import { initDB, PaneSlot, savedLayout } from './layout';
import { StatsDialog } from './StatsDialog';
import { runWorkspaceAction } from './workspace-actions';

const initial = savedLayout();

export default function WorkspaceApp() {
  const [db, setDB] = useState(initDB);
  const [ready, setReady] = useState(false);
  const [scope, setScope] = useState(initial.scope || 'all');
  const [workspace, setWorkspace] = useState(initial.workspace || null);
  const [id, setId] = useState(initial.id || null);
  const [selected, setSelected] = useState([]);
  const [sidebar, setSidebar] = useState(initial.sidebar !== false);
  const [focus, setFocus] = useState(false);
  const [mode, setMode] = useState(initial.mode || 'edit');
  const [collapsed, setCollapsed] = useState(initial.collapsed || {});
  const [sizes, setSizes] = useState(initial.sizes || [200, 260]);
  const [query, setQuery] = useState('');
  const [global, setGlobal] = useState(false);
  const [sort, setSort] = useState(initial.sort || { field: 'updatedAt', desc: true });
  const [modal, setModal] = useState(null);
  const [menu, setMenu] = useState(null);
  const [notice, setNotice] = useState('');
  const [templateId, setTemplateId] = useState(null);
  const [plugins, setPlugins] = useState([]);
  const [syncLabel, setSyncLabel] = useState('');
  const [activity, setActivity] = useState([]);
  const [serviceInfo, setServiceInfo] = useState({});
  const [showGuide, setShowGuide] = useState(false);
  const [osDark, setOsDark] = useState(() => matchMedia('(prefers-color-scheme:dark)').matches);

  const toastTimer = useRef();
  const pending = useRef(new Map());
  const seq = useRef(0);
  const fetchTicket = useRef(0);
  const actions = useRef();
  const history = useRef({ ids: [], index: -1 });
  const anchorId = useRef();
  const current = useRef();
  const shortcutState = useRef(null);

  const note = db.notes.find((n) => n.id === id);
  const locale = getLocale();
  const templates = useMemo(
    () => [...builtinTemplates.map(localizedTemplate), ...(db.prefs.templates || [])],
    [locale, db.prefs.templates],
  );
  const theme = db.prefs.theme || 'kanagawa';
  const actualTheme = theme === 'system' ? (osDark ? 'dark' : 'light') : theme;

  useEffect(() => {
    const q = matchMedia('(prefers-color-scheme:dark)');
    const fn = (e) => setOsDark(e.matches);
    q.addEventListener('change', fn);
    return () => q.removeEventListener('change', fn);
  }, []);

  const workspaceBooks = workspace ? bookBranch(db.books, workspace) : null;
  const localRows = db.notes.filter((n) => {
    if (!global && scope === 'trash') return n.trashed;
    if (n.trashed) return false;
    if (global) return true;
    if (workspaceBooks && !workspaceBooks.has(n.bookId)) return false;
    if (scope.startsWith('book:')) {
      const key = scope.slice(5);
      return collapsed[scope] ? bookBranch(db.books, key).has(n.bookId) : n.bookId === key;
    }
    if (scope.startsWith('tag:')) return n.tagIds.includes(scope.slice(4));
    if (scope.startsWith('status:')) return n.status === scope.slice(7);
    return true;
  });
  const rows = filterNotes(localRows, query, db.books, db.tags)
    .slice()
    .sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        (typeof a[sort.field] === 'string'
          ? a[sort.field].localeCompare(b[sort.field])
          : a[sort.field] - b[sort.field]) * (sort.desc ? -1 : 1),
    );
  const scopeName = global
    ? tr('Search')
    : scope === 'all'
      ? tr('All Notes')
      : scope === 'trash'
        ? tr('Trash')
        : scope === 'templates'
          ? tr('Note Templates')
          : scope.startsWith('book:')
            ? bookName(db.books.find((b) => b.id === scope.slice(5)))
            : scope.startsWith('tag:')
              ? db.tags.find((t) => t.id === scope.slice(4))?.name
              : tr(statuses[scope.slice(7)]);

  current.current = { id, selected, db, rows, scope };

  function notify(message) {
    clearTimeout(toastTimer.current);
    setNotice(String(message));
    toastTimer.current = setTimeout(() => setNotice(''), 5200);
  }

  const fail = (e) =>
    notify(String(e?.message || e).replace(/^Error invoking remote method '[^']+': Error: /, ''));

  async function reload() {
    const ticket = ++fetchTicket.current;
    const state = await fold.load();
    if (ticket !== fetchTicket.current) return;
    state.notes = state.notes.map((n) => ({ ...n, ...pending.current.get(n.id)?.patch }));
    if (current.current) current.current.db = state;
    setDB(state);
    return state;
  }

  async function pluginLoad() {
    try {
      setPlugins(await fold.service('plugins:list'));
    } catch {}
  }

  async function serviceState() {
    try {
      const info = await fold.service('settings:get');
      setServiceInfo(info);
      setSyncLabel(
        info.syncing
          ? 'Syncing'
          : info.lastSync
            ? tr('Synced at {time}', { time: new Date(info.lastSync).toLocaleTimeString(getLocale()) })
            : info.couchURL
              ? 'Sync configured'
              : '',
      );
      setActivity(info.activity || []);
    } catch {}
  }

  useEffect(() => {
    let live = true;
    const off = [
      fold.onChanged((info) => {
        if (info?.type === 'note' && info.note?.id) {
          setDB((prev) => {
            const exists = prev.notes.some((n) => n.id === info.note.id);
            const merged = exists
              ? prev.notes.map((n) =>
                  n.id === info.note.id
                    ? { ...info.note, ...pending.current.get(n.id)?.patch }
                    : n,
                )
              : [info.note, ...prev.notes];
            return { ...prev, notes: merged };
          });
        } else {
          reload().catch(fail);
        }
        if (info?.type === 'agent' || info?.type === 'settings' || info?.type === 'sync') serviceState();
        if (info?.type === 'settings') pluginLoad();
      }),
      fold.onError(fail),
      fold.onCommand(({ name, payload }) => actions.current(name, payload)),
      fold.onSaved((data) => {
        const p = pending.current.get(data.id);
        if (p && p.token <= data.token) pending.current.delete(data.id);
        else if (p && data.note) p.version = data.note.updatedAt;
        if (data.note)
          setDB((prev) => ({
            ...prev,
            notes: prev.notes.map((n) =>
              n.id === data.id ? { ...data.note, ...pending.current.get(n.id)?.patch } : n,
            ),
          }));
        if (data.conflictId) reload().catch(fail);
      }),
      onPluginsChanged(pluginLoad),
    ];
    reload()
      .then((state) => {
        if (!live) return;
        setReady(true);
        if (!state?.notes.some((n) => n.id === initial.id)) {
          const n = state?.notes.find((entry) => !entry.trashed);
          setId(n?.id || null);
        }
        return fold.system('ready');
      })
      .then((a) => {
        if (a && live) setTimeout(() => actions.current(a.name, a.payload), 0);
      })
      .catch(fail);
    pluginLoad();
    serviceState();
    return () => {
      live = false;
      off.forEach((f) => f?.());
    };
  }, []);

  useEffect(() => {
    if (ready)
      try {
        localStorage.setItem(
          't-note-layout',
          JSON.stringify({ scope, workspace, id, sidebar, mode, collapsed, sizes, sort }),
        );
      } catch {}
  }, [ready, scope, workspace, id, sidebar, mode, collapsed, sizes, sort]);

  useEffect(() => {
    if (!ready || scope === 'templates') return;
    if (!rows.some((n) => n.id === id)) {
      setId(rows[0]?.id || null);
      setSelected([]);
    }
  }, [ready, scope, query, workspace, global, rows.map((n) => n.id).join('|')]);

  useEffect(() => {
    syncPluginRuntime(plugins, { notify });
  }, [plugins]);

  useEffect(() => () => disposeAllPlugins(), []);

  useEffect(() => {
    document.title = (note?.title ? note.title + ' — ' : '') + 'T-Note';
  }, [note?.title]);

  async function command(name, payload) {
    const result = await fold.command(name, payload);
    await reload();
    return result;
  }

  async function prefs(patch) {
    for (const [key, value] of Object.entries(patch)) await fold.command('prefs.set', { key, value });
    await reload();
  }

  function write(patch) {
    if (!note || note.trashed) return;
    const old = pending.current.get(id);
    const token = ++seq.current;
    const version = old?.version ?? note.updatedAt;
    pending.current.set(id, { patch: { ...old?.patch, ...patch }, token, version });
    fold.edit(id, patch, version, token);
    setDB((d) => ({ ...d, notes: d.notes.map((n) => (n.id === id ? { ...n, ...patch } : n)) }));
  }

  function track(target) {
    const h = history.current;
    if (!h.ids.length && id) {
      h.ids.push(id);
      h.index = 0;
    }
    if (h.ids[h.index] === target) return;
    h.ids = h.ids.slice(0, h.index + 1);
    h.ids.push(target);
    h.index = h.ids.length - 1;
  }

  function select(target, e = {}) {
    if (db.prefs.agentUnread?.includes(target)) command('note.markRead', { id: target }).catch(fail);
    if (e.shiftKey && anchorId.current) {
      const a = rows.findIndex((n) => n.id === anchorId.current);
      const b = rows.findIndex((n) => n.id === target);
      setSelected(rows.slice(Math.max(0, Math.min(a, b)), Math.max(a, b) + 1).map((n) => n.id));
    } else if (e.metaKey || e.ctrlKey) {
      const next = new Set(selected.length ? selected : id ? [id] : []);
      if (next.has(target)) next.delete(target);
      else next.add(target);
      setSelected([...next]);
      if (next.size === 1) setId([...next][0]);
      if (!next.size) setId(null);
    } else {
      track(target);
      anchorId.current = target;
      setId(target);
      setSelected([]);
    }
  }

  function reveal(target, anchor, remember = true) {
    const n = current.current.db.notes.find((entry) => entry.id === target);
    if (!n) {
      notify('The linked note is unavailable.');
      return;
    }
    if (remember) track(target);
    if (!current.current.rows.some((entry) => entry.id === target) || scope === 'templates') {
      setScope(n.trashed ? 'trash' : 'book:' + n.bookId);
      setWorkspace(null);
      setGlobal(false);
      setQuery('');
    }
    setId(target);
    setSelected([]);
    if (anchor) setTimeout(() => dispatchEditorEvent('go-to', { anchor }), 60);
  }

  function choose(key) {
    setScope(key);
    setSelected([]);
    setQuery('');
    setGlobal(false);
    setFocus(false);
    setMenu(null);
  }

  function search(all) {
    setFocus(false);
    setGlobal(all);
    if (all) {
      setScope('all');
      setWorkspace(null);
    }
    setTimeout(() => {
      document.getElementById('note-search')?.focus();
      document.getElementById('note-search')?.select();
    }, 10);
  }

  function openNotebook(key) {
    choose('book:' + key);
    setWorkspace(key);
    setSidebar(true);
  }

  function crossHistory(step) {
    const h = history.current;
    let dest = h.index + step;
    while (dest >= 0 && dest < h.ids.length && !db.notes.some((n) => n.id === h.ids[dest])) dest += step;
    if (dest >= 0 && dest < h.ids.length) {
      h.index = dest;
      reveal(h.ids[dest], null, false);
    }
  }

  function where() {
    return scope.startsWith('book:') ? scope.slice(5) : workspace || db.prefs.defaultBookId || 'inbox';
  }

  async function newNote(extra = {}) {
    const n = await command('note.create', {
      bookId: where(),
      ...(scope.startsWith('status:') ? { status: scope.slice(7) } : {}),
      ...(scope.startsWith('tag:') ? { tagIds: [scope.slice(4)] } : {}),
      ...extra,
    });
    if (
      scope === 'templates' ||
      scope === 'trash' ||
      (scope.startsWith('book:') && scope.slice(5) !== n.bookId)
    )
      choose('book:' + n.bookId);
    else {
      setQuery('');
      setGlobal(false);
      setSelected([]);
    }
    track(n.id);
    setId(n.id);
    setMode('edit');
    setModal(null);
    setTimeout(() => dispatchEditorEvent('focus-title'), 70);
    return n;
  }

  function context(e, ctx) {
    e.preventDefault();
    const x = e.clientX || e.currentTarget.getBoundingClientRect().left;
    const y = e.clientY || e.currentTarget.getBoundingClientRect().bottom;
    setMenu({ x, y, ...ctx });
  }

  function startResize(e, idx) {
    e.preventDefault();
    const start = e.clientX;
    const original = sizes.slice();
    e.currentTarget.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const next = original.slice();
      next[idx] = Math.max(idx ? 180 : 155, Math.min(idx ? 530 : 370, original[idx] + ev.clientX - start));
      setSizes(next);
    };
    const handle = e.currentTarget;
    const done = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('lostpointercapture', done);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('lostpointercapture', done);
  }

  const locateBooks = () => db.books.map((b) => ({ value: b.id, label: notebookPath(db.books, b.id) }));
  const chooseItem = (title, items, fn) => setModal({ kind: 'picker', title, items, fn });
  const form = (title, fields, fn, submit, detail) =>
    setModal({ kind: 'fields', title, fields, fn, submit, detail });
  const pickSimple = (title, items, fn) =>
    chooseItem(
      title,
      items.map((item) => ({ ...item, key: item.value })),
      (item) => fn(item.value),
    );

  async function applyTemplate(t) {
    const builtin = builtinTemplates.find((item) => item.id === t.id);
    const x = expandTemplate(builtin ? localizedTemplate(builtin) : t, new Date());
    const tagIds = [];
    for (const name of x.tags || []) {
      const tag = await fold.command('tag.create', { name });
      tagIds.push(tag.id);
    }
    const book = db.books.find((b) => b.name === x.book || b.id === x.book);
    if (note && !note.title && !note.body && scope !== 'templates') {
      await command('note.update', {
        id: note.id,
        title: x.title || '',
        body: x.body,
        tagIds: [...new Set([...note.tagIds, ...tagIds])],
        ...(x.status ? { status: x.status } : {}),
        ...(book ? { bookId: book.id } : {}),
      });
      setModal(null);
      return;
    }
    await newNote({
      title: x.title || '',
      body: x.body,
      ...(x.status ? { status: x.status } : {}),
      tagIds,
      ...(book ? { bookId: book.id } : {}),
    });
  }

  const shortcutSignature = JSON.stringify([
    db.prefs.keybindings,
    db.prefs.shortcutOverrides,
    db.prefs.userKeymap,
    db.prefs.sublimeKeymap,
    db.prefs.vimMode,
  ]);
  const keyRows = useMemo(() => bindingCatalog(db.prefs), [shortcutSignature]);

  function act(name, p = {}) {
    return runWorkspaceAction(name, p, {
      db,
      note,
      rows,
      id,
      selected,
      scope,
      global,
      query,
      templates,
      templateId,
      plugins,
      activity,
      keyRows,
      shortcutState,
      setMenu,
      setId,
      setSelected,
      setSidebar,
      setFocus,
      setMode,
      setModal,
      setTemplateId,
      setQuery,
      setShowGuide,
      reload,
      command,
      prefs,
      notify,
      select,
      reveal,
      choose,
      search,
      openNotebook,
      crossHistory,
      where,
      newNote,
      locateBooks,
      chooseItem,
      form,
      pickSimple,
      applyTemplate,
      act,
    });
  }

  actions.current = (name, p) => Promise.resolve(act(name, p)).catch(fail);

  shortcutState.current = {
    rows: keyRows,
    prefs: db.prefs,
    modal,
    dispatch: (cmd, event, target, inputScope) =>
      dispatchWorkspaceKey(cmd, event, target, inputScope, {
        action: actions.current,
        activeId: id,
        scopeId: scope,
        telescope: modal?.title === 'Telescope',
        workspace,
        bookParent: db.books.find((b) => b.id === workspace)?.parentId,
        selectAll: () => {
          if (scope !== 'templates') setSelected(rows.map((n) => n.id));
        },
        closeSearch: () => {
          setQuery('');
          document.getElementById('note-search')?.blur();
          actions.current('focusList');
        },
        setWorkspace: (next) => {
          setWorkspace(next);
          choose('all');
        },
        notify,
      }),
  };

  useEffect(() => installKeyRouter(() => shortcutState.current), []);

  const showRail = sidebar && !focus;
  const showList = !focus;
  const template = templates.find((t) => t.id === templateId) || templates[0];

  function templateRows() {
    let last = '';
    return templates
      .filter((t) => (t.name + ' ' + t.body).toLowerCase().includes(query.toLowerCase()))
      .map((t) => {
        const category = t.category !== last ? t.category : '';
        last = t.category;
        return (
          <React.Fragment key={t.id}>
            {category && (
              <div className="pin-strip">{category === 'My Templates' ? tr('My Templates') : category}</div>
            )}
            <button
              data-template-id={t.id}
              data-official-template={String(!(db.prefs.templates || []).some((row) => row.id === t.id))}
              className={'note-row ' + (t.id === template?.id ? 'selected' : '')}
              onClick={() => setTemplateId(t.id)}
            >
              <strong>{t.name}</strong>
              <div className="excerpt">{t.body.slice(0, 150)}</div>
            </button>
          </React.Fragment>
        );
      });
  }

  async function addImage(file) {
    const data = new Uint8Array(await file.arrayBuffer());
    const a = await fold.command('attachment.add', { name: file.name, mime: file.type, data });
    return a.url;
  }

  const editorProps = {
    note,
    notes: db.notes,
    books: db.books,
    tags: db.tags,
    mode,
    onMode: setMode,
    onEdit: write,
    onAction: actions.current,
    addImage,
    assetUrl: (src) => src,
    openNote: reveal,
    focusMode: focus,
    onFocusMode: (v) => setFocus(typeof v === 'boolean' ? v : !focus),
    theme: actualTheme,
    prefs: db.prefs,
    onPrefs: prefs,
  };
  const contextRows = buildContextItems({ menu, db, sort, setSort, runAction: actions.current });
  const reduceMotion = useReducedWorkspaceMotion();
  // Project positions only on visibility changes; dividers must follow the pointer while dragging.
  const paneLayout = showRail ? 'navigation' : showList ? 'notes' : 'editor';

  return (
    <div
      className={'desktop theme-' + actualTheme + (focus ? ' focus-mode' : '')}
      style={{ '--rail-width': sizes[0] + 'px', '--list-width': sizes[1] + 'px' }}
      onMouseDown={() => {
        if (menu) setMenu(null);
      }}
    >
      {plugins
        .filter((p) => p.enabled && p.css)
        .map((p) => (
          <style key={p.id}>{p.css}</style>
        ))}
      <MotionConfig transition={reduceMotion ? { duration: 0 } : workspaceSpring}>
        <AnimatePresence initial={false} mode="popLayout">
          {showRail && (
            <PaneSlot key="sidebar" layoutDependency={paneLayout}>
              <Rail
                db={db}
                scope={scope}
                choose={choose}
                workspace={workspace}
                changeWorkspace={(v) => {
                  setWorkspace(v);
                  choose('all');
                }}
                collapsed={collapsed}
                toggle={(k) => setCollapsed((v) => ({ ...v, [k]: !v[k] }))}
                context={context}
                action={actions.current}
                syncLabel={syncLabel}
                activity={activity}
                agentCount={serviceInfo.mcpSessions?.length || 0}
              />
              <div
                className="resize-handle"
                onPointerDown={(e) => startResize(e, 0)}
                onDoubleClick={() => setSizes((s) => [200, s[1]])}
              />
            </PaneSlot>
          )}
          {showList && (
            <PaneSlot key="notes" layoutDependency={paneLayout}>
              <NoteList
                db={db}
                rows={rows}
                activeId={id}
                selected={selected}
                scope={scope}
                scopeName={scopeName || tr('All Notes')}
                sidebar={showRail}
                chooseNote={select}
                action={actions.current}
                query={query}
                onQuery={setQuery}
                global={global}
                onGlobal={(on) => {
                  setGlobal(on);
                  if (on) setScope('all');
                  setTimeout(() => document.getElementById('note-search')?.focus(), 0);
                }}
                sort={sort}
                context={context}
                activity={activity}
                renderTemplates={templateRows}
              />
              <div
                className="resize-handle"
                onPointerDown={(e) => startResize(e, 1)}
                onDoubleClick={() => setSizes((s) => [s[0], 260])}
              />
            </PaneSlot>
          )}
          <motion.main
            key="editor"
            className="editor-shell"
            layout={reduceMotion ? false : 'position'}
            layoutDependency={paneLayout}
          >
            {scope === 'templates' && template ? (
              <div className="template-work">
                <Editor
                  {...editorProps}
                  readOnly
                  note={{
                    id: 'template-' + template.id,
                    title: template.name,
                    body: template.body,
                    tagIds: [],
                    status: 'none',
                  }}
                  onEdit={() => {}}
                  onAction={(k, p) =>
                    ['newNote', 'templates'].includes(k)
                      ? applyTemplate(template).catch(fail)
                      : actions.current(k, p)
                  }
                />
                <footer className="template-actions">
                  <span>{template.category === 'My Templates' ? tr('My Templates') : template.category}</span>
                  <button
                    onClick={() =>
                      (db.prefs.templates || []).some((t) => t.id === template.id)
                        ? act('editTemplate', { id: template.id })
                        : form(
                            'Customize Template',
                            [
                              { key: 'name', label: 'Template name', value: template.name, required: true },
                              {
                                key: 'body',
                                label: 'Markdown template',
                                multiline: true,
                                value: template.body,
                              },
                            ],
                            async (v) => {
                              const t = { ...v, id: crypto.randomUUID(), category: 'My Templates' };
                              await prefs({ templates: [...(db.prefs.templates || []), t] });
                              setTemplateId(t.id);
                            },
                          )
                    }
                  >
                    {tr('Customize…')}
                  </button>
                  <button className="primary" onClick={() => applyTemplate(template).catch(fail)}>
                    {tr('Use Template')}
                  </button>
                </footer>
              </div>
            ) : selected.length > 1 || note?.trashed ? (
              <section className="selection-tools">
                <div className="macbar" />
                <ClipboardList size={29} />
                <h2>
                  {selected.length > 1
                    ? tr('{n} notes selected', { n: selected.length })
                    : tr('This note is in Trash')}
                </h2>
                {selected.length > 1 && scope !== 'trash' && (
                  <div className="batch-editor">
                    <div className="batch-row">
                      <label>{tr('Notebook')}</label>
                      <select
                        value=""
                        aria-label={tr('Move to Notebook')}
                        onChange={(e) => {
                          if (e.target.value)
                            command('note.bulk', { ids: selected, bookId: e.target.value }).catch(fail);
                        }}
                      >
                        <option value="" disabled>
                          {tr('Move to Notebook…')}
                        </option>
                        {db.books.map((b) => (
                          <option key={b.id} value={b.id}>
                            {notebookPath(db.books, b.id)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="batch-row">
                      <label>{tr('Status')}</label>
                      <div className="batch-pills">
                        {[['none', 'No Status'], ...Object.entries(statuses)].map(([sid, label]) => {
                          const selectedNotes = db.notes.filter((n) => selected.includes(n.id));
                          const allSame =
                            selectedNotes.length > 0 && selectedNotes.every((n) => n.status === sid);
                          return (
                            <button
                              key={sid}
                              type="button"
                              className={allSame ? 'active' : ''}
                              onClick={() =>
                                command('note.bulk', { ids: selected, status: sid }).catch(fail)
                              }
                            >
                              {tr(label)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    {db.tags.length > 0 && (
                      <div className="batch-row">
                        <label>{tr('Tags')}</label>
                        <div className="batch-pills">
                          {db.tags.map((t) => {
                            const selectedNotes = db.notes.filter((n) => selected.includes(n.id));
                            const allHave =
                              selectedNotes.length > 0 &&
                              selectedNotes.every((n) => n.tagIds.includes(t.id));
                            return (
                              <button
                                key={t.id}
                                type="button"
                                className={allHave ? 'active' : ''}
                                style={{ '--tag': t.color }}
                                onClick={() =>
                                  command(
                                    'note.bulk',
                                    allHave
                                      ? { ids: selected, removeTagIds: [t.id] }
                                      : { ids: selected, addTagIds: [t.id] },
                                  ).catch(fail)
                                }
                              >
                                {allHave ? '✓ ' : '+ '}
                                {t.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <div>
                  {(scope === 'trash'
                    ? [
                        ['restore', 'Restore'],
                        ['erase', 'Delete Permanently…'],
                      ]
                    : [
                        ['move', 'Move to Notebook…'],
                        ['setTags', 'Add Tags…'],
                        ['setStatus', 'Set Status…'],
                        ['trash', 'Move to Trash'],
                      ]
                  ).map(([key, label]) => (
                    <button key={key} onClick={() => actions.current(key)}>
                      {tr(label)}
                    </button>
                  ))}
                </div>
              </section>
            ) : (
              <Editor {...editorProps} />
            )}
          </motion.main>
        </AnimatePresence>
      </MotionConfig>
      {menu && (
        <>
          <div className="context-catcher" onMouseDown={() => setMenu(null)} />
          <div
            className="context-menu"
            role="menu"
            style={{
              left: Math.max(2, Math.min(innerWidth - 220, menu.x)),
              top: Math.max(2, Math.min(innerHeight - contextRows.length * 30 - 12, menu.y)),
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {contextRows.map(([l, fn]) => (
              <button
                key={l}
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  fn();
                }}
              >
                {l.startsWith('✓  ') ? '✓  ' + tr(l.slice(3)) : tr(l)}
              </button>
            ))}
          </div>
        </>
      )}
      <AnimatePresence initial={false}>
        {modal?.kind === 'picker' && (
          <Picker
            key={modal.title}
            title={modal.title}
            initial={modal.initial}
            items={modal.items}
            onClose={() => setModal(null)}
            onChoose={(item, e) => {
              setModal(null);
              Promise.resolve(modal.fn(item, e)).catch(fail);
            }}
          />
        )}
        {modal?.kind === 'fields' && (
          <Fields
            key={modal.title}
            {...modal}
            onClose={() => setModal(null)}
            onSubmit={async (v) => {
              try {
                setModal(null);
                await modal.fn(v);
              } catch (err) {
                fail(err);
              }
            }}
          />
        )}
        {modal?.kind === 'history' && (
          <HistoryView
            key="revision-history"
            note={modal.note}
            revisions={modal.revisions}
            tags={db.tags}
            onClose={() => setModal(null)}
            restore={async (r) => {
              await command('revision.restore', { id: r.noteId, revisionId: r.id });
              setModal(null);
              notify('Revision restored');
            }}
          />
        )}
        {modal?.kind === 'stats' && (
          <StatsDialog key="activity-stats" notes={db.notes} onClose={() => setModal(null)} />
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {showGuide && (
          <GettingStarted key="guide" prefs={db.prefs} onPrefs={prefs} onClose={() => setShowGuide(false)} />
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {notice && (
          <MotionSurface effect="message" key="notice" className="toast" role="status">
            {feedback(notice)}
          </MotionSurface>
        )}
      </AnimatePresence>
    </div>
  );
}
