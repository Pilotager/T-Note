import { msg, errorText } from './i18n.js';
import { configuration, request } from './api.js';
import { parseClippings, saveHighlights } from './kindle.js';
const $ = (id) => document.getElementById(id);
const config = await configuration();
let tab,
  notebookReady = false,
  previewReady = false,
  items = [],
  readToken = 0;
function refreshSave() {
  $('save').disabled = !(notebookReady && previewReady);
}
function message(text) {
  $('message').textContent = text;
}
$('settings').onclick = () => chrome.runtime.openOptionsPage();
async function preview() {
  const token = ++readToken,
    mode = $('capture').value;
  const bulk = mode === 'kindle' || mode === 'clippings';
  $('ordinary').hidden = bulk;
  $('localfile').hidden = mode !== 'clippings';
  message('');
  previewReady = false;
  refreshSave();
  try {
    let reading;
    if (mode === 'clippings') {
      const file = $('file').files[0];
      if (!file) {
        message(msg('chooseFile'));
        return;
      }
      reading = { highlights: parseClippings(await file.text()) };
    } else {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['vendor/readability.js', 'vendor/turndown.js', 'vendor/turndown-gfm.js', 'capture.js'],
      });
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [mode],
        func: (m) => {
          try {
            return globalThis.tNoteReadPage(m);
          } catch (e) {
            return { error: e.message };
          }
        },
      });
      reading = result.result;
    }
    if (token !== readToken) return;
    if (reading?.error) throw new Error(reading.error);
    if (bulk) {
      items = reading.highlights;
      message(msg('found', items.length));
    } else {
      $('title').value = reading.title;
      $('body').value = reading.body;
    }
    previewReady = true;
    refreshSave();
  } catch (e) {
    if (token === readToken) message(errorText(e.message));
  }
}
$('capture').onchange = preview;
$('file').onchange = preview;
$('save').onclick = async () => {
  $('save').disabled = true;
  try {
    const bookId = $('book').value,
      mode = $('capture').value;
    if (mode === 'kindle' || mode === 'clippings') {
      const n = await saveHighlights(items, bookId, config, request, chrome.storage.local);
      message(msg('added', n));
    } else {
      await request(config, '/notes', {
        method: 'POST',
        data: { bookId, title: $('title').value, body: $('body').value },
      });
      message(msg('saved'));
    }
    await chrome.storage.local.set({ lastBook: bookId });
  } catch (e) {
    message(errorText(e.message));
    refreshSave();
  }
};
try {
  const books = await request(config, '/notebooks');
  $('book').replaceChildren();
  const map = new Map(books.map((b) => [b.id, b]));
  for (const b of books) {
    const parts = [],
      visited = new Set();
    let next = b;
    while (next && !visited.has(next.id)) {
      visited.add(next.id);
      parts.unshift(next.id === 'inbox' && next.name === 'Inbox' ? msg('inbox') : next.name);
      next = map.get(next.parentId);
    }
    $('book').append(new Option(parts.join(' / '), b.id));
  }
  if (books.some((b) => b.id === config.lastBook)) $('book').value = config.lastBook;
  notebookReady = books.length > 0;
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.url && /^https:\/\/read\.amazon\./.test(tab.url)) $('capture').value = 'kindle';
  await preview();
} catch (e) {
  message(errorText(e.message));
}
