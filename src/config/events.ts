// 이벤트 생성 설정값 (engine이 import). [임시값]은 PLAYTEST.md 항목을 주석으로 단다.
// config는 src의 다른 것을 import하지 않으므로 성격 키와 이벤트 종류를 여기서 정한다.

type ArchetypeKey = 'leader' | 'large' | 'mid' | 'small';

/** 개별 코인 이벤트 종류 (하락 / 상승) */
export const COIN_EVENT_TYPES = {
  down: ['hack', 'tradingHalt', 'investigation'],
  up: ['partnership', 'listing', 'upgrade'],
} as const;

/** 시장 전체 이벤트 종류 (하락 / 상승) */
export const MARKET_EVENT_TYPES = {
  down: ['regulation', 'exchangeBankruptcy'],
  up: ['institutionalApproval', 'rateCut'],
} as const;

export type CoinEventType = (typeof COIN_EVENT_TYPES)[keyof typeof COIN_EVENT_TYPES][number];
export type MarketEventType = (typeof MARKET_EVENT_TYPES)[keyof typeof MARKET_EVENT_TYPES][number];
export type EventType = CoinEventType | MarketEventType;

/**
 * 한 판의 이벤트 일정. 6단계 플레이·1,000판 측정으로 그대로 확정 (PT-04)
 * - count: 전체 이벤트 횟수 (양 끝 포함, 균등)
 * - minGap: 이벤트 캔들 사이의 최소 간격 (캔들)
 */
export const EVENT_SCHEDULE = {
  count: { min: 6, max: 10 },
  minGap: 30,
} as const;

/**
 * 충격. 6단계 플레이·1,000판 측정으로 그대로 확정 (PT-20)
 * - scale: 통계 급등락 크기 분위수에 곱하는 배율
 * - substep: 처음 충격의 절반이 반영되는 세부 단계 범위 (나머지 절반은 다음 세부 단계).
 *   마지막 세부 단계 앞에서 끝나야 하므로 max는 SUBSTEPS − 1 이하
 */
export const EVENT_SHOCK = {
  scale: 1.0,
  substep: { min: 2, max: 9 },
} as const;

/**
 * 전파. 6단계 플레이·1,000판 측정으로 모두 그대로 확정
 * - typeWeight: 이벤트 종류별 전파 확률 배율. 그대로 확정 (PT-21). 데이터에 없다 (FEATURES 2장: 해킹·거래 정지는 높음, 파트너십·상장은 낮음).
 *   하락:상승 = 5:3으로 두고, 개별 코인 이벤트의 상승 비율(통계 약 0.84)로 평균 배율이 약 1이 되게 맞췄다
 *   (0.84 × 0.9 + 0.16 × 1.5 ≈ 0.99). 성격별 전파 비율이 통계와 같게 유지된다
 * - noEffect: 전파 대상이 영향을 받지 않을 확률. 그대로 확정 (PT-13, D-75)
 * - strengthMaxQuantile: 전파 세기는 통계 strength에서 이 분위수까지만 뽑는다 (최대값이 p95의 약 17배). 그대로 확정 (PT-21)
 */
export const PROPAGATION = {
  typeWeight: {
    hack: 1.5,
    tradingHalt: 1.5,
    investigation: 1.5,
    partnership: 0.9,
    listing: 0.9,
    upgrade: 0.9,
  },
  noEffect: 0.2,
  strengthMaxQuantile: 0.95,
} as const satisfies {
  typeWeight: Record<CoinEventType, number>;
  noEffect: number;
  strengthMaxQuantile: number;
};

/**
 * 통계 propagation에 키가 없을 때 쓰는 값 (D-75). 지금 통계 값과 같게 둔다
 * - probability: 충격이 발생한 코인의 성격별 전파 확률
 * - scope: 전파 범위(나머지 코인 중 비율) 분위수
 * - delay: 시차 0·1·2·3캔들 비율
 * - strength: 전파 세기 분위수
 * - opposite: 영향을 받는 코인이 반대 방향으로 움직일 확률
 */
export const PROPAGATION_FALLBACK = {
  probability: { leader: 0.7129, large: 0.4556, mid: 0.3982, small: 0.3712 },
  scope: {
    p: [0, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 1],
    v: [0.03768, 0.05992, 0.07865, 0.1309, 0.2551, 0.4947, 0.8163, 0.9351, 1],
  },
  delay: [0.4496, 0.2329, 0.2021, 0.1154],
  strength: {
    p: [0, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 1],
    v: [0.008461, 0.1225, 0.1709, 0.2746, 0.4746, 0.981, 1.335, 1.654, 27.33],
  },
  opposite: 0.3332,
} as const satisfies {
  probability: Record<ArchetypeKey, number>;
  scope: { p: readonly number[]; v: readonly number[] };
  delay: readonly number[];
  strength: { p: readonly number[]; v: readonly number[] };
  opposite: number;
};

/**
 * 이벤트 모달 (FEATURES 2장 선택지와 체결 가격)
 * - newsOnlyLastCandles: 마지막 몇 캔들의 이벤트는 모달 없이 뉴스 피드로만 알린다 (확정, OVERVIEW 8장 #12)
 * - nudgeMs: 모달을 접은 채 이만큼 지나면 띠 테두리를 강조색으로 한 번 바꾼다 (ms). 15초 그대로 확정 (PT-09)
 */
export const EVENT_MODAL = {
  newsOnlyLastCandles: 10,
  nudgeMs: 15_000,
} as const;

/**
 * 이벤트 선택지 (D-108)
 * - buyCashRatio: [현금 30%로 추가 매수]의 비율. 수수료를 낼 수 있는 최대 주문 금액에 곱한다
 */
export const EVENT_CHOICE = {
  buyCashRatio: 0.3,
} as const;
