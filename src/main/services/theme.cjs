'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const shellMap = {
  ink: ['text-color', 'note-list-view-item-header-color'],
  dim: ['note-list-view-item-color', 'secondary-text-color'],
  muted: ['note-list-view-item-date-color', 'muted-text-color'],
  line: ['border-color', 'menu-divider-background'],
  rail: ['sidebar-background'],
  list: ['note-list-bar-background'],
  paper: ['editor-background', 'page-background'],
  input: ['input-background'],
  layer: ['note-list-bar-section-header-background', 'secondary-background'],
  menu: ['menu-background'],
  hover: ['menu-hover-item-background'],
  sel: ['note-list-view-item-selected-background'],
  navsel: ['sidebar-menu-item-active-background'],
  accent: ['primary-color', 'link-color'],
  active: ['color-yellow-500'],
  hold: ['color-orange-500'],
  done: ['color-green-500'],
  dropped: ['color-red-500'],
};
const editorMap = {
  'ed-bg': ['editor-background-color', 'editor-background', 'page-background'],
  'ed-fg': ['editor-text-color', 'editor-color', 'text-color'],
  'ed-muted': ['editor-gutter-color', 'secondary-text-color'],
  'ed-dim': ['note-list-view-item-date-color', 'muted-text-color'],
  'ed-line': ['editor-gutter-border-right-color', 'border-color'],
  'ed-surface': ['editor-gutter-background-solid-color', 'menu-background'],
  'ed-active': ['editor-active-line-background-color', 'menu-hover-item-background'],
  'ed-highlight': ['highlight-background'],
  'ed-heading': ['syntax-heading-color', 'mde-preview-heading-color'],
  'ed-link': ['mde-preview-link-color', 'link-color'],
  'ed-code': ['syntax-string-color', 'md-codeblock-color'],
  'ed-punctuation': ['syntax-punctuation-color', 'secondary-color'],
};
function inside(root, relative) {
  if (typeof relative !== 'string' || path.isAbsolute(relative)) throw Error('Invalid theme file path.');
  const file = fs.realpathSync(path.join(root, relative));
  if (
    !file.startsWith(root + path.sep) ||
    !fs.statSync(file).isFile() ||
    fs.statSync(file).size > 2 * 1024 * 1024
  )
    throw Error('Invalid theme file.');
  return fs.readFileSync(file, 'utf8');
}
function convertTheme(source) {
  const root = fs.realpathSync(source);
  const pkg = JSON.parse(inside(root, 'package.json'));
  if (pkg.theme !== true || typeof pkg.name !== 'string')
    throw Error('Select a folder containing a T-Note plugin or a theme package.');
  const vars = new Map();
  let numCSS = 0;
  if (pkg.styleSheets != null && !Array.isArray(pkg.styleSheets)) throw Error('Invalid styleSheets list.');
  for (const sheet of pkg.styleSheets || []) {
    if (
      typeof sheet !== 'string' ||
      !sheet.endsWith('.css') ||
      path.isAbsolute(sheet) ||
      sheet.split(/[\\/]/).includes('..')
    )
      throw Error('Only local CSS theme stylesheets can be imported.');
    const css = inside(
      root,
      fs.existsSync(path.join(root, 'styles', sheet)) ? path.join('styles', sheet) : sheet,
    ).replace(/\/\*[\s\S]*?\*\//g, '');
    // Extract scalar declarations only. CSS selectors, scripts, imports and network resources are never installed.
    for (const entry of css.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+)(?:;|(?=\}))/g))
      vars.set(entry[1], entry[2].trim());
    numCSS++;
  }
  if (fs.existsSync(path.join(root, 'palette.json'))) {
    const palette = JSON.parse(inside(root, 'palette.json'));
    for (const [k, v] of Object.entries(palette))
      if (/^--[\w-]+$/.test(k) && typeof v === 'string') vars.set(k, v);
  } else if (!numCSS) throw Error('No declared theme stylesheets or palette.json.');
  function resolveVar(name, seen = new Set()) {
    if (seen.has(name) || seen.size > 16) return '';
    const val = vars.get(name);
    if (!val || val.length > 320) return '';
    const resolved = val.replace(
      /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]+))?\)/g,
      (_all, k, fb) => resolveVar(k, new Set([...seen, name])) || fb || '',
    );
    if (!/^[\w#%(),.\s/+*-]+$/.test(resolved) || /\b(?:url|expression|var)\s*\(/i.test(resolved)) return '';
    return resolved.trim();
  }
  function mapValues(mapping) {
    const found = {};
    for (const [target, sources] of Object.entries(mapping)) {
      for (const name of sources) {
        const value = resolveVar('--' + name);
        if (!value) continue;
        found[target] = value;
        break;
      }
    }
    return found;
  }
  const ui = mapValues(shellMap),
    editor = mapValues(editorMap);
  if (!Object.keys(ui).length && !Object.keys(editor).length)
    throw Error('No supported theme colors were found.');
  const mode = pkg.themeAppearance === 'light' ? 'light' : 'dark';
  const id =
    'theme-' +
    pkg.name
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .slice(0, 36) +
    '-' +
    crypto.createHash('sha256').update(pkg.name).digest('hex').slice(0, 8);
  const host = '.desktop.theme-' + id;
  const style = (values) =>
    Object.entries(values)
      .map(([k, v]) => '--' + k + ':' + v)
      .join(';');
  const css = [
    host + '{color-scheme:' + mode + ';' + style(ui) + '}',
    host + ' .fold-editor[data-editor-theme]{' + style(editor) + '}',
    host +
      ' .fp-window{--fp-bg:var(--paper);--fp-nav:var(--rail);--fp-fg:var(--ink);--fp-soft:var(--dim);--fp-edge:var(--line);--fp-hover:var(--hover);--fp-focus:var(--accent)}',
  ].join('\n');
  return {
    id,
    name: String(pkg.displayName || pkg.name),
    kind: 'theme',
    appearance: mode,
    swatches: [ui.rail || '#292a2c', ui.paper || '#303136', ui.accent || '#949ab0'],
    description: String(pkg.description || ''),
    css,
    commands: [],
    enabled: true,
  };
}
module.exports = { convertTheme };
