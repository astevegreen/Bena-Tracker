import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/app.tsx';
import './styles/app.css';
import { rememberedThemeId, setPageTheme } from './theming/apply.ts';

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root element');

// Before the first paint, so the page never flashes in another theme.
setPageTheme(rememberedThemeId());

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
