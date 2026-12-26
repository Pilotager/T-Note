import { activityLabel } from '../../lib/agent-activity';
import { fold } from '../../lib/bridge';
import { dispatchEditorEvent, emitOpenGuide } from '../../lib/events';
import { getLocale, tr } from '../../lib/locale';
import { bookBranch, notebookPath } from '../../lib/notebooks';
import { noteMarkdownLink } from '../../lib/note-links';
import { starterBooks, startingPages } from '../../lib/starter-books';
import { formatting } from '../editor/constants';
import { statuses } from '../navigation';
import { focusListNote } from './layout';
import { buildTelescopeModal } from './telescope';

export async function runWorkspaceAction(name, p, ctx) {
  const {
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
    awaitDraftCommit,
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
  } = ctx;

  setMenu(null);
  const ids =
    p.ids ||
    (selected.length > 1 && (!p.id || selected.includes(p.id)) ? selected : [p.id || id].filter(Boolean));
  const target = db.notes.find((n) => n.id === (p.id || id));
  const bulk = (patch) => command('note.bulk', { ids, ...patch });

  switch (name) {
    case 'project':
      return setModal({ kind: 'project', bookId: p.bookId || note?.bookId || where() });
    case 'conflicts':
      return setModal({ kind: 'conflicts' });
    case 'health':
      return setModal({ kind: 'health' });
    case 'connections':
      if (target) return setModal({ kind: 'connections', note: target });
      return;
    case 'referencePack': {
      if (!ids.length) return;
      const docs = (await fold.command('note.getMany', { ids })).filter((n) => !n.trashed);
      if (!docs.length) return;
      const include = (kind, attachments) =>
        docs
          .map((n) => {
            const heading = noteMarkdownLink(n) + ' · v' + n.version;
            const body =
              kind === 'title'
                ? ''
                : kind === 'outline'
                  ? n.body
                      .split(/\r?\n/)
                      .filter((l) => /^#{1,6}\s/.test(l))
                      .join('\n')
                  : kind === 'excerpt'
                    ? n.body.slice(0, 500)
                    : n.body;
            const assets = attachments
              ? [
                  ...new Set(
                    [...n.body.matchAll(/t-note-asset:\/\/file\/([A-Za-z0-9_-]+)/g)].map((m) => m[1]),
                  ),
                ]
                  .map((id) => 'get_attachment · ' + id)
                  .join('\n')
              : '';
            return [heading, body, assets].filter(Boolean).join('\n\n');
          })
          .join('\n\n---\n\n');
      return form(
        'Prepare AI References',
        [
          {
            key: 'kind',
            label: 'Content',
            value: 'full',
            options: ['full', 'excerpt', 'outline', 'title'].map((value) => {
              const text = include(value, false),
                han = (text.match(/\p{Script=Han}/gu) || []).length;
              const estimate = Math.ceil(han + (text.length - han) / 4);
              return {
                value,
                label:
                  tr(
                    {
                      full: 'Full note',
                      excerpt: 'First 500 characters',
                      outline: 'Outline',
                      title: 'Title',
                    }[value],
                  ) +
                  ' · ≈ ' +
                  estimate +
                  ' tokens',
              };
            }),
          },
          { key: 'files', type: 'checkbox', label: 'Include image and attachment IDs for MCP' },
        ],
        async (v) => {
          await fold.copyText(include(v.kind, !!v.files));
          notify('AI reference copied');
        },
        'Copy',
        tr('{n} notes selected', { n: docs.length }),
      );
    }
    case 'toolbar':
      return form(
        'Customize Formatting Toolbar',
        formatting.map(([key, label]) => ({
          key,
          label,
          type: 'checkbox',
          value: !db.prefs.hiddenTools?.includes(key),
        })),
        (v) => prefs({ hiddenTools: Object.keys(v).filter((key) => !v[key]) }),
      );
    case 'writing':
      return form(
        'Writing Preferences',
        [
          ...['typewriter', 'paragraphFocus', 'smoothCursor', 'chapterBar'].map((key, i) => ({
            key,
            label: ['Typewriter mode', 'Focus current paragraph', 'Smooth caret', 'Chapter and progress'][i],
            type: 'checkbox',
            value: !!db.prefs[key],
          })),
          {
            key: 'pasteMode',
            label: 'Rich paste',
            value: db.prefs.pasteMode || 'markdown',
            options: [
              { value: 'markdown', label: tr('Convert to Markdown') },
              { value: 'plain', label: tr('Plain text') },
              { value: 'clean', label: tr('Clean whitespace') },
            ],
          },
        ],
        prefs,
      );
    case 'pasteTable':
      return dispatchEditorEvent('pasteTable');
    case 'insertDecision':
      return dispatchEditorEvent('insertDecision');
    case 'codeLanguage':
      return form('Change Code Language', [{ key: 'lang', label: 'Language', required: true }], (v) =>
        dispatchEditorEvent('codeLanguage', v),
      );
    case 'codeNumbers':
      return prefs({ hideCodeNumbers: !db.prefs.hideCodeNumbers });
    case 'wrapCode':
      return prefs({ wrapCode: !db.prefs.wrapCode });
    case 'livePreview':
      setMode('edit');
      return prefs({ livePreview: !db.prefs.livePreview });
    case 'captureClipboard':
      await prefs({ captureClipboard: !db.prefs.captureClipboard });
      notify(tr(db.prefs.captureClipboard ? 'Auto-paste off' : 'Auto-paste on'));
      return;
    case 'clearSearchHistory':
      localStorage.removeItem('t-note-search-history');
      return;
    case 'recent': {
      const byId = new Map(db.notes.filter((n) => !n.trashed).map((n) => [n.id, n]));
      const items = JSON.parse(localStorage.getItem('t-note-recent') || '[]')
        .map((key) => byId.get(key))
        .filter(Boolean);
      return chooseItem(
        'Recent Notes',
        items.map((n) => ({
          key: n.id,
          label: n.title || tr('Untitled'),
          detail: notebookPath(db.books, n.bookId),
        })),
        (r) => reveal(r.key),
      );
    }
    case 'removeView':
      return chooseItem(
        'Remove Saved Search',
        (db.prefs.savedSearches || []).map((v) => ({ key: v.name, label: v.name })),
        (item) => prefs({ savedSearches: db.prefs.savedSearches.filter((t) => t.name !== item.key) }),
      );
    case 'views': {
      const builtins = {
        'is:recent': 'Last 7 days',
        'is:untagged': 'No tags',
        'is:inbox': 'Inbox',
        'is:ai': 'Review AI Changes',
        'has:broken': 'Broken links',
        'has:attachment': 'Attachments',
        'is:orphan': 'Unlinked notes',
      };
      const views = [
        ...(db.prefs.savedSearches || []),
        { name: tr('Task Center'), action: 'tasks' },
        ...JSON.parse(localStorage.getItem('t-note-search-history') || '[]')
          .filter((q) => !db.prefs.savedSearches?.some((v) => v.query === q))
          .map((query) => ({ name: query, query, history: true, scope: 'all', global: true })),
        ...Object.entries(builtins).map(([query, key]) => ({ name: tr(key), query })),
      ];
      return chooseItem(
        'Search & Favorites',
        [
          ...views.map((v, i) => ({
            key: String(i),
            label: v.name,
            detail: v.history ? tr('Recent searches') : v.query,
          })),
          ...(db.prefs.savedSearches?.length
            ? [{ key: 'removeView', label: tr('Remove Saved Search') }]
            : []),
          { key: 'clearSearchHistory', label: tr('Clear Search History') },
        ],
        (item) => {
          const v = views[Number(item.key)];
          return v ? act(v.action || 'runView', v) : act(item.key);
        },
      );
    }
    case 'saveView':
      return form(
        'Save Search',
        [
          { key: 'name', label: 'Title', value: query, required: true },
          { key: 'query', label: 'Search', value: query, required: true },
        ],
        (v) =>
          prefs({
            savedSearches: [
              ...(db.prefs.savedSearches || []).filter((x) => x.name !== v.name),
              { ...v, scope, global, sort, workspace: ctx.workspace },
            ],
          }),
      );
    case 'replaceLibrary':
      return setModal({ kind: 'replaceLibrary' });
    case 'review':
      return setModal({ kind: 'review', reviewId: p.reviewId });
    case 'removeTemplate':
      return chooseItem(
        'Remove Template',
        (db.prefs.templates || []).map((t) => ({ key: t.name, label: t.name })),
        (item) => prefs({ templates: db.prefs.templates.filter((t) => t.name !== item.key) }),
      );
    case 'fromTemplate': {
      const options = [
        ...(db.prefs.templates || []),
        ...['Meeting notes', 'Technical design', 'Bug analysis', 'Weekly review'].map((name, i) => ({
          name: tr(name),
          body:
            '## {{date}}\n\n' +
            [
              ['Agenda', 'Decisions', 'Tasks'],
              ['Goals', 'Implementation', 'Verification'],
              ['Symptoms', 'Root cause', 'Fix'],
              ['Completed', 'Next steps'],
            ][i]
              .map((h) => '## ' + tr(h) + '\n\n')
              .join(''),
        })),
      ];
      return chooseItem(
        'New Note from Template',
        options.map((item, i) => ({ key: String(i), label: item.name, detail: item.body.slice(0, 54) })),
        (item) => {
          const d = new Date(),
            date = [
              d.getFullYear(),
              String(d.getMonth() + 1).padStart(2, '0'),
              String(d.getDate()).padStart(2, '0'),
            ].join('-');
          const fill = (text) =>
            text
              .replaceAll('{{date}}', date)
              .replaceAll('{{time}}', d.toLocaleTimeString())
              .replaceAll('{{notebook}}', () => notebookPath(db.books, where()));
          const template = options[Number(item.key)];
          return newNote({ title: fill(template.name), body: fill(template.body) });
        },
      );
    }
    case 'saveTemplate': {
      if (!target) return;
      const n = await fold.command('note.get', { id: target.id });
      return form(
        'Save Note as Template',
        [
          { key: 'name', label: 'Title', required: true, value: n.title },
          { key: 'body', label: 'Template body', multiline: true, value: n.body },
        ],
        (v) => prefs({ templates: [...(db.prefs.templates || []).filter((x) => x.name !== v.name), v] }),
      );
    }
    case 'dailyOptions':
      return form(
        'Daily Note Settings',
        [
          {
            key: 'dailyBook',
            label: 'Notebook',
            value: db.prefs.dailyBook || where(),
            options: locateBooks(),
          },
          {
            key: 'dailyTemplate',
            label: 'Daily template',
            value: db.prefs.dailyTemplate ?? '## {{date}}\n\n',
            multiline: true,
          },
        ],
        prefs,
      );
    case 'daily': {
      const n = await command('daily.open');
      reveal(n.id);
      return;
    }
    case 'tasks':
      return setModal({ kind: 'tasks' });
    case 'workspace-command': {
      const routed = shortcutState.current.dispatch(p.command, null, document.activeElement, null);
      if (!routed) notify(tr('Unavailable command: {name}', { name: p.command }));
      return routed;
    }
    case 'nextNote':
    case 'prevNote': {
      const delta = name === 'prevNote' ? -1 : 1;
      const index = rows.findIndex((n) => n.id === id);
      const nextIndex = index === -1 ? (delta > 0 ? 0 : rows.length - 1) : index + delta;
      const next = rows[nextIndex];
      if (!next) return;
      const hadEditorFocus = document.activeElement?.closest('.fold-editor');
      select(next.id);
      if (p.focusList) requestAnimationFrame(() => focusListNote(next.id, nextIndex));
      else if (hadEditorFocus)
        requestAnimationFrame(() => {
          if (document.activeElement === document.body || !document.activeElement?.isConnected)
            dispatchEditorEvent('focus-body');
        });
      return;
    }
    case 'focusSidebar':
      setFocus(false);
      setSidebar(true);
      requestAnimationFrame(() =>
        (document.querySelector('.navline.picked .railitem') || document.querySelector('.railitem'))?.focus(),
      );
      return;
    case 'focusList':
      setFocus(false);
      requestAnimationFrame(() => {
        const node =
          document.querySelector('.note-row.selected') ||
          document.querySelector('.note-row') ||
          document.querySelector('.note-scroll');
        node?.focus();
      });
      return;
    case 'currentSearch':
      return search(global);
    case 'toggleEditorOption':
      return prefs({
        [p.key]: !(db.prefs[p.key] ?? !['readableLineLength', 'showLineNumbers'].includes(p.key)),
      });
    case 'changeStatus':
      if (target) return command('note.update', { id: target.id, status: p.status });
      if (draft && !p.id) return write({ status: p.status });
      return;
    case 'save':
      await awaitDraftCommit?.();
      return fold.system('flush');
    case 'dismissModal':
      setModal(null);
      return;
    case 'copyURI':
      if (target) return fold.system('copy', { text: 't-note://note/' + target.id });
      return;
    case 'copyNoteId':
      if (target) {
        await fold.system('copy', { text: target.id });
        notify('Note ID copied');
      }
      return;
    case 'firstNote': {
      const first = rows[0];
      if (!first) return;
      select(first.id);
      if (p.focusList) requestAnimationFrame(() => focusListNote(first.id, 0));
      return;
    }
    case 'sortNotes':
      if (p.field) setSort?.({ field: p.field, desc: Boolean(p.desc) });
      return;
    case 'setMode':
      if (p.mode) setMode(p.mode);
      return;
    case 'showScope':
      if (p.scope) choose(p.scope);
      return;
    case 'emptyTrash': {
      const trashedIds = db.notes.filter((n) => n.trashed).map((n) => n.id);
      if (!trashedIds.length) return;
      form(
        'Empty Trash?',
        [],
        async () => {
          await command('note.delete', { ids: trashedIds });
          setSelected([]);
        },
        'Empty Trash',
        'This permanently removes all notes in Trash from this library.',
      );
      return;
    }
    case 'syncNow':
      await fold.service('sync:run');
      await reload();
      notify('Sync finished');
      return;
    case 'newNote':
      return newNote();
    case 'createLinked':
      return command('note.create', {
        title: p.title,
        body: p.body || '',
        bookId: p.bookId || where(),
      });
    case 'createBrokenLink': {
      const created = await command('note.create', {
        title: p.title || tr('Untitled'),
        bookId: p.bookId || where(),
      });
      if (p.sourceId && p.oldId && created?.id) {
        let src = db.notes.find((n) => n.id === p.sourceId);
        if (src && typeof src.body !== 'string') {
          try {
            src = await fold.command('note.get', { id: p.sourceId });
          } catch {}
        }
        if (src && typeof src.body === 'string') {
          const escaped = p.oldId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const nextBody = src.body.replace(
            new RegExp('t-note:\\/\\/(?:note\\/|note:)' + escaped, 'gi'),
            't-note://note/' + created.id,
          );
          if (nextBody !== src.body) await command('note.update', { id: src.id, body: nextBody });
        }
      }
      if (created?.id) reveal(created.id);
      return created;
    }
    case 'openBook':
      if (p.id) {
        setWorkspace(null);
        choose('book:' + p.id);
      }
      return;
    case 'zoom': {
      const next = await fold.system('zoom', { action: p.action || 'reset' });
      if (typeof next === 'number') notify(tr('Zoom {pct}%', { pct: Math.round(next * 100) }));
      return;
    }
    case 'zoomIn':
      return act('zoom', { action: 'in' });
    case 'zoomOut':
      return act('zoom', { action: 'out' });
    case 'zoomReset':
      return act('zoom', { action: 'reset' });
    case 'pastePlain':
      return dispatchEditorEvent('paste-plain');
    case 'extractSelection':
      return dispatchEditorEvent('extract-selection');
    case 'inspector':
      return dispatchEditorEvent('inspector');
    case 'open':
      return reveal(p.id, p.anchor);
    case 'back':
      return crossHistory(-1);
    case 'forward':
      return crossHistory(1);
    case 'sidebar':
      setFocus(false);
      setSidebar((v) => !v);
      return;
    case 'focus':
      setFocus((v) => !v);
      return;
    case 'togglePreview':
      setMode((v) => (v === 'preview' ? 'edit' : 'preview'));
      return;
    case 'toggleSplit':
      setMode((v) => (v === 'split' ? 'edit' : 'split'));
      return;
    case 'globalSearch':
      return search(true);
    case 'filter':
      return search(false);
    case 'preferences':
      return fold.system('preferences', { tab: p.tab || 'general' });
    case 'quickCapture':
      return fold.system('openQuickCapture');
    case 'renameTab':
      if (target)
        form('Rename', [{ key: 'title', label: 'Title', value: target.title }], (v) =>
          command('note.update', { id: target.id, title: v.title }),
        );
      return;
    case 'openInTab':
      return openNoteInTab?.(p.id || id, p.originId, p.anchor);
    case 'pinTab':
      return togglePinTab?.(p.id || id);
    case 'closeTab':
      return closeTab?.(p.id || id);
    case 'openClipper':
      return fold.system('openClipper');
    case 'agentActivity':
      chooseItem(
        'Agent Activity',
        activity.map((a) => ({
          key: a.eventId,
          label: activityLabel(a) + ' · ' + (db.notes.find((n) => n.id === a.id)?.title || tr('Untitled')),
          detail: [
            a.client,
            a.sessionKey && '#' + a.sessionKey.slice(0, 4),
            a.line && 'L' + a.line,
            new Date(a.time).toLocaleTimeString(getLocale()),
          ]
            .filter(Boolean)
            .join(' · '),
          noteId: a.id,
          anchor: a.anchor,
        })),
        (r) => {
          if (db.notes.some((n) => n.id === r.noteId)) reveal(r.noteId, r.anchor);
        },
      );
      return;
    case 'newBook':
    case 'renameBook': {
      const old = name === 'renameBook' ? db.books.find((b) => b.id === p.id) : null;
      form(
        old ? 'Edit Notebook' : 'New Notebook',
        [
          { key: 'name', label: 'Notebook name', required: true, value: old?.name || '' },
          {
            key: 'parentId',
            label: 'Parent notebook',
            value: old?.parentId || p.parentId || '',
            options: [
              { value: '', label: 'At the top level', labelKey: 'At the top level' },
              ...locateBooks().filter((b) => !old || !bookBranch(db.books, old.id).has(b.value)),
            ],
          },
          ...(!old
            ? [
                {
                  key: 'preset',
                  label: 'Start from a template',
                  value: '',
                  options: [
                    { value: '', label: 'Empty notebook', labelKey: 'Empty notebook' },
                    ...Object.keys(starterBooks).map((value) => ({ value, label: value, labelKey: value })),
                  ],
                },
              ]
            : []),
          {
            key: 'icon',
            label: 'Icon',
            value: old?.icon || 'notebook',
            type: 'notebookIcon',
          },
        ],
        async (v) => {
          const b = await command(old ? 'book.update' : v.preset ? 'book.createTree' : 'book.create', {
            ...v,
            id: old?.id,
            parentId: v.parentId || null,
            children: (starterBooks[v.preset] || []).map((child) => tr(child)),
            pages: startingPages(v.preset).map((n) => ({
              ...n,
              title: tr(n.title),
              body: n.body.replace(/^## (.+)$/gm, (_, h) => '## ' + tr(h)),
            })),
          });
          choose('book:' + b.id);
        },
        old ? 'Save' : 'Create',
      );
      return;
    }
    case 'newTag':
    case 'renameTag': {
      const old = name === 'renameTag' ? db.tags.find((t) => t.id === p.id) : null;
      const proposed = typeof p === 'string' ? p : p?.name;
      if (name === 'newTag' && proposed) {
        const tag = await command('tag.create', { name: proposed });
        if (target)
          await command('note.update', { id: target.id, tagIds: [...new Set([...target.tagIds, tag.id])] });
        else if (draft) write({ tagIds: [...new Set([...(draft.tagIds || []), tag.id])] });
        return tag;
      }
      form(
        old ? 'Edit Tag' : 'New Tag',
        [
          { key: 'name', label: 'Tag name', required: true, value: old?.name || '' },
          { key: 'color', label: 'Color', type: 'color', value: old?.color || '#78a5b5' },
        ],
        async (v) => {
          await command(old ? 'tag.update' : 'tag.create', { ...v, id: old?.id });
        },
      );
      return;
    }
    case 'manageTags':
      pickSimple(
        'Manage Tags',
        [
          { value: 'new', label: 'Create a tag…', labelKey: 'Create a tag…' },
          ...db.tags.map((t) => ({ value: t.id, label: t.name })),
        ],
        (v) => act(v === 'new' ? 'newTag' : 'renameTag', { id: v }),
      );
      return;
    case 'workspace':
      return openNotebook(p.id);
    case 'defaultBook':
      return prefs({ defaultBookId: p.id });
    case 'deleteBook':
    case 'deleteTag':
      form(
        name === 'deleteBook' ? 'Delete Notebook?' : 'Delete Tag?',
        [],
        async () => {
          await command(name === 'deleteBook' ? 'book.delete' : 'tag.delete', { id: p.id });
          choose('all');
        },
        'Delete',
        name === 'deleteBook'
          ? 'Notes in this notebook and its children will be moved to Trash.'
          : 'The tag will be removed from all notes.',
      );
      return;
    case 'dropBook':
      return p.sibling
        ? command('book.reorder', p)
        : command('book.update', { id: p.id, parentId: p.parentId });
    case 'reorderBook': {
      const old = db.books.find((b) => b.id === p.id);
      const peers = db.books.filter((b) => b.parentId === old.parentId);
      const index = peers.findIndex((b) => b.id === p.id);
      const other = peers[index + p.direction];
      if (!other) return;
      await command('book.update', { id: old.id, position: other.position + p.direction * 0.01 });
      return;
    }
    case 'dropNotes':
      return command('note.bulk', p);
    case 'pin':
      if (ids.length) return bulk({ pinned: !target?.pinned });
      return;
    case 'duplicate':
      if (target) {
        const n = await command('note.duplicate', { id: target.id });
        setId(n.id);
        setSelected([]);
      }
      return;
    case 'trash':
      if (ids.length) {
        await command('note.trash', { ids });
        setSelected([]);
      } else if (draft) {
        discardDraft();
      }
      return;
    case 'restore':
      if (ids.length) {
        await command('note.restore', { ids });
        setSelected([]);
      }
      return;
    case 'erase':
      form(
        'Delete Permanently?',
        [],
        async () => {
          await command('note.delete', { ids });
          setSelected([]);
        },
        'Delete Permanently',
        'This removes the selected notes and their revisions from this library.',
      );
      return;
    case 'move':
      if (ids.length) pickSimple('Move to Notebook', locateBooks(), (bookId) => bulk({ bookId }));
      else if (draft) pickSimple('Move to Notebook', locateBooks(), (bookId) => write({ bookId }));
      return;
    case 'setTags':
      if (ids.length || draft)
        pickSimple(
          'Add Tag',
          [
            ...db.tags.map((t) => ({ value: t.id, label: t.name })),
            { value: '+', label: 'Create a new tag…', labelKey: 'Create a new tag…' },
          ],
          (v) =>
            v === '+'
              ? form(
                  'New Tag',
                  [{ key: 'name', label: 'Tag name', required: true }],
                  async ({ name: tag }) => {
                    const t = await command('tag.create', { name: tag });
                    if (ids.length) await bulk({ addTagIds: [t.id] });
                    else write({ tagIds: [...new Set([...(draft.tagIds || []), t.id])] });
                  },
                )
              : ids.length
                ? bulk({ addTagIds: [v] })
                : write({ tagIds: [...new Set([...(draft.tagIds || []), v])] }),
        );
      return;
    case 'setStatus':
      if (ids.length || draft)
        pickSimple(
          'Set Status',
          Object.entries({ none: 'No Status', ...statuses }).map(([value, label]) => ({
            value,
            label,
            labelKey: label,
          })),
          (status) => (ids.length ? bulk({ status }) : write({ status })),
        );
      return;
    case 'stableReference': {
      if (!target) return;
      const anchor = await fold.command('reference.make', { id: target.id, anchor: p.anchor });
      await fold.copyText(noteMarkdownLink(target, anchor));
      notify('Note link copied');
      return;
    }
    case 'copyAIReference': {
      if (!target || target.trashed) return;
      // The catalog can contain only an excerpt. Reading the note also flushes its pending edits.
      const source = await fold.command('note.get', { id: target.id });
      if (!source || source.trashed) return;
      const link = noteMarkdownLink(source, p.anchor);
      const heading = tr(p.selection === undefined ? 'Note: {link}' : 'Selection: {link}', { link });
      const body = p.selection ?? source.body;
      await fold.copyText(body ? heading + '\n\n' + body : heading);
      notify('AI reference copied');
      return;
    }
    case 'copyLink':
      if (target) {
        await fold.system('copy', {
          text: '[' + (target.title || 'Untitled') + '](t-note://note/' + target.id + ')',
        });
        notify('Note link copied');
      }
      return;
    case 'history':
      if (target) {
        const fullNote = await fold.command('note.get', { id: target.id });
        const revisions = await fold.command('revision.list', { id: target.id, summary: true });
        setModal({ kind: 'history', note: fullNote || target, revisions });
      }
      return;
    case 'backlinks':
      if (target) {
        const links = await fold.command('note.backlinks', { id: target.id, summary: true });
        chooseItem(
          'Linked to This Note',
          (links || []).map((n) => ({
            key: n.id,
            label: n.title || 'Untitled',
            detail: notebookPath(db.books, n.bookId),
          })),
          (r) => reveal(r.key, 'L' + links.find((n) => n.id === r.key).line),
        );
      }
      return;
    case 'newWindow':
      return fold.system('newWindow', { id: p.id || id });
    case 'telescope':
      setModal(
        buildTelescopeModal({
          source: p.source,
          projectBooks,
          openNoteInTab,
          db,
          note,
          target,
          plugins,
          keyRows,
          shortcutState,
          bulk,
          prefs,
          openNotebook,
          reveal,
          choose,
          setQuery,
          act,
        }),
      );
      return;
    case 'gettingStarted':
      emitOpenGuide();
      setModal(null);
      setFocus(false);
      setShowGuide(true);
      return;
    case 'export':
    case 'exportBook':
    case 'exportAll': {
      const bookId = p.bookId || (scope.startsWith('book:') ? scope.slice(5) : target?.bookId);
      if (name === 'export' && !ids.length) return;
      pickSimple(
        'Export Notes',
        [
          { value: 'markdown', label: 'Markdown (.md)' },
          { value: 'html', label: 'HTML (.html)' },
        ],
        async (format) => {
          const result = await fold.file('export', {
            format,
            ...(name === 'export' ? { noteIds: ids } : name === 'exportBook' ? { bookId } : {}),
          });
          if (result) notify('Notes exported');
        },
      );
      return;
    }
    case 'importFiles':
    case 'importHtml':
    case 'importFolder': {
      const result = await fold.file(name, { bookId: p.bookId || where() });
      if (result) {
        await reload();
        notify('Import finished');
      }
      return;
    }
    case 'importJsonBackup': {
      const r = await fold.file('importJsonBackup');
      if (r) {
        await reload();
        notify(
          tr('Imported {notes} notes, {files} attachments. {duplicates} duplicates; {skipped} skipped.', {
            notes: r.notes,
            files: r.attachments,
            duplicates: r.duplicates,
            skipped: r.skipped,
          }),
        );
      }
      return;
    }
    case 'backup':
    case 'restoreBackup': {
      const r = await fold.file(name);
      if (r) {
        await reload();
        notify(name === 'backup' ? 'Backup saved' : 'Library restored');
      }
      return;
    }
    case 'pdf':
      if (!target) return;
      return form(
        'Save Note as PDF',
        [
          {
            key: 'pageSize',
            label: 'Page size',
            value: 'A4',
            options: [
              { value: 'A4', label: 'A4' },
              { value: 'Letter', label: 'Letter' },
              { value: 'Legal', label: 'Legal' },
              { value: 'A5', label: 'A5' },
            ],
          },
          {
            key: 'margins',
            label: 'Margins',
            value: 'default',
            options: [
              { value: 'default', labelKey: 'Default' },
              { value: 'compact', labelKey: 'Compact' },
              { value: 'wide', labelKey: 'Wide' },
              { value: 'none', labelKey: 'None' },
            ],
          },
          { key: 'landscape', label: 'Landscape orientation', type: 'checkbox', value: false },
          { key: 'includeTitle', label: 'Include note title', type: 'checkbox', value: true },
          { key: 'includeMeta', label: 'Include metadata & dates', type: 'checkbox', value: true },
        ],
        async (options) => {
          await fold.file('pdf', { id: target.id, options });
        },
        'Export PDF',
      );
    case 'print':
      if (target) return fold.file(name, { id: target.id });
      return;
    case 'openData':
      return fold.system('openData');
    default:
      dispatchEditorEvent(name, p);
  }
}
