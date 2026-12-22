import React, { useState } from 'react';
import { FolderGit2 } from 'lucide-react';
import { Dialog } from '../../components/Dialogs';
import { fold } from '../../lib/bridge';
import { feedback, tr } from '../../lib/locale';
import { notebookPath } from '../../lib/notebooks';
import { editors } from '../../../shared/projects.cjs';

export function ProjectDialog({ bookId, books, link, onClose }) {
  const [editor, setEditor] = useState(link?.editor || 'vscode');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inherited = link && link.bookId !== bookId;
  async function run(command) {
    setBusy(true);
    setError('');
    try {
      if ((await fold.system('project.' + command, { bookId, editor })) !== false) onClose();
    } catch (e) {
      setError(feedback(e.message));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="Git project…" onClose={onClose}>
      <div className="fieldform project-form">
        <strong>
          <FolderGit2 size={16} />
          {notebookPath(books, bookId)}
        </strong>
        {link && (
          <p>
            {inherited && tr('Inherited from {book}', { book: notebookPath(books, link.bookId) })}
            <code>{link.root}</code>
          </p>
        )}
        <p>
          {tr('Link this notebook and its children to a local Git repository. The path stays on this Mac.')}
        </p>
        <label>
          {tr('Code editor')}
          <select value={editor} onChange={(e) => setEditor(e.target.value)}>
            {Object.entries(editors).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <p>{tr('Use a path relative to the repository in the code fence.')}</p>
        <code>{'```ts filename="src/index.ts" line=12-28'}</code>
        {error && <p role="alert">{error}</p>}
        <footer>
          {link && !inherited && (
            <button disabled={busy} onClick={() => run('unlink')}>
              {tr('Unlink')}
            </button>
          )}
          <button disabled={busy} className={link ? '' : 'primary'} onClick={() => run('link')}>
            {tr('Choose repository…')}
          </button>
          {link && (
            <button
              disabled={busy || link.editor === editor}
              className="primary"
              onClick={() => run('editor')}
            >
              {tr('Save changes')}
            </button>
          )}
        </footer>
      </div>
    </Dialog>
  );
}
