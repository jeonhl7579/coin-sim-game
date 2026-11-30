import { describe, expect, it, vi } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { checkStatsVersion, loadStats } from './loadStats';
import { SCHEMA_VERSION } from './statsSchema';

// 테스트는 data/stats 대신 fixture를 쓴다 (CLAUDE.md "테스트")
vi.mock('../../data/stats/stats.json', async () => ({
  default: await vi.importActual('@tests/fixtures/stats.small.json'),
}));

describe('checkStatsVersion', () => {
  it('버전이 같으면 받은 값을 그대로 돌려준다', () => {
    expect(checkStatsVersion(fixture)).toBe(fixture);
  });

  it('버전이 다르거나 없거나 객체가 아니면 오류', () => {
    for (const data of [
      { ...fixture, schemaVersion: SCHEMA_VERSION + 1 },
      { ...fixture, schemaVersion: String(SCHEMA_VERSION) },
      { meta: {} },
      null,
      'stats',
      undefined,
    ]) {
      expect(() => checkStatsVersion(data)).toThrow('통계 스키마 버전');
    }
  });
});

describe('loadStats', () => {
  it('통계 JSON을 동적 import로 불러와 버전을 확인한다', async () => {
    const stats = await loadStats();
    expect(stats.schemaVersion).toBe(SCHEMA_VERSION);
    expect(stats.realNames.values).toEqual(fixture.realNames.values);
  });
});
