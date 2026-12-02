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

/** 캔들 하나를 나누는 세부 단계 수. 체결 판정과 화면 갱신이 이 단위로 일어난다 (OVERVIEW 2장, 설정값) */
export const SUBSTEPS = 10;
