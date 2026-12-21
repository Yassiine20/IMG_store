import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './style.css';

const Admin = lazy(() => import('./features/admin/AdminApp'));
const organizer = /^\/admin\/?$/.test(location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {organizer ? (
      <Suspense fallback={<p>Opening album…</p>}>
        <Admin />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>
);
