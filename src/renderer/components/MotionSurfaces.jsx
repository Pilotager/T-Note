import { tr } from '../lib/locale';
import React, { createContext, useContext, useSyncExternalStore } from 'react';
import { AnimatePresence, motion, MotionConfig, useIsPresent } from 'motion/react';

import { BookOpen, Columns2 } from 'lucide-react';

const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
const Reduced = createContext(false);
const still = { duration: 0 };
export const workspaceSpring = { type: 'spring', duration: 0.4, bounce: 0 };

function subscribe(listener) {
  preference.addEventListener('change', listener);
  return () => preference.removeEventListener('change', listener);
}

export function MotionSettings({ children }) {
  const reduced = useSyncExternalStore(subscribe, () => preference.matches);
  return (
    <Reduced.Provider value={reduced}>
      {/* The reactive context controls motion below; the library caches its flag at mount. */}
      <MotionConfig reducedMotion="never">{children}</MotionConfig>
    </Reduced.Provider>
  );
}
export function useReducedWorkspaceMotion() {
  return useContext(Reduced);
}

const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } };
const collapse = {
  initial: { opacity: 0, height: 0 },
  animate: { opacity: 1, height: 'auto' },
  exit: { opacity: 0, height: 0 },
};
const popup = { opacity: 0, scale: 0.92 };
const tag = { opacity: 0, scale: 0.5 };
const notification = { opacity: 0, x: 120 };

const profiles = {
  row: { ...fade, transition: workspaceSpring },
  note: collapse,
  tag: { initial: tag, animate: { opacity: 1, scale: 1 }, exit: tag },
  dropdown: { ...collapse, initial: { opacity: 1, height: 0 }, transition: { duration: 0.2 } },
  accordion: { ...collapse, transition: { duration: 0.2 } },
  popup: { initial: popup, animate: { opacity: 1, scale: 1 }, exit: popup, transition: { duration: 0.15 } },
  message: {
    initial: notification,
    animate: { opacity: 1, x: 0 },
    exit: notification,
    transition: workspaceSpring,
  },
  agentPanel: { ...collapse, transition: { duration: 0.2 } },
  agentIcon: {
    initial: { opacity: 0, scale: 0.6, width: 0, marginRight: -6 },
    animate: { opacity: 1, scale: 1, width: 'auto', marginRight: 0 },
    exit: { opacity: 0, scale: 0.6, width: 0, marginRight: -6 },
    transition: { duration: 0.2 },
  },
  agentEntry: { initial: { opacity: 0, x: -8 }, animate: { opacity: 1, x: 0 } },
  backdrop: {
    ...fade,
    transition: { duration: 0.18, ease: [0.2, 0.7, 0.2, 1] },
  },
  dialog: {
    initial: { opacity: 0, y: 8, scale: 0.98 },
    animate: { opacity: 1, y: 0, scale: 1 },
    exit: { opacity: 0, y: 4, scale: 0.99 },
    transition: { duration: 0.18, ease: [0.2, 0.7, 0.2, 1] },
  },
  navigationGroup: {
    ...collapse,
    transition: { duration: 0.2, ease: [0.2, 0.7, 0.2, 1] },
  },
};
const types = { div: motion.div, section: motion.section, button: motion.button, span: motion.span };
export function MotionSurface({ ref, as = 'div', effect, enabled = true, layout, children, ...props }) {
  const present = useIsPresent();
  const reduced = useReducedWorkspaceMotion();
  const spec = typeof effect === 'string' ? profiles[effect] : effect;
  const Element = types[as];
  const animated = enabled && !reduced;
  const target =
    reduced && typeof spec?.animate === 'object' ? { ...spec.animate, transition: still } : spec?.animate;
  return (
    <Element
      ref={ref}
      layout={animated && layout}
      {...props}
      {...(animated ? spec : {})}
      initial={animated ? spec?.initial : false}
      animate={enabled ? target : undefined}
      exit={animated ? spec?.exit : undefined}
      transition={animated ? (spec?.transition ?? {}) : still}
      inert={!present || undefined}
      aria-hidden={!present || undefined}
      data-motion={typeof effect === 'string' ? effect : undefined}
    >
      {children}
    </Element>
  );
}

// Keep them reachable while hovered or focused, including after the pointer stops.
export function FloatingViewActions({ pane, mode, onMode }) {
  const [visible, setVisible] = React.useState(false);
  const timer = React.useRef(null);
  const group = React.useRef(null);
  const hovered = React.useRef(false);
  const lastMove = React.useRef(0);
  const scheduleHide = React.useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!hovered.current && !group.current?.contains(document.activeElement)) setVisible(false);
    }, 3000);
  }, []);
  const arm = React.useCallback(() => {
    const now = performance.now();
    if (now - lastMove.current < 200) return;
    lastMove.current = now;
    setVisible(true);
    scheduleHide();
  }, [scheduleHide]);
  React.useEffect(() => {
    const editor = pane.current;
    editor?.addEventListener('pointermove', arm, { passive: true });
    return () => {
      editor?.removeEventListener('pointermove', arm);
      clearTimeout(timer.current);
    };
  }, [pane, arm]);
  return (
    <AnimatePresence>
      {visible && (
        <MotionSurface
          ref={group}
          key="view-controls"
          effect={{ ...fade, transition: { duration: 0.4, ease: 'easeInOut' } }}
          className="floating-view-controls"
          role="group"
          aria-label={tr('Floating view controls')}
          onPointerEnter={() => {
            hovered.current = true;
            clearTimeout(timer.current);
          }}
          onPointerLeave={() => {
            hovered.current = false;
            scheduleHide();
          }}
          onBlur={scheduleHide}
        >
          <button
            aria-label={tr('Toggle reading view')}
            title={tr('Toggle reading view')}
            aria-pressed={mode === 'preview'}
            onClick={() => onMode(mode === 'preview' ? 'edit' : 'preview')}
          >
            <BookOpen size={15} />
          </button>
          <button
            aria-label={tr('Toggle split view')}
            title={tr('Toggle split view')}
            aria-pressed={mode === 'split'}
            onClick={() => onMode(mode === 'split' ? 'edit' : 'split')}
          >
            <Columns2 size={15} />
          </button>
        </MotionSurface>
      )}
    </AnimatePresence>
  );
}
