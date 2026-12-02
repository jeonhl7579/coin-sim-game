import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SEGMENT_LENGTH } from '@/config/market';
import { bootstrapPath, sampleSegments } from './bootstrap';
import { createRegimes } from './regime';
import { createRng } from './rng';
import fixture from '@tests/fixtures/stats.small.json';
import type { ByState, RegimeState, Segments, StatsFile } from './statsSchema';

const stats: StatsFile = fixture;
const seed = fc.integer({ min: 0, max: 2 ** 32 - 1 });

const OFFSET: ByState<number> = { bull: 0, bear: 100_000, sideways: 200_000 };

/** 값으로 출처를 알 수 있는 가짜 조각: 상태 오프셋 + 조각 번호 × 1000 + 조각 안 위치 */
function encodedPool(offset: number, count = 5, length = 36): Segments {
  return Array.from({ length: count }, (_, j) =>
    Array.from({ length }, (_, i) => offset + j * 1000 + i),
  );
}

const POOLS: ByState<Segments> = {
  bull: encodedPool(OFFSET.bull),
  bear: encodedPool(OFFSET.bear),
  sideways: encodedPool(OFFSET.sideways),
};

function stateOf(value: number): RegimeState {
  if (value >= OFFSET.sideways) return 'sideways';
  if (value >= OFFSET.bear) return 'bear';
  return 'bull';
}

describe('sampleSegments', () => {
  it('정확히 count개', () => {
    fc.assert(
      fc.property(seed, fc.integer({ min: 0, max: 300 }), (s, count) => {
        expect(sampleSegments(POOLS.bull, count, createRng(s))).toHaveLength(count);
      }),
    );
  });

  it('조각보다 긴 길이가 뽑히면 조각 길이까지만 쓴다', () => {
    // 길이 5짜리 조각뿐이면 늘 조각 전체(위치 0~4)를 쓴다
    const short = encodedPool(0, 3, 5);
    const out = sampleSegments(short, 100, createRng(3));
    out.forEach((v, t) => expect(v % 1000).toBe(t % 5));
  });

  it('빈 묶음이나 빈 조각이면 오류', () => {
    expect(() => sampleSegments([], 10, createRng(1))).toThrow(RangeError);
    expect(() => sampleSegments([[]], 10, createRng(1))).toThrow(RangeError);
  });
});

describe('bootstrapPath', () => {
  it('상태에 맞는 묶음에서 연속으로 잘라 쓰고, 조각 길이는 12~36, 상태가 바뀌면 자른다', () => {
    fc.assert(
      fc.property(seed, (s) => {
        const states = createRegimes(stats, 700, createRng(s));
        const path = bootstrapPath(states, POOLS, createRng(s + 1));
        expect(path).toHaveLength(700);
        path.forEach((v, t) => expect(stateOf(v)).toBe(states[t]));

        // 이어지는 값(같은 조각의 다음 위치)으로 묶은 덩어리. 조각 2개가 우연히 이어 붙어도
        // 한 조각(36) 안이므로 길이는 36을 넘지 않는다
        let from = 0;
        for (let t = 1; t <= path.length; t++) {
          const continues =
            t < path.length && path[t] === path[t - 1]! + 1 && states[t] === states[t - 1];
          if (continues) continue;
          const length = t - from;
          expect(length).toBeLessThanOrEqual(SEGMENT_LENGTH.max);
          const cutByState = t === path.length || states[t] !== states[t - 1];
          if (!cutByState) expect(length).toBeGreaterThanOrEqual(SEGMENT_LENGTH.min);
          from = t;
        }
      }),
    );
  });

  it('같은 난수면 같은 경로', () => {
    const states = createRegimes(stats, 700, createRng(9));
    expect(bootstrapPath(states, stats.market.segments, createRng(4))).toEqual(
      bootstrapPath(states, stats.market.segments, createRng(4)),
    );
  });
});
