import {
  Bold,
  Circle,
  CircleCheck,
  CircleDot,
  CirclePause,
  CircleX,
  Code,
  Heading,
  Italic,
  Link as LinkIcon,
  List,
  ListChecks,
  ListOrdered,
  Quote,
  Strikethrough,
} from 'lucide-react';

export const statuses = [
  ['none', 'None', Circle],
  ['active', 'Active', CircleDot],
  ['onHold', 'On Hold', CirclePause],
  ['completed', 'Completed', CircleCheck],
  ['dropped', 'Dropped', CircleX],
];

export const formatting = [
  ['heading', 'Heading', Heading],
  ['bold', 'Bold', Bold],
  ['italic', 'Italic', Italic],
  ['strike', 'Strikethrough', Strikethrough],
  ['link', 'Link', LinkIcon],
  ['code', 'Inline code', Code],
  ['bullet', 'Bulleted list', List],
  ['numbered', 'Numbered list', ListOrdered],
  ['task', 'Task list', ListChecks],
  ['quote', 'Blockquote', Quote],
];

export const tableActions = [
  ['row-add', 'Add row'],
  ['col-add', 'Add column'],
  ['row-up', 'Move row up'],
  ['row-down', 'Move row down'],
  ['col-left', 'Move column left'],
  ['col-right', 'Move column right'],
  ['row-remove', 'Delete row'],
  ['col-remove', 'Delete column'],
  ['align', 'Change column alignment'],
];

export function decoded(str) {
  try {
    return decodeURIComponent(str);
  } catch {
    return str;
  }
}
