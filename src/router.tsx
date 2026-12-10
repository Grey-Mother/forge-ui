import { createBrowserRouter } from 'react-router';
import { AppShell, PageError, RouteError } from './components/AppShell';

const gap = (name: 'Designs' | 'Artifacts' | 'Agents') => async () => ({
  Component: (await import('./pages/GapPages'))[name],
});

// Each page is its own chunk.
export const router = createBrowserRouter([
  {
    element: <AppShell />,
    errorElement: <RouteError />,
    hydrateFallbackElement: <></>,
    children: [
      {
        errorElement: <PageError />,
        children: [
          { index: true, lazy: () => import('./pages/BoardPage') },
          { path: 'pipeline', lazy: () => import('./pages/PipelinePage') },
          { path: 'tickets', lazy: () => import('./pages/TicketsPage') },
          { path: 'tickets/:id', lazy: () => import('./pages/TicketPage') },
          { path: 'designs', lazy: gap('Designs') },
          { path: 'artifacts', lazy: gap('Artifacts') },
          { path: 'agents', lazy: gap('Agents') },
          { path: 'settings', lazy: () => import('./pages/SettingsPage') },
          { path: '*', element: <RouteError /> },
        ],
      },
    ],
  },
]);
