import React, { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { useLanguage } from './lib/locale';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MotionSettings } from './components/MotionSurfaces';
import WorkspaceApp from './features/workspace/WorkspaceApp';
// Keep global shell, motion, and macOS glass stylesheets after feature styles to preserve cascade order.
import './styles/shell.css';
import './styles/motion-surfaces.css';
import './styles/glass.css';

const PreferencesWindow = lazy(() => import('./features/preferences/PreferencesWindow'));
const PrintView = lazy(() => import('./features/print/PrintView'));

function LocalizedWorkspace() {
  useLanguage();
  return (
    <ErrorBoundary>
      <MotionSettings>
        <Suspense fallback={null}>
          {location.hash.startsWith('#preferences') ? (
            <PreferencesWindow />
          ) : location.hash.startsWith('#print?') ? (
            <PrintView />
          ) : (
            <WorkspaceApp />
          )}
        </Suspense>
      </MotionSettings>
    </ErrorBoundary>
  );
}

createRoot(document.getElementById('root')).render(<LocalizedWorkspace />);
