// 시장 상태와 수익률 조각 설정값 (engine이 import). [임시값]은 PLAYTEST.md 항목을 주석으로 단다.

type RegimeKey = 'bull' | 'bear' | 'sideways';

/**
 * 게임의 장기 상태 비율 목표 [테스트 후 결정] PT-15 (D-68)
 * 첫 상태를 이 비율로 뽑고, 횡보가 끝난 뒤 상승·하락으로 갈 비율을 이 비율과
 * 통계의 평균 지속 시간으로 계산한다. 지속 시간은 데이터 그대로라 횡보 비율은 정확히 맞지 않는다.
 */
export const REGIME_TARGET = {
  sideways: 0.45,
  bull: 0.275,
  bear: 0.275,
} as const satisfies Record<RegimeKey, number>;

/** 36시간 조각에서 한 번에 잘라 쓰는 길이 (캔들, 양 끝 포함) [임시값] (data-spec 4.2, D-69) */
export const SEGMENT_LENGTH = {
  min: 12,
  max: 36,
} as const;
