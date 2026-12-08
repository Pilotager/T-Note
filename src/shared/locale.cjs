const zh = require('./data/zh-CN.json');
const choices = ['system', 'en', 'zh-CN'];
function resolveLanguage(choice, systemLanguages = []) {
  if (choice === 'en' || choice === 'zh-CN') return choice;
  for (const value of systemLanguages) {
    if (/^zh(?:[-_]|$)/i.test(value)) return 'zh-CN';
    if (/^en(?:[-_]|$)/i.test(value)) return 'en';
  }
  return 'en';
}
function translate(locale, key, values) {
  if (typeof key !== 'string') return key;
  const message = locale === 'zh-CN' && Object.hasOwn(zh, key) ? zh[key] : key;
  return values
    ? message.replace(/\{(\w+)\}/g, (token, k) => (Object.hasOwn(values, k) ? String(values[k]) : token))
    : message;
}
function diagnostic(locale, message) {
  if (typeof message !== 'string') return message;
  const text = message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  if (locale !== 'zh-CN' || Object.hasOwn(zh, text)) return translate(locale, text);
  const patterns = [
    ['AI provider returned HTTP ', '. Verify the endpoint, model and credentials.'],
    ['GitHub returned HTTP ', '. Check your repository access.'],
    ...[
      'Could not save your edit: ',
      'Missing attachment ',
      'Invalid keymap selector: ',
      'Invalid binding in ',
      'Shortcut unavailable in macOS: ',
      'Unknown preference ',
      'CouchDB returned HTTP ',
    ].map((prefix) => [prefix, '']),
  ];
  for (const [start, end] of patterns)
    if (text.startsWith(start) && text.endsWith(end)) {
      const value = text.slice(start.length, end ? -end.length : undefined);
      return translate(locale, start + '{value}' + end, { value });
    }
  return text;
}
module.exports = { choices, resolveLanguage, translate, diagnostic };
