import { describe, expect, it } from 'vitest';
import { recordId, type GameRecord } from '@/game/records';
import { toMainSummary, toRecordsView } from './recordsView';

function made(
  at: number,
  finalAsset: number,
  grade: GameRecord['grade'],
  quit?: number,
): GameRecord {
  return {
    id: recordId(at, 7),
    at,
    seed: 7,
    schemaVersion: 1,
    priceTick: 'none',
    endReason: quit === undefined ? 'complete' : 'quit',
    endCandle: quit ?? 600,
    finalAsset,
    grade,
    equity: [finalAsset],
    hold: null,
    holdFrom: null,
    drawdown: { ratio: 0, peak: 0, trough: 0 },
    marks: [],
    trades: { buy: 0, sell: 0, eventResponses: 0, eventGains: 0 },
    best: null,
    worst: null,
  };
}

// 시각은 기기 시간대와 관계없이 같은 하루 안 (테스트 기기 시간대에 따라 날짜 글자만 다르다)
const DAY = Date.UTC(2026, 10, 15, 12, 0);
const records = [
  made(DAY, 11_240_000, 'B'),
  made(DAY + 60_000, 9_220_000, 'D', 212),
  made(DAY + 120_000, 13_100_000, 'S'),
];

describe('기록 목록 값 (S-06)', () => {
  it('판 수, 보관 안내, 깨진 기록 안내', () => {
    const view = toRecordsView({ records, broken: 2 }, 'latest');
    expect(view.count).toBe('3판');
    expect(view.keep).toBe('최근 100판까지 보관해요.');
    expect(view.broken).toBe('기록 2개를 읽지 못해 건너뛰었어요.');
    expect(toRecordsView({ records, broken: 0 }, 'latest').broken).toBeNull();
  });

  it('요약: 최고 기록, 평균 수익률, 등급 분포', () => {
    const view = toRecordsView({ records, broken: 0 }, 'latest');
    expect(view.best).toMatchObject({
      grade: 'S',
      delta: { text: '31.0%', direction: 'up' },
      id: records[2]!.id,
    });
    expect(view.best!.date).toMatch(/^\d{2}-\d{2} \d{2}:\d{2}$/);
    // (12.4 − 7.8 + 31.0) ÷ 3 = 11.87
    expect(view.average).toEqual({ text: '11.9%', direction: 'up' });
    expect(view.distribution).toBe('S 1 · A 0 · B 1 · C 0 · D 1');
  });

  it('표: 정렬, 최고 기록 표시, 종료 글자, 최종 자산', () => {
    const latest = toRecordsView({ records, broken: 0 }, 'latest').rows;
    expect(latest.map((r) => r.asset)).toEqual(['13,100,000', '9,220,000', '11,240,000']);
    expect(latest.map((r) => r.best)).toEqual([true, false, false]);
    expect(latest.map((r) => r.end)).toEqual(['끝까지', '중도 종료 (212캔들)', '끝까지']);
    expect(latest[1]!.delta).toEqual({ text: '7.8%', direction: 'down' });
    expect(latest[0]!.date).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    const byReturn = toRecordsView({ records, broken: 0 }, 'return').rows;
    expect(byReturn.map((r) => r.grade)).toEqual(['S', 'B', 'D']);
  });

  it('막대: 오래된 순, 기준선과 높이는 가장 큰 이익·손실이 80%를 쓰게', () => {
    const view = toRecordsView({ records, broken: 0 }, 'latest');
    expect(view.bars.map((b) => b.up)).toEqual([true, false, true]);
    // 범위 0.31 − (−0.078) = 0.388, span = 0.485. 기준선 = (0.31 + 0.0485) ÷ 0.485
    expect(view.baseline).toBeCloseTo(73.92, 1);
    expect(view.bars[2]!.height).toBeCloseTo((0.31 / 0.485) * 100, 6);
    expect(view.bars[1]!.label).toMatch(/결과, 수익률 −7\.8%$/);
  });

  it('이익만 있어도 기준선은 0%, 한 판만 있어도 그린다', () => {
    const one = toRecordsView({ records: [records[0]!], broken: 0 }, 'latest');
    expect(one.bars).toHaveLength(1);
    expect(one.baseline).toBeCloseTo(90, 6);
    expect(one.bars[0]!.height).toBeCloseTo(80, 6);
    const flat = toRecordsView({ records: [made(DAY, 10_000_000, 'C')], broken: 0 }, 'latest');
    expect(flat.bars[0]!.height).toBe(0);
    // 보이는 값이 0.0%인 아주 작은 손실도 기준선 위
    const tiny = toRecordsView({ records: [made(DAY, 9_999_499, 'C')], broken: 0 }, 'latest');
    expect(tiny.bars[0]).toMatchObject({ up: true, delta: { direction: 'flat' } });
  });

  it('기록이 없으면 빈 표', () => {
    const view = toRecordsView({ records: [], broken: 1 }, 'latest');
    expect(view.rows).toEqual([]);
    expect(view.best).toBeNull();
    expect(view.average).toBeNull();
    expect(view.broken).toBe('기록 1개를 읽지 못해 건너뛰었어요.');
  });
});

describe('메인 최근 기록 요약 (S-02)', () => {
  it('판 수, 최고 등급, 최근 수익률. 기록이 없으면 null', () => {
    expect(toMainSummary({ records, broken: 0 })).toEqual({
      title: '최근 기록 3판',
      bestGrade: 'S',
      latest: { text: '31.0%', direction: 'up' },
    });
    expect(toMainSummary({ records: [], broken: 3 })).toBeNull();
  });
});
