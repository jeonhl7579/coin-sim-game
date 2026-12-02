// 숨은 폭락형의 고유 움직임 (F-09, D-72, D-77).
// 폭락 구간은 crash.segments × 폭락 변동성으로 만들고, 누적이 목표 하락 폭(drawdown 분위수)과
// 같아지도록 기울기를 보정한다. 막판 반등은 원래 고유 움직임에 같은 보정을 해 누적을 recovery로 맞춘다.
// 목표는 고유 움직임의 누적이다. 시장 몫(β × 시장)은 그대로 더한다 (통계의 정의와 같음).

import { CRASH_COIN } from '@/config/coins';
import { CANDLES } from '@/config/world';
import { sampleSegments } from './bootstrap';
import { quantileAt } from './quantile';
import type { Rng } from './rng';
import { randInt } from './rng';
import type { Quantiles, StatsFile } from './statsSchema';
import type { CrashPlan } from './types';

/** 본게임 k번째 캔들(1부터)의 경로 칸 번호 */
export function gameCandleIndex(k: number): number {
  return CANDLES.history + k - 1;
}

function randBetween(rng: Rng, range: { min: number; max: number }): number {
  return range.min + randInt(rng, range.max - range.min + 1);
}

/** 분위수 값이 0을 넘기 시작하는 위치 u (값이 모두 0 이하면 null) */
export function positiveFrom(q: Quantiles): number | null {
  const { p, v } = q;
  if (v[0]! > 0) return p[0]!;
  for (let i = 0; i + 1 < v.length; i++) {
    const v0 = v[i]!;
    const v1 = v[i + 1]!;
    if (v0 <= 0 && v1 > 0) return p[i]! + ((0 - v0) / (v1 - v0)) * (p[i + 1]! - p[i]!);
  }
  return null;
}

/** 폭락 시작, 목표 하락 폭, 막판 반등을 정한다 */
export function planCrash(stats: StatsFile, coinId: number, rng: Rng): CrashPlan {
  const { drawdown, recovery } = stats.archetypes.crash;
  const start = gameCandleIndex(randBetween(rng, CRASH_COIN.start));
  const target = quantileAt(drawdown, rng.next());
  let rebound: CrashPlan['rebound'] = null;
  if (rng.next() < CRASH_COIN.rebound.probability) {
    const reboundStart = gameCandleIndex(randBetween(rng, CRASH_COIN.rebound.start));
    const from = positiveFrom(recovery);
    const to = CRASH_COIN.rebound.maxQuantile;
    const u = rng.next();
    if (from !== null && from < to) {
      rebound = { start: reboundStart, recovery: quantileAt(recovery, from + (to - from) * u) };
    }
  }
  return { coinId, start, drawdown: target, rebound };
}

/**
 * 수익률 묶음의 누적이 target이 되도록 기울기를 보정한다.
 * 로그 수익률마다 같은 상수를 더하므로 모양(오르내림의 순서와 상대 크기)은 그대로다.
 * 수익률이 −1 이하이면 NaN이 되고, 세계 생성의 비정상 시세 검사(3.6)가 다시 만든다.
 */
export function tiltToTarget(returns: readonly number[], target: number): number[] {
  if (returns.length === 0) return [];
  const logSum = returns.reduce((sum, r) => sum + Math.log1p(r), 0);
  const factor = Math.exp((Math.log1p(target) - logSum) / returns.length);
  return returns.map((r) => (1 + r) * factor - 1);
}

/** 원래 고유 움직임에 폭락 구간과 막판 반등을 넣은 새 배열을 돌려준다 */
export function applyCrash(
  idio: readonly number[],
  plan: CrashPlan,
  crashVolatility: number,
  stats: StatsFile,
  rng: Rng,
): number[] {
  const out = [...idio];
  const end = plan.rebound ? plan.rebound.start : idio.length;
  const raw = sampleSegments(stats.archetypes.crash.segments, end - plan.start, rng).map(
    (z) => z * crashVolatility,
  );
  tiltToTarget(raw, plan.drawdown).forEach((r, i) => (out[plan.start + i] = r));
  if (plan.rebound) {
    const { start, recovery } = plan.rebound;
    tiltToTarget(idio.slice(start), recovery).forEach((r, i) => (out[start + i] = r));
  }
  return out;
}
