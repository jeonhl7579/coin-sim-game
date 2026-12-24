import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { PRICE_TICK, VOLUME, WICK_TAIL } from '@/config/candles';
import { CANDLES, SUBSTEPS } from '@/config/world';
import {
  applyPriceTick,
  brownianBridge,
  buildCandles,
  candleVolatility,
  fitWick,
  maxWiggle,
  roundToTick,
  tailCompressedQuantile,
  tickOf,
  wickOf,
} from './candles';
import { createCoins } from './coinFactory';
import { createReturns } from './correlation';
import { createRng, deriveSeed } from './rng';
import type { StatsFile } from './statsSchema';
import type { Candle, CoinSpec, Jump, ReturnPaths } from './types';

const stats: StatsFile = fixture;
const seed = fc.integer({ min: 0, max: 2 ** 32 - 1 });
const LENGTH = CANDLES.history + CANDLES.game;

function world(s: number): { coins: CoinSpec[]; paths: ReturnPaths } {
  const coins = createCoins(stats, s);
  return { coins, paths: createReturns(stats, coins, s) };
}

function candlesOf(s: number, id: number, jumps?: Map<number, Jump[]>): Candle[] {
  const { coins, paths } = world(s);
  return buildCandles(stats, coins[id]!, paths, createRng(deriveSeed(s, `candles:${id}`)), jumps);
}

function relClose(a: number, b: number, tol = 1e-12): boolean {
  return Math.abs(a - b) <= tol * Math.max(Math.abs(a), Math.abs(b));
}

describe('tailCompressedQuantile', () => {
  const q = { p: [0, 0.5, 0.95, 1], v: [0, 1, 2, 102] };

  it('p95까지는 선형 보간 그대로', () => {
    expect(tailCompressedQuantile(q, 0.5, 0.02)).toBe(1);
    expect(tailCompressedQuantile(q, 0.95, 0.02)).toBe(2);
  });

  it('p95 위는 최대값까지 차이의 tailShare까지만 잇는다', () => {
    expect(tailCompressedQuantile(q, 1, 0.02)).toBeCloseTo(4, 12);
    expect(tailCompressedQuantile(q, 0.975, 0.02)).toBeCloseTo(3, 12);
  });

  it('격자가 1칸뿐이면 그 값', () => {
    expect(tailCompressedQuantile({ p: [0.5], v: [7] }, 0.9, 0.02)).toBe(7);
  });
});

describe('brownianBridge와 fitWick', () => {
  it('다리는 길이 steps이고 마지막 값은 0', () => {
    const bridge = brownianBridge(createRng(1), SUBSTEPS);
    expect(bridge).toHaveLength(SUBSTEPS);
    expect(bridge[SUBSTEPS - 1]).toBe(0);
  });

  it('목표 꼬리에 정확히 맞춘다 (저가 하한에 걸리면 목표 이하)', () => {
    fc.assert(
      fc.property(
        seed,
        fc.double({ min: -0.3, max: 0.3, noNaN: true }),
        fc.double({ min: 0, max: 0.3, noNaN: true }),
        (s, r, target) => {
          const bridge = brownianBridge(createRng(s), SUBSTEPS);
          const lc = Math.log1p(r);
          const k = fitWick(lc, bridge, target);
          const open = 1;
          const prices = bridge.map((b, j) => Math.exp(((j + 1) / SUBSTEPS) * lc + k * b));
          const close = 1 + r;
          const high = Math.max(open, close, ...prices);
          const low = Math.min(open, close, ...prices);
          const wick = wickOf({ open, high, low, close });
          if (k < maxWiggle(lc, bridge, WICK_TAIL.minLowRatio)) expect(wick).toBeCloseTo(target, 9);
          else expect(wick).toBeLessThanOrEqual(target);
        },
      ),
      // 하한에 걸려 목표보다 조금 짧은 경우 (로컬에서 찾은 반례)
      { examples: [[3444062775, -0.24608071087396954, 0.2999999999999997]] },
    );
  });

  it('목표가 0이면 흔들림도 0', () => {
    expect(fitWick(0.01, brownianBridge(createRng(2), SUBSTEPS), 0)).toBe(0);
  });

  it('맞출 수 없는 큰 목표에서도 세부 단계 가격은 시가 × minLowRatio 이상 (D-132)', () => {
    fc.assert(
      fc.property(
        seed,
        fc.double({ min: -0.3, max: 0.3, noNaN: true }),
        fc.double({ min: 0, max: 50, noNaN: true }),
        (s, r, target) => {
          const bridge = brownianBridge(createRng(s), SUBSTEPS);
          const lc = Math.log1p(r);
          const k = fitWick(lc, bridge, target);
          expect(k).toBeLessThanOrEqual(maxWiggle(lc, bridge, WICK_TAIL.minLowRatio));
          const low = Math.min(
            ...bridge.map((b, j) => Math.exp(((j + 1) / SUBSTEPS) * lc + k * b)),
          );
          expect(low).toBeGreaterThanOrEqual(WICK_TAIL.minLowRatio * (1 - 1e-12));
        },
      ),
      { numRuns: 500 },
    );
  });

  it('하한에 걸리지 않으면 예전 결과와 같다 (하한 0이면 상한 없음)', () => {
    const bridge = brownianBridge(createRng(5), SUBSTEPS);
    expect(maxWiggle(0.01, bridge, 0)).toBe(Infinity);
    expect(fitWick(0.01, bridge, 0.02)).toBe(fitWick(0.01, bridge, 0.02, 0));
  });
});

describe('buildCandles: 모양', () => {
  it('시가 = 직전 종가, 마지막 세부 단계 = 종가 = 시가 × (1 + 수익률), 고가·저가 = 시가와 세부 단계의 최대·최소', () => {
    fc.assert(
      fc.property(seed, fc.integer({ min: 0, max: 9 }), (s, id) => {
        const { coins, paths } = world(s);
        const coin = coins[id]!;
        const candles = buildCandles(stats, coin, paths, createRng(s));
        expect(candles).toHaveLength(LENGTH);
        const wrong: string[] = [];
        let prevClose = coin.startPrice;
        candles.forEach((c, t) => {
          if (c.open !== prevClose) wrong.push(`시가 ${t}`);
          if (c.substeps.length !== SUBSTEPS) wrong.push(`세부 단계 수 ${t}`);
          if (c.close !== c.substeps[SUBSTEPS - 1]) wrong.push(`종가 ${t}`);
          if (!relClose(c.close, c.open * (1 + paths.coins[id]![t]!))) wrong.push(`수익률 ${t}`);
          if (c.high !== Math.max(c.open, ...c.substeps)) wrong.push(`고가 ${t}`);
          if (c.low !== Math.min(c.open, ...c.substeps)) wrong.push(`저가 ${t}`);
          if (!(c.low > 0) || !(c.volume > 0)) wrong.push(`양수 ${t}`);
          prevClose = c.close;
        });
        expect(wrong).toEqual([]);
      }),
    );
  });

  it('같은 시드면 같은 캔들', () => {
    expect(candlesOf(3, 0)).toEqual(candlesOf(3, 0));
  });
});

describe('buildCandles: 꼬리', () => {
  it('캔들마다 꼬리 ÷ 1시간 변동성이 통계 범위 안 (p95 위는 압축한 최대값까지)', () => {
    fc.assert(
      fc.property(seed, fc.integer({ min: 0, max: 9 }), (s, id) => {
        const { coins, paths } = world(s);
        const coin = coins[id]!;
        const candles = buildCandles(stats, coin, paths, createRng(s));
        const wrong: number[] = [];
        candles.forEach((c, t) => {
          const q = stats.archetypes[coin.displayArchetype].wick[paths.states[t]!];
          const max = tailCompressedQuantile(q, 1, WICK_TAIL.tailShare);
          const w = wickOf(c) / candleVolatility(stats, coin, paths, t);
          if (w < -1e-9 || w > max + 1e-6) wrong.push(t);
        });
        expect(wrong).toEqual([]);
      }),
    );
  });

  it('많은 캔들의 꼬리 분포가 통계의 p25·p50·p75와 맞는다', () => {
    const ratios: number[] = [];
    for (let s = 0; s < 40; s++) {
      const { coins, paths } = world(s);
      for (const coin of coins) {
        if (coin.displayArchetype !== 'small' || coin.archetype === 'crash') continue;
        buildCandles(stats, coin, paths, createRng(s * 10 + coin.id)).forEach((c, t) => {
          if (paths.states[t] === 'sideways') {
            ratios.push(wickOf(c) / candleVolatility(stats, coin, paths, t));
          }
        });
      }
    }
    ratios.sort((a, b) => a - b);
    const q = stats.archetypes.small.wick.sideways;
    for (const [i, p] of [
      [3, 0.25],
      [4, 0.5],
      [5, 0.75],
    ] as const) {
      const measured = ratios[Math.floor(p * ratios.length)]!;
      expect(Math.abs(measured - q.v[i]!) / q.v[i]!).toBeLessThan(0.05);
    }
  });

  it('폭락 구간의 1시간 변동성은 폭락 변동성으로 계산한다 (시장 분위기 배율 곱함)', () => {
    let s = 0;
    while (!createCoins(stats, s).some((c) => c.archetype === 'crash')) s++;
    const { coins, paths } = world(s);
    const plan = paths.crash!;
    const coin = coins[plan.coinId]!;
    const state = paths.states[plan.start]!;
    const marketPart = coin.beta * stats.market.volatility[state];
    expect(candleVolatility(stats, coin, paths, plan.start)).toBe(
      Math.hypot(marketPart, coin.crashVolatility!) * paths.mood,
    );
    const before = paths.states[plan.start - 1]!;
    expect(candleVolatility(stats, coin, paths, plan.start - 1)).toBe(
      Math.hypot(coin.beta * stats.market.volatility[before], coin.volatility[before]) * paths.mood,
    );
  });
});

describe('buildCandles: 점프', () => {
  it('점프 앞의 세부 단계는 그대로, 점프부터는 (1 + 점프)배, 뒤 캔들의 모양은 같은 비율', () => {
    fc.assert(
      fc.property(
        seed,
        fc.integer({ min: 100, max: 690 }),
        fc.integer({ min: 1, max: SUBSTEPS }),
        fc.double({ min: -0.4, max: 0.6, noNaN: true }),
        (s, t, substep, ret) => {
          const plain = candlesOf(s, 0);
          const jumped = candlesOf(s, 0, new Map([[t, [{ substep, ret }]]]));
          const a = plain[t]!;
          const b = jumped[t]!;
          b.substeps.forEach((p, j) => {
            const expected = j < substep - 1 ? a.substeps[j]! : a.substeps[j]! * (1 + ret);
            expect(relClose(p, expected)).toBe(true);
          });
          expect(b.high).toBe(Math.max(b.open, ...b.substeps));
          expect(b.low).toBe(Math.min(b.open, ...b.substeps));
          // 다음 캔들: 시가가 (1 + 점프)배이고 난수가 밀리지 않아 모양이 같다
          const next = t + 1;
          expect(
            relClose(
              jumped[next]!.close / jumped[next]!.open,
              plain[next]!.close / plain[next]!.open,
            ),
          ).toBe(true);
          expect(relClose(jumped[next]!.open, plain[next]!.open * (1 + ret))).toBe(true);
        },
      ),
      { numRuns: 30 },
    );
  });

  it('점프 두 개(절반 + 나머지)는 누적으로 곱해진다', () => {
    const plain = candlesOf(5, 2)[300]!;
    const jumped = candlesOf(
      5,
      2,
      new Map([
        [
          300,
          [
            { substep: 4, ret: 0.05 },
            { substep: 5, ret: 0.05 },
          ],
        ],
      ]),
    )[300]!;
    expect(relClose(jumped.substeps[3]!, plain.substeps[3]! * 1.05)).toBe(true);
    expect(relClose(jumped.close, plain.close * 1.05 * 1.05)).toBe(true);
  });

  it('세부 단계가 범위 밖이면 오류', () => {
    for (const substep of [0, SUBSTEPS + 1, 1.5]) {
      expect(() => candlesOf(1, 0, new Map([[200, [{ substep, ret: 0.1 }]]]))).toThrow(RangeError);
    }
  });
});

describe('buildCandles: 거래량', () => {
  it('변동 폭이 1σ 근처인 캔들의 거래대금 중앙값이 기준 거래대금 ±10%', () => {
    const values: number[] = [];
    for (let s = 0; s < 60; s++) {
      const { coins, paths } = world(s);
      for (const coin of coins) {
        if (coin.displayArchetype !== 'mid') continue;
        buildCandles(stats, coin, paths, createRng(s * 10 + coin.id)).forEach((c, t) => {
          const range = (c.high - c.low) / c.open / candleVolatility(stats, coin, paths, t);
          if (range > 0.9 && range < 1.1) values.push(c.volume * c.close);
        });
      }
    }
    values.sort((a, b) => a - b);
    const median = values[Math.floor(values.length / 2)]!;
    expect(Math.abs(median / VOLUME.baseValue.mid - 1)).toBeLessThan(0.1);
  });

  it('변동 폭이 큰 캔들일수록 거래대금이 크다', () => {
    const { coins, paths } = world(8);
    const coin = coins[0]!;
    const rows = buildCandles(stats, coin, paths, createRng(8)).map((c, t) => ({
      range: (c.high - c.low) / c.open / candleVolatility(stats, coin, paths, t),
      value: c.volume * c.close,
    }));
    rows.sort((a, b) => a.range - b.range);
    const mean = (xs: { value: number }[]) => xs.reduce((s, x) => s + x.value, 0) / xs.length;
    expect(mean(rows.slice(-200))).toBeGreaterThan(mean(rows.slice(0, 200)));
  });
});

describe('호가 단위 모드', () => {
  it('가격대별 호가 단위', () => {
    expect(tickOf(3_000_000)).toBe(1000);
    expect(tickOf(1_000_000)).toBe(500);
    expect(tickOf(999_999)).toBe(50);
    expect(tickOf(50)).toBe(0.01);
    expect(tickOf(0.5)).toBe(0.0001);
    expect(tickOf(0)).toBe(0.0001);
    expect(PRICE_TICK.defaultMode).toBe('none');
  });

  it('반올림한 값은 호가 단위의 배수이고, 0이 되지 않는다', () => {
    expect(roundToTick(1234.6)).toBe(1235);
    expect(roundToTick(0.12345)).toBe(0.1235);
    expect(roundToTick(0.00001)).toBe(0.0001);
    expect(roundToTick(1_999_800)).toBe(2_000_000);
  });

  it("'none'이면 그대로, 'tick'이면 모든 가격이 호가 단위 배수이고 실수 가격과 반 단위 이내, 거래량은 같다", () => {
    fc.assert(
      fc.property(seed, fc.integer({ min: 0, max: 9 }), (s, id) => {
        const raw = candlesOf(s, id);
        expect(applyPriceTick(raw, 'none')).toEqual(raw);
        const ticked = applyPriceTick(raw, 'tick');
        const wrong: string[] = [];
        ticked.forEach((c, t) => {
          const r = raw[t]!;
          c.substeps.forEach((p, j) => {
            const tick = tickOf(p);
            if (Math.abs(p / tick - Math.round(p / tick)) > 1e-6) wrong.push(`배수 ${t}:${j}`);
            if (!(p > 0)) wrong.push(`양수 ${t}:${j}`);
            const original = r.substeps[j]!;
            if (p !== tickOf(0) && Math.abs(p - original) > tickOf(original) / 2 + 1e-9) {
              wrong.push(`차이 ${t}:${j}`);
            }
          });
          if (c.open !== (t === 0 ? roundToTick(r.open) : ticked[t - 1]!.close))
            wrong.push(`시가 ${t}`);
          if (c.high !== Math.max(c.open, ...c.substeps)) wrong.push(`고가 ${t}`);
          if (c.low !== Math.min(c.open, ...c.substeps)) wrong.push(`저가 ${t}`);
          if (c.volume !== r.volume) wrong.push(`거래량 ${t}`);
        });
        expect(wrong).toEqual([]);
      }),
    );
  });
});
