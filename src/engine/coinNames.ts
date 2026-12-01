// 가상 코인의 이름, 티커, 소개 (F-09, NFR-12).
// 이름은 직접 만든 음절 표의 조합이다. 코인에서 흔히 쓰는 말(GENERIC_WORDS)은 만들어지지 않게 거른다.
// 실제 이름과 똑같은지는 realNames.ts의 해시로 따로 거른다. 소개 문구에는 순위·사실 정보를 넣지 않는다.

import type { Rng } from './rng';
import { randInt } from './rng';
import type { Archetype } from './statsSchema';

/** 첫 음절 */
// prettier-ignore
const HEADS = [
  'Al', 'Bel', 'Bry', 'Cor', 'Dun', 'Dra', 'El', 'Fen', 'Fyr', 'Gal', 'Hal', 'Hes', 'Iv', 'Ith',
  'Jor', 'Kel', 'Lum', 'Lyr', 'Mor', 'Myr', 'Nal', 'Nim', 'Or', 'Oss', 'Pel', 'Pyr', 'Quen', 'Ros',
  'Syl', 'Tam', 'Tor', 'Ul', 'Vel', 'Ves', 'Wyn', 'Yr', 'Zar', 'Zel',
] as const;
/** 가운데 음절 (절반은 넣지 않는다) */
// prettier-ignore
const MIDDLES = ['a', 'e', 'i', 'ra', 'ri', 'lo', 'ne', 'va', 've', 'ta', 'mi', 'du', 'se'] as const;
/** 끝 음절 */
// prettier-ignore
const TAILS = [
  'n', 'x', 'th', 'ra', 'ris', 'lon', 'dor', 'mar', 'vel', 'ny', 'sa', 'ria', 'ven', 'mir', 'rok',
  'dal', 'wen', 'zor', 'lis', 'nar', 'ka', 'mund', 'thas', 'quin',
] as const;

/** 이름에 들어가면 안 되는 일반 단어 (소문자). 실제 코인 이름이 아니라 코인에 흔히 붙는 말이다 */
// prettier-ignore
export const GENERIC_WORDS = [
  'coin', 'token', 'chain', 'bit', 'swap', 'cash', 'pay', 'meta', 'moon', 'inu', 'dao', 'verse',
  'block', 'dex', 'nft', 'gold', 'usd', 'krw',
] as const;

const NAME_LENGTH = { min: 4, max: 9 } as const;
const VOWELS = new Set(['A', 'E', 'I', 'O', 'U', 'Y']);

/** 음절 표에서 이름 하나를 만든다. 길이와 일반 단어 규칙을 어기면 다시 뽑는다 */
export function makeName(rng: Rng): string {
  for (;;) {
    const head = HEADS[randInt(rng, HEADS.length)]!;
    const middle = rng.next() < 0.5 ? MIDDLES[randInt(rng, MIDDLES.length)]! : '';
    const tail = TAILS[randInt(rng, TAILS.length)]!;
    const name = head + middle + tail;
    const lower = name.toLowerCase();
    if (name.length < NAME_LENGTH.min || name.length > NAME_LENGTH.max) continue;
    if (/(.)\1\1/.test(lower)) continue; // 같은 글자 세 번 연속
    if (GENERIC_WORDS.some((word) => lower.includes(word))) continue;
    return name;
  }
}

/**
 * 이름에서 대문자 3글자 티커를 만든다: 첫 글자 + 뒤에 오는 자음 2개.
 * 자음이 모자라면 이름 끝에서부터 남은 글자로 채우고, 글자는 이름 순서대로 둔다.
 * 예: Coralis → CRL, Hoxa → HXA, Bexa → BXA (화면 시안의 예시와 같다)
 */
export function makeTicker(name: string): string {
  const letters = [...name.toUpperCase()].filter((c) => c >= 'A' && c <= 'Z');
  if (letters.length < 3) throw new RangeError(`makeTicker: 글자가 3개보다 적다 (${name})`);
  const picked = [0];
  for (let i = 1; i < letters.length && picked.length < 3; i++) {
    if (!VOWELS.has(letters[i]!)) picked.push(i);
  }
  for (let i = letters.length - 1; i > 0 && picked.length < 3; i--) {
    if (!picked.includes(i)) picked.push(i);
  }
  return picked
    .sort((a, b) => a - b)
    .map((i) => letters[i]!)
    .join('');
}

/** 성격별 소개 문구. 폭락형은 원래 자리 성격의 문구를 쓴다 (공개하지 않음) */
export const INTROS = {
  leader: [
    '대장 코인 · 시장 흐름을 이끄는 코인',
    '대장 코인 · 다른 코인들이 눈여겨보는 기준',
    '대장 코인 · 거래가 가장 많이 몰리는 코인',
  ],
  large: [
    '대형 코인 · 거래가 활발한 주요 코인',
    '대형 코인 · 시장과 함께 크게 움직이는 코인',
    '대형 코인 · 오래 거래되어 온 코인',
  ],
  mid: [
    '중형 코인 · 성장과 변동을 함께 가진 코인',
    '중형 코인 · 가끔 시장보다 크게 움직이는 코인',
    '중형 코인 · 관심이 오르내리는 코인',
  ],
  small: [
    '소형·밈 코인 · 하루에도 크게 움직일 수 있는 코인',
    '소형·밈 코인 · 화제에 따라 급등락하는 코인',
    '소형·밈 코인 · 거래가 적고 변동이 큰 코인',
  ],
} as const satisfies Record<Archetype, readonly string[]>;

export function pickIntro(rng: Rng, archetype: Archetype): string {
  const list = INTROS[archetype];
  return list[randInt(rng, list.length)]!;
}
