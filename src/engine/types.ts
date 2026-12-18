// engine 타입 (D-31).

import type { PriceTickMode } from '@/config/candles';
import type { EventType } from '@/config/events';
import type { Archetype, ByState, RegimeState } from './statsSchema';

/** 내부 성격. 폭락형(crash)은 화면에 원래 자리의 성격으로 보인다 */
export type CoinArchetype = Archetype | 'crash';

/** 생성한 가상 코인 하나 (F-09) */
export interface CoinSpec {
  /** 0~9, 화면 순서 */
  id: number;
  name: string;
  /** 대문자 3글자 */
  ticker: string;
  /** 성격 한 줄 소개 (사실 정보 없음) */
  intro: string;
  /** 화면에 보이는 성격. 폭락형은 원래 자리의 성격 */
  displayArchetype: Archetype;
  /** 내부 성격. 결과 화면 전까지 플레이어에게 보이지 않는다 */
  archetype: CoinArchetype;
  /** 시장 민감도 β (원래 자리 성격의 분위수) */
  beta: number;
  /** 상태별 고유 움직임 표준편차 (상태마다 분위수 위치를 따로 뽑음) */
  volatility: ByState<number>;
  /** 폭락형의 폭락 구간 고유 변동성 (폭락형이 아니면 null) */
  crashVolatility: number | null;
  /** 시작 가격 (원, 과거 구간 첫 캔들의 시가) */
  startPrice: number;
}

/**
 * 폭락형의 폭락·반등 계획. 위치는 수익률 경로의 칸 번호 t다
 * (t < CANDLES.history는 과거 구간, 본게임 k번째 캔들은 t = CANDLES.history + k − 1).
 */
export interface CrashPlan {
  coinId: number;
  /** 폭락 구간이 시작되는 칸 */
  start: number;
  /** 폭락 구간 고유 움직임의 누적 수익률 목표 (−1 ~ −0.5) */
  drawdown: number;
  /** 막판 반등. 시작 칸부터 경로 끝까지 고유 움직임의 누적이 recovery가 된다. 없으면 null */
  rebound: { start: number; recovery: number } | null;
}

/** 캔들별 수익률 뼈대 (3.3). 캔들 모양과 이벤트는 이 위에 얹는다 */
export interface ReturnPaths {
  /** 캔들별 시장 상태 */
  states: RegimeState[];
  /** 캔들별 시장 수익률 */
  market: number[];
  /** 코인별(id 순서) 캔들별 고유 수익률 */
  idio: number[][];
  /** 코인별 캔들별 수익률 = β × 시장 + 섹터(0) + 고유 */
  coins: number[][];
  /** 폭락형이 없는 판은 null */
  crash: CrashPlan | null;
  /** 판의 시장 분위기 배율 (config MARKET_MOOD). 시장·고유 움직임의 변동성에 곱했다 */
  mood: number;
}

/** 캔들 하나 (F-10). 가격은 원 단위 실수다 (호가 모드면 호가 단위의 배수) */
export interface Candle {
  /** 직전 캔들의 종가 (첫 캔들은 코인의 시작 가격) */
  open: number;
  /** 시가와 세부 단계 가격 중 최대 */
  high: number;
  /** 시가와 세부 단계 가격 중 최소 */
  low: number;
  /** 마지막 세부 단계 가격 */
  close: number;
  /** 거래량 (코인 개수) */
  volume: number;
  /** 세부 단계 가격 SUBSTEPS개. 체결 판정과 화면 갱신이 이 가격으로 일어난다 */
  substeps: number[];
}

/** 캔들 안의 가격 점프 (이벤트 충격). substep번째(1부터) 세부 단계부터 가격에 (1 + ret)을 곱한다 */
export interface Jump {
  substep: number;
  ret: number;
}

/** 전파 대상 코인 하나의 결과 (F-11). 영향이 없어도 "전파 우려" 표시와 후속 기사를 위해 기록한다 */
export interface PropagationTarget {
  coinId: number;
  /** 영향 없음 / 같은 방향 / 반대 방향 */
  result: 'none' | 'same' | 'opposite';
  /** 받는 충격 (영향 없음이면 0) */
  shock: number;
  /** 도착하는 캔들 칸 번호 t (= 이벤트 칸 + 시차) */
  candle: number;
  /** 도착하는 세부 단계 (1부터). 즉시 전파는 이벤트 세부 단계 + 1 */
  substep: number;
  /** 600번째 캔들 뒤에 도착해 버림 (반영하지 않음, D-85) */
  dropped: boolean;
}

/** 이벤트 하나 (F-11, F-12). 위치는 수익률 경로의 칸 번호 t다 */
export interface GameEvent {
  /** 0부터, 시간 순서 */
  id: number;
  /** 이벤트가 일어나는 캔들 칸 번호 t (본게임 안) */
  candle: number;
  /** 처음 충격의 절반이 반영되는 세부 단계 (1부터). 일시정지 시점이고, 나머지 절반은 다음 세부 단계 */
  substep: number;
  scope: 'coin' | 'market';
  type: EventType;
  direction: 'up' | 'down';
  /** 충격이 처음 발생한 코인 (시장 이벤트면 null) */
  sourceCoinId: number | null;
  /** 원래 충격 (부호 포함). 시장 이벤트면 시장 지수의 충격 */
  shock: number;
  /** 시장 이벤트의 코인별 충격 = (1 + 시장 충격)^β − 1 (id 순서). 개별 코인 이벤트면 null */
  marketShocks: number[] | null;
  /** 전파 (개별 코인 이벤트가 전파될 때만, 아니면 null) */
  propagation: {
    /** 시차 (캔들, 0~3). 이벤트마다 하나 */
    delay: number;
    /** 전파 세기. 이벤트마다 하나 */
    strength: number;
    targets: PropagationTarget[];
  } | null;
}

/** 이벤트 생성 결과 */
export interface EventPlan {
  events: GameEvent[];
  /** 코인별(id 순서) 캔들 칸 번호 → 그 캔들의 점프. buildCandles에 그대로 넘긴다 */
  jumps: Map<number, Jump[]>[];
}

/** 세계에 들어간 이벤트. 일시정지 시점(이벤트 캔들의 세부 단계 substep) 가격을 함께 둔다 */
export interface WorldEvent extends GameEvent {
  /**
   * 코인별(id 순서) 일시정지 가격 = 선택지 주문의 체결 가격 (FEATURES 2장).
   * 처음 발생한 코인은 충격 절반 반영, 즉시 전파 대상은 반영 전, 늦은 전파 대상은 그때의 현재가,
   * 시장 이벤트는 모든 코인 절반 반영. 모두 그 세부 단계의 가격이다
   */
  pausePrices: number[];
}

/** 뉴스 기사 하나 (F-13, F-36). 보이는 시각(캔들 칸 번호, 세부 단계)에 뉴스 피드로 나간다 */
export interface NewsItem {
  /** 0부터, 보이는 시각 순서 */
  id: number;
  /** 기사의 바탕이 된 이벤트 */
  eventId: number;
  /** 이벤트 기사 / 전파 대상의 후속 기사 */
  kind: 'event' | 'followUp';
  /** 칩에 보일 코인 (시장 이벤트 기사면 null) */
  coinId: number | null;
  /** 보이는 캔들 칸 번호 t. 이벤트 기사는 이벤트 칸, 후속 기사는 도착 칸 */
  candle: number;
  /** 보이는 세부 단계 (1부터). 이벤트 기사는 일시정지 세부 단계, 후속 기사는 도착 세부 단계 */
  substep: number;
  title: string;
  /** 이벤트 기사의 본문 (모달에 보임). 후속 기사는 null */
  body: string | null;
}

/** 한 판의 세계 (F-05~F-12). 같은 시드·통계·호가 모드면 같은 세계가 나온다 (같은 실행 환경 기준) */
export interface GameWorld {
  /** 요청한 시드. 기록에는 이 값을 저장한다 */
  seed: number;
  /** 비정상 시세로 다시 만든 횟수 (0이면 요청한 시드 그대로) */
  attempt: number;
  /** 사용한 통계의 schemaVersion */
  schemaVersion: number;
  priceTick: PriceTickMode;
  coins: CoinSpec[];
  /** 코인별(id 순서) 캔들. 과거 구간 CANDLES.history개 + 본게임 CANDLES.game개 */
  candles: Candle[][];
  events: WorldEvent[];
  /** 뉴스 기사, 보이는 시각 순서 */
  news: NewsItem[];
  /** 폭락형이 없는 판은 null */
  crash: CrashPlan | null;
}
