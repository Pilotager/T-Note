import { Prec } from '@codemirror/state';
import { EditorView, GutterMarker, ViewPlugin, gutter } from '@codemirror/view';
import { moveCompletionSelection } from '@codemirror/autocomplete';
import { Vim, getCM, vim } from '@replit/codemirror-vim';
import { fold } from '../../lib/bridge';
import { parseVimMappings, scrollVimPreview } from '../../lib/vim-mappings';
import { hostFacet } from './cm-extensions';

export { parseVimMappings, scrollVimPreview };

const runHost = (cm, name, args) => cm.cm6.state.facet(hostFacet)?.current.onAction?.(name, args);
const nextCompletion = moveCompletionSelection(true);
const prevCompletion = moveCompletionSelection(false);

Vim.defineEx('write', 'w', (cm) => runHost(cm, 'workspace-command', { command: 'core:save-note' }));
Vim.defineEx('next', 'n', (cm) => runHost(cm, 'nextNote'));
Vim.defineEx('prev', '', (cm) => runHost(cm, 'prevNote'));
Vim.defineEx('preview', 'p', (cm) => runHost(cm, 'togglePreview'));
Vim.defineEx('side-by-side', 'side', (cm) => runHost(cm, 'toggleSplit'));
Vim.defineEx('cmd', 'cmd', (cm, params) => {
  const command = params.args?.join(' ').trim();
  if (command) runHost(cm, 'workspace-command', { command });
});
Vim.defineAction('t-note-next-completion', (cm) => nextCompletion(cm.cm6));
Vim.defineAction('t-note-prev-completion', (cm) => prevCompletion(cm.cm6));
Vim.defineAction('t-note-inline-code', (cm) => cm.cm6.state.facet(hostFacet)?.current.command('code'));
Vim.mapCommand('<C-n>', 'action', 't-note-next-completion', {}, { context: 'insert' });
Vim.mapCommand('<C-p>', 'action', 't-note-prev-completion', {}, { context: 'insert' });
Vim.mapCommand('`', 'action', 't-note-inline-code', {}, { context: 'visual' });

let installed = [];
let mappingSource = '';

function applyMappings(source, report) {
  source = source || '';
  if (source === mappingSource) return;
  mappingSource = source;
  let next;
  try {
    next = parseVimMappings(source);
  } catch (error) {
    report?.(error.message);
    return;
  }
  for (const m of [...installed].reverse()) Vim.unmap(m.from, m.mode);
  installed = [];
  for (const m of next) {
    (m.recursive ? Vim.map : Vim.noremap)(m.from, m.to, m.mode);
    installed.push(m);
  }
}

const modeClasses = ['normal', 'visual', 'insert', 'replace'].map((name) => 'vim-mode-' + name);

// Each note starts a fresh Vim buffer. Only the unnamed and last-yank registers carry over.
const bindings = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.view = view;
      this.cm = getCM(view);
      const old = Vim.getRegisterController();
      Vim.resetVimGlobalState_();
      this.registers = Vim.getRegisterController();
      const unnamed = old.unnamedRegister;
      this.registers.getRegister().setText(unnamed.toString(), unnamed.linewise, unnamed.blockwise);
      if (old.registers['0']) this.registers.registers['0'] = old.registers['0'];
      this.push = this.registers.pushText;
      this.get = this.registers.getRegister;
      const self = this;
      // Reading the system clipboard on editor mount can prompt on macOS. Consult it on
      // actual unnamed-register access, and keep named/black-hole operations local.
      this.registers.getRegister = function (name) {
        const register = self.get.call(this, name);
        if (!self.pushing && (!name || name === '"') && self.clipboardEnabled()) {
          const text = fold.readClipboard();
          if (text && register.toString() !== text) {
            register.setText(text, text.includes('\n'), false);
            self.get.call(this, '0').setText(text, text.includes('\n'), false);
          }
        }
        return register;
      };
      this.registers.pushText = function (name, operation, text, linewise, blockwise) {
        self.pushing = true;
        try {
          self.push.call(this, name, operation, text, linewise, blockwise);
        } finally {
          self.pushing = false;
        }
        if (!name && self.clipboardEnabled()) {
          fold.system('copy', { text }).catch((e) => self.getApi()?.current?.vimMessage?.(e.message));
        }
      };
      this.setMode = ({ mode, subMode }) => {
        const name = modeClasses.includes('vim-mode-' + mode) ? mode : 'normal';
        view.dom.classList.remove(...modeClasses);
        view.dom.classList.add('vim-mode-' + name);
        view.dom.dataset.vimMode = name;
        if (subMode) view.dom.dataset.vimSubmode = subMode;
        else delete view.dom.dataset.vimSubmode;
      };
      this.setMode({ mode: this.cm.state.vim?.mode || 'normal' });
      this.cm.on('vim-mode-change', this.setMode);
      const api = this.getApi();
      applyMappings(api?.current?.prefs?.vimMappings, api?.current?.vimMessage);
    }
    getApi() {
      return this.view.state.facet(hostFacet);
    }
    clipboardEnabled() {
      return this.getApi()?.current?.prefs?.vimUseSystemClipboard !== false && fold.hasClipboardReader();
    }
    update() {
      const api = this.getApi();
      applyMappings(api?.current?.prefs?.vimMappings, api?.current?.vimMessage);
    }
    destroy() {
      this.registers.pushText = this.push;
      this.registers.getRegister = this.get;
      this.cm.off('vim-mode-change', this.setMode);
      this.view.dom.classList.remove(...modeClasses);
      delete this.view.dom.dataset.vimMode;
      delete this.view.dom.dataset.vimSubmode;
    }
  },
);

const vimModeAttributes = EditorView.editorAttributes.of((view) => ({
  class: 'vim-mode-' + (view.dom.dataset.vimMode || 'normal'),
}));

export function vimExtensions() {
  return [Prec.highest(vim()), bindings, vimModeAttributes];
}

class Distance extends GutterMarker {
  constructor(value) {
    super();
    this.value = value;
  }
  eq(other) {
    return this.value === other.value;
  }
  toDOM() {
    return document.createTextNode(String(this.value));
  }
}
export const relativeNumbers = gutter({
  class: 'cm-lineNumbers',
  lineMarker(view, line) {
    const n = view.state.doc.lineAt(line.from).number;
    const cursor = view.state.doc.lineAt(view.state.selection.main.head).number;
    return new Distance(n === cursor ? n : Math.abs(n - cursor));
  },
  lineMarkerChange: (update) => update.selectionSet || update.docChanged,
  initialSpacer: (view) => new Distance(view.state.doc.lines),
  updateSpacer: (_, update) => new Distance(update.state.doc.lines),
});

// A saved EditorState can outlive its EditorView. Vim's dialog DOM belongs to the
// old view; carrying only its visible bit into a new view leaves an empty command line.
export function closeTransientVimPanel(view) {
  const cm = getCM(view);
  if (!cm || !cm.state.dialog) return;
  cm.state.dialog = null;
  cm.signal('dialog');
}
