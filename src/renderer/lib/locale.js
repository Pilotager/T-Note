import { useSyncExternalStore } from 'react';
import messages from '../../shared/locale.cjs';
import { fold, getBridge } from './bridge';
let current = messages.resolveLanguage(fold.initialLanguage, navigator.languages);
const subscribers = new Set();
function apply(locale) {
  if (locale !== 'en' && locale !== 'zh-CN') return;
  document.documentElement.lang = locale;
  if (current === locale) return;
  current = locale;
  for (const fn of subscribers) fn();
}
apply(current);
let generation = 0;
fold.onLanguage((locale) => {
  generation++;
  apply(locale);
});
const initialGeneration = generation;
getBridge()
  ?.system('language')
  .then((locale) => {
    if (generation === initialGeneration) apply(locale);
  })
  .catch(() => {});
function subscribe(fn) {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}
export const getLocale = () => current;
export const useLanguage = () => useSyncExternalStore(subscribe, getLocale);
export const tr = (key, values) => messages.translate(current, key, values);
export const bookName = (book) => (book?.id === 'inbox' && book.name === 'Inbox' ? tr('Inbox') : book?.name);
export function commandLabel(id) {
  const translated = tr(id);
  if (translated !== id) return translated;
  const label = id.split(':').at(-1).replaceAll('-', ' ');
  return label.charAt(0).toUpperCase() + label.slice(1);
}
export function localizedTemplate(template) {
  return {
    ...template,
    builtinName: template.name,
    builtinCategory: template.category,
    name: tr(template.name),
    category: tr(template.category),
    body: template.body
      .replace(/^## (.+)$/gm, (_line, s) => '## ' + tr(s))
      .replace(' - Daily Report"', ' - ' + tr('Daily Report') + '"'),
  };
}

export const feedback = (message) => messages.diagnostic(current, message);
