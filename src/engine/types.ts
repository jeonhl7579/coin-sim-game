// engine 타입 (D-31). GameWorld는 3.6에서 채운다.

import type { Archetype, ByState } from './statsSchema';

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
