import { updateImageSizeInAlt } from '../../lib/markdown-helpers';
import { tr } from '../../lib/locale';

export function attachResizeHandle(view, wrap, img, offset, alt) {
  if (view.state.readOnly) return;
  const handle = document.createElement('button');
  handle.type = 'button';
  handle.className = 'live-resize';
  handle.title = tr('Drag to resize or use the arrow keys');
  handle.setAttribute('aria-label', tr('Resize image'));
  wrap.append(handle);
  let drag;
  function position() {
    handle.style.left = img.offsetLeft + (img.dataset.align === 'right' ? -6 : img.offsetWidth - 10) + 'px';
  }
  function commit(width) {
    // Resolve the widget's current line, even after edits before this image.
    const { doc } = view.state;
    const line = doc.lineAt(view.posAtDOM(wrap));
    const from = line.from + offset;
    if (view.state.readOnly || !line.text.startsWith('![' + alt + '](', offset - 2)) return;
    const insert = updateImageSizeInAlt(alt, { width: String(width), height: 'auto' });
    view.dispatch({ changes: { from, to: from + alt.length, insert }, userEvent: 'input.resize' });
  }
  const clamp = (n) => Math.max(32, Math.min(Math.round(n), wrap.clientWidth - 20));
  wrap.addEventListener('pointerenter', position);
  handle.onfocus = position;
  handle.onkeydown = (e) => {
    if (!['ArrowRight', 'ArrowLeft'].includes(e.key)) return;
    e.preventDefault();
    commit(clamp(img.offsetWidth + (e.key === 'ArrowRight' ? 10 : -10)));
  };
  handle.onpointerdown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, width: img.offsetWidth, style: img.style.cssText, doc: view.state.doc };
    wrap.classList.add('sizing');
  };
  handle.onpointermove = (e) => {
    if (!drag) return;
    drag.next = clamp(
      drag.width +
        (e.clientX - drag.x) * (img.dataset.align === 'center' ? 2 : img.dataset.align === 'right' ? -1 : 1),
    );
    img.style.width = drag.next + 'px';
    img.style.height = 'auto';
    position();
    view.requestMeasure();
  };
  handle.onpointerup = handle.onlostpointercapture = (e) => {
    if (!drag) return;
    const last = drag;
    drag = null;
    wrap.classList.remove('sizing');
    img.style.cssText = last.style;
    position();
    if (e.type === 'pointerup' && last.next && last.doc === view.state.doc) commit(last.next);
    view.requestMeasure();
  };
}
