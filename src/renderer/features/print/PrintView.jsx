import React, { useEffect, useRef, useState } from 'react';
import { fold } from '../../lib/bridge';
import { getLocale, tr } from '../../lib/locale';
import { ensureMarkdownAssets, parseNote } from '../../lib/markdown';
import { renderDiagrams } from '../../lib/diagrams';

export default function PrintView() {
  const root = useRef(null);
  const [content, setContent] = useState(null),
    [complete, setComplete] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    const params = new URLSearchParams(location.hash.split('?')[1]);
    const id = params.get('note');
    const includeTitle = params.get('title') !== '0';
    const includeMeta = params.get('meta') === '1';
    fold
      .load()
      .then(async ({ notes, tags }) => {
        const n = notes.find((entry) => entry.id === id);
        if (!n) throw Error('Note not found.');
        await ensureMarkdownAssets(n.body);
        setContent({
          title: n.title || 'Untitled',
          includeTitle,
          includeMeta,
          createdAt: n.createdAt,
          updatedAt: n.updatedAt,
          tagNames: (n.tagIds || [])
            .map((tid) => tags.find((t) => t.id === tid)?.name)
            .filter(Boolean),
          __html: parseNote(n.body, (url) => url, { notes, tags, printMode: true }).html,
        });
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!content) return;
    const run = async () => {
      await renderDiagrams(root.current, false, () => false);
      await Promise.race([
        Promise.all([...root.current.querySelectorAll('img')].map((img) => img.decode().catch(() => {}))),
        new Promise((resolve) => setTimeout(resolve, 6500)),
      ]);
      await document.fonts.ready;
      setComplete(true);
    };
    run().catch((e) => setError(e.message));
  }, [content]);
  return (
    <main
      ref={root}
      className="print-note"
      data-print-ready={complete ? 'yes' : error ? 'error' : 'pending'}
      data-error={error}
    >
      {content && (
        <>
          {content.includeTitle && <h1>{content.title}</h1>}
          {content.includeMeta && (
            <p
              className="print-meta"
              style={{ fontSize: 12, color: '#64748b', marginTop: 0, marginBottom: 18 }}
            >
              {tr('Created')}: {new Date(content.createdAt).toLocaleString(getLocale())} · {tr('Updated')}:{' '}
              {new Date(content.updatedAt).toLocaleString(getLocale())}
              {content.tagNames.length ? ' · ' + content.tagNames.map((t) => '#' + t).join(' ') : ''}
            </p>
          )}
          <article dangerouslySetInnerHTML={{ __html: content.__html }} />
        </>
      )}
      {error}
    </main>
  );
}
