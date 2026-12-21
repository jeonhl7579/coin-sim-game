// 금액·수량 반올림 (D-16, D-17, D-33). 반올림은 이 파일에서만 한다.
// 금액(현금, 묶인 현금, 체결 금액, 수수료)은 원 단위 정수, 수량은 소수 MONEY.quantityDecimals자리.
// 플레이어에게 불리한 쪽으로 반올림한다: 매수 체결 금액·수수료는 올림, 매도로 받는 금액은 내림 (D-98 ⑩).

import { MONEY } from '@/config/game';

const QUANTITY_SCALE = 10 ** MONEY.quantityDecimals;

/**
 * 부동소수 계산 오차 여유. 48,210,000 × 0.05 = 2410500.0000000005처럼 정수여야 할 값이
 * 끝자리 오차로 한 칸 올라가거나 내려가지 않게 한다. 크기에 비례하는 몫(1e-14)은 곱셈 오차(약 1e-16)의 100배쯤이다
 */
function slack(x: number): number {
  return 1e-9 + Math.abs(x) * 1e-14;
}

/** −0을 0으로 (Math.ceil(−0.5) = −0) */
function noNegativeZero(x: number): number {
  return x === 0 ? 0 : x;
}

/** 원 단위 올림 */
export function ceilWon(x: number): number {
  return noNegativeZero(Math.ceil(x - slack(x)));
}

/** 원 단위 내림 (매도로 받는 금액, 평가금액 표시) */
export function floorWon(x: number): number {
  return noNegativeZero(Math.floor(x + slack(x)));
}

/** 체결 금액(정수)의 수수료. 올림 */
export function feeOf(amount: number): number {
  return ceilWon(amount * MONEY.feeRate);
}

/** 매수 체결 금액 = 가격 × 수량, 올림 */
export function buyAmount(price: number, quantity: number): number {
  return ceilWon(price * quantity);
}

/** 매도로 받는 체결 금액 = 가격 × 수량, 내림 */
export function sellAmount(price: number, quantity: number): number {
  return floorWon(price * quantity);
}

/**
 * 주문 수량: 소수 MONEY.quantityDecimals자리 아래를 내린다. 결과는 원래 수량보다 크지 않고,
 * 소수 8자리에 맞는 수량(보유량 등)은 그대로다. 0.29 × 1e8 = 28999999.999999996처럼 곱셈 오차로 모자라도 0.29.
 * 금액처럼 값에 비례한 여유(slack)를 더하면, 수량은 1억 배 한 값이라 보유가 100만 개를 넘을 때 여유가 몇 자리가 되어
 * 내림이 올림이 된다 (6,249,053.80821295 → …301, 전량 매도 거부, 7.7).
 * 약 4,500만 개 이상(1원 미만 코인)은 부동소수가 소수 8자리를 담지 못해 그대로 둔다
 */
export function floorQuantity(quantity: number): number {
  const scaled = quantity * QUANTITY_SCALE;
  if (!(Math.abs(scaled) < 2 ** 52)) return quantity;
  // k ÷ 1e8(부동소수)이 원래 수량 이하인 가장 큰 k. 가장 가까운 값에서 앞뒤 한두 자리만 본다
  let units = Math.round(scaled);
  while (units / QUANTITY_SCALE > quantity) units -= 1;
  while ((units + 1) / QUANTITY_SCALE <= quantity) units += 1;
  return noNegativeZero(units / QUANTITY_SCALE);
}

/**
 * 보유량 정리: 더하고 뺄 때 생기는 부동소수 찌꺼기(0.3 − 0.1 − 0.2 = 5.5e-17)를 소수 자릿수에 맞춰 없앤다.
 * 보유량은 소수 자릿수 단위로만 바뀌므로 가장 가까운 값으로 맞춘다
 */
export function normalizeQuantity(quantity: number): number {
  return noNegativeZero(Math.round(quantity * QUANTITY_SCALE) / QUANTITY_SCALE);
}

/** 수수료까지 낼 수 있는 가장 큰 매수 체결 금액: A + 수수료(A) ≤ 현금인 최대 정수 A */
export function maxBuyAmount(cash: number): number {
  let amount = floorWon(cash / (1 + MONEY.feeRate));
  while (amount + 1 + feeOf(amount + 1) <= cash) amount += 1;
  while (amount > 0 && amount + feeOf(amount) > cash) amount -= 1;
  return Math.max(0, amount);
}

/** value가 unit의 정수배인지 (호가 단위 검사). 부동소수 오차는 허용한다 */
export function isMultipleOf(value: number, unit: number): boolean {
  const ratio = value / unit;
  return Math.abs(ratio - Math.round(ratio)) < 1e-9 * Math.max(1, Math.abs(ratio));
}
