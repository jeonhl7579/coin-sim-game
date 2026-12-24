import { act, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { loadGameStatsMock } from '@tests/statsMock';
import type { StatsFile } from '@/engine/statsSchema';
import { eventTick } from '@/game/events';
import { createSession } from '@/game/session';
import {
  getChartCandles,
  subscribeCandles,
  useChoicePreview,
  useClockPhase,
  useCoinChange,
  useCoinPriceText,
  useCoins,
  useEndReason,
  useEventCollapsed,
  useEventFillCount,
  useGameActions,
  type GameActions,
  useGameError,
  useGameStatus,
  useHolding,
  useLatestResult,
  useNewsRows,
  useOpenEvent,
  useSpeed,
  useTick,
  useTotalAssetText,
  useTotalReturn,
} from './gameStore';
import { readRecords } from './recordsStorage';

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

describe('이벤트 모달 (S-04a, P-4)', () => {
  // 시드 36: 이벤트 0은 코인 4에서 처음 발생(틱 322), 즉시 전파 대상 0·6·7
  const EVENT_SEED = 36;
  const world = createSession(fixture, EVENT_SEED, 'none').world;
  const first = world.events[0]!;
  const source = first.sourceCoinId!;

  /** 코인을 사고 3배속으로 첫 이벤트까지 진행 */
  async function toFirstEvent(buy: Record<number, number>) {
    await start(String(EVENT_SEED));
    for (const [coinId, amount] of Object.entries(buy)) {
      expect(actions.placeOrder({ type: 'marketBuy', coinId: Number(coinId), amount }).ok).toBe(
        true,
      );
    }
    run(() => actions.setSpeed(3));
    run(() => actions.play());
    run(() => vi.advanceTimersByTime(601_000));
  }

  function phase() {
    return renderHook(() => useClockPhase()).result.current;
  }

  it('보유 코인에 이벤트가 오면 그 틱에서 멈추고 타이머를 멈춘다. 시트는 펼친 상태', async () => {
    await toFirstEvent({ [source]: 1_000_000 });
    expect(phase()).toBe('event');
    expect(tick()).toBe(eventTick(first));
    expect(vi.getTimerCount()).toBe(0);
    expect(renderHook(() => useEventCollapsed()).result.current).toBe(false);
  });

  it('모달 내용: 기사, 처음 발생 코인의 등락, 전파 우려 코인은 아직 반영 전. 같은 객체', async () => {
    await toFirstEvent({ [source]: 1_000_000 });
    const view = renderHook(() => useOpenEvent());
    const event = view.result.current!;
    expect(event).toMatchObject({ id: first.id, scope: 'coin', sourceCoinId: source });
    expect(event.title).toBe(world.news.find((n) => n.eventId === first.id)!.title);
    expect(event.body).toContain(world.coins[source]!.name);
    expect(event.rows[0]).toMatchObject({ coinId: source, role: 'source' });
    expect(event.rows[0]!.change!.direction).toBe(first.direction);
    expect(event.rows.slice(1).map((r) => [r.coinId, r.role, r.change])).toEqual(
      first.propagation!.targets.map((t) => [t.coinId, 'target', null]),
    );
    view.rerender();
    expect(view.result.current).toBe(event);
  });

  it('모달 중에는 배속을 바꿀 수 없고, 접은 채 재생을 누르면 시트를 펼친다', async () => {
    await toFirstEvent({ [source]: 1_000_000 });
    run(() => actions.setSpeed(1));
    expect(renderHook(() => useSpeed()).result.current).toBe(3);
    expect(actions.play()).toBe(false);
    run(() => actions.setEventCollapsed(true));
    expect(renderHook(() => useEventCollapsed()).result.current).toBe(true);
    let expanded = false;
    run(() => {
      expanded = actions.play();
    });
    expect(expanded).toBe(true);
    expect(renderHook(() => useEventCollapsed()).result.current).toBe(false);
    expect(phase()).toBe('event');
  });

  it('선택지: 미리보기와 같이 체결하고 원래 배속으로 다시 재생한다', async () => {
    await toFirstEvent({ [source]: 1_000_000 });
    const preview = renderHook(() => useChoicePreview('sellAll')).result.current!;
    expect(preview).toMatchObject({ ok: true, reason: null, count: 1 });
    expect(preview.firstTicker).toBe(world.coins[source]!.ticker);
    let result = null as ReturnType<GameActions['chooseEvent']>;
    run(() => {
      result = actions.chooseEvent('sellAll');
    });
    expect(result).toEqual({ ok: true, reason: null, fills: 1 });
    expect(renderHook(() => useHolding(source)).result.current.quantity).toBe(0);
    expect(phase()).toBe('playing');
    expect(renderHook(() => useSpeed()).result.current).toBe(3);
    run(() => vi.advanceTimersByTime(1_000));
    expect(tick()).toBeGreaterThan(eventTick(first));
  });

  it('선택지가 실패하면 모달을 유지하고 이유를 돌려준다', async () => {
    // 전파 대상만 조금 보유: 절반이면 최소 주문 금액 미만
    const target = first.propagation!.targets[0]!.coinId;
    await toFirstEvent({ [target]: 6_000 });
    expect(phase()).toBe('event');
    expect(renderHook(() => useChoicePreview('sellHalf')).result.current).toMatchObject({
      ok: false,
      reason: 'belowMinimum',
    });
    let result = null as ReturnType<GameActions['chooseEvent']>;
    run(() => {
      result = actions.chooseEvent('sellHalf');
    });
    expect(result).toEqual({ ok: false, reason: 'belowMinimum', fills: 0 });
    expect(phase()).toBe('event');
  });

  it('직접 주문은 모달 안에서 체결되고 건수를 센다. [주문 완료하고 재개]로 다시 재생', async () => {
    await toFirstEvent({ [source]: 1_000_000 });
    const fills = renderHook(() => useEventFillCount());
    expect(fills.result.current).toBe(0);
    run(() => {
      actions.placeOrder({ type: 'marketBuy', coinId: 2, amount: 100_000 });
    });
    fills.rerender();
    expect(fills.result.current).toBe(1);
    run(() => actions.resumeEvent());
    expect(phase()).toBe('playing');
    expect(vi.getTimerCount()).toBe(1);
  });

  it('그만두면 끝나고 종료 이유가 남는다 (S-04b)', async () => {
    await toFirstEvent({ [source]: 1_000_000 });
    expect(renderHook(() => useEndReason()).result.current).toBeNull();
    run(() => actions.quitGame());
    expect(phase()).toBe('ended');
    expect(renderHook(() => useEndReason()).result.current).toBe('quit');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('모달이 아니면 접기·선택지는 아무것도 하지 않는다', async () => {
    await start('7');
    run(() => actions.setEventCollapsed(true));
    expect(renderHook(() => useEventCollapsed()).result.current).toBe(false);
    expect(actions.chooseEvent('hold')).toBeNull();
    expect(renderHook(() => useOpenEvent()).result.current).toBeNull();
    expect(renderHook(() => useChoicePreview('hold')).result.current).toBeNull();
  });
});

describe('뉴스 피드 (F-36)', () => {
  const world = createSession(fixture, 7, 'none').world;

  it('보이는 시각이 지난 기사만, 최신이 위. 칩은 티커 또는 "시장"', async () => {
    await start('7');
    const rows = renderHook(() => useNewsRows());
    expect(rows.result.current).toHaveLength(0);
    run(() => actions.setSpeed(3));
    run(() => actions.play());
    run(() => vi.advanceTimersByTime(601_000));
    rows.rerender();
    const all = rows.result.current;
    expect(all).toHaveLength(world.news.length);
    expect(all.map((r) => r.id)).toEqual(world.news.map((n) => n.id).reverse());
    const market = all.find((r) => r.coinId === null)!;
    expect(market.chip).toBe('시장');
    const coin = all.find((r) => r.coinId !== null)!;
    expect(coin.chip).toBe(world.coins[coin.coinId!]!.ticker);
    expect(all[0]!.time).toMatch(/^D\+\d+ \d{2}:\d{2}$/);
  });

  it('기사 수가 그대로면 같은 배열 (틱마다 다시 만들지 않음)', async () => {
    await start('7');
    const rows = renderHook(() => useNewsRows());
    const before = rows.result.current;
    run(() => actions.play());
    run(() => vi.advanceTimersByTime(3_000));
    rows.rerender();
    expect(tick()).toBeGreaterThan(0);
    expect(rows.result.current).toBe(before);
  });
});

describe('결과와 기록 (P-5, P-6, D-114)', () => {
  function latest() {
    return renderHook(() => useLatestResult()).result.current;
  }

  it('마지막 캔들까지 가면 결과를 계산해 기록을 저장한다', async () => {
    await start('7');
    expect(latest()).toBeNull();
    run(() => actions.setSpeed(3));
    run(() => actions.play());
    run(() => vi.advanceTimersByTime(601_000));
    const result = latest()!;
    expect(result.saved).toBe(true);
    expect(result.record).toMatchObject({ seed: 7, endReason: 'complete', endCandle: 600 });
    expect(result.record.id).toBe(`${result.record.at}-7`);
    expect(readRecords().records).toEqual([result.record]);
  });

  it('그만두면 그 시점으로 저장한다. 준비 상태에서 그만둔 판도 기록 (D-114 ⑥)', async () => {
    await start('7');
    run(() => void actions.placeOrder({ type: 'marketBuy', coinId: 0, amount: 1_000_000 }));
    run(() => actions.quitGame());
    const result = latest()!;
    expect(result.record).toMatchObject({ endReason: 'quit', endCandle: 0, holdFrom: -1 });
    expect(result.record.trades.buy).toBe(1);
    expect(readRecords().records.map((r) => r.id)).toEqual([result.record.id]);
    // 끝난 판에서 다시 눌러도 기록이 늘지 않는다
    run(() => actions.quitGame());
    expect(readRecords().records).toHaveLength(1);
  });

  it('저장에 실패해도 결과는 남고 실패를 알린다 (PROCESS 3장)', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('막힘', 'SecurityError');
    });
    await start('7');
    run(() => actions.quitGame());
    expect(latest()).toMatchObject({ saved: false, record: { endReason: 'quit' } });
  });

  it('새 판을 시작하면 지난 결과를 지운다', async () => {
    await start('7');
    run(() => actions.quitGame());
    expect(latest()).not.toBeNull();
    await start('7');
    expect(latest()).toBeNull();
  });
});
