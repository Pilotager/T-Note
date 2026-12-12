import React, { useState, useEffect } from 'react';
import { Dialog } from '../../components/Dialogs';
import { fold } from '../../lib/bridge';
import { tr } from '../../lib/locale';
export default function Health({ reveal, command, onClose }) {
  const [report, set] = useState(null),
    [error, fail] = useState('');
  async function inspect(rebuild = false) {
    set(null);
    fail('');
    try {
      if (rebuild) await command('library.reindex');
      set(await fold.command('library.health'));
    } catch (e) {
      fail(e.message);
    }
  }
  useEffect(() => {
    inspect();
  }, []);
  return (
    <Dialog wide title="Library Health" onClose={onClose}>
      <div className="work-panel">
        {error ? (
          <p role="alert">{error}</p>
        ) : !report ? (
          <p>{tr('Checking library…')}</p>
        ) : (
          <>
            <div className="work-results">
              {Object.entries({
                sqlite: 'SQLite',
                foreignKeys: 'Invalid relations',
                badCounts: 'Task count mismatches',
                unindexed: 'Unindexed notes',
                orphans: 'Unreferenced attachments',
                missing: 'Missing attachments',
                duplicates: 'Duplicate bodies',
                broken: 'Broken links',
              }).map(([k, label]) => (
                <div key={k} className="work-row">
                  <b>{tr(label)}</b> {Array.isArray(report[k]) ? report[k].length : report[k]}
                </div>
              ))}
              {[...report.duplicates, ...report.broken, ...report.missing].map((n, i) => (
                <div className="work-row" key={i}>
                  {typeof n === 'string' ? (
                    <small>{n}</small>
                  ) : (
                    <button
                      onClick={() => {
                        onClose();
                        reveal(n.id);
                      }}
                    >
                      {n.title || tr('Untitled')}
                      <small>{n.other || n.targetId}</small>
                    </button>
                  )}
                </div>
              ))}
            </div>
            <button onClick={() => inspect(true)}>{tr('Rebuild indexes and check again')}</button>
          </>
        )}
      </div>
    </Dialog>
  );
}
