// 세계 생성 (F-05~F-12, NFR-06). 통계 + 시드 → GameWorld.
// 순서: 코인 → 수익률 뼈대 → 이벤트 → 코인별 캔들(이벤트 점프 반영) → 호가 모드 → 뉴스 → 비정상 검사.
// 비정상이면 요청한 시드에서 파생한 시드('retry:n')로 다시 만든다 (PROCESS 3장, PT-11).
// 같은 시드면 같은 세계다. 같은 기기·브라우저에서는 비트 단위로 같다.
// 기기가 다르면 Math.exp·log·cos 등의 마지막 자릿수가 달라(명세가 정확한 값을 정하지 않음, CPU마다 다름)
// 가격이 약 1e-14 비율로 다를 수 있다. 난수로 정하는 것(코인, 이벤트, 전파 결과)은 기기와 관계없이 같다.

import type { PriceTickMode } from '@/config/candles';
import { PRICE_TICK } from '@/config/candles';
import { WORLD_RETRY } from '@/config/world';
import { applyPriceTick, buildCandles } from './candles';
import { createCoins } from './coinFactory';
import { createReturns } from './correlation';
import { createEvents } from './events';
import { fnv1a32, utf8Bytes } from './hash';
import { createNews } from './news';
import { createRng, deriveSeed } from './rng';
import type { StatsFile } from './statsSchema';
import type { Candle, GameWorld } from './types';

function isPositiveFinite(x: number): boolean {
  return Number.isFinite(x) && x > 0;
}

function isValidCandle(c: Candle): boolean {
  return (
    isPositiveFinite(c.open) &&
    isPositiveFinite(c.high) &&
    isPositiveFinite(c.low) &&
    isPositiveFinite(c.close) &&
    isPositiveFinite(c.volume) &&
    c.substeps.every(isPositiveFinite)
  );
}

/** 비정상 시세 판정 (PT-11): 가격·거래량이 0 이하이거나 NaN·무한대면 false */
export function isValidWorld(world: Pick<GameWorld, 'candles' | 'events'>): boolean {
  return (
    world.candles.every((candles) => candles.every(isValidCandle)) &&
    world.events.every((e) => e.pausePrices.every(isPositiveFinite))
  );
}

/** 시드 하나로 세계를 만든다 (비정상 검사 없음) */
export function buildWorld(
  stats: StatsFile,
  seed: number,
  priceTick: PriceTickMode,
): Omit<GameWorld, 'seed' | 'attempt'> {
  const coins = createCoins(stats, seed);
  const paths = createReturns(stats, coins, seed);
  const plan = createEvents(stats, coins, seed);
  const candles = coins.map((coin) =>
    applyPriceTick(
      buildCandles(
        stats,
        coin,
        paths,
        createRng(deriveSeed(seed, `candles:${coin.id}`)),
        plan.jumps[coin.id],
      ),
      priceTick,
    ),
  );
  const events = plan.events.map((e) => ({
    ...e,
    pausePrices: candles.map((c) => c[e.candle]!.substeps[e.substep - 1]!),
  }));
  return {
    schemaVersion: stats.schemaVersion,
    priceTick,
    coins,
    candles,
    events,
    news: createNews(plan.events, coins),
    crash: paths.crash,
  };
}

/** n번째 시도의 시드. 0번째는 요청한 시드 그대로, 그 뒤는 'retry:n'으로 파생 */
export function attemptSeed(seed: number, attempt: number): number {
  return attempt === 0 ? seed : deriveSeed(seed, `retry:${attempt}`);
}

/**
 * 정상인 결과가 나올 때까지 시드를 바꿔 build를 부른다. maxRetries번 다시 만들어도 비정상이면 오류.
 * 요청한 시드만 있으면 같은 결과와 attempt가 다시 나온다.
 */
export function withRetries<T>(
  seed: number,
  build: (seed: number) => T,
  isValid: (value: T) => boolean,
  maxRetries: number = WORLD_RETRY.maxRetries,
): { value: T; attempt: number } {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const value = build(attemptSeed(seed, attempt));
    if (isValid(value)) return { value, attempt };
  }
  throw new Error(
    `generateWorld: 시드 ${seed}에서 ${maxRetries}번 다시 만들어도 시세가 비정상이다`,
  );
}

/** 통계와 시드로 한 판의 세계를 만든다 */
export function generateWorld(
  stats: StatsFile,
  seed: number,
  priceTick: PriceTickMode = PRICE_TICK.defaultMode,
): GameWorld {
  const { value, attempt } = withRetries(
    seed,
    (s) => buildWorld(stats, s, priceTick),
    isValidWorld,
  );
  return { seed, attempt, ...value };
}

/** 세계의 해시 (같은 시드면 같은 세계인지 확인용). JSON 문자열의 UTF-8 바이트에 FNV-1a */
export function hashWorld(world: GameWorld): number {
  return fnv1a32(utf8Bytes(JSON.stringify(world)));
}
