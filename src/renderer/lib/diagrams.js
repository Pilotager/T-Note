import { tr } from './locale';

let mermaidPromise;

export async function renderDiagrams(root, dark, disposed) {
  const elements = [...root.querySelectorAll('.ed-diagram')];
  if (!elements.length) return;
  mermaidPromise ??= import('mermaid')
    .then((module) => module.default)
    .catch((err) => {
      mermaidPromise = null;
      throw err;
    });
  try {
    const mermaid = await mermaidPromise;
    if (disposed()) return;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: dark ? 'dark' : 'default',
      suppressErrorRendering: true,
      maxTextSize: 50000,
      flowchart: { htmlLabels: false },
    });
    for (const element of elements) {
      const source = element.querySelector('.mermaid-source')?.textContent || element.dataset.diagramSource;
      if (!source || disposed()) continue;
      element.dataset.diagramSource = source;
      try {
        const { svg } = await mermaid.render('fnd' + crypto.randomUUID().replaceAll('-', ''), source);
        if (disposed() || !root.contains(element)) continue;
        element.innerHTML = svg;
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.expandDiagram = '';
        button.textContent = tr('Expand');
        button.title = tr('Open diagram viewer');
        element.appendChild(button);
      } catch {
        if (!disposed()) element.setAttribute('aria-label', tr('Diagram syntax could not be rendered'));
      }
    }
  } catch {
    /* The diagram source stays readable if a diagram renderer is unavailable. */
  }
}
