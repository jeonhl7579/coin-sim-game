import { act, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { loadGameStatsMock } from '@tests/statsMock';
import type { StatsFile } from '@/engine/statsSchema';
import {
  getChartCandles,
  subscribeCandles,
  useClockPhase,
  useCoinChange,
  useCoinPriceText,
  useCoins,
  useGameActions,
  type GameActions,
  useGameError,
  useGameStatus,
  useHolding,
  useSpeed,
  useTick,
  useTotalAssetText,
  useTotalReturn,
} from './gameStore';

const loadGameStats = loadGameStatsMock;

let actions: GameActions;

async function start(seed: string | null = '7') {
  await act(() => actions.startGame({ seed, tick: null }));
}

/** 틱이 속한 본게임 캔들 순서 (0부터) */
function candleOf(t: number): number {
  return (t - (t % 10)) / 10;
}

/** 동기 act (반환값 thenable은 기다릴 필요가 없다) */
function run(fn: () => void): void {
  void act(fn);
}

function tick(): number {
  return renderHook(() => useTick()).result.current;
}

beforeEach(() => {
  actions = renderHook(() => useGameActions()).result.current;
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('판 시작 (P-2)', () => {
  it('통계를 불러와 세계를 만들고 준비 상태가 된다. 시드는 콘솔에 남긴다 (D-101)', async () => {
    const status = renderHook(() => useGameStatus());
    expect(status.result.current).toBe('idle');
    await start('7');
    expect(status.result.current).toBe('ready');
    expect(renderHook(() => useClockPhase()).result.current).toBe('ready');
    expect(renderHook(() => useCoins()).result.current).toHaveLength(10);
    expect(renderHook(() => useTotalAssetText()).result.current).toBe('10,000,000');
    expect(renderHook(() => useTotalReturn()).result.current).toEqual({
      text: '0.0%',
      direction: 'flat',
    });
    expect(console.info).toHaveBeenCalledWith('[coin-sim] 시드 7');
  });

  it('잘못된 ?seed=는 경고하고 무작위 시드로 시작한다 (D-101)', async () => {
    await start('abc');
    expect(console.warn).toHaveBeenCalledOnce();
    expect(renderHook(() => useGameStatus()).result.current).toBe('ready');
    expect(console.info).toHaveBeenCalledWith(expect.stringMatching(/^\[coin-sim] 시드 \d+$/));
  });

  it('같은 ?seed=면 같은 판', async () => {
    await start('42');
    const first = getChartCandles(0);
    await start('42');
    expect(getChartCandles(0)).toEqual(first);
  });

  it('불러오기에 실패하면 오류 상태와 메시지 (S-03)', async () => {
    loadGameStats.mockRejectedValueOnce(new Error('청크를 불러오지 못함'));
    await start();
    expect(renderHook(() => useGameStatus()).result.current).toBe('error');
    expect(renderHook(() => useGameError()).result.current).toEqual({
      kind: 'load',
      message: '청크를 불러오지 못함',
    });
  });

  it('통계는 불러왔는데 세계를 만들지 못하면 생성 실패 (D-102)', async () => {
    // 스키마 버전이 맞지 않는 통계: 생성 단계에서 던진다
    loadGameStats.mockResolvedValueOnce({ ...fixture, regimes: null } as unknown as StatsFile);
    await start();
    expect(renderHook(() => useGameError()).result.current?.kind).toBe('generate');
  });

  it('불러오는 중에 떠나면 늦게 끝난 결과를 버린다 (StrictMode 두 번 실행)', async () => {
    let resolve: (value: StatsFile) => void = () => {};
    loadGameStats.mockReturnValueOnce(new Promise<StatsFile>((r) => (resolve = r)));
    const pending = actions.startGame({ seed: '1', tick: null });
    actions.leaveGame();
    resolve(fixture);
    await act(() => pending);
    expect(renderHook(() => useGameStatus()).result.current).toBe('loading');
    expect(console.info).not.toHaveBeenCalled();
  });
});

describe('타이머 (rAF)', () => {
  it('재생하면 1배속 300ms마다 한 틱, 일시정지한 시간은 넣지 않는다', async () => {
    await start();
    run(() => actions.play());
    run(() => vi.advanceTimersByTime(1_000));
    const afterPlay = tick();
    expect(afterPlay).toBeGreaterThanOrEqual(1);
    expect(afterPlay).toBeLessThanOrEqual(3);

    run(() => actions.pause());
    run(() => vi.advanceTimersByTime(60_000));
    expect(tick()).toBe(afterPlay);

    run(() => actions.play());
    run(() => vi.advanceTimersByTime(1_000));
    expect(tick() - afterPlay).toBeLessThanOrEqual(4);
  });

  it('배속을 바꾸면 빨라진다', async () => {
    await start();
    run(() => actions.setSpeed(3));
    expect(renderHook(() => useSpeed()).result.current).toBe(3);
    run(() => actions.play());
    run(() => vi.advanceTimersByTime(1_000));
    expect(tick()).toBeGreaterThanOrEqual(8);
  });

  it('마지막 틱이 지나면 끝나고 타이머가 멈춘다', async () => {
    await start();
    run(() => actions.setSpeed(3));
    run(() => actions.play());
    // 3배속 600캔들 = 600초
    run(() => vi.advanceTimersByTime(601_000));
    expect(renderHook(() => useClockPhase()).result.current).toBe('ended');
    expect(tick()).toBe(5999);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('떠나면 타이머를 멈추고 일시정지한다. 판은 결과 화면을 위해 남는다', async () => {
    await start();
    run(() => actions.play());
    run(() => actions.leaveGame());
    expect(vi.getTimerCount()).toBe(0);
    expect(renderHook(() => useClockPhase()).result.current).toBe('paused');
    // 두 번 불러도 안전
    run(() => actions.leaveGame());
  });
});

describe('주문', () => {
  it('준비 상태에서 시장가로 사고, 거부되면 이유를 돌려준다', async () => {
    await start();
    let result = actions.placeOrder({ type: 'marketBuy', coinId: 0, amount: 1_000_000 });
    expect(result.ok).toBe(true);
    expect(renderHook(() => useHolding(0)).result.current.quantity).toBeGreaterThan(0);
    result = actions.placeOrder({ type: 'marketBuy', coinId: 0, amount: 100 });
    expect(result).toEqual({ ok: false, reason: { code: 'belowMinimum', min: 5_000 } });
  });

  it('판이 없으면 거부', () => {
    expect(actions.placeOrder({ type: 'cancel', orderId: 0 }).ok).toBe(false);
  });
});

describe('렌더링 (D-26: 틱마다 화면 전체가 다시 그려지지 않음)', () => {
  it('가격 글자는 글자가 바뀔 때만, 배속은 틱이 지나도 다시 그리지 않는다', async () => {
    await start();
    const renders = { price: 0, speed: 0, change: 0 };
    let shown = '';
    let changes = 0;
    function Price() {
      renders.price += 1;
      const text = useCoinPriceText(0);
      if (text !== shown) [shown, changes] = [text, changes + 1];
      return <span>{text}</span>;
    }
    function Change() {
      renders.change += 1;
      return <span>{useCoinChange(0).text}</span>;
    }
    function SpeedLabel() {
      renders.speed += 1;
      return <span>{useSpeed()}</span>;
    }
    render(
      <>
        <Price />
        <Change />
        <SpeedLabel />
      </>,
    );
    run(() => actions.setSpeed(3));
    renders.speed = 0;
    run(() => actions.play());
    for (let i = 0; i < 50; i += 1) run(() => vi.advanceTimersByTime(100));
    expect(tick()).toBeGreaterThanOrEqual(40);
    expect(renders.speed).toBe(0);
    // 글자가 바뀔 때만 (처음 그린 것 포함)
    expect(renders.price).toBe(changes);
    expect(renders.change).toBeLessThanOrEqual(tick() + 2);
  });
});

describe('차트 구독 (D-28)', () => {
  it('처음에는 과거 구간 전체, 틱이 지나면 바뀐 캔들만 받고 해제하면 멈춘다', async () => {
    await start();
    expect(getChartCandles(0)).toHaveLength(100);
    const listener = vi.fn();
    const unsubscribe = subscribeCandles(0, listener);
    run(() => actions.play());
    run(() => vi.advanceTimersByTime(3_500));
    expect(listener).toHaveBeenCalled();
    const indexes = listener.mock.calls.flatMap(([updates]) =>
      (updates as { index: number }[]).map((u) => u.index),
    );
    expect(indexes[0]).toBe(100);
    expect(indexes.at(-1)).toBe(100 + candleOf(tick()));
    expect(getChartCandles(0)).toHaveLength(101 + candleOf(tick()));
    unsubscribe();
    listener.mockClear();
    run(() => vi.advanceTimersByTime(3_000));
    expect(listener).not.toHaveBeenCalled();
  });
});
