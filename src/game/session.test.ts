import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { MONEY, PRICE_CHANGE } from '@/config/game';
import { CANDLES, SUBSTEPS } from '@/config/world';
import type { StatsFile } from '@/engine/statsSchema';
import { pause, play } from './clock';
import { eventTick, isNewsOnlyCandle, type EventChoice } from './events';
import { feeOf, floorWon } from './money';
import { tiedCash } from './portfolio';
import {
  applyOrder,
  candleProgress,
  candlesUpTo,
  candleUpdates,
  chooseEvent,
  createGameState,
  createSession,
  eventFillCount,
  eventImpact,
  holdingSummary,
  isValidSeed,
  lastClosedCandle,
  marketView,
  newsTick,
  openEventOf,
  orderCapacity,
  parsePriceTick,
  parseSeed,
  priceAt,
  priceChange,
  quitGame,
  previewChoice,
  previewOrder,
  ratioValue,
  resumeEvent,
  SEED_MAX,
  stepGame,
  totalAssetOf,
  totalReturnOf,
  visibleNewsCount,
  type GameState,
  type OrderAction,
} from './session';

const stats: StatsFile = fixture;
const SEED = 20_261_214;
const session = createSession(stats, SEED, 'none');
const TICKS = CANDLES.game * SUBSTEPS;
/** 1배속 세부 단계 하나 (ms) */
const STEP = 300;

function started(): GameState {
  const state = createGameState(session);
  return { ...state, clock: play(state.clock) };
}

/** 한 틱씩 n틱 진행한다. 이벤트 모달이 뜨면 [그대로 보유]처럼 바로 재개한다 */
function stepTicks(state: GameState, n: number): GameState {
  let s = state;
  for (let i = 0; i < n; i += 1) {
    s = stepGame(session, s, STEP);
    if (s.clock.phase === 'event') s = resumeEvent(s);
  }
  return s;
}

function order(state: GameState, action: OrderAction): GameState {
  const { state: next, result } = applyOrder(session, state, action);
  if (!result.ok) throw new Error(`거부됨: ${JSON.stringify(result.reason)}`);
  return next;
}

describe('판 만들기 (P-2)', () => {
  it('시드는 32비트 부호 없는 정수만 받는다 (?seed=, D-100)', () => {
    expect([0, 1, SEED_MAX].every(isValidSeed)).toBe(true);
    expect([-1, 1.5, SEED_MAX + 1, Number.NaN].some(isValidSeed)).toBe(false);
    expect(() => createSession(stats, -1, 'none')).toThrow(RangeError);
  });

  it('같은 시드와 호가 모드면 같은 세계, 호가 모드는 세계에 남는다', () => {
    expect(createSession(stats, SEED, 'none').world).toEqual(session.world);
    const tick = createSession(stats, SEED, 'tick');
    expect(tick.world.priceTick).toBe('tick');
    expect(marketView(tick, -1).priceTick).toBe('tick');
  });

  it('준비 상태: 시작 자금, 보유 없음, 시계 −1', () => {
    const state = createGameState(session);
    expect(state.clock).toMatchObject({ phase: 'ready', tick: -1 });
    expect(state.trade.cash).toBe(MONEY.startCash);
    expect(state.trade.holdings).toHaveLength(session.world.coins.length);
    expect(totalAssetOf(session, state)).toBe(MONEY.startCash);
    expect(totalReturnOf(session, state)).toBe(0);
  });
});

describe('주소 매개변수 (?seed=, ?tick=1)', () => {
  it('?seed=는 10진수 정수이고 범위 안일 때만 (D-100, D-101)', () => {
    expect(parseSeed('0')).toBe(0);
    expect(parseSeed('4294967295')).toBe(SEED_MAX);
    for (const bad of [
      null,
      '',
      'abc',
      '-1',
      '1.5',
      '1e3',
      '0x10',
      ' 7',
      '4294967296',
      '99999999999',
    ]) {
      expect(parseSeed(bad)).toBeNull();
    }
  });

  it("?tick=1이면 호가 모드, 아니면 기본 모드 ('none')", () => {
    expect(parsePriceTick('1')).toBe('tick');
    expect(parsePriceTick(null)).toBe('none');
    expect(parsePriceTick('0')).toBe('none');
  });
});

describe('차트 캔들 (D-28)', () => {
  const coin = 2;
  const world = session.world.candles[coin]!;

  it('준비 상태는 과거 구간만, 그 뒤는 끝난 캔들 + 진행 중인 캔들', () => {
    expect(candlesUpTo(session, coin, -1)).toEqual(world.slice(0, CANDLES.history));
    const at = candlesUpTo(session, coin, 23);
    expect(at).toHaveLength(CANDLES.history + 3);
    expect(at.slice(0, CANDLES.history + 2)).toEqual(world.slice(0, CANDLES.history + 2));
    const partial = at.at(-1)!;
    expect(partial.open).toBe(world[CANDLES.history + 2]!.open);
    expect(partial.close).toBe(world[CANDLES.history + 2]!.substeps[3]);
    expect(candlesUpTo(session, coin, TICKS - 1)).toEqual(world);
  });

  it('바뀐 캔들: 한 틱이면 진행 중인 캔들 하나, 캔들을 넘어가면 지나간 캔들을 완성된 모양으로', () => {
    expect(candleUpdates(session, coin, 5, 5)).toEqual([]);
    expect(candleUpdates(session, coin, -1, 0)).toEqual([
      { index: CANDLES.history, candle: session.feed.candle(coin, 0) },
    ]);
    const jump = candleUpdates(session, coin, 7, 31);
    expect(jump.map((u) => u.index)).toEqual([100, 101, 102, 103]);
    expect(jump[0]!.candle).toEqual(world[100]);
    expect(jump[2]!.candle).toEqual(world[102]);
    expect(jump[3]!.candle.close).toBe(world[103]!.substeps[1]);
  });
});

describe('현재가와 등락률', () => {
  const coin = 3;
  const candles = session.world.candles[coin]!;

  it('준비 상태의 현재가는 과거 구간의 마지막 종가, 그 뒤는 세부 단계 가격 (D-98 ①)', () => {
    expect(priceAt(session, coin, -1)).toBe(candles[CANDLES.history - 1]!.close);
    expect(priceAt(session, coin, 0)).toBe(candles[CANDLES.history]!.substeps[0]);
    expect(priceAt(session, coin, 25)).toBe(candles[CANDLES.history + 2]!.substeps[5]);
  });

  it('등락률 = 지금 가격 ÷ 24캔들 전 같은 세부 단계의 가격 − 1 (D-100)', () => {
    const lb = PRICE_CHANGE.lookbackCandles;
    expect(lb).toBeLessThanOrEqual(CANDLES.history);
    const rate = (tick: number, base: number) => priceAt(session, coin, tick) / base - 1;
    // 준비 상태: 종가끼리
    expect(priceChange(session, coin, -1)).toBe(rate(-1, candles[CANDLES.history - 1 - lb]!.close));
    // 기준이 과거 구간
    expect(priceChange(session, coin, 25)).toBe(
      rate(25, candles[CANDLES.history + 2 - lb]!.substeps[5]!),
    );
    expect(priceChange(session, coin, lb * SUBSTEPS - 1)).toBe(
      rate(lb * SUBSTEPS - 1, candles[CANDLES.history - 1]!.substeps[SUBSTEPS - 1]!),
    );
    // 기준도 본게임
    expect(priceChange(session, coin, lb * SUBSTEPS)).toBe(
      rate(lb * SUBSTEPS, candles[CANDLES.history]!.substeps[0]!),
    );
    expect(priceChange(session, coin, TICKS - 1)).toBe(
      rate(TICKS - 1, priceAt(session, coin, TICKS - 1 - lb * SUBSTEPS)),
    );
  });
});

describe('진행 (P-3)', () => {
  it('재생 중이 아니면 그대로', () => {
    const ready = createGameState(session);
    expect(stepGame(session, ready, 10_000)).toBe(ready);
    const paused = { ...ready, clock: pause(play(ready.clock)) };
    expect(stepGame(session, paused, 10_000)).toBe(paused);
  });

  it('한 번에 여러 틱이 지나가도 틱마다 그 세부 단계 가격으로 지정가를 판정한다', () => {
    const coin = 0;
    // 0~29틱 중 가장 낮은 가격과 그 틱 (넣은 틱 −1 뒤부터 판정)
    let low = Infinity;
    let lowTick = -1;
    for (let t = 0; t < 30; t += 1) {
      const p = priceAt(session, coin, t);
      if (p < low) [low, lowTick] = [p, t];
    }
    const limit = low * 1.000_000_1;
    expect(limit).toBeLessThan(priceAt(session, coin, -1));
    let state = order(started(), {
      type: 'limit',
      coinId: coin,
      side: 'buy',
      price: limit,
      quantity: 1_000_000 / limit,
    });
    state = stepGame(session, state, STEP * 30);
    expect(state.clock.tick).toBe(29);
    const fill = state.trade.fills[0]!;
    expect(fill.tick).toBeLessThanOrEqual(lowTick);
    expect(fill.price).toBe(priceAt(session, coin, fill.tick));
    expect(fill.price).toBeLessThanOrEqual(limit);
    expect(state.trade.orders).toHaveLength(0);
  });

  it('마지막 틱이 지나면 끝: 남은 지정가를 취소하고 묶인 현금을 돌려준다 (P-5)', () => {
    let state = order(started(), { type: 'marketBuy', coinId: 1, amount: 2_000_000 });
    state = order(state, {
      type: 'limit',
      coinId: 2,
      side: 'buy',
      price: priceAt(session, 2, -1) * 0.01,
      quantity: 1_000_000 / (priceAt(session, 2, -1) * 0.01),
    });
    expect(tiedCash(state.trade)).toBeGreaterThan(0);
    const cash = state.trade.cash + tiedCash(state.trade);
    state = stepTicks(state, TICKS - 1);
    expect(state.clock.phase).toBe('playing');
    expect(state.trade.orders).toHaveLength(1);
    state = stepGame(session, state, STEP);
    expect(state.clock).toMatchObject({ phase: 'ended', tick: TICKS - 1 });
    expect(state.endReason).toBe('complete');
    expect(state.trade.orders).toHaveLength(0);
    expect(state.trade.cash).toBe(cash);
    // 보유 코인은 마지막 가격으로 평가, 매도 수수료는 빼지 않는다
    const holding = state.trade.holdings[1]!;
    expect(totalAssetOf(session, state)).toBe(
      cash + holding.quantity * priceAt(session, 1, TICKS - 1),
    );
    // 끝난 뒤에는 진행·주문이 없다
    expect(stepGame(session, state, STEP * 10)).toBe(state);
    const after = applyOrder(session, state, { type: 'marketSell', coinId: 1, quantity: 1 });
    expect(after.result).toEqual({ ok: false, reason: { code: 'gameEnded' } });
    expect(after.state).toBe(state);
  });

  it('준비·일시정지 중 주문은 그 틱의 가격으로 체결된다', () => {
    let state = order(createGameState(session), { type: 'marketBuy', coinId: 4, amount: 100_000 });
    expect(state.trade.fills[0]).toMatchObject({ tick: -1, price: priceAt(session, 4, -1) });
    state = stepGame(session, { ...state, clock: play(state.clock) }, STEP * 7);
    state = { ...state, clock: pause(state.clock) };
    state = order(state, {
      type: 'marketSell',
      coinId: 4,
      quantity: state.trade.holdings[4]!.quantity,
    });
    expect(state.trade.fills[1]).toMatchObject({ tick: 6, price: priceAt(session, 4, 6) });
    expect(state.trade.holdings[4]!.quantity).toBe(0);
  });

  it('거부된 주문과 취소', () => {
    const state = started();
    const rejected = applyOrder(session, state, { type: 'marketBuy', coinId: 0, amount: 100 });
    expect(rejected.result.ok).toBe(false);
    expect(rejected.state).toBe(state);
    const price = priceAt(session, 0, -1) * 0.5;
    const placed = order(state, {
      type: 'limit',
      coinId: 0,
      side: 'buy',
      price,
      quantity: 10_000 / price,
    });
    const cancelled = order(placed, { type: 'cancel', orderId: placed.trade.orders[0]!.id });
    expect(cancelled.trade.cash).toBe(MONEY.startCash);
  });
});

describe('이벤트 모달 (P-4, D-108)', () => {
  const { events } = session.world;

  /** 그 이벤트의 모달이 뜰 때까지 한 틱씩 진행한다. 다른 이벤트 모달은 바로 재개한다 */
  function untilEvent(state: GameState, id: number): GameState {
    let s = state;
    while (s.clock.phase !== 'ended') {
      s = stepGame(session, s, STEP);
      if (s.clock.phase !== 'event') continue;
      if (s.event!.eventId === id) return s;
      s = resumeEvent(s);
    }
    throw new Error(`이벤트 ${id}의 모달이 뜨지 않았다`);
  }

  /** 끝까지 진행하며 모달로 뜬 이벤트 id */
  function modalEvents(state: GameState): number[] {
    const ids: number[] = [];
    let s = state;
    while (s.clock.phase !== 'ended') {
      s = stepGame(session, s, STEP * 37);
      if (s.clock.phase === 'event') {
        ids.push(s.event!.eventId);
        s = resumeEvent(s);
      }
    }
    return ids;
  }

  function buyAll(state: GameState, ids: readonly number[]): GameState {
    return ids.reduce(
      (s, coinId) => order(s, { type: 'marketBuy', coinId, amount: 500_000 }),
      state,
    );
  }

  it('기준 시드의 이벤트: 개별·시장, 전파, 마지막 10캔들 이벤트가 모두 있다', () => {
    expect(events.some((e) => e.scope === 'market')).toBe(true);
    expect(events.some((e) => e.propagation?.delay === 0)).toBe(true);
    expect(events.some((e) => isNewsOnlyCandle(e.candle))).toBe(true);
  });

  it('보유가 없으면 시장 전체 이벤트에서만 뜬다', () => {
    const expected = events
      .filter((e) => e.scope === 'market' && !isNewsOnlyCandle(e.candle))
      .map((e) => e.id);
    expect(expected.length).toBeGreaterThan(0);
    expect(modalEvents(started())).toEqual(expected);
  });

  it('모든 코인을 보유하면 마지막 10캔들을 뺀 모든 이벤트에서 뜬다 (건너뛰지 않음)', () => {
    const all = session.world.coins.map((c) => c.id);
    const expected = events.filter((e) => !isNewsOnlyCandle(e.candle)).map((e) => e.id);
    expect(modalEvents(buyAll(started(), all))).toEqual(expected);
  });

  it('한 번에 많은 시간이 지나도 이벤트 틱에서 멈추고 남은 경과 시간은 버린다', () => {
    const first = events.find((e) => e.scope === 'market')!;
    const state = stepGame(session, started(), STEP * TICKS * 2);
    expect(state.clock).toMatchObject({ phase: 'event', tick: eventTick(first), progress: 0 });
    expect(state.event).toEqual({ eventId: first.id, fillsAtOpen: 0 });
    expect(openEventOf(session, state)).toBe(first);
    // 모달 중에는 시간이 지나도, 재생·일시정지를 눌러도 그대로
    expect(stepGame(session, state, STEP * 100)).toBe(state);
    expect(stepGame(session, { ...state, clock: play(pause(state.clock)) }, STEP)).toEqual(state);
  });

  it('일시정지 가격으로 지정가가 먼저 체결돼 보유가 없어지면 모달 없이 지나간다 (P-3 순서)', () => {
    const event = events.find(
      (e) =>
        e.scope === 'coin' &&
        !e.propagation &&
        !isNewsOnlyCandle(e.candle) &&
        e.pausePrices[e.sourceCoinId!]! > priceAt(session, e.sourceCoinId!, eventTick(e) - 1),
    )!;
    expect(event).toBeDefined();
    const coinId = event.sourceCoinId!;
    let state = stepTicks(buyAll(started(), [coinId]), eventTick(event));
    expect(state.clock.tick).toBe(eventTick(event) - 1);
    state = order(state, {
      type: 'limit',
      coinId,
      side: 'sell',
      price: event.pausePrices[coinId]!,
      quantity: state.trade.holdings[coinId]!.quantity,
    });
    expect(state.trade.orders).toHaveLength(1);
    state = stepGame(session, state, STEP);
    expect(state.clock).toMatchObject({ phase: 'playing', tick: eventTick(event) });
    expect(state.trade.fills.at(-1)).toMatchObject({
      coinId,
      side: 'sell',
      tick: eventTick(event),
      price: event.pausePrices[coinId],
    });
  });

  it('선택지: 일시정지 가격에 체결하고 원래 배속으로 재생, 미리보기와 같다', () => {
    const event = events.find((e) => e.scope === 'coin' && !isNewsOnlyCandle(e.candle))!;
    const coinId = event.sourceCoinId!;
    let state = buyAll(started(), [coinId]);
    state = { ...state, clock: { ...state.clock, speed: 3 } };
    state = untilEvent(state, event.id);
    expect(state.clock.tick).toBe(eventTick(event));
    const preview = previewChoice(session, state, 'sellAll')!;
    const chosen = chooseEvent(session, state, 'sellAll')!;
    expect(chosen.outcome).toEqual(preview);
    expect(chosen.outcome.fills).toEqual([
      expect.objectContaining({ coinId, side: 'sell', price: event.pausePrices[coinId] }),
    ]);
    expect(chosen.state.trade.holdings[coinId]!.quantity).toBe(0);
    expect(chosen.state.clock).toMatchObject({ phase: 'playing', speed: 3 });
    expect(chosen.state.event).toBeNull();
    // 모달이 아니면 선택지 없음
    expect(previewChoice(session, chosen.state, 'hold')).toBeNull();
    expect(chooseEvent(session, chosen.state, 'hold')).toBeNull();
  });

  it('영향 코인 줄: 처음 발생은 직전 세부 단계 대비 등락, 전파 대상은 반영 전(null)', () => {
    const event = events.find((e) => e.propagation && !isNewsOnlyCandle(e.candle))!;
    const coinId = event.sourceCoinId!;
    const state = untilEvent(buyAll(started(), [coinId]), event.id);
    const tick = eventTick(event);
    expect(eventImpact(session, state)).toEqual([
      {
        coinId,
        role: 'source',
        change: event.pausePrices[coinId]! / priceAt(session, coinId, tick - 1) - 1,
      },
      ...event.propagation!.targets.map((t) => ({
        coinId: t.coinId,
        role: 'target',
        change: null,
      })),
    ]);
    expect(eventImpact(session, resumeEvent(state))).toEqual([]);
  });

  it('영향 코인 줄: 시장 전체 이벤트는 "시장 전체" 줄과 보유 코인만', () => {
    const market = events.find((e) => e.scope === 'market' && !isNewsOnlyCandle(e.candle))!;
    const state = untilEvent(buyAll(started(), [4, 1]), market.id);
    const rows = eventImpact(session, state);
    expect(rows.map((r) => [r.coinId, r.role])).toEqual([
      [null, 'market'],
      [1, 'market'],
      [4, 'market'],
    ]);
    expect(rows[0]!.change).toBeNull();
    expect(rows[1]!.change).toBe(
      market.pausePrices[1]! / priceAt(session, 1, eventTick(market) - 1) - 1,
    );
  });

  it('선택지가 실패하면 모달을 유지하고 상태는 그대로', () => {
    const market = events.find((e) => e.scope === 'market' && !isNewsOnlyCandle(e.candle))!;
    const state = untilEvent(started(), market.id);
    const chosen = chooseEvent(session, state, 'sellAll')!;
    expect(chosen.outcome.reason).toBe('noTargets');
    expect(chosen.state).toBe(state);
    expect(chooseEvent(session, state, 'hold')!.state.clock.phase).toBe('playing');
  });

  it('직접 주문: 모달 안에서 일시정지 가격으로 즉시 처리, 취소도 되고, 체결 건수를 센다', () => {
    const market = events.find((e) => e.scope === 'market' && !isNewsOnlyCandle(e.candle))!;
    let state = order(started(), {
      type: 'limit',
      coinId: 2,
      side: 'buy',
      price: priceAt(session, 2, -1) * 0.01,
      quantity: 10,
    });
    state = untilEvent(state, market.id);
    expect(eventFillCount(state)).toBe(0);
    state = order(state, { type: 'marketBuy', coinId: 3, amount: 100_000 });
    expect(state.trade.fills.at(-1)).toMatchObject({
      coinId: 3,
      price: market.pausePrices[3],
      tick: eventTick(market),
    });
    state = order(state, { type: 'cancel', orderId: state.trade.orders[0]!.id });
    expect(state.trade.orders).toHaveLength(0);
    expect(eventFillCount(state)).toBe(1);
    expect(state.clock.phase).toBe('event');
    state = resumeEvent(state);
    expect(state.clock.phase).toBe('playing');
    expect(eventFillCount(state)).toBe(0);
    expect(resumeEvent(state)).toBe(state);
  });

  it('그만두기: 대기 지정가 취소·묶인 현금 반환, 그 틱의 가격(모달 중이면 일시정지 가격)으로 평가', () => {
    const market = events.find((e) => e.scope === 'market' && !isNewsOnlyCandle(e.candle))!;
    let state = buyAll(started(), [1]);
    state = order(state, {
      type: 'limit',
      coinId: 2,
      side: 'buy',
      price: priceAt(session, 2, -1) * 0.01,
      quantity: 10,
    });
    state = untilEvent(state, market.id);
    const cash = state.trade.cash + tiedCash(state.trade);
    const quit = quitGame(state);
    expect(quit.clock).toMatchObject({ phase: 'ended', tick: eventTick(market) });
    expect(quit).toMatchObject({ event: null, endReason: 'quit' });
    expect(quit.trade.orders).toHaveLength(0);
    expect(quit.trade.cash).toBe(cash);
    expect(totalAssetOf(session, quit)).toBe(
      cash + quit.trade.holdings[1]!.quantity * market.pausePrices[1]!,
    );
    expect(quitGame(quit)).toBe(quit);
    // 준비 상태에서 그만두면 시작 자금 그대로
    const ready = quitGame(createGameState(session));
    expect(ready.clock).toMatchObject({ phase: 'ended', tick: -1 });
    expect(totalAssetOf(session, ready)).toBe(MONEY.startCash);
  });
});

describe('뉴스 피드 (F-36)', () => {
  const { news, events } = session.world;

  it('준비 상태는 0개, 마지막 틱에는 전부', () => {
    expect(visibleNewsCount(session, -1)).toBe(0);
    expect(visibleNewsCount(session, TICKS - 1)).toBe(news.length);
  });

  it('이벤트 기사는 일시정지 틱에 보이고(모달이 떠도), 후속 기사는 도착 틱에 보인다', () => {
    const event = events.find((e) => e.propagation && e.propagation.delay > 0)!;
    expect(event).toBeDefined();
    const at = eventTick(event);
    const article = news.findIndex((n) => n.eventId === event.id && n.kind === 'event');
    expect(visibleNewsCount(session, at - 1)).toBe(article);
    expect(visibleNewsCount(session, at)).toBe(article + 1);
    const followUp = news.find((n) => n.eventId === event.id && n.kind === 'followUp')!;
    expect(newsTick(followUp)).toBeGreaterThan(at);
    expect(visibleNewsCount(session, newsTick(followUp))).toBeGreaterThan(news.indexOf(followUp));
    expect(visibleNewsCount(session, newsTick(followUp) - 1)).toBeLessThanOrEqual(
      news.indexOf(followUp),
    );
  });
});

describe('불변식 (fast-check, 판 전체)', () => {
  type Op =
    | { t: 'step'; ms: number }
    | { t: 'pause' }
    | { t: 'order'; action: OrderAction }
    | { t: 'choose'; choice: EventChoice }
    | { t: 'resume' }
    | { t: 'quit' };
  const coin = fc.integer({ min: 0, max: session.world.coins.length - 1 });
  const op: fc.Arbitrary<Op> = fc.oneof(
    {
      weight: 3,
      arbitrary: fc.record({
        t: fc.constant('step' as const),
        ms: fc.integer({ min: 0, max: 400_000 }),
      }),
    },
    fc.record({ t: fc.constant('pause' as const) }),
    {
      weight: 2,
      arbitrary: fc.record({
        t: fc.constant('choose' as const),
        choice: fc.constantFrom<EventChoice>('sellAll', 'sellHalf', 'hold', 'buyMore'),
      }),
    },
    fc.record({ t: fc.constant('resume' as const) }),
    { weight: 1, arbitrary: fc.constant({ t: 'quit' as const }) },
    fc.record({
      t: fc.constant('order' as const),
      action: fc.oneof(
        fc.record({
          type: fc.constant('marketBuy' as const),
          coinId: coin,
          amount: fc.integer({ min: 0, max: 3_000_000 }),
        }),
        fc.record({
          type: fc.constant('marketSell' as const),
          coinId: coin,
          quantity: fc.double({ min: 0, max: 1e6, noNaN: true }),
        }),
        fc.record({
          type: fc.constant('limit' as const),
          coinId: coin,
          side: fc.constantFrom('buy' as const, 'sell' as const),
          // 아래에서 현재가 × 배율로 바꾼다
          price: fc.double({ min: 0.8, max: 1.2, noNaN: true }),
          quantity: fc.integer({ min: 0, max: 3_000_000 }),
        }),
        fc.record({ type: fc.constant('cancel' as const), orderId: fc.nat({ max: 40 }) }),
      ),
    }),
  );

  /** 지정가 배율·금액을 그 틱의 가격과 수량으로 */
  function concrete(state: GameState, action: OrderAction): OrderAction {
    if (action.type !== 'limit') return action;
    const price = priceAt(session, action.coinId, state.clock.tick) * action.price;
    return { ...action, price, quantity: action.quantity / price };
  }

  it('현금 ≥ 0·정수, 돈은 체결로만 움직이고, 지정가 체결 가격은 그 틱의 세부 단계 가격, 끝나면 대기 주문 없음', () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 40 }), (ops) => {
        let state = createGameState(session);
        for (const o of ops) {
          if (o.t === 'step')
            state = stepGame(session, { ...state, clock: play(state.clock) }, o.ms);
          else if (o.t === 'pause') state = { ...state, clock: pause(state.clock) };
          else if (o.t === 'choose') state = chooseEvent(session, state, o.choice)?.state ?? state;
          else if (o.t === 'resume') state = resumeEvent(state);
          else if (o.t === 'quit') state = quitGame(state);
          else state = applyOrder(session, state, concrete(state, o.action)).state;
          // 모달 중이면 그 이벤트의 일시정지 틱에 멈춰 있다
          if (state.clock.phase === 'event') {
            expect(eventTick(openEventOf(session, state)!)).toBe(state.clock.tick);
          } else expect(state.event).toBeNull();
          if (state.clock.phase === 'ended') expect(state.endReason).not.toBeNull();
        }
        const { trade } = state;
        expect(Number.isInteger(trade.cash) && trade.cash >= 0).toBe(true);
        let flow = 0;
        for (const fill of trade.fills) {
          flow += fill.side === 'buy' ? -(fill.amount + fill.fee) : fill.amount - fill.fee;
          // 지정가·시장가·선택지 모두 그 틱의 세부 단계 가격 (모달 중이면 일시정지 가격)
          if (fill.tick >= 0) expect(fill.price).toBe(priceAt(session, fill.coinId, fill.tick));
        }
        expect(trade.cash + tiedCash(trade)).toBe(MONEY.startCash + flow);
        expect(trade.holdings.every((h) => h.quantity >= 0)).toBe(true);
        expect(
          trade.fills.every((f) => Number.isInteger(f.amount) && Number.isInteger(f.fee)),
        ).toBe(true);
        expect(trade.orders.every((x) => Number.isInteger(x.reserved))).toBe(true);
        if (state.clock.phase === 'ended') expect(trade.orders).toHaveLength(0);
      }),
      { numRuns: 100 },
    );
  });
});

describe('화면용 (S-04, D-103)', () => {
  it('진행: 준비 상태 0/600, 틱 0~9는 1번째 캔들, 마지막 틱은 600', () => {
    expect(candleProgress(-1)).toEqual({ current: 0, total: 600 });
    expect(candleProgress(0).current).toBe(1);
    expect(candleProgress(9).current).toBe(1);
    expect(candleProgress(10).current).toBe(2);
    expect(candleProgress(TICKS - 1).current).toBe(600);
  });

  it('마지막으로 끝난 캔들과 방향 (종가 vs 시가)', () => {
    const candles = session.world.candles[0]!;
    expect(lastClosedCandle(session, 0, 8)).toBeNull();
    const first = lastClosedCandle(session, 0, 9)!;
    expect(first.index).toBe(CANDLES.history);
    const c = candles[CANDLES.history]!;
    expect(first.direction).toBe(c.close > c.open ? 'up' : c.close < c.open ? 'down' : 'flat');
    expect(lastClosedCandle(session, 0, 15)!.index).toBe(CANDLES.history);
    expect(lastClosedCandle(session, 0, 19)!.index).toBe(CANDLES.history + 1);
  });

  it('주문 미리보기: 상태를 바꾸지 않고 금액·수수료와 거부 이유', () => {
    const state = createGameState(session);
    const ok = previewOrder(session, state, { type: 'marketBuy', coinId: 0, amount: 1_000_000 });
    expect(ok.ok).toBe(true);
    expect(ok.amount).toBeLessThanOrEqual(1_000_000);
    expect(ok.fee).toBe(feeOf(ok.amount));
    expect(state.trade.cash).toBe(MONEY.startCash);
    const tooMuch = previewOrder(session, state, {
      type: 'marketBuy',
      coinId: 0,
      amount: 20_000_000,
    });
    expect(tooMuch).toMatchObject({ ok: false, reason: 'insufficientCash' });
    expect(tooMuch.reasonValue).toBe(
      ratioValue(state, { coinId: 0, side: 'buy', type: 'market', price: 0 }, 1),
    );
    expect(tooMuch.amount).toBeGreaterThan(MONEY.startCash);
    const small = previewOrder(session, state, { type: 'marketBuy', coinId: 0, amount: 100 });
    expect(small).toMatchObject({ ok: false, reason: 'belowMinimum', reasonValue: 5_000 });
    const empty = previewOrder(session, state, { type: 'marketSell', coinId: 0, quantity: 0 });
    expect(empty).toMatchObject({ ok: false, reason: 'invalidInput', amount: 0, fee: 0 });
    const price = priceAt(session, 0, -1) * 0.9;
    const limit = previewOrder(session, state, {
      type: 'limit',
      coinId: 0,
      side: 'buy',
      price,
      quantity: 1_000_000 / price,
    });
    expect(limit.ok).toBe(true);
    expect(limit.amount).toBeGreaterThan(999_000);
    expect(limit.instantPrice).toBeNull();
  });

  it('지금 가격보다 불리한 지정가는 바로 체결 가격과 실제 체결 금액을 미리 보인다 (D-106)', () => {
    let state = createGameState(session);
    const current = priceAt(session, 0, -1);
    const quantity = 1_000_000 / current;
    const buy = previewOrder(session, state, {
      type: 'limit',
      coinId: 0,
      side: 'buy',
      price: current * 1.05,
      quantity,
    });
    expect(buy.instantPrice).toBe(current);
    // 지정가가 아니라 지금 가격으로 체결된 금액
    expect(buy.amount).toBeLessThanOrEqual(1_000_000 + 1);
    expect(buy.fee).toBe(feeOf(buy.amount));
    // 시장가는 해당 없음
    expect(
      previewOrder(session, state, { type: 'marketBuy', coinId: 0, amount: 1_000_000 })
        .instantPrice,
    ).toBeNull();
    state = order(state, { type: 'marketBuy', coinId: 0, amount: 1_000_000 });
    const held = state.trade.holdings[0]!.quantity;
    const sell = previewOrder(session, state, {
      type: 'limit',
      coinId: 0,
      side: 'sell',
      price: current * 0.95,
      quantity: held,
    });
    expect(sell.instantPrice).toBe(current);
  });

  it('비율 버튼과 주문 가능', () => {
    let state = createGameState(session);
    expect(orderCapacity(state, 0, 'buy')).toBe(MONEY.startCash);
    const all = ratioValue(state, { coinId: 0, side: 'buy', type: 'market', price: 0 }, 1);
    expect(all + feeOf(all)).toBeLessThanOrEqual(MONEY.startCash);
    expect(ratioValue(state, { coinId: 0, side: 'buy', type: 'market', price: 0 }, 0.25)).toBe(
      floorWon(all * 0.25),
    );
    state = order(state, { type: 'marketBuy', coinId: 1, amount: 1_000_000 });
    const held = state.trade.holdings[1]!.quantity;
    expect(orderCapacity(state, 1, 'sell')).toBe(held);
    expect(ratioValue(state, { coinId: 1, side: 'sell', type: 'market', price: 0 }, 1)).toBe(held);
    const half = ratioValue(state, { coinId: 1, side: 'sell', type: 'limit', price: 1 }, 0.5);
    expect(half).toBeLessThanOrEqual(held / 2);
    const p = priceAt(session, 2, -1);
    const q = ratioValue(state, { coinId: 2, side: 'buy', type: 'limit', price: p }, 1);
    expect(
      applyOrder(session, state, { type: 'limit', coinId: 2, side: 'buy', price: p, quantity: q })
        .result.ok,
    ).toBe(true);
  });

  it('보유 한 줄: 평균가·평가금액·손익, 보유하지 않으면 null', () => {
    let state = createGameState(session);
    expect(holdingSummary(session, state, 3)).toBeNull();
    state = order(state, { type: 'marketBuy', coinId: 3, amount: 1_000_000 });
    const row = holdingSummary(session, state, 3)!;
    const price = priceAt(session, 3, -1);
    // 체결 금액을 올림하므로 평균가는 현재가보다 아주 조금 높을 수 있다
    expect(row.average / price).toBeCloseTo(1, 6);
    expect(row.average).toBeGreaterThanOrEqual(price);
    expect(row.value).toBeCloseTo(row.quantity * price, 6);
    expect(row.pnl).toBeCloseTo(row.value - state.trade.holdings[3]!.cost, 6);
  });
});
