'use strict';

// A decision is a closed, top-level Markdown fence. Invalid or unfinished
// blocks remain ordinary code, so a preview action can never discard extra text.
function decisionFromFence(token, lines) {
  if (token.type !== 'fence' || token.level !== 0 || token.info.trim() !== 'decision') return null;
  const [start, end] = token.map;
  const close = lines[end - 1]?.trim();
  if (!close?.startsWith(token.markup) || !/^(`+|~+)$/.test(close)) return null;
  const rows = token.content
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const question = rows.shift();
  const reason = rows.at(-1)?.match(/^reason:\s*(.*)$/i);
  if (reason) rows.pop();
  if (!question || rows.length < 2) return null;
  const options = [];
  let selected = null;
  for (const row of rows) {
    const match = /^- \[([ xX])\]\s+(.+)$/.exec(row);
    if (!match) return null;
    if (match[1] !== ' ') {
      if (selected !== null) return null;
      selected = match[2];
    }
    options.push(match[2]);
  }
  if (new Set(options).size !== options.length) return null;
  return { line: start + 1, end, question, options, selected, reason: reason?.[1] || '' };
}

function decisionContent({ question, options, selected = null, reason = '' }) {
  return [
    question,
    ...options.map((option) => (option === selected ? '- [x] ' : '- [ ] ') + option),
    ...(reason ? ['Reason: ' + reason] : []),
  ].join('\n');
}

module.exports = { decisionFromFence, decisionContent };
