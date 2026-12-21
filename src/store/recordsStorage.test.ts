import { afterEach, describe, expect, it, vi } from 'vitest';
import { maxRecords, recordId, type GameRecord } from '@/game/records';
import { isStorageAvailable, readRecord, readRecords, saveRecord } from './recordsStorage';

const KEY = 'coin-sim:records:v1';
const START = 10_000_000;
const MAX = maxRecords();

/** 형식 검사를 통과하는 작은 기록 */
function record(at: number): GameRecord {
  return {
    id: recordId(at, 7),
    at,
    seed: 7,
    schemaVersion: 1,
    priceTick: 'none',
    endReason: 'quit',
    endCandle: 0,
    finalAsset: START,
    grade: 'C',
    equity: [START],
    hold: null,
    holdFrom: null,
    drawdown: { ratio: 0, peak: 0, trough: 0 },
    marks: [],
    trades: { buy: 0, sell: 0, eventResponses: 0, eventGains: 0 },
    best: null,
    worst: null,
  };
}

/** 저장 글자가 limit 글자를 넘으면 가득 참 오류를 내는 localStorage */
function limitStorage(limit: number): void {
  const write = Storage.prototype.setItem.bind(localStorage);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key: string, value: string) => {
    if (value.length > limit) throw new DOMException('가득 참', 'QuotaExceededError');
    write(key, value);
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('기록 저장소 (data-spec 9.1)', () => {
  it('처음에는 0개, 저장하면 저장 순서대로 읽고 id로 찾는다', () => {
    expect(isStorageAvailable()).toBe(true);
    expect(readRecords()).toEqual({ records: [], broken: 0 });
    expect(saveRecord(record(1))).toBe(true);
    expect(saveRecord(record(2))).toBe(true);
    expect(readRecords().records.map((r) => r.at)).toEqual([1, 2]);
    expect(readRecord(recordId(2, 7))).toEqual(record(2));
    expect(readRecord('없음')).toBeNull();
    // 형식 확인용 탐색 키는 남기지 않는다
    expect(localStorage.length).toBe(1);
  });

  it('깨진 기록은 건너뛰고 세며, 다음 저장 때 빠진다', () => {
    localStorage.setItem(KEY, JSON.stringify([record(1), { at: 2 }]));
    expect(readRecords()).toEqual({ records: [record(1)], broken: 1 });
    saveRecord(record(3));
    expect(readRecords()).toEqual({ records: [record(1), record(3)], broken: 0 });
    // JSON 배열이 아니면 기록 0개 + 깨진 기록 1개, 저장하면 새 목록
    localStorage.setItem(KEY, 'not json');
    expect(readRecords()).toEqual({ records: [], broken: 1 });
    saveRecord(record(4));
    expect(readRecords()).toEqual({ records: [record(4)], broken: 0 });
  });

  it(`최근 ${MAX}판만 남긴다 (PT-29)`, () => {
    for (let at = 1; at <= MAX + 1; at += 1) saveRecord(record(at));
    const { records } = readRecords();
    expect(records).toHaveLength(MAX);
    expect(records[0]!.at).toBe(2);
    expect(records.at(-1)!.at).toBe(MAX + 1);
  });

  it('가득 차면 오래된 기록부터 지우며 다시 쓴다. 이번 기록은 남는다', () => {
    for (let at = 1; at <= 5; at += 1) saveRecord(record(at));
    const one = JSON.stringify([record(1)]).length;
    // 기록 3개 남짓 들어가는 크기
    limitStorage(one * 3 + 10);
    expect(saveRecord(record(6))).toBe(true);
    expect(readRecords().records.map((r) => r.at)).toEqual([4, 5, 6]);
  });

  it('이번 기록 하나도 못 쓰면 저장 실패', () => {
    saveRecord(record(1));
    limitStorage(10);
    expect(saveRecord(record(2))).toBe(false);
    expect(readRecords().records.map((r) => r.at)).toEqual([1]);
  });

  it('localStorage를 쓸 수 없으면 읽기는 0개, 저장 실패, 쓸 수 없음 (S-02 안내)', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('막힘', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('막힘', 'SecurityError');
    });
    expect(isStorageAvailable()).toBe(false);
    expect(readRecords()).toEqual({ records: [], broken: 0 });
    expect(saveRecord(record(1))).toBe(false);
  });
});
