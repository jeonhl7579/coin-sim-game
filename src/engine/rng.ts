// 시드 기반 난수 (F-05, NFR-08). engine과 game은 Math.random 대신 이 Rng를 주입받는다.
// 용도마다 시드를 파생해 흐름을 나눈다(deriveSeed). 한 용도의 난수를 더 뽑거나 덜 뽑아도
// 다른 용도의 결과가 바뀌지 않는다. 예: 6단계에서 뉴스 흐름을 추가해도 시세는 그대로다.

import { fnv1a32, utf8Bytes } from './hash';

export interface Rng {
  /** [0, 1) 균등 난수 */
  next(): number;
}

/** mulberry32. seed는 부호 없는 32비트 정수로 바꿔 쓴다 */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return {
    next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

/** 시드와 용도 이름으로 그 용도의 시드를 만든다 (부호 없는 32비트 정수) */
export function deriveSeed(seed: number, label: string): number {
  const s = seed >>> 0;
  return fnv1a32([s & 0xff, (s >>> 8) & 0xff, (s >>> 16) & 0xff, s >>> 24, ...utf8Bytes(label)]);
}

/** 0 이상 n 미만의 정수 */
export function randInt(rng: Rng, n: number): number {
  if (!Number.isInteger(n) || n <= 0)
    throw new RangeError(`randInt: n은 양의 정수여야 한다 (${n})`);
  return Math.floor(rng.next() * n);
}

/** [min, max) 균등 실수 */
export function randRange(rng: Rng, min: number, max: number): number {
  return min + (max - min) * rng.next();
}

/** 표준 정규분포 (Box-Muller, 난수 2개 사용) */
export function randNormal(rng: Rng): number {
  const u1 = 1 - rng.next(); // (0, 1]
  const u2 = rng.next();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** 가중치에 비례해 하나를 고른다. 가중치는 0 이상, 합은 0보다 커야 한다 */
export function pickWeighted<T>(rng: Rng, items: readonly T[], weights: readonly number[]): T {
  if (items.length === 0 || items.length !== weights.length) {
    throw new RangeError('pickWeighted: 항목과 가중치의 개수가 같고 1개 이상이어야 한다');
  }
  let total = 0;
  let lastPositive = -1;
  weights.forEach((w, i) => {
    if (!(w >= 0) || !Number.isFinite(w)) throw new RangeError(`pickWeighted: 잘못된 가중치 ${w}`);
    total += w;
    if (w > 0) lastPositive = i;
  });
  if (lastPositive < 0) throw new RangeError('pickWeighted: 가중치 합이 0이다');
  let r = rng.next() * total;
  // 부동소수점 오차로 끝까지 가도 가중치가 0이 아닌 마지막 항목에서 멈춘다
  for (let i = 0; i < lastPositive; i++) {
    const w = weights[i]!;
    if (r < w) return items[i]!;
    r -= w;
  }
  return items[lastPositive]!;
}
