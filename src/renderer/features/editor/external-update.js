import { Transaction } from '@codemirror/state';
import { diffChars } from 'diff';

// Replacing the entire document collapses the selection to the start. Map the
// caret and viewport through the actual edits, including disjoint agent writes.
function edits(before, after) {
  let from = 0,
    end = before.length,
    nextEnd = after.length;
  while (from < end && from < nextEnd && before[from] === after[from]) from++;
  while (end > from && nextEnd > from && before[end - 1] === after[nextEnd - 1]) {
    end--;
    nextEnd--;
  }
  const insert = after.slice(from, nextEnd);
  const parts =
    end - from + insert.length < 50000 && diffChars(before.slice(from, end), insert, { timeout: 8 });
  if (!parts) return { from, to: end, insert };
  const changes = [];
  for (const part of parts) {
    if (part.added) changes.push({ from, insert: part.value });
    else {
      if (part.removed) changes.push({ from, to: from + part.value.length });
      from += part.value.length;
    }
  }
  return changes;
}

export function applyExternalBody(view, host, body) {
  const before = view.state.doc.toString();
  const after = body.replace(/\r\n?/g, '\n');
  if (before === after) return;
  const changes = view.state.changes(edits(before, after));
  const snapshot = view.scrollSnapshot().map(changes);
  host.applyingExternal = true;
  try {
    view.dispatch({
      changes,
      effects: snapshot ? [snapshot] : [],
      annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
    });
  } finally {
    host.applyingExternal = false;
  }
}
