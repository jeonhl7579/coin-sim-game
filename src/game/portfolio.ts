// 포트폴리오 (F-18): 현금, 묶인 현금, 보유량, 평균 매수가, 평가손익.
// 원래 값(현금, 보유량, 매수 금액, 주문)만 상태에 두고 묶인 현금·평가금액은 계산한다 (conventions 4장).

import { MONEY } from '@/config/game';
import { normalizeQuantity } from './money';
import type { Fill, Holding, TradeState } from './types';

export function createTradeState(coinCount: number, cash: number = MONEY.startCash): TradeState {
  return {
    cash,
    holdings: Array.from({ length: coinCount }, () => ({ quantity: 0, cost: 0 })),
    orders: [],
    nextOrderId: 0,
    fills: [],
  };
}

export function holdingOf(state: TradeState, coinId: number): Holding {
  const holding = state.holdings[coinId];
  if (!holding) throw new RangeError(`portfolio: 없는 코인 ${coinId}`);
  return holding;
}

/** 묶인 현금 = 대기 중인 지정가 매수의 묶은 금액 합 */
export function tiedCash(state: TradeState): number {
  return state.orders.reduce((sum, order) => sum + order.reserved, 0);
}

/** 주문 가능 수량 = 보유량 − 대기 중인 지정가 매도 수량 */
export function availableQuantity(state: TradeState, coinId: number): number {
  const pendingSell = state.orders
    .filter((order) => order.coinId === coinId && order.side === 'sell')
    .reduce((sum, order) => sum + order.quantity, 0);
  return Math.max(0, normalizeQuantity(holdingOf(state, coinId).quantity - pendingSell));
}

/** 평균 매수가 (수수료 제외, D-98 ⑩). 보유하지 않으면 null */
export function averagePrice(holding: Holding): number | null {
  return holding.quantity > 0 ? holding.cost / holding.quantity : null;
}

/** 평가금액 (반올림하지 않음. 표시할 때만 내림) */
export function holdingValue(holding: Holding, price: number): number {
  return holding.quantity * price;
}

/** 평가손익 = 평가금액 − 매수 금액 */
export function unrealizedPnl(holding: Holding, price: number): number {
  return holdingValue(holding, price) - holding.cost;
}

/** 총자산 = 현금 + 묶인 현금 + 보유 코인 평가금액 (매도 수수료는 빼지 않음, P-5) */
export function totalAsset(state: TradeState, priceOf: (coinId: number) => number): number {
  return state.holdings.reduce(
    (sum, holding, coinId) => sum + holdingValue(holding, priceOf(coinId)),
    state.cash + tiedCash(state),
  );
}

/** 체결을 현금·보유에 반영하고 체결 내역에 더한다. 지정가 매수의 묶인 현금은 호출하는 쪽이 먼저 돌려준다 */
export function applyFill(state: TradeState, fill: Fill): TradeState {
  const holding = holdingOf(state, fill.coinId);
  let cash: number;
  let next: Holding;
  if (fill.side === 'buy') {
    cash = state.cash - fill.amount - fill.fee;
    next = {
      quantity: normalizeQuantity(holding.quantity + fill.quantity),
      cost: holding.cost + fill.amount,
    };
  } else {
    cash = state.cash + fill.amount - fill.fee;
    const quantity = Math.max(0, normalizeQuantity(holding.quantity - fill.quantity));
    next = {
      quantity,
      cost: quantity > 0 ? holding.cost * (quantity / holding.quantity) : 0,
    };
  }
  const holdings = state.holdings.slice();
  holdings[fill.coinId] = next;
  return { ...state, cash, holdings, fills: [...state.fills, fill] };
}
