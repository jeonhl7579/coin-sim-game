import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecordsPage, recordsLoader } from '@/pages/RecordsPage';
import type { GameRecord } from '@/game/records';
import { saveRecord } from '@/store/recordsStorage';

function made(at: number, finalAsset: number, grade: GameRecord['grade']): GameRecord {
  return {
    id: `${at}-7`,
    at,
    seed: 7,
    schemaVersion: 1,
    priceTick: 'none',
    endReason: 'complete',
    endCandle: 600,
    finalAsset,
    grade,
    equity: Array.from({ length: 601 }, () => finalAsset),
    hold: null,
    holdFrom: null,
    drawdown: { ratio: 0, peak: 0, trough: 0 },
    marks: [],
    trades: { buy: 0, sell: 0, eventResponses: 0, eventGains: 0 },
    best: null,
    worst: null,
  };
}

function renderRecords() {
  const router = createMemoryRouter(
    [
      { path: '/records', element: <RecordsPage />, loader: recordsLoader },
      { path: '/result/:recordId', element: <p>결과 화면</p> },
      { path: '/play', element: <p>플레이 화면</p> },
      { path: '/', element: <p>메인 화면</p> },
    ],
    { initialEntries: ['/records'] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('S-06 기록 목록', () => {
  it('기록이 없으면 안내와 [시작하기]', async () => {
    renderRecords();
    expect(await screen.findByRole('heading', { name: '아직 기록이 없어요.' })).toBeInTheDocument();
    expect(screen.getByText('한 판을 끝내면 여기에 쌓여요.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '시작하기' })).toHaveAttribute('href', '/play');
    expect(screen.queryByRole('group', { name: '정렬' })).not.toBeInTheDocument();
  });

  it('요약·막대·표, 최고 기록 강조, 보관 안내', async () => {
    saveRecord(made(1_000, 11_240_000, 'B'));
    saveRecord(made(2_000, 13_100_000, 'S'));
    saveRecord(made(3_000, 9_220_000, 'D'));
    renderRecords();
    expect(await screen.findByRole('heading', { name: '기록' })).toBeInTheDocument();
    expect(screen.getByText('3판')).toBeInTheDocument();
    expect(screen.getByText('최근 100판까지 보관해요.')).toBeInTheDocument();
    expect(screen.getByText('S 1 · A 0 · B 1 · C 0 · D 1')).toBeInTheDocument();
    const table = screen.getByRole('region', { name: '기록' });
    const rows = within(table).getAllByRole('link');
    // 최신순
    expect(rows.map((r) => r.getAttribute('href'))).toEqual([
      '/result/3000-7',
      '/result/2000-7',
      '/result/1000-7',
    ]);
    expect(within(rows[1]!).getByText('최고')).toBeInTheDocument();
    expect(rows[1]).toHaveClass('is-best');
    const bars = within(screen.getByRole('region', { name: '판별 수익률' })).getAllByRole('link');
    expect(bars).toHaveLength(3);
    expect(bars[0]).toHaveAttribute('href', '/result/1000-7');
  });

  it('수익률순으로 바꾸면 표 순서가 바뀐다', async () => {
    saveRecord(made(1_000, 11_240_000, 'B'));
    saveRecord(made(2_000, 13_100_000, 'S'));
    saveRecord(made(3_000, 9_220_000, 'D'));
    renderRecords();
    await userEvent.click(await screen.findByRole('button', { name: '수익률순' }));
    expect(screen.getByRole('button', { name: '수익률순' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const rows = within(screen.getByRole('region', { name: '기록' })).getAllByRole('link');
    expect(rows.map((r) => r.getAttribute('href'))).toEqual([
      '/result/2000-7',
      '/result/1000-7',
      '/result/3000-7',
    ]);
  });

  it('행을 누르면 그 판의 결과 화면으로', async () => {
    saveRecord(made(1_000, 11_240_000, 'B'));
    const router = renderRecords();
    const table = await screen.findByRole('region', { name: '기록' });
    await userEvent.click(within(table).getAllByRole('link')[0]!);
    expect(router.state.location.pathname).toBe('/result/1000-7');
  });

  it('깨진 기록은 건너뛰고 안내한다', async () => {
    const good = made(1_000, 11_240_000, 'B');
    vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(JSON.stringify([good, { at: 1 }]));
    renderRecords();
    expect(await screen.findByText('기록 1개를 읽지 못해 건너뛰었어요.')).toBeInTheDocument();
    expect(screen.getByText('1판')).toBeInTheDocument();
  });
});
