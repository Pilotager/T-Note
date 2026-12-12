export function delimitedTable(text) {
  const separator = text.includes('\t') ? '\t' : ',';
  const rows = [];
  let row = [],
    field = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' && (quoted || !field)) {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && c === separator) {
      row.push(field);
      field = '';
    } else if (!quoted && (c === '\n' || c === '\r')) {
      row.push(field);
      rows.push(row);
      field = '';
      row = [];
      if (c === '\r' && text[i + 1] === '\n') i++;
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  if (quoted || rows.length < 2 || rows[0].length < 2 || rows.some((r) => r.length !== rows[0].length))
    return null;
  rows.splice(
    1,
    0,
    rows[0].map(() => '---'),
  );
  return serializeTable(rows);
}
export function serializeTable(rows) {
  return rows
    .map(
      (row) =>
        '| ' + row.map((text) => text.replace(/(?<!\\)\|/g, '\\|').replace(/\r?\n/g, ' ')).join(' | ') + ' |',
    )
    .join('\n');
}
