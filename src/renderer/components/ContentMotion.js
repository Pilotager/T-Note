import { useLayoutEffect, useRef } from 'react';
import { useReducedWorkspaceMotion } from './MotionSurfaces';

// Animate the existing surface, keeping the CodeMirror instance, focus and scroll position intact.
export function useContentReveal(ref, key, ready = true) {
  const reduced = useReducedWorkspaceMotion();
  const previous = useRef(key);
  useLayoutEffect(() => {
    if (!ready || previous.current === key) return;
    previous.current = key;
    if (reduced || !ref.current) return;
    const fade = ref.current.animate([{ opacity: 0.52 }, { opacity: 1 }], {
      duration: 150,
      easing: 'ease-out',
      id: 'content-reveal',
    });
    return () => fade.cancel();
  }, [ref, key, ready, reduced]);
}
