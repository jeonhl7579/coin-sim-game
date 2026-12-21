import { act, render, renderHook } from '@testing-library/react';
import { createChart } from 'lightweight-charts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameActions, type GameActions } from '@/store/gameStore';
import { PriceChart } from './PriceChart';

let actions: GameActions;

/** 동기 act (반환값 thenable은 기다릴 필요가 없다) */
function run(fn: () => void): void {
  void act(fn);
}

type Mock = ReturnType<typeof vi.fn>;
interface FakeSeries {
  setData: Mock;
  update: Mock;
  createPriceLine: Mock;
  removePriceLine: Mock;
}

/** 가짜 차트(tests/setup.ts)에서 캔들·거래량 시리즈 */
function series() {
  const chart = vi.mocked(createChart).mock.results.at(-1)!.value as {
    addSeries: Mock;
    remove: Mock;
  };
  const [candles, volume] = chart.addSeries.mock.results.map((r) => r.value as FakeSeries);
  return { chart, candles: candles!, volume: volume! };
}

beforeEach(async () => {
  actions = renderHook(() => useGameActions()).result.current;
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  await act(() => actions.startGame({ seed: '7', tick: null }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('S-04 차트 (D-28)', () => {
  it('처음에는 과거 구간 100개를 setData, 재생하면 바뀐 캔들만 update', () => {
    render(<PriceChart coinId={0} />);
    const { candles, volume } = series();
    expect(candles.setData).toHaveBeenCalledOnce();
    expect(candles.setData.mock.calls[0]![0]).toHaveLength(100);
    expect(volume.setData.mock.calls[0]![0]).toHaveLength(100);
    run(() => actions.play());
    run(() => vi.advanceTimersByTime(1_000));
    expect(candles.update).toHaveBeenCalled();
    expect(candles.setData).toHaveBeenCalledOnce();
  });

  it('코인을 바꾸면 다시 setData', () => {
    const { rerender } = render(<PriceChart coinId={0} />);
    rerender(<PriceChart coinId={4} />);
    expect(series().candles.setData).toHaveBeenCalledTimes(2);
  });

  it('언마운트하면 store 구독을 해제하고 차트를 지운다', () => {
    const { unmount } = render(<PriceChart coinId={0} />);
    const { chart, candles } = series();
    unmount();
    expect(chart.remove).toHaveBeenCalled();
    run(() => actions.play());
    run(() => vi.advanceTimersByTime(1_000));
    expect(candles.update).not.toHaveBeenCalled();
  });

  it('지정가 선과 평균 매수가 선', () => {
    render(<PriceChart coinId={0} />);
    const { candles } = series();
    run(() => void actions.placeOrder({ type: 'marketBuy', coinId: 0, amount: 100_000 }));
    const titles = () =>
      candles.createPriceLine.mock.calls.map(([o]) => (o as { title: string }).title);
    expect(titles()).toContain('평균 매수가');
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
    expect(titles()).toContain('지정가');
    expect(candles.removePriceLine).toHaveBeenCalled();
  });

  it('현재가 선: 라이브러리 라벨 대신 어두운 글자 라벨로 그리고 틱마다 옮긴다 (PT-10)', () => {
    render(<PriceChart coinId={0} />);
    const { candles } = series();
    const now = candles.createPriceLine.mock.results[0]!.value as {
      options: { title?: string; axisLabelTextColor: string };
      applyOptions: Mock;
    };
    expect(now.options.title).toBeUndefined();
    // jsdom에는 토큰 CSS가 없어 값은 비어 있다. 라벨 글자색을 직접 지정하는지만 본다
    expect(now.options).toHaveProperty('axisLabelTextColor');
    run(() => actions.play());
    run(() => vi.advanceTimersByTime(1_000));
    expect(now.applyOptions).toHaveBeenCalled();
  });

  it('준비 상태에만 "재생 시작 지점"', () => {
    const { queryByText } = render(<PriceChart coinId={0} />);
    expect(queryByText('재생 시작 지점')).toBeInTheDocument();
    run(() => actions.play());
    expect(queryByText('재생 시작 지점')).not.toBeInTheDocument();
  });
});
