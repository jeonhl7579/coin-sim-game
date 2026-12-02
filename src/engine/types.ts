// engine 타입 (D-31). GameWorld는 3.6에서 채운다.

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
