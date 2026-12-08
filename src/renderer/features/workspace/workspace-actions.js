import { fold } from '../../lib/bridge';
import { dispatchEditorEvent, emitOpenGuide } from '../../lib/events';
import { getLocale, tr } from '../../lib/locale';
import { bookBranch, notebookPath } from '../../lib/notebooks';
import { starterBooks, startingPages } from '../../lib/starter-books';
import { statuses } from '../navigation';
import { focusListNote } from './layout';
import { buildTelescopeModal } from './telescope';

const TEMPLATE_LIST_ACTIONS = [
  'pin',
  'duplicate',
  'copyURI',
  'copyLink',
  'newWindow',
  'move',
  'trash',
  'changeStatus',
];

async function runTemplateListAction(name, p, ctx) {
  const { db, templates, templateId, setTemplateId, prefs, command, pickSimple, locateBooks } = ctx;
  const t = templates.find((item) => item.id === templateId) || templates[0];
  if (!t) return;
  const custom = db.prefs.templates || [];
  const owned = custom.some((item) => item.id === t.id);
  if (name === 'copyURI' || name === 'copyLink') {
    const url = 't-note://template/' + encodeURIComponent(t.id);
    return fold.system('copy', { text: name === 'copyURI' ? url : '[' + t.name + '](' + url + ')' });
  }
  if (name === 'newWindow') return fold.system('newWindow', { id: t.id, template: true });
  if (name === 'duplicate') {
    const copy = { ...t, category: 'My Templates', id: crypto.randomUUID() };
    await prefs({ templates: [...custom, copy] });
    setTemplateId(copy.id);
    return;
  }
  if (!owned) return;
  if (name === 'move') {
    pickSimple('Move to Notebook', locateBooks(), async (bookId) => {
      await command('template.detach', { id: t.id, bookId });
      setTemplateId(null);
    });
    return;
  }
  if (name === 'trash') {
    await command('template.detach', { id: t.id, trash: true });
    setTemplateId(null);
    return;
  }
  if (name === 'changeStatus') {
    return prefs({ templates: custom.map((x) => (x.id === t.id ? { ...x, status: p.status } : x)) });
  }
}

export async function runWorkspaceAction(name, p, ctx) {
  const {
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
  } = ctx;

  setMenu(null);
  const ids =
    p.ids ||
    (selected.length > 1 && (!p.id || selected.includes(p.id)) ? selected : [p.id || id].filter(Boolean));
  const target = db.notes.find((n) => n.id === (p.id || id));
  const bulk = (patch) => command('note.bulk', { ids, ...patch });

  // A template has its own identity; list shortcuts must never target the last open regular note.
  if (scope === 'templates' && !p.id && TEMPLATE_LIST_ACTIONS.includes(name)) {
    return runTemplateListAction(name, p, ctx);
  }

  switch (name) {
    case 'workspace-command': {
      const routed = shortcutState.current.dispatch(p.command, null, document.activeElement, null);
      if (!routed) notify(tr('Unavailable command: {name}', { name: p.command }));
      return routed;
    }
    case 'nextNote':
    case 'prevNote': {
      const delta = name === 'prevNote' ? -1 : 1;
      if (scope === 'templates') {
        const items = templates.filter((t) =>
          (t.name + ' ' + t.body).toLowerCase().includes(query.toLowerCase()),
        );
        const i = items.findIndex((t) => t.id === (templateId || items[0]?.id));
        const next = items[i + delta];
        if (next) {
          setTemplateId(next.id);
          if (p.focusList)
            requestAnimationFrame(() =>
              document.querySelector('[data-template-id="' + CSS.escape(next.id) + '"]')?.focus(),
            );
        }
        return;
      }
      const index = rows.findIndex((n) => n.id === id);
      const next = rows[index + delta];
      if (!next) return;
      const hadEditorFocus = document.activeElement?.closest('.fold-editor');
      select(next.id);
      if (p.focusList) requestAnimationFrame(() => focusListNote(next.id, index + delta));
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
      return prefs({ [p.key]: !(db.prefs[p.key] ?? p.key !== 'readableLineLength') });
    case 'changeStatus':
      if (target) return command('note.update', { id: target.id, status: p.status });
      return;
    case 'save':
      return fold.system('flush');
    case 'dismissModal':
      setModal(null);
      return;
    case 'copyURI':
      if (target) return fold.system('copy', { text: 't-note://note/' + target.id });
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
        const src = db.notes.find((n) => n.id === p.sourceId);
        if (src) {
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
    case 'open':
      if (p.template) {
        setTemplateId(p.id);
        choose('templates');
        return;
      }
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
    case 'openClipper':
      return fold.system('openClipper');
    case 'agentActivity':
      chooseItem(
        'Agent Activity',
        activity.map((a, i) => ({
          key: String(i),
          label:
            (a.action || 'Activity') +
            ' · ' +
            (db.notes.find((n) => n.id === a.id)?.title || a.id || 'Library'),
          detail: new Date(a.time).toLocaleTimeString(getLocale()),
          noteId: a.id,
        })),
        (r) => {
          if (db.notes.some((n) => n.id === r.noteId)) reveal(r.noteId);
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
      return;
    case 'setTags':
      if (ids.length)
        pickSimple(
          'Add Tag',
          [
            ...db.tags.map((t) => ({ value: t.id, label: t.name })),
            { value: '+', label: 'Create a new tag…', labelKey: 'Create a new tag…' },
          ],
          (v) =>
            v === '+'
              ? form('New Tag', [{ key: 'name', label: 'Tag name', required: true }], async ({ name: tag }) => {
                  const t = await command('tag.create', { name: tag });
                  await bulk({ addTagIds: [t.id] });
                })
              : bulk({ addTagIds: [v] }),
        );
      return;
    case 'setStatus':
      if (ids.length)
        pickSimple(
          'Set Status',
          Object.entries({ none: 'No Status', ...statuses }).map(([value, label]) => ({
            value,
            label,
            labelKey: label,
          })),
          (status) => bulk({ status }),
        );
      return;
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
        const revisions = await fold.command('revision.list', { id: target.id });
        setModal({ kind: 'history', note: target, revisions });
      }
      return;
    case 'backlinks':
      if (target)
        chooseItem(
          'Linked to This Note',
          db.notes
            .filter((n) => !n.trashed && n.body.includes('t-note://note/' + target.id))
            .map((n) => ({
              key: n.id,
              label: n.title || 'Untitled',
              detail: notebookPath(db.books, n.bookId),
            })),
          (r) => reveal(r.key),
        );
      return;
    case 'newWindow':
      return fold.system('newWindow', { id: p.id || id });
    case 'newTemplate':
    case 'editTemplate': {
      const old = name === 'editTemplate' ? templates.find((x) => x.id === p.id) : null;
      form(
        old ? 'Edit Template' : 'New Template',
        [
          { key: 'name', label: 'Template name', value: old?.name || '', required: true },
          {
            key: 'body',
            label: 'Markdown template',
            multiline: true,
            value: old?.body || target?.body || '',
          },
        ],
        async (v) => {
          const list = db.prefs.templates || [];
          const item = { ...v, id: old?.id || crypto.randomUUID(), category: 'My Templates' };
          await prefs({ templates: [...list.filter((x) => x.id !== item.id), item] });
          setTemplateId(item.id);
          choose('templates');
        },
      );
      return;
    }
    case 'templates':
      chooseItem(
        'Choose a Template',
        templates.map((t) => ({
          key: t.id,
          label: t.name,
          detail: t.category,
          labelKey: t.id.startsWith('builtin-') ? t.builtinName : undefined,
          detailKey: t.id.startsWith('builtin-') ? t.builtinCategory : undefined,
          template: t,
        })),
        (r) => applyTemplate(r.template),
      );
      return;
    case 'telescope':
      setModal(
        buildTelescopeModal({
          source: p.source,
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
    case 'stats':
      setModal({ kind: 'stats' });
      return;
    case 'share':
      if (target) {
        chooseItem(
          'Share on Web',
          [
            {
              key: 'publish',
              label: 'Publish a read-only page',
              labelKey: 'Publish a read-only page',
              detail: 'WebDAV',
            },
            { key: 'unpublish', label: 'Remove published page', labelKey: 'Remove published page' },
            { key: 'settings', label: 'Configure publishing…', labelKey: 'Configure publishing…' },
          ],
          async (r) => {
            if (r.key === 'settings') return act('preferences', { tab: 'sharing' });
            const result = await fold.service('share:' + r.key, { id: target.id });
            if (result?.url) {
              await fold.system('copy', { text: result.url });
              notify('Public link copied');
            } else notify('Published page removed');
          },
        );
      }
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
