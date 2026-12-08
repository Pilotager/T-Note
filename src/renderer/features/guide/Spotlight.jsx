import React, { useLayoutEffect, useRef, useState } from 'react';
import { MousePointer2 } from 'lucide-react';
import { tr } from '../../lib/locale';

export function Spotlight({ lesson, complete, cancel }) {
  const [bounds, setBounds] = useState(null);
  const handlers = useRef({ complete, cancel });
  handlers.current = { complete, cancel };

  useLayoutEffect(() => {
    const target = document.querySelector(lesson.selector);
    if (!target) {
      handlers.current.cancel();
      return;
    }
    target.scrollIntoView({ block: 'nearest' });
    target.focus({ preventScroll: true });
    function measure() {
      const r = target.getBoundingClientRect();
      setBounds({ left: r.left, top: r.top, width: r.width, height: r.height });
    }
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    measure();
    function finish(e) {
      if (lesson.event !== 'input' || e.target.value.trim()) handlers.current.complete();
    }
    // The live target keeps its normal click and keyboard behavior during the tour.
    function key(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        handlers.current.cancel();
      }
    }
    const container = lesson.id === 'browse' ? target.parentElement.closest('.note-scroll') : target;
    function choose(e) {
      if (lesson.id !== 'browse' || e.target.closest('[data-note-id]')) finish(e);
    }
    container.addEventListener(lesson.event, choose);
    window.addEventListener('keydown', key, true);
    window.addEventListener('resize', measure);
    document.addEventListener('scroll', measure, true);
    return () => {
      observer.disconnect();
      container.removeEventListener(lesson.event, choose);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', measure);
      document.removeEventListener('scroll', measure, true);
    };
  }, [lesson]);

  if (!bounds) return null;
  const top = Math.min(innerHeight - 80, bounds.top + bounds.height + 9);
  return (
    <div className="guide-spotlight" role="region" aria-label={tr('Guided activity')}>
      <i className="guide-focus-ring" style={bounds} />
      <div className="guide-hint" style={{ left: Math.max(8, Math.min(bounds.left, innerWidth - 240)), top }}>
        <MousePointer2 size={13} />
        <span>{tr(lesson.name)}</span>
        <button type="button" onClick={cancel}>
          {tr('Back')}
        </button>
      </div>
    </div>
  );
}
