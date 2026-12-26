// Modified for Astral. See ASTRAL-CHANGES.md for attribution and scope.
// Must stay the first import: fills in crypto.randomUUID before any module uses it.
import './lib/polyfills';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { ErrorBoundary } from './components/ErrorBoundary';
import App from './App';
import { AstralPage } from './pages/AstralPage';
import { initApiBase } from './lib/api';
import { onPhone } from './lib/phone';
import { installConsoleCapture } from './lib/errorReport';
import './index.css';

installConsoleCapture();

function applyTheme() {
  try {
    const raw = localStorage.getItem('openjarvis-settings');
    const settings = raw ? JSON.parse(raw) : {};
    const theme = settings.theme || 'system';
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
    } else if (theme === 'light') {
      document.documentElement.classList.add('light');
      document.documentElement.classList.remove('dark');
    }
  } catch { /* use system default */ }
}

applyTheme();

// Fetch the API base URL from the Tauri backend before rendering.
// This ensures ASTRAL_PORT is defined in one place (the Rust backend).
// In non-Tauri environments this is a no-op.
initApiBase().finally(() => {

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <BrowserRouter>
          {/* The Android app is the Astral HUD only: no desktop setup, dashboard or updater. */}
          {onPhone() ? <AstralPage /> : <App />}
        </BrowserRouter>
      </ErrorBoundary>
    </StrictMode>,
  );
});
