// 기록 형식 (F-23): 끝난 판의 결과로 기록을 만들고, 저장된 값을 읽을 때 형식을 검사한다. 기준: data-spec 9장, D-114.
// localStorage 읽기·쓰기는 store/recordsStorage.ts만 한다 (D-24). 여기는 순수 함수다.

import { RECORDS, type Grade } from '@/config/game';
import { RECORDS_VIEW } from '@/config/screen';
import type { PriceTickMode } from '@/config/candles';
import { CANDLES, SUBSTEPS } from '@/config/world';
import {
  returnOf,
  type Drawdown,
  type GameResult,
  type TradeMark,
  type TradeSummary,
} from './scoring';
import { isValidSeed, type EndReason, type GameSession } from './session';

/** 가장 많이 번·잃은 코인 (기록에는 티커로 남긴다) */
export interface RecordCoin {
  ticker: string;
  pnl: number;
}

/** 기록 하나 (data-spec 9.2) */
export interface GameRecord {
  id: string;
  at: number;
  seed: number;
  schemaVersion: number;
  priceTick: PriceTickMode;
  endReason: EndReason;
  endCandle: number;
  finalAsset: number;
  grade: Grade;
  equity: number[];
  hold: number[] | null;
  holdFrom: number | null;
  drawdown: Drawdown;
  marks: TradeMark[];
  trades: TradeSummary;
  best: RecordCoin | null;
  worst: RecordCoin | null;
}

/** 읽은 기록: 형식 검사를 통과한 기록(저장 순서)과 건너뛴 개수 */
export interface ParsedRecords {
  records: GameRecord[];
  broken: number;
}

const TICKS = CANDLES.game * SUBSTEPS;
const GRADES: readonly string[] = ['S', 'A', 'B', 'C', 'D'];

/** 보관하는 최근 판 수 (PT-29, S-06 "최근 100판까지 보관해요") */
export function maxRecords(): number {
  return RECORDS.maxRecords;
}

/** 기록 id = "<at>-<seed>" (주소 /result/:recordId) */
export function recordId(at: number, seed: number): string {
  return `${at}-${seed}`;
}

/** 끝난 판의 결과로 기록을 만든다. at은 store가 정한 끝난 시각 (ms) */
export function createRecord(session: GameSession, result: GameResult, at: number): GameRecord {
  const { world } = session;
  const coin = (c: { coinId: number; pnl: number } | null): RecordCoin | null =>
    c && { ticker: world.coins[c.coinId]!.ticker, pnl: c.pnl };
  return {
    id: recordId(at, world.seed),
    at,
    seed: world.seed,
    schemaVersion: world.schemaVersion,
    priceTick: world.priceTick,
    endReason: result.endReason,
    endCandle: result.endCandle,
    finalAsset: result.finalAsset,
    grade: result.grade,
    equity: result.equity,
    hold: result.hold,
    holdFrom: result.holdFrom,
    drawdown: result.drawdown,
    marks: result.marks,
    trades: result.trades,
    best: coin(result.best),
    worst: coin(result.worst),
  };
}

/** 기록을 더한다. 최근 RECORDS.maxRecords판만 남기고 오래된 것부터 지운다 (PT-29) */
export function addRecord(
  records: readonly GameRecord[],
  record: GameRecord,
  max: number = RECORDS.maxRecords,
): GameRecord[] {
  return [...records, record].slice(-max);
}

/**
 * 저장된 글자를 읽는다 (data-spec 9.1·9.3). 없으면 0개.
 * JSON 배열이 아니면 0개 + 깨진 기록 1개. 형식 검사를 통과하지 못하거나 id가 앞의 기록과 겹치면 건너뛴다
 */
export function parseRecords(text: string | null): ParsedRecords {
  if (text === null) return { records: [], broken: 0 };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { records: [], broken: 1 };
  }
  if (!Array.isArray(value)) return { records: [], broken: 1 };
  const records: GameRecord[] = [];
  const ids = new Set<string>();
  let broken = 0;
  for (const item of value) {
    if (isGameRecord(item) && !ids.has(item.id)) {
      records.push(item);
      ids.add(item.id);
    } else broken += 1;
  }
  return { records, broken };
}

// ── 기록 요약 (S-02, S-06) ───────────────────────────────

const GRADE_ORDER: readonly Grade[] = ['S', 'A', 'B', 'C', 'D'];

/** 기록 정렬: 최신순 / 수익률순 (S-06). 수익률이 같으면 최신이 위 */
export type RecordSort = 'latest' | 'return';

export interface RecordsSummary {
  /** 최고 기록 = 최종 자산이 가장 큰 판. 같으면 먼저 낸 판 */
  best: GameRecord | null;
  /** 가장 높은 등급 (S-02). 등급은 저장할 때 정했으므로 최고 기록의 등급과 다를 수 있다 */
  bestGrade: Grade | null;
  /** 가장 최근 판 (S-02 최근 수익률) */
  latest: GameRecord | null;
  /** 평균 수익률 (중도 종료 포함). 기록이 없으면 null */
  averageReturn: number | null;
  /** 등급별 판 수 */
  distribution: Record<Grade, number>;
}

/** 기록 요약. records는 저장 순서(오래된 것이 앞) */
export function summarizeRecords(records: readonly GameRecord[]): RecordsSummary {
  const distribution: Record<Grade, number> = { S: 0, A: 0, B: 0, C: 0, D: 0 };
  let best: GameRecord | null = null;
  let sum = 0;
  for (const record of records) {
    distribution[record.grade] += 1;
    if (!best || record.finalAsset > best.finalAsset) best = record;
    sum += returnOf(record.finalAsset);
  }
  return {
    best,
    bestGrade: GRADE_ORDER.find((g) => distribution[g] > 0) ?? null,
    latest: records.at(-1) ?? null,
    averageReturn: records.length > 0 ? sum / records.length : null,
    distribution,
  };
}

/** 표에 보일 순서. 저장 순서는 그대로 두고 새 배열을 돌려준다 */
export function sortRecords(records: readonly GameRecord[], sort: RecordSort): GameRecord[] {
  const latestFirst = [...records].reverse();
  if (sort === 'latest') return latestFirst;
  return latestFirst.sort((a, b) => b.finalAsset - a.finalAsset);
}

/** 판별 수익률 막대의 판: 최근 RECORDS_VIEW.recentBars판, 오래된 것이 앞 */
export function recentRecords(records: readonly GameRecord[]): GameRecord[] {
  return records.slice(-RECORDS_VIEW.recentBars);
}

// ── 형식 검사 (data-spec 9.3) ───────────────────────────────

type Obj = Record<string, unknown>;

function isObject(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInt(value: unknown, min = -Infinity, max = Infinity): value is number {
  return Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max;
}

function isAssetPoints(value: unknown, length: number): value is number[] {
  return Array.isArray(value) && value.length === length && value.every((v) => isInt(v, 0));
}

function isMark(value: unknown): value is TradeMark {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    isInt(value[0], -1, TICKS - 1) &&
    (value[1] === 'buy' || value[1] === 'sell')
  );
}

function isCoin(value: unknown): value is RecordCoin | null {
  if (value === null) return true;
  return (
    isObject(value) && typeof value.ticker === 'string' && value.ticker !== '' && isInt(value.pnl)
  );
}

function isTrades(value: unknown): value is TradeSummary {
  if (!isObject(value)) return false;
  const { buy, sell, eventResponses, eventGains } = value;
  return (
    isInt(buy, 0) &&
    isInt(sell, 0) &&
    isInt(eventResponses, 0) &&
    isInt(eventGains, 0) &&
    eventGains <= eventResponses
  );
}

function isDrawdown(value: unknown, length: number): value is Drawdown {
  if (!isObject(value)) return false;
  const { ratio, peak, trough } = value;
  return (
    typeof ratio === 'number' &&
    ratio >= 0 &&
    ratio <= 1 &&
    isInt(peak, 0, length - 1) &&
    isInt(trough, 0, length - 1) &&
    peak <= trough
  );
}

/** 저장된 값 하나가 기록 형식인지 (data-spec 9.3). 하나라도 어기면 false */
export function isGameRecord(value: unknown): value is GameRecord {
  if (!isObject(value)) return false;
  const v = value;
  if (!isInt(v.at, 0) || typeof v.seed !== 'number' || !isValidSeed(v.seed)) return false;
  if (v.id !== recordId(v.at, v.seed) || !isInt(v.schemaVersion, 0)) return false;
  if (v.priceTick !== 'none' && v.priceTick !== 'tick') return false;
  if (v.endReason !== 'complete' && v.endReason !== 'quit') return false;
  if (!isInt(v.endCandle, 0, CANDLES.game) || !isInt(v.finalAsset, 0)) return false;
  if (typeof v.grade !== 'string' || !GRADES.includes(v.grade)) return false;
  const length = v.endCandle + 1;
  if (!isAssetPoints(v.equity, length) || v.equity.at(-1) !== v.finalAsset) return false;
  const noHold = v.hold === null && v.holdFrom === null;
  const hold = isAssetPoints(v.hold, length) && isInt(v.holdFrom, -1, TICKS - 1);
  if (!noHold && !hold) return false;
  if (!isDrawdown(v.drawdown, length) || !isTrades(v.trades)) return false;
  if (!Array.isArray(v.marks) || !v.marks.every(isMark)) return false;
  if (v.marks.length !== v.trades.buy + v.trades.sell) return false;
  return isCoin(v.best) && isCoin(v.worst);
}
