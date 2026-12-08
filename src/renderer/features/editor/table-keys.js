import { Alignment, options, Point, TableEditor } from '@susisu/mte-kernel';
import { ChangeSet, EditorSelection } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';

// The table kernel operates on rows. Keep its intermediate edits in an immutable
// document and emit one CodeMirror transaction, so Undo restores the whole table.
class TableDocument {
  constructor(view) {
    this.view = view;
  }
  get doc() {
    return this.pending?.doc ?? this.view.state.doc;
  }
  get selection() {
    return this.pending?.selection ?? this.view.state.selection;
  }
  getLastRow() {
    return this.doc.lines - 1;
  }
  getLine(row) {
    return this.doc.line(row + 1).text;
  }
  acceptsTableEdit(row) {
    return !/^\s{4}\|/.test(this.getLine(row));
  }
  offset(point) {
    const line = this.doc.line(Math.min(this.doc.lines, Math.max(1, point.row + 1)));
    return line.from + Math.max(0, Math.min(line.length, point.column));
  }
  getCursorPosition() {
    const { head } = this.selection.main;
    const line = this.doc.lineAt(head);
    return new Point(line.number - 1, head - line.from);
  }
  setCursorPosition(point) {
    this.pending.selection = EditorSelection.single(this.offset(point));
  }
  setSelectionRange(range) {
    this.pending.selection = EditorSelection.single(this.offset(range.start), this.offset(range.end));
  }
  edit(from, to, insert) {
    const change = ChangeSet.of({ from, to, insert }, this.doc.length);
    this.pending.doc = change.apply(this.doc);
    this.pending.selection = this.selection.map(change);
    this.pending.changes = this.pending.changes.compose(change);
  }
  insertLine(row, text) {
    const append = row >= this.doc.lines,
      pos = append ? this.doc.length : this.doc.line(row + 1).from;
    this.edit(pos, pos, append ? '\n' + text : text + '\n');
  }
  deleteLine(row) {
    const line = this.doc.line(row + 1);
    this.edit(
      row === this.getLastRow() && row ? line.from - 1 : line.from,
      Math.min(this.doc.length, line.to + 1),
      '',
    );
  }
  replaceLines(start, end, lines) {
    const from = this.doc.line(start + 1).from,
      to = this.doc.line(end).to;
    this.edit(from, to, lines.join('\n'));
  }
  transact(callback) {
    const { state } = this.view;
    this.pending = { doc: state.doc, selection: state.selection, changes: ChangeSet.empty(state.doc.length) };
    try {
      callback();
      const { changes, selection } = this.pending;
      this.view.dispatch({
        changes,
        selection,
        scrollIntoView: true,
        userEvent: changes.empty ? 'select' : 'input.table',
      });
    } finally {
      this.pending = null;
    }
  }
}
const settings = options({});
const plugin = ViewPlugin.define((view) => new TableEditor(new TableDocument(view)));
export const tableKeyExtensions = [
  plugin,
  EditorView.editorAttributes.of((view) => ({
    class: view.plugin(plugin)?.cursorIsInTable(settings) ? 'table-editor-active' : '',
  })),
];
const operations = {
  'select-cell': ['selectCell'],
  'next-cell': ['nextCell'],
  'previous-cell': ['previousCell'],
  'next-row': ['nextRow'],
  escape: ['escape'],
  'move-left': ['moveFocus', 0, -1],
  'move-right': ['moveFocus', 0, 1],
  'move-up': ['moveFocus', -1, 0],
  'move-down': ['moveFocus', 1, 0],
  'align-left': ['alignColumn', Alignment.LEFT],
  'align-center': ['alignColumn', Alignment.CENTER],
  'align-right': ['alignColumn', Alignment.RIGHT],
  'align-none': ['alignColumn', Alignment.NONE],
  'move-row-up': ['moveRow', -1],
  'move-row-down': ['moveRow', 1],
  'move-column-left': ['moveColumn', -1],
  'move-column-right': ['moveColumn', 1],
  'delete-column': ['deleteColumn'],
  'delete-row': ['deleteRow'],
  'insert-column': ['insertColumn'],
  'insert-row': ['insertRow'],
  'add-column': ['addColumn'],
  'add-row': ['addRow'],
  format: ['format'],
  'format-all': ['formatAll'],
};
export function tableCommand(view, id) {
  const operation = operations[id],
    table = view?.plugin(plugin);
  if (!operation || !table || view.state.readOnly || !table.cursorIsInTable(settings)) return false;
  const [method, ...args] = operation;
  table[method](...args, settings);
  return true;
}
