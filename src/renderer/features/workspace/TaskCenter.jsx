import React, { useEffect, useState } from 'react';
import { Dialog } from '../../components/Dialogs';
import { fold } from '../../lib/bridge';
import { tr } from '../../lib/locale';
export default function TaskCenter({ db, command, reveal, onClose, prefs }) {
  const [tasks, set] = useState([]),
    [view, group] = useState('Unfinished'),
    [book, filter] = useState(''),
    [tag, label] = useState(''),
    [error, fail] = useState('');
  const now = new Date(),
    today = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
    ].join('-');
  useEffect(() => {
    let live = true;
    fold
      .command('task.list')
      .then((list) => {
        if (live) set(list);
      })
      .catch((e) => fail(e.message));
    return () => {
      live = false;
    };
  }, [db.notes]);
  const ids = new Set(db.notes.filter((n) => !tag || n.tagIds.includes(tag)).map((n) => n.id));
  const rows = tasks.filter((t) => (!book || t.bookId === book) && ids.has(t.id));
  const groups = {
    Unfinished: (t) => !t.checked,
    Today: (t) => !t.checked && t.due === today,
    Overdue: (t) => !t.checked && t.due && t.due < today,
    Upcoming: (t) => !t.checked && t.due > today,
    Unscheduled: (t) => !t.checked && !t.due,
    Completed: (t) => t.checked,
  };
  const visible = rows.filter(groups[view]).sort((a, b) => (a.due || 'z').localeCompare(b.due || 'z'));
  return (
    <Dialog title="Task Center" wide onClose={onClose}>
      <div className="work-panel">
        <div className="work-controls">
          <select aria-label={tr('Notebook')} value={book} onChange={(e) => filter(e.target.value)}>
            <option value="">{tr('All notebooks')}</option>
            {db.books.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <select aria-label={tr('Tags')} value={tag} onChange={(e) => label(e.target.value)}>
            <option value="">{tr('All tags')}</option>
            {db.tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <label>
            <input
              type="checkbox"
              checked={!!db.prefs.taskReminders}
              onChange={(e) => prefs({ taskReminders: e.target.checked })}
            />{' '}
            {tr('Due reminders')}
          </label>
        </div>
        <div className="work-controls">
          <select aria-label={tr('Task filter')} value={view} onChange={(e) => group(e.target.value)}>
            {Object.keys(groups).map((k) => (
              <option key={k} value={k}>
                {tr(k)} · {rows.filter(groups[k]).length}
              </option>
            ))}
          </select>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="work-results">
          {visible.map((t) => (
            <div className="work-row" key={t.id + ':' + t.line}>
              <input
                aria-label={t.text}
                type="checkbox"
                checked={t.checked}
                onChange={async (e) => {
                  try {
                    fail('');
                    await command('task.toggle', {
                      ...t,
                      checked: e.target.checked,
                      expectedVersion: t.version,
                    });
                  } catch (err) {
                    fail(err.message);
                    set(await fold.command('task.list'));
                  }
                }}
              />
              <button
                onClick={() => {
                  onClose();
                  reveal(t.id, 'L' + t.line);
                }}
              >
                <strong>{t.text}</strong>
                <small>
                  {t.title || tr('Untitled')} · L{t.line}
                </small>
              </button>
            </div>
          ))}
          {!visible.length && <p>{tr('No tasks in this view')}</p>}
        </div>
      </div>
    </Dialog>
  );
}
