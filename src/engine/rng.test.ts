import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createRng, deriveSeed, pickWeighted, randInt, randNormal, randRange } from './rng';

const seed = fc.integer({ min: 0, max: 2 ** 32 - 1 });

function take(rng: { next(): number }, n: number): number[] {
  return Array.from({ length: n }, () => rng.next());
}

describe('createRng (mulberry32)', () => {
  it('알려진 값과 같다 (알고리즘이 바뀌면 모든 시드의 결과가 바뀐다)', () => {
    expect(take(createRng(1), 3)).toEqual([
      0.6270739405881613, 0.002735721180215478, 0.5274470399599522,
    ]);
  });

  it('같은 시드면 같은 수열이다', () => {
    fc.assert(
      fc.property(seed, (s) => {
        expect(take(createRng(s), 20)).toEqual(take(createRng(s), 20));
      }),
    );
  });

  it('값은 [0, 1) 안에 있다', () => {
    fc.assert(
      fc.property(seed, (s) => {
        for (const v of take(createRng(s), 200)) {
          expect(v >= 0 && v < 1).toBe(true);
        }
      }),
    );
  });

  it('시드는 부호 없는 32비트로 바꿔 쓴다', () => {
    expect(take(createRng(-1), 5)).toEqual(take(createRng(2 ** 32 - 1), 5));
  });
});

describe('deriveSeed', () => {
  it('같은 시드와 이름이면 같고, 부호 없는 32비트 정수다', () => {
    fc.assert(
      fc.property(seed, fc.string(), (s, label) => {
        const d = deriveSeed(s, label);
        expect(d).toBe(deriveSeed(s, label));
        expect(Number.isInteger(d) && d >= 0 && d < 2 ** 32).toBe(true);
      }),
    );
  });

  it('이름이나 시드가 다르면 다른 흐름이 된다', () => {
    const labels = ['regime', 'market', 'coins', 'names', 'paths', 'candles', 'events', 'news'];
    const seeds = new Set(labels.map((label) => deriveSeed(42, label)));
    expect(seeds.size).toBe(labels.length);
    expect(deriveSeed(1, 'paths')).not.toBe(deriveSeed(2, 'paths'));
    expect(take(createRng(deriveSeed(42, 'regime')), 5)).not.toEqual(
      take(createRng(deriveSeed(42, 'market')), 5),
    );
  });
});

describe('randInt, randRange', () => {
  it('randInt는 0 이상 n 미만의 정수다', () => {
    fc.assert(
      fc.property(seed, fc.integer({ min: 1, max: 1000 }), (s, n) => {
        const rng = createRng(s);
        for (let i = 0; i < 50; i++) {
          const v = randInt(rng, n);
          expect(Number.isInteger(v) && v >= 0 && v < n).toBe(true);
        }
      }),
    );
  });

  it('randInt는 n이 양의 정수가 아니면 오류다', () => {
    const rng = createRng(1);
    for (const n of [0, -1, 1.5, Number.NaN]) {
      expect(() => randInt(rng, n)).toThrow(RangeError);
    }
  });

  it('randRange는 [min, max) 안에 있다', () => {
    fc.assert(
      fc.property(
        seed,
        fc.double({ min: -1e6, max: 1e6, noNaN: true }),
        fc.double({ min: 1e-6, max: 1e6, noNaN: true }),
        (s, min, width) => {
          const v = randRange(createRng(s), min, min + width);
          expect(v >= min && v < min + width).toBe(true);
        },
      ),
    );
  });
});

describe('randNormal', () => {
  it('평균 약 0, 표준편차 약 1 (고정 시드, 표본 2만 개)', () => {
    const rng = createRng(7);
    const xs = Array.from({ length: 20000 }, () => randNormal(rng));
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
    expect(Math.abs(mean)).toBeLessThan(0.03);
    expect(Math.abs(sd - 1)).toBeLessThan(0.03);
    expect(xs.every(Number.isFinite)).toBe(true);
  });
});

describe('pickWeighted', () => {
  it('가중치에 비례해 고르고 가중치 0인 항목은 고르지 않는다', () => {
    const rng = createRng(3);
    const counts = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 30000; i++) {
      counts[pickWeighted(rng, ['a', 'b', 'c'] as const, [1, 3, 0])]++;
    }
    expect(counts.c).toBe(0);
    expect(counts.b / counts.a).toBeGreaterThan(2.8);
    expect(counts.b / counts.a).toBeLessThan(3.2);
  });

  it('항목이 없거나 개수가 다르거나 가중치가 잘못되면 오류다', () => {
    const rng = createRng(1);
    expect(() => pickWeighted(rng, [], [])).toThrow(RangeError);
    expect(() => pickWeighted(rng, ['a'], [1, 2])).toThrow(RangeError);
    expect(() => pickWeighted(rng, ['a', 'b'], [0, 0])).toThrow(RangeError);
    expect(() => pickWeighted(rng, ['a'], [-1])).toThrow(RangeError);
    expect(() => pickWeighted(rng, ['a'], [Number.NaN])).toThrow(RangeError);
    expect(() => pickWeighted(rng, ['a'], [Number.POSITIVE_INFINITY])).toThrow(RangeError);
  });

  it('난수가 1에 아주 가까워도 가중치가 0이 아닌 항목을 고른다', () => {
    const almostOne = { next: () => 1 - Number.EPSILON / 2 };
    expect(pickWeighted(almostOne, ['a', 'b', 'c'], [0.1, 0.2, 0])).toBe('b');
  });
});
