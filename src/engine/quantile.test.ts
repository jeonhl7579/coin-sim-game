import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { quantileAt } from './quantile';
import type { StatsFile } from './statsSchema';

const stats: StatsFile = fixture;
const q = { p: [0, 0.5, 1], v: [10, 20, 40] };

describe('quantileAt', () => {
  it('격자 위의 값은 그대로, 사이는 선형 보간', () => {
    expect(quantileAt(q, 0)).toBe(10);
    expect(quantileAt(q, 0.5)).toBe(20);
    expect(quantileAt(q, 1)).toBe(40);
    expect(quantileAt(q, 0.25)).toBeCloseTo(15);
    expect(quantileAt(q, 0.75)).toBeCloseTo(30);
  });

  it('범위 밖의 u는 양 끝 값', () => {
    expect(quantileAt(q, -0.1)).toBe(10);
    expect(quantileAt(q, 1.1)).toBe(40);
  });

  it('p가 같은 칸이 있어도 값을 돌려준다', () => {
    expect(quantileAt({ p: [0, 0.5, 0.5, 1], v: [1, 2, 3, 4] }, 0.5)).toBe(2);
  });

  it('p와 v의 길이가 다르거나 비어 있으면 오류', () => {
    expect(() => quantileAt({ p: [0, 1], v: [1] }, 0.5)).toThrow(RangeError);
    expect(() => quantileAt({ p: [], v: [] }, 0.5)).toThrow(RangeError);
  });

  it('통계 분위수에서 u가 커지면 값도 작아지지 않는다', () => {
    const pools = [
      stats.archetypes.small.beta,
      stats.archetypes.mid.volatility.bear,
      stats.propagation.strength!,
      stats.marketShock.down,
    ];
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (a, b) => {
          const [lo, hi] = a <= b ? [a, b] : [b, a];
          for (const pool of pools) {
            expect(quantileAt(pool, lo)).toBeLessThanOrEqual(quantileAt(pool, hi));
          }
        },
      ),
    );
  });
});
