// 한 판 (P-2, P-3): 통계 불러오기와 세계 생성을 감싸 store에 주고(D-23), 시계 진행·틱 처리·주문을 묶는다.
// store는 engine을 import할 수 없으므로 판에 필요한 engine 기능은 이 파일을 거친다.
// 모든 함수는 상태를 바꾸지 않고 새 상태를 돌려준다. store는 stepGame 결과로 틱마다 set을 한 번만 한다.

import { MONEY, PRICE_CHANGE } from '@/config/game';
import { PRICE_TICK, type PriceTickMode } from '@/config/candles';
import { CANDLES, SUBSTEPS } from '@/config/world';
import { createFeed, tickPosition, type Feed } from '@/engine/feed';
import { loadStats } from '@/engine/loadStats';
import type { StatsFile } from '@/engine/statsSchema';
import type { Candle, GameWorld, NewsItem, WorldEvent } from '@/engine/types';
import { generateWorld } from '@/engine/world';
import {
  advanceClock,
  closeEvent,
  createClock,
  endClock,
  openEvent,
  type ClockState,
} from './clock';
import { eventTick, needsModal, runChoice, type ChoiceOutcome, type EventChoice } from './events';
import {
  cancelOrder,
  matchOrders,
  maxLimitBuyQuantity,
  maxMarketBuyAmount,
  placeLimit,
  placeMarketBuy,
  placeMarketSell,
  settleOrders,
} from './orders';
import { buyAmount, feeOf, floorQuantity, floorWon, sellAmount } from './money';
import {
  availableQuantity,
  averagePrice,
  createTradeState,
  holdingOf,
  holdingValue,
  totalAsset,
  unrealizedPnl,
} from './portfolio';
import type { MarketView, OrderRejection, OrderResult, Side, TradeState } from './types';

/** 시드는 32비트 부호 없는 정수다 (mulberry32, F-05) */
export const SEED_MAX = 2 ** 32 - 1;

/** 한 판에서 바뀌지 않는 것: 미리 만든 세계와 시세 공급 */
export interface GameSession {
  world: GameWorld;
  feed: Feed;
  /** 일시정지 틱 → 그 틱의 이벤트 (한 틱에 하나, D-108) */
  eventsByTick: ReadonlyMap<number, WorldEvent>;
}

/** 모달로 뜬 이벤트 (P-4) */
export interface OpenEvent {
  eventId: number;
  /** 모달을 열 때의 체결 수. 이번 이벤트에서 직접 주문으로 체결된 건수를 셀 때 쓴다 */
  fillsAtOpen: number;
}

/** 닫힌 이벤트 모달 하나 (결과의 이벤트 대응, D-114). 그 모달에서 생긴 체결은 trade.fills[fillsFrom, fillsTo) */
export interface EventLogEntry {
  eventId: number;
  fillsFrom: number;
  fillsTo: number;
}

/** 판이 끝난 이유: 마지막 캔들까지 / 도중에 그만둠 (P-5, P-6) */
export type EndReason = 'complete' | 'quit';

/** 한 판에서 바뀌는 것 */
export interface GameState {
  clock: ClockState;
  trade: TradeState;
  /** 모달 중인 이벤트 (시계가 'event'일 때만) */
  event: OpenEvent | null;
  /** 끝났으면 이유, 아니면 null */
  endReason: EndReason | null;
  /** 닫힌 이벤트 모달, 닫은 순서. 선택지·[주문 완료하고 재개]·그만두기로 닫힌다 */
  eventLog: readonly EventLogEntry[];
}

/** 주문 입력 (F-16, F-17). 시장가 매수는 금액, 나머지는 수량 (D-98 ②) */
export type OrderAction =
  | { type: 'marketBuy'; coinId: number; amount: number }
  | { type: 'marketSell'; coinId: number; quantity: number }
  | { type: 'limit'; coinId: number; side: Side; price: number; quantity: number }
  | { type: 'cancel'; orderId: number };

/** 게임용 통계를 불러온다 (engine loadStats, 실패하면 오류를 그대로 넘긴다) */
export function loadGameStats(): Promise<StatsFile> {
  return loadStats();
}

export function isValidSeed(seed: number): boolean {
  return Number.isInteger(seed) && seed >= 0 && seed <= SEED_MAX;
}

/**
 * 주소의 ?seed= 값 (D-100). 10진수 정수 글자이고 시드 범위 안이면 그 값, 아니면 null.
 * 없거나 잘못되면 store가 무작위 시드를 쓴다 (잘못되면 콘솔 경고, D-101)
 */
export function parseSeed(text: string | null): number | null {
  if (text === null || !/^\d{1,10}$/.test(text)) return null;
  const seed = Number(text);
  return isValidSeed(seed) ? seed : null;
}

/** 주소의 ?tick= 값: '1'이면 호가 모드, 아니면 기본 모드 (PT-18, D-87) */
export function parsePriceTick(text: string | null): PriceTickMode {
  return text === '1' ? 'tick' : PRICE_TICK.defaultMode;
}

/** 판 만들기: 시드와 호가 모드로 세계를 만들고 시세 공급을 연다 */
export function createSession(
  stats: StatsFile,
  seed: number,
  priceTick: PriceTickMode,
): GameSession {
  if (!isValidSeed(seed)) throw new RangeError(`session: 시드는 0~${SEED_MAX}의 정수 (${seed})`);
  const world = generateWorld(stats, seed, priceTick);
  const eventsByTick = new Map(world.events.map((e) => [eventTick(e), e] as const));
  return { world, feed: createFeed(world), eventsByTick };
}

/** 준비 상태의 새 판: 시작 자금, 보유 없음, 시계 −1 */
export function createGameState(session: GameSession): GameState {
  return {
    clock: createClock(),
    trade: createTradeState(session.world.coins.length),
    event: null,
    endReason: null,
    eventLog: [],
  };
}

/** 그 틱의 현재가. 준비 상태(−1)는 과거 구간의 마지막 종가 (D-98 ①) */
export function priceAt(session: GameSession, coinId: number, tick: number): number {
  if (tick < 0) return session.feed.history(coinId).at(-1)!.close;
  return session.feed.price(coinId, tick);
}

/** 지금 틱에서 주문할 때 보는 시장 */
export function marketView(session: GameSession, tick: number): MarketView {
  return {
    tick,
    priceTick: session.world.priceTick,
    price: (coinId) => priceAt(session, coinId, tick),
  };
}

/**
 * 등락률 (F-26, D-100): 지금 가격 ÷ PRICE_CHANGE.lookbackCandles캔들 전 같은 세부 단계의 가격 − 1.
 * 준비 상태는 과거 구간 마지막 종가 ÷ 그만큼 전 캔들의 종가. 기준이 과거 구간이면 과거 캔들에서 읽는다
 */
export function priceChange(session: GameSession, coinId: number, tick: number): number {
  const lookback = PRICE_CHANGE.lookbackCandles;
  const history = session.feed.history(coinId);
  const now = priceAt(session, coinId, tick);
  let base: number;
  if (tick < 0) {
    base = history[CANDLES.history - 1 - lookback]!.close;
  } else if (tick >= lookback * SUBSTEPS) {
    base = session.feed.price(coinId, tick - lookback * SUBSTEPS);
  } else {
    const { candle, substep } = tickPosition(tick);
    base = history[candle - lookback]!.substeps[substep - 1]!;
  }
  return now / base - 1;
}

/** 캔들 칸 번호 (과거 구간 0~99, 본게임 100~699)와 그때까지의 캔들 (차트) */
export interface IndexedCandle {
  index: number;
  candle: Candle;
}

/** 본게임 캔들 칸 k의 마지막 틱 */
function lastTickOf(index: number): number {
  return (index - CANDLES.history) * SUBSTEPS + SUBSTEPS - 1;
}

/**
 * 그 틱까지 차트에 보이는 캔들 전체 (처음 그릴 때·코인을 바꿀 때 setData, D-28):
 * 과거 구간 + 끝난 본게임 캔들 + 진행 중인 캔들. 준비 상태(−1)는 과거 구간만
 */
export function candlesUpTo(session: GameSession, coinId: number, tick: number): Candle[] {
  const candles = session.feed.history(coinId).slice();
  if (tick < 0) return candles;
  const { candle: current } = tickPosition(tick);
  for (let index = CANDLES.history; index < current; index += 1) {
    candles.push(session.feed.candle(coinId, lastTickOf(index)));
  }
  candles.push(session.feed.candle(coinId, tick));
  return candles;
}

/**
 * fromTick 뒤 ~ toTick까지 바뀐 캔들 (틱마다 series.update, D-28).
 * 한 번에 여러 틱이 지나 캔들을 넘어가도 지나간 캔들을 빠짐없이 완성된 모양으로 준다
 */
export function candleUpdates(
  session: GameSession,
  coinId: number,
  fromTick: number,
  toTick: number,
): IndexedCandle[] {
  if (toTick <= fromTick || toTick < 0) return [];
  const first = tickPosition(Math.max(0, fromTick + 1)).candle;
  const last = tickPosition(toTick).candle;
  const updates: IndexedCandle[] = [];
  for (let index = first; index <= last; index += 1) {
    const tick = Math.min(toTick, lastTickOf(index));
    updates.push({ index, candle: session.feed.candle(coinId, tick) });
  }
  return updates;
}

/** 총자산 = 현금 + 묶인 현금 + 보유 코인을 지금 가격으로 평가 (반올림하지 않음, 표시할 때 내림) */
export function totalAssetOf(session: GameSession, state: GameState): number {
  return totalAsset(state.trade, (coinId) => priceAt(session, coinId, state.clock.tick));
}

/** 총자산 수익률 = 총자산 ÷ 시작 자금 − 1 */
export function totalReturnOf(session: GameSession, state: GameState): number {
  return totalAssetOf(session, state) / MONEY.startCash - 1;
}

/**
 * 경과 시간만큼 진행한다 (P-3): 지나간 틱마다 그 세부 단계 가격으로 지정가를 판정하고 이벤트를 확인한다.
 * 모달을 띄울 이벤트면 그 틱에서 멈추고 'event' 상태가 된다. 남은 경과 시간은 버린다 (P-4).
 * 마지막 틱을 지나면 판 끝 정산(남은 지정가 취소, 묶인 현금 반환, P-5)을 한다.
 * 재생 중이 아니면 그대로 돌려준다
 */
export function stepGame(session: GameSession, state: GameState, elapsedMs: number): GameState {
  const clock = advanceClock(state.clock, elapsedMs, session.feed.tickCount);
  if (clock === state.clock) return state;
  let trade = state.trade;
  for (let tick = state.clock.tick + 1; tick <= clock.tick; tick += 1) {
    trade = matchOrders(trade, tick, (coinId) => session.feed.price(coinId, tick)).state;
    const event = session.eventsByTick.get(tick);
    if (event && needsModal(event, trade)) {
      return {
        clock: openEvent(clock, tick),
        trade,
        event: { eventId: event.id, fillsAtOpen: trade.fills.length },
        endReason: null,
        eventLog: state.eventLog,
      };
    }
  }
  if (clock.phase === 'ended') {
    return {
      clock,
      trade: settleOrders(trade),
      event: null,
      endReason: 'complete',
      eventLog: state.eventLog,
    };
  }
  return { ...state, clock, trade };
}

// ── 이벤트 모달 (P-4, FEATURES 2장, D-108) ─────────────────

/** 모달 중인 이벤트. 아니면 null */
export function openEventOf(session: GameSession, state: GameState): WorldEvent | null {
  return state.event ? session.world.events[state.event.eventId]! : null;
}

/**
 * 모달의 영향 코인 한 줄 (S-04a, D-108).
 * - source: 처음 발생한 코인 / target: 전파 우려 코인 (결과와 관계없이)
 * - market: 시장 전체 이벤트의 "시장 전체" 줄(coinId null)과 보유 코인
 * change는 이벤트 직전 대비 등락 = 일시정지 가격 ÷ 직전 세부 단계 가격 − 1.
 * 전파 대상은 아직 반영 전이라 null, "시장 전체" 줄도 null
 */
export interface ImpactRow {
  coinId: number | null;
  role: 'source' | 'target' | 'market';
  change: number | null;
}

/** 모달의 영향 코인 줄. 모달 중이 아니면 빈 배열 */
export function eventImpact(session: GameSession, state: GameState): ImpactRow[] {
  const event = openEventOf(session, state);
  if (!event) return [];
  const tick = state.clock.tick;
  const change = (coinId: number) =>
    session.feed.price(coinId, tick) / session.feed.price(coinId, tick - 1) - 1;
  if (event.scope === 'market') {
    const held = state.trade.holdings.flatMap((h, coinId) =>
      h.quantity > 0 ? [{ coinId, role: 'market' as const, change: change(coinId) }] : [],
    );
    return [{ coinId: null, role: 'market', change: null }, ...held];
  }
  const source = event.sourceCoinId!;
  return [
    { coinId: source, role: 'source', change: change(source) },
    ...(event.propagation?.targets ?? []).map((t) => ({
      coinId: t.coinId,
      role: 'target' as const,
      change: null,
    })),
  ];
}

/** 선택지를 넣어 본다 (미리보기). 모달 중이 아니면 null */
export function previewChoice(
  session: GameSession,
  state: GameState,
  choice: EventChoice,
): ChoiceOutcome | null {
  const event = openEventOf(session, state);
  if (!event) return null;
  return runChoice(event, state.trade, choice, marketView(session, state.clock.tick));
}

/**
 * 선택지 실행: 성공하면 체결하고 원래 배속으로 재생, 실패하면 모달을 유지한다 (상태 그대로).
 * 모달 중이 아니면 null
 */
export function chooseEvent(
  session: GameSession,
  state: GameState,
  choice: EventChoice,
): { state: GameState; outcome: ChoiceOutcome } | null {
  const outcome = previewChoice(session, state, choice);
  if (!outcome) return null;
  if (!outcome.ok) return { state, outcome };
  return { state: resumeEvent({ ...state, trade: outcome.state }), outcome };
}

/** [주문 완료하고 재개] (직접 주문을 마침): 원래 배속으로 재생. 모달 중이 아니면 그대로 */
export function resumeEvent(state: GameState): GameState {
  if (!state.event) return state;
  return {
    ...state,
    clock: closeEvent(state.clock),
    event: null,
    eventLog: closedEventLog(state),
  };
}

/** 모달 중이면 그 모달을 닫힌 목록에 더한 목록, 아니면 그대로 */
function closedEventLog(state: GameState): readonly EventLogEntry[] {
  if (!state.event) return state.eventLog;
  const { eventId, fillsAtOpen } = state.event;
  return [
    ...state.eventLog,
    { eventId, fillsFrom: fillsAtOpen, fillsTo: state.trade.fills.length },
  ];
}

/** 이번 이벤트에서 직접 주문으로 체결된 건수 (S-04b 안내 줄). 모달 중이 아니면 0 */
export function eventFillCount(state: GameState): number {
  return state.event ? state.trade.fills.length - state.event.fillsAtOpen : 0;
}

/**
 * 그만두기 (P-6): 남은 지정가를 취소하고 묶인 현금을 돌려준 뒤 끝낸다.
 * 평가는 지금 틱의 가격 (이벤트 모달 중이면 일시정지 가격, 준비 상태면 과거 구간 마지막 종가). 끝난 판은 그대로
 */
export function quitGame(state: GameState): GameState {
  if (state.clock.phase === 'ended') return state;
  return {
    clock: endClock(state.clock),
    trade: settleOrders(state.trade),
    event: null,
    endReason: 'quit',
    // 모달 중에 그만두면 이번 모달의 직접 주문(이미 체결됨)까지 닫힌 모달로 남긴다
    eventLog: closedEventLog(state),
  };
}

// ── 뉴스 피드 (F-36) ────────────────────────────────────

/** 기사가 보이는 틱 */
export function newsTick(item: Pick<NewsItem, 'candle' | 'substep'>): number {
  return eventTick(item);
}

/** 그 틱까지 보이는 기사 수. 기사는 보이는 시각 순서라 앞에서부터 이만큼이 피드에 있다 */
export function visibleNewsCount(session: GameSession, tick: number): number {
  const { news } = session.world;
  let count = 0;
  while (count < news.length && newsTick(news[count]!) <= tick) count += 1;
  return count;
}

/**
 * 주문·취소 (F-16, F-17). 지금 틱의 가격으로 처리한다.
 * 준비·재생·일시정지에서 할 수 있고, 끝난 판에서는 거부한다
 */
export function applyOrder(
  session: GameSession,
  state: GameState,
  action: OrderAction,
): { state: GameState; result: OrderResult } {
  if (state.clock.phase === 'ended') {
    return { state, result: { ok: false, reason: { code: 'gameEnded' } } };
  }
  const market = marketView(session, state.clock.tick);
  const result = runOrder(state.trade, action, market);
  return { state: result.ok ? { ...state, trade: result.state } : state, result };
}

function runOrder(trade: TradeState, action: OrderAction, market: MarketView): OrderResult {
  switch (action.type) {
    case 'marketBuy':
      return placeMarketBuy(trade, action.coinId, action.amount, market);
    case 'marketSell':
      return placeMarketSell(trade, action.coinId, action.quantity, market);
    case 'limit':
      return placeLimit(trade, action, market);
    case 'cancel':
      return cancelOrder(trade, action.orderId);
  }
}

// ── 화면용 (S-04, D-103) ──────────────────────────────────

/** 진행: 지금 캔들 번호(1~600, 준비 상태 0)와 전체 캔들 수 */
export function candleProgress(tick: number): { current: number; total: number } {
  if (tick < 0) return { current: 0, total: CANDLES.game };
  return { current: tickPosition(tick).candle - CANDLES.history + 1, total: CANDLES.game };
}

/**
 * 그 틱까지 마지막으로 끝난 캔들과 방향 (가격 깜빡임, PT-24). 종가 > 시가면 up, < 면 down, 같으면 flat.
 * 본게임 캔들이 아직 하나도 끝나지 않았으면 null
 */
export function lastClosedCandle(
  session: GameSession,
  coinId: number,
  tick: number,
): { index: number; direction: 'up' | 'down' | 'flat' } | null {
  if (tick < SUBSTEPS - 1) return null;
  const { candle, substep } = tickPosition(tick);
  const index = substep === SUBSTEPS ? candle : candle - 1;
  const full = session.feed.candle(coinId, (index - CANDLES.history) * SUBSTEPS + SUBSTEPS - 1);
  const direction = full.close > full.open ? 'up' : full.close < full.open ? 'down' : 'flat';
  return { index, direction };
}

/**
 * 주문 미리보기 (주문 패널): 상태를 바꾸지 않고 주문을 넣어 본 결과.
 * amount·fee는 입력이 숫자로 맞으면 거부되더라도 채운다 (예: 현금 부족이어도 주문 금액을 보여 줌).
 * 시장가는 지금 가격, 지정가는 지정가 기준. 화면이 문구를 고르도록 거부 이유를 평평하게 돌려준다
 */
export interface OrderPreview {
  ok: boolean;
  reason: OrderRejection['code'] | null;
  /** 거부 이유의 숫자 (min, max, tick) */
  reasonValue: number | null;
  /** 주문 금액 (원, 매수 올림·매도 내림). 바로 체결되면 실제 체결 금액 */
  amount: number;
  fee: number;
  /**
   * 지정가가 지금 가격보다 불리해 넣자마자 체결될 때 그 체결 가격 (D-98 ①). 아니면 null.
   * 화면은 이 값으로 "바로 체결돼요" 안내를 보인다 (D-106)
   */
  instantPrice: number | null;
}

export function previewOrder(
  session: GameSession,
  state: GameState,
  action: OrderAction,
): OrderPreview {
  const { result } = applyOrder(session, state, action);
  if (result.ok && result.fill) {
    const { fill } = result;
    return {
      ok: true,
      reason: null,
      reasonValue: null,
      amount: fill.amount,
      fee: fill.fee,
      instantPrice: action.type === 'limit' ? fill.price : null,
    };
  }
  const amount = estimateAmount(session, state, action);
  const fee = amount > 0 ? feeOf(amount) : 0;
  if (result.ok)
    return { ok: true, reason: null, reasonValue: null, amount, fee, instantPrice: null };
  const { reason } = result;
  const reasonValue =
    reason.code === 'belowMinimum'
      ? reason.min
      : reason.code === 'insufficientCash' || reason.code === 'insufficientQuantity'
        ? reason.max
        : reason.code === 'offTick'
          ? reason.tick
          : null;
  return { ok: false, reason: reason.code, reasonValue, amount, fee, instantPrice: null };
}

function positive(x: number): boolean {
  return Number.isFinite(x) && x > 0;
}

function estimateAmount(session: GameSession, state: GameState, action: OrderAction): number {
  const price = (coinId: number) => priceAt(session, coinId, state.clock.tick);
  switch (action.type) {
    case 'marketBuy': {
      if (!positive(action.amount)) return 0;
      const p = price(action.coinId);
      return buyAmount(p, floorQuantity(action.amount / p));
    }
    case 'marketSell':
      return positive(action.quantity)
        ? sellAmount(price(action.coinId), floorQuantity(action.quantity))
        : 0;
    case 'limit': {
      if (!positive(action.price) || !positive(action.quantity)) return 0;
      const q = floorQuantity(action.quantity);
      return action.side === 'buy' ? buyAmount(action.price, q) : sellAmount(action.price, q);
    }
    case 'cancel':
      return 0;
  }
}

/** 주문 가능: 매수는 쓸 수 있는 현금(원), 매도는 주문 가능 수량(보유량 − 대기 중인 매도) */
export function orderCapacity(state: GameState, coinId: number, side: Side): number {
  return side === 'buy' ? state.trade.cash : availableQuantity(state.trade, coinId);
}

/**
 * 비율 버튼 (25/50/100%, D-98 ②): 시장가 매수는 수수료를 낼 수 있는 최대 금액 × 비율(원, 내림),
 * 지정가 매수는 그 지정가로 살 수 있는 최대 수량 × 비율, 매도는 주문 가능 수량 × 비율 (수량 8자리 내림)
 */
export function ratioValue(
  state: GameState,
  order: { coinId: number; side: Side; type: 'market' | 'limit'; price: number },
  ratio: number,
): number {
  if (order.side === 'sell')
    return floorQuantity(availableQuantity(state.trade, order.coinId) * ratio);
  if (order.type === 'market') return floorWon(maxMarketBuyAmount(state.trade) * ratio);
  return floorQuantity(maxLimitBuyQuantity(state.trade, order.price) * ratio);
}

/** 보유 한 줄 (보유 현황): 보유량, 평균 매수가(수수료 제외), 평가금액, 평가손익. 보유하지 않으면 null */
export function holdingSummary(
  session: GameSession,
  state: GameState,
  coinId: number,
): { quantity: number; average: number; value: number; pnl: number } | null {
  const holding = holdingOf(state.trade, coinId);
  const average = averagePrice(holding);
  if (average === null) return null;
  const price = priceAt(session, coinId, state.clock.tick);
  return {
    quantity: holding.quantity,
    average,
    value: holdingValue(holding, price),
    pnl: unrealizedPnl(holding, price),
  };
}
