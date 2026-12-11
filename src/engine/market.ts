// 시장 전체 흐름 (F-08). 시장 조각을 상태 순서대로 이어 붙이고 상태별 시장 변동성을 곱한다.
// 조각은 상태별 평균 흐름을 남겨 두었으므로 상승장은 오르고 하락장은 내린다 (data-spec 4.2).

import { MARKET_MOOD } from '@/config/market';
import { bootstrapPath } from './bootstrap';
import { quantileAt } from './quantile';
import type { Rng } from './rng';
import type { RegimeState, StatsFile } from './statsSchema';

/** 캔들별 시장 수익률 */
export function createMarketPath(
  stats: StatsFile,
  states: readonly RegimeState[],
  rng: Rng,
): number[] {
  const standardized = bootstrapPath(states, stats.market.segments, rng);
  return standardized.map((z, t) => z * stats.market.volatility[states[t]!]);
}

/** 판의 시장 분위기 배율 (config MARKET_MOOD에서 하나, 난수 1개) */
export function drawMarketMood(rng: Rng): number {
  return quantileAt({ p: [...MARKET_MOOD.p], v: [...MARKET_MOOD.v] }, rng.next());
}
