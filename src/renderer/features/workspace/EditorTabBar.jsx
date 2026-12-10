import React, { useMemo } from 'react';
import { Pin, Plus, X } from 'lucide-react';
import { tr } from '../../lib/locale';

export const EditorTabBar = React.memo(function EditorTabBar({
  tabs,
  notes,
  activeId,
  onSelect,
  onClose,
  onTogglePin,
  onNewTab,
}) {
  const notesById = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);

  if (!tabs.length) return null;

  return (
    <div className="editor-tabs" role="tablist" aria-label={tr('Open tabs')}>
      <div className="editor-tabs-strip">
        {tabs.map((tab) => {
          const n = notesById.get(tab.id);
          if (!n || n.trashed) return null;
          const active = tab.id === activeId;
          const label = n.title || tr('Untitled');
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={active}
              className={
                'editor-tab' + (active ? ' active' : '') + (tab.pinned ? ' pinned' : '')
              }
              title={label}
              onClick={() => onSelect(tab.id)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onClose(tab.id);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onTogglePin(tab.id);
              }}
            >
              <button
                type="button"
                className="editor-tab-pin"
                title={tab.pinned ? tr('Unpin tab') : tr('Pin tab')}
                aria-label={tab.pinned ? tr('Unpin tab') : tr('Pin tab')}
                onClick={(e) => {
                  e.stopPropagation();
                  onTogglePin(tab.id);
                }}
              >
                <Pin size={11} />
              </button>
              <span className="editor-tab-title">{label}</span>
              <button
                type="button"
                className="editor-tab-close"
                title={tr('Close tab')}
                aria-label={tr('Close tab')}
                onClick={(e) => {
                  e.stopPropagation();
                  onClose(tab.id);
                }}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="editor-tab-add"
        title={tr('New Note (⌘ N)')}
        aria-label={tr('New Note')}
        onClick={onNewTab}
      >
        <Plus size={13} />
      </button>
    </div>
  );
});
