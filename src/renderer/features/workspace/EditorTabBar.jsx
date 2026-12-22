import React, { useMemo, useRef, useState } from 'react';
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
  onMenu,
  onMove,
  onRename,
}) {
  const dragging = useRef(null);
  const [dropId, setDropId] = useState(null);
  const notesById = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);

  React.useLayoutEffect(() => {
    document.querySelector('.editor-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tabs, activeId]);
  function close(e, id) {
    const tab = e.currentTarget.closest('.editor-tab');
    if (!tab || matchMedia('(prefers-reduced-motion: reduce)').matches) return onClose(id);
    tab
      .animate(
        [
          { maxWidth: tab.offsetWidth + 'px', minWidth: 0 },
          { maxWidth: '0px', minWidth: 0, opacity: 0, paddingInline: 0 },
        ],
        { duration: 110, easing: 'ease-out' },
      )
      .finished.then(
        () => onClose(id),
        () => {},
      );
  }
  if (!tabs.length) return null;

  return (
    <div className="editor-tabs" role="tablist" aria-label={tr('Open tabs')}>
      <div className="editor-tabs-strip">
        {tabs.map((tab, index) => {
          const n = notesById.get(tab.id);
          if (!n || n.trashed) return null;
          const active = tab.id === activeId;
          const label = n.title || tr('Untitled');
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={active}
              data-drop={
                dropId === tab.id ? (dragging.current?.index < index ? 'after' : 'before') : undefined
              }
              className={'editor-tab' + (active ? ' active' : '') + (tab.pinned ? ' pinned' : '')}
              title={[label, n.excerpt || n.body?.slice(0, 180)].filter(Boolean).join('\n')}
              draggable
              tabIndex={active ? 0 : -1}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && e.key === 'Enter') onSelect(tab.id);
              }}
              onDoubleClick={() => onRename(tab.id)}
              onDragStart={(e) => {
                dragging.current = { ...tab, index };
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('application/x-tnote-tab', tab.id);
              }}
              onDragOver={(e) => {
                const from = dragging.current;
                if (!from || from.id === tab.id || from.pinned !== tab.pinned) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                setDropId(tab.id);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget))
                  setDropId((prev) => (prev === tab.id ? null : prev));
              }}
              onDragEnd={() => {
                dragging.current = null;
                setDropId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDropId(null);
                onMove(e.dataTransfer.getData('application/x-tnote-tab'), tab.id);
              }}
              onClick={() => onSelect(tab.id)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  close(e, tab.id);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onMenu(e, tab);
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
                  close(e, tab.id);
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
