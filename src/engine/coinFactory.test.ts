import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { COIN_COMPOSITION, CRASH_COIN, START_PRICE_RANGE } from '@/config/coins';
import { createCoins } from './coinFactory';
import { normalizeName, realNameHash } from './realNames';
import type { StatsFile } from './statsSchema';
import type { CoinSpec } from './types';

const stats: StatsFile = fixture;
const seed = fc.integer({ min: 0, max: 2 ** 32 - 1 });
const STATES = ['bull', 'bear', 'sideways'] as const;

/** 가격에 쓰는 값만 (이름·티커·소개 제외) */
function numbers(coin: CoinSpec) {
  const { id, displayArchetype, archetype, beta, volatility, crashVolatility, startPrice } = coin;
  return { id, displayArchetype, archetype, beta, volatility, crashVolatility, startPrice };
}

function range(values: number[]): [number, number] {
  return [Math.min(...values), Math.max(...values)];
}

describe('createCoins: 구성 (F-09, conventions 7장)', () => {
  it('대장 1·대형 2·중형 3·소형·밈 4, 폭락형은 0~1개이고 소형·밈 또는 중형 자리를 대체', () => {
    fc.assert(
      fc.property(seed, (s) => {
        const coins = createCoins(stats, s);
        expect(coins).toHaveLength(10);
        expect(coins.map((c) => c.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
        for (const [archetype, count] of Object.entries(COIN_COMPOSITION)) {
          expect(coins.filter((c) => c.displayArchetype === archetype)).toHaveLength(count);
        }
        const crash = coins.filter((c) => c.archetype === 'crash');
        expect(crash.length).toBeLessThanOrEqual(1);
        for (const c of crash) {
          expect(['small', 'mid']).toContain(c.displayArchetype);
          expect(c.crashVolatility).not.toBeNull();
        }
        for (const c of coins) {
          if (c.archetype !== 'crash') {
            expect(c.archetype).toBe(c.displayArchetype);
            expect(c.crashVolatility).toBeNull();
          }
        }
      }),
    );
  });

  it('표시용 성격에 폭락형이 없다', () => {
    fc.assert(
      fc.property(seed, (s) => {
        for (const c of createCoins(stats, s)) {
          expect(c.displayArchetype).not.toBe('crash');
        }
      }),
    );
  });

  it('폭락형 등장 비율과 대체 자리 비율이 설정값 근처 (시드 2,000개)', () => {
    let withCrash = 0;
    let small = 0;
    for (let s = 0; s < 2000; s++) {
      const crash = createCoins(stats, s).find((c) => c.archetype === 'crash');
      if (crash) {
        withCrash++;
        if (crash.displayArchetype === 'small') small++;
      }
    }
    expect(Math.abs(withCrash / 2000 - CRASH_COIN.probability)).toBeLessThan(0.03);
    expect(Math.abs(small / withCrash - CRASH_COIN.slotWeights.small)).toBeLessThan(0.04);
  });

  it('화면 순서는 무작위다 (대장 코인의 자리가 시드마다 다름)', () => {
    const leaderPositions = new Set(
      Array.from({ length: 200 }, (_, s) =>
        createCoins(stats, s).findIndex((c) => c.displayArchetype === 'leader'),
      ),
    );
    expect(leaderPositions.size).toBe(10);
  });
});

describe('createCoins: 값', () => {
  it('시작 가격은 표시 성격의 범위, β·변동성은 원래 자리 성격의 분위수 범위 안', () => {
    fc.assert(
      fc.property(seed, (s) => {
        for (const c of createCoins(stats, s)) {
          const price = START_PRICE_RANGE[c.displayArchetype];
          expect(c.startPrice).toBeGreaterThanOrEqual(price.min);
          expect(c.startPrice).toBeLessThanOrEqual(price.max);
          const group = stats.archetypes[c.displayArchetype];
          const [bMin, bMax] = range(group.beta.v);
          expect(c.beta).toBeGreaterThanOrEqual(bMin);
          expect(c.beta).toBeLessThanOrEqual(bMax);
          for (const state of STATES) {
            const [vMin, vMax] = range(group.volatility[state].v);
            expect(c.volatility[state]).toBeGreaterThanOrEqual(vMin);
            expect(c.volatility[state]).toBeLessThanOrEqual(vMax);
          }
          if (c.crashVolatility !== null) {
            const [cMin, cMax] = range(stats.archetypes.crash.volatility.v);
            expect(c.crashVolatility).toBeGreaterThanOrEqual(cMin);
            expect(c.crashVolatility).toBeLessThanOrEqual(cMax);
          }
        }
      }),
    );
  });

  it('변동성 위치는 상태마다 따로 뽑는다 (상태 간 순위가 코인마다 같지 않음)', () => {
    // 위치가 같다면 모든 판에서 "횡보 순위 = 하락 순위"가 된다. 따로 뽑으면 어긋나는 판이 나온다.
    let differs = 0;
    for (let s = 0; s < 50; s++) {
      const smalls = createCoins(stats, s).filter((c) => c.displayArchetype === 'small');
      const order = (state: (typeof STATES)[number]) =>
        [...smalls].sort((a, b) => a.volatility[state] - b.volatility[state]).map((c) => c.id);
      if (order('sideways').join() !== order('bear').join()) differs++;
    }
    expect(differs).toBeGreaterThan(25);
  });

  it('이름과 티커는 판 안에서 겹치지 않는다', () => {
    fc.assert(
      fc.property(seed, (s) => {
        const coins = createCoins(stats, s);
        expect(new Set(coins.map((c) => normalizeName(c.name))).size).toBe(10);
        expect(new Set(coins.map((c) => c.ticker)).size).toBe(10);
      }),
    );
  });
});

describe('createCoins: 재현성과 실제 이름 거르기', () => {
  it('같은 시드와 통계면 같은 코인', () => {
    fc.assert(
      fc.property(seed, (s) => {
        expect(createCoins(stats, s)).toEqual(createCoins(stats, s));
      }),
    );
  });

  it('실제 이름·티커와 겹치는 후보는 버리고, 가격에 쓰는 숫자는 그대로', () => {
    const s = 12345;
    const original = createCoins(stats, s);
    const first = original[0]!;
    for (const banned of [first.name, first.ticker]) {
      const withReal: StatsFile = {
        ...stats,
        realNames: { ...stats.realNames, values: [realNameHash(banned)] },
      };
      const regenerated = createCoins(withReal, s);
      expect(regenerated[0]!.name).not.toBe(first.name);
      expect(regenerated.map(numbers)).toEqual(original.map(numbers));
    }
  });

  it('fixture의 실제 이름 해시와 겹치는 이름·티커가 없다', () => {
    const values = new Set(stats.realNames.values);
    fc.assert(
      fc.property(seed, (s) => {
        for (const c of createCoins(stats, s)) {
          expect(values.has(realNameHash(c.name))).toBe(false);
          expect(values.has(realNameHash(c.ticker))).toBe(false);
        }
      }),
    );
  });

  it('이름을 끝내 만들지 못하면 오류 (3글자 티커가 모두 실제 이름으로 막힌 경우)', () => {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const allTickers: number[] = [];
    for (const a of letters)
      for (const b of letters)
        for (const c of letters) {
          allTickers.push(realNameHash(a + b + c));
        }
    const blocked: StatsFile = { ...stats, realNames: { ...stats.realNames, values: allTickers } };
    expect(() => createCoins(blocked, 1)).toThrow('코인 이름을');
  });
});
