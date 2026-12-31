import { Navigate, Outlet, createBrowserRouter, redirect } from 'react-router';
import { AppShell, PageError, RouteError } from './components/AppShell';
import { SessionGate } from './components/SessionGate';
import { SIGN_IN_PARAMETER } from './lib/signIn';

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
          {
            index: true,
            // NOTE: the board was here before Home, so a link to a ticket or a view of it still works.
            loader: ({ request }) => {
              const { search, searchParams } = new URL(request.url);
              const isBoards: boolean = !!search && !searchParams.has(SIGN_IN_PARAMETER);
              return isBoards ? redirect(`/tickets${search}`) : null;
            },
            lazy: () => import('./pages/HomePage'),
          },
          { path: 'tickets', lazy: () => import('./pages/BoardPage') },
          { path: 'office', lazy: () => import('./pages/OfficePage') },
          // The pipeline is a view of the board.
          { path: 'pipeline', element: <Navigate to="/tickets?view=pipeline" replace /> },
          { path: 'tickets/:id', lazy: () => import('./pages/TicketPage') },
          // Designs are artifacts of type design.
          { path: 'designs', element: <Navigate to="/artifacts?type=design" replace /> },
          { path: 'artifacts', lazy: () => import('./pages/ArtifactsPage') },
          { path: 'agents', lazy: () => import('./pages/AgentsPage') },
          { path: 'members', lazy: () => import('./pages/MembersPage') },
          // The page's old name.
          { path: 'people', element: <Navigate to="/members" replace /> },
          { path: 'mcp-servers', lazy: () => import('./pages/McpServersPage') },
          { path: 'settings', lazy: () => import('./pages/SettingsPage') },
          { path: '*', element: <RouteError /> },
        ],
      },
    ],
  },
]);
