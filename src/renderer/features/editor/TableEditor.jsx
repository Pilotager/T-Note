import React, { useRef, useState } from 'react';
import { Dialog } from '../../components/Dialogs';
import { tr } from '../../lib/locale';
import { serializeTable } from './delimited';
export default function TableEditor({ table, apply, close }) {
  const [rows, set] = useState(table.rows),
    [widths, resize] = useState(rows[0].map(() => 150));
  const drag = useRef(null),
    handle = useRef();
  function move(list, a, b) {
    const copy = [...list];
    copy.splice(b, 0, ...copy.splice(a, 1));
    return copy;
  }
  function drop(e, axis, index) {
    e.preventDefault();
    const d = drag.current;
    drag.current = null;
    if (!d || axis !== d.axis || index === d.index) return;
    if (axis === 'row') set(move(rows, d.index, index));
    else {
      set(rows.map((r) => move(r, d.index, index)));
      resize(move(widths, d.index, index));
    }
  }
  const grip = (axis, i) => ({
    draggable: true,
    onDragStart: (e) => {
      drag.current = { axis, index: i };
      e.dataTransfer.setData('text/plain', String(i));
    },
    onDragOver: (e) => e.preventDefault(),
    onDrop: (e) => drop(e, axis, i),
  });
  return (
    <Dialog title="Edit Table" wide onClose={close}>
      <div className="work-panel">
        <div className="work-results">
          <table className="grid-table">
            <thead>
              <tr>
                <th />
                {widths.map((w, i) => (
                  <th key={i} {...grip('column', i)}>
                    {i + 1} ⠿
                    <i
                      draggable={false}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.currentTarget.setPointerCapture(e.pointerId);
                        handle.current = { x: e.clientX, w };
                      }}
                      onPointerMove={(e) => {
                        if (e.currentTarget.hasPointerCapture(e.pointerId))
                          resize(
                            widths.map((n, j) =>
                              i === j ? Math.max(64, handle.current.w + e.clientX - handle.current.x) : n,
                            ),
                          );
                      }}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) =>
                i === 1 ? null : (
                  <tr key={i}>
                    <th {...(i > 1 ? grip('row', i) : {})}>{i > 1 ? '⠿' : '#'}</th>
                    {widths.map((w, j) => (
                      <td key={j}>
                        <input
                          aria-label={i + 1 + ',' + (j + 1)}
                          value={r[j] || ''}
                          style={{ width: w }}
                          onChange={(e) =>
                            set(
                              rows.map((row, k) =>
                                i === k
                                  ? widths.map((_, x) => (j === x ? e.target.value : row[x] || ''))
                                  : row,
                              ),
                            )
                          }
                        />
                      </td>
                    ))}
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
        <button className="primary" onClick={() => apply(serializeTable(rows))}>
          {tr('Save')}
        </button>
      </div>
    </Dialog>
  );
}
