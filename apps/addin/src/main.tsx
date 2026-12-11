// Task pane entry point: waits for Office.onReady, then renders <App /> into #root.
// Also runs outside Outlook (browser demo mode), where Office.js reports no host.

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';

let rendered = false;

function render() {
  if (rendered) return;
  rendered = true;
  const container = document.getElementById('root');
  if (!container) throw new Error('Missing #root element');
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

if (typeof Office !== 'undefined' && typeof Office.onReady === 'function') {
  Office.onReady().then(render, render);
} else {
  render();
}
