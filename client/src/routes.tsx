import { lazy, Suspense } from 'react';
import type { RouteObject } from 'react-router';
import { RequireAuth } from './auth/RequireAuth';
import { AppLayout } from './components/AppLayout';
import { FullPageSpinner } from './components/Spinner';
import { DocumentsPage } from './pages/DocumentsPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';

// The editor (Tiptap/ProseMirror) is the largest part of the bundle; load it only when needed.
const EditorPage = lazy(() => import('./pages/EditorPage').then((m) => ({ default: m.EditorPage })));

export const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <DocumentsPage scope="owned" /> },
          { path: 'shared', element: <DocumentsPage scope="shared" /> },
        ],
      },
      // The editor has its own full-screen layout.
      {
        path: 'documents/:id',
        element: (
          <Suspense fallback={<FullPageSpinner label="Opening document…" />}>
            <EditorPage />
          </Suspense>
        ),
      },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
];
