import type { Grade } from '@/config/game';
import {
  formatGameTime,
  formatGradeBound,
  formatRate,
  formatRatePoint,
  formatRecordDate,
  formatSignedWon,
  formatWon,
  tickTime,
  type Direction,
} from '@/game/format';
import type { GameRecord } from '@/game/records';
import { gradeScale, recordPointTicks, returnOf } from '@/game/scoring';
import { candleProgress } from '@/game/session';

// 결과 화면(S-05)에 보일 값: 기록 하나를 표시 글자와 그래프 좌표로 바꾼다.
// 방금 끝난 판(store의 결과)과 지난 기록(loader가 읽은 기록)이 같은 기록 형식이라 같은 함수를 쓴다.
// 계산은 game이 끝냈고(scoring, records), 여기서는 표시만 정한다 (D-27).

export interface Delta {
  text: string;
  direction: Direction;
}

/** 그래프 위 체결 표시: x는 판 전체 폭의 비율(0~1), point는 총자산 점 번호 */
export interface GraphMark {
  x: number;
  point: number;
  side: 'buy' | 'sell';
}

export interface ResultGraphView {
  /** 총자산 점 (원). 점 k의 x = k ÷ 전체 캔들 수 */
  equity: readonly number[];
  /** 끝까지 보유 점 (원). 매수가 없으면 null */
  hold: readonly number[] | null;
  /** 전체 캔들 수 (600). 중도 종료면 점이 오른쪽까지 가지 않는다 */
  total: number;
  marks: GraphMark[];
  /** 최대 낙폭 구간(점 번호)과 칩 글자. 떨어진 적 없으면 null */
  drawdown: { peak: number; trough: number; text: string } | null;
  /** 점마다 게임 시각 (재생 중 "▶ 재생 중 · D+3 14:00") */
  times: string[];
  /** 그래프 시작·끝 금액 라벨 */
  startText: string;
  endText: string;
}

export interface ResultView {
  id: string;
  /** 지난 기록의 날짜 (2026-11-16 21:40) */
  dateText: string;
  /** 중도 종료면 "212/600" (칩 "중도 종료 · 212/600 캔들"), 아니면 null */
  quitProgress: string | null;
  /** 매매를 한 번도 안 함 (S-05 "매매 없음") */
  noTrade: boolean;
  /** 재생을 시작하기 전(준비 상태)에 그만두고 매매는 있음 (그래프 대신 안내 한 줄) */
  beforeStart: boolean;
  /** 최종 수익률 (비율, 0%부터 올라가는 연출에 쓴다) */
  returnRatio: number;
  returnDelta: Delta;
  finalAssetText: string;
  /** 매매 없음 안내의 현금 (현금 10,000,000이 그대로예요) */
  cashText: string;
  grade: Grade;
  scale: { grade: Grade; bound: string; current: boolean }[];
  graph: ResultGraphView;
  cards: {
    drawdown: { delta: Delta; when: string | null };
    /** 끝까지 보유 (매수가 없으면 null) */
    hold: { delta: Delta; note: string; basis: string } | null;
    trades: {
      total: string;
      detail: string;
      best: { ticker: string; text: string } | null;
      worst: { ticker: string; text: string } | null;
    };
  };
}

/** 체결 틱이 들어간 총자산 점: 준비 상태는 0, 그 밖에는 그 틱이 든 캔들의 끝 */
function markPoint(tick: number): number {
  return tick < 0 ? 0 : candleProgress(tick).current;
}

/** 기록 → 결과 화면 값 */
export function toResultView(record: GameRecord): ResultView {
  const total = candleProgress(-1).total;
  const times = recordPointTicks(record.endCandle).map((tick) => formatGameTime(tickTime(tick)));
  const returnRatio = returnOf(record.finalAsset);
  const { drawdown, trades } = record;
  const ddDelta = formatRate(drawdown.ratio);
  const hold = record.hold;
  let holdCard: ResultView['cards']['hold'] = null;
  if (hold && record.holdFrom !== null) {
    const holdRatio = returnOf(hold.at(-1)!);
    const diff = returnRatio - holdRatio;
    const point = formatRatePoint(diff);
    holdCard = {
      delta: formatRate(holdRatio),
      note:
        diff >= 0 ? `내 매매가 ${point} 더 나았어요` : `끝까지 들고 있었던 쪽이 ${point} 나았어요`,
      basis: `첫 매수 ${formatGameTime(tickTime(record.holdFrom))} 기준`,
    };
  }
  const detail = [`매수 ${trades.buy}`, `매도 ${trades.sell}`];
  if (trades.eventResponses > 0) {
    detail.push(`이벤트 대응 ${trades.eventResponses}회 (이득 ${trades.eventGains}회)`);
  }
  const coin = (c: GameRecord['best']) =>
    c && { ticker: c.ticker, text: formatSignedWon(c.pnl).text };
  return {
    id: record.id,
    dateText: formatRecordDate(record.at),
    quitProgress: record.endReason === 'quit' ? `${record.endCandle}/${total}` : null,
    noTrade: record.marks.length === 0,
    beforeStart: record.marks.length > 0 && record.endCandle === 0,
    returnRatio,
    returnDelta: formatRate(returnRatio),
    finalAssetText: formatWon(record.finalAsset),
    cashText: formatWon(record.equity[0]!),
    grade: record.grade,
    scale: gradeScale().map((g) => ({
      grade: g.grade,
      bound: formatGradeBound(g.min),
      current: g.grade === record.grade,
    })),
    graph: {
      equity: record.equity,
      hold,
      total,
      marks: record.marks.map(([tick, side]) => ({
        x: markPoint(tick) / total,
        point: markPoint(tick),
        side,
      })),
      drawdown:
        drawdown.ratio > 0 && ddDelta.direction !== 'flat'
          ? { peak: drawdown.peak, trough: drawdown.trough, text: ddDelta.text }
          : null,
      times,
      startText: formatWon(record.equity[0]!),
      endText: formatWon(record.finalAsset),
    },
    cards: {
      drawdown: {
        delta: { text: ddDelta.text, direction: ddDelta.direction === 'flat' ? 'flat' : 'down' },
        when:
          ddDelta.direction === 'flat'
            ? null
            : `${times[drawdown.peak]} → ${times[drawdown.trough]}`,
      },
      hold: holdCard,
      trades: {
        total: `${trades.buy + trades.sell}회`,
        detail: detail.join(' · '),
        best: coin(record.best),
        worst: coin(record.worst),
      },
    },
  };
}

/** 수익률 글자 (S-05 ⑤에서 0%부터 올라가는 동안에도 같은 형식) */
export function resultRateText(ratio: number): string {
  return formatRate(ratio).text;
}
