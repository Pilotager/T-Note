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
    return this.state.error ? (
      <div style={{ padding: 40, font: '15px system-ui' }}>
        <h2>{tr('T-Note could not display this view')}</h2>
        <p>{this.state.error.message}</p>
        <button onClick={() => location.reload()}>{tr('Reopen workspace')}</button>
      </div>
    ) : (
      this.props.children
    );
  }
}
