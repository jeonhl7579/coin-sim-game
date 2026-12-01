// 실제 코인 이름·티커와 겹치는지 검사 (data-spec 5장, D-61, NFR-12).
// 통계의 realNames에는 정규화한 이름의 해시만 있다. 같은 방식으로 해시해 겹치면 그 후보를 버린다.

import { fnv1a32, utf8Bytes } from './hash';
import type { StatsFile } from './statsSchema';

export const REAL_NAMES_NORMALIZE = 'nfkc-lower-alnum';
export const REAL_NAMES_HASH = 'fnv1a32';

/** NFKC → 소문자 → 글자(한글 포함)와 숫자만 남김 */
export function normalizeName(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** 정규화한 문자열의 UTF-8 바이트에 FNV-1a 32비트 */
export function realNameHash(text: string): number {
  return fnv1a32(utf8Bytes(normalizeName(text)));
}

/** 실제 이름과 겹치면 true를 돌려주는 검사 함수. 통계의 방식 이름이 약속과 다르면 오류 */
export function createRealNameCheck(realNames: StatsFile['realNames']): (text: string) => boolean {
  if (realNames.normalize !== REAL_NAMES_NORMALIZE || realNames.hash !== REAL_NAMES_HASH) {
    throw new Error(
      `실제 이름 해시 방식이 다르다: ${realNames.normalize}/${realNames.hash} (기대 ${REAL_NAMES_NORMALIZE}/${REAL_NAMES_HASH})`,
    );
  }
  const values = new Set(realNames.values);
  return (text) => values.has(realNameHash(text));
}
