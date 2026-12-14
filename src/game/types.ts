// game 타입 (게임 상태, 주문 등, D-31). game 함수는 이 상태를 바꾸지 않고 새 상태를 돌려준다 (D-27).

import type { PriceTickMode } from '@/config/candles';

export type Side = 'buy' | 'sell';

/** 코인 하나의 보유 */
export interface Holding {
  /** 보유량 (소수 MONEY.quantityDecimals자리) */
  quantity: number;
  /** 지금 보유량의 매수 체결 금액 합 (원, 수수료 제외). 매도하면 남은 수량 비율만큼 줄어 실수일 수 있다 */
  cost: number;
}

/** 대기 중인 지정가 주문 */
export interface LimitOrder {
  id: number;
  coinId: number;
  side: Side;
  /** 지정가 */
  price: number;
  quantity: number;
  /** 묶어 둔 현금 = 주문 금액 + 수수료 (매도는 0) */
  reserved: number;
  /** 주문을 넣은 틱 (준비 상태는 −1). 이 틱 뒤의 세부 단계만 판정한다 */
  placedTick: number;
}

/** 체결 하나 */
export interface Fill {
  /** 지정가 주문 번호 (시장가는 null) */
  orderId: number | null;
  coinId: number;
  side: Side;
  /** 체결 가격 */
  price: number;
  quantity: number;
  /** 체결 금액 (원, 매수는 올림·매도는 내림) */
  amount: number;
  /** 수수료 (원) */
  fee: number;
  /** 체결한 틱 (준비 상태는 −1) */
  tick: number;
}

/** 매매 상태 (포트폴리오 + 대기 주문 + 체결 내역) */
export interface TradeState {
  /** 쓸 수 있는 현금 (원, 묶인 현금 제외) */
  cash: number;
  /** 코인별(id 순서) 보유 */
  holdings: readonly Holding[];
  /** 대기 중인 지정가, 넣은 순서 */
  orders: readonly LimitOrder[];
  nextOrderId: number;
  fills: readonly Fill[];
}

/** 주문할 때 보는 시장 (game의 시계가 만든다) */
export interface MarketView {
  /** 지금 틱 (준비 상태는 −1) */
  tick: number;
  priceTick: PriceTickMode;
  /** 코인의 현재가. 준비 상태는 과거 구간의 마지막 종가 */
  price(coinId: number): number;
}

/** 주문 거부 이유. 문구는 UI가 정한다 (conventions 2장) */
export type OrderRejection =
  /** 숫자가 아니거나 0 이하, 수량을 내렸더니 0 */
  | { code: 'invalidInput' }
  /** 주문 금액이 최소 주문 금액보다 작음 */
  | { code: 'belowMinimum'; min: number }
  /** 현금 부족. max = 입력 단위(시장가 매수는 금액, 지정가 매수는 수량)로 넣을 수 있는 최대값 */
  | { code: 'insufficientCash'; max: number }
  /** 주문 가능 수량(보유량 − 대기 중인 매도) 부족 */
  | { code: 'insufficientQuantity'; max: number }
  /** 호가 모드에서 지정가가 호가 단위 배수가 아님 */
  | { code: 'offTick'; tick: number }
  /** 없는 주문 (이미 체결·취소됨) */
  | { code: 'unknownOrder' }
  /** 끝난 판 */
  | { code: 'gameEnded' };

export type OrderResult =
  { ok: true; state: TradeState; fill: Fill | null } | { ok: false; reason: OrderRejection };
