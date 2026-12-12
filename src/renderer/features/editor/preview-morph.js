const LINE_ATTR_RE = /\sdata-source-line(?:-end)?="[^"]*"/g;

function blockSignature(el) {
  if (el.classList?.contains('ed-diagram')) {
    const src = el.dataset.diagramSource || el.querySelector('.mermaid-source')?.textContent || '';
    return 'diagram:' + src;
  }
  return el.outerHTML.replace(LINE_ATTR_RE, '');
}

function syncLineAttrs(target, source) {
  const start = source.getAttribute('data-source-line');
  const end = source.getAttribute('data-source-line-end');
  if (start != null) {
    if (target.getAttribute('data-source-line') !== start) target.setAttribute('data-source-line', start);
  } else {
    target.removeAttribute('data-source-line');
  }
  if (end != null) {
    if (target.getAttribute('data-source-line-end') !== end) target.setAttribute('data-source-line-end', end);
  } else {
    target.removeAttribute('data-source-line-end');
  }
}

export function morphPreviewBody(container, html) {
  if (!container) return;
  if (Array.isArray(html)) {
    if (!container.previewSections) container.replaceChildren();
    const prior = container.previewSections || [];
    for (let i = 0; i < html.length; i++) {
      if (prior[i] === html[i]) continue;
      let el = container.children[i];
      if (!el) {
        el = document.createElement('section');
        el.className = 'preview-chunk';
        container.appendChild(el);
      }
      if (prior[i]) morphPreviewBody(el, html[i]);
      else el.innerHTML = html[i];
    }
    while (container.children.length > html.length) container.lastChild.remove();
    container.previewSections = html;
    return;
  }
  if (container.previewSections) {
    container.replaceChildren();
    delete container.previewSections;
  }
  if (!html) {
    if (container.childNodes.length) container.textContent = '';
    return;
  }
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const incoming = Array.from(tpl.content.childNodes);

  // Index existing reusable element nodes by normalized signature (ignoring shifting source-line attrs)
  const existingPool = new Map();
  for (const child of Array.from(container.childNodes)) {
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const sig = child.dataset.morphSig || blockSignature(child);
    child.dataset.morphSig = sig;
    let bucket = existingPool.get(sig);
    if (!bucket) {
      bucket = [];
      existingPool.set(sig, bucket);
    }
    bucket.push(child);
  }

  const nextNodes = incoming.map((node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) return node;
    const sig = blockSignature(node);
    const bucket = existingPool.get(sig);
    if (bucket && bucket.length) {
      const reused = bucket.shift();
      syncLineAttrs(reused, node);
      // Lists, quotes and tables also carry line maps on their nested blocks.
      const mapped = node.querySelectorAll('[data-source-line]');
      if (mapped.length) {
        const previous = reused.querySelectorAll('[data-source-line]');
        mapped.forEach((block, i) => {
          if (previous[i]) syncLineAttrs(previous[i], block);
        });
      }
      return reused;
    }
    node.dataset.morphSig = sig;
    return node;
  });

  const keepSet = new Set(nextNodes);
  for (const child of Array.from(container.childNodes)) {
    if (!keepSet.has(child)) child.remove();
  }

  let cursor = container.firstChild;
  for (const node of nextNodes) {
    if (node === cursor) {
      cursor = cursor.nextSibling;
    } else {
      container.insertBefore(node, cursor);
    }
  }
}
