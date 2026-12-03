import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { createRealNameCheck, normalizeName, realNameHash } from './realNames';
import type { StatsFile } from './statsSchema';

const stats: StatsFile = fixture;

// data-spec 5장 고정 예시 (Python analysis/test_realnames.py와 같다)
const EXAMPLES = [
  ['Coin Sim', 'coinsim', 1311849331],
  ['가상 코인-1', '가상코인1', 1208305740],
  ['ＡＢＣ²', 'abc2', 2553554107],
  ['Ünïcode Café', 'ünïcodecafé', 548853471],
] as const;

describe('실제 이름 해시 (data-spec 5장)', () => {
  it.each(EXAMPLES)('%s → %s → %i', (input, normalized, hash) => {
    expect(normalizeName(input)).toBe(normalized);
    expect(realNameHash(input)).toBe(hash);
  });

  it('해시 목록에 있는 이름만 겹친다고 판정한다', () => {
    const isReal = createRealNameCheck({ ...stats.realNames, values: [realNameHash('Coin Sim')] });
    expect(isReal('coin-sim')).toBe(true);
    expect(isReal('COIN SIM')).toBe(true);
    expect(isReal('Coin Sims')).toBe(false);
  });

  it('fixture의 해시 목록을 그대로 쓴다', () => {
    const values = new Set(stats.realNames.values);
    const isReal = createRealNameCheck(stats.realNames);
    for (const text of ['Arkon', 'Velmora', 'XYZ']) {
      expect(isReal(text)).toBe(values.has(realNameHash(text)));
    }
  });

  it('통계의 정규화·해시 방식이 약속과 다르면 오류', () => {
    expect(() => createRealNameCheck({ ...stats.realNames, normalize: 'lower' })).toThrow();
    expect(() => createRealNameCheck({ ...stats.realNames, hash: 'sha256' })).toThrow();
  });
});
