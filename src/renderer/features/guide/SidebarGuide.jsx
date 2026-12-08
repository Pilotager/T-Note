import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Rocket } from 'lucide-react';
import { tr } from '../../lib/locale';
import { MotionSurface } from '../../components/MotionSurfaces';
import { dockLabels, lessons } from './lessons';
import { GoalBurst, Percentage } from './GuideVisuals';

const enterGoal = {
  height: { duration: 0.25, delay: 0.15, ease: 'easeInOut' },
  opacity: { duration: 0.15, delay: 0.4 },
};
const leaveGoal = { ...enterGoal, opacity: { duration: 0.15 } };
const goalMotion = {
  initial: { height: 0, opacity: 0, overflow: 'hidden' },
  animate: { height: 'auto', opacity: 1, transition: enterGoal, transitionEnd: { overflow: 'visible' } },
  exit: { height: 0, opacity: 0, overflow: 'hidden', transition: leaveGoal },
};

// The guide is created by Help. Follow the real sidebar across workspace/focus-mode
// remounts; the temporary host disappears when the user removes the guide.
function useGuideDockHost() {
  const [host, setHost] = useState(null);
  useLayoutEffect(() => {
    const desktop = document.querySelector('.desktop:not(.prefs-host)');
    if (!desktop) return;
    const slot = document.createElement('div');
    slot.className = 'guide-dock-host';
    function attach() {
      const rail = desktop.querySelector('#workspace-sidebar');
      if (!rail) {
        if (slot.parentNode) {
          slot.remove();
          setHost(null);
        }
        return;
      }
      if (slot.parentNode !== rail) {
        const list = rail.querySelector('.rail-scroll');
        rail.insertBefore(slot, list?.nextSibling || null);
        setHost(slot);
      }
    }
    attach();
    const observer = new MutationObserver(attach);
    observer.observe(desktop, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      slot.remove();
    };
  }, []);
  return host;
}

export function SidebarGuide({ done, inFullGuide, openFull, startLesson, remove }) {
  const host = useGuideDockHost();
  const [collapsed, setCollapsed] = useState(false);
  const [menu, setMenu] = useState(false);
  const [recent, setRecent] = useState([]);
  const before = useRef(done);
  const timers = useRef(new Set());
  const options = useRef(null);
  const optionsTrigger = useRef(null);

  useEffect(() => {
    const added = done.filter((id) => !before.current.includes(id));
    before.current = done;
    if (!added.length) return;
    setRecent((old) => [...new Set([...old, ...added])]);
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setRecent((old) => old.filter((id) => !added.includes(id)));
    }, 1400);
    timers.current.add(timer);
  }, [done]);

  useEffect(() => {
    const active = timers.current;
    return () => {
      for (const t of active) clearTimeout(t);
    };
  }, []);

  useEffect(() => {
    if (!menu) return;
    options.current?.querySelector('button')?.focus();
    const close = (e) => {
      if (!options.current?.contains(e.target) && !optionsTrigger.current?.contains(e.target)) setMenu(false);
    };
    document.addEventListener('pointerdown', close, true);
    return () => document.removeEventListener('pointerdown', close, true);
  }, [menu]);

  if (!host) return null;
  const shown = lessons.filter((l) => !done.includes(l.id) || recent.includes(l.id)).slice(0, 3);
  const progress = done.length / lessons.length;

  return createPortal(
    <section
      className={'guide-dock' + (recent.length ? ' celebrating' : '')}
      aria-label={tr('Sidebar getting started')}
      inert={inFullGuide || undefined}
    >
      <div className="guide-dock-heading">
        <button
          className="guide-dock-collapse"
          title={collapsed ? tr('Expand activities') : tr('Collapse activities')}
          aria-label={collapsed ? tr('Expand activities') : tr('Collapse activities')}
          aria-controls="sidebar-guide-goals"
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((c) => !c)}
        >
          <Rocket size={14} />
          <ChevronDown size={14} />
        </button>
        <button className="guide-dock-open" onClick={openFull}>
          {tr('Getting Started')}
        </button>
        <button
          className="guide-dock-options"
          ref={optionsTrigger}
          title={tr('Guide options')}
          aria-label={tr('Guide options')}
          aria-expanded={menu}
          onClick={() => setMenu((m) => !m)}
        >
          <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
            <circle cx="10" cy="10" r="7" className="track" />
            <circle
              cx="10"
              cy="10"
              r="7"
              className="value"
              pathLength="100"
              strokeDasharray={progress * 100 + ' 100'}
              transform="rotate(-90 10 10)"
            />
          </svg>
          <Percentage value={Math.round(progress * 100)} />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {!collapsed && (
          <MotionSurface
            key="body"
            effect={{
              initial: { height: 0, opacity: 0 },
              animate: { height: 'auto', opacity: 1, transitionEnd: { overflow: 'visible' } },
              exit: { height: 0, opacity: 0, overflow: 'hidden' },
              transition: { duration: 0.2, ease: 'easeInOut' },
            }}
            className="guide-dock-body"
            id="sidebar-guide-goals"
          >
            <div className="guide-dock-list">
              <AnimatePresence initial={false}>
                {shown.map((l) => (
                  <MotionSurface key={l.id} effect={goalMotion} className="guide-dock-row">
                    <button className={done.includes(l.id) ? 'done' : ''} onClick={() => startLesson(l)}>
                      <span className="guide-check">
                        <AnimatePresence>
                          {done.includes(l.id) && (
                            <MotionSurface
                              as="span"
                              key="check"
                              effect={{
                                initial: { scale: 0.4, opacity: 0 },
                                animate: { scale: [0.4, 1.25, 1], opacity: 1 },
                                exit: { scale: 0.4, opacity: 0 },
                                transition: { duration: 0.4, ease: 'easeOut' },
                              }}
                            >
                              <Check size={11} />
                            </MotionSurface>
                          )}
                        </AnimatePresence>
                        {recent.includes(l.id) && <GoalBurst />}
                      </span>
                      <span className="goal-title">{tr(dockLabels[l.id])}</span>
                    </button>
                  </MotionSurface>
                ))}
              </AnimatePresence>
              {!shown.length && (
                <button className="guide-dock-finished" onClick={openFull}>
                  {tr('View completed activities')}
                </button>
              )}
            </div>
          </MotionSurface>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {menu && (
          <MotionSurface
            ref={options}
            key="options"
            effect="popup"
            className="guide-dock-menu"
            role="group"
            aria-label={tr('Guide options')}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setMenu(false);
                optionsTrigger.current?.focus();
              }
            }}
          >
            <button
              onClick={() => {
                setMenu(false);
                openFull();
              }}
            >
              {tr('Open full guide')}
            </button>
            <button onClick={remove}>{tr('Remove from sidebar')}</button>
          </MotionSurface>
        )}
      </AnimatePresence>
    </section>,
    host,
  );
}
