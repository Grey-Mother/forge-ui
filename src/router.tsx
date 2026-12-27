import { Navigate, Outlet, createBrowserRouter } from 'react-router';
import { AppShell, PageError, RouteError } from './components/AppShell';
import { SessionGate } from './components/SessionGate';

// Each page is its own chunk.
export const router = createBrowserRouter([
  {
    path: 'connect',
    element: (
      <SessionGate>
        <Outlet />
      </SessionGate>
    ),
    errorElement: <RouteError />,
    hydrateFallbackElement: <></>,
    children: [
      {
        index: true,
        lazy: async () => ({ Component: (await import('./pages/ConnectPage')).ResumePage }),
      },
      {
        path: ':uid',
        lazy: async () => ({ Component: (await import('./pages/ConnectPage')).ConnectPage }),
      },
    ],
  },
  {
    element: (
      <SessionGate>
        <AppShell />
      </SessionGate>
    ),
    errorElement: <RouteError />,
    hydrateFallbackElement: <></>,
    children: [
      {
        errorElement: <PageError />,
        children: [
          { index: true, lazy: () => import('./pages/BoardPage') },
          // The pipeline is a view of the board.
          { path: 'pipeline', element: <Navigate to="/?view=pipeline" replace /> },
          // NOTE: the board shows all the tickets.
          { path: 'tickets', element: <Navigate to="/" replace /> },
          { path: 'tickets/:id', lazy: () => import('./pages/TicketPage') },
          // Designs are artifacts of type design.
          { path: 'designs', element: <Navigate to="/artifacts?type=design" replace /> },
          { path: 'artifacts', lazy: () => import('./pages/ArtifactsPage') },
          { path: 'agents', lazy: () => import('./pages/AgentsPage') },
          { path: 'people', lazy: () => import('./pages/PeoplePage') },
          { path: 'settings', lazy: () => import('./pages/SettingsPage') },
          { path: '*', element: <RouteError /> },
        ],
      },
    ],
  },
]);
