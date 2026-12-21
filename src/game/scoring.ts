// 결과 계산 (F-20): 끝난 판의 최종 자산·등급·총자산 점·끝까지 보유·최대 낙폭·매매 요약.
// 기준: FEATURES 2장 "결과 계산"·"등급", D-114.
// 돈은 체결로만 움직이므로(현금 + 묶인 현금 = 시작 자금 + 체결 흐름) 체결 내역을 처음부터 다시 적용해 캔들마다 총자산을 잰다.
// 묶인 현금은 총자산에 들어가므로, 묶지 않고 체결만 적용한 상태의 총자산이 실제 총자산과 같다.

import { GRADE, MONEY, RESULT, type Grade } from '@/config/game';
import { SUBSTEPS } from '@/config/world';
import { floorWon } from './money';
import { applyFill, createTradeState, totalAsset } from './portfolio';
import {
  candleProgress,
  priceAt,
  type EndReason,
  type GameSession,
  type GameState,
} from './session';
import type { Fill, Side, TradeState } from './types';

/** 최대 낙폭: 비율(0 이상)과 고점·저점의 총자산 점 번호. 떨어진 적 없으면 0, 0, 0 */
export interface Drawdown {
  ratio: number;
  peak: number;
  trough: number;
}

/** 코인 하나의 손익 (원 정수, 내림) */
export interface CoinPnl {
  coinId: number;
  pnl: number;
}

/** 매매 요약: 매수·매도 체결 수, 대응한 이벤트 수, 그중 이득인 수 */
export interface TradeSummary {
  buy: number;
  sell: number;
  eventResponses: number;
  eventGains: number;
}

/** 체결 표시 하나: 틱(준비 상태는 −1)과 방향 */
export type TradeMark = readonly [tick: number, side: Side];

/** 끝난 판의 결과 (data-spec 9.2의 계산 값) */
export interface GameResult {
  endReason: EndReason;
  /** 끝낸 캔들 수 0~600 (캔들 도중에 그만두면 그 캔들까지) */
  endCandle: number;
  /** 마지막으로 처리한 틱 (준비 상태에서 그만두면 −1). 평가 가격의 시점 */
  endTick: number;
  /** 최종 총자산 (원, 내림) = equity의 마지막 값 */
  finalAsset: number;
  grade: Grade;
  /** 총자산 점 (원, 내림), 길이 endCandle + 1. [0]은 재생 시작 직전, [k]는 k번째 캔들 끝(마지막은 종료 시점) */
  equity: number[];
  /** 끝까지 보유 총자산 점 (원, 내림), equity와 같은 길이. 매수가 없으면 null */
  hold: number[] | null;
  /** 첫 매수 틱 (준비 상태면 −1). 매수가 없으면 null */
  holdFrom: number | null;
  drawdown: Drawdown;
  marks: TradeMark[];
  trades: TradeSummary;
  /** 가장 많이 번 코인 (이익인 코인이 없으면 null) */
  best: CoinPnl | null;
  /** 가장 많이 잃은 코인 (손실인 코인이 없으면 null) */
  worst: CoinPnl | null;
}

/** 수익률 = 최종 자산 ÷ 시작 자금 − 1 */
export function returnOf(finalAsset: number): number {
  return finalAsset / MONEY.startCash - 1;
}

/** 등급: 최종 자산이 시작 자금 × (1 + 경계)에 닿는 첫 등급. 정수끼리 비교한다 (GRADE) */
export function gradeOf(finalAsset: number): Grade {
  const found = GRADE.thresholds.find(
    (t) => finalAsset * 10_000 >= MONEY.startCash * (10_000 + t.minBps),
  );
  return found ? found.grade : GRADE.lowest;
}

/** 등급 경계 (S-05 등급 눈금): 등급과 경계 수익률(비율). 가장 낮은 등급은 null */
export function gradeScale(): { grade: Grade; min: number | null }[] {
  return [
    ...GRADE.thresholds.map((t) => ({ grade: t.grade, min: t.minBps / 10_000 })),
    { grade: GRADE.lowest, min: null },
  ];
}

/** 최대 낙폭 (FEATURES 2장): 점들에서 고점 대비 가장 크게 떨어진 비율. 같은 비율이면 먼저 나온 것 */
export function maxDrawdown(points: readonly number[]): Drawdown {
  let best: Drawdown = { ratio: 0, peak: 0, trough: 0 };
  let peak = 0;
  points.forEach((value, i) => {
    if (value > points[peak]!) peak = i;
    const top = points[peak]!;
    if (top <= 0) return;
    const ratio = 1 - value / top;
    if (ratio > best.ratio) best = { ratio, peak, trough: i };
  });
  return best;
}

/** 총자산 점의 틱: [−1, 1번째 캔들 끝, …, (endCandle − 1)번째 캔들 끝, 종료 틱] */
export function pointTicks(endTick: number): number[] {
  const endCandle = candleProgress(endTick).current;
  const ticks = [-1];
  for (let k = 1; k <= endCandle; k += 1) ticks.push(Math.min(k * SUBSTEPS - 1, endTick));
  return ticks;
}

/**
 * 기록의 총자산 점 틱 (S-05 시각 라벨): 기록에는 끝낸 캔들 수만 있으므로 마지막 점을 그 캔들의 끝으로 본다.
 * 캔들 도중에 그만둔 판도 라벨은 캔들 단위라 시각이 정시로 보인다
 */
export function recordPointTicks(endCandle: number): number[] {
  return pointTicks(endCandle * SUBSTEPS - 1);
}

/** 체결들을 차례로 적용하며 점마다 총자산(원, 내림)을 잰다. 체결 내역은 틱 순서다 */
function assetPoints(
  session: GameSession,
  start: TradeState,
  fills: readonly Fill[],
  ticks: readonly number[],
): number[] {
  let state = start;
  let next = 0;
  return ticks.map((tick) => {
    while (next < fills.length && fills[next]!.tick <= tick) {
      state = applyFill(state, fills[next]!);
      next += 1;
    }
    return floorWon(totalAsset(state, (coinId) => priceAt(session, coinId, tick)));
  });
}

/**
 * 끝까지 보유 (D-114 ①): 첫 매수 틱에 체결된 매수만 같은 수량·금액으로 사고 남은 현금은 그대로 둔다.
 * 첫 매수 전 점은 시작 자금. 매수가 없으면 null
 */
function holdPoints(
  session: GameSession,
  fills: readonly Fill[],
  ticks: readonly number[],
): { hold: number[]; from: number } | null {
  const first = fills.find((f) => f.side === 'buy');
  if (!first) return null;
  const buys = fills.filter((f) => f.side === 'buy' && f.tick === first.tick);
  const coins = session.world.coins.length;
  const bought = buys.reduce(applyFill, createTradeState(coins));
  const hold = ticks.map((tick) =>
    tick < first.tick
      ? MONEY.startCash
      : floorWon(totalAsset(bought, (coinId) => priceAt(session, coinId, tick))),
  );
  return { hold, from: first.tick };
}

/** 체결 하나를 "주문하지 않았을 때"와 비교한 이득 (원, 반올림하지 않음). price는 비교 시점 가격 */
function fillGain(fill: Fill, price: number): number {
  return fill.side === 'sell'
    ? fill.amount - fill.fee - fill.quantity * price
    : fill.quantity * price - (fill.amount + fill.fee);
}

/** 이벤트 대응과 그중 이득 (D-114 ④): 체결이 생긴 닫힌 모달마다 비교 시점 가격으로 이득의 합을 본다 */
function eventResponses(
  session: GameSession,
  state: GameState,
  endTick: number,
): { responses: number; gains: number } {
  const horizon = RESULT.responseHorizonCandles * SUBSTEPS;
  let responses = 0;
  let gains = 0;
  for (const entry of state.eventLog) {
    const fills = state.trade.fills.slice(entry.fillsFrom, entry.fillsTo);
    if (fills.length === 0) continue;
    responses += 1;
    const gain = fills.reduce((sum, fill) => {
      const tick = Math.min(fill.tick + horizon, endTick);
      return sum + fillGain(fill, priceAt(session, fill.coinId, tick));
    }, 0);
    if (gain > 0) gains += 1;
  }
  return { responses, gains };
}

/**
 * 코인별 손익 (반올림하지 않음, D-114 ⑤): (매도로 받은 금액 − 수수료) − (매수 금액 + 수수료) + 끝 보유량 × 끝 가격.
 * 매매하지 않은 코인은 null. 모두 더하면 최종 총자산 − 시작 자금
 */
export function coinPnls(session: GameSession, state: GameState): (number | null)[] {
  const tick = state.clock.tick;
  const flows: (number | null)[] = session.world.coins.map(() => null);
  for (const fill of state.trade.fills) {
    const flow = fill.side === 'sell' ? fill.amount - fill.fee : -(fill.amount + fill.fee);
    flows[fill.coinId] = (flows[fill.coinId] ?? 0) + flow;
  }
  return flows.map((flow, coinId) =>
    flow === null
      ? null
      : flow + state.trade.holdings[coinId]!.quantity * priceAt(session, coinId, tick),
  );
}

/** 가장 많이 번·잃은 코인. 내린 금액이 0보다 크면 이익, 작으면 손실. 같으면 코인 순서가 앞선 것 */
function bestAndWorst(pnls: readonly (number | null)[]): {
  best: CoinPnl | null;
  worst: CoinPnl | null;
} {
  let best: CoinPnl | null = null;
  let worst: CoinPnl | null = null;
  pnls.forEach((value, coinId) => {
    if (value === null) return;
    const pnl = floorWon(value);
    if (pnl > 0 && (!best || pnl > best.pnl)) best = { coinId, pnl };
    if (pnl < 0 && (!worst || pnl < worst.pnl)) worst = { coinId, pnl };
  });
  return { best, worst };
}

/** 끝난 판의 결과. 끝나지 않은 판이면 오류 */
export function scoreGame(session: GameSession, state: GameState): GameResult {
  if (state.clock.phase !== 'ended' || state.endReason === null) {
    throw new RangeError('scoring: 끝난 판만 계산한다');
  }
  const endTick = state.clock.tick;
  const { fills } = state.trade;
  const ticks = pointTicks(endTick);
  const coins = session.world.coins.length;
  const equity = assetPoints(session, createTradeState(coins), fills, ticks);
  const finalAsset = equity.at(-1)!;
  const held = holdPoints(session, fills, ticks);
  const { responses, gains } = eventResponses(session, state, endTick);
  return {
    endReason: state.endReason,
    endCandle: ticks.length - 1,
    endTick,
    finalAsset,
    grade: gradeOf(finalAsset),
    equity,
    hold: held?.hold ?? null,
    holdFrom: held?.from ?? null,
    drawdown: maxDrawdown(equity),
    marks: fills.map((f) => [f.tick, f.side] as const),
    trades: {
      buy: fills.filter((f) => f.side === 'buy').length,
      sell: fills.filter((f) => f.side === 'sell').length,
      eventResponses: responses,
      eventGains: gains,
    },
    ...bestAndWorst(coinPnls(session, state)),
  };
}
