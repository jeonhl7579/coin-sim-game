// 수익률 → 캔들 (F-10, FR-09). 캔들 하나를 세부 단계 SUBSTEPS개로 나눈다.
// - 세부 경로: 로그 가격에서 시가와 종가를 잇는 무작위 다리(Brownian bridge). 흔들림 크기는 캔들마다
//   통계 wick 분위수에서 뽑은 목표 꼬리에 정확히 맞춘다. 꼬리는 그 코인·상태의 1시간 변동성으로 나눈 값이다.
// - 이벤트 점프: 꼬리를 맞춘 뒤 정해진 세부 단계부터 가격에 곱한다 (3.5). 점프 앞의 가격은 그대로다.
// - 거래량: 기준 거래대금 ÷ 종가 × 변동 폭 배율 × 로그 정규 잡음 (config VOLUME).
// - 호가 단위 모드는 다 만든 뒤 따로 적용한다 (applyPriceTick). 같은 시드면 두 모드의 흐름이 같다.
// 캔들마다 난수를 같은 개수만 쓴다. 점프를 넣어도 뒤 캔들의 난수가 밀리지 않는다.

import type { PriceTickMode } from '@/config/candles';
import { PRICE_TICK, VOLUME, WICK_TAIL } from '@/config/candles';
import { SUBSTEPS } from '@/config/world';
import { quantileAt } from './quantile';
import type { Rng } from './rng';
import { randNormal } from './rng';
import type { Quantiles, StatsFile } from './statsSchema';
import type { Candle, CoinSpec, Jump, ReturnPaths } from './types';

const BISECTION_STEPS = 60;

/**
 * 분위수에서 뽑되, 마지막 칸(p95 ~ 최대값)은 차이의 tailShare만큼까지만 잇는다.
 * 격자의 마지막 칸이 너무 넓어 선형 보간하면 극단값이 잦아지는 분포에 쓴다.
 */
export function tailCompressedQuantile(q: Quantiles, u: number, tailShare: number): number {
  const top = q.p.length - 2;
  if (top < 0) return quantileAt(q, u);
  const pTop = q.p[top]!;
  if (u <= pTop) return quantileAt(q, u);
  const vTop = q.v[top]!;
  const vMax = q.v[top + 1]!;
  return vTop + ((u - pTop) / (1 - pTop)) * tailShare * (vMax - vTop);
}

/**
 * t번째 캔들의 1시간 변동성 = √((β × 시장 변동성)² + 고유 변동성²) × 시장 분위기 배율.
 * 폭락 구간은 고유 변동성 대신 폭락 변동성
 */
export function candleVolatility(
  stats: StatsFile,
  coin: CoinSpec,
  paths: ReturnPaths,
  t: number,
): number {
  const state = paths.states[t]!;
  const crash = paths.crash;
  const inCrash =
    crash !== null &&
    crash.coinId === coin.id &&
    coin.crashVolatility !== null &&
    t >= crash.start &&
    (crash.rebound === null || t < crash.rebound.start);
  const idio = inCrash ? coin.crashVolatility! : coin.volatility[state];
  return Math.hypot(coin.beta * stats.market.volatility[state], idio) * paths.mood;
}

/** 양 끝이 0인 무작위 다리 (길이 steps, 마지막 값은 0) */
export function brownianBridge(rng: Rng, steps: number): number[] {
  const walk: number[] = [];
  let w = 0;
  for (let j = 0; j < steps; j++) {
    w += randNormal(rng);
    walk.push(w);
  }
  return walk.map((x, j) => (j === steps - 1 ? 0 : x - ((j + 1) / steps) * w));
}

/** 시가를 1로 둔 로그 경로의 꼬리 길이 (시가 대비 비율). lc = log(종가 ÷ 시가) */
function wickAt(k: number, lc: number, bridge: readonly number[]): number {
  let hi = Math.max(0, lc);
  let lo = Math.min(0, lc);
  const steps = bridge.length;
  for (let j = 0; j < steps; j++) {
    const x = ((j + 1) / steps) * lc + k * bridge[j]!;
    if (x > hi) hi = x;
    if (x < lo) lo = x;
  }
  return Math.exp(hi) - Math.exp(lo) - Math.abs(Math.exp(lc) - 1);
}

/**
 * 세부 단계 가격이 시가 × minLow 아래로 가지 않는 가장 큰 흔들림 배율 (D-132).
 * 다리가 음수인 단계마다 (j+1)/steps × lc + k × b ≥ log(minLow)를 지키는 k의 최소값. 음수 단계가 없으면 Infinity
 */
export function maxWiggle(lc: number, bridge: readonly number[], minLow: number): number {
  const floor = Math.log(minLow);
  const steps = bridge.length;
  let kMax = Infinity;
  for (let j = 0; j < steps; j++) {
    const b = bridge[j]!;
    if (b < 0) kMax = Math.min(kMax, Math.max(0, (((j + 1) / steps) * lc - floor) / -b));
  }
  return kMax;
}

/**
 * 꼬리가 target(시가 대비 비율)이 되는 흔들림 배율 k (0 ≤ k ≤ maxWiggle).
 * k가 커질수록 고가는 오르고 저가는 내려가므로 꼬리는 k에 대해 줄지 않는다 → 이분법.
 * 저가 하한 안에서 맞출 수 없는 목표면 하한에 닿는 k를 돌려준다 (꼬리는 목표보다 짧다)
 */
export function fitWick(
  lc: number,
  bridge: readonly number[],
  target: number,
  minLow: number = WICK_TAIL.minLowRatio,
): number {
  if (!(target > 0)) return 0;
  const kMax = maxWiggle(lc, bridge, minLow);
  let hi = Math.min(0.01, kMax);
  for (let i = 0; i < 200 && hi < kMax && wickAt(hi, lc, bridge) < target; i++) {
    hi = Math.min(hi * 2, kMax);
  }
  if (wickAt(hi, lc, bridge) < target) return hi;
  let lo = 0;
  for (let i = 0; i < BISECTION_STEPS; i++) {
    const mid = (lo + hi) / 2;
    if (wickAt(mid, lc, bridge) < target) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** 꼬리 길이 (시가 대비 비율): (고가 − 저가 − |종가 − 시가|) ÷ 시가 */
export function wickOf(c: Pick<Candle, 'open' | 'high' | 'low' | 'close'>): number {
  return (c.high - c.low - Math.abs(c.close - c.open)) / c.open;
}

/**
 * 코인 하나의 캔들을 만든다. jumps는 캔들 칸 번호 → 그 캔들의 점프 목록 (이벤트, 3.5).
 * 난수는 코인마다 따로 준다 ('candles:<id>').
 */
export function buildCandles(
  stats: StatsFile,
  coin: CoinSpec,
  paths: ReturnPaths,
  rng: Rng,
  jumps: ReadonlyMap<number, readonly Jump[]> = new Map(),
): Candle[] {
  const returns = paths.coins[coin.id]!;
  const wickQ = stats.archetypes[coin.displayArchetype].wick;
  const baseValue = VOLUME.baseValue[coin.displayArchetype];
  const candles: Candle[] = [];
  let open = coin.startPrice;

  returns.forEach((r, t) => {
    const sigma = candleVolatility(stats, coin, paths, t);
    // 난수: 다리(SUBSTEPS × 2), 꼬리 목표(1), 거래량 잡음(2). 캔들마다 개수가 같다
    const bridge = brownianBridge(rng, SUBSTEPS);
    const target =
      tailCompressedQuantile(wickQ[paths.states[t]!], rng.next(), WICK_TAIL.tailShare) * sigma;
    const noise = randNormal(rng);

    const lc = Math.log1p(r);
    const k = fitWick(lc, bridge, target);
    const substeps = bridge.map((b, j) => open * Math.exp(((j + 1) / SUBSTEPS) * lc + k * b));
    substeps[SUBSTEPS - 1] = open * (1 + r);

    for (const jump of jumps.get(t) ?? []) {
      if (!Number.isInteger(jump.substep) || jump.substep < 1 || jump.substep > SUBSTEPS) {
        throw new RangeError(
          `buildCandles: 세부 단계는 1~${SUBSTEPS}이어야 한다 (${jump.substep})`,
        );
      }
      for (let j = jump.substep - 1; j < SUBSTEPS; j++) substeps[j]! *= 1 + jump.ret;
    }

    const close = substeps[SUBSTEPS - 1]!;
    const high = Math.max(open, ...substeps);
    const low = Math.min(open, ...substeps);
    const range = (high - low) / open;
    const volume =
      (baseValue / close) * ((1 + range / sigma) / 2) * Math.exp(VOLUME.noiseSigma * noise);
    candles.push({ open, high, low, close, volume, substeps });
    open = close;
  });
  return candles;
}

/** 가격대의 호가 단위 */
export function tickOf(price: number): number {
  const bands = PRICE_TICK.bands;
  return (bands.find((band) => price >= band.min) ?? bands[bands.length - 1]!).tick;
}

/** 호가 단위로 반올림한다. 0이 되지 않게 최소 한 단위로 둔다 */
export function roundToTick(price: number): number {
  const tick = tickOf(price);
  const decimals = Math.max(0, Math.ceil(-Math.log10(tick)));
  const units = Math.max(1, Math.round(price / tick));
  return Number((units * tick).toFixed(decimals));
}

/** 호가 단위 모드면 모든 세부 단계 가격을 호가 단위로 맞추고 시가·고가·저가를 다시 구한다 */
export function applyPriceTick(candles: readonly Candle[], mode: PriceTickMode): Candle[] {
  if (mode === 'none') return [...candles];
  return candles.map((c) => {
    const open = roundToTick(c.open);
    const substeps = c.substeps.map(roundToTick);
    return {
      open,
      high: Math.max(open, ...substeps),
      low: Math.min(open, ...substeps),
      close: substeps[substeps.length - 1]!,
      volume: c.volume,
      substeps,
    };
  });
}
