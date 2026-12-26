import { layoutKey } from '../../lib/window-layout';
import React, {
  Suspense,
  lazy,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AnimatePresence, MotionConfig } from 'motion/react';
import { Check, ClipboardList, Clock3 } from 'lucide-react';
import { fold } from '../../lib/bridge';
import { filterNotes, queryTerms } from '../../lib/catalog';
import { dispatchEditorEvent, onPluginsChanged } from '../../lib/events';
import { disposeAllPlugins, syncPluginRuntime } from '../../lib/plugin-runtime';
import { catalog as bindingCatalog, installKeyRouter } from '../../lib/key-router';
import { bookName, feedback, getLocale, tr } from '../../lib/locale';
import { bookBranch, flattenBookTree, notebookPath } from '../../lib/notebooks';
import { dispatchWorkspaceKey } from '../../lib/workspace-commands';
import { Fields, Picker } from '../../components/Dialogs';
import { MotionSurface, useReducedWorkspaceMotion, workspaceSpring } from '../../components/MotionSurfaces';
import Editor from '../editor/Editor';
import { NoteList, Rail, statuses } from '../navigation';
import { buildContextItems } from './context-menu';
import { EditorTabBar } from './EditorTabBar';
import { initDB, PaneSlot, savedLayout } from './layout';
import { ProjectDialog } from './ProjectDialog';
import { resolveProjects } from '../../../shared/projects.cjs';
import { runWorkspaceAction } from './workspace-actions';

const Conflicts = lazy(() => import('./Conflicts'));
const Health = lazy(() => import('./Health'));
const LinkCenter = lazy(() => import('./LinkCenter'));
const ReplaceAll = lazy(() => import('./ReplaceAll'));
const AgentReview = lazy(() => import('./AgentReview'));
const TaskCenter = lazy(() => import('./TaskCenter'));
const GettingStarted = lazy(() =>
  import('../guide/GettingStarted').then((m) => ({ default: m.GettingStarted })),
);
const HistoryView = lazy(() => import('./HistoryView').then((m) => ({ default: m.HistoryView })));

const initial = savedLayout();
const IDENTITY_ASSET_URL = (src) => src;

export default function WorkspaceApp() {
  const [db, setDB] = useState(initDB);
  const [ready, setReady] = useState(false);
  const [scope, setScope] = useState(initial.scope && initial.scope !== 'templates' ? initial.scope : 'all');
  const [workspace, setWorkspace] = useState(initial.workspace || null);
  const [id, setId] = useState(initial.id || null);
  const [draft, setDraft] = useState(null);
  const [selected, setSelected] = useState([]);
  const [sidebar, setSidebar] = useState(initial.sidebar !== false);
  const [focus, setFocus] = useState(!!initial.focus);
  const [mode, changeMode] = useState(initial.mode || 'edit');
  const modes = useRef(initial.modes || {});
  const setMode = useCallback((value) => {
    const key = activeIdRef.current;
    changeMode((previous) => {
      const next = typeof value === 'function' ? value(previous) : value;
      if (key) modes.current[key] = next;
      return next;
    });
  }, []);
  React.useLayoutEffect(() => {
    if (id && Object.hasOwn(modes.current, id)) changeMode(modes.current[id]);
  }, [id]);
  const [collapsed, setCollapsed] = useState({ status: true, ...initial.collapsed });
  const visited = useRef(new Map(initial.visited || []));
  const restoreScope = useRef(false);
  const [sizes, setSizes] = useState(initial.sizes || [200, 260]);
  const [query, setQuery] = useState('');
  const [global, setGlobal] = useState(false);
  const [sort, setSort] = useState(initial.sort || { field: 'updatedAt', desc: true });
  const [modal, setModal] = useState(null);
  const [menu, setMenu] = useState(null);
  const [writeError, setWriteError] = useState('');
  const [savedId, setSavedId] = useState(null);
  const [undo, setUndo] = useState(null);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 9000);
    return () => clearTimeout(t);
  }, [undo]);
  const [notice, setNotice] = useState('');
  const [plugins, setPlugins] = useState([]);
  const [syncLabel, setSyncLabel] = useState('');
  const [activity, setActivity] = useState([]);
  const [projects, setProjects] = useState([]);
  const bindings = useMemo(() => resolveProjects(db.books, projects), [db.books, projects]);
  const [sessions, setSessions] = useState([]);
  const [showGuide, setShowGuide] = useState(false);
  const [osDark, setOsDark] = useState(() => matchMedia('(prefers-color-scheme:dark)').matches);
  const [ftsState, setFtsState] = useState({ hits: null, truncated: false });
  const [pendingAnchor, setPendingAnchor] = useState(null);
  const [liveBody, setLiveBody] = useState(null);
  const [backlinkVersion, setBacklinkVersion] = useState(0);
  const [openTabs, setOpenTabs] = useState(initial.tabs || []);
  const recentlyClosed = useRef([]);
  const tabRef = useRef(openTabs);
  tabRef.current = openTabs;

  const menuRef = useRef(null);
  const toastTimer = useRef();
  const desktopRef = useRef(null);
  const pending = useRef(new Map());
  const bodyCache = useRef(new Map());
  const seq = useRef(0);
  const fetchTicket = useRef(0);
  const serviceTicket = useRef(0);
  const pluginTicket = useRef(0);
  const mountedRef = useRef(true);
  const actions = useRef();
  const handlersRef = useRef({});
  const history = useRef({ ids: [], index: -1 });
  const anchorId = useRef();
  const current = useRef();
  const shortcutState = useRef(null);
  const draftRef = useRef(null);
  const draftCommitRef = useRef(null);
  const sessionKeys = useRef(new Map());
  const justCreated = useRef(null);
  const pendingTab = useRef(false);
  const focusAfterSwitch = useRef(false);
  const arrowFrame = useRef(0),
    arrowTarget = useRef(null);
  useEffect(() => () => cancelAnimationFrame(arrowFrame.current), []);

  const activeIdRef = useRef(id);
  activeIdRef.current = id;

  const [bodyEpoch, invalidateBody] = useState(0);
  const catalogById = useMemo(() => new Map(db.notes.map((n) => [n.id, n])), [db.notes]);
  const persistedNote = useMemo(() => {
    const n = catalogById.get(id);
    const cached = bodyCache.current.get(id);
    if (n && typeof n.body !== 'string' && cached?.version === n.version) return { ...n, body: cached.body };
    return n;
  }, [catalogById, id, bodyEpoch]);
  const note = useMemo(() => {
    if (draft) return draft;
    if (!persistedNote) return persistedNote;
    const sk = sessionKeys.current.get(persistedNote.id);
    const live = liveBody && liveBody.id === persistedNote.id ? liveBody.body : undefined;
    const pendingPatch = pending.current.get(persistedNote.id)?.patch;
    if (sk === undefined && live === undefined && !pendingPatch) return persistedNote;
    return {
      ...persistedNote,
      ...pendingPatch,
      ...(live !== undefined ? { body: live } : {}),
      ...(sk !== undefined ? { sessionKey: sk } : {}),
    };
  }, [draft, persistedNote, liveBody]);
  const theme = db.prefs.theme || 'kanagawa';
  const actualTheme = theme === 'system' ? (osDark ? 'dark' : 'light') : theme;

  useEffect(() => {
    const q = matchMedia('(prefers-color-scheme:dark)');
    const fn = (e) => setOsDark(e.matches);
    q.addEventListener('change', fn);
    let resizeTimer;
    const onResize = () => {
      document.documentElement.classList.add('is-resizing');
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => document.documentElement.classList.remove('is-resizing'), 140);
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      q.removeEventListener('change', fn);
      window.removeEventListener('resize', onResize);
      clearTimeout(resizeTimer);
      document.documentElement.classList.remove('is-resizing');
    };
  }, []);

  const origin = useRef(null);
  const historyKey = 't-note-search-history';
  useEffect(() => {
    if (!query.trim()) return;
    const timer = setTimeout(() => {
      try {
        const items = JSON.parse(localStorage.getItem(historyKey) || '[]');
        localStorage.setItem(
          historyKey,
          JSON.stringify([query, ...items.filter((q) => q !== query)].slice(0, 20)),
        );
      } catch {}
    }, 650);
    return () => clearTimeout(timer);
  }, [query]);
  const deferredQuery = useDeferredValue(query);
  const searchTrashOnly = !global && scope === 'trash';
  const workspaceBooks = useMemo(
    () => (workspace ? bookBranch(db.books, workspace) : null),
    [workspace, db.books],
  );
  const localRows = useMemo(() => {
    const scopeBranch =
      !global && scope.startsWith('book:') && collapsed[scope] ? bookBranch(db.books, scope.slice(5)) : null;
    return db.notes.filter((n) => {
      if (!global && scope === 'trash') return n.trashed;
      if (n.trashed) return false;
      if (global) return true;
      if (workspaceBooks && !workspaceBooks.has(n.bookId)) return false;
      if (scope === 'favorites') return n.pinned;
      if (scope.startsWith('book:')) {
        const key = scope.slice(5);
        return scopeBranch ? scopeBranch.has(n.bookId) : n.bookId === key;
      }
      if (scope.startsWith('tag:')) return n.tagIds.includes(scope.slice(4));
      if (scope.startsWith('status:')) return n.status === scope.slice(7);
      return true;
    });
  }, [db.notes, db.books, global, scope, workspaceBooks, collapsed]);
  const [limit, setLimit] = useState(300);
  const parsedQuery = useMemo(() => queryTerms(deferredQuery), [deferredQuery]);
  const terms = useMemo(
    () => parsedQuery.filter((t) => !t.field || ['body', 'is', 'has'].includes(t.field)),
    [parsedQuery],
  );
  const fastTitles = useMemo(
    () =>
      db.notes.length > 2500
        ? new Map(db.notes.map((n) => [n.id, n.title.normalize('NFKC').toLowerCase()]))
        : null,
    [db.notes],
  );
  const candidates = useMemo(() => {
    if (parsedQuery.length && parsedQuery.every((t) => t.exclude)) return [];
    const filters = parsedQuery.filter((t) => t.field && !['body', 'is', 'has'].includes(t.field));
    return filterNotes(localRows, filters, db.books, db.tags);
  }, [localRows, parsedQuery, db.books, db.tags]);
  // Materializing an excerpt into a full note must not invalidate the same search.
  const scopeIds = useMemo(
    () =>
      candidates === localRows && !workspace && (global || scope === 'all' || scope === 'trash')
        ? ''
        : JSON.stringify(candidates.map((n) => n.id)),
    [candidates, localRows, workspace, global, scope],
  );
  const searchKey = JSON.stringify([deferredQuery, searchTrashOnly, scopeIds, backlinkVersion]);
  const searching = terms.length > 0 && ftsState.key !== searchKey;
  useEffect(() => setLimit(300), [deferredQuery, scope, global]);
  useEffect(() => {
    if (!terms.length) {
      setFtsState({ hits: null, truncated: false });
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const hits = new Map();
        let batch;
        do {
          batch = await fold.command('note.search', {
            interactive: true,
            terms,
            ids: scopeIds ? JSON.parse(scopeIds) : undefined,
            onlyTrashed: searchTrashOnly,
            limit: 300,
            offset: hits.size,
          });
          if (cancelled) return;
          for (const hit of batch) hits.set(hit.id, hit);
        } while (batch.length === 300 && hits.size < limit);
        setFtsState({ key: searchKey, hits, truncated: batch.length === 300 });
      } catch (error) {
        if (!cancelled) {
          fail(error);
          setFtsState({ key: searchKey, hits: null, truncated: false });
        }
      }
    }, 25);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [terms, scopeIds, searchKey, limit, searchTrashOnly]);
  const rows = useMemo(() => {
    const hits = !searching && terms.length ? ftsState.hits : null;
    const quick = fastTitles && searching && terms.length === 1 && !terms[0].field && !terms[0].exclude;
    const useRelevance = sort.field === 'relevance' && hits && hits.size > 0;
    return (
      hits
        ? candidates.filter((n) => hits.has(n.id))
        : quick
          ? candidates.filter((n) => fastTitles.get(n.id)?.includes(terms[0].value))
          : terms.length
            ? filterNotes(candidates, terms, db.books, db.tags)
            : candidates
    )
      .slice()
      .sort((a, b) => {
        const pinDiff = Number(b.pinned) - Number(a.pinned);
        if (pinDiff) return pinDiff;
        if (useRelevance) {
          const ra = hits.get(a.id)?.rank ?? 1e9;
          const rb = hits.get(b.id)?.rank ?? 1e9;
          const diff = (ra - rb) * (sort.desc ? 1 : -1);
          if (diff) return diff;
          return (b.updatedAt || 0) - (a.updatedAt || 0);
        }
        const field = sort.field === 'relevance' ? 'updatedAt' : sort.field;
        return (
          (typeof a[field] === 'string'
            ? a[field].localeCompare(b[field])
            : (a[field] || 0) - (b[field] || 0)) * (sort.desc ? -1 : 1)
        );
      });
  }, [candidates, fastTitles, terms, searching, db.books, db.tags, ftsState.hits, sort.field, sort.desc]);
  const scopeName = global
    ? tr('Search')
    : scope === 'all'
      ? tr('All Notes')
      : scope === 'favorites'
        ? tr('Favorites')
        : scope === 'trash'
          ? tr('Trash')
          : scope.startsWith('book:')
            ? bookName(db.books.find((b) => b.id === scope.slice(5)))
            : scope.startsWith('tag:')
              ? db.tags.find((t) => t.id === scope.slice(4))?.name
              : tr(statuses[scope.slice(7)]);

  current.current = { id, selected, db, rows, scope, workspace, global, mode };

  function notify(message) {
    clearTimeout(toastTimer.current);
    setNotice(String(message));
    toastTimer.current = setTimeout(() => setNotice(''), 5200);
  }

  const fail = (e) =>
    notify(String(e?.message || e).replace(/^Error invoking remote method '[^']+': Error: /, ''));

  function cacheNoteBody(n) {
    if (n?.id && typeof n.body === 'string') {
      bodyCache.current.delete(n.id);
      bodyCache.current.set(n.id, { version: n.version, body: n.body });
      let bytes = 0;
      for (const entry of bodyCache.current.values()) bytes += entry.body.length * 2;
      while (bodyCache.current.size > 100 || (bytes > 16 * 1024 * 1024 && bodyCache.current.size > 1)) {
        const oldest = bodyCache.current.keys().next().value;
        bytes -= bodyCache.current.get(oldest).body.length * 2;
        bodyCache.current.delete(oldest);
      }
    }
  }

  async function reload() {
    const ticket = ++fetchTicket.current;
    const state = await fold.command('library.catalog');
    if (ticket !== fetchTicket.current || !mountedRef.current) return;
    const liveIds = new Set(state.notes.map((n) => n.id));
    for (const k of bodyCache.current.keys()) {
      if (!liveIds.has(k)) bodyCache.current.delete(k);
    }
    for (const k of sessionKeys.current.keys()) {
      if (!liveIds.has(k)) sessionKeys.current.delete(k);
    }
    const targetId =
      activeIdRef.current && liveIds.has(activeIdRef.current)
        ? activeIdRef.current
        : state.notes.find((n) => !n.trashed)?.id;
    let activeFull = null;
    if (targetId) {
      const targetMeta = state.notes.find((n) => n.id === targetId);
      const cached = bodyCache.current.get(targetId);
      if (!cached || cached.version !== targetMeta?.version) {
        try {
          activeFull = await fold.command('note.get', { id: targetId });
          cacheNoteBody(activeFull);
        } catch {}
        if (ticket !== fetchTicket.current || !mountedRef.current) return;
      }
    }
    state.notes = state.notes.map((n) => {
      const pendingPatch = pending.current.get(n.id)?.patch;
      const cached = bodyCache.current.get(n.id);
      const bodyPatch =
        activeFull?.id === n.id
          ? { body: activeFull.body }
          : cached && cached.version === n.version
            ? { body: cached.body }
            : {};
      return { ...n, ...bodyPatch, ...pendingPatch };
    });
    if (current.current) current.current.db = state;
    setDB(state);
    setBacklinkVersion((v) => v + 1);
    return state;
  }

  async function pluginLoad() {
    const ticket = ++pluginTicket.current;
    try {
      const list = await fold.service('plugins:list');
      if (ticket === pluginTicket.current && mountedRef.current) setPlugins(list);
    } catch {}
  }

  // Sessions also expire without a disconnect event.
  useEffect(() => {
    if (!sessions.length) return;
    const timer = setInterval(serviceState, 60000);
    return () => clearInterval(timer);
  }, [sessions.length]);

  async function serviceState() {
    const ticket = ++serviceTicket.current;
    try {
      const info = await fold.service('settings:get');
      if (ticket !== serviceTicket.current || !mountedRef.current) return;
      setSessions(info.mcpSessions || []);
      setSyncLabel(
        info.lastError
          ? tr('Check sync')
          : info.syncing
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
    mountedRef.current = true;
    const loadProjects = () =>
      fold
        .system('project.list')
        .then((list) => {
          if (live) setProjects(list);
        })
        .catch(fail);
    loadProjects();
    const off = [
      fold.onChanged((info) => {
        if (info?.type === 'projects') return loadProjects();
        if (info?.type === 'undo') {
          setUndo(info);
          return;
        }
        if (info?.type === 'note' && info.note?.id) {
          cacheNoteBody(info.note);
          setDB((prev) => {
            const exists = prev.notes.some((n) => n.id === info.note.id);
            const merged = exists
              ? prev.notes.map((n) =>
                  n.id === info.note.id ? { ...info.note, ...pending.current.get(n.id)?.patch } : n,
                )
              : [info.note, ...prev.notes];
            return { ...prev, notes: merged };
          });
          if (info.note.id !== activeIdRef.current) setBacklinkVersion((v) => v + 1);
        } else if (info?.type === 'notes' && Array.isArray(info.notes)) {
          const byId = new Map();
          for (const n of info.notes) {
            if (!n?.id) continue;
            cacheNoteBody(n);
            byId.set(n.id, n);
          }
          setDB((prev) => ({
            ...prev,
            notes: prev.notes.map((n) =>
              byId.has(n.id) ? { ...byId.get(n.id), ...pending.current.get(n.id)?.patch } : n,
            ),
          }));
          setBacklinkVersion((v) => v + 1);
        } else if (info?.type === 'notesDeleted' && Array.isArray(info.ids)) {
          const removed = new Set(info.ids);
          for (const rid of removed) {
            bodyCache.current.delete(rid);
            pending.current.delete(rid);
            sessionKeys.current.delete(rid);
          }
          setDB((prev) => ({
            ...prev,
            notes: prev.notes.filter((n) => !removed.has(n.id)),
          }));
          setBacklinkVersion((v) => v + 1);
        } else if (info?.type === 'prefs' && info.key) {
          setDB((prev) => ({ ...prev, prefs: { ...prev.prefs, [info.key]: info.value } }));
        } else if (info?.type === 'keymap') {
          setDB((prev) => ({
            ...prev,
            prefs: {
              ...prev.prefs,
              userKeymap: info.userKeymap || {},
              userKeymapError: info.userKeymapError || '',
            },
          }));
        } else if (info?.type === 'books' && Array.isArray(info.books)) {
          setDB((prev) => ({ ...prev, books: info.books }));
        } else if (info?.type === 'tags' && Array.isArray(info.tags)) {
          setDB((prev) => ({ ...prev, tags: info.tags }));
        } else if (
          info?.type === 'settings' ||
          (info?.type === 'agent' && ['read_note', 'get_attachment'].includes(info.action))
        ) {
          // Non-mutating service/agent events do not require a full library reload.
        } else {
          reload().catch(fail);
        }
        if (info?.type === 'agent' || info?.type === 'settings' || info?.type === 'sync') serviceState();
        if (info?.type === 'settings') pluginLoad();
      }),
      fold.onError((error) => {
        if (pending.current.size) setWriteError(String(error));
        else fail(error);
      }),
      fold.onCommand(({ name, payload }) => actions.current(name, payload)),
      fold.onSaved((data) => {
        const p = pending.current.get(data.id);
        if (p && p.token <= data.token) pending.current.delete(data.id);
        else if (p && data.note) p.version = data.note.version;
        if (data.note) {
          setBacklinkVersion((v) => v + 1);
          cacheNoteBody(data.note);
          if (!pending.current.has(data.id)) {
            setLiveBody((prev) => (prev?.id === data.id ? null : prev));
          }
          setDB((prev) => ({
            ...prev,
            notes: prev.notes.map((n) =>
              n.id === data.id ? { ...data.note, ...pending.current.get(n.id)?.patch } : n,
            ),
          }));
        }
        if (!pending.current.size) setWriteError('');
        setSavedId({ id: data.id, conflict: data.conflictId });
        if (data.conflictId) reload().catch(fail);
      }),
      onPluginsChanged(pluginLoad),
    ];
    reload()
      .then((state) => {
        if (!live) return;
        setReady(true);
        // An empty Trash or a deleted sidebar target has no note to restore.
        if (state) {
          if (initial.workspace && !state.books.some((b) => b.id === initial.workspace)) setWorkspace(null);
          const key = String(initial.scope || '');
          if (
            (key === 'trash' && !state.notes.some((n) => n.trashed)) ||
            (key.startsWith('book:') && !state.books.some((b) => b.id === key.slice(5))) ||
            (key.startsWith('tag:') && !state.tags.some((t) => t.id === key.slice(4)))
          )
            setScope('all');
        }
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
      mountedRef.current = false;
      clearTimeout(toastTimer.current);
      off.forEach((f) => f?.());
    };
  }, []);

  const activeBodyLoaded = typeof note?.body === 'string';
  useEffect(() => {
    if (activeBodyLoaded && focusAfterSwitch.current) {
      focusAfterSwitch.current = false;
      dispatchEditorEvent('focus-body');
    }
    if (!pendingAnchor || note?.id !== pendingAnchor.id || !activeBodyLoaded) return;
    const frame = requestAnimationFrame(() => {
      let anchor = pendingAnchor.anchor;
      if (pendingAnchor.find) {
        const index = note.body
          .split('\n')
          .findIndex((line) => line.normalize('NFKC').toLowerCase().includes(pendingAnchor.find));
        if (index >= 0) anchor = 'L' + (index + 1);
      }
      if (anchor) dispatchEditorEvent('go-to', { anchor });
      setPendingAnchor((current) => (current === pendingAnchor ? null : current));
    });
    return () => cancelAnimationFrame(frame);
  }, [pendingAnchor, note?.id, activeBodyLoaded]);

  React.useLayoutEffect(() => {
    if (!ready || searching || query !== deferredQuery) return;
    const key = JSON.stringify([workspace, scope]);
    if (restoreScope.current) {
      restoreScope.current = false;
      const saved = visited.current.get(key);
      if (!query && saved && rows.some((n) => n.id === saved) && saved !== id) {
        setId(saved);
        return;
      }
    }
    if (!global && !query && !draft && id && rows.some((n) => n.id === id)) {
      visited.current.delete(key);
      visited.current.set(key, id);
      if (visited.current.size > 200) visited.current.delete(visited.current.keys().next().value);
    }
  }, [ready, searching, query, deferredQuery, rows, workspace, scope, id, global, draft]);
  useEffect(() => {
    if (ready)
      try {
        localStorage.setItem(
          layoutKey('t-note-layout'),
          JSON.stringify({
            scope,
            workspace,
            id,
            sidebar,
            focus,
            mode,
            collapsed,
            sizes,
            sort,
            tabs: openTabs,
            visited: [...visited.current],
            modes: modes.current,
          }),
        );
      } catch {}
  }, [ready, scope, workspace, id, sidebar, focus, mode, collapsed, sizes, sort, openTabs]);

  useEffect(() => {
    if (!ready || draft || searching || deferredQuery !== query) return;
    if (!rows.some((n) => n.id === id)) {
      const saved = !query && !global && visited.current.get(JSON.stringify([workspace, scope]));
      setId(rows.some((n) => n.id === saved) ? saved : rows[0]?.id || null);
      setSelected([]);
    }
  }, [ready, draft, rows, id, searching, deferredQuery, query, global, workspace, scope]);

  useEffect(() => {
    syncPluginRuntime(plugins, { notify });
  }, [plugins]);

  useEffect(() => () => disposeAllPlugins(), []);

  useEffect(() => {
    if (!ready) return;
    setOpenTabs((prev) => {
      if (!prev.length) return prev;
      const liveIds = new Set(db.notes.filter((n) => !n.trashed).map((n) => n.id));
      const filtered = prev.filter((t) => liveIds.has(t.id));
      if (filtered.length <= 1 && !filtered[0]?.pinned) return [];
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [ready, db.notes]);

  const openNoteInTab = useCallback((targetId, originId = activeIdRef.current, anchor) => {
    if (!targetId) return;
    const target = current.current?.db?.notes.find((n) => n.id === targetId && !n.trashed);
    if (!target) return;
    setOpenTabs((prev) => {
      let next = prev;
      if (!next.length && originId && originId !== targetId) {
        const cur = current.current?.db?.notes.find((n) => n.id === originId && !n.trashed);
        if (cur) next = [{ id: cur.id, pinned: false }];
      }
      if (next.some((t) => t.id === targetId)) return next;
      const added = [...next, { id: targetId, pinned: false }];
      const overflow = added.filter((t) => !t.pinned).length - 12;
      if (overflow <= 0) return added;
      const oldest = added.findIndex((t) => !t.pinned);
      return added.filter((_, i) => i !== oldest);
    });
    handlersRef.current.reveal(targetId, anchor);
  }, []);

  const togglePinTab = useCallback((targetId) => {
    const idToPin = targetId || activeIdRef.current;
    if (!idToPin) return;
    const target = current.current?.db?.notes.find((n) => n.id === idToPin && !n.trashed);
    if (!target) return;
    setOpenTabs((prev) => {
      const idx = prev.findIndex((t) => t.id === idToPin);
      if (idx === -1) {
        return [{ id: idToPin, pinned: true }, ...prev];
      }
      const next = prev.map((t, i) => (i === idx ? { ...t, pinned: !t.pinned } : t));
      if (next.length <= 1 && !next[0]?.pinned) return [];
      return next.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    });
  }, []);

  const closeTab = useCallback((targetId, how = 'one') => {
    const tabs = tabRef.current;
    const idx = tabs.findIndex((t) => t.id === (targetId || activeIdRef.current));
    if (idx < 0) return;
    const keep = tabs.filter((t, i) =>
      how === 'one' ? i !== idx : t.pinned || i === idx || (how === 'right' && i < idx),
    );
    recentlyClosed.current = [...recentlyClosed.current, ...tabs.filter((t) => !keep.includes(t))].slice(-30);
    setOpenTabs(keep.length === 1 && !keep[0].pinned ? [] : keep);
    if (keep.length && !keep.some((t) => t.id === activeIdRef.current))
      handlersRef.current.reveal(keep[Math.min(idx, keep.length - 1)].id);
  }, []);
  const reopenTab = useCallback(() => {
    const tab = recentlyClosed.current.pop();
    if (tab) {
      openNoteInTab(tab.id);
      if (tab.pinned)
        setOpenTabs((prev) =>
          prev.map((t) => (t.id === tab.id ? tab : t)).sort((a, b) => +b.pinned - +a.pinned),
        );
    }
  }, [openNoteInTab]);

  const visibleTabs = useMemo(
    () => (openTabs.length >= 2 || openTabs.some((t) => t.pinned) ? openTabs : []),
    [openTabs],
  );

  useEffect(() => {
    document.title = (note?.title ? note.title + ' — ' : '') + 'T-Note';
  }, [note?.title]);

  useEffect(() => {
    if (!id || draft) return;
    const active = persistedNote;
    if (!active || typeof active.body === 'string') return;
    let cancelled = false;
    fold
      .command('note.get', { id })
      .then((full) => {
        if (cancelled || !full?.id) return;
        if (full.version === active.version) {
          cacheNoteBody(full);
          invalidateBody((n) => n + 1);
        } else reload().catch(fail);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id, draft, persistedNote?.body, persistedNote?.version]);

  async function command(name, payload) {
    const result = await fold.command(name, payload);
    if (
      ['note.create', 'note.duplicate', 'note.update', 'revision.restore', 'task.toggle'].includes(name) &&
      result?.id
    ) {
      cacheNoteBody(result);
      setDB((prev) => {
        const exists = prev.notes.some((n) => n.id === result.id);
        const notes = exists
          ? prev.notes.map((n) => (n.id === result.id ? result : n))
          : [result, ...prev.notes];
        const next = { ...prev, notes };
        if (current.current) current.current.db = next;
        return next;
      });
      setBacklinkVersion((v) => v + 1);
      return result;
    }
    if (['note.trash', 'note.restore', 'note.bulk'].includes(name) && Array.isArray(result)) {
      const byId = new Map();
      for (const n of result) {
        if (!n?.id) continue;
        cacheNoteBody(n);
        byId.set(n.id, n);
      }
      setDB((prev) => {
        const next = {
          ...prev,
          notes: prev.notes.map((n) => (byId.has(n.id) ? byId.get(n.id) : n)),
        };
        if (current.current) current.current.db = next;
        return next;
      });
      setBacklinkVersion((v) => v + 1);
      return result;
    }
    if (name === 'note.delete' && Array.isArray(result)) {
      const removed = new Set(result);
      for (const rid of removed) {
        bodyCache.current.delete(rid);
        pending.current.delete(rid);
        sessionKeys.current.delete(rid);
      }
      setDB((prev) => {
        const next = { ...prev, notes: prev.notes.filter((n) => !removed.has(n.id)) };
        if (current.current) current.current.db = next;
        return next;
      });
      setBacklinkVersion((v) => v + 1);
      return result;
    }
    if (name === 'note.markRead' && Array.isArray(result)) {
      setDB((prev) => {
        const next = { ...prev, prefs: { ...prev.prefs, agentUnread: result } };
        if (current.current) current.current.db = next;
        return next;
      });
      return result;
    }
    if (['book.create', 'book.update'].includes(name) && result?.id) {
      const books = await fold.command('book.list');
      setDB((prev) => {
        const next = { ...prev, books };
        if (current.current) current.current.db = next;
        return next;
      });
      return result;
    }
    if (['tag.create', 'tag.update'].includes(name) && result?.id) {
      const tags = await fold.command('tag.list');
      setDB((prev) => {
        const next = { ...prev, tags };
        if (current.current) current.current.db = next;
        return next;
      });
      return result;
    }
    if (result?.id && typeof result.body === 'string') cacheNoteBody(result);
    await reload();
    return result;
  }

  async function prefs(patch) {
    for (const [key, value] of Object.entries(patch)) await fold.command('prefs.set', { key, value });
    setDB((prev) => ({ ...prev, prefs: { ...prev.prefs, ...patch } }));
  }

  function isCompletelyEmpty(n) {
    return (
      Boolean(n) &&
      !n.isDraft &&
      !n.trashed &&
      !n.pinned &&
      !String(n.title || '').trim() &&
      !String(n.body ?? n.excerpt ?? '').trim() &&
      !(n.tagIds && n.tagIds.length)
    );
  }

  function discardEmptyNote(targetId) {
    if (!targetId || justCreated.current !== targetId) return;
    justCreated.current = null;
    // A blank document that once had body text still owns recoverable history.
    const base = current.current?.db?.notes.find((n) => n.id === targetId);
    const pendingPatch = pending.current.get(targetId)?.patch;
    const candidate = base && pendingPatch ? { ...base, ...pendingPatch } : base;
    if (!isCompletelyEmpty(candidate)) return;
    pending.current.delete(targetId);
    setDB((prev) => {
      const next = { ...prev, notes: prev.notes.filter((n) => n.id !== targetId) };
      if (current.current) current.current.db = next;
      return next;
    });
    fold
      .command('note.discardEmpty', { id: targetId, draft: true })
      .then((discarded) => {
        if (!discarded) return reload();
        bodyCache.current.delete(targetId);
        sessionKeys.current.delete(targetId);
      })
      .catch(fail);
  }

  function discardDraft() {
    pendingTab.current = false;
    if (draftCommitRef.current) {
      draftCommitRef.current.cancelled = true;
    }
    if (draftRef.current) {
      draftRef.current = null;
      setDraft(null);
    }
  }

  function commitDraft(initialDraft) {
    const commit = {
      draftKey: initialDraft.sessionKey,
      pendingPatch: null,
      cancelled: false,
      promise: null,
    };
    draftCommitRef.current = commit;
    commit.promise = (async () => {
      let saved = await fold.command('note.create', {
        title: initialDraft.title,
        body: initialDraft.body,
        bookId: initialDraft.bookId,
        tagIds: initialDraft.tagIds,
        status: initialDraft.status,
        pinned: initialDraft.pinned,
      });
      sessionKeys.current.set(saved.id, commit.draftKey);
      if (!commit.cancelled) justCreated.current = saved.id;
      while (commit.pendingPatch) {
        const extra = commit.pendingPatch;
        commit.pendingPatch = null;
        saved = await fold.command('note.update', { id: saved.id, expectedVersion: saved.version, ...extra });
      }
      if (draftCommitRef.current === commit) draftCommitRef.current = null;
      cacheNoteBody(saved);
      setWriteError('');
      setSavedId({ id: saved.id });
      if (!commit.cancelled && draftRef.current?.sessionKey === commit.draftKey) {
        draftRef.current = null;
        activeIdRef.current = saved.id;
        setDB((prev) => {
          const exists = prev.notes.some((n) => n.id === saved.id);
          const merged = exists
            ? prev.notes.map((n) => (n.id === saved.id ? saved : n))
            : [saved, ...prev.notes];
          const next = { ...prev, notes: merged };
          if (current.current) current.current.db = next;
          return next;
        });
        if (current.current.scope.startsWith('book:') && current.current.scope.slice(5) !== saved.bookId) {
          setScope('book:' + saved.bookId);
        }
        track(saved.id);
        if (pendingTab.current) {
          setOpenTabs((prev) => [...prev, { id: saved.id, pinned: false }]);
          pendingTab.current = false;
        }
        setId(saved.id);
        setDraft(null);
      }
      await reload();
      return saved;
    })().catch((err) => {
      if (draftCommitRef.current === commit) draftCommitRef.current = null;
      setWriteError(err.message);
    });
    return commit.promise;
  }

  function write(patch, update) {
    const activeDraft = draftRef.current;
    if (activeDraft) {
      const nextDraft = { ...activeDraft, ...patch };
      draftRef.current = nextDraft;
      setDraft(nextDraft);
      if (draftCommitRef.current?.draftKey === nextDraft.sessionKey) {
        draftCommitRef.current.pendingPatch = {
          ...(draftCommitRef.current.pendingPatch || {}),
          ...patch,
        };
      } else if (nextDraft.title || nextDraft.body) {
        commitDraft(nextDraft);
      }
      return;
    }
    const targetId = activeIdRef.current;
    const targetNote = catalogById.get(targetId);
    if (!targetNote || targetNote.trashed) return;
    const old = pending.current.get(targetId);
    const token = ++seq.current;
    const version = old?.version ?? targetNote.version;
    pending.current.set(targetId, { patch: { ...old?.patch, ...patch }, token, version });
    if (update && patch.body.length >= 32768 && old?.patch.body === update.startState.doc.toString()) {
      const changes = [];
      update.changes.iterChanges((from, to, _newFrom, _newTo, text) =>
        changes.push([from, to, text.toString()]),
      );
      fold.edit(targetId, { changes, baseToken: old.token }, version, token);
    } else fold.edit(targetId, patch, version, token);
    const bodyOnly = Object.keys(patch).length === 1 && Object.hasOwn(patch, 'body');
    if (bodyOnly) {
      setLiveBody({ id: targetId, body: patch.body });
      return;
    }
    setDB((d) => ({
      ...d,
      notes: d.notes.map((n) => {
        if (n.id !== targetId) return n;
        const next = { ...n, ...patch };
        if (Object.hasOwn(patch, 'body')) {
          delete next.excerpt;
          delete next.numOfTasks;
          delete next.numOfCheckedTasks;
        }
        return next;
      }),
    }));
  }

  function track(target) {
    try {
      const recent = JSON.parse(localStorage.getItem('t-note-recent') || '[]');
      localStorage.setItem(
        't-note-recent',
        JSON.stringify([target, ...recent.filter((x) => x !== target)].slice(0, 50)),
      );
    } catch {}
    const h = history.current;
    if (!h.ids.length && id) {
      h.ids.push(id);
      h.index = 0;
    }
    if (h.ids[h.index] === target) return;
    h.ids = h.ids.slice(0, h.index + 1);
    h.ids.push(target);
    if (h.ids.length > 200) {
      h.ids = h.ids.slice(-200);
    }
    h.index = h.ids.length - 1;
  }

  function select(target, e = {}) {
    if (!e.metaKey && !e.shiftKey) setDrawer(false);
    if (target === '__draft__') {
      dispatchEditorEvent('focus-title');
      return;
    }
    if (activeIdRef.current && activeIdRef.current !== target) discardEmptyNote(activeIdRef.current);
    discardDraft();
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
      const hit = terms.find((t) => !t.exclude && (!t.field || t.field === 'body'));
      if (hit) setPendingAnchor({ id: target, find: hit.value, seq: ++seq.current });
      anchorId.current = target;
      setId(target);
      setSelected([]);
    }
  }

  function reveal(target, anchor, remember = true) {
    setDrawer(false);
    if (activeIdRef.current && activeIdRef.current !== target) discardEmptyNote(activeIdRef.current);
    discardDraft();
    const n = current.current.db.notes.find((entry) => entry.id === target);
    if (!n) {
      notify('The linked note is unavailable.');
      return;
    }
    if (remember) track(target);
    if (!current.current.rows.some((entry) => entry.id === target)) {
      setScope(n.trashed ? 'trash' : 'book:' + n.bookId);
      setWorkspace(null);
      setGlobal(false);
      setQuery('');
    }
    setId(target);
    setSelected([]);
    if (anchor) setPendingAnchor({ id: target, anchor, seq: ++seq.current });
  }

  function choose(key) {
    restoreScope.current = key !== scope || !!query || global;
    origin.current = null;
    if (activeIdRef.current) discardEmptyNote(activeIdRef.current);
    discardDraft();
    setScope(key);
    setSelected([]);
    setQuery('');
    setGlobal(false);
    setFocus(false);
    setMenu(null);
  }

  function search(all) {
    if (!query && !origin.current) origin.current = { id, workspace, scope, global, mode };
    setDrawer(true);
    discardDraft();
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
    if (draftRef.current && draftCommitRef.current?.draftKey === draftRef.current.sessionKey)
      await draftCommitRef.current.promise;
    if (draftRef.current && (draftRef.current.body || draftRef.current.title) && writeError) return;
    origin.current = null;
    if (activeIdRef.current) discardEmptyNote(activeIdRef.current);
    const bookId = extra.bookId || where();
    if (scope === 'favorites') extra = { ...extra, pinned: true };
    const status = extra.status || (scope.startsWith('status:') ? scope.slice(7) : 'none');
    const tagIds = extra.tagIds || (scope.startsWith('tag:') ? [scope.slice(4)] : []);
    if (extra.title || extra.body) {
      discardDraft();
      const n = await command('note.create', {
        bookId,
        status,
        tagIds,
        ...extra,
      });
      if (scope === 'trash' || (scope.startsWith('book:') && scope.slice(5) !== n.bookId))
        choose('book:' + n.bookId);
      else {
        setQuery('');
        setGlobal(false);
        setSelected([]);
      }
      track(n.id);
      setId(n.id);
      changeMode('edit');
      setModal(null);
      setTimeout(() => dispatchEditorEvent('focus-title'), 70);
      return n;
    }
    if (draftCommitRef.current) draftCommitRef.current.cancelled = true;
    if (scope === 'trash' || (scope.startsWith('book:') && scope.slice(5) !== bookId)) {
      setScope('book:' + bookId);
      setFocus(false);
      setMenu(null);
    }
    setQuery('');
    setGlobal(false);
    setSelected([]);
    changeMode('edit');
    setModal(null);
    const existing = draftRef.current;
    const now = Date.now();
    const nextDraft =
      existing && !draftCommitRef.current
        ? { ...existing, bookId, status, tagIds, pinned: !!extra.pinned, updatedAt: now }
        : {
            id: '__draft__',
            sessionKey: 'draft-' + crypto.randomUUID(),
            title: '',
            body: '',
            bookId,
            tagIds,
            status,
            pinned: !!extra.pinned,
            trashed: false,
            createdAt: now,
            updatedAt: now,
            isDraft: true,
          };
    draftRef.current = nextDraft;
    setDraft(nextDraft);
    setSavedId(null);
    setId(null);
    setTimeout(() => dispatchEditorEvent('focus-title'), 70);
    return nextDraft;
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
    const latest = original.slice();
    const prop = idx === 0 ? '--rail-width' : '--list-width';
    let frame = 0;
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    document.documentElement.classList.add('is-resizing', 'is-pane-resizing');
    const move = (ev) => {
      latest[idx] = Math.max(idx ? 180 : 155, Math.min(idx ? 530 : 370, original[idx] + ev.clientX - start));
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        desktopRef.current?.style.setProperty(prop, latest[idx] + 'px');
      });
    };
    const done = () => {
      cancelAnimationFrame(frame);
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('lostpointercapture', done);
      document.documentElement.classList.remove('is-resizing', 'is-pane-resizing');
      desktopRef.current?.style.setProperty(prop, latest[idx] + 'px');
      if (latest[idx] !== original[idx]) setSizes(latest);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('lostpointercapture', done);
  }

  const locateBooks = () =>
    flattenBookTree(db.books).map(({ book, path }) => ({ value: book.id, label: path }));
  const chooseItem = (title, items, fn) => setModal({ kind: 'picker', title, items, fn });
  const form = (title, fields, fn, submit, detail) =>
    setModal({ kind: 'fields', title, fields, fn, submit, detail });
  const pickSimple = (title, items, fn) =>
    chooseItem(
      title,
      items.map((item) => ({ ...item, key: item.value })),
      (item) => fn(item.value),
    );

  const shortcutSignature = JSON.stringify([
    db.prefs.keybindings,
    db.prefs.shortcutOverrides,
    db.prefs.userKeymap,
    db.prefs.sublimeKeymap,
    db.prefs.vimMode,
  ]);
  const keyRows = useMemo(() => bindingCatalog(db.prefs), [shortcutSignature]);

  function act(name, p = {}) {
    if (name === 'finishComposition') {
      const original = catalogById.get(p.id);
      if (!original || original.trashed) return;
      const old = pending.current.get(p.id);
      const token = ++seq.current,
        version = old?.version ?? original.version;
      pending.current.set(p.id, { patch: { ...old?.patch, body: p.body }, version, token });
      fold.edit(p.id, { body: p.body }, version, token);
      return;
    }
    if ((name === 'nextNote' || name === 'prevNote') && p.hotkey && rows.length) {
      const anchor = arrowTarget.current || id;
      const i = rows.findIndex((n) => n.id === anchor);
      const item = rows[i + (name === 'nextNote' ? 1 : -1)];
      if (!item) return;
      arrowTarget.current = item.id;
      if (!arrowFrame.current)
        arrowFrame.current = requestAnimationFrame(() => {
          const target = arrowTarget.current;
          arrowTarget.current = null;
          arrowFrame.current = 0;
          focusAfterSwitch.current = !!document.activeElement.closest('.fold-editor');
          handlersRef.current.select(target);
          if (p.focusList) requestAnimationFrame(() => actions.current('focusList'));
        });
      return;
    }
    if (name === 'openDecision') {
      if (!catalogById.has(p.id)) return;
      modes.current[p.id] = 'preview';
      if (p.id === id) changeMode('preview');
      return reveal(p.id, 'L' + p.line);
    }
    if (name === 'reopenTab') return reopenTab();
    if (name === 'nextTab' || name === 'previousTab') {
      const tabs = tabRef.current;
      if (!tabs.length) return;
      const i = tabs.findIndex((t) => t.id === activeIdRef.current);
      return reveal(tabs[(i + (name === 'nextTab' ? 1 : -1) + tabs.length) % tabs.length].id);
    }
    if (name === 'resendEdit') {
      const entry = pending.current.get(p.id);
      if (entry) fold.edit(p.id, entry.patch, entry.version, entry.token);
      return;
    }
    if (name === 'runView') {
      choose(p.scope || 'all');
      setWorkspace(p.workspace || null);
      setQuery(p.query);
      if (p.sort) setSort(p.sort);
      setGlobal(!!p.global);
      setDrawer(true);
      return;
    }
    if (name === 'sidebar' && narrow && !focus) return setRailOverride(!showRail);
    if (name === 'newNote') setDrawer(false);
    return runWorkspaceAction(name, p, {
      db,
      projectBooks,
      note,
      draft,
      rows,
      id,
      selected,
      scope,
      global,
      query,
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
      setSort,
      setModal,
      setQuery,
      setShowGuide,
      setWorkspace,
      reload,
      command,
      prefs,
      notify,
      write,
      discardDraft,
      awaitDraftCommit: () => draftCommitRef.current?.promise,
      select,
      reveal,
      openNoteInTab,
      togglePinTab,
      closeTab,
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
      act,
    });
  }

  actions.current = (name, p) => Promise.resolve(act(name, p)).catch(fail);

  shortcutState.current = {
    rows: keyRows,
    prefs: db.prefs,
    modal,
    dispatch: (cmd, event, target, inputScope) => {
      if (cmd === 'window:close' && visibleTabs.length > 0 && visibleTabs.some((t) => t.id === id)) {
        closeTab(id);
        return true;
      }
      return dispatchWorkspaceKey(cmd, event, target, inputScope, {
        action: actions.current,
        activeId: id,
        scopeId: scope,
        telescope: modal?.title === 'Telescope',
        workspace,
        bookParent: db.books.find((b) => b.id === workspace)?.parentId,
        selectAll: () => {
          setSelected(rows.map((n) => n.id));
        },
        closeSearch: () => {
          stableOnQuery('');
          document.getElementById('note-search')?.blur();
          actions.current('focusList');
        },
        setWorkspace: (next) => {
          setWorkspace(next);
          choose('all');
        },
        notify,
      });
    },
  };

  useEffect(() => installKeyRouter(() => shortcutState.current), []);

  const [compact, setCompact] = useState(() => window.innerWidth < 800);
  const [drawer, setDrawer] = useState(false);
  const [railOverride, setRailOverride] = useState(null);
  const [narrow, setNarrow] = useState(() => window.innerWidth < 1100);
  useEffect(() => {
    function size() {
      setCompact(innerWidth < 800);
      setNarrow(innerWidth < 1100);
    }
    window.addEventListener('resize', size);
    return () => window.removeEventListener('resize', size);
  }, []);
  const showRail = !focus && (narrow ? (railOverride ?? false) : sidebar);
  const showList = !focus && (!compact || drawer);
  const listRows = useMemo(() => {
    if (!sessionKeys.current.size && !draft) return rows;
    const decorated = rows.map((n) =>
      sessionKeys.current.has(n.id) ? { ...n, sessionKey: sessionKeys.current.get(n.id) } : n,
    );
    if (!draft) return decorated;
    const insertAt = decorated.findIndex((n) => !n.pinned);
    if (insertAt === -1) return [...decorated, draft];
    return [...decorated.slice(0, insertAt), draft, ...decorated.slice(insertAt)];
  }, [rows, draft]);

  const addImage = useCallback(async (file) => {
    const data = new Uint8Array(await file.arrayBuffer());
    const a = await fold.command('attachment.add', { name: file.name, mime: file.type, data });
    return a.url;
  }, []);

  handlersRef.current = { choose, select, context, reveal, write, prefs, discardDraft };
  const hoverTimer = useRef();
  const prefetch = useCallback((n) => {
    clearTimeout(hoverTimer.current);
    if (!n || n.isDraft || n.trashed || n.body != null || bodyCache.current.get(n.id)?.version === n.version)
      return;
    hoverTimer.current = setTimeout(() => {
      fold
        .command('note.get', { id: n.id })
        .then(cacheNoteBody)
        .catch(() => {});
    }, 85);
  }, []);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);
  const stableChoose = useCallback((k) => handlersRef.current.choose(k), []);
  const stableSelect = useCallback((t, e) => handlersRef.current.select(t, e), []);
  const stableContext = useCallback((e, ctx) => handlersRef.current.context(e, ctx), []);
  const stableReveal = useCallback((t, a, r) => handlersRef.current.reveal(t, a, r), []);
  const stableWrite = useCallback((patch, update) => handlersRef.current.write(patch, update), []);
  const stableAction = useCallback((name, p) => actions.current(name, p), []);
  const stableChangeWorkspace = useCallback((v) => {
    setWorkspace(v);
    handlersRef.current.choose('all');
  }, []);
  const stableToggleCollapsed = useCallback((k) => setCollapsed((v) => ({ ...v, [k]: !v[k] })), []);
  const stableOnQuery = useCallback((next) => {
    if (next) {
      handlersRef.current.discardDraft();
      if (!origin.current) {
        const { id, workspace, scope, global, mode } = current.current;
        origin.current = { id, workspace, scope, global, mode };
      }
    } else if (origin.current) {
      const before = origin.current;
      origin.current = null;
      setId(before.id);
      setWorkspace(before.workspace);
      setScope(before.scope);
      setGlobal(before.global);
      changeMode(before.mode);
    }
    setQuery(next);
  }, []);
  const stableOnGlobal = useCallback((on) => {
    if (!origin.current) {
      const { id, workspace, scope, global, mode } = current.current;
      origin.current = { id, workspace, scope, global, mode };
    }
    handlersRef.current.discardDraft();
    setGlobal(on);
    if (on) setScope('all');
    setTimeout(() => document.getElementById('note-search')?.focus(), 0);
  }, []);
  const stableFocusMode = useCallback((v) => setFocus((prev) => (typeof v === 'boolean' ? v : !prev)), []);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e) => {
      if (!menuRef.current?.contains(e.target)) setMenu(null);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMenu(null);
      }
    };
    const frame = requestAnimationFrame(() => {
      menuRef.current?.querySelector('button')?.focus();
    });
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [menu]);

  useEffect(() => {
    if (!savedId || savedId.conflict) return;
    const t = setTimeout(() => setSavedId(null), 1700);
    return () => clearTimeout(t);
  }, [savedId]);
  const historyState = history.current;
  const canBack = historyState.index > 0;
  const canForward = historyState.index >= 0 && historyState.index < historyState.ids.length - 1;

  const projectBooks = useMemo(() => {
    const root = bindings.get(note?.bookId);
    if (root) return [...bindings].filter(([, link]) => link?.root === root.root).map(([bookId]) => bookId);
    return [...bookBranch(db.books, workspace || note?.bookId || where())];
  }, [bindings, db.books, workspace, note?.bookId, scope]);
  const agentEdit =
    note && !pending.current.has(note.id) && typeof note.body === 'string'
      ? activity.find(
          (entry) => entry.id === note.id && entry.version === note.version && entry.lines?.length,
        )
      : null;
  const editorProps = {
    note,
    agentEdit,
    project: bindings.get(note?.bookId),
    projectBooks,
    notes: db.notes,
    books: db.books,
    tags: db.tags,
    mode,
    onMode: setMode,
    onEdit: stableWrite,
    onAction: stableAction,
    addImage,
    assetUrl: IDENTITY_ASSET_URL,
    openNote: stableReveal,
    focusMode: focus,
    onFocusMode: stableFocusMode,
    theme: actualTheme,
    prefs: db.prefs,
    backlinkVersion,
    loading: !ready,
    canBack,
    canForward,
  };
  const selectedNotes = useMemo(() => {
    if (selected.length <= 1) return [];
    const set = new Set(selected);
    return db.notes.filter((n) => set.has(n.id));
  }, [db.notes, selected]);

  const contextRows =
    menu?.type === 'tab'
      ? [
          [menu.pinned ? 'Unpin tab' : 'Pin tab', () => togglePinTab(menu.id)],
          ['Rename', () => actions.current('renameTab', menu)],
          ['Close tab', () => closeTab(menu.id)],
          ['Close Other Tabs', () => closeTab(menu.id, 'others')],
          ['Close Tabs to the Right', () => closeTab(menu.id, 'right')],
          ['Reopen Closed Tab', reopenTab],
        ]
      : buildContextItems({ menu, db, sort, setSort, runAction: stableAction });
  const reduceMotion = useReducedWorkspaceMotion();
  const saving = draft ? draftCommitRef.current?.draftKey === draft.sessionKey : pending.current.has(id);

  return (
    <div
      ref={desktopRef}
      className={'desktop theme-' + actualTheme + (compact ? ' compact' : '') + (focus ? ' focus-mode' : '')}
      style={{ '--rail-width': sizes[0] + 'px', '--list-width': sizes[1] + 'px' }}
      onMouseDown={() => {
        if (menu) setMenu(null);
      }}
    >
      {compact && !focus && (
        <>
          <button
            className="drawer-toggle"
            aria-expanded={drawer}
            aria-label={tr('Note list')}
            onClick={() => setDrawer(!drawer)}
          >
            ☰
          </button>
          {drawer && (
            <button className="drawer-shade" aria-label={tr('Close')} onClick={() => setDrawer(false)} />
          )}
        </>
      )}
      {plugins
        .filter((p) => p.enabled && p.css)
        .map((p) => (
          <style key={p.id}>{p.css}</style>
        ))}
      <MotionConfig transition={reduceMotion ? { duration: 0 } : workspaceSpring}>
        <AnimatePresence initial={false}>
          {showRail && showList && (
            <PaneSlot key="sidebar" width={sizes[0] + 1}>
              <Rail
                db={db}
                scope={scope}
                choose={stableChoose}
                workspace={workspace}
                changeWorkspace={stableChangeWorkspace}
                collapsed={collapsed}
                toggle={stableToggleCollapsed}
                context={stableContext}
                action={stableAction}
                syncLabel={syncLabel}
                activity={activity}
                sessions={sessions}
              />
              <div
                className="resize-handle"
                onPointerDown={(e) => startResize(e, 0)}
                onDoubleClick={() => setSizes((s) => [200, s[1]])}
              />
            </PaneSlot>
          )}
          {showList && (
            <PaneSlot key="notes" width={sizes[1] + 1}>
              <NoteList
                db={db}
                rows={listRows}
                activeId={draft ? draft.id : id}
                selected={selected}
                scope={scope}
                workspace={workspace}
                scopeName={scopeName || tr('All Notes')}
                sidebar={showRail}
                prefetch={prefetch}
                chooseNote={stableSelect}
                action={stableAction}
                query={query}
                onQuery={stableOnQuery}
                global={global}
                onGlobal={stableOnGlobal}
                sort={sort}
                onSort={setSort}
                searching={searching}
                loadMore={() => setLimit((n) => n + 300)}
                ftsHits={searching ? null : ftsState.hits}
                ftsTruncated={ftsState.truncated}
                context={stableContext}
                activity={activity}
              />
              <div
                className="resize-handle"
                onPointerDown={(e) => startResize(e, 1)}
                onDoubleClick={() => setSizes((s) => [s[0], 260])}
              />
            </PaneSlot>
          )}
          <main key="editor" className="editor-shell">
            {visibleTabs.length > 0 && selected.length <= 1 && !note?.trashed && (
              <EditorTabBar
                tabs={visibleTabs}
                onMenu={(e, t) => context(e, { type: 'tab', ...t })}
                onRename={(id) => stableAction('renameTab', { id })}
                onMove={(from, to) =>
                  setOpenTabs((prev) => {
                    const next = prev.slice(),
                      a = next.findIndex((t) => t.id === from),
                      b = next.findIndex((t) => t.id === to);
                    if (a < 0 || b < 0 || next[a].pinned !== next[b].pinned) return prev;
                    next.splice(b, 0, ...next.splice(a, 1));
                    return next;
                  })
                }
                notes={db.notes}
                activeId={draft ? draft.id : id}
                onSelect={stableReveal}
                onClose={closeTab}
                onTogglePin={togglePinTab}
                onNewTab={() => {
                  pendingTab.current = true;
                  stableAction('newNote');
                }}
              />
            )}
            {selected.length > 1 || note?.trashed ? (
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
                          let count = 0;
                          for (const n of selectedNotes) if (n.status === sid) count++;
                          const allSame = selectedNotes.length > 0 && count === selectedNotes.length;
                          const someSame = count > 0 && count < selectedNotes.length;
                          return (
                            <button
                              key={sid}
                              type="button"
                              className={allSame ? 'active' : someSame ? 'partial' : ''}
                              aria-pressed={allSame ? true : someSame ? 'mixed' : false}
                              onClick={() => command('note.bulk', { ids: selected, status: sid }).catch(fail)}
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
                            let count = 0;
                            for (const n of selectedNotes) if (n.tagIds.includes(t.id)) count++;
                            const allHave = selectedNotes.length > 0 && count === selectedNotes.length;
                            const someHave = count > 0 && count < selectedNotes.length;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                className={allHave ? 'active' : someHave ? 'partial' : ''}
                                aria-pressed={allHave ? true : someHave ? 'mixed' : false}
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
                                {allHave ? '✓ ' : someHave ? '− ' : '+ '}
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
                        ['copyAIReference', 'Copy for AI'],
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
          </main>
        </AnimatePresence>
      </MotionConfig>
      {menu && (
        <div
          ref={menuRef}
          className="context-menu"
          role="menu"
          style={{
            left: Math.max(2, Math.min(innerWidth - 220, menu.x)),
            top: Math.max(2, Math.min(innerHeight - contextRows.length * 30 - 12, menu.y)),
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            const buttons = [...(menuRef.current?.querySelectorAll('button') || [])];
            if (!buttons.length) return;
            const idx = buttons.indexOf(document.activeElement);
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              buttons[(idx + 1 + buttons.length) % buttons.length].focus();
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              buttons[(idx - 1 + buttons.length) % buttons.length].focus();
            } else if (e.key === 'Home') {
              e.preventDefault();
              buttons[0].focus();
            } else if (e.key === 'End') {
              e.preventDefault();
              buttons[buttons.length - 1].focus();
            }
          }}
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
      )}
      <AnimatePresence initial={false}>
        {modal?.kind === 'project' && (
          <ProjectDialog
            key={modal.bookId}
            bookId={modal.bookId}
            books={db.books}
            link={bindings.get(modal.bookId)}
            onClose={() => setModal(null)}
          />
        )}
        {modal?.kind === 'picker' && (
          <Picker
            key={modal.title}
            title={modal.title}
            initial={modal.initial}
            projectBooks={modal.projectBooks}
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
          <Suspense fallback={null} key="revision-history">
            <HistoryView
              note={modal.note}
              revisions={modal.revisions}
              tags={db.tags}
              onClose={() => setModal(null)}
              restore={async (r) => {
                try {
                  await command('revision.restore', {
                    id: r.noteId,
                    revisionId: r.id,
                    expectedVersion: modal.note.version,
                  });
                } catch (e) {
                  fail(e);
                  return;
                }
                setModal(null);
                notify('Revision restored');
              }}
            />
          </Suspense>
        )}
        {modal?.kind === 'conflicts' && (
          <Suspense fallback={null} key="conflicts">
            <Conflicts db={db} command={command} reveal={reveal} onClose={() => setModal(null)} />
          </Suspense>
        )}
        {modal?.kind === 'health' && (
          <Suspense fallback={null} key="health">
            <Health command={command} reveal={reveal} onClose={() => setModal(null)} />
          </Suspense>
        )}
        {modal?.kind === 'connections' && (
          <Suspense fallback={null} key="connections">
            <LinkCenter
              db={db}
              note={modal.note}
              command={command}
              reveal={reveal}
              onClose={() => setModal(null)}
            />
          </Suspense>
        )}
        {modal?.kind === 'replaceLibrary' && (
          <Suspense fallback={null} key="replaceLibrary">
            <ReplaceAll command={command} onClose={() => setModal(null)} />
          </Suspense>
        )}
        {modal?.kind === 'review' && (
          <Suspense fallback={null} key="review">
            <AgentReview initialId={modal.reviewId} reload={reload} onClose={() => setModal(null)} />
          </Suspense>
        )}
        {modal?.kind === 'tasks' && (
          <Suspense fallback={null} key="tasks">
            <TaskCenter
              db={db}
              prefs={prefs}
              command={command}
              reveal={reveal}
              onClose={() => setModal(null)}
            />
          </Suspense>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {showGuide && (
          <Suspense fallback={null} key="guide">
            <GettingStarted prefs={db.prefs} onPrefs={prefs} onClose={() => setShowGuide(false)} />
          </Suspense>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {writeError ? (
          <button
            className="save-indicator failed"
            role="alert"
            onClick={async () => {
              try {
                if (draftRef.current && !draftCommitRef.current) await commitDraft(draftRef.current);
                else {
                  await fold.system('flush');
                  setWriteError('');
                }
              } catch (e) {
                setWriteError(e.message);
              }
            }}
          >
            {tr('Save failed')} · {writeError} · {tr('Retry')}
          </button>
        ) : savedId?.conflict ? (
          <button
            className="save-indicator failed"
            onClick={() => {
              reveal(savedId.conflict);
              setSavedId(null);
            }}
          >
            {tr('Review conflict copy')}
          </button>
        ) : (
          (saving || (id && !draft && savedId?.id === id)) && (
            <MotionSurface
              as="span"
              key="save"
              effect="save"
              className="save-indicator"
              role="status"
              data-saving={saving}
            >
              {saving ? <Clock3 size={13} /> : <Check size={13} />}
              {tr(saving ? 'Saving…' : 'Saved locally')}
            </MotionSurface>
          )
        )}
        {undo && (
          <button
            className="undo-action"
            onClick={async () => {
              try {
                await fold.command('edit.undo', { key: undo.key });
                await reload();
                setUndo(null);
              } catch (e) {
                setUndo(null);
                fail(e);
              }
            }}
          >
            {tr('Undo changes ({n})', { n: undo.count })} ↶
          </button>
        )}
        {notice && (
          <MotionSurface effect="message" key="notice" className="toast" role="status">
            {feedback(notice)}
          </MotionSurface>
        )}
      </AnimatePresence>
    </div>
  );
}
