import { tr } from '../lib/locale';
import { onControlCommand } from '../lib/events';
import { flushSync } from 'react-dom';
import React, { useCallback, useRef, useState } from 'react';
import { Check, Tag as TagIcon } from 'lucide-react';
// Native and remapped strokes dispatch the same control command. Keep handlers and focused DOM stable on rerender.
export function useControlKeys(callback) {
  const latest = useRef(callback);
  latest.current = callback;
  return useCallback((node) => {
    if (!node) return;
    const listener = (e) => {
      if (e.detail.handled) return;
      // A second stroke may immediately submit the selection made by the first.
      let handled = false;
      flushSync(() => {
        handled = latest.current(e.detail.command, e.detail.event, e.target);
      });
      if (handled) {
        e.detail.handled = true;
        e.stopPropagation();
      }
    };
    return onControlCommand(node, listener);
  }, []);
}
export function moveIndex(command, index, length) {
  if (command === 'core:select-first-item') return 0;
  if (command === 'core:select-last-item') return Math.max(0, length - 1);
  if (command === 'core:select-next-item') return Math.min(Math.max(0, length - 1), index + 1);
  if (command === 'core:select-prev-item') return Math.max(0, index - 1);
  return null;
}
export function TagChoices({ value, change, matches, chosen, apply, close }) {
  const [index, setIndex] = useState(0);
  const create = value.trim() && !matches.some((t) => t.name.toLowerCase() === value.trim().toLowerCase());
  const choices = create ? [...matches, null] : matches;
  const ref = useControlKeys((cmd, _e, target) => {
    const next = moveIndex(cmd, index, choices.length);
    if (next !== null) {
      setIndex(next);
      return true;
    }
    if (cmd === 'core:cancel') {
      close();
      target.closest('.ed-relative')?.querySelector('.ed-add-tag')?.focus();
      return true;
    }
    if (cmd === 'core:submit') {
      if (choices.length) apply(choices[Math.min(index, choices.length - 1)]);
      return true;
    }
    if (cmd === 'core:focus-item-list' && target.selectionStart === 0 && target.selectionEnd === 0) {
      const chips = target.closest('.ed-meta')?.querySelectorAll('.ed-tag:not([inert])');
      if (chips?.length) {
        close();
        chips[chips.length - 1].focus();
        return true;
      }
    }
    return false;
  });
  return (
    <div ref={ref} data-key-scope="tagInput">
      <input
        autoFocus
        placeholder={tr('Find or create a tag')}
        data-tag-input
        aria-label={tr('Tag name')}
        value={value}
        onChange={(e) => {
          change(e.target.value);
          setIndex(0);
        }}
      />
      {choices.map((t, i) => (
        <button
          key={t?.id || 'create'}
          className={i === index ? 'key-highlight' : ''}
          onMouseEnter={() => setIndex(i)}
          onClick={() => apply(t)}
        >
          {t ? (
            <>
              <TagIcon />
              {t.name}
              {chosen.includes(t.id) && <Check />}
            </>
          ) : (
            tr('Create “{name}”', { name: value.trim() })
          )}
        </button>
      ))}
    </div>
  );
}
const presets = [
  ['Proofread', 'Correct spelling, punctuation and grammar.'],
  ['Summarize', 'Summarize the selected passage.'],
  ['Improve writing', 'Improve clarity while preserving the original meaning.'],
  ['Reformat', 'Reformat the selection as clean Markdown.'],
  ['Create a Mermaid diagram', 'Represent the selection with a Mermaid diagram.'],
  ['Convert to Markdown table', 'Convert the selection to a Markdown table.'],
  ['Convert to bullet list', 'Convert the selection to a bullet list.'],
  ['Convert to task list', 'Convert the selection into a Markdown task list.'],
  ['Add headings', 'Organize the selection under descriptive headings.'],
];
export function AIInstruction({ item, change, submit, close }) {
  const [index, setIndex] = useState(0);
  const available = presets.filter(([title]) =>
    (title + ' ' + tr(title)).toLowerCase().includes(item.prompt.trim().toLowerCase()),
  );
  const ref = useControlKeys((cmd) => {
    const next = moveIndex(cmd, index, available.length);
    if (next !== null) {
      setIndex(next);
      return true;
    }
    if (cmd === 'core:cancel') {
      close();
      return true;
    }
    if (item.loading) return false;
    if (cmd === 'core:submit' || cmd === 'core:submit-preset-selection') {
      const preset = available[index];
      if (!preset && cmd === 'core:submit-preset-selection') return false;
      const prompt = preset?.[1] || item.prompt.trim();
      if (prompt) submit({ ...item, prompt });
      return true;
    }
    return false;
  });
  return (
    <div ref={ref} data-key-scope="ai">
      <textarea
        aria-label={tr('Editing instruction')}
        autoFocus
        rows={2}
        placeholder={tr('Describe the edit…')}
        value={item.prompt}
        onChange={(e) => {
          change({ ...item, prompt: e.target.value, result: undefined });
          setIndex(0);
        }}
      />
      {item.result === undefined && !item.loading && available.length > 0 && (
        <div className="ai-presets">
          {available.map(([name, prompt], i) => (
            <button
              type="button"
              key={tr(name)}
              className={i === index ? 'key-highlight' : ''}
              onMouseEnter={() => setIndex(i)}
              onClick={() => submit({ ...item, prompt })}
            >
              {tr(name)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
