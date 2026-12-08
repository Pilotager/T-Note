'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function resolveProfile(appData, override) {
  const current = { directory: override || path.join(appData, 'T-Note'), identity: 'T-Note' };
  if (override || fs.existsSync(path.join(current.directory, 'notes.sqlite3')) || !fs.existsSync(appData))
    return current;

  // Early releases named the profile and its Keychain entry after the app.
  const matches = fs.readdirSync(appData, { withFileTypes: true }).filter((entry) => {
    if (!entry.isDirectory() || !/^[a-z][a-z0-9-]*note$/i.test(entry.name)) return false;
    const file = path.join(appData, entry.name, 'notes.sqlite3');
    if (!fs.existsSync(file)) return false;
    let db;
    try {
      db = new DatabaseSync(file, { readOnly: true });
      const rows = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
      const tables = new Set(rows.map(row => row.name));
      return ['notes', 'note_tags', 'books', 'revisions', 'attachments', 'prefs', 'note_links']
        .every(name => tables.has(name));
    } catch {
      return false;
    } finally {
      db?.close();
    }
  });
  if (matches.length > 1)
    throw Error('Multiple note libraries found. Set T_NOTE_USER_DATA to the library you want to open.');
  if (!matches.length) return current;
  return { directory: path.join(appData, matches[0].name), identity: matches[0].name };
}

module.exports = { resolveProfile };
