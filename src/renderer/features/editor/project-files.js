import { useEffect, useRef } from 'react';
import { fold } from '../../lib/bridge';
import { tr, feedback } from '../../lib/locale';
import { editors } from '../../../shared/projects.cjs';

// Fetch commit history on demand. Event delegation covers new CodeMirror widgets.
// Multiple fences for one file share a lookup until the window regains focus.
export function useProjectFiles({ pane, project, note, mode, live, onAction, toast }) {
  const bookId = note?.bookId;
  const cache = useRef(new Map());
  useEffect(() => {
    cache.current.clear();
  }, [project, bookId, note?.id]);
  useEffect(() => {
    const root = pane.current;
    if (!root || !bookId || (!live && mode === 'edit')) return;
    let disposed = false;
    function load(el) {
      const filename = el.dataset.projectFile;
      const info = el.parentElement?.querySelector('.local-commit');
      el.title = project ? tr('Open in {editor}', { editor: editors[project.editor] }) : tr('Git project…');
      if (!info) return;
      info.textContent = '';
      info.title = '';
      if (!project) return;
      const pending =
        cache.current.get(filename) || fold.system('project.commit', { bookId, filename }).catch(() => null);
      cache.current.set(filename, pending);
      pending.then((data) => {
        if (!data || disposed || !el.isConnected || cache.current.get(filename) !== pending) return;
        info.textContent = data.hash;
        info.title = tr('Latest commit') + ' · ' + data.subject;
      });
    }
    const selector = '[data-project-file]';
    function inspect(event) {
      const el = event.target.closest?.(selector);
      if (el) load(el);
    }
    function refresh() {
      cache.current.clear();
      root.querySelectorAll('.local-commit').forEach((el) => {
        el.textContent = '';
        el.title = '';
      });
    }
    if (!project) refresh();
    root.addEventListener('pointerover', inspect);
    root.addEventListener('focusin', inspect);
    window.addEventListener('focus', refresh);
    return () => {
      disposed = true;
      root.removeEventListener('pointerover', inspect);
      root.removeEventListener('focusin', inspect);
      window.removeEventListener('focus', refresh);
    };
  }, [pane, project, bookId, note?.id, mode, live]);
  return (filename, line) => {
    if (!project) return onAction('project', { bookId });
    fold.system('project.open', { bookId, filename, line }).catch((e) => toast(feedback(e.message)));
  };
}
