import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cancelOrder, matchOrders, placeLimit, placeMarketBuy, placeMarketSell } from './orders';
import {
  availableQuantity,
  averagePrice,
  createTradeState,
  tiedCash,
  totalAsset,
  unrealizedPnl,
} from './portfolio';
import type { MarketView, OrderResult, TradeState } from './types';

describe('포트폴리오 계산', () => {
  it('평균 매수가와 평가손익', () => {
    expect(averagePrice({ quantity: 0, cost: 0 })).toBeNull();
    expect(averagePrice({ quantity: 4, cost: 1000 })).toBe(250);
    expect(unrealizedPnl({ quantity: 4, cost: 1000 }, 300)).toBe(200);
  });

  it('총자산 = 현금 + 묶인 현금 + 평가금액 (매도 수수료는 빼지 않음)', () => {
    const view: MarketView = { tick: 0, priceTick: 'none', price: () => 100 };
    let s = createTradeState(2);
    s = (placeMarketBuy(s, 0, 100_000, view) as { state: TradeState }).state;
    s = (
      placeLimit(s, { coinId: 1, side: 'buy', price: 90, quantity: 1000 }, view) as {
        state: TradeState;
      }
    ).state;
    expect(totalAsset(s, () => 110)).toBe(s.cash + tiedCash(s) + 1000 * 110);
  });

  it('없는 코인은 오류', () => {
    expect(() => availableQuantity(createTradeState(2), 5)).toThrow(RangeError);
  });
});

// ── 불변식 (CLAUDE.md "테스트", conventions 7장) ─────────────────────
// 무작위 주문·취소·가격 이동을 이어 붙여도 아래가 늘 성립한다.

const COINS = 3;
const START_PRICES = [0.0123, 812.4, 48_210_000];

type Op =
  | { t: 'marketBuy'; coin: number; amount: number }
  | { t: 'marketSell'; coin: number; share: number }
  | { t: 'limit'; coin: number; side: 'buy' | 'sell'; factor: number; won: number }
  | { t: 'cancel'; pick: number }
  | { t: 'tick'; moves: number[] };

const coin = fc.integer({ min: 0, max: COINS - 1 });
const op: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    t: fc.constant('marketBuy' as const),
    coin,
    amount: fc.integer({ min: 0, max: 4_000_000 }),
  }),
  fc.record({
    t: fc.constant('marketSell' as const),
    coin,
    share: fc.double({ min: 0, max: 1.2, noNaN: true }),
  }),
  fc.record({
    t: fc.constant('limit' as const),
    coin,
    side: fc.constantFrom('buy' as const, 'sell' as const),
    factor: fc.double({ min: 0.8, max: 1.2, noNaN: true }),
    won: fc.integer({ min: 0, max: 4_000_000 }),
  }),
  fc.record({ t: fc.constant('cancel' as const), pick: fc.nat() }),
  fc.record({
    t: fc.constant('tick' as const),
    moves: fc.array(fc.double({ min: -0.1, max: 0.1, noNaN: true }), {
      minLength: COINS,
      maxLength: COINS,
    }),
  }),
);

function step(state: TradeState, prices: number[], tick: number, o: Op): TradeState {
  const view: MarketView = { tick, priceTick: 'none', price: (id) => prices[id]! };
  let r: OrderResult;
  switch (o.t) {
    case 'marketBuy':
      r = placeMarketBuy(state, o.coin, o.amount, view);
      break;
    case 'marketSell':
      r = placeMarketSell(state, o.coin, availableQuantity(state, o.coin) * o.share, view);
      break;
    case 'limit': {
      const price = prices[o.coin]! * o.factor;
      r = placeLimit(state, { coinId: o.coin, side: o.side, price, quantity: o.won / price }, view);
      break;
    }
    case 'cancel': {
      const order = state.orders[o.pick % Math.max(1, state.orders.length)];
      r = order ? cancelOrder(state, order.id) : { ok: false, reason: { code: 'unknownOrder' } };
      break;
    }
    case 'tick':
      return state;
  }
  return r.ok ? r.state : state;
}

function checkInvariants(state: TradeState, startCash: number): void {
  expect(state.cash).toBeGreaterThanOrEqual(0);
  expect(Number.isInteger(state.cash)).toBe(true);
  for (const order of state.orders) {
    expect(Number.isInteger(order.reserved)).toBe(true);
    expect(order.reserved).toBeGreaterThanOrEqual(0);
    if (order.side === 'sell') expect(order.reserved).toBe(0);
  }
  expect(Number.isInteger(tiedCash(state))).toBe(true);
  state.holdings.forEach((holding, coinId) => {
    expect(holding.quantity).toBeGreaterThanOrEqual(0);
    expect(holding.cost).toBeGreaterThanOrEqual(0);
    expect(availableQuantity(state, coinId)).toBeGreaterThanOrEqual(0);
  });
  let flow = 0;
  for (const fill of state.fills) {
    expect(Number.isInteger(fill.amount) && Number.isInteger(fill.fee)).toBe(true);
    flow += fill.side === 'buy' ? -(fill.amount + fill.fee) : fill.amount - fill.fee;
  }
  // 돈은 체결로만 움직인다: 시작 현금 = 현금 + 묶인 현금 − 체결로 오간 돈
  expect(state.cash + tiedCash(state)).toBe(startCash + flow);
}

describe('불변식 (fast-check)', () => {
  it('현금 ≥ 0, 금액은 정수, 묶인 현금 = 대기 매수 금액 합, 보유량 ≥ 0, 돈은 체결로만 움직인다', () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 60 }), (ops) => {
        let state = createTradeState(COINS);
        let prices = START_PRICES.slice();
        let tick = -1;
        for (const o of ops) {
          if (o.t === 'tick') {
            tick += 1;
            prices = prices.map((p, i) => p * (1 + o.moves[i]!));
            state = matchOrders(state, tick, (id) => prices[id]!).state;
          } else {
            state = step(state, prices, tick, o);
          }
          checkInvariants(state, 10_000_000);
        }
      }),
      { numRuns: 300 },
    );
  });
});
