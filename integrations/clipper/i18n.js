export const msg = (key, ...values) => chrome.i18n.getMessage(key, values.map(String));
document.documentElement.lang = msg('uiLanguage');
for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = msg(el.dataset.i18n);
const errors = {
  'No visible highlights in this book. Select the book in Kindle Notebook, or import My Clippings.txt.':
    'unavailableKindle',
  'Open Connection and enter your local API port and token.': 'badConnection',
  'T-Note is unreachable. Open T-Note and check the local API connection.': 'unavailable',
  'This file contains no readable Kindle highlights.': 'noHighlights',
  'This page cannot be clipped.': 'badPage',
  'Open a book on your Amazon Kindle Notebook page first.': 'openKindle',
  'Select text on this page before clipping it.': 'selectText',
  'No text was found. Select text or choose Link only.': 'noText',
};
export const errorText = (text) => (Object.hasOwn(errors, text) ? msg(errors[text]) : text);
