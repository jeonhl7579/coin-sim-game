// 이벤트 판정 (F-19, P-4): 모달을 띄울지, 선택지의 대상 코인과 주문. 기준: FEATURES 2장 "선택지와 체결 가격", D-108.
// 체결 가격(일시정지 가격)은 engine이 정했고, 그 틱의 세부 단계 가격과 같다. 여기서는 그 가격의 MarketView를 받는다.
// 모든 함수는 상태를 바꾸지 않고 새 상태를 돌려준다.

import { EVENT_CHOICE, EVENT_MODAL } from '@/config/events';
import { MONEY } from '@/config/game';
import { CANDLES, SUBSTEPS } from '@/config/world';
import type { GameEvent } from '@/engine/types';
import { floorQuantity, floorWon } from './money';
import { maxMarketBuyAmount, placeMarketBuy, placeMarketSell } from './orders';
import { availableQuantity, holdingOf } from './portfolio';
import type { Fill, MarketView, TradeState } from './types';

/** 선택지 (직접 주문은 applyOrder로 넣고 재개한다) */
export type EventChoice = 'sellAll' | 'sellHalf' | 'hold' | 'buyMore';

/**
 * 선택지 실패 이유. 문구는 UI가 정한다
 * - noTargets: 대상 코인이 없음 (보유 코인이 없는 시장 전체 이벤트의 매도·추가 매수)
 * - belowMinimum: 매도는 모든 대상이 최소 주문 금액 미만(또는 주문 가능 수량 0), 추가 매수는 나눈 금액이 최소 금액 미만
 */
export type ChoiceRejection = 'noTargets' | 'belowMinimum';

/** 선택지를 넣어 본 결과 (미리보기와 실행이 같은 계산을 쓴다) */
export interface ChoiceOutcome {
  ok: boolean;
  reason: ChoiceRejection | null;
  /** 성공하면 체결된 주문들 (대상 코인 순서). 실패하거나 [그대로 보유]면 빈 배열 */
  fills: Fill[];
  /** 성공하면 체결 뒤 상태, 실패하면 원래 상태 */
  state: TradeState;
}

/** 모달을 접은 채 재촉하기까지의 시간 (ms, PT-09) */
export function eventNudgeMs(): number {
  return EVENT_MODAL.nudgeMs;
}

/** [현금 30%로 추가 매수]의 비율 (0~1) */
export function buyMoreRatio(): number {
  return EVENT_CHOICE.buyCashRatio;
}

/** 이벤트가 일어나는 틱 (일시정지 시점) */
export function eventTick(event: Pick<GameEvent, 'candle' | 'substep'>): number {
  return (event.candle - CANDLES.history) * SUBSTEPS + event.substep - 1;
}

/** 보유 = 보유량 > 0 (대기 중인 지정가 매도로 묶인 수량 포함) */
export function isHeld(trade: TradeState, coinId: number): boolean {
  return holdingOf(trade, coinId).quantity > 0;
}

/** 마지막 EVENT_MODAL.newsOnlyLastCandles캔들 안의 이벤트인지 (모달 없이 뉴스만) */
export function isNewsOnlyCandle(candle: number): boolean {
  return candle >= CANDLES.history + CANDLES.game - EVENT_MODAL.newsOnlyLastCandles;
}

/**
 * 모달을 띄울 이벤트인지 (P-4). 일시정지 가격으로 지정가를 판정한 뒤의 보유로 본다.
 * 시장 전체 이벤트는 항상, 개별 이벤트는 처음 발생한 코인이나 전파 대상(결과·시점과 관계없이)을 보유할 때.
 * 마지막 10캔들은 띄우지 않는다
 */
export function needsModal(event: GameEvent, trade: TradeState): boolean {
  if (isNewsOnlyCandle(event.candle)) return false;
  if (event.scope === 'market') return true;
  if (isHeld(trade, event.sourceCoinId!)) return true;
  return (event.propagation?.targets ?? []).some((t) => isHeld(trade, t.coinId));
}

/**
 * 선택지의 대상 코인 (D-108 ①): 시장 전체 이벤트는 보유 코인 모두,
 * 개별 이벤트는 처음 발생한 코인을 보유하면 그 코인만, 아니면 보유한 전파 대상 모두
 */
export function choiceTargets(event: GameEvent, trade: TradeState): number[] {
  if (event.scope === 'market') {
    return trade.holdings.map((_, id) => id).filter((id) => isHeld(trade, id));
  }
  if (isHeld(trade, event.sourceCoinId!)) return [event.sourceCoinId!];
  return (event.propagation?.targets ?? []).map((t) => t.coinId).filter((id) => isHeld(trade, id));
}

/** [현금 30%로 추가 매수]의 전체 주문 금액: 수수료를 낼 수 있는 최대 주문 금액 × 비율 (원 내림, D-108 ②) */
export function buyMoreTotal(trade: TradeState): number {
  return floorWon(maxMarketBuyAmount(trade) * EVENT_CHOICE.buyCashRatio);
}

function fail(trade: TradeState, reason: ChoiceRejection): ChoiceOutcome {
  return { ok: false, reason, fills: [], state: trade };
}

/** 대상마다 주문 가능 수량 × 비율을 시장가로 판다. 최소 금액 미만·수량 0인 코인은 빼고, 모두 빠지면 실패 */
function sellTargets(
  trade: TradeState,
  targets: readonly number[],
  ratio: number,
  market: MarketView,
): ChoiceOutcome {
  let state = trade;
  const fills: Fill[] = [];
  for (const coinId of targets) {
    const quantity = floorQuantity(availableQuantity(state, coinId) * ratio);
    const result = placeMarketSell(state, coinId, quantity, market);
    if (!result.ok) continue;
    state = result.state;
    fills.push(result.fill!);
  }
  return fills.length > 0 ? { ok: true, reason: null, fills, state } : fail(trade, 'belowMinimum');
}

/** 전체 금액을 대상 수로 똑같이 나눠(원 내림) 시장가로 산다. 나눈 금액이 최소 금액 미만이면 실패 */
function buyTargets(
  trade: TradeState,
  targets: readonly number[],
  market: MarketView,
): ChoiceOutcome {
  const each = floorWon(buyMoreTotal(trade) / targets.length);
  if (each < MONEY.minOrder) return fail(trade, 'belowMinimum');
  let state = trade;
  const fills: Fill[] = [];
  for (const coinId of targets) {
    const result = placeMarketBuy(state, coinId, each, market);
    // 전체 금액이 최대 주문 금액 안이라 거부되지 않는다. 거부되면 하나도 사지 않는다
    if (!result.ok) return fail(trade, 'belowMinimum');
    state = result.state;
    fills.push(result.fill!);
  }
  return { ok: true, reason: null, fills, state };
}

/**
 * 선택지를 넣어 본다. market은 일시정지 틱의 시장이다 (가격 = 일시정지 가격).
 * [그대로 보유]는 항상 성공하고 아무것도 바꾸지 않는다
 */
export function runChoice(
  event: GameEvent,
  trade: TradeState,
  choice: EventChoice,
  market: MarketView,
): ChoiceOutcome {
  if (choice === 'hold') return { ok: true, reason: null, fills: [], state: trade };
  const targets = choiceTargets(event, trade);
  if (targets.length === 0) return fail(trade, 'noTargets');
  switch (choice) {
    case 'sellAll':
      return sellTargets(trade, targets, 1, market);
    case 'sellHalf':
      return sellTargets(trade, targets, 0.5, market);
    case 'buyMore':
      return buyTargets(trade, targets, market);
  }
}
