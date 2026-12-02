import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { CRASH_COIN } from '@/config/coins';
import { CANDLES } from '@/config/world';
import { applyCrash, gameCandleIndex, planCrash, positiveFrom, tiltToTarget } from './crash';
import { quantileAt } from './quantile';
import { createRng } from './rng';
import type { StatsFile } from './statsSchema';
import type { CrashPlan } from './types';

const stats: StatsFile = fixture;
const seed = fc.integer({ min: 0, max: 2 ** 32 - 1 });
const LENGTH = CANDLES.history + CANDLES.game;

function cumulative(returns: readonly number[]): number {
  return returns.reduce((p, r) => p * (1 + r), 1) - 1;
}

/** 작은 무작위 고유 움직임 */
function noise(s: number, length = LENGTH): number[] {
  const rng = createRng(s);
  return Array.from({ length }, () => (rng.next() - 0.5) * 0.04);
}

describe('gameCandleIndex', () => {
  it('본게임 1번째 캔들은 과거 구간 바로 뒤, 600번째는 마지막 칸', () => {
    expect(gameCandleIndex(1)).toBe(CANDLES.history);
    expect(gameCandleIndex(CANDLES.game)).toBe(LENGTH - 1);
  });
});

describe('positiveFrom', () => {
  it('값이 0을 넘기 시작하는 위치 (선형 보간)', () => {
    expect(positiveFrom({ p: [0, 0.5, 1], v: [-1, -0.5, 0.5] })).toBeCloseTo(0.75, 12);
    expect(positiveFrom({ p: [0, 1], v: [0.1, 0.2] })).toBe(0);
    expect(positiveFrom({ p: [0, 1], v: [-0.2, 0] })).toBeNull();
  });

  it('통계 recovery는 중앙값 바로 위에서 양수가 된다', () => {
    const from = positiveFrom(stats.archetypes.crash.recovery)!;
    expect(from).toBeGreaterThan(0.5);
    expect(from).toBeLessThan(0.75);
    expect(quantileAt(stats.archetypes.crash.recovery, from)).toBeCloseTo(0, 12);
  });
});

describe('tiltToTarget', () => {
  it('누적이 목표와 같고, 캔들마다 같은 배율만 곱한다 (모양 유지)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: -0.5, max: 0.5, noNaN: true }), { minLength: 1, maxLength: 600 }),
        fc.double({ min: -0.9, max: 2, noNaN: true }),
        (returns, target) => {
          const tilted = tiltToTarget(returns, target);
          expect(tilted).toHaveLength(returns.length);
          expect(cumulative(tilted)).toBeCloseTo(target, 9);
          const ratio = (1 + tilted[0]!) / (1 + returns[0]!);
          tilted.forEach((r, i) => expect((1 + r) / (1 + returns[i]!)).toBeCloseTo(ratio, 9));
        },
      ),
    );
  });

  it('빈 배열은 빈 배열', () => {
    expect(tiltToTarget([], -0.5)).toEqual([]);
  });
});

describe('planCrash', () => {
  const dd = stats.archetypes.crash.drawdown.v;
  const maxRecovery = quantileAt(stats.archetypes.crash.recovery, CRASH_COIN.rebound.maxQuantile);

  it('시작·하락 폭·반등이 설정 범위 안', () => {
    fc.assert(
      fc.property(seed, (s) => {
        const plan = planCrash(stats, 3, createRng(s));
        expect(plan.coinId).toBe(3);
        expect(plan.start).toBeGreaterThanOrEqual(gameCandleIndex(CRASH_COIN.start.min));
        expect(plan.start).toBeLessThanOrEqual(gameCandleIndex(CRASH_COIN.start.max));
        expect(plan.drawdown).toBeGreaterThanOrEqual(Math.min(...dd));
        expect(plan.drawdown).toBeLessThanOrEqual(Math.max(...dd));
        if (plan.rebound) {
          const { start, recovery } = plan.rebound;
          expect(start).toBeGreaterThanOrEqual(gameCandleIndex(CRASH_COIN.rebound.start.min));
          expect(start).toBeLessThanOrEqual(gameCandleIndex(CRASH_COIN.rebound.start.max));
          expect(recovery).toBeGreaterThanOrEqual(0);
          expect(recovery).toBeLessThanOrEqual(maxRecovery);
        }
      }),
    );
  });

  it('반등 비율이 설정값 근처 (시드 2,000개)', () => {
    let rebounds = 0;
    for (let s = 0; s < 2000; s++) if (planCrash(stats, 0, createRng(s)).rebound) rebounds++;
    expect(Math.abs(rebounds / 2000 - CRASH_COIN.rebound.probability)).toBeLessThan(0.03);
  });

  it('recovery에 양수 구간이 없으면 반등하지 않는다', () => {
    const noPositive: StatsFile = {
      ...stats,
      archetypes: {
        ...stats.archetypes,
        crash: { ...stats.archetypes.crash, recovery: { p: [0, 1], v: [-0.3, -0.1] } },
      },
    };
    for (let s = 0; s < 100; s++) expect(planCrash(noPositive, 0, createRng(s)).rebound).toBeNull();
  });
});

describe('applyCrash', () => {
  it('폭락 구간 누적 = 목표 하락 폭, 반등 구간 누적 = 반등 크기, 시작 전은 그대로', () => {
    fc.assert(
      fc.property(seed, (s) => {
        const idio = noise(s);
        const plan = planCrash(stats, 0, createRng(s));
        const out = applyCrash(idio, plan, 0.0127, stats, createRng(s + 1));
        const end = plan.rebound ? plan.rebound.start : LENGTH;
        expect(out).toHaveLength(LENGTH);
        expect(out.slice(0, plan.start)).toEqual(idio.slice(0, plan.start));
        expect(cumulative(out.slice(plan.start, end))).toBeCloseTo(plan.drawdown, 9);
        if (plan.rebound) {
          expect(cumulative(out.slice(end))).toBeCloseTo(plan.rebound.recovery, 9);
        }
      }),
    );
  });

  it('반등이 없으면 폭락 구간이 경로 끝까지', () => {
    const plan: CrashPlan = { coinId: 0, start: 300, drawdown: -0.6, rebound: null };
    const out = applyCrash(noise(1), plan, 0.0127, stats, createRng(2));
    expect(cumulative(out.slice(300))).toBeCloseTo(-0.6, 9);
  });

  it('반등 구간은 원래 고유 움직임의 모양을 유지한다', () => {
    const idio = noise(5);
    const plan: CrashPlan = {
      coinId: 0,
      start: 200,
      drawdown: -0.7,
      rebound: { start: 600, recovery: 0.3 },
    };
    const out = applyCrash(idio, plan, 0.0127, stats, createRng(6));
    const ratio = (1 + out[600]!) / (1 + idio[600]!);
    for (let t = 600; t < LENGTH; t++) expect((1 + out[t]!) / (1 + idio[t]!)).toBeCloseTo(ratio, 9);
  });
});
