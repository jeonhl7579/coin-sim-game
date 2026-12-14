import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RootLayout } from '@/pages/RootLayout';

function setDevice(coarse: boolean, width: number, height: number) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: query === '(pointer: coarse)' && coarse })),
  );
  vi.spyOn(window.screen, 'width', 'get').mockReturnValue(width);
  vi.spyOn(window.screen, 'height', 'get').mockReturnValue(height);
}

function renderAt(url: string) {
  const router = createMemoryRouter(
    [{ path: '/', element: <RootLayout />, children: [{ path: 'play', element: <p>게임</p> }] }],
    { initialEntries: [url] },
  );
  render(<RouterProvider router={router} />);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('루트 라우트의 모바일 판정 (D-98 ⑦)', () => {
  it('모바일 기기면 어느 주소든 S-01', () => {
    setDevice(true, 390, 844);
    renderAt('/play');
    expect(
      screen.getByRole('heading', { name: '데스크톱에서 플레이해 주세요' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('게임')).not.toBeInTheDocument();
  });

  it('좁은 데스크톱 창은 그대로', () => {
    setDevice(false, 390, 844);
    renderAt('/play');
    expect(screen.getByText('게임')).toBeInTheDocument();
  });
});
