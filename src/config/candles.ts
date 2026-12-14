// 캔들 모양·거래량·호가 단위 설정값 (engine이 import). [임시값]은 PLAYTEST.md 항목을 주석으로 단다.

type ArchetypeKey = 'leader' | 'large' | 'mid' | 'small';

/**
 * 거래량. 플레이테스트로 확정 (PT-16). 통계에는 가격·거래대금 수준을 넣지 않는다 (D-63)
 * 거래량 = 기준 거래대금 ÷ 종가 × (1 + 변동 폭 ÷ 1시간 변동성) ÷ 2 × exp(noiseSigma × 표준정규)
 * - baseValue: 변동 폭이 1시간 변동성(1σ)과 같은 캔들의 1시간 거래대금 (원). 폭락형은 원래 자리 성격
 * - noiseSigma: 로그 정규 잡음의 표준편차 (0.26이면 1σ가 약 ±30%)
 */
export const VOLUME = {
  baseValue: {
    leader: 30_000_000_000,
    large: 3_000_000_000,
    mid: 300_000_000,
    small: 100_000_000,
  },
  noiseSigma: 0.26,
} as const satisfies { baseValue: Record<ArchetypeKey, number>; noiseSigma: number };

/**
 * 캔들 꼬리의 맨 위 구간. 플레이테스트로 확정 (PT-19)
 * 통계 wick의 p95 위는 최대값까지 차이가 커서(p95 약 1.8, 최대 27~178) 선형 보간하면 터무니없는 꼬리가 잦다.
 * p95 위에서는 p95에서 최대값까지 차이의 tailShare만큼까지만 잇는다. 가끔 긴 꼬리가 나오는 의외성은 남긴다.
 */
export const WICK_TAIL = {
  tailShare: 0.02,
} as const;

/** 가격 표시 모드. 'tick'이면 모든 세부 단계 가격을 가격대별 호가 단위로 맞춘다 */
export type PriceTickMode = 'none' | 'tick';

/**
 * 호가 단위. 기본 모드는 실수 가격(none)으로 확정, 호가 모드는 ?tick=1 확인용 (PT-18)
 * - defaultMode: 기본 모드. 플레이테스트에서는 주소의 ?tick=1로 바꾼다 (5단계)
 * - bands: 가격이 min 이상인 첫 칸의 tick을 쓴다 (큰 가격부터). 1원 미만 코인도 0이 되지 않게 0.0001원까지 둔다
 */
export const PRICE_TICK = {
  defaultMode: 'none',
  bands: [
    { min: 2_000_000, tick: 1000 },
    { min: 1_000_000, tick: 500 },
    { min: 100_000, tick: 50 },
    { min: 10_000, tick: 10 },
    { min: 1000, tick: 1 },
    { min: 100, tick: 0.1 },
    { min: 10, tick: 0.01 },
    { min: 1, tick: 0.001 },
    { min: 0, tick: 0.0001 },
  ],
} as const satisfies {
  defaultMode: PriceTickMode;
  bands: readonly { min: number; tick: number }[];
};
