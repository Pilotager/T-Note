// Invoked only from the extension popup in an isolated world on the selected tab.
globalThis.tNoteReadPage = function (mode) {
  const title = document.title.trim() || location.hostname;
  const url = location.href;
  if (!['https:', 'http:', 'file:'].includes(location.protocol))
    throw new Error('This page cannot be clipped.');
  if (mode === 'link')
    return {
      title,
      body: '[' + title.replace(/[[\]\\]/g, '\\$&') + '](<' + url.replace(/[<>]/g, encodeURIComponent) + '>)',
    };
  if (mode === 'kindle') {
    const isNotebook = /^read\.amazon\./.test(location.hostname) && location.pathname.startsWith('/notebook');
    if (!isNotebook) throw new Error('Open a book on your Amazon Kindle Notebook page first.');
    const box =
      document.querySelector('#kp-notebook-annotations, #kp-notebook-annotation-portal, main') || document;
    const bookTitle =
      document
        .querySelector(
          '#kp-notebook-annotations-header h3, #kp-notebook-annotations h3, .kp-notebook-library-selected h2',
        )
        ?.textContent.trim() || title;
    const highlights = [
      ...box.querySelectorAll('[id="highlight"], .kp-notebook-highlight, [data-highlight-content]'),
    ]
      .filter((el) => !el.querySelector('[id="highlight"]'))
      .map((el) => ({ title: bookTitle, text: el.textContent.trim(), source: url }))
      .filter((h) => h.text);
    if (!highlights.length)
      throw new Error(
        'No visible highlights in this book. Select the book in Kindle Notebook, or import My Clippings.txt.',
      );
    return { highlights };
  }
  let root;
  if (mode === 'selection') {
    const sel = getSelection();
    if (!sel?.rangeCount || sel.isCollapsed) throw new Error('Select text on this page before clipping it.');
    root = document.createElement('div');
    for (let i = 0; i < sel.rangeCount; i++) root.append(sel.getRangeAt(i).cloneContents());
  } else {
    const copy = document.cloneNode(true);
    const article = new Readability(copy, { charThreshold: 80 }).parse();
    if (article?.content) {
      root = document.createElement('div');
      root.innerHTML = article.content;
    } else root = (document.querySelector('article,main,[role=main]') || document.body).cloneNode(true);
  }
  root.querySelectorAll('script,style,noscript,form,iframe,nav,template').forEach((el) => el.remove());
  for (const el of root.querySelectorAll('[href],[src]'))
    for (const k of ['href', 'src']) {
      if (!el.hasAttribute(k)) continue;
      try {
        const target = new URL(el.getAttribute(k), document.baseURI);
        if (['http:', 'https:', 'mailto:'].includes(target.protocol)) el.setAttribute(k, target.href);
        else el.removeAttribute(k);
      } catch {
        el.removeAttribute(k);
      }
    }
  const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
  td.use(turndownPluginGfm.gfm);
  const content = td.turndown(root);
  if (!content.trim()) throw new Error('No text was found. Select text or choose Link only.');
  return { title, body: content + '\n\n[Source](<' + url.replace(/[<>]/g, encodeURIComponent) + '>)' };
};
