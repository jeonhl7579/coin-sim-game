// 주문 (F-16, F-17): 시장가·지정가, 체결 판정, 취소, 판 끝 정산. 기준: FEATURES 2장 "주문", D-21, D-98.
// 모든 함수는 상태를 바꾸지 않고 새 상태를 돌려준다. 실패하면 { ok: false, reason }이고 문구는 UI가 정한다.

import { MONEY } from '@/config/game';
import { tickOf } from '@/engine/candles';
import { buyAmount, feeOf, floorQuantity, isMultipleOf, maxBuyAmount, sellAmount } from './money';
import { applyFill, availableQuantity } from './portfolio';
import type {
  Fill,
  LimitOrder,
  MarketView,
  OrderRejection,
  OrderResult,
  Side,
  TradeState,
} from './types';

function reject(reason: OrderRejection): OrderResult {
  return { ok: false, reason };
}

function isPositive(x: number): boolean {
  return Number.isFinite(x) && x > 0;
}

/** 시장가 매수 최대 금액 (비율 버튼 100%, D-98 ②) */
export function maxMarketBuyAmount(state: TradeState): number {
  return maxBuyAmount(state.cash);
}

/** 지정가 매수 최대 수량: 묶을 금액(지정가 × 수량 올림 + 수수료)이 현금 안에 드는 가장 큰 수량 */
export function maxLimitBuyQuantity(state: TradeState, price: number): number {
  if (!isPositive(price)) return 0;
  // 금액을 1원씩 줄이며 수량을 다시 구한다. 올림 때문에 한두 번이면 맞는다
  for (let amount = maxBuyAmount(state.cash), i = 0; amount > 0 && i < 100; amount -= 1, i += 1) {
    const quantity = floorQuantity(amount / price);
    const cost = buyAmount(price, quantity);
    if (cost + feeOf(cost) <= state.cash) return quantity;
  }
  return 0;
}

/** 시장가 매수: 주문 금액(원, 수수료 별도)으로 넣고 현재가로 즉시 체결 (D-98 ②) */
export function placeMarketBuy(
  state: TradeState,
  coinId: number,
  amount: number,
  market: MarketView,
): OrderResult {
  if (!Number.isInteger(amount) || amount <= 0) return reject({ code: 'invalidInput' });
  if (amount < MONEY.minOrder) return reject({ code: 'belowMinimum', min: MONEY.minOrder });
  const price = market.price(coinId);
  const quantity = floorQuantity(amount / price);
  if (quantity <= 0) return reject({ code: 'invalidInput' });
  const cost = buyAmount(price, quantity);
  const fee = feeOf(cost);
  if (cost + fee > state.cash) {
    return reject({ code: 'insufficientCash', max: maxMarketBuyAmount(state) });
  }
  return fillNow(state, {
    orderId: null,
    coinId,
    side: 'buy',
    price,
    quantity,
    amount: cost,
    fee,
    tick: market.tick,
  });
}

/** 시장가 매도: 수량으로 넣고 현재가로 즉시 체결 */
export function placeMarketSell(
  state: TradeState,
  coinId: number,
  quantity: number,
  market: MarketView,
): OrderResult {
  const q = isPositive(quantity) ? floorQuantity(quantity) : 0;
  if (q <= 0) return reject({ code: 'invalidInput' });
  const available = availableQuantity(state, coinId);
  if (q > available) return reject({ code: 'insufficientQuantity', max: available });
  const price = market.price(coinId);
  const amount = sellAmount(price, q);
  if (amount < MONEY.minOrder) return reject({ code: 'belowMinimum', min: MONEY.minOrder });
  return fillNow(state, {
    orderId: null,
    coinId,
    side: 'sell',
    price,
    quantity: q,
    amount,
    fee: feeOf(amount),
    tick: market.tick,
  });
}

/**
 * 지정가: 수량으로 넣는다. 매수는 주문 금액 + 수수료를 묶는다 (D-18).
 * 넣을 때 현재가가 이미 조건을 만족하면(매수 지정가 ≥ 현재가, 매도 지정가 ≤ 현재가) 현재가로 즉시 체결한다 (D-98 ①).
 * 호가 모드에서는 지정가가 호가 단위 배수여야 한다 (D-98 ④)
 */
export function placeLimit(
  state: TradeState,
  order: { coinId: number; side: Side; price: number; quantity: number },
  market: MarketView,
): OrderResult {
  const { coinId, side, price } = order;
  const quantity = isPositive(order.quantity) ? floorQuantity(order.quantity) : 0;
  if (!isPositive(price) || quantity <= 0) return reject({ code: 'invalidInput' });
  if (market.priceTick === 'tick' && !isMultipleOf(price, tickOf(price))) {
    return reject({ code: 'offTick', tick: tickOf(price) });
  }
  const current = market.price(coinId);
  const id = state.nextOrderId;

  if (side === 'buy') {
    const orderAmount = buyAmount(price, quantity);
    if (orderAmount < MONEY.minOrder) return reject({ code: 'belowMinimum', min: MONEY.minOrder });
    const reserved = orderAmount + feeOf(orderAmount);
    if (reserved > state.cash) {
      return reject({ code: 'insufficientCash', max: maxLimitBuyQuantity(state, price) });
    }
    const next = { ...state, nextOrderId: id + 1 };
    if (current <= price) {
      // 묶었다가 바로 체결하고 남는 금액을 돌려준 것과 같다
      const amount = buyAmount(current, quantity);
      return fillNow(next, {
        orderId: id,
        coinId,
        side,
        price: current,
        quantity,
        amount,
        fee: feeOf(amount),
        tick: market.tick,
      });
    }
    return queue(next, { id, coinId, side, price, quantity, reserved, placedTick: market.tick });
  }

  const available = availableQuantity(state, coinId);
  if (quantity > available) return reject({ code: 'insufficientQuantity', max: available });
  if (sellAmount(price, quantity) < MONEY.minOrder) {
    return reject({ code: 'belowMinimum', min: MONEY.minOrder });
  }
  const next = { ...state, nextOrderId: id + 1 };
  if (current >= price) {
    const amount = sellAmount(current, quantity);
    return fillNow(next, {
      orderId: id,
      coinId,
      side,
      price: current,
      quantity,
      amount,
      fee: feeOf(amount),
      tick: market.tick,
    });
  }
  return queue(next, { id, coinId, side, price, quantity, reserved: 0, placedTick: market.tick });
}

/** 지정가 취소: 묶인 현금을 돌려준다 */
export function cancelOrder(state: TradeState, orderId: number): OrderResult {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return reject({ code: 'unknownOrder' });
  return {
    ok: true,
    state: {
      ...state,
      cash: state.cash + order.reserved,
      orders: state.orders.filter((o) => o.id !== orderId),
    },
    fill: null,
  };
}

/**
 * 세부 단계 하나의 지정가 판정 (D-21). 주문을 넣은 틱 뒤의 틱만 본다.
 * 매수는 가격 ≤ 지정가, 매도는 가격 ≥ 지정가이면 그 세부 단계 가격에 체결하고, 매수는 남은 묶인 현금을 돌려준다.
 * 넣은 순서대로 판정한다
 */
export function matchOrders(
  state: TradeState,
  tick: number,
  priceOf: (coinId: number) => number,
): { state: TradeState; fills: Fill[] } {
  if (state.orders.length === 0) return { state, fills: [] };
  let next = state;
  const fills: Fill[] = [];
  for (const order of state.orders) {
    if (order.placedTick >= tick) continue;
    const price = priceOf(order.coinId);
    const hit = order.side === 'buy' ? price <= order.price : price >= order.price;
    if (!hit) continue;
    const amount =
      order.side === 'buy' ? buyAmount(price, order.quantity) : sellAmount(price, order.quantity);
    const fill: Fill = {
      orderId: order.id,
      coinId: order.coinId,
      side: order.side,
      price,
      quantity: order.quantity,
      amount,
      fee: feeOf(amount),
      tick,
    };
    next = applyFill(
      {
        ...next,
        cash: next.cash + order.reserved,
        orders: next.orders.filter((o) => o.id !== order.id),
      },
      fill,
    );
    fills.push(fill);
  }
  return { state: next, fills };
}

/** 판 끝 정산 (P-5): 체결되지 않은 지정가를 모두 취소하고 묶인 현금을 돌려준다 */
export function settleOrders(state: TradeState): TradeState {
  if (state.orders.length === 0) return state;
  const reserved = state.orders.reduce((sum, order) => sum + order.reserved, 0);
  return { ...state, cash: state.cash + reserved, orders: [] };
}

function fillNow(state: TradeState, fill: Fill): OrderResult {
  return { ok: true, state: applyFill(state, fill), fill };
}

function queue(state: TradeState, order: LimitOrder): OrderResult {
  return {
    ok: true,
    state: { ...state, cash: state.cash - order.reserved, orders: [...state.orders, order] },
    fill: null,
  };
}
