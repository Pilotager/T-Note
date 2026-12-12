import { useEffect, useMemo, useRef, useState } from 'react';
import { parseNote } from '../../lib/markdown';
import { hasMarkdownTransforms } from '../../lib/plugin-runtime';
const empty = { html: '', outline: [], tasks: { total: 0, checked: 0 } };
const recent = new Map();
export function usePreview(enabled, key, text, notes, tags, assetUrl, locale, revision) {
  const worker = useRef(),
    seq = useRef(0);
  const [failed, fail] = useState(false),
    [ready, set] = useState(null);
  const custom = hasMarkdownTransforms();
  const links = enabled && text.includes('t-note://');
  const rich = custom || links;
  const background =
    enabled && !failed && !rich && text.length >= 48000 && !/[\x60~]{3}|\$|\]\s*:\s*[^ ]|\[\^/.test(text);
  useEffect(() => () => worker.current?.terminate(), []);
  useEffect(() => {
    if (!background) return;
    const id = ++seq.current;
    const timer = setTimeout(() => {
      try {
        const w = (worker.current ??= new Worker(new URL('/preview-worker.js', location.href), {
          type: 'module',
        }));
        w.onerror = () => fail(true);
        w.onmessage = ({ data }) => {
          if (data.id !== seq.current) return;
          if (data.error) fail(true);
          else set({ key, text, parsed: data.result });
        };
        w.postMessage({ id, text, locale });
      } catch {
        fail(true);
      }
    }, 30);
    return () => {
      seq.current++;
      clearTimeout(timer);
    };
  }, [background, key, text, locale]);
  const parsed = useMemo(() => {
    if (!enabled || background) return empty;
    const entry = recent.get(key);
    if (!rich && entry?.text === text && entry.locale === locale && entry.revision === revision)
      return entry.result;
    const result = parseNote(text, assetUrl, rich ? { notes, tags } : {});
    if (!rich && text.length < 300000) {
      recent.delete(key);
      recent.set(key, { text, locale, revision, result });
      if (recent.size > 10) recent.delete(recent.keys().next().value);
    }
    return result;
  }, [
    enabled,
    key,
    background,
    text,
    assetUrl,
    rich,
    rich ? notes : null,
    rich ? tags : null,
    locale,
    revision,
  ]);
  return background
    ? ready?.key === key
      ? { ...ready.parsed, pending: ready.text !== text }
      : { ...empty, pending: true }
    : parsed;
}
