import React from 'react';
import { tr } from '../lib/locale';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    console.error(error.stack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    const detail = this.state.error.stack || this.state.error.message || String(this.state.error);
    return (
      <div
        className="desktop theme-kanagawa"
        style={{
          display: 'grid',
          placeItems: 'center',
          height: '100%',
          background: 'var(--paper, #1f1f28)',
          color: 'var(--ink, #dcd7ba)',
        }}
      >
        <div
          className="macbar drag"
          style={{ position: 'fixed', top: 0, left: 0, right: 0, height: 38 }}
        />
        <div
          style={{
            maxWidth: 480,
            padding: 28,
            borderRadius: 12,
            border: '1px solid var(--line, #2a2a37)',
            background: 'var(--menu, #242430)',
            boxShadow: 'var(--shadow)',
          }}
        >
          <h2 style={{ margin: '0 0 8px', fontSize: 17 }}>{tr('T-Note could not display this view')}</h2>
          <p style={{ margin: '0 0 16px', color: 'var(--muted, #938aa9)', wordBreak: 'break-word' }}>
            {this.state.error.message}
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              style={{
                padding: '7px 14px',
                borderRadius: 7,
                background: 'var(--accent, #7e9cd8)',
                color: '#1f1f28',
                fontWeight: 600,
              }}
              onClick={() => location.reload()}
            >
              {tr('Reopen workspace')}
            </button>
            <button
              type="button"
              style={{
                padding: '7px 14px',
                borderRadius: 7,
                border: '1px solid var(--line, #2a2a37)',
                background: 'var(--input, #16161d)',
              }}
              onClick={() => navigator.clipboard?.writeText?.(detail).catch(() => {})}
            >
              {tr('Copy')}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
