// 실제 수익률 조각 이어 붙이기 (F-07, FR-06, D-69).
// 조각 하나를 뽑을 때마다 길이를 SEGMENT_LENGTH 안에서 균등하게, 시작 위치를 그 조각 안에서
// 무작위로 골라 연속으로 잘라 쓴다. 상태가 바뀌면 그 자리에서 자른다.
// 조각 값은 표준화한 수익률이다. 변동성을 곱하는 것은 부르는 쪽이 한다.

import { SEGMENT_LENGTH } from '@/config/market';
import type { Rng } from './rng';
import { randInt } from './rng';
import type { ByState, RegimeState, Segments } from './statsSchema';

/** 조각 묶음에서 count개의 표준화 수익률을 이어 붙인다 */
export function sampleSegments(pool: Segments, count: number, rng: Rng): number[] {
  if (pool.length === 0) throw new RangeError('sampleSegments: 조각 묶음이 비어 있다');
  const out: number[] = [];
  while (out.length < count) {
    const segment = pool[randInt(rng, pool.length)]!;
    const wanted = SEGMENT_LENGTH.min + randInt(rng, SEGMENT_LENGTH.max - SEGMENT_LENGTH.min + 1);
    const length = Math.min(wanted, segment.length);
    if (length <= 0) throw new RangeError('sampleSegments: 빈 조각이 있다');
    const start = randInt(rng, segment.length - length + 1);
    const take = Math.min(length, count - out.length);
    for (let i = 0; i < take; i++) out.push(segment[start + i]!);
  }
  return out;
}

/** 상태 순서를 따라 상태별 조각 묶음에서 표준화 수익률을 만든다 (상태 구간마다 새로 뽑음) */
export function bootstrapPath(
  states: readonly RegimeState[],
  segments: ByState<Segments>,
  rng: Rng,
): number[] {
  const out: number[] = [];
  let from = 0;
  while (from < states.length) {
    const state = states[from]!;
    let to = from + 1;
    while (to < states.length && states[to] === state) to++;
    out.push(...sampleSegments(segments[state], to - from, rng));
    from = to;
  }
  return out;
}
