import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initServiceWorker } from './pwa/registerSW';
import { initInstallPrompt } from './pwa/installPrompt';
import { reportWebVitals } from './lib/reportWebVitals';
import { applyStoredPrefs } from './hooks/useAccessibilityPrefs';
import { applyStoredAccent } from './lib/accentColor';
import { applyStoredLanguage } from './i18n/storage';

// Before the first render: theme, text size and language already applied.
applyStoredPrefs();
applyStoredAccent();
applyStoredLanguage();
// The browser install prompt may arrive before any component.
initInstallPrompt();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

initServiceWorker();
reportWebVitals();