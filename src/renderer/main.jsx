import React, { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { useLanguage } from './lib/locale';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MotionSettings } from './components/MotionSurfaces';
// Keep global shell, motion, and macOS glass stylesheets after feature styles to preserve cascade order.
import './styles/editor.css';
import './styles/live.css';
import './styles/decisions.css';
import './styles/vim.css';
import './styles/preferences.css';
import './styles/shortcuts.css';
import './styles/shell.css';
import './styles/motion-surfaces.css';
import './styles/agent-panel.css';
import './styles/glass.css';
import './styles/discovery.css';
import './styles/workspace-feedback.css';

const WorkspaceApp = lazy(() => import('./features/workspace/WorkspaceApp'));
const PreferencesWindow = lazy(() => import('./features/preferences/PreferencesWindow'));
const PrintView = lazy(() => import('./features/print/PrintView'));
const QuickCapture = lazy(() => import('./features/workspace/QuickCapture'));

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
          ) : location.hash.startsWith('#quick-capture') ? (
            <QuickCapture />
          ) : (
            <WorkspaceApp />
          )}
        </Suspense>
      </MotionSettings>
    </ErrorBoundary>
  );
}

createRoot(document.getElementById('root')).render(<LocalizedWorkspace />);
