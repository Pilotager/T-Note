import { parseDocument } from 'yaml';

const dayFormat = "{{ 'now' | date: '%Y-%m-%d' }}";
const definitions = {
  Brainstorming: [
    ['Idea', ['Observation', 'Idea', 'Smallest useful experiment']],
    ['Feasibility spike', ['Question', 'Constraints', 'Experiment', 'Finding']],
    ['Options comparison', ['Decision to make', 'Options', 'Trade-offs', 'Decision']],
  ],
  Debugging: [
    [
      'Bug fix',
      ['Observed behavior', 'Expected behavior', 'Steps to reproduce', 'Root cause', 'Fix and verification'],
    ],
    ['Crash bug', ['Environment', 'Crash signature', 'Reproduction', 'Resolution']],
    [
      'Race condition bug',
      ['Competing operations', 'Timeline', 'Expected ordering', 'Correction', 'Regression check'],
    ],
    ['Troubleshooting log', ['Symptom', 'What changed', 'Investigation log', 'Result']],
  ],
  Documentation: [
    ['Architecture decision record', ['Context', 'Options considered', 'Decision', 'Consequences']],
    ['Server architecture', ['Responsibilities', 'Components', 'Data flow', 'Operations']],
  ],
  Learning: [
    ['Codebase exploration', ['Entry point', 'Important modules', 'Call path', 'Open questions']],
    ['Concept deep dive', ['Concept', 'Working example', 'Limitations', 'Further reading']],
    ['Reading summary', ['Source', 'Central argument', 'My notes', 'Follow-up']],
    ['Tool hands-on', ['Setup', 'Exercise', 'Observations', 'Useful commands']],
  ],
  Planning: [
    ['Feature planning', ['Problem', 'User flow', 'Scope', 'Acceptance criteria']],
    ['Implementation plan', ['Objective', 'Current behavior', 'Changes', 'Verification']],
    ['Project brief', ['Background', 'Outcome', 'Scope', 'Milestones']],
    ['Refactoring plan', ['Current design', 'Target design', 'Migration steps', 'Regression checks']],
    ['Release plan', ['Changes', 'Release checklist', 'Validation', 'Rollback']],
    ['Test plan', ['Scope', 'Test data', 'Cases', 'Results']],
    ['Architectural changes', ['Current architecture', 'Proposal', 'Compatibility', 'Rollout']],
  ],
  Productivity: [
    ['Chore', ['Task', 'Steps', 'Completion check']],
    ['Daily Report', ['Completed', 'In progress', 'Blockers', 'Next steps']],
    ['Meeting notes', ['Participants', 'Agenda', 'Discussion', 'Decisions', 'Action items']],
  ],
  Publishing: [
    ['Audience analysis', ['Audience', 'Questions', 'Evidence', 'Angle']],
    ['Blog post', ['Opening', 'Main idea', 'Examples', 'Conclusion']],
    ['Video plan', ['Goal', 'Outline', 'Shot list', 'Production notes']],
  ],
  'Web development': [
    ['Page spec', ['Goal', 'Content', 'Interactions', 'Responsive behavior', 'Acceptance criteria']],
    ['Website design', ['Audience', 'Visual direction', 'Navigation', 'Layouts', 'Accessibility']],
    ['Website outline', ['Purpose', 'Pages', 'Navigation', 'Content needed']],
  ],
};

export const builtinTemplates = Object.entries(definitions).flatMap(([category, entries]) =>
  entries.map(([name, headings]) => ({
    id: 'builtin-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name,
    category,
    body:
      (name === 'Daily Report'
        ? '---\n_template:\n  title: "' + dayFormat + ' - Daily Report"\n  tags: [report]\n---\n\n'
        : '') + headings.map((h) => '## ' + h + '\n\n').join(''),
  })),
);

function dateFormat(date, format) {
  const pad = (n) => String(n).padStart(2, '0');
  const locale = (key, style) => date.toLocaleString('en-US', { [key]: style });
  const values = {
    Y: date.getFullYear(),
    y: pad(date.getFullYear() % 100),
    m: pad(date.getMonth() + 1),
    d: pad(date.getDate()),
    e: String(date.getDate()).padStart(2, ' '),
    H: pad(date.getHours()),
    I: pad(date.getHours() % 12 || 12),
    M: pad(date.getMinutes()),
    S: pad(date.getSeconds()),
    A: locale('weekday', 'long'),
    a: locale('weekday', 'short'),
    B: locale('month', 'long'),
    b: locale('month', 'short'),
    p: date.getHours() < 12 ? 'AM' : 'PM',
    '%': '%',
  };
  return format.replace(/%([A-Za-z%])/g, (match, key) => values[key] ?? match);
}

function expandValue(raw, date) {
  return String(raw ?? '')
    .replace(/\{\{\s*(['"])now\1\s*\|\s*date:\s*(['"])(.*?)\2\s*\}\}/g, (_all, _q1, _q2, format) =>
      dateFormat(date, format),
    )
    .replace(/\{\%\s*uuid\s*\%\}/g, () => crypto.randomUUID());
}

function extractOptions(source) {
  const match = /^(?:\uFEFF)?---[\t ]*\r?\n([\s\S]*?)\r?\n---[\t ]*(?:\r?\n|$)/.exec(source);
  if (!match) return { body: source, options: {} };
  const parsed = parseDocument(match[1], { schema: 'core', uniqueKeys: true });
  if (parsed.errors.length || !parsed.has('_template')) return { body: source, options: {} };
  const node = parsed.get('_template', true);
  let options;
  try {
    options = node?.toJSON?.() ?? {};
  } catch {
    return { body: source, options: {} };
  }
  if (!options || Array.isArray(options) || typeof options !== 'object') return { body: source, options: {} };
  parsed.delete('_template');
  const metadata = parsed.contents?.items?.length ? '---\n' + parsed.toString() + '---\n\n' : '';
  return { body: metadata + source.slice(match[0].length).replace(/^\r?\n/, ''), options };
}

export function expandTemplate(template, date = new Date()) {
  const { body, options } = extractOptions(String(template.body ?? ''));
  const tags = [
    ...new Set(
      [...(Array.isArray(template.tags) ? template.tags : []), ...[].concat(options.tags || [])]
        .filter((t) => typeof t === 'string' && t.trim())
        .map((t) => t.trim()),
    ),
  ];
  const status = options.status || template.status;
  const book = options.notebook || template.book;
  // A quoted heading beginning with ! makes that entire quoted block author-only.
  const output = body.replace(/^ {0,3}>\s*#{1,6}\s+![^\n]*(?:\r?\n {0,3}>[^\n]*)*(?:\r?\n)?/gm, '');
  return {
    title: expandValue(options.title || template.title || template.name, date),
    body: expandValue(output, date),
    ...(tags.length ? { tags } : {}),
    ...(book && typeof book === 'string' ? { book } : {}),
    ...(['none', 'active', 'onHold', 'completed', 'dropped'].includes(status) ? { status } : {}),
  };
}
