import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { MONEY, RECORDS } from '@/config/game';
import { CANDLES, SUBSTEPS } from '@/config/world';
import type { StatsFile } from '@/engine/statsSchema';
import { play } from './clock';
import {
  addRecord,
  createRecord,
  isGameRecord,
  parseRecords,
  recentRecords,
  recordId,
  sortRecords,
  summarizeRecords,
  type GameRecord,
} from './records';
import { scoreGame } from './scoring';
import {
  applyOrder,
  createGameState,
  createSession,
  quitGame,
  resumeEvent,
  stepGame,
  type GameState,
} from './session';

const stats: StatsFile = fixture;
const SEED = 20_261_214;
const session = createSession(stats, SEED, 'none');
const AT = 1_734_700_000_000;
const TICKS = CANDLES.game * SUBSTEPS;

/** 준비 상태에서 코인 두 개를 사고 끝까지 진행한 판 */
function playedGame(): GameState {
  let state = createGameState(session);
  for (const coinId of [0, 3]) {
    state = applyOrder(session, state, { type: 'marketBuy', coinId, amount: 2_000_000 }).state;
  }
  state = { ...state, clock: play(state.clock) };
  while (state.clock.phase !== 'ended') {
    state = stepGame(session, state, 300 * TICKS);
    if (state.clock.phase === 'event') state = resumeEvent(state);
  }
  return state;
}

const ended = playedGame();
const record = createRecord(session, scoreGame(session, ended), AT);

/** 형식 검사용 작은 기록 (준비 상태에서 그만둔 판) */
function small(at: number): GameRecord {
  return {
    id: recordId(at, 7),
    at,
    seed: 7,
    schemaVersion: 1,
    priceTick: 'none',
    endReason: 'quit',
    endCandle: 0,
    finalAsset: MONEY.startCash,
    grade: 'C',
    equity: [MONEY.startCash],
    hold: null,
    holdFrom: null,
    drawdown: { ratio: 0, peak: 0, trough: 0 },
    marks: [],
    trades: { buy: 0, sell: 0, eventResponses: 0, eventGains: 0 },
    best: null,
    worst: null,
  };
}

describe('기록 만들기 (data-spec 9.2)', () => {
  it('id는 "<at>-<seed>", 시드·통계 schemaVersion·호가 모드를 남긴다', () => {
    expect(recordId(AT, SEED)).toBe(`${AT}-${SEED}`);
    expect(record).toMatchObject({
      id: `${AT}-${SEED}`,
      at: AT,
      seed: SEED,
      schemaVersion: session.world.schemaVersion,
      priceTick: 'none',
      endReason: 'complete',
      endCandle: CANDLES.game,
    });
  });

  it('결과 값을 그대로 담고, 코인은 티커로 남긴다', () => {
    const result = scoreGame(session, ended);
    expect(record).toMatchObject({
      finalAsset: result.finalAsset,
      grade: result.grade,
      equity: result.equity,
      hold: result.hold,
      holdFrom: -1,
      drawdown: result.drawdown,
      marks: result.marks,
      trades: result.trades,
    });
    const tickers = session.world.coins.map((c) => c.ticker);
    for (const [coin, kept] of [
      [result.best, record.best],
      [result.worst, record.worst],
    ] as const) {
      expect(kept).toEqual(coin && { ticker: tickers[coin.coinId], pnl: coin.pnl });
    }
    expect(record.best ?? record.worst).not.toBeNull();
  });

  it('만든 기록은 형식 검사를 통과하고 JSON으로 저장했다 읽어도 같다', () => {
    expect(isGameRecord(record)).toBe(true);
    const quit = createRecord(
      session,
      scoreGame(session, quitGame(createGameState(session))),
      AT + 1,
    );
    expect(isGameRecord(quit)).toBe(true);
    expect(parseRecords(JSON.stringify([record, quit]))).toEqual({
      records: [record, quit],
      broken: 0,
    });
  });
});

describe('기록 읽기 (data-spec 9.1·9.3)', () => {
  it('없으면 0개, JSON 배열이 아니면 0개 + 깨진 기록 1개', () => {
    expect(parseRecords(null)).toEqual({ records: [], broken: 0 });
    expect(parseRecords('{"a":')).toEqual({ records: [], broken: 1 });
    expect(parseRecords('{}')).toEqual({ records: [], broken: 1 });
    expect(parseRecords('[]')).toEqual({ records: [], broken: 0 });
  });

  it('깨진 기록과 id가 겹치는 기록은 건너뛰고 나머지는 저장 순서대로 읽는다', () => {
    const a = small(1);
    const b = small(2);
    const text = JSON.stringify([a, { ...a, finalAsset: 1 }, 3, a, b]);
    expect(parseRecords(text)).toEqual({ records: [a, b], broken: 3 });
  });

  it.each<[string, (r: GameRecord) => unknown]>([
    ['배열', (r) => [r]],
    ['id가 at-seed와 다름', (r) => ({ ...r, id: 'x' })],
    ['at이 정수가 아님', (r) => ({ ...r, at: 1.5, id: '1.5-7' })],
    ['시드가 범위 밖', (r) => ({ ...r, seed: 2 ** 32, id: `${r.at}-${2 ** 32}` })],
    ['schemaVersion이 숫자가 아님', (r) => ({ ...r, schemaVersion: '1' })],
    ['호가 모드', (r) => ({ ...r, priceTick: 'x' })],
    ['종료 이유', (r) => ({ ...r, endReason: 'x' })],
    ['종료 캔들이 600 초과', (r) => ({ ...r, endCandle: 601 })],
    ['최종 자산이 음수', (r) => ({ ...r, finalAsset: -1, equity: [-1] })],
    ['등급', (r) => ({ ...r, grade: 'E' })],
    ['총자산 점 길이 ≠ 종료 캔들 + 1', (r) => ({ ...r, equity: [r.finalAsset, r.finalAsset] })],
    ['총자산 마지막 점 ≠ 최종 자산', (r) => ({ ...r, equity: [r.finalAsset + 1] })],
    ['총자산 점이 정수가 아님', (r) => ({ ...r, finalAsset: 0.5, equity: [0.5] })],
    ['끝까지 보유만 있고 첫 매수 틱 없음', (r) => ({ ...r, hold: r.equity })],
    ['첫 매수 틱만 있음', (r) => ({ ...r, holdFrom: -1 })],
    ['끝까지 보유 길이가 다름', (r) => ({ ...r, hold: [1, 2], holdFrom: -1 })],
    ['첫 매수 틱이 범위 밖', (r) => ({ ...r, hold: r.equity, holdFrom: 6000 })],
    ['낙폭 비율이 1 초과', (r) => ({ ...r, drawdown: { ratio: 1.5, peak: 0, trough: 0 } })],
    ['낙폭 저점이 범위 밖', (r) => ({ ...r, drawdown: { ratio: 0, peak: 0, trough: 1 } })],
    ['낙폭이 객체가 아님', (r) => ({ ...r, drawdown: null })],
    [
      '체결 표시 틱이 범위 밖',
      (r) => ({ ...r, marks: [[6000, 'buy']], trades: { ...r.trades, buy: 1 } }),
    ],
    ['체결 표시 방향', (r) => ({ ...r, marks: [[0, 'x']], trades: { ...r.trades, buy: 1 } })],
    ['체결 표시 개수 ≠ 매수 + 매도', (r) => ({ ...r, marks: [[0, 'buy']] })],
    ['이득 > 대응', (r) => ({ ...r, trades: { ...r.trades, eventGains: 1 } })],
    ['횟수가 음수', (r) => ({ ...r, trades: { ...r.trades, sell: -1 } })],
    ['코인 티커가 비었음', (r) => ({ ...r, best: { ticker: '', pnl: 1 } })],
    ['코인 손익이 정수가 아님', (r) => ({ ...r, worst: { ticker: 'ABC', pnl: -0.5 } })],
    ['필드가 빠짐', (r) => ({ ...r, trades: undefined })],
  ])('형식 검사 실패: %s', (_, broken) => {
    expect(isGameRecord(small(1))).toBe(true);
    expect(isGameRecord(broken(small(1)))).toBe(false);
  });

  it('형식 검사를 통과하는 값: 끝까지 보유가 있는 판, 코인 손익', () => {
    const r = small(1);
    expect(isGameRecord({ ...r, hold: r.equity, holdFrom: -1 })).toBe(true);
    expect(isGameRecord({ ...r, best: { ticker: 'ABC', pnl: 10 }, worst: null })).toBe(true);
  });
});

describe('기록 더하기 (PT-29)', () => {
  it(`최근 ${RECORDS.maxRecords}판만 남기고 오래된 것부터 지운다`, () => {
    const many = Array.from({ length: RECORDS.maxRecords }, (_, i) => small(i));
    const next = addRecord(many, small(1000));
    expect(next).toHaveLength(RECORDS.maxRecords);
    expect(next[0]!.at).toBe(1);
    expect(next.at(-1)!.at).toBe(1000);
    expect(addRecord([small(1), small(2)], small(3), 2).map((r) => r.at)).toEqual([2, 3]);
    expect(addRecord([], small(1))).toEqual([small(1)]);
  });
});

describe('기록 요약 (S-02, S-06)', () => {
  /** 최종 자산과 등급만 다른 기록 (저장 순서 = at 순서) */
  function made(at: number, finalAsset: number, grade: GameRecord['grade']): GameRecord {
    return { ...small(at), finalAsset, equity: [finalAsset], grade };
  }
  const records = [
    made(1, 11_000_000, 'B'),
    made(2, 9_000_000, 'D'),
    made(3, 13_100_000, 'S'),
    made(4, 13_100_000, 'S'),
    made(5, 10_000_000, 'C'),
  ];

  it('최고 기록(같으면 먼저 낸 판), 최고 등급, 최근 판, 평균 수익률, 등급 분포', () => {
    const summary = summarizeRecords(records);
    expect(summary.best!.at).toBe(3);
    expect(summary.bestGrade).toBe('S');
    expect(summary.latest!.at).toBe(5);
    expect(summary.averageReturn).toBeCloseTo((0.1 - 0.1 + 0.31 + 0.31 + 0) / 5, 12);
    expect(summary.distribution).toEqual({ S: 2, A: 0, B: 1, C: 1, D: 1 });
    expect(summarizeRecords([])).toEqual({
      best: null,
      bestGrade: null,
      latest: null,
      averageReturn: null,
      distribution: { S: 0, A: 0, B: 0, C: 0, D: 0 },
    });
  });

  it('정렬: 최신순, 수익률순(같으면 최신이 위). 저장 순서는 그대로', () => {
    expect(sortRecords(records, 'latest').map((r) => r.at)).toEqual([5, 4, 3, 2, 1]);
    expect(sortRecords(records, 'return').map((r) => r.at)).toEqual([4, 3, 1, 5, 2]);
    expect(records.map((r) => r.at)).toEqual([1, 2, 3, 4, 5]);
  });

  it('막대는 최근 20판, 오래된 것이 앞', () => {
    const many = Array.from({ length: 25 }, (_, i) => small(i));
    const recent = recentRecords(many);
    expect(recent).toHaveLength(20);
    expect(recent[0]!.at).toBe(5);
    expect(recent.at(-1)!.at).toBe(24);
  });
});
