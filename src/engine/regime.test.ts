import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { REGIME_TARGET } from '@/config/market';
import { createRegimes, expectedValue, sidewaysExit } from './regime';
import { createRng } from './rng';
import type { RegimeState, StatsFile } from './statsSchema';

const stats: StatsFile = fixture;
const seed = fc.integer({ min: 0, max: 2 ** 32 - 1 });
const STATES = ['bull', 'bear', 'sideways'] as const;

/** 상태가 바뀌는 지점의 (이전, 다음) 쌍 */
function transitions(states: readonly RegimeState[]): string[] {
  const out: string[] = [];
  for (let t = 1; t < states.length; t++) {
    if (states[t] !== states[t - 1]) out.push(`${states[t - 1]}>${states[t]}`);
  }
  return out;
}

describe('expectedValue', () => {
  it('선형 보간한 분포의 평균', () => {
    expect(expectedValue({ p: [0, 1], v: [0, 2] })).toBe(1);
    expect(expectedValue({ p: [0, 0.5, 1], v: [0, 0, 4] })).toBe(1);
  });

  it('통계의 평균 지속 시간 (상승 164.9, 하락 198.1, 횡보 160.0캔들)', () => {
    const d = stats.regimes.duration;
    expect(expectedValue(d.bull)).toBeCloseTo(164.9, 1);
    expect(expectedValue(d.bear)).toBeCloseTo(198.1, 1);
    expect(expectedValue(d.sideways)).toBeCloseTo(160.0, 1);
  });
});

describe('sidewaysExit', () => {
  it('상승·하락 목표가 같으면 평균 지속 시간에 반비례 (지금 통계로 상승 0.546)', () => {
    const exit = sidewaysExit(stats);
    expect(exit.bull + exit.bear).toBeCloseTo(1, 12);
    expect(exit.bull).toBeCloseTo(0.5457, 4);
  });
});

describe('createRegimes', () => {
  it('길이가 정확하고, 통계에서 일어나지 않는 전환(상승 → 하락)이 없다', () => {
    expect(stats.regimes.switch.bull.bear).toBe(0);
    fc.assert(
      fc.property(seed, fc.integer({ min: 1, max: 1500 }), (s, length) => {
        const states = createRegimes(stats, length, createRng(s));
        expect(states).toHaveLength(length);
        for (const st of states) expect(STATES).toContain(st);
        expect(transitions(states)).not.toContain('bull>bear');
      }),
    );
  });

  it('같은 난수면 같은 상태 순서', () => {
    expect(createRegimes(stats, 700, createRng(7))).toEqual(
      createRegimes(stats, 700, createRng(7)),
    );
  });

  it('첫 상태는 목표 비율에서 뽑는다 (시드 3,000개)', () => {
    const first = { bull: 0, bear: 0, sideways: 0 };
    for (let s = 0; s < 3000; s++) first[createRegimes(stats, 1, createRng(s))[0]!]++;
    for (const st of STATES) {
      expect(Math.abs(first[st] / 3000 - REGIME_TARGET[st])).toBeLessThan(0.03);
    }
  });

  it('장기 비율: 상승과 하락 시간이 비슷하고 횡보는 목표 근처 (시드 1,000개 × 700캔들)', () => {
    const count = { bull: 0, bear: 0, sideways: 0 };
    for (let s = 0; s < 1000; s++) {
      for (const st of createRegimes(stats, 700, createRng(s))) count[st]++;
    }
    expect(count.bull / count.bear).toBeGreaterThan(0.9);
    expect(count.bull / count.bear).toBeLessThan(1.1);
    expect(Math.abs(count.sideways / 700_000 - REGIME_TARGET.sideways)).toBeLessThan(0.03);
  });

  it('상승·하락이 끝난 뒤는 통계의 switch를 따른다', () => {
    // 하락이 끝나면 늘 상승으로 가는 통계
    const bearToBull: StatsFile = {
      ...stats,
      regimes: {
        ...stats.regimes,
        switch: { ...stats.regimes.switch, bear: { bull: 1, sideways: 0 } },
      },
    };
    for (let s = 0; s < 50; s++) {
      for (const tr of transitions(createRegimes(bearToBull, 3000, createRng(s)))) {
        expect(tr).not.toBe('bear>sideways');
      }
    }
  });
});
