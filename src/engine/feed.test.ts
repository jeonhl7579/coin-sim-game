import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { CANDLES, SUBSTEPS } from '@/config/world';
import { createFeed, partialCandle, tickPosition } from './feed';
import type { StatsFile } from './statsSchema';
import { generateWorld } from './world';

const stats: StatsFile = fixture;
const world = generateWorld(stats, 7);
const feed = createFeed(world);
const TICKS = CANDLES.game * SUBSTEPS;
const tick = fc.integer({ min: 0, max: TICKS - 1 });
const coin = fc.integer({ min: 0, max: 9 });

describe('tickPosition', () => {
  it('틱 → 캔들 칸 번호와 세부 단계', () => {
    expect(tickPosition(0)).toEqual({ candle: CANDLES.history, substep: 1 });
    expect(tickPosition(SUBSTEPS - 1)).toEqual({ candle: CANDLES.history, substep: SUBSTEPS });
    expect(tickPosition(SUBSTEPS)).toEqual({ candle: CANDLES.history + 1, substep: 1 });
    expect(tickPosition(TICKS - 1)).toEqual({
      candle: CANDLES.history + CANDLES.game - 1,
      substep: SUBSTEPS,
    });
  });

  it.each([-1, TICKS, 1.5, NaN])('범위 밖이거나 정수가 아니면 오류 (%s)', (t) => {
    expect(() => tickPosition(t)).toThrow(RangeError);
  });
});

describe('createFeed', () => {
  it('틱 수는 본게임 캔들 × 세부 단계', () => {
    expect(feed.tickCount).toBe(TICKS);
  });

  it('과거 구간은 세계의 첫 100캔들', () => {
    world.candles.forEach((candles, id) => {
      expect(feed.history(id)).toEqual(candles.slice(0, CANDLES.history));
    });
  });

  it('가격은 그 틱의 세부 단계 가격', () => {
    fc.assert(
      fc.property(coin, tick, (id, t) => {
        const { candle, substep } = tickPosition(t);
        expect(feed.price(id, t)).toBe(world.candles[id]![candle]!.substeps[substep - 1]);
      }),
    );
  });

  it('진행 중인 캔들: 시가 그대로, 종가 = 현재가, 고가·저가는 지금까지의 최대·최소', () => {
    fc.assert(
      fc.property(coin, tick, (id, t) => {
        const c = feed.candle(id, t);
        const { candle, substep } = tickPosition(t);
        const full = world.candles[id]![candle]!;
        expect(c.open).toBe(full.open);
        expect(c.close).toBe(feed.price(id, t));
        expect(c.substeps).toHaveLength(substep);
        expect(c.high).toBe(Math.max(c.open, ...c.substeps));
        expect(c.low).toBe(Math.min(c.open, ...c.substeps));
        expect(c.volume).toBeCloseTo((full.volume * substep) / SUBSTEPS, 6);
      }),
    );
  });

  it('캔들의 마지막 틱이면 완성된 캔들과 같다', () => {
    fc.assert(
      fc.property(coin, fc.integer({ min: 0, max: CANDLES.game - 1 }), (id, k) => {
        expect(feed.candle(id, k * SUBSTEPS + SUBSTEPS - 1)).toEqual(
          world.candles[id]![CANDLES.history + k],
        );
      }),
    );
  });

  it('캔들 안에서 고가는 줄지 않고 저가는 늘지 않는다', () => {
    const full = world.candles[4]![CANDLES.history + 10]!;
    for (let j = 1; j < SUBSTEPS; j++) {
      expect(partialCandle(full, j + 1).high).toBeGreaterThanOrEqual(partialCandle(full, j).high);
      expect(partialCandle(full, j + 1).low).toBeLessThanOrEqual(partialCandle(full, j).low);
    }
  });

  it('없는 코인이면 오류', () => {
    expect(() => feed.price(10, 0)).toThrow(RangeError);
    expect(() => feed.candle(-1, 0)).toThrow(RangeError);
    expect(() => feed.history(10)).toThrow(RangeError);
  });
});
