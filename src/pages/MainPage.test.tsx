import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameRecord } from '@/game/records';
import { MainPage, mainLoader } from '@/pages/MainPage';
import { saveRecord } from '@/store/recordsStorage';

function renderMain() {
  const router = createMemoryRouter(
    [
      { path: '/', element: <MainPage />, loader: mainLoader },
      { path: '/play', element: <p>플레이 화면</p> },
      { path: '/records', element: <p>기록 화면</p> },
    ],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('S-02 메인', () => {
  it('소개와 고지, 기록이 없으면 카드에 한 판 규칙만 (D-134)', async () => {
    renderMain();
    expect(await screen.findByRole('heading', { name: 'COIN SIM' })).toBeInTheDocument();
    expect(screen.getByText('가상 코인 매매 시뮬레이터')).toBeInTheDocument();
    expect(screen.getByText(/투자를 권유하지 않아요/)).toBeInTheDocument();
    const card = screen.getByRole('region', { name: '한 판 안내' });
    expect(within(card).getByText('한 판은 이렇게')).toBeInTheDocument();
    expect(rule(card, '기간')).toHaveTextContent('게임 안 25일 · 캔들 600개');
    expect(rule(card, '시작 자금')).toHaveTextContent('1,000만 원');
    expect(rule(card, '코인')).toHaveTextContent('10개');
    expect(rule(card, '플레이 시간')).toHaveTextContent('1배속 30분 · 3배속 10분');
    expect(within(card).queryByText('최고 등급')).not.toBeInTheDocument();
  });

  it('시세 통계 출처와 라이선스를 링크로 보여 준다 (푸터, 차트 출처 위)', async () => {
    renderMain();
    const source = await screen.findByRole('link', { name: 'Binance Vision' });
    expect(source).toHaveAttribute('href', 'https://data.binance.vision/');
    const license = screen.getByRole('link', { name: 'CC BY-NC-SA 4.0' });
    expect(license).toHaveAttribute(
      'href',
      'https://creativecommons.org/licenses/by-nc-sa/4.0/deed.ko',
    );
    const line = source.closest('p')!;
    expect(line).toHaveTextContent(
      '시세 통계: Binance Vision 과거 데이터를 가공 · CC BY-NC-SA 4.0',
    );
    const footer = screen.getByRole('contentinfo');
    const chart = screen.getByRole('link', { name: 'TradingView' }).closest('p')!;
    expect(footer).toContainElement(screen.getByText(/투자를 권유하지 않아요/));
    expect(footer).toContainElement(line);
    expect(line.nextElementSibling).toBe(chart);
  });

  it('[시작하기] → /play, [기록 보기] → /records', async () => {
    renderMain();
    await userEvent.click(await screen.findByRole('link', { name: '시작하기' }));
    expect(screen.getByText('플레이 화면')).toBeInTheDocument();
  });

  it('[기록 보기] → /records', async () => {
    renderMain();
    await userEvent.click(await screen.findByRole('link', { name: '기록 보기' }));
    expect(screen.getByText('기록 화면')).toBeInTheDocument();
  });

  it('기록이 있으면 카드 위쪽에 최근 기록 요약, 규칙에서 플레이 시간은 뺀다 (D-134)', async () => {
    saveRecord(record(1_000, 13_100_000, 'S'));
    saveRecord(record(2_000, 11_240_000, 'B'));
    renderMain();
    expect(await screen.findByText('최근 기록 2판')).toBeInTheDocument();
    expect(screen.getByText('최고 등급').nextSibling).toHaveTextContent('S');
    expect(screen.getByText('최근 수익률').nextSibling).toHaveTextContent('12.4%');
    const card = screen.getByRole('region', { name: '한 판 안내' });
    expect(rule(card, '기간')).toHaveTextContent('게임 안 25일 · 캔들 600개');
    expect(within(card).queryByText('플레이 시간')).not.toBeInTheDocument();
  });

  it('localStorage를 쓸 수 없으면 안내 (게임은 그대로)', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('막힘', 'SecurityError');
    });
    renderMain();
    expect(
      await screen.findByText(
        '이 브라우저에서는 기록이 저장되지 않아요. 게임은 그대로 할 수 있어요.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '시작하기' })).toBeInTheDocument();
  });
});

/** 규칙 카드에서 항목 이름(dt)에 붙은 값(dd) */
function rule(card: HTMLElement, name: string): HTMLElement {
  return within(card).getByText(name).nextElementSibling as HTMLElement;
}

function record(at: number, finalAsset: number, grade: GameRecord['grade']): GameRecord {
  return {
    id: `${at}-7`,
    at,
    seed: 7,
    schemaVersion: 1,
    priceTick: 'none',
    endReason: 'complete',
    endCandle: 0,
    finalAsset,
    grade,
    equity: [finalAsset],
    hold: null,
    holdFrom: null,
    drawdown: { ratio: 0, peak: 0, trough: 0 },
    marks: [],
    trades: { buy: 0, sell: 0, eventResponses: 0, eventGains: 0 },
    best: null,
    worst: null,
  };
}
