import React from 'react';
import { motion, useIsPresent } from 'motion/react';
import { useReducedWorkspaceMotion } from '../../components/MotionSurfaces';

export const initDB = { notes: [], books: [], tags: [], prefs: {} };

export const commandCatalog = [
  ['conflicts', 'Resolve Conflicts'],
  ['health', 'Library Health'],
  ['connections', 'Note Connections'],
  ['referencePack', 'Prepare AI References'],
  ['toolbar', 'Customize Formatting Toolbar'],
  ['writing', 'Writing Preferences'],
  ['pasteTable', 'Paste CSV or TSV as Table'],
  ['insertDecision', 'Insert decision…'],
  ['project', 'Git project…'],
  ['codeLanguage', 'Change Code Language'],
  ['codeNumbers', 'Toggle Code Line Numbers'],
  ['wrapCode', 'Toggle Code Wrapping'],
  ['livePreview', 'Live Preview'],
  ['captureClipboard', 'Toggle Auto-Paste in Quick Capture'],
  ['clearSearchHistory', 'Clear Search History'],
  ['recent', 'Recent Notes'],
  ['removeView', 'Remove Saved Search'],
  ['views', 'Smart Notebooks'],
  ['saveView', 'Save Search'],
  ['replaceLibrary', 'Replace Across Notes'],
  ['agentActivity', 'Agent Activity'],
  ['review', 'Review AI Changes'],
  ['removeTemplate', 'Remove Template'],
  ['fromTemplate', 'New Note from Template'],
  ['saveTemplate', 'Save Note as Template'],
  ['dailyOptions', 'Daily Note Settings'],
  ['daily', 'Open Daily Note'],
  ['tasks', 'Task Center'],
  ['newNote', 'New Note', '⌘ N'],
  ['quickCapture', 'Quick Capture…'],
  ['pinTab', 'Pin Current Note as Tab', '⌘ T'],
  ['newBook', 'New Notebook…'],
  ['globalSearch', 'Search All Notes…', '⌘ ⌥ ⇧ F'],
  ['filter', 'Filter Current List…'],
  ['sidebar', 'Toggle Sidebar', '⌘ /'],
  ['focus', 'Toggle Distraction Free Mode', '⌘ ⇧ D'],
  ['togglePreview', 'Toggle Preview', '⌘ E'],
  ['toggleSplit', 'Toggle Side by Side', '⌘ P'],
  ['outline', 'Show Table of Contents'],
  ['inspector', 'Toggle Inspector', '⌘ ⇧ I'],
  ['duplicate', 'Duplicate Note', '⌘ D'],
  ['pin', 'Pin or Unpin Note'],
  ['move', 'Move to Notebook…'],
  ['setTags', 'Add Tags…'],
  ['setStatus', 'Change Status…'],
  ['history', 'Revision History…'],
  ['copyLink', 'Copy Note Link'],
  ['copyAIReference', 'Copy Note Reference for AI'],
  ['backlinks', 'Linked to This Note'],
  ['export', 'Export Note…'],
  ['pdf', 'Save Note as PDF…'],
  ['importHtml', 'Import HTML Files…'],
  ['extractSelection', 'New Note from Selection'],
  ['pastePlain', 'Paste as Plain Text', '⌘ ⌥ ⇧ V'],
  ['zoomIn', 'Zoom In', '⌘ +'],
  ['zoomOut', 'Zoom Out', '⌘ -'],
  ['zoomReset', 'Reset Zoom', '⌘ 0'],
  ['ai', 'Edit with AI…'],
  ['trash', 'Move to Trash'],
  ['stats', 'Activity Stats'],
  ['gettingStarted', 'Getting Started…'],
  ['preferences', 'Preferences…', '⌘ ,'],
];

export function savedLayout() {
  try {
    return JSON.parse(localStorage.getItem('t-note-layout') || '{}');
  } catch {
    return {};
  }
}

export function focusListNote(noteId, index) {
  const list = document.querySelector('.note-scroll');
  if (!list) return;
  const selector = noteId ? '[data-note-id="' + CSS.escape(noteId) + '"]' : '.note-row.selected';
  const focus = () => {
    const row = list.querySelector(selector) || list.querySelector('.note-row');
    if (row) {
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'nearest' });
    } else list.focus();
  };
  if (list.dataset.rowHeight && index >= 0 && !list.querySelector(selector)) {
    list.scrollTop = Number(list.dataset.rowHeight) * index;
    requestAnimationFrame(() => requestAnimationFrame(focus));
  } else focus();
}

export function PaneSlot({ ref, width, children }) {
  const present = useIsPresent();
  const reduced = useReducedWorkspaceMotion();
  return (
    <motion.div
      ref={ref}
      className="pane-slot"
      // Native window drag regions must follow layout coordinates, not compositor transforms.
      // Keep child widths fixed and slide the entire pane out of flow with its margin.
      style={{ '--pane-offset': -width + 'px' }}
      initial={reduced ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={reduced ? undefined : { opacity: 0 }}
      transition={{ duration: reduced ? 0 : 0.16, ease: [0.2, 0.7, 0.2, 1] }}
      inert={!present}
      aria-hidden={present ? undefined : true}
    >
      {children}
    </motion.div>
  );
}
