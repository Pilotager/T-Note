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
  const drag = useRef(null);
  const [scale, setScale] = useState(1);
  const [preset, setPreset] = useState('fit');
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const zoom = (delta) => {
    setPreset('custom');
    setScale((s) => Math.max(0.25, Math.min(8, Math.round((s + delta) * 100) / 100)));
  };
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
        effect="dialog"
        className="ed-media"
        onPointerDown={begin}
        onPointerMove={(e) => {
          if (drag.current) setOffset({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y });
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onWheel={(e) => zoom(e.deltaY < 0 ? 0.15 : -0.15)}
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
          <button
            aria-label={tr('Reset zoom')}
            onClick={() => applyPreset('fit', 1)}
          >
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
        <Button label={tr('Close viewer')} onClick={onClose}>
          <X />
        </Button>
        <div className="ed-image-pan" style={panStyle}>
          {item.src ? (
            <img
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
