export const starterBooks = {
  'Product development': [
    'Features',
    'Bugs',
    'Performance',
    'Experiments',
    'Technical Chores',
    'Release Notes',
    'Decisions',
  ],
  'Side projects': ['Ideas', 'Projects'],
  'Daily Journal': [],
  Reading: ['Book Summaries', 'Reading Notes'],
};
export function startingPages(preset) {
  if (preset === 'Daily Journal')
    return [{ title: 'Daily Report', body: '## Completed\n\n## In progress\n\n## Next steps' }];
  return [];
}
