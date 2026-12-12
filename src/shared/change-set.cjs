'use strict';
function applyChanges(text, changes) {
  let cursor = 0,
    result = '';
  for (const [from, to, insert] of changes) {
    if (
      !Number.isInteger(from) ||
      !Number.isInteger(to) ||
      from < cursor ||
      to < from ||
      to > text.length ||
      typeof insert !== 'string'
    )
      throw Error('Invalid document change');
    result += text.slice(cursor, from) + insert;
    cursor = to;
  }
  return result + text.slice(cursor);
}
module.exports = { applyChanges };
