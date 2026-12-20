import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { MONEY, RESULT } from '@/config/game';
import { CANDLES, SUBSTEPS } from '@/config/world';
import type { StatsFile } from '@/engine/statsSchema';
import { pause, play } from './clock';
import { eventTick, isNewsOnlyCandle, type EventChoice } from './events';
import { floorWon } from './money';
import {
  applyOrder,
  chooseEvent,
  createGameState,
  createSession,
  priceAt,
  quitGame,
  resumeEvent,
  stepGame,
  totalAssetOf,
  type GameState,
  type OrderAction,
} from './session';
import {
  coinPnls,
  gradeOf,
  gradeScale,
  maxDrawdown,
  pointTicks,
  returnOf,
  scoreGame,
} from './scoring';
import type { Fill } from './types';

const stats: StatsFile = fixture;
const session = createSession(stats, 20_261_214, 'none');
const TICKS = CANDLES.game * SUBSTEPS;
/** 1배속 세부 단계 하나 (ms) */
const STEP = 300;
const HORIZON = RESULT.responseHorizonCandles * SUBSTEPS;
const START = MONEY.startCash;

function started(state: GameState = createGameState(session)): GameState {
  return { ...state, clock: play(state.clock) };
}

function order(state: GameState, action: OrderAction): GameState {
  const { state: next, result } = applyOrder(session, state, action);
  if (!result.ok) throw new Error(`거부됨: ${JSON.stringify(result.reason)}`);
  return next;
}

/** 한 틱씩 그 틱까지 진행한다. 다른 이벤트 모달은 [그대로 보유]처럼 바로 재개한다 */
function stepTo(state: GameState, tick: number, onCandleEnd?: (s: GameState) => void): GameState {
  let s = state;
  while (s.clock.tick < tick && s.clock.phase !== 'ended') {
    s = stepGame(session, s, STEP);
    if (s.clock.phase === 'event') s = resumeEvent(s);
    if (s.clock.tick % SUBSTEPS === SUBSTEPS - 1) onCandleEnd?.(s);
  }
  return s;
}

/** 끝까지 진행한다. 이벤트 모달은 바로 재개한다 */
function finish(state: GameState): GameState {
  let s = started(state);
  while (s.clock.phase !== 'ended') {
    s = stepGame(session, s, STEP * TICKS);
    if (s.clock.phase === 'event') s = resumeEvent(s);
  }
  return s;
}

/** 다음 이벤트 모달까지 진행한다 */
function nextModal(state: GameState): GameState {
  let s = started(state);
  while (s.clock.phase !== 'event') {
    if (s.clock.phase === 'ended') throw new Error('모달이 더 뜨지 않았다');
    s = stepGame(session, s, STEP * TICKS);
  }
  return s;
}

function buyEach(state: GameState, ids: readonly number[], amount: number): GameState {
  return ids.reduce((s, coinId) => order(s, { type: 'marketBuy', coinId, amount }), state);
}

describe('등급 (FEATURES 2장, PT-05)', () => {
  it('경계는 이상이다: +30% S, +15% A, +5% B, −5% C, 그 아래 D', () => {
    expect(gradeOf(13_000_000)).toBe('S');
    expect(gradeOf(12_999_999)).toBe('A');
    expect(gradeOf(11_500_000)).toBe('A');
    expect(gradeOf(11_499_999)).toBe('B');
    expect(gradeOf(10_500_000)).toBe('B');
    expect(gradeOf(10_499_999)).toBe('C');
    expect(gradeOf(START)).toBe('C');
    // 0.95 − 1 = −0.0500…04 같은 부동소수 오차로 D가 되지 않는다
    expect(gradeOf(9_500_000)).toBe('C');
    expect(gradeOf(9_499_999)).toBe('D');
    expect(gradeOf(0)).toBe('D');
  });

  it('등급 눈금과 수익률', () => {
    expect(gradeScale()).toEqual([
      { grade: 'S', min: 0.3 },
      { grade: 'A', min: 0.15 },
      { grade: 'B', min: 0.05 },
      { grade: 'C', min: -0.05 },
      { grade: 'D', min: null },
    ]);
    expect(returnOf(11_240_000)).toBeCloseTo(0.124, 12);
    expect(returnOf(START)).toBe(0);
  });
});

describe('최대 낙폭', () => {
  it('고점 대비 가장 크게 떨어진 비율과 고점·저점 번호', () => {
    expect(maxDrawdown([100, 120, 90, 130, 65, 70])).toEqual({ ratio: 0.5, peak: 3, trough: 4 });
    // 같은 비율이면 먼저 나온 것 (1 − 80/100은 부동소수로 0.2에 아주 가깝다)
    const tie = maxDrawdown([100, 80, 100, 80]);
    expect(tie).toMatchObject({ peak: 0, trough: 1 });
    expect(tie.ratio).toBeCloseTo(0.2, 12);
  });

  it('떨어진 적 없으면 0, 0, 0', () => {
    expect(maxDrawdown([100, 110, 110, 120])).toEqual({ ratio: 0, peak: 0, trough: 0 });
    expect(maxDrawdown([100])).toEqual({ ratio: 0, peak: 0, trough: 0 });
  });
});

describe('총자산 점 (FEATURES 2장 "결과 계산")', () => {
  it('점의 틱: 재생 시작 직전, 캔들 끝마다, 마지막은 종료 시점', () => {
    expect(pointTicks(-1)).toEqual([-1]);
    const full = pointTicks(TICKS - 1);
    expect(full).toHaveLength(CANDLES.game + 1);
    expect(full.slice(0, 3)).toEqual([-1, 9, 19]);
    expect(full.at(-1)).toBe(TICKS - 1);
    // 212번째 캔들 도중(틱 2115)에 그만두면 212번째 점이 종료 시점
    const quit = pointTicks(2115);
    expect(quit).toHaveLength(213);
    expect(quit.slice(-2)).toEqual([2109, 2115]);
  });

  it('매매 없음: 총자산은 시작 자금 그대로, 끝까지 보유·낙폭·매매 요약 없음, 등급 C', () => {
    const result = scoreGame(session, finish(createGameState(session)));
    expect(result).toMatchObject({
      endReason: 'complete',
      endCandle: CANDLES.game,
      endTick: TICKS - 1,
      finalAsset: START,
      grade: 'C',
      hold: null,
      holdFrom: null,
      drawdown: { ratio: 0, peak: 0, trough: 0 },
      marks: [],
      trades: { buy: 0, sell: 0, eventResponses: 0, eventGains: 0 },
      best: null,
      worst: null,
    });
    expect(result.equity).toHaveLength(CANDLES.game + 1);
    expect(result.equity.every((v) => v === START)).toBe(true);
  });

  it('캔들 끝마다 실제 판의 총자산과 같다 (지정가 묶인 현금·체결, 캔들 도중 그만두기 포함)', () => {
    const seen: number[] = [];
    const record = (s: GameState) => seen.push(floorWon(totalAssetOf(session, s)));
    let state = buyEach(createGameState(session), [0], 2_000_000);
    record(state);
    state = started(state);
    state = stepTo(state, 1004, record);
    // 체결되지 않을 지정가 매수(묶인 현금)와 체결될 지정가 매수
    state = order(state, {
      type: 'limit',
      coinId: 3,
      side: 'buy',
      price: priceAt(session, 3, state.clock.tick) * 0.01,
      quantity: 10,
    });
    state = order(state, {
      type: 'limit',
      coinId: 4,
      side: 'buy',
      price: priceAt(session, 4, state.clock.tick) * 0.99,
      quantity: 300_000 / priceAt(session, 4, state.clock.tick),
    });
    state = stepTo(state, 2004, record);
    state = order(state, {
      type: 'marketSell',
      coinId: 0,
      quantity: state.trade.holdings[0]!.quantity / 2,
    });
    state = stepTo(state, 3456, record);
    const quit = quitGame(state);
    record(quit);
    const result = scoreGame(session, quit);
    expect(result.endCandle).toBe(346);
    expect(result.endTick).toBe(3456);
    expect(result.equity).toEqual(seen);
    expect(result.finalAsset).toBe(floorWon(totalAssetOf(session, quit)));
    expect(result.marks).toEqual(quit.trade.fills.map((f) => [f.tick, f.side]));
    expect(result.drawdown).toEqual(maxDrawdown(seen));
  });

  it('준비 상태에서 사고 그만둔 판: 점 1개(준비 상태 가격), 끝까지 보유도 같은 점', () => {
    const state = quitGame(buyEach(createGameState(session), [1], 1_000_000));
    const result = scoreGame(session, state);
    const asset = floorWon(totalAssetOf(session, state));
    expect(asset).toBeLessThan(START); // 수수료만큼
    expect(result).toMatchObject({
      endReason: 'quit',
      endCandle: 0,
      endTick: -1,
      finalAsset: asset,
      equity: [asset],
      hold: [asset],
      holdFrom: -1,
      drawdown: { ratio: 0, peak: 0, trough: 0 },
    });
  });

  it('끝나지 않은 판은 계산하지 않는다', () => {
    expect(() => scoreGame(session, createGameState(session))).toThrow(RangeError);
  });
});

describe('끝까지 보유 (D-114 ①)', () => {
  it('첫 매수 틱의 매수만 같은 수량으로, 남은 현금은 그대로. 첫 매수 전은 시작 자금', () => {
    let state = stepTo(started(), 44);
    state = buyEach(state, [2, 5], 1_500_000);
    const firstBuys = state.trade.fills;
    state = stepTo(state, 1500);
    state = buyEach(state, [7], 2_000_000);
    state = order(state, {
      type: 'marketSell',
      coinId: 2,
      quantity: state.trade.holdings[2]!.quantity,
    });
    const ended = finish(state);
    const result = scoreGame(session, ended);
    expect(result.holdFrom).toBe(44);
    expect(result.hold).toHaveLength(result.equity.length);
    const cash = START - firstBuys.reduce((sum, f) => sum + f.amount + f.fee, 0);
    const expected = pointTicks(ended.clock.tick).map((tick) =>
      tick < 44
        ? START
        : floorWon(
            cash +
              firstBuys.reduce((sum, f) => sum + f.quantity * priceAt(session, f.coinId, tick), 0),
          ),
    );
    expect(result.hold).toEqual(expected);
    // 틱 44는 5번째 캔들 안: 0~4번 점은 시작 자금
    expect(result.hold!.slice(0, 5).every((v) => v === START)).toBe(true);
    expect(result.hold![5]).not.toBe(START);
  });
});

describe('이벤트 대응과 이득 (D-114 ④)', () => {
  const all = session.world.coins.map((c) => c.id);
  const modalCount = session.world.events.filter((e) => !isNewsOnlyCandle(e.candle)).length;

  /** 그 체결을 "주문하지 않았을 때"와 비교한 이득 */
  function gain(fills: readonly Fill[], endTick: number): number {
    return fills.reduce((sum, f) => {
      const p = priceAt(session, f.coinId, Math.min(f.tick + HORIZON, endTick));
      return (
        sum +
        (f.side === 'sell' ? f.amount - f.fee - f.quantity * p : f.quantity * p - f.amount - f.fee)
      );
    }, 0);
  }

  it('체결이 생긴 모달만 대응으로 센다: 선택지·직접 주문은 세고 [그대로 보유]는 세지 않는다', () => {
    let state = buyEach(createGameState(session), all, 500_000);
    // 첫 모달: [절반 매도]
    state = nextModal(state);
    const firstFrom = state.trade.fills.length;
    state = chooseEvent(session, state, 'sellHalf')!.state;
    const first = state.trade.fills.slice(firstFrom);
    expect(first.length).toBeGreaterThan(0);
    // 둘째 모달: [그대로 보유]
    state = chooseEvent(session, nextModal(state), 'hold')!.state;
    // 셋째 모달: 직접 주문 하나 뒤 [주문 완료하고 재개]
    state = nextModal(state);
    const thirdFrom = state.trade.fills.length;
    state = order(state, { type: 'marketBuy', coinId: 0, amount: 100_000 });
    state = resumeEvent(state);
    const third = state.trade.fills.slice(thirdFrom);
    const ended = finish(state);
    expect(ended.eventLog).toHaveLength(modalCount);
    expect(ended.eventLog.slice(0, 3).map((e) => e.fillsTo - e.fillsFrom)).toEqual([
      first.length,
      0,
      1,
    ]);
    const result = scoreGame(session, ended);
    const endTick = ended.clock.tick;
    expect(result.trades.eventResponses).toBe(2);
    expect(result.trades.eventGains).toBe(
      [first, third].filter((fills) => gain(fills, endTick) > 0).length,
    );
  });

  it('모달 중에 그만두면 이미 체결된 직접 주문을 대응으로 세고, 비교 가격은 종료 시점을 넘지 않는다', () => {
    let state = nextModal(buyEach(createGameState(session), all, 500_000));
    const tick = state.clock.tick;
    state = order(state, { type: 'marketBuy', coinId: 1, amount: 1_000_000 });
    const quit = quitGame(state);
    expect(quit.eventLog).toEqual([
      { eventId: state.event!.eventId, fillsFrom: all.length, fillsTo: all.length + 1 },
    ]);
    const result = scoreGame(session, quit);
    expect(eventTick(session.world.events[state.event!.eventId]!)).toBe(tick);
    // 일시정지 가격에 사서 같은 가격으로 비교하면 수수료와 올림만큼 손해
    expect(result.trades).toMatchObject({ eventResponses: 1, eventGains: 0 });
  });
});

describe('코인별 손익과 결과 불변식 (fast-check, 판 전체)', () => {
  type Op =
    | { t: 'step'; ms: number }
    | { t: 'pause' }
    | { t: 'buy'; coinId: number; amount: number }
    | { t: 'sell'; coinId: number; ratio: number }
    | { t: 'choose'; choice: EventChoice }
    | { t: 'resume' }
    | { t: 'quit' };
  const coin = fc.integer({ min: 0, max: session.world.coins.length - 1 });
  const op: fc.Arbitrary<Op> = fc.oneof(
    {
      weight: 3,
      arbitrary: fc.record({
        t: fc.constant('step' as const),
        ms: fc.integer({ min: 0, max: 600_000 }),
      }),
    },
    fc.record({ t: fc.constant('pause' as const) }),
    {
      weight: 2,
      arbitrary: fc.record({
        t: fc.constant('buy' as const),
        coinId: coin,
        amount: fc.integer({ min: 0, max: 3_000_000 }),
      }),
    },
    fc.record({
      t: fc.constant('sell' as const),
      coinId: coin,
      ratio: fc.double({ min: 0, max: 1, noNaN: true }),
    }),
    fc.record({
      t: fc.constant('choose' as const),
      choice: fc.constantFrom<EventChoice>('sellAll', 'sellHalf', 'hold', 'buyMore'),
    }),
    fc.record({ t: fc.constant('resume' as const) }),
    fc.constant({ t: 'quit' as const }),
  );

  it('손익의 합 = 최종 총자산 − 시작 자금, 마지막 점 = 최종 자산, 길이·범위·개수가 맞다', () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 30 }), (ops) => {
        let state = createGameState(session);
        for (const o of ops) {
          if (o.t === 'step') state = stepGame(session, started(state), o.ms);
          else if (o.t === 'pause') state = { ...state, clock: pause(state.clock) };
          else if (o.t === 'choose') state = chooseEvent(session, state, o.choice)?.state ?? state;
          else if (o.t === 'resume') state = resumeEvent(state);
          else if (o.t === 'quit') state = quitGame(state);
          else {
            const action: OrderAction =
              o.t === 'buy'
                ? { type: 'marketBuy', coinId: o.coinId, amount: o.amount }
                : {
                    type: 'marketSell',
                    coinId: o.coinId,
                    quantity: state.trade.holdings[o.coinId]!.quantity * o.ratio,
                  };
            state = applyOrder(session, state, action).state;
          }
        }
        const ended = quitGame(state);
        const result = scoreGame(session, ended);
        const total = totalAssetOf(session, ended);
        const pnls = coinPnls(session, ended);
        const sum = pnls.reduce<number>((s, p) => s + (p ?? 0), 0);
        expect(Math.abs(sum - (total - START))).toBeLessThan(1e-4);
        expect(result.finalAsset).toBe(floorWon(total));
        expect(result.equity).toHaveLength(result.endCandle + 1);
        expect(result.equity.at(-1)).toBe(result.finalAsset);
        expect(result.equity.every((v) => Number.isInteger(v) && v >= 0)).toBe(true);
        const bought = ended.trade.fills.some((f) => f.side === 'buy');
        expect(result.hold === null).toBe(!bought);
        if (result.hold) expect(result.hold).toHaveLength(result.equity.length);
        expect(result.marks).toHaveLength(result.trades.buy + result.trades.sell);
        expect(result.trades.eventGains).toBeLessThanOrEqual(result.trades.eventResponses);
        expect(result.trades.eventResponses).toBeLessThanOrEqual(ended.eventLog.length);
        expect(result.drawdown.ratio).toBeGreaterThanOrEqual(0);
        expect(result.drawdown.ratio).toBeLessThan(1);
        expect(result.drawdown.peak).toBeLessThanOrEqual(result.drawdown.trough);
        const floored = pnls.flatMap((p, coinId) =>
          p === null ? [] : [{ coinId, pnl: floorWon(p) }],
        );
        const gains = floored.filter((x) => x.pnl > 0);
        const losses = floored.filter((x) => x.pnl < 0);
        expect(result.best?.pnl ?? null).toBe(
          gains.length ? Math.max(...gains.map((x) => x.pnl)) : null,
        );
        expect(result.worst?.pnl ?? null).toBe(
          losses.length ? Math.min(...losses.map((x) => x.pnl)) : null,
        );
        if (result.best) expect(pnls[result.best.coinId]).not.toBeNull();
        if (result.worst) expect(pnls[result.worst.coinId]).not.toBeNull();
      }),
      { numRuns: 60 },
    );
  });
});
