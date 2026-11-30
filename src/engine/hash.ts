// FNV-1a 32비트 해시와 UTF-8 바이트 변환.
// 실제 이름 해시(data-spec 5장)와 난수 흐름의 시드 파생(rng.ts)에 쓴다.
// engine은 DOM 타입이 없어 TextEncoder 대신 같은 바이트를 직접 만든다 (TextEncoder와 같은지 테스트로 확인).

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** 문자열의 UTF-8 바이트. 짝이 없는 서로게이트는 TextEncoder처럼 U+FFFD로 바꾼다 */
export function utf8Bytes(text: string): number[] {
  const bytes: number[] = [];
  for (const char of text) {
    let cp = char.codePointAt(0) ?? 0;
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) {
      bytes.push(cp);
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return bytes;
}

/** 바이트 배열의 FNV-1a 32비트 해시 (부호 없는 정수) */
export function fnv1a32(bytes: Iterable<number>): number {
  let h = FNV_OFFSET;
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, FNV_PRIME) >>> 0;
  }
  return h >>> 0;
}
