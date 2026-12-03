// 코인별 민감도(β) 적용과 수익률 뼈대 조립 (F-08, FR-07, FR-10).
// 코인 수익률 = β × 시장 수익률 + 섹터 흐름 + 고유 수익률. 섹터 흐름은 2차로 미뤄 0이다 (OVERVIEW 3장).
// 난수 흐름: 'regime'(상태), 'market'(시장), 'paths:<id>'(코인마다 고유 움직임과 폭락형).
// 코인마다 흐름을 나눠, 폭락형이 난수를 더 써도 다른 코인의 경로는 바뀌지 않는다.

import { CANDLES } from '@/config/world';
import { bootstrapPath } from './bootstrap';
import { applyCrash, planCrash } from './crash';
import { createMarketPath } from './market';
import { createRegimes } from './regime';
import { createRng, deriveSeed } from './rng';
import type { StatsFile } from './statsSchema';
import type { CoinSpec, CrashPlan, ReturnPaths } from './types';

/** 섹터 흐름 자리 (2차) */
const SECTOR_FLOW = 0;

/** 캔들별 코인 수익률 = β × 시장 + 섹터(0) + 고유 */
export function combineReturns(
  beta: number,
  market: readonly number[],
  idio: readonly number[],
): number[] {
  return idio.map((r, t) => beta * market[t]! + SECTOR_FLOW + r);
}

/** 시드로 과거 구간 + 본게임의 캔들별 수익률 뼈대를 만든다 */
export function createReturns(
  stats: StatsFile,
  coins: readonly CoinSpec[],
  seed: number,
): ReturnPaths {
  const length = CANDLES.history + CANDLES.game;
  const states = createRegimes(stats, length, createRng(deriveSeed(seed, 'regime')));
  const market = createMarketPath(stats, states, createRng(deriveSeed(seed, 'market')));
  let crash: CrashPlan | null = null;

  const idio = coins.map((coin) => {
    const rng = createRng(deriveSeed(seed, `paths:${coin.id}`));
    const group = stats.archetypes[coin.displayArchetype];
    const base = bootstrapPath(states, group.segments, rng).map(
      (z, t) => z * coin.volatility[states[t]!],
    );
    if (coin.archetype !== 'crash' || coin.crashVolatility === null) return base;
    crash = planCrash(stats, coin.id, rng);
    return applyCrash(base, crash, coin.crashVolatility, stats, rng);
  });

  return {
    states,
    market,
    idio,
    coins: coins.map((coin, i) => combineReturns(coin.beta, market, idio[i]!)),
    crash,
  };
}
