import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameActions, useOrders, type GameActions } from '@/store/gameStore';
import { HoldingsPanel, NewsPanel, PendingOrdersPanel } from './BottomRow';
import { FillToasts } from './FillToasts';

let actions: GameActions;

/** 동기 act (반환값 thenable은 기다릴 필요가 없다) */
function run(fn: () => void): void {
  void act(fn);
}

beforeEach(async () => {
  actions = renderHook(() => useGameActions()).result.current;
  vi.spyOn(console, 'info').mockImplementation(() => {});
  await act(() => actions.startGame({ seed: '7', tick: null }));
});

afterEach(() => {
  document.documentElement.style.cssText = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('S-04 아래 줄', () => {
  it('보유 현황: 비었을 때 문구, 사면 코인 한 줄(수량·평균가·평가금액·손익)과 현금', () => {
    render(<HoldingsPanel />);
    expect(screen.getByText('아직 보유한 코인이 없어요')).toBeInTheDocument();
    expect(screen.getByText('10,000,000')).toBeInTheDocument();
    run(() => void actions.placeOrder({ type: 'marketBuy', coinId: 1, amount: 2_000_000 }));
    const rows = within(screen.getByRole('table', { name: '보유 코인' })).getAllByRole('row');
    expect(rows).toHaveLength(2);
    const cells = within(rows[1]!).getAllByRole('cell');
    expect(cells[0]).toHaveTextContent(/^[A-Z]{3}$/);
    expect(cells[3]).toHaveTextContent(/^1,999,\d{3}$/);
    // 손익은 빼기 부호 없이 방향으로 (D-103 ①)
    expect(cells[4]!.textContent).not.toContain('-');
    expect(cells[4]!.className).toMatch(/cs-delta--(up|down|flat)/);
  });

  it('대기 중인 지정가: 목록과 [취소]', async () => {
    const user = userEvent.setup();
    render(<PendingOrdersPanel />);
    expect(screen.getByText('대기 중인 주문이 없어요')).toBeInTheDocument();
    run(
      () =>
        void actions.placeOrder({
          type: 'limit',
          coinId: 0,
          side: 'buy',
          price: 1,
          quantity: 10_000,
        }),
    );
    expect(screen.getByText(/매수 · 10,000개$/)).toBeInTheDocument();
    expect(screen.getByText('지정가 1.000')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /취소$/ }));
    expect(renderHook(() => useOrders()).result.current).toHaveLength(0);
    expect(screen.getByText('대기 중인 주문이 없어요')).toBeInTheDocument();
  });

  it('뉴스: 이벤트 전에는 빈 문구', () => {
    render(<NewsPanel />);
    expect(screen.getByText('아직 뉴스가 없어요')).toBeInTheDocument();
  });
});

describe('체결 토스트 (PT-25)', () => {
  it('체결하면 뜨고, 3초 머문 뒤 사라진다. 3개를 넘으면 오래된 것부터', () => {
    document.documentElement.style.setProperty('--duration-toast', '3000ms');
    document.documentElement.style.setProperty('--duration-fast', '200ms');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    render(<FillToasts />);
    const buy = () =>
      run(() => void actions.placeOrder({ type: 'marketBuy', coinId: 2, amount: 10_000 }));
    buy();
    expect(screen.getByRole('status')).toHaveTextContent('매수 체결');
    expect(screen.getByRole('status')).toHaveTextContent(/[A-Z]{3} [\d.,]+개 · [\d,]+/);
    run(() => vi.advanceTimersByTime(3_000));
    expect(screen.getByRole('status')).toHaveClass('is-leaving');
    run(() => vi.advanceTimersByTime(200));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    for (let i = 0; i < 4; i += 1) buy();
    expect(screen.getAllByRole('status')).toHaveLength(3);
  });
});
