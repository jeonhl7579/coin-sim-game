import { describe, expect, it } from 'vitest';
import {
  cancelOrder,
  matchOrders,
  maxLimitBuyQuantity,
  maxMarketBuyAmount,
  placeLimit,
  placeMarketBuy,
  placeMarketSell,
  settleOrders,
} from './orders';
import { availableQuantity, averagePrice, createTradeState, tiedCash } from './portfolio';
import type { MarketView, OrderResult, TradeState } from './types';

function market(prices: number[], tick = 0, priceTick: 'none' | 'tick' = 'none'): MarketView {
  return { tick, priceTick, price: (id) => prices[id]! };
}

function ok(result: OrderResult): TradeState {
  if (!result.ok) throw new Error(`거부됨: ${JSON.stringify(result.reason)}`);
  return result.state;
}

const PRICES = [50_000, 3, 48_210_000];

describe('시장가 매수 (금액 입력, D-98 ②)', () => {
  it('수량 = 금액 ÷ 현재가, 금액과 수수료를 현금에서 뺀다', () => {
    const r = placeMarketBuy(createTradeState(3), 0, 1_000_000, market(PRICES));
    expect(r.ok && r.fill).toMatchObject({
      price: 50_000,
      quantity: 20,
      amount: 1_000_000,
      fee: 500,
    });
    expect(ok(r).cash).toBe(10_000_000 - 1_000_500);
    expect(ok(r).holdings[0]).toEqual({ quantity: 20, cost: 1_000_000 });
  });

  it('수량은 8자리 아래를 내리고 체결 금액은 올린다', () => {
    const r = placeMarketBuy(createTradeState(3), 1, 10_000, market(PRICES));
    // 10,000 ÷ 3 = 3333.33333333 → 체결 금액 9999.99999999 → 10,000
    expect(r.ok && r.fill).toMatchObject({ quantity: 3333.33333333, amount: 10_000, fee: 5 });
  });

  it('최소 주문 금액 5,000원보다 작으면 거부', () => {
    const r = placeMarketBuy(createTradeState(3), 0, 4_999, market(PRICES));
    expect(r).toEqual({ ok: false, reason: { code: 'belowMinimum', min: 5_000 } });
  });

  it('현금이 부족하면 넣을 수 있는 최대 금액과 함께 거부', () => {
    const state = createTradeState(3);
    const r = placeMarketBuy(state, 0, 10_000_000, market(PRICES));
    expect(r).toEqual({ ok: false, reason: { code: 'insufficientCash', max: 9_995_002 } });
    expect(maxMarketBuyAmount(state)).toBe(9_995_002);
    expect(placeMarketBuy(state, 0, 9_995_002, market(PRICES)).ok).toBe(true);
  });

  it('정수가 아니거나 0 이하면 거부', () => {
    for (const amount of [0, -5000, 5000.5, Number.NaN]) {
      expect(placeMarketBuy(createTradeState(3), 0, amount, market(PRICES))).toEqual({
        ok: false,
        reason: { code: 'invalidInput' },
      });
    }
  });
});

describe('시장가 매도', () => {
  const bought = ok(placeMarketBuy(createTradeState(3), 0, 1_000_000, market(PRICES)));

  it('받는 금액은 내리고 수수료를 뺀다', () => {
    const r = placeMarketSell(bought, 0, 20, market([50_000.7, 3, 1]));
    // 20 × 50,000.7 = 1,000,014 → 수수료 501
    expect(r.ok && r.fill).toMatchObject({ amount: 1_000_014, fee: 501 });
    expect(ok(r).cash).toBe(bought.cash + 1_000_014 - 501);
    expect(ok(r).holdings[0]).toEqual({ quantity: 0, cost: 0 });
  });

  it('일부 매도하면 평균 매수가는 그대로', () => {
    const r = ok(placeMarketSell(bought, 0, 5, market([60_000, 3, 1])));
    expect(r.holdings[0]!.quantity).toBe(15);
    expect(averagePrice(r.holdings[0]!)).toBe(50_000);
  });

  it('보유량보다 많으면 주문 가능 수량과 함께 거부', () => {
    expect(placeMarketSell(bought, 0, 20.00000001, market(PRICES))).toEqual({
      ok: false,
      reason: { code: 'insufficientQuantity', max: 20 },
    });
  });

  it('최소 주문 금액보다 작으면 거부', () => {
    expect(placeMarketSell(bought, 0, 0.09, market(PRICES))).toEqual({
      ok: false,
      reason: { code: 'belowMinimum', min: 5_000 },
    });
  });
});

describe('지정가 매수 (D-18, D-21)', () => {
  const placed = ok(
    placeLimit(
      createTradeState(3),
      { coinId: 0, side: 'buy', price: 95, quantity: 1000 },
      market([100, 3, 1], 10),
    ),
  );

  it('주문 금액 + 수수료를 묶는다', () => {
    expect(placed.orders).toEqual([
      {
        id: 0,
        coinId: 0,
        side: 'buy',
        price: 95,
        quantity: 1000,
        reserved: 95_048,
        placedTick: 10,
      },
    ]);
    expect(placed.cash).toBe(10_000_000 - 95_048);
    expect(tiedCash(placed)).toBe(95_048);
  });

  it('취소하면 묶인 현금을 돌려준다', () => {
    const r = ok(cancelOrder(placed, 0));
    expect(r.cash).toBe(10_000_000);
    expect(r.orders).toEqual([]);
    expect(cancelOrder(r, 0)).toEqual({ ok: false, reason: { code: 'unknownOrder' } });
  });

  it('주문을 넣은 틱과 그 전 틱으로는 판정하지 않는다', () => {
    expect(matchOrders(placed, 10, () => 90).fills).toEqual([]);
    expect(matchOrders(placed, 9, () => 90).fills).toEqual([]);
  });

  it('가격이 지정가보다 높으면 체결하지 않는다', () => {
    expect(matchOrders(placed, 11, () => 95.01).fills).toEqual([]);
  });

  it('지정가를 건너뛰면 건너뛴 가격에 체결하고 남은 묶인 현금을 돌려준다', () => {
    const { state, fills } = matchOrders(placed, 11, () => 90);
    expect(fills).toEqual([
      {
        orderId: 0,
        coinId: 0,
        side: 'buy',
        price: 90,
        quantity: 1000,
        amount: 90_000,
        fee: 45,
        tick: 11,
      },
    ]);
    expect(state.cash).toBe(10_000_000 - 90_045);
    expect(state.orders).toEqual([]);
    expect(state.holdings[0]).toEqual({ quantity: 1000, cost: 90_000 });
  });

  it('지정가와 같은 가격이면 체결한다', () => {
    expect(matchOrders(placed, 11, () => 95).fills).toHaveLength(1);
  });

  it('현금이 부족하면 넣을 수 있는 최대 수량과 함께 거부', () => {
    const state = createTradeState(3);
    const r = placeLimit(
      state,
      { coinId: 0, side: 'buy', price: 95, quantity: 200_000 },
      market([100, 3, 1]),
    );
    const max = maxLimitBuyQuantity(state, 95);
    expect(r).toEqual({ ok: false, reason: { code: 'insufficientCash', max } });
    expect(
      placeLimit(state, { coinId: 0, side: 'buy', price: 95, quantity: max }, market([100, 3, 1]))
        .ok,
    ).toBe(true);
    expect(
      placeLimit(
        state,
        { coinId: 0, side: 'buy', price: 95, quantity: max + 1e-8 },
        market([100, 3, 1]),
      ).ok,
    ).toBe(false);
  });

  it('최소 주문 금액은 지정가 × 수량으로 본다', () => {
    const r = placeLimit(
      createTradeState(3),
      { coinId: 0, side: 'buy', price: 95, quantity: 52 },
      market([100, 3, 1]),
    );
    expect(r).toEqual({ ok: false, reason: { code: 'belowMinimum', min: 5_000 } });
  });
});

describe('현재가보다 불리한 지정가는 현재가로 즉시 체결 (D-98 ①)', () => {
  it('매수 지정가 ≥ 현재가', () => {
    const r = placeLimit(
      createTradeState(3),
      { coinId: 0, side: 'buy', price: 110, quantity: 1000 },
      market([100, 3, 1], -1),
    );
    expect(r.ok && r.fill).toEqual({
      orderId: 0,
      coinId: 0,
      side: 'buy',
      price: 100,
      quantity: 1000,
      amount: 100_000,
      fee: 50,
      tick: -1,
    });
    expect(ok(r).cash).toBe(10_000_000 - 100_050);
    expect(ok(r).orders).toEqual([]);
    expect(ok(r).nextOrderId).toBe(1);
  });

  it('매수는 묶을 현금(지정가 기준)으로 검사한다', () => {
    const state = createTradeState(3, 110_000);
    // 지정가 기준 110,055 > 110,000 이라 거부 (현재가로는 100,050이지만)
    const r = placeLimit(
      state,
      { coinId: 0, side: 'buy', price: 110, quantity: 1000 },
      market([100, 3, 1]),
    );
    expect(r.ok).toBe(false);
  });

  it('매도 지정가 ≤ 현재가', () => {
    const held = ok(placeMarketBuy(createTradeState(3), 0, 100_000, market([100, 3, 1])));
    const r = placeLimit(
      held,
      { coinId: 0, side: 'sell', price: 90, quantity: 1000 },
      market([105, 3, 1], 3),
    );
    expect(r.ok && r.fill).toMatchObject({
      side: 'sell',
      price: 105,
      amount: 105_000,
      fee: 53,
      tick: 3,
    });
  });
});

describe('지정가 매도', () => {
  const held = ok(placeMarketBuy(createTradeState(3), 0, 100_000, market([100, 3, 1])));
  const placed = ok(
    placeLimit(
      held,
      { coinId: 0, side: 'sell', price: 120, quantity: 600 },
      market([100, 3, 1], 5),
    ),
  );

  it('현금은 묶지 않고 주문 가능 수량을 줄인다', () => {
    expect(placed.orders[0]!.reserved).toBe(0);
    expect(placed.cash).toBe(held.cash);
    expect(availableQuantity(placed, 0)).toBe(400);
    expect(placeMarketSell(placed, 0, 401, market([100, 3, 1]))).toEqual({
      ok: false,
      reason: { code: 'insufficientQuantity', max: 400 },
    });
  });

  it('가격 ≥ 지정가면 그 가격에 체결', () => {
    const { state, fills } = matchOrders(placed, 6, () => 125);
    expect(fills[0]).toMatchObject({ side: 'sell', price: 125, amount: 75_000, fee: 38 });
    expect(state.holdings[0]!.quantity).toBe(400);
  });
});

describe('호가 모드의 지정가 (D-98 ④)', () => {
  it('호가 단위 배수가 아니면 거부', () => {
    const r = placeLimit(
      createTradeState(3),
      { coinId: 2, side: 'buy', price: 47_500_500, quantity: 0.01 },
      market(PRICES, 0, 'tick'),
    );
    expect(r).toEqual({ ok: false, reason: { code: 'offTick', tick: 1000 } });
  });

  it('배수면 받는다. 기본 모드에서는 아무 가격이나 받는다', () => {
    const order = { coinId: 2, side: 'buy' as const, price: 47_500_000, quantity: 0.01 };
    expect(placeLimit(createTradeState(3), order, market(PRICES, 0, 'tick')).ok).toBe(true);
    expect(
      placeLimit(createTradeState(3), { ...order, price: 47_500_500 }, market(PRICES)).ok,
    ).toBe(true);
  });
});

describe('판 끝 정산 (P-5)', () => {
  it('대기 중인 지정가를 모두 취소하고 묶인 현금을 돌려준다', () => {
    let s = createTradeState(3);
    s = ok(
      placeLimit(s, { coinId: 0, side: 'buy', price: 90, quantity: 1000 }, market([100, 3, 1])),
    );
    s = ok(
      placeLimit(s, { coinId: 1, side: 'buy', price: 2, quantity: 10_000 }, market([100, 3, 1])),
    );
    const settled = settleOrders(s);
    expect(settled.orders).toEqual([]);
    expect(settled.cash).toBe(10_000_000);
    expect(settleOrders(settled)).toBe(settled);
  });
});
