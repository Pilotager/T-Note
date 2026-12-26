import React, { useEffect, useRef, useState } from 'react';
import { Dialog } from '../../components/Dialogs';
import { tr } from '../../lib/locale';
import { imageAlignment, updateImageSizeInAlt } from '../../lib/markdown-helpers';
export default function ImageEdit({ item, close, apply }) {
  const [width, resize] = useState(parseInt(item.width) || 100),
    [unit, setUnit] = useState(item.width === 'auto' || item.width.endsWith('%') ? '%' : 'px');
  const [align, setAlign] = useState(imageAlignment(item.alt) || 'center'),
    [source, setSource] = useState(null);
  const [crop, setCrop] = useState(100),
    [quality, compress] = useState(100),
    [busy, wait] = useState(false),
    [error, fail] = useState('');
  const image = useRef();
  const [url, setUrl] = useState(item.src);
  useEffect(() => {
    if (!source) return;
    const tmp = URL.createObjectURL(source);
    setUrl(tmp);
    return () => URL.revokeObjectURL(tmp);
  }, [source]);
  async function save() {
    wait(true);
    try {
      let file = source;
      if (crop < 100 || quality < 100) {
        const img = image.current;
        await img.decode();
        const canvas = document.createElement('canvas');
        const w = (canvas.width = Math.max(1, Math.floor((img.naturalWidth * crop) / 100)));
        const h = (canvas.height = Math.max(1, Math.floor((img.naturalHeight * crop) / 100)));
        canvas
          .getContext('2d')
          .drawImage(img, (img.naturalWidth - w) / 2, (img.naturalHeight - h) / 2, w, h, 0, 0, w, h);
        const blob = await new Promise((r) =>
          canvas.toBlob(r, quality === 100 ? 'image/png' : 'image/webp', quality / 100),
        );
        if (!blob) throw Error(tr('Could not encode image'));
        file = new File([blob], blob.type === 'image/png' ? 'crop.png' : 'image.webp', { type: blob.type });
      }
      const alt =
        updateImageSizeInAlt(item.alt.replace(/(^|\s)align:(left|right|center)(?=\s|$)/g, ''), {
          width: width + unit,
          height: 'auto',
        }) +
        ' align:' +
        align;
      await apply(alt.trim(), file);
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <Dialog title="Edit Image" onClose={close}>
      <div className="work-panel">
        <div style={{ textAlign: align }}>
          <img
            ref={image}
            crossOrigin="anonymous"
            alt={item.alt}
            src={url}
            style={{
              maxHeight: '30vh',
              objectFit: 'contain',
              maxWidth: '100%',
              width: width + unit,
              clipPath: 'inset(' + (100 - crop) / 2 + '%)',
            }}
          />
        </div>
        <label>
          {tr('Width')} · {width}
          {unit}{' '}
          <input
            type="range"
            min={1}
            max={unit === '%' ? 100 : 2400}
            value={width}
            onChange={(e) => resize(Number(e.target.value))}
          />
        </label>
        <div className="work-controls">
          <select
            value={unit}
            onChange={(e) => {
              setUnit(e.target.value);
              resize(e.target.value === '%' ? 100 : 640);
            }}
          >
            <option>%</option>
            <option>px</option>
          </select>
        </div>
        <details>
          <summary>{tr('Alignment, crop and quality')}</summary>
          <input type="file" accept="image/*" onChange={(e) => setSource(e.target.files?.[0])} />
          <div className="work-controls">
            {['left', 'center', 'right'].map((a) => (
              <button key={a} aria-pressed={align === a} onClick={() => setAlign(a)}>
                {tr(a)}
              </button>
            ))}
          </div>
          <label>
            {tr('Center crop')} · {crop}%{' '}
            <input
              type="range"
              min={10}
              max={100}
              value={crop}
              onChange={(e) => setCrop(Number(e.target.value))}
            />
          </label>
          <label>
            {tr('Quality')} · {quality}%{' '}
            <input
              type="range"
              min={10}
              max={100}
              value={quality}
              onChange={(e) => compress(Number(e.target.value))}
            />
          </label>
        </details>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy} onClick={save}>
          {tr('Save')}
        </button>
      </div>
    </Dialog>
  );
}
