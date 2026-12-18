// 이벤트 생성기 (F-11, F-12, FR-19, FR-22). 기준: FEATURES 2장 "이벤트 전파", "선택지와 체결 가격".
// - 일정: 본게임 안에 6~10개, 서로 30캔들 이상 떨어지게 둔다. 그런 배치 중 하나를 균등하게 고른다.
// - 이벤트: 시장 / 개별 코인을 1,000시간당 사건 수로 고르고, 방향·크기는 그 급등락 통계에서 뽑는다.
//   충격은 세부 단계 s에서 절반, s+1에서 나머지를 반영한다 (일시정지 가격 = 절반 반영, PT-06).
// - 시장 이벤트: 코인마다 (1 + 시장 충격)^β − 1 (OVERVIEW 2장: 코인별 민감도에 비례).
// - 전파 (개별 코인만): 전파 여부·범위·시차·세기는 이벤트마다, 영향 없음·반대 방향은 받는 코인마다 정한다.
//   받는 충격 = (1 + 원래 충격)^(±세기 × β) − 1. 로그 수익률에서 곱해 가격이 0 이하로 가지 않는다.
//   즉시 전파는 s+1, 늦은 전파는 도착 캔들의 무작위 세부 단계에서 반영하고, 600번째 캔들 뒤 도착은 버린다 (D-85).
// 난수: 'events' 흐름. 일정을 뽑은 뒤 이벤트마다 같은 개수의 난수를 먼저 뽑아 두고 쓴다.
// 전파 여부나 결과가 달라져도 다음 이벤트의 난수가 밀리지 않는다.

import type { CoinEventType } from '@/config/events';
import {
  COIN_EVENT_TYPES,
  EVENT_SCHEDULE,
  EVENT_SHOCK,
  MARKET_EVENT_TYPES,
  PROPAGATION,
  PROPAGATION_FALLBACK,
} from '@/config/events';
import { CANDLES, SUBSTEPS } from '@/config/world';
import { gameCandleIndex } from './crash';
import { quantileAt } from './quantile';
import type { Rng } from './rng';
import { createRng, deriveSeed, pickWeighted, randInt } from './rng';
import type { Archetype, Quantiles, StatsFile } from './statsSchema';
import type { CoinSpec, EventPlan, GameEvent, Jump, PropagationTarget } from './types';

const ARCHETYPES: readonly Archetype[] = ['leader', 'large', 'mid', 'small'];

/** 통계 propagation에 config 대체값을 채운 전파 값 (D-75) */
export interface PropagationParams {
  probability: Record<Archetype, number>;
  scope: Quantiles;
  delay: number[];
  strength: Quantiles;
  opposite: number;
}

/** 이벤트 생성에 쓰는 설정값. 기본은 config이고, 테스트에서 바꿔 넣는다 */
export interface EventSettings {
  scale: number;
  noEffect: number;
  typeWeight: Record<CoinEventType, number>;
}

export const DEFAULT_EVENT_SETTINGS: EventSettings = {
  scale: EVENT_SHOCK.scale,
  noEffect: PROPAGATION.noEffect,
  typeWeight: PROPAGATION.typeWeight,
};

function copyQuantiles(q: { p: readonly number[]; v: readonly number[] }): Quantiles {
  return { p: [...q.p], v: [...q.v] };
}

export function resolvePropagation(stats: StatsFile): PropagationParams {
  const p = stats.propagation;
  const fb = PROPAGATION_FALLBACK;
  const probability = {} as Record<Archetype, number>;
  for (const a of ARCHETYPES) probability[a] = p.probability?.[a] ?? fb.probability[a];
  return {
    probability,
    scope: p.scope ?? copyQuantiles(fb.scope),
    delay: p.delay ?? [...fb.delay],
    strength: p.strength ?? copyQuantiles(fb.strength),
    opposite: p.opposite ?? fb.opposite,
  };
}

/**
 * 이벤트가 일어날 본게임 캔들 번호(1부터, 오름차순).
 * 횟수는 count 범위에서 균등하게, 위치는 서로 minGap 이상 떨어진 배치 전체에서 균등하게 고른다:
 * y_i = x_i − (minGap − 1)·i 로 바꾸면 [1, length − (minGap − 1)(n − 1)]에서 서로 다른 n개를 고르는 것과 같다.
 * 난수는 1 + n개 쓴다 (Floyd 표본 추출).
 */
export function scheduleEvents(
  rng: Rng,
  length: number = CANDLES.game,
  count: { min: number; max: number } = EVENT_SCHEDULE.count,
  minGap: number = EVENT_SCHEDULE.minGap,
): number[] {
  const n = count.min + randInt(rng, count.max - count.min + 1);
  const room = length - (minGap - 1) * (n - 1);
  if (room < n) {
    throw new RangeError(`scheduleEvents: ${length}캔들에 간격 ${minGap}으로 ${n}개를 둘 수 없다`);
  }
  const picked = new Set<number>();
  for (let j = room - n + 1; j <= room; j++) {
    const x = 1 + randInt(rng, j);
    picked.add(picked.has(x) ? j : x);
  }
  return [...picked].sort((a, b) => a - b).map((y, i) => y + (minGap - 1) * i);
}

/** 충격을 두 세부 단계로 나눈다. 첫 단계에 절반(산술), 누적이 shock이 되게 다음 단계에 나머지 */
export function splitShock(shock: number): [number, number] {
  const first = shock / 2;
  return [first, (1 + shock) / (1 + first) - 1];
}

/** 로그 수익률에서 배율을 곱한 충격: (1 + shock)^factor − 1. factor가 음수면 반대 방향 */
export function scaleShock(shock: number, factor: number): number {
  return Math.expm1(factor * Math.log1p(shock));
}

/** 이벤트 하나에 쓰는 난수 개수 (코인 수만 정하면 결과와 관계없이 같다) */
export function drawsPerEvent(coinCount: number): number {
  // 대상·방향·크기·종류·세부 단계·전파 여부·범위·시차·세기 (9)
  // + 나머지 코인 섞기 (coinCount − 2) + 나머지 코인마다 영향 없음·반대 방향·늦은 도착 세부 단계 (3개씩)
  return 9 + (coinCount - 2) + 3 * (coinCount - 1);
}

/** 미리 뽑아 둔 n개의 난수를 차례로 내주는 Rng. 다 쓰면 오류다 */
function tape(rng: Rng, n: number): Rng {
  const values = Array.from({ length: n }, () => rng.next());
  let i = 0;
  return {
    next() {
      if (i >= values.length) throw new RangeError('events: 이벤트 하나의 난수 개수를 넘었다');
      return values[i++]!;
    },
  };
}

interface DrawnEvent {
  event: GameEvent;
  jumps: { coinId: number; candle: number; jump: Jump }[];
}

/** 이벤트 하나를 뽑는다. candle은 경로 칸 번호 t */
export function drawEvent(
  stats: StatsFile,
  coins: readonly CoinSpec[],
  prop: PropagationParams,
  settings: EventSettings,
  rng: Rng,
  id: number,
  candle: number,
): DrawnEvent {
  const lastCandle = CANDLES.history + CANDLES.game - 1;
  const weights = [
    stats.marketShock.ratePer1000h,
    ...coins.map((c) => stats.archetypes[c.displayArchetype].shock.relativeFrequency),
  ];
  const picked = pickWeighted(rng, [null, ...coins], weights);
  const shockStats = picked ? stats.archetypes[picked.displayArchetype].shock : stats.marketShock;
  const direction = rng.next() < shockStats.upShare ? 'up' : 'down';
  const size = quantileAt(shockStats[direction], rng.next()) * settings.scale;
  const shock = direction === 'up' ? size : -size;
  const types = (picked ? COIN_EVENT_TYPES : MARKET_EVENT_TYPES)[direction];
  const type = types[randInt(rng, types.length)]!;
  const { min, max } = EVENT_SHOCK.substep;
  const substep = min + randInt(rng, max - min + 1);
  const propagateU = rng.next();
  const scopeU = rng.next();
  const delay = pickWeighted(
    rng,
    prop.delay.map((_, d) => d),
    prop.delay,
  );
  const strength = quantileAt(prop.strength, rng.next() * PROPAGATION.strengthMaxQuantile);

  const jumps: DrawnEvent['jumps'] = [];
  const pushSplit = (coinId: number, coinShock: number) => {
    const [a, b] = splitShock(coinShock);
    jumps.push({ coinId, candle, jump: { substep, ret: a } });
    jumps.push({ coinId, candle, jump: { substep: substep + 1, ret: b } });
  };

  const base = { id, candle, substep, type, direction, shock } as const;

  if (picked === null) {
    const marketShocks = coins.map((c) => scaleShock(shock, c.beta));
    coins.forEach((c, i) => pushSplit(c.id, marketShocks[i]!));
    return {
      event: { ...base, scope: 'market', sourceCoinId: null, marketShocks, propagation: null },
      jumps,
    };
  }

  pushSplit(picked.id, shock);
  const probability = Math.min(
    1,
    prop.probability[picked.displayArchetype] * settings.typeWeight[type as CoinEventType],
  );
  let propagation: GameEvent['propagation'] = null;
  if (propagateU < probability) {
    const others = coins.filter((c) => c.id !== picked.id);
    for (let i = others.length - 1; i > 0; i--) {
      const j = randInt(rng, i + 1);
      [others[i], others[j]] = [others[j]!, others[i]!];
    }
    const count = Math.min(
      others.length,
      Math.max(1, Math.ceil(quantileAt(prop.scope, scopeU) * others.length)),
    );
    const targets: PropagationTarget[] = [];
    others.forEach((coin, k) => {
      // 대상이 아닌 자리에서도 난수 3개를 뽑는다. 범위가 달라도 k번째 자리의 난수는 같다
      const noEffect = rng.next() < settings.noEffect;
      const opposite = rng.next() < prop.opposite;
      const lateSubstep = 1 + randInt(rng, SUBSTEPS);
      if (k >= count) return;
      const result = noEffect ? 'none' : opposite ? 'opposite' : 'same';
      const arrival = candle + delay;
      const target: PropagationTarget = {
        coinId: coin.id,
        result,
        shock:
          result === 'none'
            ? 0
            : scaleShock(shock, (result === 'opposite' ? -1 : 1) * strength * coin.beta),
        candle: arrival,
        substep: delay === 0 ? substep + 1 : lateSubstep,
        dropped: arrival > lastCandle,
      };
      targets.push(target);
    });
    targets.sort((a, b) => a.coinId - b.coinId);
    for (const t of targets) {
      if (t.result === 'none' || t.dropped) continue;
      jumps.push({
        coinId: t.coinId,
        candle: t.candle,
        jump: { substep: t.substep, ret: t.shock },
      });
    }
    propagation = { delay, strength, targets };
  }

  return {
    event: { ...base, scope: 'coin', sourceCoinId: picked.id, marketShocks: null, propagation },
    jumps,
  };
}

/**
 * 설정 검사 (D-108): 이벤트 사이 최소 간격이 늦은 전파의 최대 시차보다 커야
 * 같은 캔들에 이벤트·전파 도착이 겹치지 않는다. 최대 시차 = 통계 시차 비율 개수 − 1
 */
export function checkScheduleGap(minGap: number, delayWeights: readonly number[]): void {
  const maxDelay = delayWeights.length - 1;
  if (!(minGap > maxDelay)) {
    throw new RangeError(
      `events: 이벤트 최소 간격(${minGap})이 전파 최대 시차(${maxDelay})보다 커야 한다`,
    );
  }
}

/** 시드로 한 판의 이벤트와 코인별 점프를 만든다 */
export function createEvents(
  stats: StatsFile,
  coins: readonly CoinSpec[],
  seed: number,
  settings: EventSettings = DEFAULT_EVENT_SETTINGS,
): EventPlan {
  const prop = resolvePropagation(stats);
  checkScheduleGap(EVENT_SCHEDULE.minGap, prop.delay);
  const rng = createRng(deriveSeed(seed, 'events'));
  const positions = scheduleEvents(rng);
  const jumps = coins.map(() => new Map<number, Jump[]>());
  const events = positions.map((k, id) => {
    const drawn = drawEvent(
      stats,
      coins,
      prop,
      settings,
      tape(rng, drawsPerEvent(coins.length)),
      id,
      gameCandleIndex(k),
    );
    for (const { coinId, candle, jump } of drawn.jumps) {
      const map = jumps[coinId]!;
      const list = map.get(candle);
      if (list) list.push(jump);
      else map.set(candle, [jump]);
    }
    return drawn.event;
  });
  return { events, jumps };
}
