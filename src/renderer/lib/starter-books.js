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
  Website: ['Design', 'Pages'],
  'Daily Journal': [],
  Reading: ['Book Summaries', 'Reading Notes'],
  Publishing: ['Blog Posts', 'Videos'],
};
export function startingPages(preset) {
  if (preset === 'Daily Journal')
    return [{ title: 'Daily Report', body: '## Completed\n\n## In progress\n\n## Next steps' }];
  if (preset === 'Website')
    return [{ title: 'Website outline', body: '## Audience\n\n## Goals\n\n## Pages' }];
  return [];
}
