import { createBrowserRouter, type RouteObject } from 'react-router';
import { ErrorPage } from '@/pages/ErrorPage';
import { MainPage, mainLoader } from '@/pages/MainPage';
import { RecordsPage, recordsLoader } from '@/pages/RecordsPage';
import { RootLayout } from '@/pages/RootLayout';
import { ResultPage, resultLoader } from '@/pages/ResultPage';

// 경로: conventions.md 3장. 루트 errorElement: D-34
// 게임 화면(/play)은 차트 라이브러리와 함께 따로 받는다 (첫 화면 번들을 줄임, D-127).
// 받기에 실패하면 main.tsx의 vite:preloadError 처리(D-06)와 루트 errorElement가 맡는다
export const routes: RouteObject[] = [
  {
    path: '/',
    element: <RootLayout />,
    errorElement: <ErrorPage />,
    children: [
      { index: true, element: <MainPage />, loader: mainLoader },
      {
        path: 'play',
        lazy: async () => ({ Component: (await import('@/pages/PlayPage')).PlayPage }),
      },
      { path: 'result/:recordId', element: <ResultPage />, loader: resultLoader },
      { path: 'records', element: <RecordsPage />, loader: recordsLoader },
    ],
  },
];

export const router = createBrowserRouter(routes);
