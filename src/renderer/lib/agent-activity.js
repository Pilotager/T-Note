import { tr } from './locale';

const labels = {
  read_note: 'Read note',
  get_outline: 'Read outline',
  get_section: 'Read section',
  list_decisions: 'Read decisions',
  get_attachment: 'Read attachment',
  create_note: 'Created note',
  update_note: 'Updated note',
  patch_note: 'Edited text',
  update_section: 'Updated section',
  toggle_task: 'Updated task',
  batch_update_notes: 'Bulk update',
  trash_note: 'Moved to trash',
  create_notebook: 'Created notebook',
  create_tag: 'Created tag',
};
export function activityLabel(event) {
  return tr(labels[event.operation || event.action] || event.action);
}
