import { useEffect, useRef } from 'react';
import { fold } from '../../lib/bridge';
import { tr, feedback } from '../../lib/locale';
import { editors } from '../../../shared/projects.cjs';

// Load only visible paths, including newly mounted CodeMirror widgets.
// Multiple fences for one file share a lookup until the window regains focus.
export function useProjectFiles({ pane, project, note, mode, live, html, onAction, toast }) {
  const bookId = note?.bookId;
  const cache = useRef(new Map());
  useEffect(() => {
    cache.current.clear();
  }, [project, bookId, note?.id]);
  useEffect(() => {
    const root = pane.current;
    if (!root || !bookId || (!live && mode === 'edit')) return;
    let disposed = false;
    const seen = new WeakSet();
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
        if (!data || disposed || !el.isConnected) return;
        info.textContent = data.hash;
        info.title = tr('Latest commit') + ' · ' + data.subject;
      });
    }
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries)
        if (entry.isIntersecting) {
          observer.unobserve(entry.target);
          load(entry.target);
        }
    });
    function observe(el) {
      if (seen.has(el)) return;
      seen.add(el);
      observer.observe(el);
    }
    const selector = '[data-project-file]';
    root.querySelectorAll(selector).forEach(observe);
    const updates = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.matches(selector)) observe(node);
          node.querySelectorAll(selector).forEach(observe);
        }
    });
    const cm = root.querySelector('.cm-content');
    if (live && cm) updates.observe(cm, { childList: true, subtree: true });
    function refresh() {
      cache.current.clear();
      root.querySelectorAll(selector).forEach((el) => observer.observe(el));
    }
    window.addEventListener('focus', refresh);
    return () => {
      disposed = true;
      observer.disconnect();
      updates.disconnect();
      window.removeEventListener('focus', refresh);
    };
  }, [pane, project, bookId, note?.id, mode, live, html]);
  return (filename, line) => {
    if (!project) return onAction('project', { bookId });
    fold.system('project.open', { bookId, filename, line }).catch((e) => toast(feedback(e.message)));
  };
}
