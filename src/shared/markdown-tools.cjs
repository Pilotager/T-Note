'use strict';
const { createHash } = require('node:crypto');
const digest = (text) => createHash('sha256').update(text).digest('hex').slice(0, 20);
function scan(body = '') {
  const lines = body.split(/\r?\n/),
    headings = [],
    tasks = [];
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i],
      m = line.match(/^\s*([\x60]{3,}|~{3,})(.*)$/);
    if (m) {
      if (!fence) fence = m[1];
      else if (m[1].startsWith(fence) && !m[2].trim()) fence = null;
      continue;
    }
    if (fence) continue;
    const heading = line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) headings.push({ line: i + 1, title: heading[2], level: heading[1].length });
    const task = line.match(/^\s*(?:[-+*]|\d+[.)])\s+\[([ xX])\]\s+(.+)$/);
    if (task)
      tasks.push({
        line: i + 1,
        text: task[2],
        checked: task[1] !== ' ',
        due: task[2].match(/(?:^|\s)@(\d{4}-\d\d-\d\d)\b/)?.[1] || '',
        hash: digest(line),
      });
  }
  const parents = [];
  for (const h of headings) {
    while (parents.length && parents.at(-1).level >= h.level) parents.pop().end = h.line - 1;
    parents.push(h);
  }
  for (const h of parents) h.end = lines.length;
  return { headings, tasks, lines };
}
function section(body, p) {
  const { headings, lines } = scan(body);
  const options = headings.filter((h) => (p.line ? h.line === p.line : h.title === p.heading));
  if (options.length !== 1) throw Error('Select a unique heading or provide its line number.');
  const h = options[0],
    content = lines.slice(h.line, h.end).join('\n');
  return { ...h, content };
}
function changeSection(body, p) {
  const h = section(body, p);
  if (typeof p.content !== 'string') throw Error('Provide section content.');
  const lines = body.split(/\r?\n/);
  lines.splice(h.line, h.end - h.line, ...p.content.split(/\r?\n/));
  return lines.join(body.includes('\r\n') ? '\r\n' : '\n');
}
function toggle(body, p) {
  const { tasks, lines } = scan(body);
  const task = tasks.find((t) => t.line === p.line);
  if (!task || (p.hash && task.hash !== p.hash)) throw Error('Task changed. Refresh before editing.');
  const mark = (p.checked ?? !task.checked) ? 'x' : ' ';
  lines[p.line - 1] = lines[p.line - 1].replace(/\[[ xX]\]/, '[' + mark + ']');
  return lines.join(body.includes('\r\n') ? '\r\n' : '\n');
}
function dateKey(d = new Date()) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
module.exports = { scan, toggle, digest, section, changeSection, dateKey };

// The link contains no original text. A digest identifies the selected lines
// even after their line numbers shift. Ambiguous matches must never be guessed.
function makeReference(n, range) {
  const m = /^L(\d+)(?:-L?(\d+))?$/.exec(range);
  if (!m) throw Error('Select a passage first.');
  const a = Number(m[1]) - 1,
    b = Number(m[2] || m[1]),
    lines = n.body.split(/\r?\n/);
  if (a < 0 || b <= a || b > lines.length) throw Error('Invalid selection.');
  const first = digest(lines[a]),
    hash = digest(lines.slice(a, b).join('\n'));
  return 'P' + first + '-' + hash + '-' + (a + 1) + '-' + (b - a) + '-v' + n.version;
}
function resolveReference(n, anchor) {
  const m = /^P([0-9a-f]{20})-([0-9a-f]{20})-(\d+)-(\d+)-v(\d+)$/.exec(anchor);
  if (!m) throw Error('Invalid reference.');
  const lines = n.body.split(/\r?\n/),
    count = Number(m[4]),
    old = Number(m[3]) - 1;
  if (!count || count > lines.length) throw Error('Referenced text changed.');
  const valid = (i) =>
    i >= 0 && i + count <= lines.length && digest(lines.slice(i, i + count).join('\n')) === m[2];
  let index = old;
  if (!valid(old) || n.version !== Number(m[5])) {
    const matches = [];
    for (let i = 0; i <= lines.length - count; i++) {
      if (digest(lines[i]) === m[1] && valid(i)) matches.push(i);
      if (matches.length > 1) break;
    }
    if (matches.length !== 1) throw Error('Referenced text changed or is ambiguous.');
    index = matches[0];
  }
  return {
    anchor: 'L' + (index + 1) + '-L' + (index + count),
    text: lines.slice(index, index + count).join('\n'),
    moved: index !== old,
    changed: n.version !== Number(m[5]),
  };
}
module.exports.makeReference = makeReference;
module.exports.resolveReference = resolveReference;
