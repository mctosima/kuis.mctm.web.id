import { App } from 'konsta/react';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { PlayerApp } from './player/PlayerApp';

const HostApp = lazy(() => import('./host/HostApp'));
const Privacy = lazy(() => import('./Privacy'));
const isPrivacy = location.pathname === '/privasi';
const isHost = ['/host', '/masuk', '/admin'].includes(location.pathname);
/** The question editor, the quiz settings, the reports, and the Admin page are for one person at a desk or on a phone, not for the class, so they keep the normal text size. */
const isEditor = location.pathname === '/admin' || isHost && ['edit', 'atur', 'laporan'].some((name) => new URLSearchParams(location.search).has(name));

const dark = matchMedia('(prefers-color-scheme: dark)');
const applyTheme = () => document.documentElement.classList.toggle('dark', dark.matches);
applyTheme();
dark.addEventListener('change', applyTheme);
document.documentElement.classList.toggle('projector', isHost && !isEditor);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App theme="ios">
      <Suspense>{isPrivacy ? <Privacy /> : isHost ? <HostApp /> : <PlayerApp />}</Suspense>
    </App>
  </StrictMode>,
);
