import React, { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { closeSearchPanel, openSearchPanel } from '@codemirror/search';
import { FileText, Minimize2 } from 'lucide-react';
import { fold } from '../../lib/bridge';
import { hydrateCachedDiagrams, renderDiagrams } from '../../lib/diagrams';
import { onEditorEvent } from '../../lib/events';
import { getLocale, tr } from '../../lib/locale';
import { headingSlug, onMarkdownEnhance, parseNote, parseNoteLink } from '../../lib/markdown';
import { updateImageSizeInAlt } from '../../lib/markdown-helpers';
import { lineAnchor, noteMarkdownLink } from '../../lib/note-links';
import { useControlKeys } from '../../components/ControlKeys';
import { applyExternalBody } from './external-update';
import { useAgentHighlight } from './agent-highlight';
import { useContentReveal } from '../../components/ContentMotion';
import { FloatingViewActions } from '../../components/MotionSurfaces';
import { hostCompartment, hostFacet, imageAtCursor, linkAtCursor } from './cm-extensions';
import {
  acceptSuggestion,
  applyFormatting,
  changeTable,
  createExtensions,
  dismissSuggestion,
  displayExtensions,
  displaySettings,
  languageExtensions,
  languageSettings,
  setSuggestion,
  tableAt,
  tableStartLineAt,
} from './commands';
import { decoded, statuses } from './constants';
import { EditorHeader } from './EditorHeader';
import { EditorInspector } from './EditorInspector';
import { EditorDialogs, EditorMenus } from './EditorOverlays';
import { Button } from './EditorPrimitives';
import { runEditorKeyCommand } from './keymap';
import { collectPreviewHighlights, selectPreviewHighlight } from './preview-highlights';
import { useProjectFiles } from './project-files';
import { usePreview } from './use-preview';
import { morphPreviewBody } from './preview-morph';
import { previewSelectionReference } from './preview-selection';
import { PreviewMetadata } from './PreviewMetadata';
import { DecisionDialog } from './DecisionDialog';
import { decisionContent } from '../../../shared/decisions.cjs';
import {
  getEditorTopLine,
  getPreviewTopLine,
  invalidatePreviewAnchors,
  scrollEditorToLine,
  scrollPreviewToLine,
} from './scroll-sync';
import { scrollVimPreview } from '../../lib/vim-mappings';

const ImageEdit = React.lazy(() => import('./ImageEdit'));
const TableEditor = React.lazy(() => import('./TableEditor'));
let cachedVimMod = null;
let vimModPromise = null;
function loadVimMode() {
  if (cachedVimMod) return Promise.resolve(cachedVimMod);
  if (!vimModPromise) {
    vimModPromise = import('./vim-mode')
      .then((mod) => {
        cachedVimMod = mod;
        return mod;
      })
      .catch(() => {
        vimModPromise = null;
        return null;
      });
  }
  return vimModPromise;
}

const savedEditors = new Map();
const locationKey = 't-note-positions-v1';
function positions() {
  try {
    return JSON.parse(localStorage.getItem(locationKey)) || {};
  } catch {
    return {};
  }
}
function remember(id, view, preview, mode) {
  if (!id || id === '__draft__') return;
  try {
    const entries = positions();
    delete entries[id];
    entries[id] = {
      head: view.state.selection.main.head,
      scroll: view.scrollDOM.scrollTop,
      preview: preview?.scrollTop || 0,
      mode,
    };
    localStorage.setItem(
      locationKey,
      JSON.stringify(Object.fromEntries(Object.entries(entries).slice(-160))),
    );
  } catch {}
}

function sameTool(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

const Editor = React.memo(function Editor({
  note,
  agentEdit,
  project,
  projectBooks,
  books = [],
  tags = [],
  notes = [],
  mode = 'edit',
  onMode,
  onEdit,
  onAction,
  addImage,
  assetUrl,
  openNote,
  focusMode,
  onFocusMode,
  theme = 'system',
  prefs = {},
  onPrefs,
  readOnly = false,
  backlinkVersion = 0,
  loading = false,
  canBack = true,
  canForward = true,
}) {
  const [peek, setPeek] = useState(null);
  const peekLink = useRef(null);
  const [panel, setPanel] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [outlineInput, setOutlineInput] = useState('');
  const [selectionTools, setSelectionTools] = useState(null);
  const [linkTool, setLinkTool] = useState(null);
  const [imageTool, setImageTool] = useState(null);
  const [imageDialog, editImage] = useState(null);
  const [tableDialog, editTable] = useState(null);
  const [decisionDialog, setDecisionDialog] = useState(null);
  const [tableTool, setTableTool] = useState(null);
  const [findQuery, setFindQuery] = useState('');
  const [findIndex, setFindIndex] = useState(0);
  const [findCount, setFindCount] = useState(0);
  const [findRevision, setFindRevision] = useState(0);
  const [previewRegex, setPreviewRegex] = useState(false);
  const [previewCase, setPreviewCase] = useState(false);
  const [linkForm, setLinkForm] = useState(null);
  const [message, setMessage] = useState('');
  const [media, setMedia] = useState(null);
  const [ai, setAI] = useState(null);
  const [context, setContext] = useState(null);
  const [pasted, setPasted] = useState(null);
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme:dark)').matches);
  const [inspectorOpen, setInspectorOpen] = useState(() => {
    try {
      return localStorage.getItem('t-note-inspector') === '1';
    } catch {
      return false;
    }
  });
  const lastView = useRef();
  const [activeLine, setActiveLine] = useState(1);
  const inspectorOpenRef = useRef(inspectorOpen);
  inspectorOpenRef.current = inspectorOpen;
  const toggleInspector = () => {
    setInspectorOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('t-note-inspector', next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  const surfaces = useRef(null);
  const host = useRef(null);
  const pane = useRef(null);
  const preview = useRef(null);
  const previewBodyRef = useRef(null);
  const findRangesRef = useRef([]);
  const viewRef = useRef(null);
  const api = useRef({});
  const fileInput = useRef(null);
  const chapter = useRef();
  const titleInput = useRef(null);
  const selectionTick = useRef(0);
  const idleNesTimer = useRef(null);
  const pasteTitleSeq = useRef(0);
  const lastEmittedBodyRef = useRef(null);
  const initialLangViewRef = useRef(null);
  const initialDisplayViewRef = useRef(null);

  const [mdRevision, setMdRevision] = useState(0);
  const [vimMod, setVimMod] = useState(() => cachedVimMod);
  useEffect(() => onMarkdownEnhance(() => setMdRevision((n) => n + 1)), []);
  useEffect(() => {
    if (!prefs.vimMode || vimMod) return;
    let alive = true;
    loadVimMode().then((mod) => {
      if (alive && mod) setVimMod(mod);
    });
    return () => {
      alive = false;
    };
  }, [prefs.vimMode, vimMod]);

  const currentId = note?.id;
  const sessionKey = note?.sessionKey || currentId;
  const readonly = readOnly || !!note?.trashed;
  const dark = theme === 'dark' || theme === 'kanagawa' || (theme === 'system' && systemDark);
  const locale = getLocale();
  const needsParsed = mode !== 'edit' || panel === 'outline';
  const input = useMemo(() => ({ sessionKey, body: note?.body || '' }), [sessionKey, note?.body]);
  const deferred = useDeferredValue(input);
  const deferredBody = deferred.sessionKey === sessionKey ? deferred.body : input.body;
  const previewBody = mode === 'split' ? deferredBody : note?.body || '';
  const parsed = usePreview(needsParsed, sessionKey, previewBody, notes, tags, assetUrl, locale, mdRevision);
  const openProjectFile = useProjectFiles({
    pane,
    project,
    note,
    mode,
    live: prefs.livePreview,
    html: parsed.html,
    onAction,
    toast,
  });
  const decisionDisabled = readonly || !!parsed.pending || previewBody !== note?.body;
  const pendingScroll = useRef(null);
  const getOutline = () =>
    needsParsed ? parsed.outline : parseNote(note?.body || '', assetUrl, { notes, tags }).outline;
  const [statusId, statusName, StatusIcon] = statuses.find(([s]) => s === note?.status) || statuses[0];
  const book = books.find((b) => b.id === note?.bookId);
  const [backlinks, setBacklinks] = useState([]);
  useEffect(() => {
    if (!currentId || note?.isDraft || (mode === 'edit' && !inspectorOpen && panel !== 'backlinks')) {
      setBacklinks([]);
      return;
    }
    let cancelled = false;
    fold
      .command('note.backlinks', { id: currentId, summary: true })
      .then((list) => {
        if (!cancelled) setBacklinks(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!cancelled) setBacklinks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [currentId, note?.isDraft, backlinkVersion, mode, inspectorOpen, panel === 'backlinks']);
  const chosenTags = (note?.tagIds || []).map((id) => tags.find((t) => t.id === id)).filter(Boolean);
  const matchingTags = tags.filter((t) => t.name.toLocaleLowerCase().includes(tagInput.toLocaleLowerCase()));

  const chipKeys = useControlKeys((cmd, _event, node) => {
    if (!node.matches('.ed-tag') || readonly) return false;
    const chips = [...node.closest('.ed-meta').querySelectorAll('.ed-tag:not([inert])')];
    const i = chips.indexOf(node);
    if (cmd === 'core:note-tags-bar-item-list-unselect') {
      node.closest('.ed-meta').querySelector('.ed-add-tag')?.focus();
      return true;
    }
    if (
      cmd === 'core:note-tags-bar-item-list-select-prev' ||
      cmd === 'core:note-tags-bar-item-list-select-next'
    ) {
      const next = i + (cmd.endsWith('prev') ? -1 : 1);
      (chips[next] || node.closest('.ed-meta').querySelector('.ed-add-tag'))?.focus();
      return true;
    }
    if (cmd === 'core:note-tags-bar-item-list-remove-item-before') {
      const tag = chosenTags[i];
      if (tag) {
        onEdit({ tagIds: note.tagIds.filter((id) => id !== tag.id) });
        (chips[i - 1] || node.closest('.ed-meta').querySelector('.ed-add-tag'))?.focus();
      }
      return true;
    }
    return false;
  });

  function toast(text) {
    setMessage(text);
  }

  function togglePanel(name) {
    setPanel((p) => (p === name ? '' : name));
    if (name === 'outline') setOutlineInput('');
    if (name === 'tags') setTagInput('');
  }

  function act(name, payload) {
    setPanel('');
    onAction?.(name, payload);
  }

  function goTo(anchor) {
    const id = decoded(String(anchor || '').replace(/^#/, ''));
    if (!id || !note) return;
    if (id.startsWith('P') && id.includes('-v')) {
      fold
        .command('reference.resolve', { id: note.id, anchor: id })
        .then((r) => {
          if (api.current.note?.id !== note.id) return;
          if (r.changed) toast(tr('Reference verified against a newer version'));
          goTo(r.anchor);
        })
        .catch(() => toast(tr('This passage has changed or is ambiguous')));
      return;
    }
    const range = id.match(/^L(\d+)(?:-L?(\d+))?$/i);
    const entry =
      !range &&
      getOutline().find((h) => !h.task && (h.slug === id || headingSlug(h.label) === headingSlug(id)));
    const line = range ? Math.max(1, Number(range[1])) : entry?.line;
    if (!line) return;
    const v = viewRef.current;
    if (parsed.pending) pendingScroll.current = { sessionKey, anchor };
    if (v) {
      const doc = v.state.doc;
      const from = doc.line(Math.min(doc.lines, line)).from;
      const end = range ? doc.line(Math.min(doc.lines, Math.max(line, Number(range[2] || line)))).to : from;
      v.dispatch({
        selection: { anchor: from, head: end },
        effects: EditorView.scrollIntoView(from, { y: 'start', yMargin: 20 }),
      });
      if (mode !== 'preview') v.focus();
    }
    if (mode !== 'edit') {
      const blocks = [...(preview.current?.querySelectorAll('[data-source-line]') || [])];
      const block = range
        ? blocks.filter((b) => Number(b.dataset.sourceLine) <= line).at(-1)
        : preview.current?.querySelector('[id="' + CSS.escape(entry?.slug || id) + '"]');
      block?.scrollIntoView({ block: 'start' });
    }
    setPanel('');
  }

  function writeSelection(text) {
    const v = viewRef.current;
    if (v && !readonly) {
      v.dispatch(v.state.replaceSelection(text));
      v.focus();
    }
  }

  function insertDecision(block) {
    const view = viewRef.current;
    const { doc, from, to } = decisionDialog;
    setDecisionDialog(null);
    if (!view || readonly || view.state.doc !== doc) return toast(tr('Document changed'));
    const prefix = from > doc.lineAt(from).from ? '\n\n' : '';
    const insert = prefix + block + '\n';
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      scrollIntoView: true,
    });
    if (mode === 'preview') {
      pendingScroll.current = {
        sessionKey,
        anchor: 'L' + view.state.doc.lineAt(from + prefix.length).number,
      };
    } else view.focus();
  }

  function saveDecision(form, reopen = false) {
    const view = viewRef.current;
    const item = parsed.decisions.find((d) => d.line === Number(form.dataset.sourceLine));
    if (
      !view ||
      decisionDisabled ||
      !item ||
      view.state.doc.toString() !== previewBody.replace(/\r\n?/g, '\n')
    ) {
      toast(tr('Document changed'));
      return;
    }
    const data = new FormData(form);
    const selected = reopen ? null : item.options[Number(data.get('choice'))];
    if (!reopen && (!data.has('choice') || !selected)) return;
    const reason = reopen ? '' : String(data.get('reason') || '').trim();
    const from = view.state.doc.line(item.line + 1).from;
    const to = view.state.doc.line(item.end - 1).to;
    const insert = decisionContent({ ...item, selected, reason });
    if (view.state.sliceDoc(from, to) !== insert) view.dispatch({ changes: { from, to, insert } });
  }

  async function insertFiles(files, v = viewRef.current) {
    if (!v || readonly || !files.length) return;
    const session = sessionKey;
    const selection = v.state.selection.main;
    const originalDoc = v.state.doc;
    try {
      const links = [];
      for (const file of files) {
        const uri = await addImage(file);
        if (uri)
          links.push(
            '![' +
              (file.name || 'Image').replace(/[\[\]\\]/g, '') +
              '](' +
              String(uri).replace(/[()\s]/g, (c) => '%' + c.charCodeAt(0).toString(16)) +
              ')',
          );
      }
      if (
        (api.current.note?.sessionKey || api.current.note?.id) !== session ||
        v !== viewRef.current ||
        !links.length
      )
        return;
      const text = links.join('\n');
      if (originalDoc === v.state.doc)
        v.dispatch({
          changes: { from: selection.from, to: selection.to, insert: text },
          selection: { anchor: selection.from + text.length },
        });
      else v.dispatch(v.state.replaceSelection(text));
      v.focus();
    } catch (error) {
      toast(error.message || String(error));
    }
  }

  function selectionChanged(v) {
    cancelAnimationFrame(selectionTick.current);
    selectionTick.current = requestAnimationFrame(() => {
      if (v !== viewRef.current) return;
      const sel = v.state.selection.main;
      if (inspectorOpenRef.current) {
        const lineNum = v.state.doc.lineAt(sel.head).number;
        setActiveLine((prev) => (prev === lineNum ? prev : lineNum));
      }
      const rect = pane.current?.getBoundingClientRect();
      if (!v.hasFocus || api.current.mode === 'preview' || !rect) {
        setSelectionTools(null);
        setLinkTool(null);
        setImageTool(null);
        setTableTool(null);
        return;
      }

      const tableFirst = !readonly ? tableStartLineAt(v) : null;
      if (tableFirst) {
        const lineFrom = v.state.doc.line(tableFirst).from;
        const coords = v.coordsAtPos(lineFrom);
        if (coords) {
          const width = Math.min(rect.width - 16, 360);
          const next = {
            top: Math.max(4, Math.min(rect.height - 40, coords.top - rect.top - 38)),
            left: Math.max(8, Math.min(rect.width - width - 8, coords.left - rect.left)),
          };
          setTableTool((prev) => (sameTool(prev, next) ? prev : next));
        } else {
          setTableTool((prev) => (prev === null ? prev : null));
        }
      } else {
        setTableTool((prev) => (prev === null ? prev : null));
      }

      if (!sel.empty) {
        setLinkTool((prev) => (prev === null ? prev : null));
        setImageTool((prev) => (prev === null ? prev : null));
        if (readonly) {
          setSelectionTools((prev) => (prev === null ? prev : null));
          return;
        }
        const start = v.coordsAtPos(sel.from);
        const end = v.coordsAtPos(sel.to);
        if (!start || !end) {
          setSelectionTools((prev) => (prev === null ? prev : null));
          return;
        }
        const width = Math.min(rect.width - 16, 300);
        const next = {
          top: Math.max(4, Math.min(rect.height - 40, start.top - rect.top - 42)),
          left: Math.max(
            8,
            Math.min(rect.width - width - 8, (start.left + end.right) / 2 - rect.left - width / 2),
          ),
          width,
        };
        setSelectionTools((prev) => (sameTool(prev, next) ? prev : next));
        return;
      }

      setSelectionTools((prev) => (prev === null ? prev : null));

      const img = !readonly ? imageAtCursor(v.state) : null;
      if (img) {
        const coords = v.coordsAtPos(img.from);
        setLinkTool((prev) => (prev === null ? prev : null));
        if (coords) {
          const width = Math.min(rect.width - 16, 236);
          const next = {
            ...img,
            top: Math.max(4, Math.min(rect.height - 40, coords.top - rect.top - 38)),
            left: Math.max(8, Math.min(rect.width - width - 8, coords.left - rect.left)),
          };
          setImageTool((prev) => (sameTool(prev, next) ? prev : next));
        } else {
          setImageTool((prev) => (prev === null ? prev : null));
        }
        return;
      }
      setImageTool((prev) => (prev === null ? prev : null));

      const link = linkAtCursor(v.state);
      if (link && !tableFirst) {
        const coords = v.coordsAtPos(link.from);
        if (coords) {
          const width = Math.min(rect.width - 16, 220);
          const next = {
            ...link,
            top: Math.max(4, Math.min(rect.height - 40, coords.top - rect.top - 38)),
            left: Math.max(8, Math.min(rect.width - width - 8, coords.left - rect.left)),
          };
          setLinkTool((prev) => (sameTool(prev, next) ? prev : next));
        } else {
          setLinkTool((prev) => (prev === null ? prev : null));
        }
      } else {
        setLinkTool((prev) => (prev === null ? prev : null));
      }
    });
  }

  function resizeCursorImage(preset) {
    const v = viewRef.current;
    if (!v || readonly) return false;
    const img = imageAtCursor(v.state);
    if (!img) return false;
    const widthMap = { auto: 'auto', small: '30%', half: '50%', full: '100%' };
    const width = widthMap[preset] ?? preset;
    const revised = updateImageSizeInAlt(img.alt, { width });
    v.dispatch({
      changes: { from: img.altFrom, to: img.altTo, insert: revised },
    });
    v.focus();
    return true;
  }

  function copyPreviewSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
    const text = sel.toString();
    if (!text) return false;
    const container = document.createElement('div');
    for (let i = 0; i < sel.rangeCount; i++) {
      container.appendChild(sel.getRangeAt(i).cloneContents());
    }
    const html = container.innerHTML;
    if (html.includes('t-note-asset://')) {
      fold.system('copyRich', { text, html }).catch(() => document.execCommand('copy'));
      return true;
    }
    return document.execCommand('copy');
  }

  function openAI(suggest = false, silent = false) {
    if (!note || readonly) return;
    if (mode === 'preview') onMode('edit');
    const v = viewRef.current;
    if (!v) return;
    const sel = v.state.selection.main;
    const body = v.state.doc.toString();
    const item = {
      id: currentId,
      from: sel.from,
      to: sel.to,
      body,
      text: body.slice(sel.from, sel.to),
      prompt: '',
      loading: false,
      suggest,
    };
    if (!silent) setPanel('');
    if (suggest) {
      if (!silent) {
        setAI(null);
        toast('Requesting suggestion…');
      }
      fold
        .service('ai:suggest', {
          text: item.text,
          before: body.slice(0, item.from),
          after: body.slice(item.to),
          title: note.title,
        })
        .then((text) => {
          const live = viewRef.current;
          if (
            !live ||
            api.current.note?.id !== item.id ||
            live.state.doc.toString() !== body ||
            live.state.selection.main.from !== item.from ||
            live.state.selection.main.to !== item.to
          )
            return;
          if (!text) {
            if (!silent) toast('No suggestion');
            return;
          }
          if (!silent) setMessage('');
          live.dispatch({ effects: setSuggestion.of({ from: item.from, to: item.to, text: String(text) }) });
          if (!silent) live.focus();
        })
        .catch((error) => {
          if (!silent) toast(error.message || String(error));
        });
    } else setAI(item);
  }

  async function runAI(item) {
    const payload = { text: item.text, instruction: item.prompt, context: item.body, title: note?.title };
    setAI({ ...item, loading: true, error: '' });
    try {
      const result = await fold.service('ai:edit', payload);
      setAI((current) =>
        current?.id === item.id && current.from === item.from
          ? { ...item, loading: false, result: typeof result === 'string' ? result : result?.text || '' }
          : current,
      );
    } catch (e) {
      setAI((current) =>
        current?.id === item.id ? { ...item, loading: false, error: e.message || String(e) } : current,
      );
    }
  }

  function acceptAI() {
    const v = viewRef.current;
    if (!v || ai?.id !== currentId || v.state.doc.toString() !== ai.body) {
      toast('The note changed. Request a new suggestion.');
      setAI(null);
      return;
    }
    v.dispatch({
      changes: { from: ai.from, to: ai.to, insert: ai.result },
      selection: { anchor: ai.from + ai.result.length },
    });
    setAI(null);
    v.focus();
  }

  function openLinkDialog() {
    const view = viewRef.current;
    if (!view || readonly) return;
    const { from, to } = view.state.selection.main;
    const base = {
      id: currentId,
      from,
      to,
      doc: view.state.doc,
      title: view.state.sliceDoc(from, to),
      url: '',
    };
    const text = fold.readClipboard();
    setLinkForm({ ...base, url: /^https?:\/\/[^\s]+$/i.test(text) ? text : '' });
  }

  function insertURL(values) {
    const view = viewRef.current;
    const item = linkForm;
    setLinkForm(null);
    if (!item || item.id !== currentId || view?.state.doc !== item.doc) return;
    const url = values.url.trim();
    const title = values.title || url;
    if (!url) return;
    const markdown =
      '[' +
      title.replace(/([\\[\]])/g, '\\$1') +
      '](' +
      url.replace(/[()\s]/g, (c) => '%' + c.charCodeAt(0).toString(16)) +
      ')';
    view.dispatch({
      changes: { from: item.from, to: item.to, insert: markdown },
      selection: { anchor: item.from + markdown.length },
      userEvent: 'input.link',
    });
    view.focus();
  }

  function editorAction(id, detail) {
    const view = viewRef.current;
    const target = detail.target instanceof Element ? detail.target : document.activeElement;
    const inPreview = mode === 'preview' || Boolean(target?.closest('.ed-preview-scroll,.ed-findbar'));
    if (id === 'core:copy-preview-selection') {
      if (!inPreview || !window.getSelection()?.toString()) return false;
      return copyPreviewSelection();
    }
    if (id.startsWith('editor:resize-image-')) {
      return resizeCursorImage(id.slice('editor:resize-image-'.length));
    }
    if (id === 'editor:focus-title') {
      titleInput.current?.focus();
      return true;
    }
    if (id === 'editor:move-focus-to-next') {
      if (readonly) {
        preview.current?.focus();
        return true;
      }
      setPanel('tags');
      requestAnimationFrame(() => pane.current?.querySelector('[data-tag-input]')?.focus());
      return true;
    }
    if (id === 'editor:focus-and-go-doc-start') {
      const title = titleInput.current;
      if (title && title.selectionStart !== title.value.length) {
        title.setSelectionRange(title.value.length, title.value.length);
        return true;
      }
      if (mode === 'preview') {
        preview.current?.scrollTo(0, 0);
        preview.current?.focus();
      } else if (view) {
        view.dispatch({ selection: { anchor: 0 }, scrollIntoView: true });
        view.focus();
      }
      return true;
    }
    if (id === 'editor:focus' || id === 'editor:focus-mde' || id === 'editor:focus-preview') {
      if (id === 'editor:focus-preview' || (id === 'editor:focus' && mode === 'preview'))
        preview.current?.focus();
      else {
        if (mode === 'preview') onMode('edit');
        requestAnimationFrame(() => viewRef.current?.focus());
      }
      return true;
    }
    if (!view) return false;
    if (id === 'editor:refresh') {
      view.requestMeasure();
      return true;
    }
    if (id === 'editor:copy-line-link' || id === 'editor:copy-section-link') {
      const sel = view.state.selection.main;
      const start = view.state.doc.lineAt(sel.from).number;
      const end = view.state.doc.lineAt(sel.empty ? sel.to : sel.to - 1).number;
      const heading = getOutline()
        .filter((h) => !h.task && h.line <= start)
        .at(-1);
      if (id === 'editor:copy-section-link' && !heading) return false;
      copyAnchor(id === 'editor:copy-section-link' ? heading.slug : lineAnchor(start, end));
      return true;
    }
    if (
      id === 'editor:new-table-row-and-continue' ||
      id === 'editor:move-to-next-table-cell' ||
      id === 'editor:move-to-previous-table-cell'
    ) {
      const action = id.includes('previous')
        ? 'previous-cell'
        : id.includes('next')
          ? 'next-cell'
          : 'next-row';
      return runEditorKeyCommand(view, 'table-editor:' + action);
    }
    if (
      ['core:undo', 'core:redo', 'core:select-all'].includes(id) &&
      !target?.closest('.cm-content,.cm-scroller')
    )
      return false;
    if (id === 'editor:find' || id === 'editor:replace') {
      if (inPreview && id === 'editor:find') {
        setPanel('find');
        setFindIndex(0);
        requestAnimationFrame(() => pane.current?.querySelector('.ed-findbar input')?.focus());
        return true;
      }
      if (mode === 'preview') onMode('edit');
      closeSearchPanel(view);
      openSearchPanel(view);
      const input = view.dom.querySelector(
        '.cm-search input[name="' + (id === 'editor:find' ? 'search' : 'replace') + '"]',
      );
      input?.focus();
      input?.select();
      return true;
    }
    if (
      inPreview &&
      [
        'editor:clear-find',
        'editor:find-next',
        'editor:find-prev',
        'editor:toggle-regex',
        'editor:toggle-case-sensitive',
      ].includes(id)
    ) {
      if (id === 'editor:clear-find') {
        setPanel('');
        preview.current?.focus();
      } else if (id === 'editor:toggle-regex') setPreviewRegex(!previewRegex);
      else if (id === 'editor:toggle-case-sensitive') setPreviewCase(!previewCase);
      else {
        setPanel('find');
        setFindIndex((i) => i + (id === 'editor:find-next' ? 1 : -1));
      }
      return true;
    }
    if (id === 'editor:edit-with-ai') {
      if (!readonly) openAI();
      return true;
    }
    if (id === 'editor:trigger-nes') {
      if (!readonly) openAI(true);
      return true;
    }
    if (id === 'editor:accept-nes') return acceptSuggestion(view);
    if (id === 'editor:dismiss-nes') return dismissSuggestion(view);
    return (
      runEditorKeyCommand(view, id, {
        focusTitle: () => titleInput.current?.focus(),
        followLink,
        copy: (text) => navigator.clipboard.writeText(text).catch((e) => toast(e.message)),
        imageDialog: () => fileInput.current?.click(),
        linkDialog: openLinkDialog,
        bulletMarker: prefs.bulletListMarker || '-',
      }) ?? false
    );
  }

  function command(name, detail = {}) {
    if (!note && name !== 'newNote') return;
    if (prefs.vimMode && scrollVimPreview(preview.current, name)) {
      detail.handled = true;
      return;
    }
    if (typeof name === 'string' && name.includes(':')) {
      detail.handled = editorAction(name, detail);
      return;
    }
    switch (name) {
      case 'find':
        if (mode === 'preview') {
          setPanel('find');
          setFindIndex(0);
        } else if (viewRef.current) {
          openSearchPanel(viewRef.current);
          setPanel('');
        }
        break;
      case 'outline':
        if (readOnly) togglePanel('outline');
        else act('telescope', { source: 'toc' });
        break;
      case 'actions':
        togglePanel('actions');
        break;
      case 'insertDecision': {
        const view = viewRef.current;
        if (!view || readonly) return;
        const { doc, selection } = view.state;
        const pos = mode === 'preview' ? doc.length : doc.lineAt(selection.main.head).to;
        setPanel('');
        setDecisionDialog({ doc, from: detail.from ?? pos, to: detail.to ?? pos });
        break;
      }
      case 'backlinks':
        togglePanel('backlinks');
        break;
      case 'inspector':
        toggleInspector();
        break;
      case 'codeLanguage': {
        const v = viewRef.current;
        if (!v || readonly || !/^[a-zA-Z0-9_+#.-]+$/.test(detail.lang)) return;
        let open = null;
        for (let i = 1; i <= v.state.doc.lineAt(v.state.selection.main.head).number; i++) {
          const line = v.state.doc.line(i),
            m = line.text.match(/^(\s*(?:\x60{3,}|~{3,}))([^\s]*)/);
          if (!m) continue;
          if (!open) open = { line, m };
          else if (m[1].trim().startsWith(open.m[1].trim()) && !m[2]) open = null;
        }
        if (open) {
          const from = open.line.from + open.m[1].length;
          v.dispatch({ changes: { from, to: from + open.m[2].length, insert: detail.lang } });
        } else toast(tr('Place the cursor in a code block'));
        break;
      }
      case 'focus-title':
        titleInput.current?.focus();
        break;
      case 'focus-body':
        if (mode === 'preview') onMode('edit');
        requestAnimationFrame(() => viewRef.current?.focus());
        break;
      case 'link':
        if (!readonly) openLinkDialog();
        break;
      case 'insert-image':
        if (!readonly) fileInput.current?.click();
        break;
      case 'ai':
        openAI(false);
        break;
      case 'suggest':
        openAI(true);
        break;
      case 'extract-selection':
        extractSelectionToNote();
        break;
      case 'pasteTable':
        import('./delimited')
          .then(async ({ delimitedTable }) => {
            const text = delimitedTable(await fold.system('readClipboardText'));
            if (sessionKey !== (api.current.note?.sessionKey || api.current.note?.id)) return;
            if (text) writeSelection(text);
            else toast(tr('No CSV or TSV table on the clipboard'));
          })
          .catch((e) => toast(e.message));
        break;
      case 'paste-plain':
        pastePlainText();
        break;
      case 'go-to':
        goTo(detail.anchor);
        break;
      case 'get-selection': {
        const v = viewRef.current;
        if (v) {
          const s = v.state.selection.main;
          detail.reply?.(v.state.sliceDoc(s.from, s.to) || v.state.doc.lineAt(s.head).text);
        }
        break;
      }
      case 'apply-text':
        writeSelection(detail.text || '');
        break;
      case 'newNote':
        act('newNote');
        break;
      default:
        if (!readonly) {
          if (mode === 'preview') {
            onMode('edit');
            requestAnimationFrame(() =>
              applyFormatting(viewRef.current, name, { bulletMarker: prefs.bulletListMarker || '-' }),
            );
          } else applyFormatting(viewRef.current, name, { bulletMarker: prefs.bulletListMarker || '-' });
        }
    }
  }

  async function createLinkedNote(v, from, to, title) {
    const id = currentId;
    const original = v.state.doc;
    try {
      const created = await onAction('createLinked', { title, bookId: note.bookId });
      const target = typeof created === 'string' ? created : created?.id;
      if (!target || api.current.note?.id !== id || viewRef.current !== v) return;
      if (v.state.doc !== original) {
        toast('The note changed. Insert the new link again.');
        return;
      }
      const link = noteMarkdownLink({ title, id: target });
      v.dispatch({ changes: { from, to, insert: link }, selection: { anchor: from + link.length } });
      openNote(target);
    } catch (e) {
      toast(e.message);
    }
  }

  async function extractSelectionToNote() {
    const v = viewRef.current;
    if (!v || readonly) return;
    const sel = v.state.selection.main;
    if (sel.empty) {
      toast('Select some text first.');
      return;
    }
    const raw = v.state.sliceDoc(sel.from, sel.to);
    const lines = raw.split('\n');
    const firstNonEmpty = lines.findIndex((l) => l.trim());
    const headingLine = firstNonEmpty >= 0 ? lines[firstNonEmpty].trim() : '';
    const title =
      headingLine
        .replace(/^#{1,6}\s+/, '')
        .replace(/[*_`~[\]]/g, '')
        .trim()
        .slice(0, 80) || tr('Untitled');
    const body =
      firstNonEmpty >= 0 && /^#{1,6}\s+/.test(lines[firstNonEmpty].trim())
        ? lines
            .slice(firstNonEmpty + 1)
            .join('\n')
            .replace(/^\n+/, '')
        : raw;
    const id = currentId;
    const original = v.state.doc;
    try {
      const created = await onAction('createLinked', { title, body, bookId: note.bookId });
      const target = typeof created === 'string' ? created : created?.id;
      if (!target || api.current.note?.id !== id || viewRef.current !== v) return;
      if (v.state.doc !== original) {
        toast('The note changed. Insert the new link again.');
        return;
      }
      const link = noteMarkdownLink({ title, id: target });
      v.dispatch({
        changes: { from: sel.from, to: sel.to, insert: link },
        selection: { anchor: sel.from + link.length },
      });
      setSelectionTools(null);
      toast('Created note from selection');
    } catch (e) {
      toast(e.message);
    }
  }

  async function pastePlainText() {
    const v = viewRef.current;
    if (!v || readonly) return;
    try {
      const text = await fold.system('readClipboardText');
      if (typeof text === 'string' && text.length) {
        v.dispatch(v.state.replaceSelection(text), { userEvent: 'input.paste', scrollIntoView: true });
        v.focus();
      }
    } catch (e) {
      toast(e.message);
    }
  }

  async function copyImage(img) {
    if (!img?.src) return;
    try {
      await fold.system('copyImage', { src: img.src });
      setPanel('');
      toast('Image copied');
    } catch (e) {
      toast(e.message);
    }
  }

  async function saveImage(img) {
    if (!img?.src) return;
    try {
      const saved = await fold.file('saveImage', { src: img.src, alt: img.alt });
      setPanel('');
      if (saved) toast('Image saved');
    } catch (e) {
      toast(e.message);
    }
  }

  async function lookUpSelection() {
    setPanel('');
    try {
      await fold.system('lookUp');
    } catch {}
  }

  function speakText(text) {
    setPanel('');
    if (!text || typeof window.speechSynthesis === 'undefined') return;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  }

  function stopSpeaking() {
    setPanel('');
    if (typeof window.speechSynthesis !== 'undefined') window.speechSynthesis.cancel();
  }

  useEffect(() => {
    let ticket = 0,
      timer;
    const root = pane.current;
    if (!root) return;
    function reset() {
      clearTimeout(timer);
      ticket++;
      peekLink.current = null;
      setPeek(null);
    }
    function show(anchor) {
      if (!anchor || anchor === peekLink.current) return;
      reset();
      const link = parseNoteLink(anchor.getAttribute('href'));
      if (!link) return;
      peekLink.current = anchor;
      const seq = ticket;
      timer = setTimeout(async () => {
        try {
          const n = await fold.command('note.get', { id: link.id });
          if (ticket !== seq || n.trashed || !anchor.isConnected) return;
          const rect = anchor.getBoundingClientRect(),
            base = root.getBoundingClientRect();
          const start = Number(link.anchor?.match(/^L(\d+)/)?.[1] || 1) - 1;
          const body = n.body
            .split(/\r?\n/)
            .slice(start)
            .join('\n')
            .trim()
            .split(/\n\s*\n/);
          const text = (body[0]?.startsWith('#') ? body[1] || body[0] : body[0]) || '';
          setPeek({
            title: n.title,
            text: text.slice(0, 1200),
            left: Math.max(4, Math.min(rect.left - base.left, base.width - 346)),
            top: Math.max(0, Math.min(rect.bottom - base.top + 6, base.height - 220)),
          });
        } catch {}
      }, 180);
    }
    const selector = '.ed-preview a[href^="t-note://note/"]';
    const move = (e) => {
      const a = e.target.closest(selector);
      if (a) show(a);
      else if (peekLink.current) reset();
    };
    const key = (e) => {
      if (e.key === 'Alt') show(root.querySelector(selector + ':hover'));
    };
    root.addEventListener('pointerover', move);
    root.addEventListener('pointerleave', reset);
    root.addEventListener('scroll', reset, true);
    window.addEventListener('keydown', key);
    return () => {
      reset();
      root.removeEventListener('pointerover', move);
      root.removeEventListener('pointerleave', reset);
      root.removeEventListener('scroll', reset, true);
      window.removeEventListener('keydown', key);
    };
  }, [sessionKey, mode]);
  function followLink(href, linkText = '') {
    const link = parseNoteLink(href);
    if (link) {
      if (link.id === currentId) {
        goTo(link.anchor);
      } else if (!notes.some((n) => n.id === link.id && !n.trashed) && !readonly) {
        onAction('createBrokenLink', {
          oldId: link.id,
          title: (linkText || '').trim() || tr('Untitled'),
          bookId: note.bookId,
          sourceId: currentId,
        });
      } else {
        openNote(link.id, link.anchor);
      }
    } else if (href.startsWith('#')) {
      const anchor = decoded(href.slice(1));
      if (getOutline().some((h) => h.slug === anchor) || /^L\d+(?:-L?\d+)?$/i.test(anchor)) goTo(anchor);
      else preview.current?.querySelector('#' + CSS.escape(anchor))?.scrollIntoView({ block: 'center' });
    } else if (/^(https?:|mailto:)/i.test(href)) window.open(href, '_blank', 'noopener');
  }

  function showContext(e) {
    const gutter = e.target.closest('.cm-gutterElement');
    const h = e.target.closest('.ed-preview :is(h1,h2,h3,h4,h5,h6)');
    const img = e.target.closest('.ed-preview img, .ed-inline-img-wrap img');
    const anchorEl = e.target.closest('.ed-preview a');
    const bookBtn = e.target.closest('[data-book-pill]');
    const inEditor = Boolean(e.target.closest('.ed-cm'));
    const inPreview = Boolean(e.target.closest('.ed-preview-scroll'));
    const v = viewRef.current;
    const editorSelText =
      inEditor && v && !v.state.selection.main.empty
        ? v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to)
        : '';
    const previewSelection = inPreview ? window.getSelection() : null;
    const previewSelText = previewSelection?.toString() || '';
    const hasEditorContext = inEditor && (!readonly || Boolean(editorSelText.trim()));
    const hasPreviewSel = Boolean(previewSelText.trim());
    if (!gutter && !h && !img && !anchorEl && !bookBtn && !hasEditorContext && !hasPreviewSel) return;
    const rect = pane.current.getBoundingClientRect();
    const left = Math.max(5, Math.min(e.clientX - rect.left, rect.width - 240));
    const top = Math.max(4, Math.min(e.clientY - rect.top, rect.height - 220));
    const position = { left, top };
    if (!note.isDraft && !note.trashed) {
      if (editorSelText.trim() && !gutter) {
        const { doc, selection } = v.state;
        const { from, to } = selection.main;
        position.reference = {
          id: currentId,
          selection: editorSelText,
          anchor: lineAnchor(doc.lineAt(from).number, doc.lineAt(to - 1).number),
        };
      } else if (hasPreviewSel) {
        const selected = previewSelectionReference(previewSelection, previewBodyRef.current, e.target);
        if (selected) position.reference = { id: currentId, ...selected };
      }
    }
    if (bookBtn && bookBtn.dataset.bookPill) {
      e.preventDefault();
      setContext({ left, top, type: 'book', bookId: bookBtn.dataset.bookPill });
      setPanel('context');
      return;
    }
    if (img) {
      e.preventDefault();
      setContext({
        ...position,
        type: 'img',
        img: {
          src: img.dataset.originalSrc || img.currentSrc || img.src,
          original: img.dataset.originalSrc,
          naturalWidth: img.naturalWidth,
          alt: img.alt,
        },
      });
      setPanel('context');
      return;
    }
    if (anchorEl) {
      e.preventDefault();
      const href = anchorEl.getAttribute('href') || '';
      const parsedLink = parseNoteLink(href);
      const isBroken = Boolean(parsedLink && !notes.some((n) => n.id === parsedLink.id && !n.trashed));
      setContext({
        ...position,
        type: 'link',
        href,
        linkText: anchorEl.textContent?.trim() || '',
        brokenId: isBroken ? parsedLink.id : null,
      });
      setPanel('context');
      return;
    }
    if (gutter || h) {
      const line = gutter ? Number(gutter.textContent) : null;
      if (gutter && (!v || !Number.isFinite(line) || line < 1 || line > v.state.doc.lines)) return;
      const outline = getOutline();
      const activeHeading = h
        ? outline.find((x) => x.slug === h.id)
        : outline.filter((x) => !x.task && x.line <= line).at(-1);
      let anchor = h ? h.id : 'L' + line;
      if (gutter && !v.state.selection.main.empty) {
        const { from, to } = v.state.selection.main;
        const first = v.state.doc.lineAt(from).number;
        const last = v.state.doc.lineAt(Math.max(from, to - 1)).number;
        if (first <= line && line <= last) anchor = lineAnchor(first, last);
      }
      e.preventDefault();
      setContext({ ...position, type: 'anchor', anchor, slug: activeHeading?.slug });
      setPanel('context');
      return;
    }
    e.preventDefault();
    setContext({
      ...position,
      type: inEditor ? 'editor' : 'preview',
      selection: inEditor ? editorSelText : previewSelText,
      speaking: typeof window.speechSynthesis !== 'undefined' && window.speechSynthesis.speaking,
    });
    setPanel('context');
  }

  async function copyAnchor(anchor) {
    const uri = 't-note://note/' + encodeURIComponent(currentId) + '#' + encodeURIComponent(anchor);
    try {
      await navigator.clipboard.writeText(uri);
      toast('Note link copied');
    } catch (e) {
      toast(e.message);
    }
    setPanel('');
  }

  function resizeImage(item, preset) {
    if (!item?.original || !note || readonly) return;
    const widthMap = { auto: 'auto', small: '30%', half: '50%', full: '100%' };
    const width = widthMap[preset] ?? preset;
    const v = viewRef.current;
    const body = v ? v.state.doc.toString() : note.body || '';
    const expr = /!\[((?:\\.|[^\]\n])*)\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+[^)]*)?\)/g;
    let match;
    while ((match = expr.exec(body))) {
      if (match[2] !== item.original && match[3] !== item.original) continue;
      if (match[1] !== item.alt) continue;
      const revised = updateImageSizeInAlt(match[1], { width });
      const replacement = '![' + revised + match[0].slice(2 + match[1].length);
      if (v) {
        v.dispatch({
          changes: { from: match.index, to: expr.lastIndex, insert: replacement },
        });
      } else {
        onEdit({ body: body.slice(0, match.index) + replacement + body.slice(expr.lastIndex) });
      }
      break;
    }
    setPanel('');
  }

  function offerPastedLink(item) {
    const token = ++pasteTitleSeq.current;
    setPasted({ ...item, loadingTitle: true, fetchedTitle: '' });
    setPanel('paste');
    fold
      .service('url:title', { url: item.url })
      .then((res) => {
        if (pasteTitleSeq.current !== token) return;
        setPasted((prev) =>
          prev && prev.id === item.id && prev.url === item.url
            ? { ...prev, loadingTitle: false, fetchedTitle: res?.title || '' }
            : prev,
        );
      })
      .catch(() => {
        if (pasteTitleSeq.current !== token) return;
        setPasted((prev) =>
          prev && prev.id === item.id && prev.url === item.url ? { ...prev, loadingTitle: false } : prev,
        );
      });
  }

  async function formatPasted(item, asSnippet) {
    setPanel('');
    if (!item || item.id !== currentId) return;
    let replacement;
    try {
      if (asSnippet) {
        toast('Loading GitHub snippet…');
        const result = await fold.service('github:snippet', { url: item.url });
        replacement = result.markdown;
        setMessage('');
      } else {
        let title = item.fetchedTitle || '';
        if (!title && item.loadingTitle) {
          try {
            const res = await fold.service('url:title', { url: item.url });
            title = res?.title || '';
          } catch {}
        }
        if (!title) {
          const url = new URL(item.url);
          title =
            url.pathname === '/'
              ? url.hostname
              : decoded(url.pathname.split('/').filter(Boolean).at(-1) || url.hostname);
        }
        replacement =
          '[' +
          title.replace(/([\[\]])/g, '\\$1') +
          '](' +
          item.url.replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29')) +
          ')';
      }
      const v = viewRef.current;
      if (!v || api.current.note?.id !== item.id || v.state.sliceDoc(item.from, item.to) !== item.url) {
        toast('The pasted link has changed.');
        return;
      }
      v.dispatch({
        changes: { from: item.from, to: item.to, insert: replacement },
        selection: { anchor: item.from + replacement.length },
      });
      v.focus();
    } catch (e) {
      toast(e.message || String(e));
    }
  }

  const lastApi = api.current;
  api.current = {
    ...lastApi,
    note,
    notes,
    books,
    tags,
    prefs,
    assetUrl,
    onEdit: (patch, update) => {
      if (Object.hasOwn(patch, 'body')) {
        lastEmittedBodyRef.current = { key: sessionKey, body: patch.body };
      }
      onEdit(patch, update);
    },
    onAction,
    openMedia: setMedia,
    openProjectFile,
    vimMessage: toast,
    selectionChanged,
    insertFiles,
    createLinkedNote,
    followLink,
    offerPastedLink,
    command,
    mode,
    dark,
    readonly,
    vimMod,
  };

  useEffect(() => {
    const matcher = matchMedia('(prefers-color-scheme:dark)');
    const listener = (e) => setSystemDark(e.matches);
    matcher.addEventListener('change', listener);
    return () => matcher.removeEventListener('change', listener);
  }, []);

  useEffect(() => {
    if (message) {
      const t = setTimeout(() => setMessage(''), 4000);
      return () => clearTimeout(t);
    }
  }, [message]);

  useEffect(() => onEditorEvent((cmd, detail) => api.current.command(cmd, detail)), []);

  useEffect(() => {
    const listener = (e) => {
      if (e.isComposing || !api.current.note || e.defaultPrevented) return;
      if (e.key === 'Escape') {
        setPanel('');
        setMedia(null);
        setAI(null);
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  useEffect(() => {
    if (!inspectorOpen) return;
    const v = viewRef.current;
    if (v && mode !== 'preview') {
      const lineNum = v.state.doc.lineAt(v.state.selection.main.head).number;
      setActiveLine((prev) => (prev === lineNum ? prev : lineNum));
    }
    if (mode === 'edit') return;
    const p = preview.current;
    if (!p) return;
    let raf = 0;
    const updateFromPreview = () => {
      raf = 0;
      const line = Math.max(1, Math.floor(getPreviewTopLine(p)));
      setActiveLine((prev) => (prev === line ? prev : line));
    };
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(updateFromPreview);
    };
    p.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      p.removeEventListener('scroll', onScroll);
    };
  }, [inspectorOpen, mode, sessionKey]);

  useEffect(() => {
    if (!panel) return;
    const outside = (e) => {
      if (!e.target.closest('.ed-menu,.ed-menu-trigger,.ed-findbar')) setPanel('');
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [panel]);

  const bodyLoaded = typeof note?.body === 'string';
  useContentReveal(surfaces, sessionKey, bodyLoaded);
  useLayoutEffect(() => {
    setPanel('');
    setAI(null);
    setMedia(null);
    setSelectionTools(null);
    setLinkTool(null);
    setImageTool(null);
    editTable(null);
    setDecisionDialog(null);
    editImage(null);
    setTableTool(null);
    setMessage('');
    if (!note || !bodyLoaded || !host.current) return;
    const key = sessionKey + (readonly ? ':readonly' : '');
    const saved = savedEditors.get(key);
    savedEditors.delete(key);
    const stored = positions()[note.id];
    const body = note.body;
    const reused = saved?.state?.doc.toString() === body;
    const state = reused
      ? saved.state
      : EditorState.create({
          doc: body,
          extensions: [
            createExtensions(api),
            EditorState.readOnly.of(readonly),
            EditorView.editable.of(!readonly),
          ],
        });
    const warm = reused && saved?.view;
    if (!warm) saved?.view?.destroy();
    const v = warm || new EditorView({ state, parent: host.current });
    if (warm) {
      host.current.appendChild(v.dom);
      v.requestMeasure();
    }
    viewRef.current = v;
    if (reused) {
      initialLangViewRef.current = null;
      initialDisplayViewRef.current = null;
      v.dispatch({ effects: hostCompartment.reconfigure(hostFacet.of(api)) });
    } else {
      initialLangViewRef.current = v;
      initialDisplayViewRef.current = v;
      if (saved || stored) {
        const p = Math.min(saved?.state.selection.main.head ?? stored.head, body.length);
        v.dispatch({ selection: { anchor: p } });
      }
    }
    let timer;
    const persist = () => remember(api.current.note?.id, v, preview.current, api.current.mode);
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(persist, 350);
    };
    const reading = preview.current;
    const events = ['scroll', 'keyup', 'pointerup'];
    for (const event of events) {
      v.scrollDOM.addEventListener(event, schedule, true);
      reading?.addEventListener(event, schedule, true);
    }
    window.addEventListener('pagehide', persist);
    const frame = requestAnimationFrame(() => {
      if (saved || stored) v.scrollDOM.scrollTop = saved?.scroll ?? stored.scroll;
      if (preview.current) preview.current.scrollTop = saved?.preview ?? stored?.preview ?? 0;
    });
    return () => {
      clearTimeout(timer);
      for (const event of events) {
        v.scrollDOM.removeEventListener(event, schedule, true);
        reading?.removeEventListener(event, schedule, true);
      }
      window.removeEventListener('pagehide', persist);
      remember(note.id, v, reading, mode);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(selectionTick.current);
      // Finish composition against the owning note even if selection switched
      // before the deferred compositionend handler ran.
      if (api.current.dirtyDuringComposition && note.id !== '__draft__' && !readonly) {
        api.current.dirtyDuringComposition = false;
        const current = api.current.note;
        if (current?.id === note.id) api.current.onEdit({ body: v.state.doc.toString() });
        else onAction('finishComposition', { id: note.id, body: v.state.doc.toString() });
      }
      cachedVimMod?.closeTransientVimPanel?.(v);
      const park = !api.current.prefs.vimMode && !v.composing && v.state.doc.length < 200000;
      const scroll = v.scrollDOM.scrollTop;
      if (park) {
        v.dispatch({ effects: hostCompartment.reconfigure(hostFacet.of({ current: null })) });
        v.dom.remove();
      }
      savedEditors.delete(key);
      savedEditors.set(key, {
        view: park ? v : null,
        noteId: note.id,
        state: v.state,
        scroll,
        preview: preview.current?.scrollTop || 0,
      });
      let bytes = 0,
        warmCount = 0;
      for (const [id, entry] of [...savedEditors].reverse()) {
        bytes += entry.state.doc.length * 2;
        if (entry.view && (++warmCount > 3 || bytes > 8000000)) {
          entry.view.destroy();
          entry.view = null;
        }
        if (bytes > 8000000 || (savedEditors.size > 24 && id === savedEditors.keys().next().value))
          savedEditors.delete(id);
      }
      viewRef.current = null;
      if (!park) v.destroy();
    };
  }, [sessionKey, readonly, bodyLoaded]);

  useEffect(() => {
    if (!savedEditors.size || !notes.length) return;
    const liveIds = new Set(notes.map((n) => n.id));
    if (currentId) liveIds.add(currentId);
    for (const [k, entry] of savedEditors.entries()) {
      if (entry.noteId && !liveIds.has(entry.noteId)) {
        entry.view?.destroy();
        savedEditors.delete(k);
      }
    }
  }, [notes.length]);

  useLayoutEffect(() => {
    const v = viewRef.current;
    if (!v || typeof note?.body !== 'string') return;
    if (lastEmittedBodyRef.current?.key === sessionKey && lastEmittedBodyRef.current.body === note.body) {
      return;
    }
    if (v.composing) {
      api.current.pendingExternalBody = note.body;
      return;
    }
    api.current.pendingExternalBody = null;
    applyExternalBody(v, api.current, note.body);
  }, [sessionKey, note?.body]);

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (initialLangViewRef.current === view) {
      initialLangViewRef.current = null;
      return;
    }
    const field = view.dom.querySelector('.cm-search')?.contains(document.activeElement)
      ? document.activeElement.name
      : null;
    const wasOpen = !!view.dom.querySelector('.cm-search') && view.state.phrase('Find') !== tr('Find');
    if (wasOpen) closeSearchPanel(view);
    view.dispatch({ effects: languageSettings.reconfigure(languageExtensions(readonly)) });
    if (wasOpen) {
      openSearchPanel(view);
      if (field) view.dom.querySelector('.cm-search [name="' + CSS.escape(field) + '"]')?.focus();
    }
  }, [sessionKey, readonly, locale]);

  useLayoutEffect(() => {
    const v = viewRef.current;
    if (!v) return;
    if (initialDisplayViewRef.current === v) {
      initialDisplayViewRef.current = null;
      return;
    }
    v.dispatch({ effects: displaySettings.reconfigure(displayExtensions(prefs, api, vimMod)) });
  }, [
    sessionKey,
    dark,
    vimMod,
    prefs.livePreview,
    prefs.wrapLines,
    prefs.unwrapAtCursor,
    prefs.showLineNumbers,
    prefs.editorTabSize,
    prefs.scrollPastEnd,
    prefs.inlineImageWidgets,
    prefs.showInvisibleChars,
    prefs.highlightTrailingWhitespace,
    prefs.spellcheck,
    prefs.vimMode,
    prefs.vimRelativeLineNumbers,
    prefs.vimMappings,
    prefs.vimUseSystemClipboard,
  ]);

  useEffect(() => {
    clearTimeout(idleNesTimer.current);
    if (!prefs.nesTriggerOnIdle || readonly || mode === 'preview' || !note?.body) return;
    idleNesTimer.current = setTimeout(() => {
      const v = viewRef.current;
      if (!v || !v.hasFocus) return;
      const sel = v.state.selection.main;
      if (!sel.empty) return;
      const line = v.state.doc.lineAt(sel.head);
      if (sel.head !== line.to || !line.text.trim()) return;
      openAI(true, true);
    }, 1500);
    return () => clearTimeout(idleNesTimer.current);
  }, [note?.body, currentId, readonly, mode, prefs.nesTriggerOnIdle]);

  useLayoutEffect(() => {
    const v = viewRef.current,
      p = preview.current;
    if (!v || !p) return;
    const last = lastView.current;
    if (last?.key === sessionKey && last.mode !== mode) {
      const line = last.mode === 'preview' ? last.line : getEditorTopLine(v);
      const frame = requestAnimationFrame(() => {
        if (mode !== 'edit') scrollPreviewToLine(p, line);
        if (mode !== 'preview') scrollEditorToLine(v, line);
      });
      lastView.current = { key: sessionKey, mode, line };
      return () => cancelAnimationFrame(frame);
    }
    lastView.current = { key: sessionKey, mode, line: 1 };
  }, [sessionKey, bodyLoaded, mode]);
  useEffect(() => {
    const p = preview.current;
    if (mode !== 'preview' || !p) return;
    const update = () => {
      if (lastView.current) lastView.current.line = getPreviewTopLine(p);
    };
    p.addEventListener('scroll', update);
    return () => p.removeEventListener('scroll', update);
  }, [sessionKey, mode, bodyLoaded]);
  useEffect(() => {
    viewRef.current?.requestMeasure();
    setSelectionTools(null);
    setLinkTool(null);
    setImageTool(null);
    setTableTool(null);
  }, [mode, focusMode]);

  useLayoutEffect(() => {
    if (mode === 'edit' || !previewBodyRef.current) return;
    morphPreviewBody(previewBodyRef.current, parsed.html);
    hydrateCachedDiagrams(previewBodyRef.current, dark);
    invalidatePreviewAnchors(preview.current);
    if (!parsed.pending && pendingScroll.current?.sessionKey === sessionKey) {
      const { anchor } = pendingScroll.current;
      pendingScroll.current = null;
      goTo(anchor);
    }
  }, [sessionKey, parsed.html, mode, dark, parsed.pending]);

  useAgentHighlight(
    agentEdit,
    viewRef,
    previewBodyRef,
    parsed.html,
    mode !== 'edit' && !parsed.pending && previewBody === note?.body,
    sessionKey,
  );

  useLayoutEffect(() => {
    if (!parsed.decisions.length || !previewBodyRef.current) return;
    for (const fieldset of previewBodyRef.current.querySelectorAll('.ed-decision fieldset'))
      fieldset.disabled = decisionDisabled;
  }, [sessionKey, parsed.decisions, parsed.html, mode, decisionDisabled]);

  useEffect(() => {
    if (mode === 'edit' || !preview.current) return;
    const pendingDiagrams = hydrateCachedDiagrams(preview.current, dark);
    if (!pendingDiagrams) return;
    let stopped = false;
    const delay = mode === 'split' ? 200 : 0;
    const timer = setTimeout(() => {
      if (!stopped && preview.current) {
        void renderDiagrams(preview.current, dark, () => stopped).then((rendered) => {
          if (rendered && !stopped) invalidatePreviewAnchors(preview.current);
        });
      }
    }, delay);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [parsed.html, mode, dark]);

  useEffect(() => {
    const ranges = collectPreviewHighlights(
      preview.current,
      panel === 'find' ? findQuery : '',
      previewRegex,
      previewCase,
    );
    findRangesRef.current = ranges;
    setFindCount(ranges.length);
    setFindRevision((n) => n + 1);
    return () => {
      findRangesRef.current = [];
      CSS.highlights?.delete('t-note-found');
      CSS.highlights?.delete('t-note-selected');
    };
  }, [findQuery, panel, parsed.html, previewRegex, previewCase]);

  useEffect(() => {
    if (panel !== 'find' || !findQuery) return;
    const current = selectPreviewHighlight(findRangesRef.current, findIndex);
    current?.startContainer?.parentElement?.scrollIntoView({ block: 'nearest' });
  }, [findIndex, findRevision, panel, findQuery]);

  useEffect(() => {
    if (mode !== 'split' || !bodyLoaded || !viewRef.current || !preview.current) return;
    const view = viewRef.current;
    const s = view.scrollDOM;
    const p = preview.current;
    let selectedPane = 'source';
    let sourceFrame = 0;
    let previewFrame = 0;
    const sourceIntent = () => {
      selectedPane = 'source';
    };
    const previewIntent = () => {
      selectedPane = 'preview';
    };
    // Only the pane receiving user input drives the other. The follower's
    // synthetic scroll events can never become the next source of motion.
    const onSourceScroll = () => {
      if (selectedPane !== 'source' || sourceFrame) return;
      sourceFrame = requestAnimationFrame(() => {
        sourceFrame = 0;
        if (selectedPane !== 'source') return;
        const line = getEditorTopLine(view);
        if (line != null) scrollPreviewToLine(p, line);
      });
    };
    const onPreviewScroll = () => {
      if (selectedPane !== 'preview' || previewFrame) return;
      previewFrame = requestAnimationFrame(() => {
        previewFrame = 0;
        if (selectedPane !== 'preview') return;
        const line = getPreviewTopLine(p);
        if (line != null) scrollEditorToLine(view, line);
      });
    };
    const reflow = () => {
      invalidatePreviewAnchors(p);
      if (selectedPane === 'source') onSourceScroll();
    };
    const onPreviewMediaLoad = (e) => {
      if (e.target?.tagName === 'IMG') reflow();
    };
    const bodyObserver =
      typeof ResizeObserver === 'function' && previewBodyRef.current ? new ResizeObserver(reflow) : null;
    if (bodyObserver && previewBodyRef.current) bodyObserver.observe(previewBodyRef.current);
    s.addEventListener('pointerdown', sourceIntent, { passive: true });
    s.addEventListener('focusin', sourceIntent);
    s.addEventListener('keydown', sourceIntent, { passive: true });
    s.addEventListener('wheel', sourceIntent, { passive: true });
    p.addEventListener('pointerdown', previewIntent, { passive: true });
    p.addEventListener('keydown', previewIntent);
    p.addEventListener('wheel', previewIntent, { passive: true });
    p.addEventListener('load', onPreviewMediaLoad, true);
    s.addEventListener('scroll', onSourceScroll, { passive: true });
    p.addEventListener('scroll', onPreviewScroll, { passive: true });
    return () => {
      cancelAnimationFrame(sourceFrame);
      cancelAnimationFrame(previewFrame);
      bodyObserver?.disconnect();
      s.removeEventListener('pointerdown', sourceIntent);
      s.removeEventListener('focusin', sourceIntent);
      s.removeEventListener('keydown', sourceIntent);
      s.removeEventListener('wheel', sourceIntent);
      p.removeEventListener('pointerdown', previewIntent);
      p.removeEventListener('keydown', previewIntent);
      p.removeEventListener('wheel', previewIntent);
      p.removeEventListener('load', onPreviewMediaLoad, true);
      s.removeEventListener('scroll', onSourceScroll);
      p.removeEventListener('scroll', onPreviewScroll);
    };
  }, [sessionKey, mode, bodyLoaded, readonly]);

  const handlePreview = async (e) => {
    const target = e.target;
    const file = target.closest('.ed-fence [data-project-file]');
    if (file) return openProjectFile(file.dataset.projectFile, Number(file.dataset.projectLine));
    const reopen = target.closest('.ed-decision [data-reopen]');
    if (reopen) return saveDecision(reopen.form, true);
    const task = target.closest('[data-task-line]');
    if (task) {
      if (readonly || parsed.pending || previewBody !== note.body) {
        e.preventDefault();
        return;
      }
      const i = Number(task.dataset.taskLine);
      const taskRe = /^(\s*(?:[-+*]|\d+[.)])\s+\[)[ xX](\])/;
      const v = viewRef.current;
      if (v) {
        if (!Number.isInteger(i) || i < 0 || i >= v.state.doc.lines) return;
        const line = v.state.doc.line(i + 1);
        if (!taskRe.test(line.text)) return;
        const nextLine = line.text.replace(taskRe, (_, a, b) => a + (task.checked ? 'x' : ' ') + b);
        if (nextLine !== line.text) {
          v.dispatch({ changes: { from: line.from, to: line.to, insert: nextLine } });
        }
        return;
      }
      const lines = (note.body || '').split('\n');
      if (!Number.isInteger(i) || i < 0 || i >= lines.length || !taskRe.test(lines[i])) return;
      lines[i] = lines[i].replace(taskRe, (_, a, b) => a + (task.checked ? 'x' : ' ') + b);
      onEdit({ body: lines.join('\n') });
      return;
    }
    const foldButton = target.closest('[data-code-fold]');
    if (foldButton) {
      const collapsed = foldButton.closest('.ed-fence').classList.toggle('collapsed');
      foldButton.textContent = collapsed ? '›' : '⌄';
      foldButton.setAttribute('aria-expanded', String(!collapsed));
      invalidatePreviewAnchors(preview.current);
      return;
    }
    const copyButton = target.closest('[data-copy-code]');
    if (copyButton) {
      e.preventDefault();
      e.stopPropagation();
      const text = copyButton.closest('.ed-fence, .ed-inline-code').querySelector('code').textContent;
      try {
        await fold.copyText(text);
        if (copyButton.hasAttribute('data-inline-copy')) {
          copyButton.dataset.copied = 'true';
          clearTimeout(copyButton.feedbackTimer);
          copyButton.feedbackTimer = setTimeout(() => {
            if (copyButton.isConnected) delete copyButton.dataset.copied;
          }, 1200);
        } else {
          copyButton.textContent = '✓';
          clearTimeout(copyButton.feedbackTimer);
          copyButton.feedbackTimer = setTimeout(() => {
            if (copyButton.isConnected) copyButton.textContent = tr('Copy');
          }, 1200);
        }
      } catch (err) {
        toast(err.message);
      }
      return;
    }
    if (target.closest('[data-expand-diagram]')) {
      const svg = target.closest('.ed-diagram').querySelector('svg');
      if (svg) setMedia({ svg: svg.outerHTML });
      return;
    }
    const a = target.closest('a');
    if (!a) return;
    e.preventDefault();
    const internal = parseNoteLink(a.getAttribute('href') || '');
    if (internal && (e.metaKey || e.ctrlKey)) {
      act('openInTab', { id: internal.id, anchor: internal.anchor });
      return;
    }
    followLink(a.getAttribute('href') || '', a.textContent || '');
  };

  async function addTag(t) {
    if (t) {
      const ids = (note.tagIds || []).includes(t.id)
        ? note.tagIds.filter((id) => id !== t.id)
        : [...(note.tagIds || []), t.id];
      onEdit({ tagIds: ids });
      setTagInput('');
    } else if (tagInput.trim()) {
      const name = tagInput.trim();
      setTagInput('');
      act('newTag', name);
    }
  }

  useEffect(() => {
    const v = viewRef.current,
      bar = chapter.current,
      p = preview.current;
    if (!v || !bar || !p) return;
    let frame;
    const refresh = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const target = mode === 'preview' ? p : v.scrollDOM;
        const pct = Math.round(
          (target.scrollTop * 100) / Math.max(1, target.scrollHeight - target.clientHeight),
        );
        const line = Math.max(1, Math.floor(mode === 'preview' ? getPreviewTopLine(p) : getEditorTopLine(v)));
        let heading = '';
        for (let i = Math.min(v.state.doc.lines, line); i >= 1; i--) {
          const m = v.state.doc.line(i).text.match(/^#{1,6}\s+(.*)$/);
          if (m) {
            heading = m[1];
            break;
          }
        }
        bar.textContent = (heading || note.title || tr('Untitled')) + ' · ' + pct + '%';
        bar.style.setProperty('--read', pct + '%');
      });
    };
    refresh();
    v.scrollDOM.addEventListener('scroll', refresh);
    p.addEventListener('scroll', refresh);
    return () => {
      cancelAnimationFrame(frame);
      v.scrollDOM.removeEventListener('scroll', refresh);
      p.removeEventListener('scroll', refresh);
    };
  }, [sessionKey, prefs.chapterBar, bodyLoaded, mode, parsed.html]);
  const themeName = theme === 'kanagawa' ? 'kanagawa' : dark ? 'dark' : 'light';
  const fontSize = (value, fallback) => Math.min(36, Math.max(9, Number(value) || fallback)) + 'px';
  const attrs = {
    'data-editor-theme': themeName,
    'data-mode': mode,
    'data-focus-text': prefs.paragraphFocus || undefined,
    'data-smooth-cursor': prefs.smoothCursor || undefined,
    'data-code-wrap': prefs.wrapCode || undefined,
    'data-code-lines': prefs.hideCodeNumbers ? 'off' : undefined,
    'data-live': prefs.livePreview || undefined,
    'data-readable': prefs.readableLineLength === true ? 'true' : undefined,
    style: {
      '--ed-font-size': fontSize(prefs.editorFontSize, 13),
      '--ed-preview-size': fontSize(prefs.previewFontSize, 15),
      '--ed-line-height': String(Math.min(2.4, Math.max(1.2, Number(prefs.editorLineHeight) || 1.5))),
    },
  };

  if (!note) {
    return (
      <section
        className={'fold-editor empty' + (focusMode ? ' ed-focus-mode' : '')}
        {...attrs}
        aria-label={tr('Note editor')}
      >
        {focusMode && (
          <div className="ed-top ed-empty-top drag">
            <Button label={tr('Exit distraction free mode')} onClick={() => onFocusMode(false)}>
              <Minimize2 />
            </Button>
          </div>
        )}
        {!loading && (
          <div className="ed-empty">
            <FileText size={30} strokeWidth={1.25} />
            <strong>{tr('No note selected')}</strong>
            <button type="button" onClick={() => act('newNote')}>
              {tr('Create a note')} <kbd>⌘ N</kbd>
            </button>
          </div>
        )}
      </section>
    );
  }

  return (
    <section
      className={'fold-editor' + (focusMode ? ' ed-focus-mode' : '')}
      {...attrs}
      ref={pane}
      aria-label={tr('Note editor')}
      onContextMenu={showContext}
    >
      {peek && (
        <div
          className="link-peek"
          style={{ position: 'absolute', left: peek.left, top: peek.top, right: 'auto' }}
        >
          <strong>{peek.title}</strong>
          <p>{peek.text}</p>
        </div>
      )}
      <EditorHeader
        prefs={prefs}
        note={note}
        books={books}
        book={book}
        statusId={statusId}
        statusName={statusName}
        StatusIcon={StatusIcon}
        chosenTags={chosenTags}
        matchingTags={matchingTags}
        tagInput={tagInput}
        setTagInput={setTagInput}
        addTag={addTag}
        panel={panel}
        setPanel={setPanel}
        togglePanel={togglePanel}
        mode={mode}
        onMode={onMode}
        focusMode={focusMode}
        onFocusMode={onFocusMode}
        readonly={readonly}
        titleInput={titleInput}
        chipKeys={chipKeys}
        onEdit={onEdit}
        act={act}
        command={command}
        canBack={canBack}
        canForward={canForward}
        inspectorOpen={inspectorOpen}
        onToggleInspector={toggleInspector}
        onToggleLive={() => onPrefs({ livePreview: !prefs.livePreview })}
      />
      <EditorMenus
        note={note}
        readonly={readonly}
        prefs={prefs}
        panel={panel}
        setPanel={setPanel}
        outlineInput={outlineInput}
        setOutlineInput={setOutlineInput}
        outline={parsed.outline}
        backlinks={backlinks}
        pasted={pasted}
        context={context}
        findQuery={findQuery}
        setFindQuery={setFindQuery}
        findIndex={findIndex}
        setFindIndex={setFindIndex}
        findCount={findCount}
        previewCase={previewCase}
        setPreviewCase={setPreviewCase}
        previewRegex={previewRegex}
        setPreviewRegex={setPreviewRegex}
        linkForm={linkForm}
        setLinkForm={setLinkForm}
        insertURL={insertURL}
        goTo={goTo}
        openNote={openNote}
        formatPasted={formatPasted}
        act={act}
        command={command}
        setMedia={setMedia}
        resizeImage={resizeImage}
        copyAnchor={copyAnchor}
        copyImage={copyImage}
        saveImage={saveImage}
        followLink={followLink}
        copyText={async (text) => {
          setPanel('');
          await fold.copyText(text);
          toast('Copied');
        }}
        extractSelection={extractSelectionToNote}
        pastePlainText={pastePlainText}
        lookUpSelection={lookUpSelection}
        speakText={speakText}
        stopSpeaking={stopSpeaking}
        createBrokenLink={(oldId, title) => {
          setPanel('');
          onAction('createBrokenLink', { oldId, title, bookId: note.bookId, sourceId: currentId });
        }}
      />
      {prefs.chapterBar && (
        <button ref={chapter} className="chapter-progress" onClick={() => command('outline')} />
      )}
      <div className={'ed-body mode-' + mode}>
        <div className="ed-panes" ref={surfaces}>
          <div className="ed-source-pane" hidden={mode === 'preview'} inert={mode === 'preview'}>
            {!bodyLoaded && <div className="note-loading">{note.excerpt || tr('Loading…')}</div>}
            <div className="ed-cm" ref={host} />
          </div>
          <div
            className="ed-preview-scroll"
            tabIndex={0}
            ref={preview}
            hidden={mode === 'edit'}
            inert={mode === 'edit'}
            aria-label={tr('Markdown preview')}
            onClick={handlePreview}
            onSubmit={(event) => {
              event.preventDefault();
              if (event.target.matches('.ed-decision')) saveDecision(event.target);
            }}
            onCopy={(e) => {
              const sel = window.getSelection();
              if (!sel || sel.isCollapsed || !sel.rangeCount) return;
              const container = document.createElement('div');
              for (let i = 0; i < sel.rangeCount; i++) {
                container.appendChild(sel.getRangeAt(i).cloneContents());
              }
              if (container.innerHTML.includes('t-note-asset://')) {
                e.preventDefault();
                fold.system('copyRich', { text: sel.toString(), html: container.innerHTML }).catch(() => {});
              }
            }}
            onDoubleClick={(e) => {
              if (e.target.tagName === 'IMG')
                setMedia({
                  src: e.target.dataset.originalSrc || e.target.currentSrc || e.target.src,
                  alt: e.target.alt,
                  origin: e.target.getBoundingClientRect().toJSON(),
                });
            }}
          >
            <div className="ed-preview">
              <PreviewMetadata
                note={note}
                tasks={parsed.tasks}
                decisions={parsed.decisions}
                goTo={goTo}
                backlinks={backlinks}
                tags={tags}
                readonly={readonly}
                expandBacklinks={Boolean(prefs.expandBacklinks)}
                onExpandBacklinks={(expandBacklinks) => onPrefs?.({ expandBacklinks })}
                onEdit={onEdit}
                openNote={openNote}
              />
              <div
                key={sessionKey}
                className="ed-preview-body"
                aria-busy={!!parsed.pending}
                ref={previewBodyRef}
              />
              {prefs.scrollPastEnd !== false && (
                <div className="ed-preview-scroll-past-end" aria-hidden="true" />
              )}
            </div>
          </div>
        </div>
        {inspectorOpen && (
          <EditorInspector
            note={note}
            projectBooks={projectBooks}
            body={deferredBody}
            notes={notes}
            backlinks={backlinks}
            activeLine={activeLine}
            openNote={openNote}
            goTo={goTo}
            onClose={toggleInspector}
          />
        )}
      </div>
      <input
        hidden
        type="file"
        accept="image/*"
        multiple
        ref={fileInput}
        onChange={(e) => {
          insertFiles([...e.target.files]);
          e.target.value = '';
        }}
      />
      {prefs.floatingViewControls && <FloatingViewActions pane={pane} mode={mode} onMode={onMode} />}
      {imageDialog && (
        <React.Suspense fallback={null}>
          <ImageEdit
            item={imageDialog}
            close={() => editImage(null)}
            apply={async (alt, file) => {
              const v = viewRef.current,
                img = imageDialog;
              if (!v || v.state.doc !== img.doc) throw Error(tr('Document changed'));
              const src = file ? await addImage(file) : img.src;
              if (!src || viewRef.current !== v || v.state.doc !== img.doc)
                throw Error(tr('Document changed'));
              const changes = [{ from: img.altFrom, to: img.altTo, insert: alt }];
              if (file) {
                const offset = img.doc.sliceString(img.altTo, img.to).indexOf(img.src);
                if (offset < 0) throw Error(tr('Document changed'));
                changes.push({
                  from: img.altTo + offset,
                  to: img.altTo + offset + img.src.length,
                  insert: src,
                });
              }
              v.dispatch({ changes });
              editImage(null);
            }}
          />
        </React.Suspense>
      )}
      {decisionDialog && <DecisionDialog close={() => setDecisionDialog(null)} insert={insertDecision} />}
      {tableDialog && (
        <React.Suspense fallback={null}>
          <TableEditor
            table={tableDialog}
            close={() => editTable(null)}
            apply={(text) => {
              const v = viewRef.current;
              if (v && v.state.doc === tableDialog.doc) {
                v.dispatch({
                  changes: {
                    from: tableDialog.doc.line(tableDialog.first).from,
                    to: tableDialog.doc.line(tableDialog.last).to,
                    insert: text,
                  },
                });
              } else toast(tr('Document changed'));
              editTable(null);
            }}
          />
        </React.Suspense>
      )}
      <EditorDialogs
        selectionTools={selectionTools}
        linkTool={linkTool}
        imageTool={imageTool}
        tableTool={tableTool}
        mode={mode}
        onFormat={(name) =>
          name === 'link'
            ? command('link')
            : applyFormatting(viewRef.current, name, { bulletMarker: prefs.bulletListMarker || '-' })
        }
        onExtractSelection={extractSelectionToNote}
        onFollowLink={(url) => followLink(url)}
        onEditImage={() => editImage({ ...imageTool, doc: viewRef.current.state.doc })}
        onResizeImage={resizeCursorImage}
        onTableAction={(action) => {
          if (action !== 'grid') return changeTable(viewRef.current, action);
          const v = viewRef.current,
            t = tableAt(v);
          if (t) editTable({ ...t, doc: v.state.doc });
        }}
        media={media}
        setMedia={setMedia}
        ai={ai}
        setAI={setAI}
        runAI={runAI}
        acceptAI={acceptAI}
        prefs={prefs}
        focusEditor={() => viewRef.current?.focus()}
        message={message}
        toast={toast}
      />
    </section>
  );
});

export default Editor;
