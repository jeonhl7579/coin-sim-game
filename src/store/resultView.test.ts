import { describe, expect, it } from 'vitest';
import { recordId, type GameRecord } from '@/game/records';
import { toResultView } from './resultView';

const START = 10_000_000;

/** 화면 값 검사용 기록. 212캔들에 그만둔 판 */
function record(overrides: Partial<GameRecord> = {}): GameRecord {
  const equity = Array.from({ length: 213 }, (_, k) => START + k * 1000);
  equity[100] = 9_000_000;
  const base: GameRecord = {
    id: recordId(1_700_000_000_000, 7),
    at: 1_700_000_000_000,
    seed: 7,
    schemaVersion: 1,
    priceTick: 'none',
    endReason: 'quit',
    endCandle: 212,
    finalAsset: equity.at(-1)!,
    grade: 'C',
    equity,
    hold: equity.map((v) => v - 500_000),
    holdFrom: 44,
    drawdown: { ratio: 0.1, peak: 99, trough: 100 },
    marks: [
      [-1, 'buy'],
      [44, 'buy'],
      [999, 'sell'],
    ],
    trades: { buy: 2, sell: 1, eventResponses: 2, eventGains: 1 },
    best: { ticker: 'ARK', pnl: 842_000 },
    worst: { ticker: 'JLT', pnl: -336_000 },
  };
  return { ...base, ...overrides };
}

describe('결과 화면 값 (S-05)', () => {
  it('중도 종료 칩, 최종 자산, 수익률, 등급 눈금', () => {
    const view = toResultView(record());
    expect(view.quitProgress).toBe('212/600');
    expect(view.finalAssetText).toBe('10,212,000');
    expect(view.returnDelta).toEqual({ text: '2.1%', direction: 'up' });
    expect(view.scale.map((g) => [g.grade, g.bound, g.current])).toEqual([
      ['S', '+30%', false],
      ['A', '+15%', false],
      ['B', '+5%', false],
      ['C', '−5%', true],
      ['D', '미만', false],
    ]);
    expect(toResultView(record({ endReason: 'complete' })).quitProgress).toBeNull();
  });

  it('그래프: 점은 판 전체(600캔들) 기준, 체결 표시는 그 틱이 든 캔들 끝 점, 점마다 시각', () => {
    const { graph } = toResultView(record());
    expect(graph.total).toBe(600);
    expect(graph.marks).toEqual([
      { x: 0, point: 0, side: 'buy' },
      { x: 5 / 600, point: 5, side: 'buy' },
      { x: 100 / 600, point: 100, side: 'sell' },
    ]);
    expect(graph.times).toHaveLength(213);
    // 본게임은 D+1 09:00에 시작, 점 k는 k번째 캔들 끝
    expect(graph.times.slice(0, 2)).toEqual(['D+1 09:00', 'D+1 10:00']);
    expect(graph.times.at(-1)).toBe('D+10 05:00');
    expect(graph.drawdown).toEqual({ peak: 99, trough: 100, text: '10.0%' });
    expect([graph.startText, graph.endText]).toEqual(['10,000,000', '10,212,000']);
  });

  it('카드: 최대 낙폭 시각, 끝까지 보유와 비교·첫 매수 기준, 매매 횟수와 대응, 최고·최저 코인', () => {
    const { cards } = toResultView(record());
    expect(cards.drawdown).toEqual({
      delta: { text: '10.0%', direction: 'down' },
      when: 'D+5 12:00 → D+5 13:00',
    });
    expect(cards.hold).toEqual({
      delta: { text: '2.9%', direction: 'down' },
      note: '내 매매가 5.0%p 더 나았어요',
      basis: '첫 매수 D+1 13:30 기준',
    });
    expect(cards.trades).toEqual({
      total: '3회',
      detail: '매수 2 · 매도 1 · 이벤트 대응 2회 (이득 1회)',
      best: { ticker: 'ARK', text: '842,000' },
      worst: { ticker: 'JLT', text: '336,000' },
    });
  });

  it('끝까지 보유가 나았으면 그쪽 문구, 대응이 없으면 대응 줄을 뺀다', () => {
    const r = record();
    const view = toResultView(
      record({
        hold: r.equity.map((v) => v + 300_000),
        trades: { buy: 2, sell: 1, eventResponses: 0, eventGains: 0 },
        best: null,
      }),
    );
    expect(view.cards.hold!.note).toBe('끝까지 들고 있었던 쪽이 3.0%p 나았어요');
    expect(view.cards.trades.detail).toBe('매수 2 · 매도 1');
    expect(view.cards.trades.best).toBeNull();
  });

  it('떨어진 적 없으면 낙폭 구간·시각이 없다', () => {
    const view = toResultView(record({ drawdown: { ratio: 0, peak: 0, trough: 0 } }));
    expect(view.graph.drawdown).toBeNull();
    expect(view.cards.drawdown).toEqual({ delta: { text: '0.0%', direction: 'flat' }, when: null });
  });

  it('매매 없음, 준비 상태에서 그만둔 판', () => {
    const none = toResultView(
      record({
        endCandle: 0,
        equity: [START],
        finalAsset: START,
        hold: null,
        holdFrom: null,
        drawdown: { ratio: 0, peak: 0, trough: 0 },
        marks: [],
        trades: { buy: 0, sell: 0, eventResponses: 0, eventGains: 0 },
        best: null,
        worst: null,
      }),
    );
    expect([none.noTrade, none.beforeStart, none.cashText]).toEqual([true, false, '10,000,000']);
    expect(none.cards.hold).toBeNull();
    const ready = toResultView(
      record({
        endCandle: 0,
        equity: [9_999_500],
        finalAsset: 9_999_500,
        hold: [9_999_500],
        holdFrom: -1,
        drawdown: { ratio: 0, peak: 0, trough: 0 },
        marks: [[-1, 'buy']],
        trades: { buy: 1, sell: 0, eventResponses: 0, eventGains: 0 },
      }),
    );
    expect([ready.noTrade, ready.beforeStart, ready.quitProgress]).toEqual([false, true, '0/600']);
    expect(ready.cards.hold!.basis).toBe('첫 매수 D+1 09:00 기준');
  });
});
