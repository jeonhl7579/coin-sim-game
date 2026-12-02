import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { COIN_COMPOSITION } from '@/config/coins';
import { CANDLES, SUBSTEPS, WORLD_RETRY } from '@/config/world';
import { buildCandles } from './candles';
import { createReturns } from './correlation';
import { deriveSeed, createRng } from './rng';
import type { StatsFile } from './statsSchema';
import type { Candle, GameWorld } from './types';
import {
  attemptSeed,
  buildWorld,
  generateWorld,
  hashWorld,
  isValidWorld,
  withRetries,
} from './world';

const stats: StatsFile = fixture;
const LENGTH = CANDLES.history + CANDLES.game;

function close(a: number, b: number, tol = 1e-9): boolean {
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
}

/**
 * 기준값 스냅샷. 같은 시드라도 CPU가 다르면 Math.exp·log·cos 등의 마지막 자릿수가 달라
 * 세계를 비트 단위로 고정할 수 없다 (arm64와 x64에서 확인). 그래서 두 가지로 나눈다.
 * - 정확한 값: 난수의 정수 판정과 사칙연산만으로 정해지는 값 (이름, 성격, β, 폭락 계획, 이벤트, 전파 결과)
 * - 실수 합: exp·log·cos를 거친 가격·거래량·충격의 합을 유효숫자 8자리로 (기기 차이는 약 1e-14)
 * 엔진을 일부러 바꿔 값이 달라지면 `npx vitest -u`로 갱신하고 PR에 이유를 적는다 (CLAUDE.md).
 */
function snapshotOf(w: GameWorld) {
  const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
  const round = (x: number) => Number(x.toPrecision(8));
  return {
    attempt: w.attempt,
    coins: w.coins.map((c, i) => ({
      exact: [c.name, c.ticker, c.archetype, c.displayArchetype, c.beta],
      sums: [
        c.startPrice,
        sum(w.candles[i]!.flatMap((k) => k.substeps)),
        sum(w.candles[i]!.map((k) => k.volume)),
      ].map(round),
    })),
    crash: w.crash,
    events: w.events.map((e) => ({
      exact: {
        at: [e.candle, e.substep],
        kind: [e.scope, e.type, e.direction, e.sourceCoinId],
        shock: e.shock,
        propagation: e.propagation && {
          delay: e.propagation.delay,
          strength: e.propagation.strength,
          targets: e.propagation.targets.map((t) => [
            t.coinId,
            t.result,
            t.candle,
            t.substep,
            t.dropped,
          ]),
        },
      },
      sums: [
        sum(e.pausePrices),
        sum(e.marketShocks ?? []) + sum(e.propagation?.targets.map((t) => t.shock) ?? []),
      ].map(round),
    })),
  };
}

describe('generateWorld: 같은 시드면 같은 세계', () => {
  it.each([
    [1, 'none'],
    [42, 'none'],
    [2026, 'none'],
    [1, 'tick'],
  ] as const)('시드 %i, 호가 모드 %s의 기준값 (기기와 관계없이 같음)', (seed, mode) => {
    expect(snapshotOf(generateWorld(stats, seed, mode))).toMatchSnapshot();
  });

  it('같은 기기에서는 두 번 만들어도 비트 단위로 같다', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 32 - 1 }), (s) => {
        expect(hashWorld(generateWorld(stats, s))).toBe(hashWorld(generateWorld(stats, s)));
      }),
      { numRuns: 5 },
    );
  });

  it('시드가 다르면 다른 세계', () => {
    expect(hashWorld(generateWorld(stats, 1))).not.toBe(hashWorld(generateWorld(stats, 2)));
  });
});

describe('generateWorld: 불변식 (conventions 7장)', () => {
  const worlds = [3, 77, 4096, 123456789].map((s) => generateWorld(stats, s));

  it('시드·시도 횟수·통계 버전·호가 모드를 기록한다', () => {
    worlds.forEach((w, i) => {
      expect(w.seed).toBe([3, 77, 4096, 123456789][i]);
      expect(w.attempt).toBe(0);
      expect(w.schemaVersion).toBe(stats.schemaVersion);
      expect(w.priceTick).toBe('none');
    });
  });

  it('코인 구성과 폭락형', () => {
    for (const w of worlds) {
      expect(w.coins.map((c) => c.id)).toEqual([...Array(10).keys()]);
      for (const [a, n] of Object.entries(COIN_COMPOSITION)) {
        expect(w.coins.filter((c) => c.displayArchetype === a)).toHaveLength(n);
      }
      const crashCoins = w.coins.filter((c) => c.archetype === 'crash');
      expect(crashCoins.length).toBeLessThanOrEqual(1);
      expect(w.crash?.coinId ?? null).toBe(crashCoins[0]?.id ?? null);
    }
  });

  it('캔들: 700개, 가격 > 0, 고가·저가 = 세부 단계 최대·최소, 시가 = 직전 종가', () => {
    const bad: string[] = [];
    for (const w of worlds) {
      expect(isValidWorld(w)).toBe(true);
      w.candles.forEach((candles, id) => {
        expect(candles).toHaveLength(LENGTH);
        expect(candles[0]!.open).toBe(w.coins[id]!.startPrice);
        candles.forEach((c, t) => {
          if (c.substeps.length !== SUBSTEPS) bad.push(`${id}:${t} 세부 단계 수`);
          if (c.high !== Math.max(c.open, ...c.substeps)) bad.push(`${id}:${t} 고가`);
          if (c.low !== Math.min(c.open, ...c.substeps)) bad.push(`${id}:${t} 저가`);
          if (c.close !== c.substeps.at(-1)) bad.push(`${id}:${t} 종가`);
          if (t > 0 && c.open !== candles[t - 1]!.close) bad.push(`${id}:${t} 시가`);
        });
      });
    }
    expect(bad).toEqual([]);
  });

  it('이벤트는 본게임 안이고 일시정지 가격은 그 세부 단계의 가격이다', () => {
    for (const w of worlds) {
      for (const e of w.events) {
        expect(e.candle).toBeGreaterThanOrEqual(CANDLES.history);
        expect(e.candle).toBeLessThan(LENGTH);
        expect(e.pausePrices).toEqual(w.candles.map((c) => c[e.candle]!.substeps[e.substep - 1]!));
      }
    }
  });
});

describe('일시정지 가격 (FEATURES 2장 선택지와 체결 가격)', () => {
  /** 점프 없이 만든 캔들과 비교해, 이벤트 캔들 안에서 세부 단계 j까지 반영된 점프의 곱 */
  function jumpFactor(withJumps: Candle, without: Candle, j: number): number {
    return withJumps.substeps[j]! / withJumps.open / (without.substeps[j]! / without.open);
  }

  it.each([5, 31, 888])(
    '시드 %i: 처음 발생 코인은 절반, 즉시 전파 대상은 반영 전, 시장 이벤트는 모두 절반',
    (seed) => {
      const w = generateWorld(stats, seed);
      const paths = createReturns(stats, w.coins, seed);
      const without = w.coins.map((c) =>
        buildCandles(stats, c, paths, createRng(deriveSeed(seed, `candles:${c.id}`))),
      );
      let checked = 0;
      for (const e of w.events) {
        const s = e.substep - 1;
        const factor = (id: number) =>
          jumpFactor(w.candles[id]![e.candle]!, without[id]![e.candle]!, s);
        if (e.scope === 'market') {
          e.marketShocks!.forEach((shock, id) => {
            expect(close(factor(id), 1 + shock / 2)).toBe(true);
          });
        } else {
          expect(close(factor(e.sourceCoinId!), 1 + e.shock / 2)).toBe(true);
          for (const t of e.propagation?.targets ?? []) {
            if (t.candle === e.candle) expect(close(factor(t.coinId), 1)).toBe(true);
          }
        }
        checked++;
      }
      expect(checked).toBe(w.events.length);
    },
  );
});

describe('비정상 시세 (PT-11)', () => {
  const world = buildWorld(stats, 9, 'none');

  function broken(edit: (w: typeof world) => void) {
    const copy = structuredClone(world);
    edit(copy);
    return isValidWorld(copy);
  }

  it('가격·거래량이 0 이하이거나 NaN·무한대면 비정상', () => {
    expect(isValidWorld(world)).toBe(true);
    for (const bad of [0, -1, NaN, Infinity]) {
      expect(broken((w) => (w.candles[3]![150]!.substeps[4] = bad))).toBe(false);
      expect(broken((w) => (w.candles[0]![699]!.volume = bad))).toBe(false);
      expect(broken((w) => (w.candles[9]![0]!.open = bad))).toBe(false);
      expect(broken((w) => (w.events[0]!.pausePrices[2] = bad))).toBe(false);
    }
  });

  it('다시 만드는 시드는 요청한 시드에서 파생한다', () => {
    expect(attemptSeed(123, 0)).toBe(123);
    expect(attemptSeed(123, 1)).toBe(deriveSeed(123, 'retry:1'));
    expect(attemptSeed(123, 2)).toBe(deriveSeed(123, 'retry:2'));
  });

  it('n번째 시도에서 정상이면 그 결과와 attempt = n', () => {
    const seeds: number[] = [];
    const result = withRetries(
      7,
      (s) => (seeds.push(s), s),
      (s) => s === attemptSeed(7, 3),
    );
    expect(result).toEqual({ value: attemptSeed(7, 3), attempt: 3 });
    expect(seeds).toEqual([0, 1, 2, 3].map((n) => attemptSeed(7, n)));
  });

  it('다시 만들기를 maxRetries번 해도 비정상이면 오류', () => {
    let calls = 0;
    expect(() =>
      withRetries(
        7,
        () => calls++,
        () => false,
      ),
    ).toThrow(/다시 만들어도/);
    expect(calls).toBe(WORLD_RETRY.maxRetries + 1);
  });

  it('시장 변동성이 NaN인 통계는 모든 시도가 비정상이라 오류', () => {
    const bad: StatsFile = {
      ...stats,
      market: { ...stats.market, volatility: { bull: NaN, bear: NaN, sideways: NaN } },
    };
    expect(() => generateWorld(bad, 1)).toThrow(/다시 만들어도/);
  });
});

describe('생성 시간 (NFR-06, conventions 8장)', () => {
  it('세계 하나를 2초 안에 만든다 (기준 1초, CI 여유)', () => {
    const t0 = performance.now();
    const w: GameWorld = generateWorld(stats, 2026);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(w.candles).toHaveLength(10);
  });
});
