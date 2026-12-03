// 시장 상태 순서 (F-06, FR-05). 시장 전체에 상태 하나다 (OVERVIEW 3장).
// 지속 시간은 통계 그대로 뽑고, 게임의 상태 비율은 config의 목표로 맞춘다 (D-68):
// 첫 상태는 목표 비율에서 뽑고, 횡보가 끝난 뒤 상승·하락으로 갈 비율만 보정한다.
// 상승·하락이 끝난 뒤의 다음 상태는 통계의 switch를 그대로 쓴다.

import { REGIME_TARGET } from '@/config/market';
import { quantileAt } from './quantile';
import type { Rng } from './rng';
import { pickWeighted } from './rng';
import type { Quantiles, RegimeState, StatsFile } from './statsSchema';

const STATES: readonly RegimeState[] = ['bull', 'bear', 'sideways'];

/** 분위수를 선형 보간한 분포의 평균 (분위수 함수를 사다리꼴로 적분) */
export function expectedValue(q: Quantiles): number {
  let sum = 0;
  for (let i = 0; i + 1 < q.p.length; i++) {
    sum += ((q.p[i + 1]! - q.p[i]!) * (q.v[i]! + q.v[i + 1]!)) / 2;
  }
  return sum;
}

/**
 * 횡보가 끝난 뒤 상승·하락으로 갈 비율.
 * 상태가 머무는 시간 비율 = 들어가는 비율 × 평균 지속 시간이므로,
 * 들어가는 비율을 (목표 비율 ÷ 평균 지속 시간)에 비례하게 둔다.
 */
export function sidewaysExit(stats: StatsFile): { bull: number; bear: number } {
  const bull = REGIME_TARGET.bull / expectedValue(stats.regimes.duration.bull);
  const bear = REGIME_TARGET.bear / expectedValue(stats.regimes.duration.bear);
  return { bull: bull / (bull + bear), bear: bear / (bull + bear) };
}

function nextState(stats: StatsFile, current: RegimeState, rng: Rng): RegimeState {
  const sw = stats.regimes.switch;
  switch (current) {
    case 'bull':
      return pickWeighted(rng, ['bear', 'sideways'] as const, [sw.bull.bear, sw.bull.sideways]);
    case 'bear':
      return pickWeighted(rng, ['bull', 'sideways'] as const, [sw.bear.bull, sw.bear.sideways]);
    case 'sideways': {
      const exit = sidewaysExit(stats);
      return pickWeighted(rng, ['bull', 'bear'] as const, [exit.bull, exit.bear]);
    }
  }
}

/** 지속 시간 (캔들 수, 1 이상의 정수) */
function drawDuration(stats: StatsFile, state: RegimeState, rng: Rng): number {
  return Math.max(1, Math.round(quantileAt(stats.regimes.duration[state], rng.next())));
}

/** 캔들 length개의 상태 순서를 만든다. 마지막 상태는 length에서 잘린다 */
export function createRegimes(stats: StatsFile, length: number, rng: Rng): RegimeState[] {
  const states: RegimeState[] = [];
  let state = pickWeighted(
    rng,
    STATES,
    STATES.map((s) => REGIME_TARGET[s]),
  );
  while (states.length < length) {
    const duration = Math.min(drawDuration(stats, state, rng), length - states.length);
    for (let i = 0; i < duration; i++) states.push(state);
    state = nextState(stats, state, rng);
  }
  return states;
}
