import { createBrowserRouter } from 'react-router';
import { AppShell, RouteError } from './components/AppShell';

// Each page is its own chunk.
export const router = createBrowserRouter([
  {
    element: <AppShell />,
    errorElement: <RouteError />,
    hydrateFallbackElement: <></>,
    children: [
      { index: true, lazy: () => import('./pages/BoardPage') },
      { path: 'pipeline', lazy: () => import('./pages/PipelinePage') },
      { path: 'tickets', lazy: () => import('./pages/TicketsPage') },
      { path: 'tickets/:id', lazy: () => import('./pages/TicketPage') },
      { path: 'designs', lazy: () => import('./pages/DesignsPage') },
      { path: 'artifacts', lazy: () => import('./pages/ArtifactsPage') },
      { path: 'agents', lazy: () => import('./pages/AgentsPage') },
      { path: 'settings', lazy: () => import('./pages/SettingsPage') },
      { path: '*', element: <RouteError /> },
    ],
  },
]);
