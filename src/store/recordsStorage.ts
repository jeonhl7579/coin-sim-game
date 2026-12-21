import { addRecord, parseRecords, type GameRecord, type ParsedRecords } from '@/game/records';

// 기록 저장소 (Repository, D-22·D-24): localStorage 읽기·쓰기는 이 파일에서만 한다.
// 형식과 검사는 game/records.ts. 저장 규칙: data-spec 9.1, PROCESS 3장 "저장" (D-114).

/** 키에 형식 버전을 붙인다. 형식을 호환되지 않게 바꾸면 버전을 올린다 */
const KEY = 'coin-sim:records:v1';
const PROBE = 'coin-sim:probe';

/** localStorage를 쓸 수 있는지 (S-02 "이 브라우저에서는 기록이 저장되지 않아요" 안내) */
export function isStorageAvailable(): boolean {
  try {
    localStorage.setItem(PROBE, '1');
    localStorage.removeItem(PROBE);
    return true;
  } catch {
    return false;
  }
}

/** 저장된 기록을 읽는다. 읽을 수 없으면 0개 */
export function readRecords(): ParsedRecords {
  let text: string | null;
  try {
    text = localStorage.getItem(KEY);
  } catch {
    return { records: [], broken: 0 };
  }
  return parseRecords(text);
}

/** id로 기록 하나 (지난 결과 화면). 없거나 깨졌으면 null */
export function readRecord(id: string): GameRecord | null {
  return readRecords().records.find((r) => r.id === id) ?? null;
}

function isQuotaError(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED')
  );
}

/**
 * 기록을 더해 저장한다. 최근 판만 남기고(PT-29), 깨진 기록은 이때 빠진다.
 * 가득 차서 실패하면 오래된 기록부터 하나씩 지우며 다시 쓴다. 이번 기록 하나만 남겨도 실패하거나
 * localStorage를 쓸 수 없으면 false (S-05 "저장 실패" 안내)
 */
export function saveRecord(record: GameRecord): boolean {
  let list = addRecord(readRecords().records, record);
  for (;;) {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
      return true;
    } catch (error) {
      if (!isQuotaError(error) || list.length <= 1) return false;
      list = list.slice(1);
    }
  }
}
