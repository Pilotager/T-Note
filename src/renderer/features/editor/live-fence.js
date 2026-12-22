import { WidgetType } from '@codemirror/view';
import { hostFacet } from './cm-extensions';
import { parseFenceMeta, fenceLine } from '../../../shared/fence-meta.cjs';
import { extractInnerCode } from './cm-codeblock-helpers';
import { fold } from '../../lib/bridge';
import { tr } from '../../lib/locale';

export class LiveFence extends WidgetType {
  constructor(info, length) {
    super();
    this.info = info;
    this.length = length;
  }
  eq(other) {
    return other.info === this.info && other.length === this.length;
  }
  toDOM(view) {
    const { lang, meta } = parseFenceMeta(this.info);
    const filename = meta.filename || meta.file;
    const bar = document.createElement('span');
    bar.className = 'live-fence';
    const badge = document.createElement('span');
    badge.className = 'ed-fence-meta-badge';
    if (lang) badge.dataset.lang = lang.toLowerCase();
    badge.textContent = lang || tr('Plain text');
    bar.append(badge);
    if (filename) {
      const file = document.createElement('button');
      file.type = 'button';
      file.dataset.projectFile = filename;
      file.textContent = filename;
      file.onclick = () => view.state.facet(hostFacet)?.current?.openProjectFile(filename, fenceLine(meta));
      bar.append(file);
      const commit = document.createElement('span');
      commit.className = 'local-commit';
      bar.append(commit);
    }
    if (meta.line) bar.append('L' + meta.line);
    if (meta.commit || meta.branch) bar.append(' ' + (meta.branch || meta.commit.slice(0, 10)));
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'live-copy';
    copy.textContent = tr('Copy');
    copy.title = tr('Copy code block');
    copy.onclick = async () => {
      const state = view.state;
      const line = state.doc.lineAt(view.posAtDOM(bar));
      const text = extractInnerCode(state.sliceDoc(line.from, line.from + this.length));
      try {
        await fold.copyText(text);
        copy.textContent = '✓';
        setTimeout(() => (copy.textContent = tr('Copy')), 1000);
      } catch {}
    };
    bar.append(copy);
    return bar;
  }
  ignoreEvent(e) {
    return !!e.target.closest?.('button');
  }
}
