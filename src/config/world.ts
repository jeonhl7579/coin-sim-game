// 한 판의 길이 (engine이 import).

/**
 * 캔들 수 (캔들 1개 = 1시간)
 * - history: 게임 시작 전 차트에 미리 보이는 과거 구간 (F-28, 설정값)
 * - game: 본게임 (OVERVIEW 2장, 확정)
 */
export const CANDLES = {
  history: 100,
  game: 600,
} as const;
