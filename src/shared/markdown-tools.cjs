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
