import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fnv1a32, utf8Bytes } from './hash';

const encoder = new TextEncoder();

describe('utf8Bytes', () => {
  it('TextEncoder와 같은 바이트를 만든다', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (text) => {
        expect(utf8Bytes(text)).toEqual(Array.from(encoder.encode(text)));
      }),
    );
  });

  it('1~4바이트 글자를 모두 맞게 바꾼다', () => {
    for (const text of ['A', 'é', 'ß', '가', '€', '😀', 'Ünïcode Café 가상 코인']) {
      expect(utf8Bytes(text)).toEqual(Array.from(encoder.encode(text)));
    }
  });

  it('짝이 없는 서로게이트는 TextEncoder처럼 U+FFFD로 바꾼다', () => {
    for (const text of ['\uD800', 'a\uDC00b', '\uDBFF\uDBFF']) {
      expect(utf8Bytes(text)).toEqual(Array.from(encoder.encode(text)));
    }
  });
});

describe('fnv1a32', () => {
  it('알려진 값과 같다', () => {
    expect(fnv1a32([])).toBe(0x811c9dc5);
    expect(fnv1a32(utf8Bytes('a'))).toBe(0xe40c292c);
    expect(fnv1a32([0, 0, 0, 0])).toBe(0x4b95f515);
  });

  it('부호 없는 32비트 정수를 돌려준다', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 255 })), (bytes) => {
        const h = fnv1a32(bytes);
        expect(Number.isInteger(h) && h >= 0 && h < 2 ** 32).toBe(true);
      }),
    );
  });
});
