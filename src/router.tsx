import { Navigate, createBrowserRouter } from 'react-router';
import { AppShell, PageError, RouteError } from './components/AppShell';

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
          // The pipeline is a view of the board.
          { path: 'pipeline', element: <Navigate to="/?view=pipeline" replace /> },
          { path: 'tickets', lazy: () => import('./pages/TicketsPage') },
          { path: 'tickets/:id', lazy: () => import('./pages/TicketPage') },
          // Designs are artifacts of type design.
          { path: 'designs', element: <Navigate to="/artifacts?type=design" replace /> },
          { path: 'artifacts', lazy: () => import('./pages/ArtifactsPage') },
          { path: 'agents', lazy: () => import('./pages/AgentsPage') },
          { path: 'settings', lazy: () => import('./pages/SettingsPage') },
          { path: '*', element: <RouteError /> },
        ],
      },
    ],
  },
]);
