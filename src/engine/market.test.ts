import { describe, expect, it } from 'vitest';
import { MARKET_MOOD } from '@/config/market';
import fixture from '@tests/fixtures/stats.small.json';
import { bootstrapPath } from './bootstrap';
import { createMarketPath, drawMarketMood } from './market';
import { createRegimes } from './regime';
import { createRng } from './rng';
import type { StatsFile } from './statsSchema';

const stats: StatsFile = fixture;

describe('createMarketPath', () => {
  it('시장 조각 × 그 캔들 상태의 시장 변동성', () => {
    const states = createRegimes(stats, 700, createRng(1));
    const market = createMarketPath(stats, states, createRng(2));
    const z = bootstrapPath(states, stats.market.segments, createRng(2));
    expect(market).toHaveLength(700);
    market.forEach((r, t) => {
      expect(r).toBe(z[t]! * stats.market.volatility[states[t]!]);
    });
  });
});

describe('drawMarketMood', () => {
  it('config 분포 안의 값을 난수 1개로 뽑는다', () => {
    const a = createRng(5);
    const b = createRng(5);
    const mood = drawMarketMood(a);
    b.next();
    expect(a.next()).toBe(b.next());
    expect(mood).toBeGreaterThanOrEqual(MARKET_MOOD.v[0]);
    expect(mood).toBeLessThanOrEqual(MARKET_MOOD.v[MARKET_MOOD.v.length - 1]!);
  });

  it('많이 뽑으면 중앙값은 config의 p50, 제곱평균은 1 근처 (평균 분산이 크게 바뀌지 않음)', () => {
    const rng = createRng(9);
    const draws = Array.from({ length: 20_000 }, () => drawMarketMood(rng)).sort((x, y) => x - y);
    expect(draws[10_000]!).toBeCloseTo(MARKET_MOOD.v[4], 1);
    const rms = Math.sqrt(draws.reduce((sum, m) => sum + m * m, 0) / draws.length);
    expect(rms).toBeGreaterThan(0.95);
    expect(rms).toBeLessThan(1.06); // 지금 분포는 약 1.055 (config/market.ts MARKET_MOOD)
  });
});
