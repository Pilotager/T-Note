import React from 'react';
import { createRoot } from 'react-dom/client';
import { useLanguage } from './lib/locale';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MotionSettings } from './components/MotionSurfaces';
import WorkspaceApp from './features/workspace/WorkspaceApp';
import PreferencesWindow from './features/preferences/PreferencesWindow';
import PrintView from './features/print/PrintView';
// Keep global shell, motion, and macOS glass stylesheets after feature styles to preserve cascade order.
import './styles/shell.css';
import './styles/motion-surfaces.css';
import './styles/glass.css';

function LocalizedWorkspace() {
  useLanguage();
  return (
    <ErrorBoundary>
      <MotionSettings>
        {location.hash.startsWith('#preferences') ? (
          <PreferencesWindow />
        ) : location.hash.startsWith('#print?') ? (
          <PrintView />
        ) : (
          <WorkspaceApp />
        )}
      </MotionSettings>
    </ErrorBoundary>
  );
}

createRoot(document.getElementById('root')).render(<LocalizedWorkspace />);
