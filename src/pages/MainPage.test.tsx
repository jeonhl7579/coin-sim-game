import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { MainPage } from '@/pages/MainPage';

function renderMain() {
  const router = createMemoryRouter(
    [
      { path: '/', element: <MainPage /> },
      { path: '/play', element: <p>플레이 화면</p> },
      { path: '/records', element: <p>기록 화면</p> },
    ],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);
}

describe('S-02 메인', () => {
  it('소개, 고지, 기록이 없을 때 문구를 보여 준다', () => {
    renderMain();
    expect(screen.getByRole('heading', { name: 'COIN SIM' })).toBeInTheDocument();
    expect(screen.getByText('가상 코인 매매 시뮬레이터')).toBeInTheDocument();
    expect(screen.getByText('첫 판을 시작해 보세요')).toBeInTheDocument();
    expect(screen.getByText(/투자를 권유하지 않아요/)).toBeInTheDocument();
  });

  it('[시작하기] → /play, [기록 보기] → /records', async () => {
    renderMain();
    await userEvent.click(screen.getByRole('link', { name: '시작하기' }));
    expect(screen.getByText('플레이 화면')).toBeInTheDocument();
  });

  it('[기록 보기] → /records', async () => {
    renderMain();
    await userEvent.click(screen.getByRole('link', { name: '기록 보기' }));
    expect(screen.getByText('기록 화면')).toBeInTheDocument();
  });
});
