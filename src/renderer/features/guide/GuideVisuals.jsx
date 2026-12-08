import React, { useEffect, useRef, useState } from 'react';
import { tr } from '../../lib/locale';
import { MotionSurface, useReducedWorkspaceMotion } from '../../components/MotionSurfaces';

export function Percentage({ value }) {
  return (
    <span aria-label={value + '%'} className="guide-percent">
      {String(value)
        .split('')
        .map((d, i) => (
          <span className="guide-digit" key={i} aria-hidden="true">
            <span style={{ transform: 'translateY(-' + d + 'em)', transitionDelay: i * 80 + 'ms' }}>
              {Array.from({ length: 10 }, (_, n) => (
                <i key={n}>{n}</i>
              ))}
            </span>
          </span>
        ))}
      <span aria-hidden="true">%</span>
    </span>
  );
}

export function GuideCelebration() {
  const canvas = useRef(null);
  const reduced = useReducedWorkspaceMotion();
  useEffect(() => {
    if (reduced || !canvas.current) return;
    const el = canvas.current;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      el.width = el.clientWidth * ratio;
      el.height = el.clientHeight * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();
    let frame = 0;
    let next = 0;
    let particles = [];
    function paint(now) {
      if (!document.hidden) {
        if (now >= next) {
          const x = el.clientWidth * (0.1 + Math.random() * 0.8);
          const y = el.clientHeight * (0.15 + Math.random() * 0.7);
          const max = 170 + Math.random() * 230;
          for (let i = 0; i < 520; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = max * (Math.random() < 0.55 ? 0.9 + Math.random() * 0.1 : Math.random());
            particles.push({
              at: now,
              x,
              y,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed,
              seconds: 1.6 + Math.random() * 1.4,
              size: 1 + Math.random() * 1.2,
              color: ['#fa6685', '#6099fa', '#68e0ef', '#9865f8', '#fff'][Math.floor(Math.random() * 5)],
            });
          }
          next = now + 450 + Math.random() * 500;
        }
        ctx.clearRect(0, 0, el.clientWidth, el.clientHeight);
        particles = particles.filter((p) => now < p.at + p.seconds * 1000);
        for (const p of particles) {
          const t = (now - p.at) / 1000;
          const travel = (1 - Math.exp(-1.7 * t)) / 1.7;
          ctx.globalAlpha = (1 - t / p.seconds) * (0.45 + Math.random() * 0.55);
          ctx.fillStyle = p.color;
          ctx.fillRect(p.x + p.vx * travel, p.y + p.vy * travel + (10 * (t - travel)) / 1.7, p.size, p.size);
        }
      }
      frame = requestAnimationFrame(paint);
    }
    frame = requestAnimationFrame(paint);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [reduced]);
  return (
    <div className="guide-complete">
      {!reduced && <canvas aria-hidden="true" ref={canvas} />}
      <b>{tr('All four activities complete')}</b>
    </div>
  );
}

export function GuideThemes({ theme, choose, onBack }) {
  const options = [
    ['kanagawa', 'Kanagawa Wave'],
    ['light', 'Light'],
    ['dark', 'Dark'],
    ['system', 'Follow macOS'],
  ];
  return (
    <section className="guide-themes">
      <h3>{tr('Choose your theme')}</h3>
      <div className="guide-theme-list">
        {options.map(([id, label], index) => (
          <button
            type="button"
            key={id}
            aria-pressed={(theme || 'kanagawa') === id}
            onClick={() => choose(id)}
            style={{ animationDelay: Math.floor(index / 3) * 80 + 'ms' }}
          >
            <span aria-hidden="true" className={'guide-swatch swatch-' + id}>
              <i />
              <i />
              <i />
            </span>
            {tr(label)}
          </button>
        ))}
      </div>
      <button type="button" onClick={onBack}>
        {tr('Back to activities')}
      </button>
    </section>
  );
}

export function GoalBurst() {
  const reduced = useReducedWorkspaceMotion();
  const [pieces] = useState(() =>
    Array.from({ length: 14 }, (_, i) => {
      const angle = (Math.random() - 0.5) * Math.PI * 1.3 - Math.PI / 2;
      const reach = 28 + Math.random() * 36;
      const x = Math.cos(angle) * reach;
      const y = Math.sin(angle) * reach;
      return {
        x,
        y,
        fall: 24 + Math.random() * 30,
        spin: 540 * (Math.random() - 0.5),
        delay: Math.random() * 0.06,
        color: ['#f79d56', '#ef6d72', '#a28af4', '#66aede', '#7dc365'][i % 5],
      };
    }),
  );
  if (reduced) return null;
  return (
    <span className="guide-burst" aria-hidden="true">
      {pieces.map((p, i) => (
        <MotionSurface
          key={i}
          as="span"
          className={i % 3 === 0 ? 'round' : ''}
          style={{ backgroundColor: p.color }}
          effect={{
            initial: { x: 0, y: 0, opacity: 1, rotate: 0, scale: 0.6 },
            animate: {
              x: [0, p.x, p.x * 1.15],
              y: [0, p.y, p.y + p.fall],
              opacity: [1, 1, 0],
              scale: 1,
              rotate: p.spin,
            },
            transition: { duration: 0.9, delay: p.delay, times: [0, 0.4, 1], ease: 'easeOut' },
          }}
        />
      ))}
    </span>
  );
}
