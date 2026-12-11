import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { CANDLES } from '@/config/world';
import { createReturns } from '@/engine/correlation';
import type { StatsFile } from '@/engine/statsSchema';
import { attemptSeed, generateWorld } from '@/engine/world';
import { exportWorld, FIELDS, manifestOf, STATE_CODES, toLittleEndian } from './worldExport';

const stats: StatsFile = fixture;
const LENGTH = CANDLES.history + CANDLES.game;

describe('exportWorld', () => {
  it('같은 시드면 바이트 단위로 같은 결과가 나온다', () => {
    const a = exportWorld(stats, 7);
    const b = exportWorld(stats, 7);
    expect(toLittleEndian(b.ohlcv)).toEqual(toLittleEndian(a.ohlcv));
    expect(toLittleEndian(b.market)).toEqual(toLittleEndian(a.market));
    expect(JSON.stringify(b.summary)).toBe(JSON.stringify(a.summary));
  });

  it('ohlcv는 [코인][필드][칸] 순서로 세계의 캔들과 같다', () => {
    const { ohlcv, summary } = exportWorld(stats, 3);
    const world = generateWorld(stats, 3, 'none');
    expect(ohlcv).toHaveLength(world.coins.length * FIELDS.length * LENGTH);
    const wrong: string[] = [];
    world.candles.forEach((candles, coinId) =>
      FIELDS.forEach((field, f) =>
        candles.forEach((c, t) => {
          if (ohlcv[(coinId * FIELDS.length + f) * LENGTH + t] !== c[field]) {
            wrong.push(`${coinId}/${field}/${t}`);
          }
        }),
      ),
    );
    expect(wrong).toEqual([]);
    expect(summary.attempt).toBe(world.attempt);
    expect(summary.crash).toEqual(world.crash);
    expect(summary.events.map((e) => e.id)).toEqual(world.events.map((e) => e.id));
  });

  it('상태와 시장 수익률은 세계를 만든 시드의 수익률 뼈대와 같다', () => {
    const { summary, market } = exportWorld(stats, 11);
    const world = generateWorld(stats, 11, 'none');
    const paths = createReturns(stats, world.coins, attemptSeed(11, world.attempt));
    expect(summary.states).toHaveLength(LENGTH);
    expect(summary.mood).toBe(paths.mood);
    expect(summary.states).toBe(paths.states.map((s) => STATE_CODES[s]).join(''));
    expect(Array.from(market)).toEqual(paths.market);
  });

  it('요약에 이름·티커·소개와 일시정지 가격을 넣지 않는다', () => {
    const { summary } = exportWorld(stats, 5);
    for (const coin of summary.coins) {
      expect(Object.keys(coin)).not.toContain('name');
      expect(Object.keys(coin)).not.toContain('ticker');
      expect(Object.keys(coin)).not.toContain('intro');
    }
    for (const event of summary.events) expect(Object.keys(event)).not.toContain('pausePrices');
  });
});

describe('toLittleEndian', () => {
  it('float64를 리틀 엔디안 8바이트씩 쓴다', () => {
    const bytes = toLittleEndian(Float64Array.of(1, -0.5));
    expect(Array.from(bytes)).toEqual([0, 0, 0, 0, 0, 0, 0xf0, 0x3f, 0, 0, 0, 0, 0, 0, 0xe0, 0xbf]);
  });
});

describe('manifestOf', () => {
  it('바이너리 파일의 모양과 세계 요약을 적는다', () => {
    const worlds = [exportWorld(stats, 1).summary, exportWorld(stats, 2).summary];
    const manifest = manifestOf(stats, 10, worlds);
    expect(manifest.files.ohlcv.shape).toEqual([2, 10, FIELDS.length, LENGTH]);
    expect(manifest.files.market.shape).toEqual([2, LENGTH]);
    expect(manifest.schemaVersion).toBe(stats.schemaVersion);
    expect(manifest.worlds.map((w) => w.seed)).toEqual([1, 2]);
  });
});
