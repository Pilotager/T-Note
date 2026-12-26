'use strict';

// Shared source coordinates for the index, tasks, inspector and both search surfaces.
function* structure(lines) {
  let fence = '';
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i],
      line = i + 1;
    const m = raw.match(/^\s*([\x60]{3,}|~{3,})(.*)$/);
    if (m && !fence) {
      fence = m[1];
      yield { line, raw, kind: 'open', info: m[2] };
    } else if (m && m[1].startsWith(fence) && !m[2].trim()) {
      fence = '';
      yield { line, raw, kind: 'close' };
    } else if (fence) yield { line, raw, kind: 'code' };
    else {
      const heading = raw.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
      const task = raw.match(/^\s*(?:[-+*]|\d+[.)])\s+\[([ xX])\]\s+(.*)$/);
      if (heading) yield { line, raw, kind: 'heading', title: heading[2].trim(), level: heading[1].length };
      else if (task) yield { line, raw, kind: 'task', checked: task[1] !== ' ', text: task[2] };
      else yield { line, raw, kind: 'text' };
    }
  }
}
function countMarkdownTasks(body = '') {
  let total = 0,
    checked = 0;
  for (const entry of structure(String(body || '').split(/\r?\n/))) {
    if (entry.kind === 'task') {
      total++;
      if (entry.checked) checked++;
    }
  }
  return { total, checked };
}
module.exports = { structure, countMarkdownTasks };
