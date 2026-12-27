import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { initPwa } from './app/pwa';
import { initPageWidth } from './lib/pageWidth';
import { initTheme } from './lib/theme';
import './styles/index.css';

initTheme();
initPageWidth();

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

initPwa();
