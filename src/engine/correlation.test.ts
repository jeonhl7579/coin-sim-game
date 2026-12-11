import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { CANDLES } from '@/config/world';
import { bootstrapPath } from './bootstrap';
import { createCoins } from './coinFactory';
import { combineReturns, createReturns } from './correlation';
import { createMarketPath, drawMarketMood } from './market';
import { createRng, deriveSeed } from './rng';
import type { StatsFile } from './statsSchema';
import type { CoinSpec } from './types';

const stats: StatsFile = fixture;
const seed = fc.integer({ min: 0, max: 2 ** 32 - 1 });
const LENGTH = CANDLES.history + CANDLES.game;

function cumulative(returns: readonly number[]): number {
  return returns.reduce((p, r) => p * (1 + r), 1) - 1;
}

/** 폭락형이 있는 첫 시드 */
function seedWithCrash(from = 0): number {
  let s = from;
  while (!createCoins(stats, s).some((c) => c.archetype === 'crash')) s++;
  return s;
}

describe('combineReturns', () => {
  it('β × 시장 + 고유 (섹터 0)', () => {
    expect(combineReturns(1.5, [0.01, -0.02], [0.003, 0])).toEqual([1.5 * 0.01 + 0.003, -0.03]);
  });
});

describe('createReturns', () => {
  it('과거 + 본게임 길이, 코인 수익률 = β × 시장 + 고유, 모든 값이 유한하고 −1보다 크다', () => {
    fc.assert(
      fc.property(seed, (s) => {
        const coins = createCoins(stats, s);
        const r = createReturns(stats, coins, s);
        expect(r.states).toHaveLength(LENGTH);
        expect(r.market).toHaveLength(LENGTH);
        expect(r.coins).toHaveLength(10);
        // 값이 7,000개라 expect를 칸마다 부르지 않고 어긋난 칸만 모은다
        const wrong: string[] = [];
        coins.forEach((coin, i) => {
          expect(r.idio[i]).toHaveLength(LENGTH);
          r.coins[i]!.forEach((x, t) => {
            if (x !== coin.beta * r.market[t]! + r.idio[i]![t]!) wrong.push(`합성 ${i}:${t}`);
            if (!Number.isFinite(x) || x <= -1) wrong.push(`범위 ${i}:${t} = ${x}`);
          });
        });
        expect(wrong).toEqual([]);
      }),
    );
  });

  it('같은 시드와 통계면 같은 결과', () => {
    fc.assert(
      fc.property(seed, (s) => {
        const coins = createCoins(stats, s);
        expect(createReturns(stats, coins, s)).toEqual(createReturns(stats, coins, s));
      }),
    );
  });

  it('폭락형이 있을 때만 계획이 있고, 폭락 구간 고유 누적이 목표와 같다', () => {
    fc.assert(
      fc.property(seed, (s) => {
        const coins = createCoins(stats, s);
        const r = createReturns(stats, coins, s);
        const crashCoin = coins.find((c) => c.archetype === 'crash');
        if (!crashCoin) {
          expect(r.crash).toBeNull();
          return;
        }
        expect(r.crash?.coinId).toBe(crashCoin.id);
        const plan = r.crash!;
        const end = plan.rebound ? plan.rebound.start : LENGTH;
        expect(cumulative(r.idio[plan.coinId]!.slice(plan.start, end))).toBeCloseTo(
          plan.drawdown,
          9,
        );
      }),
    );
  });

  it('폭락형이 있어도 다른 코인과 시장, 폭락 전 구간은 그대로 (코인마다 난수 흐름이 따로)', () => {
    const s = seedWithCrash();
    const coins = createCoins(stats, s);
    const withoutCrash: CoinSpec[] = coins.map((c) =>
      c.archetype === 'crash' ? { ...c, archetype: c.displayArchetype, crashVolatility: null } : c,
    );
    const a = createReturns(stats, coins, s);
    const b = createReturns(stats, withoutCrash, s);
    const plan = a.crash!;
    expect(b.crash).toBeNull();
    expect(a.states).toEqual(b.states);
    expect(a.market).toEqual(b.market);
    coins.forEach((c, i) => {
      if (c.id === plan.coinId) {
        expect(a.idio[i]!.slice(0, plan.start)).toEqual(b.idio[i]!.slice(0, plan.start));
      } else {
        expect(a.coins[i]).toEqual(b.coins[i]);
      }
    });
  });

  it('코인마다 고유 움직임이 다르다', () => {
    const coins = createCoins(stats, 11);
    const r = createReturns(stats, coins, 11);
    expect(new Set(r.idio.map((row) => row.join())).size).toBe(10);
  });

  it('시장 분위기 배율: 판마다 하나를 뽑아 시장과 고유 움직임에 곱한다', () => {
    const s = 11;
    const coins = createCoins(stats, s);
    const r = createReturns(stats, coins, s);
    expect(r.mood).toBe(drawMarketMood(createRng(deriveSeed(s, 'mood'))));
    const market = createMarketPath(stats, r.states, createRng(deriveSeed(s, 'market')));
    expect(r.market).toEqual(market.map((x) => x * r.mood));
    const coin = coins.find((c) => c.archetype !== 'crash')!;
    const z = bootstrapPath(
      r.states,
      stats.archetypes[coin.displayArchetype].segments,
      createRng(deriveSeed(s, `paths:${coin.id}`)),
    );
    expect(r.idio[coin.id]).toEqual(z.map((x, t) => x * coin.volatility[r.states[t]!] * r.mood));
  });
});
