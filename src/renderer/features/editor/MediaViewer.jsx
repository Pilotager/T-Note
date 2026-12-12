import React, { useEffect, useRef, useState } from 'react';
import { Copy, Download, Expand, X } from 'lucide-react';
import { fold } from '../../lib/bridge';
import { tr } from '../../lib/locale';
import { MotionSurface } from '../../components/MotionSurfaces';
import { Button } from './EditorPrimitives';

const ZOOM_PRESETS = [
  ['fit', 'Fit', 1],
  ['0.5x', '0.5×', 0.5],
  ['1x', '1×', 1],
  ['2x', '2×', 2],
];

export function MediaViewer({ item, onClose, onError, onNotice }) {
  const overlay = useRef(null);
  const mediaBox = useRef(null);
  const imgRef = useRef(null);
  const drag = useRef(null);
  const [scale, setScale] = useState(1);
  const [preset, setPreset] = useState('fit');
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const effectiveScale = () => {
    if (preset !== 'fit') return scale;
    const img = imgRef.current;
    if (img && img.naturalWidth > 0 && img.clientWidth > 0) {
      return img.clientWidth / img.naturalWidth;
    }
    return 1;
  };
  const zoomTo = (nextRaw, anchorClient) => {
    const baseScale = effectiveScale();
    const nextScale = Math.max(0.2, Math.min(8, Math.round(nextRaw * 1000) / 1000));
    setPreset('custom');
    setScale(nextScale);
    if (anchorClient && mediaBox.current && baseScale > 0) {
      const rect = mediaBox.current.getBoundingClientRect();
      const cx = anchorClient.x - (rect.left + rect.width / 2);
      const cy = anchorClient.y - (rect.top + rect.height / 2);
      const ratio = nextScale / baseScale;
      setOffset((prev) => ({
        x: Math.round(cx - (cx - prev.x) * ratio),
        y: Math.round(cy - (cy - prev.y) * ratio),
      }));
    }
  };
  const zoom = (delta) => zoomTo(effectiveScale() + delta);
  const applyPreset = (id, nextScale) => {
    setPreset(id);
    setScale(nextScale);
    setOffset({ x: 0, y: 0 });
  };
  const style = preset === 'fit' ? { scale: 1 } : { scale };
  const panStyle = { transform: 'translate(' + offset.x + 'px,' + offset.y + 'px)' };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        zoom(0.25);
      } else if (e.key === '-') {
        zoom(-0.25);
      } else if (e.key === '0') {
        applyPreset('fit', 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const zoomOrigin = (reverse = false) => {
    const img = imgRef.current,
      origin = item.origin;
    if (!img || !origin || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = img.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = origin.left + origin.width / 2 - rect.left - rect.width / 2,
      dy = origin.top + origin.height / 2 - rect.top - rect.height / 2;
    const animation = img.animate(
      [
        {
          transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + origin.width / rect.width + ')',
          opacity: 0.6,
        },
        { transform: 'none', opacity: 1 },
      ],
      {
        duration: reverse ? 130 : 180,
        direction: reverse ? 'reverse' : 'normal',
        easing: 'cubic-bezier(.2,.75,.2,1)',
        fill: reverse ? 'forwards' : 'none',
      },
    );
    return animation;
  };
  function dismiss() {
    const anim = zoomOrigin(true);
    if (anim) anim.finished.then(onClose, onClose);
    else onClose();
  }
  function begin(e) {
    if (e.target.closest('button')) return;
    drag.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await overlay.current.requestFullscreen();
    } catch (error) {
      onError(error.message || String(error));
    }
  }

  async function copyImage() {
    if (!item.src) return;
    try {
      await fold.system('copyImage', { src: item.src });
      onNotice?.(tr('Image copied'));
    } catch (error) {
      onError(error.message || String(error));
    }
  }

  async function saveImage() {
    if (!item.src) return;
    try {
      const saved = await fold.file('saveImage', { src: item.src, alt: item.alt });
      if (saved) onNotice?.(tr('Image saved'));
    } catch (error) {
      onError(error.message || String(error));
    }
  }

  return (
    <MotionSurface
      effect="backdrop"
      className="ed-overlay dialog-image-viewer"
      ref={overlay}
      role="dialog"
      aria-label={tr('Media viewer')}
      onMouseDown={(e) => {
        if (e.target === overlay.current) onClose();
      }}
    >
      <MotionSurface
        ref={mediaBox}
        effect="dialog"
        className="ed-media"
        onPointerDown={begin}
        onPointerMove={(e) => {
          if (drag.current) setOffset({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y });
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onDoubleClick={(e) => {
          if (e.target.closest('button')) return;
          if (preset === 'fit') zoomTo(2, { x: e.clientX, y: e.clientY });
          else applyPreset('fit', 1);
        }}
        onWheel={(e) => {
          e.preventDefault();
          const sensitivity = e.ctrlKey ? 0.01 : 0.0025;
          const factor = Math.exp(-Math.max(-180, Math.min(180, e.deltaY)) * sensitivity);
          zoomTo(effectiveScale() * factor, { x: e.clientX, y: e.clientY });
        }}
      >
        <div className="ed-media-tools">
          <button aria-label={tr('Zoom out')} onClick={() => zoom(-0.25)}>
            −
          </button>
          {ZOOM_PRESETS.map(([id, label, value]) => (
            <button
              key={id}
              type="button"
              className={preset === id ? 'active' : ''}
              onClick={() => applyPreset(id, value)}
            >
              {id === 'fit' ? tr('Fit') : label}
            </button>
          ))}
          <button aria-label={tr('Reset zoom')} onClick={() => applyPreset('fit', 1)}>
            {Math.round(scale * 100)}%
          </button>
          <button aria-label={tr('Zoom in')} onClick={() => zoom(0.25)}>
            ＋
          </button>
          {item.src && (
            <>
              <Button label={tr('Copy Image')} onClick={copyImage}>
                <Copy />
              </Button>
              <Button label={tr('Save Image As…')} onClick={saveImage}>
                <Download />
              </Button>
            </>
          )}
          <Button label={tr('Toggle full screen')} onClick={fullscreen}>
            <Expand />
          </Button>
        </div>
        <Button label={tr('Close viewer')} onClick={dismiss}>
          <X />
        </Button>
        <div className="ed-image-pan" style={panStyle}>
          {item.src ? (
            <img
              ref={imgRef}
              onLoad={() => zoomOrigin()}
              draggable={false}
              className={preset === 'fit' ? 'is-fit' : 'is-free'}
              style={style}
              src={item.src}
              alt={item.alt}
            />
          ) : (
            <div className="ed-media-svg" style={style} dangerouslySetInnerHTML={{ __html: item.svg }} />
          )}
        </div>
      </MotionSurface>
    </MotionSurface>
  );
}
