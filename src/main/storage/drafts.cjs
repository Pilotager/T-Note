'use strict';

const { CHANNELS } = require('../../shared/ipc.cjs');
const { mergeNoteThreeWay } = require('./three-way-merge.cjs');

const MAX_VERSIONS_PER_KEY = 16;
const MAX_SAVED_VERSION_KEYS = 200;
const UNRECOVERABLE_ERROR =
  /no longer exists|Invalid note ID|Unknown note status|Expected a list of tags|Invalid creation time|Invalid update time/i;

function recordSavedVersion(map, key, entry) {
  if (entry.versions.size > MAX_VERSIONS_PER_KEY) {
    const recent = [...entry.versions].slice(-MAX_VERSIONS_PER_KEY);
    entry.versions = new Set(recent);
  }
  map.delete(key);
  map.set(key, entry);
  while (map.size > MAX_SAVED_VERSION_KEYS) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
}

function createDraftStore({ getLibrary, broadcast, onChanged }) {
  const savedVersions = new Map();
  const lastBody = new WeakMap();
  const pending = new Map();
  const legacyDates = new Map();

  function saveDraft(key) {
    persistDraft(key);
    if (!pending.has(key)) getLibrary()?.clearDraft?.(key);
  }

  function persistDraft(key) {
    const draft = pending.get(key);
    if (!draft) return;
    clearTimeout(draft.timer);
    pending.delete(key);
    const lib = getLibrary();
    try {
      const previous = savedVersions.get(key);
      // More than one save acknowledgment may still be in flight to a busy renderer.
      // Only advance a stale base through this window's uninterrupted run of saves.
      const ownBase = previous?.versions.has(draft.version);
      const version = ownBase ? previous.to : draft.version;
      const result = lib.command('note.update', { id: draft.id, ...draft.patch, expectedVersion: version });
      const dates = legacyDates.get(key) || new Map();
      dates.set(result.updatedAt, result.version);
      while (dates.size > MAX_VERSIONS_PER_KEY) dates.delete(dates.keys().next().value);
      legacyDates.set(key, dates);
      if (legacyDates.size > MAX_SAVED_VERSION_KEYS) legacyDates.delete(legacyDates.keys().next().value);
      const versions = ownBase ? new Set(previous.versions) : new Set([draft.version]);
      versions.add(result.version);
      recordSavedVersion(savedVersions, key, {
        from: ownBase ? Math.min(previous.from, result.version) : Math.min(draft.version, result.version),
        to: result.version,
        versions,
      });
      if (!draft.sender.isDestroyed())
        draft.sender.send(CHANNELS.saved, { id: draft.id, token: draft.token, note: result });
      broadcast(CHANNELS.changed, { type: 'note', note: result }, draft.sender.id);
    } catch (error) {
      const msg = String(error?.message || error);
      // Attempt an automatic 3-way merge before falling back to a conflict copy.
      if (!msg.includes('modified in another window')) {
        const senderGone = draft.sender.isDestroyed();
        if (msg.includes('no longer exists')) {
          savedVersions.delete(key);
          const hasText = Boolean(
            (draft.patch.title && draft.patch.title.trim()) || (draft.patch.body && draft.patch.body.trim()),
          );
          if (hasText) {
            try {
              const recovered = lib.command('note.create', {
                title: (draft.patch.title || 'Untitled') + ' (recovered)',
                body: draft.patch.body || '',
                bookId: draft.patch.bookId,
              });
              if (!senderGone) {
                draft.sender.send(CHANNELS.saved, {
                  id: draft.id,
                  token: draft.token,
                  note: recovered,
                  conflictId: recovered.id,
                });
                draft.sender.send(
                  CHANNELS.error,
                  'This note was deleted elsewhere; your edits were saved to a recovered copy.',
                );
              }
              onChanged();
              return;
            } catch {}
          }
          if (!senderGone) draft.sender.send(CHANNELS.error, msg);
          return;
        }
        if (senderGone || UNRECOVERABLE_ERROR.test(msg)) {
          savedVersions.delete(key);
          if (!senderGone) draft.sender.send(CHANNELS.error, msg);
          return;
        }
        pending.set(key, draft);
        draft.sender.send(CHANNELS.error, msg);
        return;
      }
      const current = lib.command('note.get', { id: draft.id });
      const revisions = lib.command('revision.list', { id: draft.id });
      const ancestor = revisions.find((r) => r.snapshot?.version === draft.version)?.snapshot;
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
              expectedVersion: current.version,
            });
            recordSavedVersion(savedVersions, key, {
              from: Math.min(draft.version, saved.version),
              to: saved.version,
              versions: new Set([draft.version, saved.version]),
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
        if (!draft.sender.isDestroyed()) {
          draft.sender.send(CHANNELS.error, 'Could not save your edit: ' + failure.message);
          pending.set(key, draft);
        }
      }
    }
  }

  function enqueue(sender, { id, patch, version, token, generation = true }) {
    const key = sender.id + ':' + id;
    if (!generation) {
      const dates = legacyDates.get(key) || new Map();
      if (!dates.has(version)) {
        const lib = getLibrary();
        try {
          const current = lib.command('note.get', { id });
          const match =
            current.updatedAt === version
              ? current
              : lib.command('revision.list', { id }).find((r) => r.snapshot.updatedAt === version)?.snapshot;
          dates.set(version, match?.version ?? -1);
        } catch {
          dates.set(version, -1);
        }
        legacyDates.set(key, dates);
      }
      version = dates.get(version);
    }
    const old = pending.get(key);
    let delta;
    if (patch.changes) {
      const previous = lastBody.get(sender);
      const source =
        old?.token === patch.baseToken
          ? old.patch.body
          : previous?.id === id && previous.token === patch.baseToken
            ? previous.body
            : undefined;
      if (typeof source !== 'string') {
        sender.send(CHANNELS.action, { name: 'resendEdit', payload: { id } });
        return;
      }
      if (old?.token === patch.baseToken) delta = patch.changes;
      patch = { body: require('../../shared/change-set.cjs').applyChanges(source, patch.changes) };
    }
    if (old) clearTimeout(old.timer);
    const draft = {
      id,
      patch: { ...old?.patch, ...patch },
      version: old?.version ?? version,
      token,
      sender,
    };
    pending.set(key, draft);
    if (typeof draft.patch.body === 'string') lastBody.set(sender, { id, token, body: draft.patch.body });
    try {
      getLibrary().stageDraft?.(key, id, draft.patch, delta);
    } catch (e) {
      sender.send(CHANNELS.error, e.message);
    }
    draft.timer = setTimeout(() => saveDraft(key), 360);
  }

  function flush(noteId) {
    const keys = [...pending.keys()].filter((key) => !noteId || pending.get(key)?.id === noteId);
    for (const key of keys) saveDraft(key);
    const remaining = noteId ? [...pending.values()].some((d) => d.id === noteId) : pending.size > 0;
    if (remaining) throw Error('An edit could not be saved.');
  }

  function hasPending(noteId) {
    if (!noteId) return pending.size > 0;
    for (const draft of pending.values()) {
      if (draft.id === noteId) return true;
    }
    return false;
  }

  function clearWindow(webContentsId) {
    const prefix = webContentsId + ':';
    for (const [key, draft] of pending.entries()) {
      if (key.startsWith(prefix)) {
        clearTimeout(draft.timer);
        pending.delete(key);
        getLibrary().clearDraft?.(key);
      }
    }
    for (const key of savedVersions.keys()) {
      if (key.startsWith(prefix)) {
        savedVersions.delete(key);
        legacyDates.delete(key);
      }
    }
  }

  function clearAll() {
    for (const draft of pending.values()) clearTimeout(draft.timer);
    pending.clear();
  }

  return { enqueue, flush, hasPending, clearWindow, clearAll };
}

module.exports = { createDraftStore };
