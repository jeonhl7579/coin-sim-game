import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { GENERIC_WORDS, INTROS, makeName, makeTicker, pickIntro } from './coinNames';
import { createRng } from './rng';

const seed = fc.integer({ min: 0, max: 2 ** 32 - 1 });

describe('makeName', () => {
  it('4~9글자, 첫 글자만 대문자, 영문자만, 일반 단어 없음', () => {
    fc.assert(
      fc.property(seed, (s) => {
        const rng = createRng(s);
        for (let i = 0; i < 20; i++) {
          const name = makeName(rng);
          expect(name).toMatch(/^[A-Z][a-z]{3,8}$/);
          expect(name.toLowerCase()).not.toMatch(/(.)\1\1/);
          for (const word of GENERIC_WORDS) {
            expect(name.toLowerCase()).not.toContain(word);
          }
        }
      }),
    );
  });

  it('같은 난수면 같은 이름', () => {
    expect(makeName(createRng(5))).toBe(makeName(createRng(5)));
  });
});

describe('makeTicker', () => {
  it('첫 글자 + 뒤에 오는 자음 2개 (시안 예시)', () => {
    expect(makeTicker('Coralis')).toBe('CRL');
    expect(makeTicker('Dunemint')).toBe('DNM');
    expect(makeTicker('Elvy')).toBe('ELV');
    expect(makeTicker('Jolt')).toBe('JLT');
  });

  it('자음이 모자라면 이름 끝에서부터 남은 글자로 채운다 (글자는 이름 순서)', () => {
    expect(makeTicker('Hoxa')).toBe('HXA');
    expect(makeTicker('Bexa')).toBe('BXA');
    expect(makeTicker('Aeio')).toBe('AIO');
  });

  it('글자가 3개보다 적으면 오류', () => {
    expect(() => makeTicker('Ab')).toThrow(RangeError);
  });

  it('만든 이름에서는 항상 대문자 3글자', () => {
    fc.assert(
      fc.property(seed, (s) => {
        expect(makeTicker(makeName(createRng(s)))).toMatch(/^[A-Z]{3}$/);
      }),
    );
  });
});

describe('소개 문구', () => {
  it('성격별 문구에서 고르고, 폭락형을 드러내거나 순위를 말하지 않는다', () => {
    const rng = createRng(1);
    for (const archetype of ['leader', 'large', 'mid', 'small'] as const) {
      expect(INTROS[archetype]).toContain(pickIntro(rng, archetype));
      for (const intro of INTROS[archetype]) {
        expect(intro).not.toMatch(/폭락|위험 신호|\d+위|시가총액/);
      }
    }
  });
});
