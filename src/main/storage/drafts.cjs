'use strict';

const { CHANNELS } = require('../../shared/ipc.cjs');
const { mergeNoteThreeWay } = require('./three-way-merge.cjs');

function createDraftStore({ getLibrary, broadcast, onChanged }) {
  const savedVersions = new Map();
  const pending = new Map();

  function saveDraft(key) {
    const draft = pending.get(key);
    if (!draft) return;
    clearTimeout(draft.timer);
    pending.delete(key);
    const lib = getLibrary();
    try {
      const previous = savedVersions.get(key);
      // More than one save acknowledgment may still be in flight to a busy renderer.
      // Only advance a stale base through this window's uninterrupted run of saves.
      const ownBase =
        previous &&
        (previous.versions.has(draft.version) ||
          (draft.version >= previous.from && draft.version <= previous.to));
      const version = ownBase ? previous.to : draft.version;
      const result = lib.command('note.update', { id: draft.id, ...draft.patch, expectedUpdatedAt: version });
      const versions = ownBase ? new Set(previous.versions) : new Set([draft.version]);
      versions.add(result.updatedAt);
      savedVersions.set(key, {
        from: ownBase ? Math.min(previous.from, result.updatedAt) : Math.min(draft.version, result.updatedAt),
        to: result.updatedAt,
        versions,
      });
      if (!draft.sender.isDestroyed())
        draft.sender.send(CHANNELS.saved, { id: draft.id, token: draft.token, note: result });
      broadcast(CHANNELS.changed, { type: 'note', note: result }, draft.sender.id);
    } catch (error) {
      // Attempt an automatic 3-way merge before falling back to a conflict copy.
      if (!String(error.message).includes('modified in another window')) {
        pending.set(key, draft);
        if (!draft.sender.isDestroyed()) draft.sender.send(CHANNELS.error, error.message);
        return;
      }
      const current = lib.command('note.get', { id: draft.id });
      const revisions = lib.command('revision.list', { id: draft.id });
      const ancestor = revisions.find((r) => r.snapshot?.updatedAt === draft.version)?.snapshot;
      if (ancestor && current) {
        const merged = mergeNoteThreeWay({
          base: ancestor,
          mine: { ...ancestor, ...draft.patch },
          theirs: current,
        });
        if (merged.resolved) {
          try {
            const saved = lib.command('note.update', {
              id: draft.id,
              title: merged.note.title,
              body: merged.note.body,
              bookId: merged.note.bookId,
              status: merged.note.status,
              pinned: merged.note.pinned,
              trashed: merged.note.trashed,
              tagIds: merged.note.tagIds,
              expectedUpdatedAt: current.updatedAt,
            });
            savedVersions.set(key, {
              from: Math.min(draft.version, saved.updatedAt),
              to: saved.updatedAt,
              versions: new Set([draft.version, saved.updatedAt]),
            });
            if (!draft.sender.isDestroyed())
              draft.sender.send(CHANNELS.saved, { id: draft.id, token: draft.token, note: saved });
            broadcast(CHANNELS.changed, { type: 'note', note: saved }, draft.sender.id);
            return;
          } catch {}
        }
      }
      try {
        const copy = lib.command('note.create', {
          ...current,
          ...draft.patch,
          id: undefined,
          title: (draft.patch.title || current?.title || 'Untitled') + ' (conflict copy)',
        });
        if (!draft.sender.isDestroyed())
          draft.sender.send(CHANNELS.saved, {
            id: draft.id,
            token: draft.token,
            note: current,
            conflictId: copy.id,
          });
        broadcast(CHANNELS.error, 'A concurrent edit was preserved in a conflict copy.');
        onChanged();
      } catch (failure) {
        if (!draft.sender.isDestroyed())
          draft.sender.send(CHANNELS.error, 'Could not save your edit: ' + failure.message);
        pending.set(key, draft);
      }
    }
  }

  function enqueue(sender, { id, patch, version, token }) {
    const key = sender.id + ':' + id;
    const old = pending.get(key);
    if (old) clearTimeout(old.timer);
    const draft = {
      id,
      patch: { ...old?.patch, ...patch },
      version: old?.version ?? version,
      token,
      sender,
    };
    pending.set(key, draft);
    draft.timer = setTimeout(() => saveDraft(key), 360);
  }

  function flush() {
    for (const key of [...pending.keys()]) saveDraft(key);
    if (pending.size) throw Error('An edit could not be saved.');
  }

  function clearWindow(webContentsId) {
    for (const key of savedVersions.keys()) {
      if (key.startsWith(webContentsId + ':')) savedVersions.delete(key);
    }
  }

  return { enqueue, flush, clearWindow };
}

module.exports = { createDraftStore };
