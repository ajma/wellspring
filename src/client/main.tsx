import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { GlobalTooltip } from './components/GlobalTooltip';
import { DevGlossaryOverlay } from './components/DevGlossaryOverlay';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <GlobalTooltip />
    {import.meta.env.DEV && <DevGlossaryOverlay />}
  </React.StrictMode>
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
