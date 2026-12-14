import { createBrowserRouter } from 'react-router';
import { ErrorPage } from '@/pages/ErrorPage';
import { MainPage } from '@/pages/MainPage';
import { PlayPage } from '@/pages/PlayPage';
import { RecordsPage } from '@/pages/RecordsPage';
import { RootLayout } from '@/pages/RootLayout';
import { ResultPage } from '@/pages/ResultPage';

// 경로: conventions.md 3장. 루트 errorElement: D-34
export const router = createBrowserRouter([
  {
    path: '/',
    element: <RootLayout />,
    errorElement: <ErrorPage />,
    children: [
      { index: true, element: <MainPage /> },
      { path: 'play', element: <PlayPage /> },
      { path: 'result/:recordId', element: <ResultPage /> },
      { path: 'records', element: <RecordsPage /> },
    ],
  },
]);
