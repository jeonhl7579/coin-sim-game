import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import { router } from '@/router';
import '@/styles/fonts.css';
import '@/styles/tokens.css';
import '@/styles/components.css';
import '@/styles/base.css';

// 배포 직후 이전 청크가 사라져 동적 import가 실패하면 한 번만 자동으로 새로고침한다 (D-06, conventions 5장).
// 방금 새로고침했는데 또 실패하면 새로고침하지 않고 화면(S-03)의 안내에 맡긴다 (무한 새로고침 방지)
const PRELOAD_RELOAD_KEY = 'coin-sim:preload-reload';
const PRELOAD_RELOAD_WINDOW_MS = 10_000;

window.addEventListener('vite:preloadError', () => {
  try {
    const last = Number(sessionStorage.getItem(PRELOAD_RELOAD_KEY) ?? 0);
    const now = Date.now();
    if (now - last < PRELOAD_RELOAD_WINDOW_MS) return;
    sessionStorage.setItem(PRELOAD_RELOAD_KEY, String(now));
  } catch {
    return; // sessionStorage를 쓸 수 없으면 새로고침하지 않는다
  }
  window.location.reload();
});

const root = document.getElementById('root');
if (!root) throw new Error('#root 요소가 없습니다');

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
