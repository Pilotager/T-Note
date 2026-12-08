import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';

const RICH_HTML_RE = /<(?:a|b|strong|i|em|s|del|ul|ol|li|code|pre|table|h[1-6]|blockquote|hr|img)\b/i;

let cachedService = null;

function getTurndown(bulletMarker = '-') {
  if (cachedService && cachedService._bullet === bulletMarker) return cachedService;
  const td = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: ['-', '*', '+'].includes(bulletMarker) ? bulletMarker : '-',
    emDelimiter: '*',
    strongDelimiter: '**',
  });
  td.use(gfm);
  td.remove(['script', 'style', 'noscript', 'meta', 'link']);
  td._bullet = bulletMarker;
  cachedService = td;
  return td;
}

export function hasRichHtml(html) {
  return RICH_HTML_RE.test(String(html || ''));
}

export function convertHtmlToMarkdown(html, bulletMarker = '-') {
  const source = String(html || '').trim();
  if (!source || !hasRichHtml(source)) return '';
  try {
    const md = getTurndown(bulletMarker)
      .turndown(source)
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return md;
  } catch {
    return '';
  }
}
