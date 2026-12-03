// 통계의 분위수에서 값 뽑기 (data-spec 4.1: 격자 사이는 선형 보간).

import type { Quantiles } from './statsSchema';

/** 분위수 위치 u(0~1)의 값. 격자 사이는 선형 보간하고, 범위 밖의 u는 양 끝으로 붙인다 */
export function quantileAt(q: Quantiles, u: number): number {
  const { p, v } = q;
  const last = p.length - 1;
  if (last < 0 || v.length !== p.length) throw new RangeError('quantileAt: p와 v의 길이가 다르다');
  if (u <= p[0]!) return v[0]!;
  if (u >= p[last]!) return v[last]!;
  // 여기서는 p[0] < u < p[last]이므로 u가 들어가는 칸 [p[i], p[i+1]]이 있다
  let i = 0;
  while (u > p[i + 1]!) i++;
  const p0 = p[i]!;
  const p1 = p[i + 1]!;
  const v0 = v[i]!;
  if (p1 === p0) return v0;
  return v0 + ((u - p0) / (p1 - p0)) * (v[i + 1]! - v0);
}
