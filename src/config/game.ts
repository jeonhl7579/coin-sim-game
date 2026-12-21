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

/** 배속 (OVERVIEW 2장, 확정) */
export type Speed = 1 | 2 | 3;

/**
 * 템포 (OVERVIEW 2장 "게임 규칙")
 * - speeds: 고를 수 있는 배속 (확정)
 * - candleMs: 배속별 캔들 하나의 실제 시간 (ms). 1배속 3초 → 600캔들 30분. 플레이테스트로 확정 (PT-01·02)
 *   세부 단계 하나는 candleMs ÷ SUBSTEPS (config/world.ts, PT-03)
 * 프레임이 늦게 와서 밀린 시간은 틱을 모두 처리한다 (D-100)
 */
export const TEMPO = {
  speeds: [1, 2, 3],
  candleMs: { 1: 3000, 2: 1500, 3: 1000 },
} as const satisfies { speeds: readonly Speed[]; candleMs: Record<Speed, number> };

/**
 * 코인 등락률의 기준 (F-26, D-100): 지금 가격 ÷ 이 캔들 수 전 같은 시각의 가격 − 1.
 * 24캔들 = 게임 안 하루 (실제 거래소의 24시간 등락과 같음). 과거 구간(CANDLES.history)보다 길면 안 된다
 * 그대로 확정 (PT-26)
 */
export const PRICE_CHANGE = {
  lookbackCandles: 24,
} as const;

/** 등급 (FEATURES 2장 "등급", F-20) */
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D';

/**
 * 등급 경계 (PT-05 확정, 2026-12-21 플레이테스트): 최종 수익률이 minBps(만분율, 500 = 5%) 이상인 첫 등급, 모두 못 미치면 lowest.
 * 경계를 정수로 두어 −5% 같은 경계에서 부동소수 오차로 등급이 바뀌지 않게 한다 (0.95 − 1 = −0.0500…04)
 */
export const GRADE = {
  thresholds: [
    { grade: 'S', minBps: 3000 },
    { grade: 'A', minBps: 1500 },
    { grade: 'B', minBps: 500 },
    { grade: 'C', minBps: -500 },
  ],
  lowest: 'D',
} as const satisfies {
  thresholds: readonly { grade: Grade; minBps: number }[];
  lowest: Grade;
};

/**
 * 결과 계산 (FEATURES 2장 "결과 계산", D-114)
 * - responseHorizonCandles: 이벤트 대응의 이득을 판정할 때 체결 시점에서 이만큼 뒤 같은 세부 단계의 가격과 비교한다.
 *   판이 그 전에 끝나면 종료 시점 가격 (PT-30 확정, 2026-12-21 플레이테스트)
 */
export const RESULT = {
  responseHorizonCandles: 24,
} as const;

/**
 * 기록 (F-23, data-spec 9장, D-114)
 * - maxRecords: 보관하는 최근 판 수. 넘으면 오래된 판부터 지운다.
 *   2026-12-21 플레이테스트에서 100판 → 50판, 확인 플레이로 확정 (PT-29)
 */
export const RECORDS = {
  maxRecords: 50,
} as const;
