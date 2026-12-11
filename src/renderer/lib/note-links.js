import { tr } from './locale';

export function noteMarkdownLink(note, anchor = '') {
  const title = (note.title || tr('Untitled')).replace(/[\\\[\]]/g, '\\$&');
  const uri = 't-note://note/' + encodeURIComponent(note.id);
  return '[' + title + '](' + uri + (anchor ? '#' + encodeURIComponent(anchor) : '') + ')';
}

export function lineAnchor(start, end) {
  return start === end ? 'L' + start : 'L' + start + '-L' + end;
}
