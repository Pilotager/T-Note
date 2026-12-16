import { tr } from './locale';

export function decisionHTML(item, escape) {
  const { line, end, question, options, selected, reason } = item;
  const decided = selected !== null;
  const choices = options.map(
    (option, i) =>
      `<label class="decision-option"><input type="radio" name="choice" value="${i}" required${option === selected ? ' checked' : ''}><span>${escape(option)}</span></label>`,
  );
  // Only the editable preview enables the fieldset. History, tooltips and print are inert.
  return `<form class="ed-decision" data-source-line="${line}" data-source-line-end="${end}" data-decided="${decided}">
    <fieldset disabled>
      <legend><span class="decision-status">${escape(tr(decided ? 'Decided' : 'Awaiting decision'))}</span>${escape(question)}</legend>
      ${choices.join('')}
      <div class="decision-footer">
        <input type="text" name="reason" aria-label="${escape(tr('Decision reason'))}" placeholder="${escape(tr('Reason (optional)'))}" value="${escape(reason)}">
        ${decided ? `<button type="button" data-reopen>${escape(tr('Reopen'))}</button>` : ''}
        <button type="submit">${escape(tr(decided ? 'Save changes' : 'Confirm choice'))}</button>
      </div>
      ${reason ? `<p class="decision-reason">${escape(reason)}</p>` : ''}
    </fieldset>
  </form>`;
}
