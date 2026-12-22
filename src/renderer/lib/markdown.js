import { thumbnailUrl, imageAlignment } from './markdown-helpers';
import { tr } from './locale';
import { fenceLine } from '../../shared/fence-meta.cjs';
import { decisionFromFence } from '../../shared/decisions.cjs';
import { decisionHTML } from './decision-html';
import { applyPluginMarkdownTransforms } from './plugin-runtime';
import {
  countMarkdownTasks,
  cssImageDimension,
  noteTaskCounts,
  parseFenceMeta,
  parseImageSize,
} from './markdown-helpers';
import MarkdownIt from 'markdown-it';
import { ensureLanguage, hljs, onHljsReady } from './hljs';
import footnote from 'markdown-it-footnote';
import subscript from 'markdown-it-sub';
import superscript from 'markdown-it-sup';
import { full as emoji } from 'markdown-it-emoji';

export const escapeHTML = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[c],
  );

export function headingSlug(title) {
  return title
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s+/g, '-');
}

let katexLib = null;
let katexPromise = null;
const katexListeners = new Set();

export function onMarkdownEnhance(fn) {
  katexListeners.add(fn);
  const offHljs = onHljsReady(fn);
  return () => {
    katexListeners.delete(fn);
    offHljs();
  };
}

function ensureKatex() {
  if (katexLib) return Promise.resolve(katexLib);
  if (!katexPromise) {
    katexPromise = Promise.all([import('katex'), import('katex/dist/katex.min.css')])
      .then(([mod]) => {
        katexLib = mod.default || mod;
        for (const fn of katexListeners) fn();
        return katexLib;
      })
      .catch(() => {
        katexPromise = null;
        return null;
      });
  }
  return katexPromise;
}

export async function ensureMarkdownAssets(body = '') {
  const source = String(body || '');
  const jobs = [];
  if (source.includes('$')) jobs.push(ensureKatex());
  const fences = source.matchAll(/^\s*(?:`{3,}|~{3,})([^\n]*)/gm);
  const seenLangs = new Set();
  for (const m of fences) {
    const { lang } = parseFenceMeta(m[1] || '');
    if (lang && !seenLangs.has(lang) && !hljs.getLanguage(lang)) {
      seenLangs.add(lang);
      const pendingLang = ensureLanguage(lang);
      if (pendingLang) jobs.push(pendingLang);
    }
  }
  if (jobs.length) await Promise.all(jobs);
}

const md = new MarkdownIt({ html: false, linkify: true, typographer: false })
  .use(footnote)
  .use(subscript)
  .use(superscript)
  .use(emoji);
const KATEX_CACHE_MAX = 200;
const katexCache = new Map();
const FENCE_HLJS_CACHE_MAX = 128;
const fenceHljsCache = new Map();

function lruGet(map, key) {
  const hit = map.get(key);
  if (hit === undefined) return undefined;
  map.delete(key);
  map.set(key, hit);
  return hit;
}

function lruSet(map, key, value, max) {
  map.delete(key);
  map.set(key, value);
  if (map.size > max) map.delete(map.keys().next().value);
}

const formula = (text, displayMode) => {
  if (!katexLib) {
    ensureKatex();
    return '<code class="eq-pending">' + escapeHTML(text) + '</code>';
  }
  const key = (displayMode ? 'D:' : 'I:') + text;
  const cached = lruGet(katexCache, key);
  if (cached !== undefined) return cached;
  const html = katexLib.renderToString(text, {
    displayMode,
    throwOnError: false,
    trust: false,
    output: 'htmlAndMathml',
  });
  lruSet(katexCache, key, html, KATEX_CACHE_MAX);
  return html;
};

md.block.ruler.before('fence', 'equation', (state, start, end, silent) => {
  const line = (lineNumber) =>
    state.src.slice(state.bMarks[lineNumber] + state.tShift[lineNumber], state.eMarks[lineNumber]).trim();
  const first = line(start);
  if (!first.startsWith('$$')) return false;
  let last = start,
    content = first.slice(2);
  if (!content.endsWith('$$')) {
    for (last = start + 1; last < end && !line(last).endsWith('$$'); last++) {}
    if (last === end) return false;
    content += '\n' + state.getLines(start + 1, last + 1, 0, false);
  }
  if (silent) return true;
  const token = state.push('equation', 'math', 0);
  token.content = content.trimEnd().slice(0, -2).trim();
  token.map = [start, last + 1];
  state.line = last + 1;
  return true;
});
md.renderer.rules.equation = (tokens, i) => {
  const map = tokens[i].map;
  const lineAttrs = map
    ? ' data-source-line="' + (map[0] + 1) + '" data-source-line-end="' + Math.max(map[0] + 1, map[1]) + '"'
    : '';
  return '<div class="eq-block"' + lineAttrs + '>' + formula(tokens[i].content, true) + '</div>';
};
md.inline.ruler.before('text', 'inline_equation', (state, silent) => {
  if (state.src[state.pos] !== '$' || /\s|\$/.test(state.src[state.pos + 1] || ' ')) return false;
  let end = state.pos + 1;
  while ((end = state.src.indexOf('$', end)) >= 0 && state.src[end - 1] === '\\') end++;
  if (end < 0 || /\s/.test(state.src[end - 1]) || state.src.slice(state.pos, end).includes('\n'))
    return false;
  if (!silent) state.push('inline_equation', 'math', 0).content = state.src.slice(state.pos + 1, end);
  state.pos = end + 1;
  return true;
});
md.renderer.rules.inline_equation = (tokens, i) => formula(tokens[i].content, false);

// Permit the editor's text markers while keeping arbitrary HTML inert.
md.inline.ruler.before('html_inline', 'text_marks', (state, silent) => {
  if (state.src[state.pos] !== '<') return false;
  const m = state.src.slice(state.pos).match(/^<\/?(?:mark|sub|sup|kbd)>/i);
  if (!m) return false;
  if (!silent) state.push('html_inline', '', 0).content = m[0].toLowerCase();
  state.pos += m[0].length;
  return true;
});

md.core.ruler.after('inline', 'note_structure', (state) => {
  const documentLines = state.src.split('\n'),
    seen = new Map();
  for (let i = 0; i < state.tokens.length; i++) {
    const token = state.tokens[i];
    if (token.type === 'fence') {
      const decision = decisionFromFence(token, documentLines);
      if (decision) {
        token.meta = { decision };
        state.env.decisions.push(decision);
      }
    }
    if (token.map) {
      token.attrSet('data-source-line', String(token.map[0] + 1));
      token.attrSet('data-source-line-end', String(Math.max(token.map[0] + 1, token.map[1])));
    }
    if (token.type === 'inline' && token.children) {
      let link = false;
      for (let j = 0; j < token.children.length; j++) {
        const child = token.children[j];
        if (child.type === 'link_open') {
          link = true;
          const href = child.attrGet('href') || '';
          const parsedLink = parseNoteLink(href);
          if (parsedLink && state.env.notesById) {
            let closeIndex = -1;
            let rawText = '';
            for (let k = j + 1; k < token.children.length; k++) {
              if (token.children[k].type === 'link_close') {
                closeIndex = k;
                break;
              }
              rawText += token.children[k].content || '';
            }
            if (closeIndex > j) {
              const target = state.env.notesById.get(parsedLink.id);
              const decodedHref = (() => {
                try {
                  return decodeURI(href);
                } catch {
                  return href;
                }
              })();
              if (!target || target.trashed) {
                child.attrJoin('class', 'internal-note-link broken');
                const broken = new state.Token('html_inline', '', 0);
                broken.content =
                  '<span class="note-link-broken-icon" title="' +
                  escapeHTML(tr('Broken note link')) +
                  '" aria-hidden="true">' +
                  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71"/><path d="m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71"/><line x1="8" x2="8" y1="2" y2="5"/><line x1="2" x2="5" y1="8" y2="8"/><line x1="16" x2="16" y1="19" y2="22"/><line x1="19" x2="22" y1="16" y2="16"/></svg></span>';
                token.children.splice(j + 1, 0, broken);
                j = closeIndex + 1;
                link = false;
                continue;
              }
              const shouldEnrich =
                !rawText || rawText === href || rawText === decodedHref || rawText === (target.title || '');
              if (shouldEnrich) {
                child.attrJoin('class', 'internal-note-link');
                const title = target.title || tr('Untitled');
                const parts = [];
                if (target.status && target.status !== 'none') {
                  parts.push(
                    '<span class="note-link-status status-' +
                      escapeHTML(target.status) +
                      '" aria-hidden="true"></span>',
                  );
                }
                parts.push('<span class="note-link-text">' + escapeHTML(title) + '</span>');
                if (parsedLink.anchor) {
                  const anchorLabel = /^L\d/i.test(parsedLink.anchor)
                    ? '(' + parsedLink.anchor + ')'
                    : '(#' + parsedLink.anchor + ')';
                  parts.push('<span class="note-link-anchor">' + escapeHTML(anchorLabel) + '</span>');
                }
                const counts = noteTaskCounts(target);
                if (counts.total > 0) {
                  const done = counts.checked === counts.total;
                  const fill = (counts.checked / counts.total) * 28;
                  parts.push(
                    '<span class="note-link-progress' +
                      (done ? ' completed' : '') +
                      '"><span class="note-link-bar"><span class="progress" style="width:' +
                      fill.toFixed(1) +
                      'px"></span><span class="progress-remaining"></span></span>' +
                      counts.checked +
                      '\u00a0of\u00a0' +
                      counts.total +
                      '</span>',
                  );
                }
                if (target.tagIds?.length && state.env.tagsById) {
                  for (const tagId of target.tagIds) {
                    const tag = state.env.tagsById.get(tagId);
                    if (!tag) continue;
                    const color = /^#[0-9a-f]{3,8}$/i.test(tag.color || '') ? tag.color : 'var(--ed-muted)';
                    parts.push(
                      '<span class="note-link-tag" style="--tag-color:' +
                        color +
                        '">' +
                        escapeHTML(tag.name) +
                        '</span>',
                    );
                  }
                }
                const rich = new state.Token('html_inline', '', 0);
                rich.content = parts.join('');
                token.children.splice(j + 1, closeIndex - j - 1, rich);
                j = j + 2;
                link = false;
                continue;
              }
            }
          }
        } else if (child.type === 'link_close') link = false;
        else if (child.type === 'code_inline' && link) child.meta = { ...child.meta, linked: true };
      }
    }
    if (token.type === 'blockquote_open') {
      const content = state.tokens[i + 2]?.children;
      const alert =
        content?.[0]?.type === 'text' &&
        content[0].content.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:$|\s+)/i);
      if (alert) {
        const name = alert[1].toLowerCase();
        token.attrSet('class', 'ed-alert ed-alert-' + name);
        token.attrSet('data-alert-type', name[0].toUpperCase() + name.slice(1));
        content[0].content = content[0].content.slice(alert[0].length);
        if (content[1]?.type === 'softbreak') content.splice(1, 1);
      }
    }
    if (token.type === 'heading_open') {
      const label = state.tokens[i + 1]?.content || '';
      const base = headingSlug(label),
        index = seen.get(base) || 0,
        slug = index ? base + '-' + index : base;
      seen.set(base, index + 1);
      token.attrSet('id', slug);
      state.env.outline.push({ label, line: token.map[0] + 1, level: Number(token.tag.slice(1)), slug });
    }
    if (token.type === 'list_item_open') {
      const line = documentLines[token.map?.[0]] || '';
      const m = line.match(/^\s*(?:[-+*]|\d+[.)])\s+\[([ xX])\]\s+/);
      if (!m) continue;
      const inline = state.tokens[i + 2],
        child = inline?.children?.[0];
      if (child?.type !== 'text' || !/^\[[ xX]\]\s/.test(child.content)) continue;
      child.content = child.content.replace(/^\[[ xX]\]\s+/, '');
      const checked = m[1] !== ' ';
      const task = new state.Token('html_inline', '', 0);
      task.content =
        '<input type="checkbox" class="preview-task" data-task-line="' +
        token.map[0] +
        '" aria-label="Toggle task" ' +
        (checked ? 'checked' : '') +
        '> ';
      inline.children.unshift(task);
      token.attrSet('class', 'task-item');
      state.env.tasks.total++;
      if (checked) state.env.tasks.checked++;
      state.env.outline.push({
        label: line.slice(m[0].length),
        line: token.map[0] + 1,
        level: 0,
        task: true,
      });
    }
  }
});
const INLINE_COPY_SVG =
  '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M4 2a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V2zm2-1a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1H6z"/><path fill="currentColor" d="M2 5a1 1 0 0 0-1 1v8a2 2 0 0 0 2 2h6a1 1 0 0 0 1-1v-1h-1v1H3a1 1 0 0 1-1-1V6h1V5H2z"/></svg>';
const defaultCode = md.renderer.rules.code_inline;
md.renderer.rules.code_inline = (tokens, i, opts, env, renderer) => {
  const value = tokens[i].content,
    code = defaultCode(tokens, i, opts, env, renderer);
  const color =
    /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value) ||
    /^(?:rgba?|hsla?)\([0-9.% ,/+-]+\)$/i.test(value);
  const rendered = color
    ? code + '<i class="ed-colorchip" style="background-color:' + value + '"></i>'
    : code;
  if (tokens[i].meta?.linked || env?.printMode) return rendered;
  return (
    '<span class="ed-inline-code">' +
    rendered +
    '<button type="button" class="ed-inline-code-copy" data-copy-code data-inline-copy title="' +
    escapeHTML(tr('Copy inline code')) +
    '" aria-label="' +
    escapeHTML(tr('Copy inline code')) +
    '">' +
    INLINE_COPY_SVG +
    '</button></span>'
  );
};
const defaultImage = md.renderer.rules.image;
md.renderer.rules.image = (tokens, i, options, env, renderer) => {
  const token = tokens[i],
    source = token.attrGet('src');
  const translated = env.assetUrl?.(source);
  token.attrSet('data-original-src', source);
  if (translated) token.attrSet('src', translated);
  const { width, height } = parseImageSize(token.content);
  if (typeof window !== 'undefined' && !env.printMode && !location.hash.startsWith('#print')) {
    token.attrSet('src', thumbnailUrl(translated || source, width));
    token.attrSet('decoding', 'async');
  }
  token.attrSet('data-align', imageAlignment(token.content));
  const styles = [];
  const cssW = cssImageDimension(width);
  const cssH = cssImageDimension(height);
  if (cssW) {
    if (/^\d+$/.test(width)) token.attrSet('width', width);
    styles.push('width:' + cssW);
  }
  if (cssH) {
    if (/^\d+$/.test(height)) token.attrSet('height', height);
    styles.push('height:' + cssH);
  }
  if (styles.length) token.attrSet('style', styles.join(';'));
  token.attrSet('loading', 'lazy');
  return defaultImage(tokens, i, options, env, renderer);
};
const GITHUB_SVG =
  '<svg class="ed-fence-gh" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 0.28a12 12 0 0 0 -3.72 23.41l0.28 0a1 1 0 0 0 0.7 -0.24 1.05 1.05 0 0 0 0.36 -0.82v-0.21l0 -1.09a0.49 0.49 0 0 0 -0.19 -0.33 0.5 0.5 0 0 0 -0.41 -0.1c-2.69 0.58 -3.26 -1.1 -3.29 -1.21A4.64 4.64 0 0 0 4 17.5l-0.15 -0.11a0.73 0.73 0 0 1 0.38 -0.07 1.48 1.48 0 0 1 1.14 0.88 3 3 0 0 0 4 1.16 0.53 0.53 0 0 0 0.3 -0.36 2 2 0 0 1 0.56 -1.22 0.5 0.5 0 0 0 0.15 -0.53 0.49 0.49 0 0 0 -0.42 -0.35c-2.37 -0.27 -4.8 -1.1 -4.8 -5.19a4 4 0 0 1 1.06 -2.78 0.49 0.49 0 0 0 0.09 -0.52A3.56 3.56 0 0 1 6.32 6a5.57 5.57 0 0 1 2.52 1.15 0.48 0.48 0 0 0 0.42 0.06A10.66 10.66 0 0 1 12 6.85a10.31 10.31 0 0 1 2.75 0.36 0.46 0.46 0 0 0 0.41 -0.06A5.53 5.53 0 0 1 17.68 6a3.54 3.54 0 0 1 0 2.38 0.48 0.48 0 0 0 0.1 0.52 4 4 0 0 1 1.05 2.75c0 4.1 -2.43 4.92 -4.81 5.18a0.49 0.49 0 0 0 -0.42 0.35 0.49 0.49 0 0 0 0.15 0.52 2.23 2.23 0 0 1 0.61 1.75v3.18a1.06 1.06 0 0 0 0.37 0.82 1.18 1.18 0 0 0 1.06 0.19A12 12 0 0 0 12 0.28Z"/></svg>';
md.renderer.rules.fence = (tokens, i, options, env) => {
  const t = tokens[i];
  if (t.meta?.decision) return decisionHTML(t.meta.decision, escapeHTML);
  const { lang, meta } = parseFenceMeta(t.info);
  const source = t.content.replace(/\n$/, '');
  const lineStart = t.map ? t.map[0] + 1 : 1;
  const lineEnd = t.map ? Math.max(lineStart, t.map[1]) : lineStart;
  if (lang === 'mermaid')
    return (
      '<figure class="ed-diagram" data-source-line="' +
      lineStart +
      '" data-source-line-end="' +
      lineEnd +
      '"><pre class="mermaid-source">' +
      escapeHTML(source) +
      '</pre></figure>'
    );
  if (lang && !hljs.getLanguage(lang)) ensureLanguage(lang);
  let marked;
  if (hljs.getLanguage(lang)) {
    const cacheKey = lang + '\0' + source;
    marked = lruGet(fenceHljsCache, cacheKey);
    if (marked === undefined) {
      marked = hljs.highlight(source, { language: lang, ignoreIllegals: true }).value;
      lruSet(fenceHljsCache, cacheKey, marked, FENCE_HLJS_CACHE_MAX);
    }
  } else {
    marked = escapeHTML(source);
  }
  const title = meta.title || '';
  const filename = meta.filename || meta.file || '';
  const rawUrl = meta.url || '';
  const safeUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : '';
  const isGithub = safeUrl.startsWith('https://github.com/');
  const cleanDisplayUrl = safeUrl.replace(/#.*$/, '');
  const shortUrl = isGithub ? cleanDisplayUrl.slice(19) : cleanDisplayUrl;
  const lineRange = meta.line || '';
  const [rangeStart, rangeEnd] = lineRange ? lineRange.split('-').map(Number) : [];
  const ref = meta.branch || meta.commit || '';
  const isCommit = Boolean(!meta.branch && meta.commit);
  const first = Number(meta.start || meta.lineStart || (Number.isFinite(rangeStart) ? rangeStart : 1)) || 1;
  const nums = source
    .split('\n')
    .map((_, idx) => first + idx)
    .join('\n');
  const copyBtn =
    (typeof location !== 'undefined' && !location.hash.startsWith('#print')
      ? '<button type="button" data-code-fold title="' + escapeHTML(tr('Fold code')) + '">⌄</button>'
      : '') +
    '<button type="button" data-copy-code title="' +
    escapeHTML(tr('Copy code')) +
    '">' +
    escapeHTML(tr('Copy')) +
    '</button>';
  const badge = lang
    ? '<span class="ed-fence-meta-badge" data-lang="' +
      escapeHTML(lang.toLowerCase()) +
      '">' +
      escapeHTML(lang) +
      '</span>'
    : '';
  const hasRichMeta = Boolean(title || filename || safeUrl || lineRange || ref);
  let header;
  if (hasRichMeta) {
    const icon = isGithub ? '<div class="ed-fence-meta-icon">' + GITHUB_SVG + '</div>' : badge;
    const details = [];
    if (title) details.push('<div class="ed-fence-title">' + escapeHTML(title) + '</div>');
    if (filename && !env.printMode) {
      details.push(
        '<div class="project-line"><button type="button" data-project-file="' +
          escapeHTML(filename) +
          '" data-project-line="' +
          fenceLine(meta) +
          '">' +
          escapeHTML(filename) +
          '</button>' +
          '<span class="local-commit"></span>' +
          (safeUrl
            ? '<a target="_blank" rel="noopener noreferrer" href="' +
              escapeHTML(safeUrl) +
              '" title="' +
              escapeHTML(safeUrl) +
              '">↗</a>'
            : '') +
          '</div>',
      );
    } else if (safeUrl) {
      details.push(
        '<a class="ed-fence-filename" href="' +
          escapeHTML(safeUrl) +
          '" target="_blank" rel="noopener noreferrer">' +
          escapeHTML(filename || shortUrl) +
          '</a>',
      );
    } else if (filename) {
      details.push('<span class="ed-fence-filename">' + escapeHTML(filename) + '</span>');
    }
    const infoParts = [];
    if (Number.isFinite(rangeStart) && Number.isFinite(rangeEnd) && rangeEnd > rangeStart) {
      infoParts.push(
        '<span class="ed-fence-info-item">' +
          escapeHTML(tr('Lines {start} to {end}', { start: rangeStart, end: rangeEnd })) +
          '</span>',
      );
    } else if (lineRange) {
      infoParts.push(
        '<span class="ed-fence-info-item">' +
          escapeHTML(tr('Line at {line}', { line: lineRange })) +
          '</span>',
      );
    }
    if (ref) {
      const displayRef = isCommit && ref.length > 10 ? ref.slice(0, 7) : ref;
      infoParts.push(
        '<span class="ed-fence-info-item ' +
          (isCommit ? 'commit' : 'branch') +
          '">' +
          escapeHTML(tr('in {ref}', { ref: displayRef })) +
          '</span>',
      );
    }
    if (infoParts.length) {
      details.push('<div class="ed-fence-info">' + infoParts.join(' ') + '</div>');
    }
    header =
      '<div class="ed-fence-label ed-fence-meta"><div class="ed-fence-meta-left">' +
      icon +
      '<div class="ed-fence-meta-body">' +
      details.join('') +
      '</div></div>' +
      copyBtn +
      '</div>';
  } else {
    header =
      '<div class="ed-fence-label"><span>' +
      (badge || escapeHTML(tr('Plain text'))) +
      '</span>' +
      copyBtn +
      '</div>';
  }
  return (
    '<div class="ed-fence" data-source-line="' +
    lineStart +
    '" data-source-line-end="' +
    lineEnd +
    '">' +
    header +
    '<pre><span aria-hidden="true" class="ed-line-nums">' +
    nums +
    '</span><code class="hljs">' +
    marked +
    '</code></pre></div>'
  );
};

export function parseNote(body, assetUrl, context = {}) {
  const notesById = Array.isArray(context.notes) ? new Map(context.notes.map((n) => [n.id, n])) : null;
  const tagsById = Array.isArray(context.tags) ? new Map(context.tags.map((t) => [t.id, t])) : null;
  const env = {
    outline: [],
    decisions: [],
    tasks: { total: 0, checked: 0 },
    assetUrl,
    notesById,
    tagsById,
    printMode: Boolean(context.printMode),
  };
  const html = applyPluginMarkdownTransforms(md.render(body || '', env), context);
  return { html, outline: env.outline, tasks: env.tasks, decisions: env.decisions };
}

export function parseNoteLink(raw) {
  const match = raw.match(/^t-note:\/\/(?:note\/|note:)([^#?]+)(?:#(.+))?$/i);
  if (!match) return null;
  try {
    return { id: decodeURIComponent(match[1]), anchor: match[2] ? decodeURIComponent(match[2]) : undefined };
  } catch {
    return null;
  }
}
