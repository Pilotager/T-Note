import React, { useState } from 'react';
import { Dialog } from '../../components/Dialogs';
import { tr } from '../../lib/locale';
import { decisionContent } from '../../../shared/decisions.cjs';

export function DecisionDialog({ close, insert }) {
  const [question, setQuestion] = useState('');
  const [choices, setChoices] = useState('');
  const options = choices
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const duplicate = new Set(options).size !== options.length;
  const valid = question.trim() && !/^`{3,}$/.test(question.trim()) && options.length >= 2 && !duplicate;
  return (
    <Dialog title="Insert decision…" onClose={close}>
      <form
        className="fieldform"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          const body = decisionContent({ question: question.trim(), options });
          insert('```decision\n' + body + '\n```');
        }}
      >
        <label>
          {tr('Question')}
          <input value={question} onChange={(e) => setQuestion(e.target.value)} required />
        </label>
        <label>
          {tr('Options, one per line')}
          <textarea rows={4} value={choices} onChange={(e) => setChoices(e.target.value)} required />
        </label>
        <p>
          {tr(
            duplicate
              ? 'Each option must be different.'
              : 'Add at least two options. Choose one in preview or split view.',
          )}
        </p>
        <footer>
          <button type="button" onClick={close}>
            {tr('Cancel')}
          </button>
          <button type="submit" className="primary" disabled={!valid}>
            {tr('Insert')}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
