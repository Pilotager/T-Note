export const lessons = [
  {
    id: 'browse',
    name: 'Open a note',
    description: 'Choose any note in the list to read it in the editor.',
    selector: '.notepane [data-note-id]',
    event: 'click',
  },
  {
    id: 'split',
    name: 'Preview while writing',
    description: 'Click Side-by-side to see the Markdown source and its rendered preview together.',
    selector: '.ed-modes button[data-view="split"]',
    event: 'click',
  },
  {
    id: 'find',
    name: 'Find a note',
    description: 'Enter a word in the note list search box to filter your notes.',
    selector: '#note-search',
    event: 'input',
  },
  {
    id: 'sidebar',
    name: 'Toggle the sidebar',
    description: 'Click the sidebar button to change how much space is available for the editor.',
    selector: '.sidebar-toggle',
    event: 'click',
  },
];

export const dockLabels = {
  browse: 'Open a note from the note list',
  split: 'Preview a note beside its Markdown source',
  find: 'Find a note by searching the list',
  sidebar: 'Show or hide the workspace sidebar',
};
