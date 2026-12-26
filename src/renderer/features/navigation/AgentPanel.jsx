import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Activity, ChevronRight, Eye, FilePenLine, Folder, History, ListChecks } from 'lucide-react';
import { fold } from '../../lib/bridge';
import { getLocale, tr } from '../../lib/locale';
import { MotionSurface } from '../../components/MotionSurfaces';
import { formatRelativeTime, notebookPath } from './helpers';
import { activityLabel } from '../../lib/agent-activity';

function groupActivity(activity, sessions, db) {
  const groups = new Map();
  const live = new Set(sessions.map((s) => s.sessionKey));
  const notes = new Map(db.notes.map((n) => [n.id, n]));
  function group({ sessionKey, client, workspace }) {
    const key = sessionKey || 'untracked-' + client;
    if (!groups.has(key))
      groups.set(key, { key, client, workspace, sessionKey, connected: live.has(key), projects: new Map() });
    return groups.get(key);
  }
  for (const event of activity) {
    const { projects } = group(event);
    const note = notes.get(event.id);
    const book = note?.bookId || '';
    if (!projects.has(book))
      projects.set(book, {
        label: book ? notebookPath(db.books, book) : tr('Library'),
        entries: [],
        seen: new Set(),
      });
    const project = projects.get(book);
    project.entries.push({ event, note, latest: !project.seen.has(event.id) });
    project.seen.add(event.id);
  }
  for (const session of sessions) group(session);
  return [...groups.values()].sort((a, b) => Number(b.connected) - Number(a.connected));
}

function ActivityEntry({ event, note, latest, summary, pending, action }) {
  const operation = activityLabel(event);
  const label = note?.title || (note ? tr('Untitled') : tr('Unavailable note'));
  const Icon = event.action === 'read_note' || event.action === 'get_attachment' ? Eye : FilePenLine;
  const progress = latest && summary?.taskCount > 0;
  const choices = latest && summary?.undecided > 0;
  return (
    <MotionSurface effect="agentEntry" className="agent-entry">
      <button
        className="agent-event"
        disabled={!note}
        title={[label, operation, new Date(event.time).toLocaleString(getLocale())].join(' · ')}
        onClick={() => action('open', { id: event.id, anchor: event.anchor })}
      >
        <Icon size={13} className={Icon === Eye ? 'read' : 'write'} />
        <span className="agent-entry-title">{label}</span>
        <span className="agent-operation">
          {operation}
          {event.line ? ' · L' + event.line : ''}
        </span>
        <time>{formatRelativeTime(event.time)}</time>
      </button>
      {(progress || choices || pending) && (
        <div className="agent-entry-meta">
          {progress && (
            <span title={tr('Progress')}>
              <ListChecks size={13} />
              {summary.checkedTaskCount}/{summary.taskCount}
            </span>
          )}
          {choices && (
            <button
              className="agent-decide"
              onClick={() => action('openDecision', { id: event.id, line: summary.line })}
            >
              {tr('{n} pending', { n: summary.undecided })}
            </button>
          )}
          {pending && (
            <button className="agent-review" onClick={() => action('review', { reviewId: event.reviewId })}>
              {tr('Review')}
            </button>
          )}
        </div>
      )}
    </MotionSurface>
  );
}

export function AgentPanel({ activity, sessions, db, action }) {
  const [open, setOpen] = useState(false);
  const [overview, setOverview] = useState({ count: 0, pending: [], notes: [] });
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      fold
        .command('agent.overview', {
          ids: open ? [...new Set(activity.map((e) => e.id))] : [],
          reviews: open ? activity.map((e) => e.reviewId).filter(Boolean) : [],
        })
        .then((data) => {
          if (active) setOverview(data);
        })
        .catch(() => {});
    }, 60);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, activity, db.notes]);
  const groups = useMemo(
    () => (open ? groupActivity(activity, sessions, db) : []),
    [open, activity, sessions, db],
  );
  const summaries = new Map(overview.notes.map((n) => [n.id, n]));
  const pending = new Set(overview.pending);
  if (!open && !overview.count && !(db.prefs.showAgentSessions && (activity.length || sessions.length)))
    return null;
  return (
    <MotionSurface effect="accordion" className="agent-section">
      <button
        className="agent-status"
        aria-controls="agent-panel"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Activity
          key={activity[0]?.eventId || 'idle'}
          size={14}
          className={activity.length ? 'agent-pulse' : ''}
        />
        <span>{tr(!open && overview.count ? 'Review AI Changes' : 'Agent activity')}</span>
        {(open || db.prefs.showAgentSessions) && sessions.length > 0 && (
          <small className="agent-connected">{tr('{n} live', { n: sessions.length })}</small>
        )}
        {!open && overview.count > 0 && <b title={tr('Review AI Changes')}>{overview.count}</b>}
        <ChevronRight size={13} className="agent-chevron" />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <MotionSurface id="agent-panel" effect="agentPanel" className="agent-panel">
            {groups.length > 0 && (
              <div className="agent-history">
                {groups.map((group) => (
                  <section key={group.key} className="agent-session">
                    <header>
                      <i
                        className={group.connected ? 'live' : ''}
                        title={tr(group.connected ? 'Connected' : 'Recent activity')}
                      />
                      <strong title={group.client}>
                        {group.client}
                        {group.workspace && ' · ' + group.workspace}
                      </strong>
                      <small>
                        {group.sessionKey ? '#' + group.sessionKey.slice(0, 4) : tr('No session')}
                      </small>
                    </header>
                    {!group.projects.size && <p>{tr('No note activity yet')}</p>}
                    {[...group.projects].map(([id, project]) => (
                      <div className="agent-project" key={id}>
                        <div className="agent-project-name" title={project.label}>
                          <Folder size={12} />
                          <span>{project.label}</span>
                        </div>
                        {project.entries.map((entry) => (
                          <ActivityEntry
                            key={entry.event.eventId}
                            {...entry}
                            summary={summaries.get(entry.event.id)}
                            pending={pending.has(entry.event.reviewId)}
                            action={action}
                          />
                        ))}
                      </div>
                    ))}
                  </section>
                ))}
              </div>
            )}
            <footer>
              <button onClick={() => action('review')} disabled={!overview.count}>
                {tr('To review · {n}', { n: overview.count })}
              </button>
              <button onClick={() => action('agentActivity')} disabled={!activity.length}>
                <History size={13} />
                {tr('History')}
              </button>
            </footer>
          </MotionSurface>
        )}
      </AnimatePresence>
    </MotionSurface>
  );
}
