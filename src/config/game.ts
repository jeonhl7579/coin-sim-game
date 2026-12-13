// 게임 규칙 설정값 (game이 import). 확정값은 OVERVIEW 2장, [임시값]은 PLAYTEST.md 항목을 주석으로 단다.

/**
 * 돈과 주문 (OVERVIEW 2장 "게임 규칙", FEATURES 2장 "주문", 확정)
 * - startCash: 시작 자금 (원)
 * - feeRate: 수수료율 (매수·매도 모두)
 * - minOrder: 최소 주문 금액 (원)
 * - quantityDecimals: 수량 소수 자릿수. 주문 수량은 이 자리 아래를 내린다 (D-98)
 */
export const MONEY = {
  startCash: 10_000_000,
  feeRate: 0.0005,
  minOrder: 5_000,
  quantityDecimals: 8,
} as const satisfies {
  startCash: number;
  feeRate: number;
  minOrder: number;
  quantityDecimals: number;
};
