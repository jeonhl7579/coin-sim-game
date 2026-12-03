import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { bootstrapPath } from './bootstrap';
import { createMarketPath } from './market';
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
