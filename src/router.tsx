import { createBrowserRouter } from 'react-router';
import { ErrorPage } from '@/pages/ErrorPage';
import { MainPage, mainLoader } from '@/pages/MainPage';
import { PlayPage } from '@/pages/PlayPage';
import { RecordsPage, recordsLoader } from '@/pages/RecordsPage';
import { RootLayout } from '@/pages/RootLayout';
import { ResultPage, resultLoader } from '@/pages/ResultPage';

// 경로: conventions.md 3장. 루트 errorElement: D-34
export const router = createBrowserRouter([
  {
    path: '/',
    element: <RootLayout />,
    errorElement: <ErrorPage />,
    children: [
      { index: true, element: <MainPage />, loader: mainLoader },
      { path: 'play', element: <PlayPage /> },
      { path: 'result/:recordId', element: <ResultPage />, loader: resultLoader },
      { path: 'records', element: <RecordsPage />, loader: recordsLoader },
    ],
  },
]);
