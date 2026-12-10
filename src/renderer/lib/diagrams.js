import { tr } from './locale';

let mermaidPromise;
let lastInitializedDark = null;
const DIAGRAM_CACHE_MAX = 64;
const diagramSvgCache = new Map();

function cacheKey(dark, source) {
  return (dark ? 'dark\0' : 'light\0') + source;
}

function getCachedSvg(dark, source) {
  const key = cacheKey(dark, source);
  const svg = diagramSvgCache.get(key);
  if (!svg) return null;
  diagramSvgCache.delete(key);
  diagramSvgCache.set(key, svg);
  return svg;
}

function setCachedSvg(dark, source, svg) {
  const key = cacheKey(dark, source);
  diagramSvgCache.delete(key);
  diagramSvgCache.set(key, svg);
  if (diagramSvgCache.size > DIAGRAM_CACHE_MAX) {
    diagramSvgCache.delete(diagramSvgCache.keys().next().value);
  }
}

function mountDiagramSvg(element, svg, source, dark) {
  element.dataset.diagramSource = source;
  element.dataset.diagramTheme = dark ? 'dark' : 'light';
  element.innerHTML = svg;
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.expandDiagram = '';
  button.textContent = tr('Expand');
  button.title = tr('Open diagram viewer');
  element.appendChild(button);
}

export function hydrateCachedDiagrams(root, dark) {
  if (!root) return 0;
  const elements = root.querySelectorAll('.ed-diagram');
  const theme = dark ? 'dark' : 'light';
  let pending = 0;
  for (const element of elements) {
    const source = element.querySelector('.mermaid-source')?.textContent || element.dataset.diagramSource;
    if (!source) continue;
    element.dataset.diagramSource = source;
    if (element.dataset.diagramTheme === theme && element.querySelector('svg')) continue;
    const cached = getCachedSvg(dark, source);
    if (cached) {
      mountDiagramSvg(element, cached, source, dark);
    } else {
      pending++;
    }
  }
  return pending;
}

export async function renderDiagrams(root, dark, disposed) {
  const elements = [...root.querySelectorAll('.ed-diagram')];
  if (!elements.length) return false;
  const theme = dark ? 'dark' : 'light';
  const todo = [];
  for (const element of elements) {
    const source = element.querySelector('.mermaid-source')?.textContent || element.dataset.diagramSource;
    if (!source) continue;
    element.dataset.diagramSource = source;
    if (element.dataset.diagramTheme === theme && element.querySelector('svg')) continue;
    const cached = getCachedSvg(dark, source);
    if (cached) {
      mountDiagramSvg(element, cached, source, dark);
    } else {
      todo.push({ element, source });
    }
  }
  if (!todo.length) return false;

  mermaidPromise ??= import('mermaid')
    .then((module) => module.default)
    .catch((err) => {
      mermaidPromise = null;
      throw err;
    });
  let renderedAny = false;
  try {
    const mermaid = await mermaidPromise;
    if (disposed()) return false;
    if (lastInitializedDark !== dark) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: dark ? 'dark' : 'default',
        suppressErrorRendering: true,
        maxTextSize: 50000,
        flowchart: { htmlLabels: false },
      });
      lastInitializedDark = dark;
    }
    for (const { element, source } of todo) {
      if (disposed() || !root.contains(element)) continue;
      try {
        const { svg } = await mermaid.render('fnd' + crypto.randomUUID().replaceAll('-', ''), source);
        if (disposed() || !root.contains(element)) continue;
        setCachedSvg(dark, source, svg);
        mountDiagramSvg(element, svg, source, dark);
        renderedAny = true;
      } catch {
        if (!disposed()) element.setAttribute('aria-label', tr('Diagram syntax could not be rendered'));
      }
    }
  } catch {
    /* The diagram source stays readable if a diagram renderer is unavailable. */
  }
  return renderedAny;
}
