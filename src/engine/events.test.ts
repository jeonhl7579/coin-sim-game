import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import {
  COIN_EVENT_TYPES,
  EVENT_SCHEDULE,
  EVENT_SHOCK,
  MARKET_EVENT_TYPES,
  PROPAGATION,
  PROPAGATION_FALLBACK,
} from '@/config/events';
import { CANDLES, SUBSTEPS } from '@/config/world';
import { buildCandles } from './candles';
import { createCoins } from './coinFactory';
import { createReturns } from './correlation';
import {
  DEFAULT_EVENT_SETTINGS,
  checkScheduleGap,
  createEvents,
  drawEvent,
  drawsPerEvent,
  resolvePropagation,
  scaleShock,
  scheduleEvents,
  splitShock,
} from './events';
import type { PropagationParams } from './events';
import { quantileAt } from './quantile';
import { createRng, deriveSeed } from './rng';
import type { StatsFile } from './statsSchema';
import type { CoinSpec, EventPlan, GameEvent, Jump } from './types';

const stats: StatsFile = fixture;
const seed = fc.integer({ min: 0, max: 2 ** 32 - 1 });
const FIRST = CANDLES.history;
const LAST = CANDLES.history + CANDLES.game - 1;

function close(a: number, b: number, tol = 1e-12): boolean {
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
}

/** 시드 0..n−1의 코인과 이벤트 (통계 검사용) */
const SAMPLE = Array.from({ length: 1500 }, (_, s) => {
  const coins = createCoins(stats, s);
  return { coins, plan: createEvents(stats, coins, s) };
});
const ALL = SAMPLE.flatMap(({ coins, plan }) => plan.events.map((event) => ({ coins, event })));
const COIN_EVENTS = ALL.filter(({ event }) => event.scope === 'coin');

describe('resolvePropagation', () => {
  it('통계에 키가 있으면 통계 값을 쓴다', () => {
    const p = resolvePropagation(stats);
    expect(p.probability).toEqual(stats.propagation.probability);
    expect(p.scope).toEqual(stats.propagation.scope);
    expect(p.delay).toEqual(stats.propagation.delay);
    expect(p.strength).toEqual(stats.propagation.strength);
    expect(p.opposite).toBe(stats.propagation.opposite);
  });

  it('키가 없으면 config 대체값으로 채운다 (D-75)', () => {
    const p = resolvePropagation({ ...stats, propagation: { probability: { leader: 0.9 } } });
    expect(p.probability).toEqual({ ...PROPAGATION_FALLBACK.probability, leader: 0.9 });
    expect(p.scope).toEqual(PROPAGATION_FALLBACK.scope);
    expect(p.delay).toEqual(PROPAGATION_FALLBACK.delay);
    expect(p.strength).toEqual(PROPAGATION_FALLBACK.strength);
    expect(p.opposite).toBe(PROPAGATION_FALLBACK.opposite);
  });

  it('대체값은 지금 통계 값과 같다', () => {
    expect(resolvePropagation({ ...stats, propagation: {} })).toEqual(resolvePropagation(stats));
  });
});

describe('scheduleEvents', () => {
  it('횟수는 범위 안, 위치는 본게임 안이고 서로 최소 간격 이상 떨어진다', () => {
    fc.assert(
      fc.property(seed, (s) => {
        const ks = scheduleEvents(createRng(s));
        expect(ks.length).toBeGreaterThanOrEqual(EVENT_SCHEDULE.count.min);
        expect(ks.length).toBeLessThanOrEqual(EVENT_SCHEDULE.count.max);
        expect(ks[0]).toBeGreaterThanOrEqual(1);
        expect(ks.at(-1)).toBeLessThanOrEqual(CANDLES.game);
        ks.slice(1).forEach((k, i) => {
          expect(k - ks[i]!).toBeGreaterThanOrEqual(EVENT_SCHEDULE.minGap);
        });
      }),
    );
  });

  it('가능한 배치를 모두 같은 비율로 고른다 (8캔들, 2개, 간격 3이면 15가지)', () => {
    const rng = createRng(7);
    const counts = new Map<string, number>();
    const N = 30_000;
    for (let i = 0; i < N; i++) {
      const key = scheduleEvents(rng, 8, { min: 2, max: 2 }, 3).join(',');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(15);
    for (const [key, c] of counts) {
      const [a, b] = key.split(',').map(Number);
      expect(b! - a!).toBeGreaterThanOrEqual(3);
      expect(Math.abs(c / N - 1 / 15)).toBeLessThan(0.01);
    }
  });

  it('간격을 지켜 둘 수 없으면 오류', () => {
    expect(() => scheduleEvents(createRng(1), 10, { min: 3, max: 3 }, 5)).toThrow(RangeError);
  });

  it('끝 캔들도 고른다 (간격 1이면 모든 캔들)', () => {
    const rng = createRng(3);
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++)
      scheduleEvents(rng, 5, { min: 1, max: 1 }, 1).forEach((k) => seen.add(k));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('이벤트 횟수가 범위 안에서 고르게 나온다', () => {
    const counts = new Map<number, number>();
    for (const { plan } of SAMPLE) {
      counts.set(plan.events.length, (counts.get(plan.events.length) ?? 0) + 1);
    }
    const kinds = EVENT_SCHEDULE.count.max - EVENT_SCHEDULE.count.min + 1;
    expect(counts.size).toBe(kinds);
    for (const c of counts.values())
      expect(Math.abs(c / SAMPLE.length - 1 / kinds)).toBeLessThan(0.04);
  });
});

describe('splitShock, scaleShock', () => {
  it('둘로 나눈 충격의 첫 단계는 절반, 누적은 원래 충격', () => {
    fc.assert(
      fc.property(fc.double({ min: -0.99, max: 5, noNaN: true }), (shock) => {
        const [a, b] = splitShock(shock);
        expect(a).toBe(shock / 2);
        expect(close((1 + a) * (1 + b), 1 + shock)).toBe(true);
      }),
    );
  });

  it('배율 1은 그대로, 0은 0, 음수는 반대 방향이고 결과는 −1보다 크다', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -0.99, max: 5, noNaN: true }),
        // 게임의 배율은 세기(p95 이하) × β라 2.2 안팎이다. 아주 큰 배율은 부동소수점에서 −1로 반올림된다
        fc.double({ min: -5, max: 5, noNaN: true }),
        (shock, factor) => {
          expect(close(scaleShock(shock, 1), shock)).toBe(true);
          expect(scaleShock(shock, 0) === 0).toBe(true);
          const r = scaleShock(shock, factor);
          expect(r).toBeGreaterThan(-1);
          if (Math.abs(shock) > 1e-9 && Math.abs(factor) > 1e-9) {
            expect(Math.sign(r)).toBe(Math.sign(shock) * Math.sign(factor));
          }
        },
      ),
    );
  });

  it('10% 안팎에서는 단순 곱과 거의 같다', () => {
    expect(scaleShock(0.1, 0.8)).toBeCloseTo(0.0792, 4);
  });
});

describe('checkScheduleGap (D-108)', () => {
  it('최소 간격이 최대 시차보다 크면 통과한다', () => {
    expect(() =>
      checkScheduleGap(EVENT_SCHEDULE.minGap, [...PROPAGATION_FALLBACK.delay]),
    ).not.toThrow();
    expect(() => checkScheduleGap(4, [0.4, 0.3, 0.2, 0.1])).not.toThrow();
  });

  it('최소 간격이 최대 시차 이하면 오류', () => {
    expect(() => checkScheduleGap(3, [0.4, 0.3, 0.2, 0.1])).toThrow(RangeError);
    expect(() => checkScheduleGap(2, [0.4, 0.3, 0.2, 0.1])).toThrow(RangeError);
  });

  it('통계의 시차가 최소 간격 이상으로 길면 세계를 만들지 않는다', () => {
    const delay = Array.from({ length: EVENT_SCHEDULE.minGap + 1 }, () => 1);
    const long = { ...stats, propagation: { ...stats.propagation, delay } };
    expect(() => createEvents(long, createCoins(long, 1), 1)).toThrow(RangeError);
  });
});

describe('createEvents', () => {
  it('같은 시드면 같은 결과', () => {
    fc.assert(
      fc.property(seed, (s) => {
        const coins = createCoins(stats, s);
        expect(createEvents(stats, coins, s)).toEqual(createEvents(stats, coins, s));
      }),
      { numRuns: 30 },
    );
  });

  it('이벤트 id는 순서대로, 칸 번호는 본게임 안', () => {
    for (const { plan } of SAMPLE) {
      plan.events.forEach((e, i) => {
        expect(e.id).toBe(i);
        expect(e.candle).toBeGreaterThanOrEqual(FIRST);
        expect(e.candle).toBeLessThanOrEqual(LAST);
      });
    }
  });

  it('시장 이벤트 비율은 1,000시간당 사건 수의 비율과 같다', () => {
    const coinRate = Object.entries(COIN_COUNT_BY_ARCHETYPE).reduce(
      (sum, [a, n]) =>
        sum +
        n * stats.archetypes[a as keyof typeof COIN_COUNT_BY_ARCHETYPE].shock.relativeFrequency,
      0,
    );
    const expected = stats.marketShock.ratePer1000h / (stats.marketShock.ratePer1000h + coinRate);
    const share = (ALL.length - COIN_EVENTS.length) / ALL.length;
    expect(Math.abs(share - expected)).toBeLessThan(0.02);
  });

  it('방향·종류·크기·세부 단계가 규칙과 맞다', () => {
    for (const { coins, event: e } of ALL) {
      const shockStats =
        e.scope === 'market'
          ? stats.marketShock
          : stats.archetypes[coins[e.sourceCoinId!]!.displayArchetype].shock;
      const types: readonly string[] = (
        e.scope === 'market' ? MARKET_EVENT_TYPES : COIN_EVENT_TYPES
      )[e.direction];
      expect(types).toContain(e.type);
      expect(Math.sign(e.shock)).toBe(e.direction === 'up' ? 1 : -1);
      const q = shockStats[e.direction];
      const size = Math.abs(e.shock) / DEFAULT_EVENT_SETTINGS.scale;
      expect(size).toBeGreaterThanOrEqual(q.v[0]! - 1e-12);
      expect(size).toBeLessThanOrEqual(q.v.at(-1)! + 1e-12);
      expect(e.substep).toBeGreaterThanOrEqual(EVENT_SHOCK.substep.min);
      expect(e.substep).toBeLessThanOrEqual(EVENT_SHOCK.substep.max);
    }
    expect(EVENT_SHOCK.substep.max).toBeLessThan(SUBSTEPS);
  });

  it('개별 코인 이벤트의 상승 비율은 성격별 upShare의 평균과 같다', () => {
    const expected =
      COIN_EVENTS.reduce(
        (sum, { coins, event: e }) =>
          sum + stats.archetypes[coins[e.sourceCoinId!]!.displayArchetype].shock.upShare,
        0,
      ) / COIN_EVENTS.length;
    const up =
      COIN_EVENTS.filter(({ event }) => event.direction === 'up').length / COIN_EVENTS.length;
    expect(Math.abs(up - expected)).toBeLessThan(0.02);
  });

  it('시장 이벤트는 코인마다 (1 + 충격)^β − 1이고 전파가 없다', () => {
    for (const { coins, event: e } of ALL) {
      if (e.scope !== 'market') continue;
      expect(e.sourceCoinId).toBeNull();
      expect(e.propagation).toBeNull();
      expect(e.marketShocks).toEqual(coins.map((c) => scaleShock(e.shock, c.beta)));
    }
  });

  it('전파 비율은 min(1, 성격별 확률 × 종류 가중치)의 평균과 같다', () => {
    const prop = resolvePropagation(stats);
    let expected = 0;
    let observed = 0;
    for (const { coins, event: e } of COIN_EVENTS) {
      const w = PROPAGATION.typeWeight[e.type as keyof typeof PROPAGATION.typeWeight];
      expected += Math.min(1, prop.probability[coins[e.sourceCoinId!]!.displayArchetype] * w);
      if (e.propagation) observed++;
      else expect(e.marketShocks).toBeNull();
    }
    expect(Math.abs(observed - expected) / COIN_EVENTS.length).toBeLessThan(0.02);
  });

  it('전파 대상: 1~9개, 자기 자신 제외, 겹침 없음, id 순서', () => {
    for (const { event: e } of COIN_EVENTS) {
      if (!e.propagation) continue;
      const ids = e.propagation.targets.map((t) => t.coinId);
      expect(ids.length).toBeGreaterThanOrEqual(1);
      expect(ids.length).toBeLessThanOrEqual(9);
      expect(ids).not.toContain(e.sourceCoinId);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toEqual([...ids].sort((a, b) => a - b));
    }
  });

  it('시차·세기·영향 없음·반대 방향 비율이 설정과 통계를 따른다', () => {
    const prop = resolvePropagation(stats);
    const propagated = COIN_EVENTS.map(({ event }) => event.propagation).filter((p) => p !== null);
    const delays = [0, 0, 0, 0];
    for (const p of propagated) {
      delays[p.delay]!++;
      expect(p.strength).toBeGreaterThanOrEqual(prop.strength.v[0]!);
      expect(p.strength).toBeLessThanOrEqual(
        quantileAt(prop.strength, PROPAGATION.strengthMaxQuantile) + 1e-12,
      );
    }
    delays.forEach((c, d) => {
      expect(Math.abs(c / propagated.length - prop.delay[d]!)).toBeLessThan(0.03);
    });
    const targets = propagated.flatMap((p) => p.targets);
    const none = targets.filter((t) => t.result === 'none').length;
    const opposite = targets.filter((t) => t.result === 'opposite').length;
    expect(Math.abs(none / targets.length - PROPAGATION.noEffect)).toBeLessThan(0.02);
    expect(Math.abs(opposite / (targets.length - none) - prop.opposite)).toBeLessThan(0.02);
  });

  it('받는 충격 = (1 + 원래 충격)^(±세기 × β) − 1, 도착 시점과 버림이 규칙과 맞다', () => {
    for (const { coins, event: e } of COIN_EVENTS) {
      if (!e.propagation) continue;
      const { delay, strength } = e.propagation;
      for (const t of e.propagation.targets) {
        const sign = t.result === 'opposite' ? -1 : 1;
        expect(t.shock).toBe(
          t.result === 'none' ? 0 : scaleShock(e.shock, sign * strength * coins[t.coinId]!.beta),
        );
        expect(t.candle).toBe(e.candle + delay);
        expect(t.dropped).toBe(t.candle > LAST);
        if (delay === 0) expect(t.substep).toBe(e.substep + 1);
        expect(t.substep).toBeGreaterThanOrEqual(1);
        expect(t.substep).toBeLessThanOrEqual(SUBSTEPS);
      }
    }
  });

  it('점프는 이벤트 기록에서 다시 만든 것과 같다', () => {
    for (const { coins, plan } of SAMPLE.slice(0, 300)) {
      expect(plan.jumps).toEqual(jumpsFromEvents(coins, plan.events));
    }
  });

  it('설정값을 바꿔도 이벤트 위치·종류·크기·전파 여부는 그대로다 (난수 개수 고정)', () => {
    fc.assert(
      fc.property(seed, (s) => {
        const coins = createCoins(stats, s);
        const a = createEvents(stats, coins, s, { ...DEFAULT_EVENT_SETTINGS, noEffect: 0 });
        const b = createEvents(stats, coins, s, { ...DEFAULT_EVENT_SETTINGS, noEffect: 1 });
        expect(skeleton(a)).toEqual(skeleton(b));
        a.events.forEach((e, i) => {
          const t = b.events[i]!.propagation?.targets ?? [];
          expect(e.propagation?.targets.map((x) => x.coinId)).toEqual(
            e.propagation ? t.map((x) => x.coinId) : undefined,
          );
          expect(e.propagation?.targets.every((x) => x.result !== 'none') ?? true).toBe(true);
          expect(t.every((x) => x.result === 'none')).toBe(true);
        });
        // 전파가 늘어도 다음 이벤트의 종류·크기는 그대로다
        const always = createEvents(stats, coins, s, {
          ...DEFAULT_EVENT_SETTINGS,
          typeWeight: {
            hack: 99,
            tradingHalt: 99,
            investigation: 99,
            partnership: 99,
            listing: 99,
            upgrade: 99,
          },
        });
        expect(always.events.map(headline)).toEqual(a.events.map(headline));
        always.events.forEach((e) =>
          expect(e.scope === 'market' || e.propagation !== null).toBe(true),
        );
      }),
      { numRuns: 50 },
    );
  });

  it('이벤트 하나의 난수는 44개 (코인 10개)', () => {
    expect(drawsPerEvent(10)).toBe(44);
  });
});

describe('drawEvent: 마지막 캔들의 전파', () => {
  const coins = createCoins(stats, 11);
  /** 반드시 전파되고 9개 모두에 같은 시차로 */
  function forced(delay: number): PropagationParams {
    const d = [0, 0, 0, 0];
    d[delay] = 1;
    return {
      probability: { leader: 1, large: 1, mid: 1, small: 1 },
      scope: { p: [0, 1], v: [1, 1] },
      delay: d,
      strength: stats.propagation.strength!,
      opposite: 0,
    };
  }
  /** 개별 코인 이벤트가 나올 때까지 시드를 바꿔 뽑는다 */
  function coinEvent(prop: PropagationParams, candle: number) {
    for (let s = 0; ; s++) {
      const drawn = drawEvent(
        stats,
        coins,
        prop,
        { ...DEFAULT_EVENT_SETTINGS, noEffect: 0 },
        createRng(s),
        0,
        candle,
      );
      if (drawn.event.scope === 'coin') return drawn;
    }
  }

  it('600번째 캔들 뒤에 도착하면 기록만 하고 점프는 없다 (D-85)', () => {
    const drawn = coinEvent(forced(2), LAST - 1);
    const targets = drawn.event.propagation!.targets;
    expect(targets).toHaveLength(9);
    targets.forEach((t) => {
      expect(t.candle).toBe(LAST + 1);
      expect(t.dropped).toBe(true);
      expect(t.result).toBe('same');
    });
    expect(drawn.jumps.map((j) => j.coinId)).toEqual([
      drawn.event.sourceCoinId,
      drawn.event.sourceCoinId,
    ]);
  });

  it('마지막 캔들 안에 도착하면 반영한다', () => {
    const drawn = coinEvent(forced(1), LAST - 1);
    drawn.event.propagation!.targets.forEach((t) => {
      expect(t.candle).toBe(LAST);
      expect(t.dropped).toBe(false);
    });
    expect(drawn.jumps).toHaveLength(2 + 9);
  });

  it('즉시 전파는 같은 캔들의 다음 세부 단계', () => {
    const drawn = coinEvent(forced(0), LAST);
    for (const j of drawn.jumps.slice(2)) {
      expect(j.candle).toBe(LAST);
      expect(j.jump.substep).toBe(drawn.event.substep + 1);
    }
  });
});

describe('buildCandles와 연결', () => {
  it('점프를 넣은 가격은 모두 양수이고, 처음 발생한 코인은 s에서 절반·s+1에서 전부 반영된다', () => {
    fc.assert(
      fc.property(seed, (s) => {
        const coins = createCoins(stats, s);
        const paths = createReturns(stats, coins, s);
        const plan = createEvents(stats, coins, s);
        const build = (c: CoinSpec, jumps?: Map<number, Jump[]>) =>
          buildCandles(stats, c, paths, createRng(deriveSeed(s, `candles:${c.id}`)), jumps);
        const withJumps = coins.map((c) => build(c, plan.jumps[c.id]));
        const without = coins.map((c) => build(c));
        const bad = withJumps.flatMap((candles) =>
          candles.flatMap((c) => c.substeps.filter((p) => !(p > 0 && Number.isFinite(p)))),
        );
        expect(bad).toEqual([]);
        for (const e of plan.events) {
          const ids = e.scope === 'market' ? coins.map((c) => c.id) : [e.sourceCoinId!];
          for (const id of ids) {
            const shock = e.scope === 'market' ? e.marketShocks![id]! : e.shock;
            const a = withJumps[id]![e.candle]!;
            const b = without[id]![e.candle]!;
            const ratio = (j: number) => a.substeps[j]! / a.open / (b.substeps[j]! / b.open);
            if (e.substep >= 2) expect(close(ratio(e.substep - 2), 1, 1e-9)).toBe(true);
            expect(close(ratio(e.substep - 1), 1 + shock / 2, 1e-9)).toBe(true);
            expect(close(ratio(SUBSTEPS - 1), 1 + shock, 1e-9)).toBe(true);
          }
        }
      }),
      { numRuns: 10 },
    );
  });
});

const COIN_COUNT_BY_ARCHETYPE = { leader: 1, large: 2, mid: 3, small: 4 } as const;

function jumpsFromEvents(coins: readonly CoinSpec[], events: readonly GameEvent[]) {
  const maps = coins.map(() => new Map<number, Jump[]>());
  const add = (id: number, t: number, jump: Jump) => {
    const list = maps[id]!.get(t);
    if (list) list.push(jump);
    else maps[id]!.set(t, [jump]);
  };
  for (const e of events) {
    const split = (id: number, shock: number) => {
      const [a, b] = splitShock(shock);
      add(id, e.candle, { substep: e.substep, ret: a });
      add(id, e.candle, { substep: e.substep + 1, ret: b });
    };
    if (e.scope === 'market') e.marketShocks!.forEach((shock, id) => split(id, shock));
    else split(e.sourceCoinId!, e.shock);
    for (const t of e.propagation?.targets ?? []) {
      if (t.result !== 'none' && !t.dropped)
        add(t.coinId, t.candle, { substep: t.substep, ret: t.shock });
    }
  }
  return maps;
}

/** 전파 결과를 뺀 이벤트 뼈대 */
function skeleton(plan: EventPlan) {
  return plan.events.map((e) => ({
    ...headline(e),
    propagated: e.propagation !== null,
    delay: e.propagation?.delay,
    strength: e.propagation?.strength,
  }));
}

function headline(e: GameEvent) {
  return {
    candle: e.candle,
    substep: e.substep,
    type: e.type,
    shock: e.shock,
    sourceCoinId: e.sourceCoinId,
  };
}
