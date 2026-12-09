import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { fold } from '../../lib/bridge';
import { onOpenGuide } from '../../lib/events';
import { tr } from '../../lib/locale';
import { Dialog } from '../../components/Dialogs';
import { MotionSurface } from '../../components/MotionSurfaces';
import { GuideCelebration, GuideThemes, Percentage } from './GuideVisuals';
import { lessons } from './lessons';
import { SidebarGuide } from './SidebarGuide';
import { Spotlight } from './Spotlight';

export function GettingStarted({ prefs, onPrefs, onClose }) {
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [trying, setTrying] = useState(false);
  const [done, setDone] = useState(() =>
    Array.isArray(prefs.guideSteps) ? prefs.guideSteps.filter((id) => lessons.some((x) => x.id === id)) : [],
  );
  const [error, setError] = useState('');
  const [themes, setThemes] = useState(false);
  const [docked, setDocked] = useState(false);
  const completionDelay = useRef(null);

  useEffect(() => () => clearTimeout(completionDelay.current), []);

  const openFull = () => {
    setDocked(false);
    setTrying(false);
    setThemes(false);
  };

  function dock() {
    if (!document.querySelector('#workspace-sidebar')) document.querySelector('.sidebar-toggle')?.click();
    setDocked(true);
    setTrying(false);
    requestAnimationFrame(() => {
      if (!document.activeElement || document.activeElement === document.body) {
        document.querySelector('.guide-dock-open')?.focus({ preventScroll: true });
      }
    });
  }

  useEffect(() => {
    const offCommand = fold.onCommand(({ name }) => {
      if (name === 'gettingStarted') openFull();
    });
    const offEvent = onOpenGuide(openFull);
    return () => {
      offCommand?.();
      offEvent();
    };
  }, []);

  const lesson = lessons[index];
  const finished = done.length === lessons.length;
  const value = Math.round((done.length / lessons.length) * 100);

  function go(next) {
    setDirection(next >= index ? 1 : -1);
    setIndex(next);
  }

  async function complete() {
    const next = [...new Set([...done, lesson.id])];
    setTrying(false);
    setDone(next);
    if (docked && next.length === lessons.length && !done.includes(lesson.id)) {
      clearTimeout(completionDelay.current);
      completionDelay.current = setTimeout(openFull, 1400);
    }
    if (index < lessons.length - 1) go(index + 1);
    try {
      await onPrefs({ guideSteps: next });
    } catch (e) {
      setError(e.message);
    }
  }

  const target = document.querySelector(lesson.selector);
  return (
    <>
      <SidebarGuide
        done={done}
        inFullGuide={!docked && !trying}
        openFull={openFull}
        remove={onClose}
        startLesson={(l) => {
          go(lessons.indexOf(l));
          if (document.querySelector(l.selector)) {
            setDocked(true);
            setTrying(true);
          } else openFull();
        }}
      />
      {trying ? (
        <Spotlight lesson={lesson} complete={complete} cancel={() => setTrying(false)} />
      ) : docked ? null : (
        <Dialog title="Getting Started" onClose={finished ? onClose : dock}>
          <div className={'guide ' + (finished ? 'finished' : '')}>
            {themes ? (
              <GuideThemes
                theme={prefs.theme}
                choose={(theme) => onPrefs({ theme }).catch((e) => setError(e.message))}
                onBack={() => setThemes(false)}
              />
            ) : (
              <>
                {finished && <GuideCelebration />}
                <div className="guide-progress">
                  <span>{tr('{n} of {total} activities', { n: done.length, total: lessons.length })}</span>
                  <Percentage value={value} />
                </div>
                <div className="guide-track">
                  <i style={{ width: value + '%' }} />
                </div>
                <div className="guide-stage">
                  <AnimatePresence initial={false} mode="popLayout" custom={direction}>
                    <MotionSurface
                      key={lesson.id}
                      as="section"
                      custom={direction}
                      effect={{
                        initial: 'before',
                        animate: 'visible',
                        exit: 'after',
                        transition: { type: 'spring', duration: 0.3, bounce: 0 },
                      }}
                      variants={{
                        before: (d) => ({ opacity: 0, x: d * 32 }),
                        visible: { opacity: 1, x: 0 },
                        after: (d) => ({ opacity: 0, x: -d * 32 }),
                      }}
                    >
                      <MotionSurface
                        effect={{
                          initial: { opacity: 0, filter: 'blur(8px)' },
                          animate: { opacity: 1, filter: 'blur(0px)' },
                          exit: { opacity: 0, filter: 'blur(8px)' },
                          transition: { duration: 0.35, ease: 'easeInOut' },
                        }}
                      >
                        <h3>{tr(lesson.name)}</h3>
                      </MotionSurface>
                      <p>{tr(lesson.description)}</p>
                      {target ? (
                        <button className="primary" onClick={() => setTrying(true)}>
                          {tr('Try in workspace')}
                        </button>
                      ) : (
                        <p>{tr('Open a note and its list to try this activity.')}</p>
                      )}
                    </MotionSurface>
                  </AnimatePresence>
                </div>
                <ul className="guide-steps">
                  {lessons.map((item, i) => (
                    <li key={item.id} style={{ animationDelay: i * 45 + 'ms' }}>
                      <button aria-current={i === index ? 'step' : undefined} onClick={() => go(i)}>
                        <span className="guide-check">
                          <AnimatePresence>
                            {done.includes(item.id) && (
                              <MotionSurface
                                as="span"
                                key="marked"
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
                        </span>
                        {tr(item.name)}
                      </button>
                    </li>
                  ))}
                </ul>
                {error && <p role="alert">{error}</p>}
                <footer>
                  <button onClick={dock}>{tr('Show in sidebar')}</button>
                  <button disabled={!index} onClick={() => go(index - 1)}>
                    <ChevronLeft size={14} />
                    {tr('Back')}
                  </button>
                  <button onClick={() => setThemes(true)}>{tr('Themes…')}</button>
                  {index < lessons.length - 1 ? (
                    <button onClick={() => go(index + 1)}>
                      {tr('Next')}
                      <ChevronRight size={14} />
                    </button>
                  ) : (
                    <button onClick={finished ? onClose : dock}>{tr('Done')}</button>
                  )}
                </footer>
              </>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
