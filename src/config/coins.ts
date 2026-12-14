// 코인 구성과 생성 설정값 (engine이 import). [임시값]은 PLAYTEST.md 항목을 주석으로 단다.
// config는 src의 다른 것을 import하지 않으므로 성격 키를 여기서 그대로 쓴다 (engine의 Archetype과 같다).

type ArchetypeKey = 'leader' | 'large' | 'mid' | 'small';

/** 한 판의 코인 구성: 대장 1, 대형 2, 중형 3, 소형·밈 4 (OVERVIEW 2장, 확정) */
export const COIN_COMPOSITION = {
  leader: 1,
  large: 2,
  mid: 3,
  small: 4,
} as const satisfies Record<ArchetypeKey, number>;

/**
 * 숨은 폭락형. 플레이테스트로 확정 (PT-14, PT-17)
 * - probability: 한 판에 폭락형 1개가 나올 확률 (나오지 않으면 0개) (PT-14)
 * - slotWeights: 폭락형이 대체할 자리의 비율 (소형·밈 또는 중형) (PT-14)
 * - start: 폭락이 시작되는 본게임 캔들 번호 범위 (1부터, 양 끝 포함) (PT-17)
 * - rebound.probability: 막판 반등이 있을 확률 (PT-17)
 * - rebound.start: 반등이 시작되는 본게임 캔들 번호 범위. 반등은 본게임 끝까지 이어진다 (PT-17)
 * - rebound.maxQuantile: 반등 크기는 통계 recovery의 양수 구간에서 이 분위수까지만 뽑는다 (PT-17)
 */
export const CRASH_COIN = {
  probability: 0.8,
  slotWeights: { small: 0.7, mid: 0.3 },
  start: { min: 50, max: 250 },
  rebound: { probability: 0.5, start: { min: 451, max: 570 }, maxQuantile: 0.95 },
} as const satisfies {
  probability: number;
  slotWeights: Record<'small' | 'mid', number>;
  start: { min: number; max: number };
  rebound: { probability: number; start: { min: number; max: number }; maxQuantile: number };
};

/**
 * 성격별 시작 가격 범위 (원, 이 범위에서 로그 균등). 플레이테스트로 확정 (PT-16)
 * 통계에는 가격 수준을 넣지 않는다 (D-63). 폭락형은 원래 자리 성격의 범위를 쓴다.
 */
export const START_PRICE_RANGE = {
  leader: { min: 10_000_000, max: 100_000_000 },
  large: { min: 10_000, max: 5_000_000 },
  mid: { min: 100, max: 50_000 },
  small: { min: 0.01, max: 1_000 },
} as const satisfies Record<ArchetypeKey, { min: number; max: number }>;
