import { describe, expect, it } from 'vitest';
import { EVENT_CHOICE, EVENT_MODAL } from '@/config/events';
import { MONEY } from '@/config/game';
import { CANDLES, SUBSTEPS } from '@/config/world';
import type { GameEvent, PropagationTarget } from '@/engine/types';
import {
  buyMoreTotal,
  choiceTargets,
  eventTick,
  isNewsOnlyCandle,
  needsModal,
  runChoice,
} from './events';
import { feeOf, floorQuantity, floorWon, maxBuyAmount } from './money';
import { maxMarketBuyAmount, placeLimit, placeMarketBuy, placeMarketSell } from './orders';
import { availableQuantity, createTradeState } from './portfolio';
import type { MarketView, TradeState } from './types';

const COINS = 10;
const TICK = 500;
/** 코인 id마다 다른 가격 (일시정지 가격 대신) */
const PRICES = [1000, 2000, 50, 12_345, 7, 300, 80_000, 4, 1_500, 999];
const market: MarketView = { tick: TICK, priceTick: 'none', price: (id) => PRICES[id]! };

function target(coinId: number, over: Partial<PropagationTarget> = {}): PropagationTarget {
  return { coinId, result: 'same', shock: -0.05, candle: 150, substep: 5, dropped: false, ...over };
}

function coinEvent(over: Partial<GameEvent> = {}): GameEvent {
  return {
    id: 0,
    candle: 150,
    substep: 4,
    scope: 'coin',
    type: 'hack',
    direction: 'down',
    sourceCoinId: 0,
    shock: -0.1,
    marketShocks: null,
    propagation: { delay: 0, strength: 0.5, targets: [target(1), target(2), target(3)] },
    ...over,
  };
}

const marketEvent: GameEvent = coinEvent({
  scope: 'market',
  type: 'regulation',
  sourceCoinId: null,
  marketShocks: Array.from({ length: COINS }, () => -0.05),
  propagation: null,
});

/** 코인마다 금액만큼 시장가로 산 상태 */
function holding(amounts: Record<number, number>, cash: number = MONEY.startCash): TradeState {
  let state = createTradeState(COINS, cash);
  for (const [id, amount] of Object.entries(amounts)) {
    const result = placeMarketBuy(state, Number(id), amount, market);
    if (!result.ok) throw new Error(JSON.stringify(result.reason));
    state = result.state;
  }
  return state;
}

describe('eventTick, isNewsOnlyCandle', () => {
  it('일시정지 틱 = (칸 − 과거 구간) × 세부 단계 수 + 세부 단계 − 1', () => {
    expect(eventTick({ candle: CANDLES.history, substep: 1 })).toBe(0);
    expect(eventTick({ candle: 150, substep: 4 })).toBe(50 * SUBSTEPS + 3);
  });

  it('마지막 10캔들(칸 690~699)만 뉴스로만 알린다', () => {
    const first = CANDLES.history + CANDLES.game - EVENT_MODAL.newsOnlyLastCandles;
    expect(isNewsOnlyCandle(first - 1)).toBe(false);
    expect(isNewsOnlyCandle(first)).toBe(true);
    expect(isNewsOnlyCandle(CANDLES.history + CANDLES.game - 1)).toBe(true);
  });
});

describe('needsModal (P-4, D-108)', () => {
  it('시장 전체 이벤트는 보유가 없어도 띄운다', () => {
    expect(needsModal(marketEvent, createTradeState(COINS))).toBe(true);
  });

  it('개별 이벤트는 처음 발생 코인이나 전파 대상(결과·시점·버려짐과 관계없이)을 보유할 때', () => {
    const none = createTradeState(COINS);
    expect(needsModal(coinEvent(), none)).toBe(false);
    expect(needsModal(coinEvent(), holding({ 0: 100_000 }))).toBe(true);
    expect(needsModal(coinEvent(), holding({ 9: 100_000 }))).toBe(false);
    const late = coinEvent({
      propagation: {
        delay: 3,
        strength: 0.5,
        targets: [target(4, { result: 'none', shock: 0, candle: 153, dropped: true })],
      },
    });
    expect(needsModal(late, holding({ 4: 100_000 }))).toBe(true);
  });

  it('대기 중인 지정가 매도로 묶인 수량도 보유다', () => {
    let state = holding({ 1: 100_000 });
    const result = placeLimit(
      state,
      { coinId: 1, side: 'sell', price: PRICES[1]! * 2, quantity: state.holdings[1]!.quantity },
      market,
    );
    if (!result.ok) throw new Error('지정가 거부');
    state = result.state;
    expect(availableQuantity(state, 1)).toBe(0);
    expect(needsModal(coinEvent(), state)).toBe(true);
  });

  it('마지막 10캔들 안이면 보유해도 띄우지 않는다', () => {
    const candle = CANDLES.history + CANDLES.game - EVENT_MODAL.newsOnlyLastCandles;
    expect(needsModal(coinEvent({ candle }), holding({ 0: 100_000 }))).toBe(false);
    expect(needsModal({ ...marketEvent, candle }, createTradeState(COINS))).toBe(false);
  });
});

describe('choiceTargets (D-108 ①)', () => {
  it('처음 발생 코인을 보유하면 그 코인만 (전파 대상을 함께 보유해도)', () => {
    expect(choiceTargets(coinEvent(), holding({ 0: 100_000, 1: 100_000 }))).toEqual([0]);
  });

  it('처음 발생 코인이 없으면 보유한 전파 대상 모두 (대상 순서)', () => {
    expect(choiceTargets(coinEvent(), holding({ 3: 100_000, 1: 100_000, 9: 100_000 }))).toEqual([
      1, 3,
    ]);
  });

  it('시장 전체 이벤트는 보유 코인 모두, 없으면 빈 목록', () => {
    expect(choiceTargets(marketEvent, holding({ 5: 100_000, 2: 100_000 }))).toEqual([2, 5]);
    expect(choiceTargets(marketEvent, createTradeState(COINS))).toEqual([]);
  });
});

describe('runChoice: 매도', () => {
  it('전량 매도: 대상의 주문 가능 수량 전부를 일시정지 가격에', () => {
    const before = holding({ 0: 1_000_000, 1: 1_000_000 });
    const out = runChoice(coinEvent(), before, 'sellAll', market);
    expect(out.ok).toBe(true);
    expect(out.fills).toHaveLength(1);
    expect(out.fills[0]).toMatchObject({
      coinId: 0,
      side: 'sell',
      price: PRICES[0],
      quantity: before.holdings[0]!.quantity,
      tick: TICK,
    });
    expect(out.state.holdings[0]!.quantity).toBe(0);
    expect(out.state.holdings[1]).toEqual(before.holdings[1]);
  });

  it('절반 매도: 대상마다 주문 가능 수량 × 50% (8자리 내림)', () => {
    const before = holding({ 2: 1_000_003, 3: 777_777 });
    const out = runChoice(marketEvent, before, 'sellHalf', market);
    expect(out.fills.map((f) => [f.coinId, f.quantity])).toEqual([
      [2, floorQuantity(before.holdings[2]!.quantity * 0.5)],
      [3, floorQuantity(before.holdings[3]!.quantity * 0.5)],
    ]);
  });

  it('최소 주문 금액 미만이 되는 코인은 빼고 나머지만 판다', () => {
    const before = holding({ 1: 6_000, 2: 1_000_000 });
    const out = runChoice(marketEvent, before, 'sellHalf', market);
    expect(out.ok).toBe(true);
    expect(out.fills.map((f) => f.coinId)).toEqual([2]);
    expect(out.state.holdings[1]).toEqual(before.holdings[1]);
  });

  it('모두 빠지면 실패하고 상태는 그대로 (최소 금액 미만, 묶인 수량)', () => {
    const small = holding({ 1: 6_000 });
    expect(runChoice(marketEvent, small, 'sellHalf', market)).toEqual({
      ok: false,
      reason: 'belowMinimum',
      fills: [],
      state: small,
    });
    const placed = placeLimit(
      small,
      { coinId: 1, side: 'sell', price: PRICES[1]! * 2, quantity: small.holdings[1]!.quantity },
      market,
    );
    if (!placed.ok) throw new Error('지정가 거부');
    expect(runChoice(marketEvent, placed.state, 'sellAll', market).reason).toBe('belowMinimum');
  });

  it('보유 코인이 없는 시장 전체 이벤트는 매도·추가 매수 실패 (noTargets)', () => {
    const empty = createTradeState(COINS);
    for (const choice of ['sellAll', 'sellHalf', 'buyMore'] as const) {
      expect(runChoice(marketEvent, empty, choice, market)).toMatchObject({
        ok: false,
        reason: 'noTargets',
        state: empty,
      });
    }
  });
});

describe('runChoice: 추가 매수, 그대로 보유', () => {
  it('전체 금액 = 수수료를 낼 수 있는 최대 주문 금액 × 30% (원 내림)', () => {
    const state = holding({ 0: 1_000_000 });
    expect(buyMoreTotal(state)).toBe(
      floorWon(maxBuyAmount(state.cash) * EVENT_CHOICE.buyCashRatio),
    );
  });

  it('대상 수로 똑같이 나눠 (원 내림) 대상마다 시장가로 산다', () => {
    const before = holding({ 1: 1_000_000, 2: 1_000_000, 3: 1_000_000 });
    const each = floorWon(buyMoreTotal(before) / 3);
    const out = runChoice(coinEvent(), before, 'buyMore', market);
    expect(out.ok).toBe(true);
    expect(out.fills.map((f) => f.coinId)).toEqual([1, 2, 3]);
    for (const fill of out.fills) {
      expect(fill.price).toBe(PRICES[fill.coinId]);
      expect(fill.amount).toBeLessThanOrEqual(each);
      expect(fill.quantity).toBe(floorQuantity(each / PRICES[fill.coinId]!));
    }
    const spent = out.fills.reduce((s, f) => s + f.amount + f.fee, 0);
    expect(out.state.cash).toBe(before.cash - spent);
    expect(out.state.cash).toBeGreaterThanOrEqual(0);
  });

  it('나눈 금액이 최소 주문 금액 미만이면 실패하고 하나도 사지 않는다', () => {
    // 쓸 수 있는 현금 약 3만 원 → 30% 약 9천 원 → 2개로 나누면 5천 원 미만
    const cash = 30_000;
    const before = holding({ 1: 6_000, 2: 6_000 }, cash + 2 * (6_000 + feeOf(6_000)));
    expect(floorWon(buyMoreTotal(before) / 2)).toBeLessThan(MONEY.minOrder);
    expect(runChoice(coinEvent(), before, 'buyMore', market)).toEqual({
      ok: false,
      reason: 'belowMinimum',
      fills: [],
      state: before,
    });
  });

  it('그대로 보유는 보유가 없어도 성공하고 아무것도 바꾸지 않는다', () => {
    const empty = createTradeState(COINS);
    expect(runChoice(marketEvent, empty, 'hold', market)).toEqual({
      ok: true,
      reason: null,
      fills: [],
      state: empty,
    });
  });
});

describe('큰 수량 (싼 코인에 전액, 7.7)', () => {
  it('보유가 100만 개를 넘어도 [전량 매도]가 보유 전부를 판다', () => {
    const cheap: MarketView = { tick: TICK, priceTick: 'none', price: () => 1.617 };
    const bought = placeMarketBuy(createTradeState(COINS), 7, 9_990_000, cheap);
    if (!bought.ok) throw new Error(JSON.stringify(bought.reason));
    const held = availableQuantity(bought.state, 7);
    expect(held).toBeGreaterThan(6_000_000);
    const outcome = runChoice(marketEvent, bought.state, 'sellAll', cheap);
    expect(outcome.ok).toBe(true);
    expect(outcome.fills[0]!.quantity).toBe(held);
    expect(outcome.state.holdings[7]!.quantity).toBe(0);
  });

  it('싼 코인에 현금 전부 매수(100%)와 전량 매도가 거부되지 않는다', () => {
    // 고치기 전: 0.05~15원 2만 개 가격에서 매수 24번, 전량 매도 5,384번 거부
    for (const price of [0.0512, 0.4173, 1.617, 3.333, 9.075, 14.99]) {
      const at: MarketView = { tick: TICK, priceTick: 'none', price: () => price };
      const start = createTradeState(COINS);
      const bought = placeMarketBuy(start, 7, maxMarketBuyAmount(start), at);
      expect(bought.ok).toBe(true);
      if (!bought.ok) continue;
      const all = floorQuantity(availableQuantity(bought.state, 7) * 1);
      const sold = placeMarketSell(bought.state, 7, all, at);
      expect(sold.ok).toBe(true);
    }
  });
});
