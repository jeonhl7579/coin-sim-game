import { create } from 'zustand';
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Speed } from '@/config/game';
import type { Candle, CoinSpec } from '@/engine/types';
import { pause as pauseClock, play as playClock, setSpeed as setClockSpeed } from '@/game/clock';
import type { ClockPhase } from '@/game/clock';
import {
  candleOpenTime,
  formatFeeRate,
  formatGameGuide,
  formatGameDay,
  formatGameTime,
  formatPrice,
  formatQuantity,
  formatRate,
  formatSignedWon,
  formatTimeOfDay,
  formatWon,
  tickTime,
  type Direction,
  type GameGuide,
} from '@/game/format';
import {
  buyMoreRatio,
  buyMoreTotal,
  eventNudgeMs,
  type ChoiceRejection,
  type EventChoice,
} from '@/game/events';
import {
  applyOrder,
  candleProgress,
  candlesUpTo,
  candleUpdates,
  chooseEvent as chooseEventChoice,
  createGameState,
  createSession,
  eventFillCount,
  eventImpact,
  holdingSummary,
  lastClosedCandle,
  loadGameStats,
  newsTick,
  openEventOf,
  orderCapacity,
  parsePriceTick,
  parseSeed,
  priceAt,
  priceChange,
  previewChoice,
  previewOrder,
  quitGame as quitGameState,
  ratioValue,
  resumeEvent as resumeEventState,
  SEED_MAX,
  stepGame,
  totalAssetOf,
  totalReturnOf,
  visibleNewsCount,
  type EndReason,
  type GameSession,
  type GameState,
  type OrderAction,
} from '@/game/session';
import { tiedCash } from '@/game/portfolio';
import { createRecord, type GameRecord } from '@/game/records';
import { scoreGame } from '@/game/scoring';
import type { Fill, Holding, LimitOrder, OrderResult, Side } from '@/game/types';
import { saveRecord } from './recordsStorage';

// 게임 store (ViewModel, D-22). game을 React에 연결하고 게임 시계의 실제 타이머(rAF)를 둔다 (conventions 4장).
// D-25: 도메인별 store 하나. D-26: store 훅 자체는 export하지 않고,
// 값 하나씩 반환하는 커스텀 훅과 useGameActions(), 차트용 구독 함수만 export한다.
// 계산은 game 함수가 하고, store는 결과를 set 한 번으로 반영한다 (D-27).

/** 판 불러오기 상태: 없음 → 통계 불러오기·세계 생성 중 → 준비됨 / 실패 */
export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * 실패 종류 (S-03): 통계를 불러오지 못함(네트워크·배포 직후 청크) / 시세를 만들지 못함(다시 만들어도 비정상, PT-11).
 * 안내 문구와 [다시 시도] 동작이 다르다 (D-102)
 */
export interface LoadError {
  kind: 'load' | 'generate';
  message: string;
}

/** 방금 끝난 판의 결과 (S-05): 기록과 저장 성공 여부. 저장에 실패해도 결과는 보인다 (PROCESS 3장) */
export interface LatestResult {
  record: GameRecord;
  saved: boolean;
}

interface GameStoreState {
  status: LoadStatus;
  /** 불러오기·생성 실패 (S-03 안내) */
  error: LoadError | null;
  session: GameSession | null;
  game: GameState | null;
  /** 선택한 코인 (차트·주문 패널) */
  selectedCoin: number;
  /** 이번 판에서 바로 체결되는 지정가를 넣어 봤는지. 넣고 나면 "바로 체결돼요" 안내를 그 판에서 다시 보이지 않는다 (D-106) */
  instantLimitPlaced: boolean;
  /** 이벤트 모달(시트)을 접었는지 (S-04a). 새 이벤트가 뜨면 펼친 상태로 시작한다 */
  eventCollapsed: boolean;
  /** 접은 채 [재생]을 눌러 시트를 펼쳤는지 ("선택지를 골라야 다시 재생돼요." 안내). 새 이벤트마다 지운다 */
  eventPrompted: boolean;
  /** 그만두기 확인 창(S-04b)이 열렸는지. 상단바 [그만두기]와 뒤로 가기 차단이 함께 쓴다 */
  quitOpen: boolean;
  /** 판이 끝나면 결과를 계산해 저장한 기록. 새 판을 시작하면 지운다 */
  result: LatestResult | null;
}

const initialState: GameStoreState = {
  status: 'idle',
  error: null,
  session: null,
  game: null,
  selectedCoin: 0,
  instantLimitPlaced: false,
  eventCollapsed: false,
  eventPrompted: false,
  quitOpen: false,
  result: null,
};

/** 모달을 끝낸 방법 (재개 토스트 제목). 액션이 상태를 바꾸기 직전에 적고 체결 구독이 읽는다 */
let resumedBy: 'choice' | 'direct' = 'choice';

const useGameStore = create<GameStoreState>()(() => initialState);

// ── 타이머 (requestAnimationFrame) ──────────────────────────
// 재생 중에만 돈다. 일시정지했던 시간은 넣지 않도록 재생할 때마다 기준 시각을 다시 잡는다.
// 밀린 시간은 game이 틱을 모두 처리한다 (D-100). rAF는 탭이 숨으면 멈추고, PlayPage가 일시정지한다.

let frame: number | null = null;
let lastTime: number | null = null;
/** 판을 시작할 때마다 늘린다. 늦게 끝난 이전 불러오기의 결과를 버린다 */
let run = 0;

function onFrame(now: number): void {
  frame = null;
  const { session, game } = useGameStore.getState();
  if (!session || !game || game.clock.phase !== 'playing') {
    stopTimer();
    return;
  }
  const elapsed = lastTime === null ? 0 : now - lastTime;
  lastTime = now;
  const next = stepGame(session, game, elapsed);
  // 이벤트 모달이 뜨면 시트를 펼친 상태로 (set은 한 번)
  if (next.clock.phase === 'event') {
    useGameStore.setState({ game: next, eventCollapsed: false, eventPrompted: false });
  } else if (next.clock.phase === 'ended') {
    useGameStore.setState({ game: next, result: finishGame(session, next) });
  } else if (next !== game) useGameStore.setState({ game: next });
  if (next.clock.phase === 'playing') frame = requestAnimationFrame(onFrame);
  else lastTime = null;
}

function startTimer(): void {
  if (frame !== null) return;
  lastTime = null;
  frame = requestAnimationFrame(onFrame);
}

function stopTimer(): void {
  if (frame !== null) cancelAnimationFrame(frame);
  frame = null;
  lastTime = null;
}

/**
 * 판이 끝났을 때 (P-5, P-6): 결과를 계산하고 기록을 저장한다. 끝난 시각은 여기서 정한다 (conventions 4장).
 * 저장에 실패해도 결과는 돌려준다
 */
function finishGame(session: GameSession, game: GameState): LatestResult {
  const record = createRecord(session, scoreGame(session, game), Date.now());
  return { record, saved: saveRecord(record) };
}

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

/** 게임 상태를 바꾸는 액션 공통: 판이 없으면 아무것도 하지 않는다 */
function updateGame(change: (game: GameState, session: GameSession) => GameState): void {
  const { session, game } = useGameStore.getState();
  if (!session || !game) return;
  const next = change(game, session);
  if (next !== game) useGameStore.setState({ game: next });
}

// ── 액션 (이벤트 이름, conventions 4장) ─────────────────────

const actions = {
  /**
   * 판 시작 (/play 진입, P-2): 이전 판을 정리하고 시드를 정해 통계 불러오기 → 세계 생성 → 준비 상태.
   * seed·tick은 주소의 ?seed=·?tick= 글자 그대로 (D-100, D-101). 잘못된 ?seed=는 무시하고 무작위
   */
  startGame: async (params: { seed: string | null; tick: string | null }): Promise<void> => {
    stopTimer();
    run += 1;
    const myRun = run;
    const parsed = parseSeed(params.seed);
    if (params.seed !== null && parsed === null) {
      console.warn(`[coin-sim] ?seed=${params.seed} 는 0~${SEED_MAX}의 정수가 아니라 무시해요`);
    }
    const seed = parsed ?? randomSeed();
    const priceTick = parsePriceTick(params.tick);
    useGameStore.setState({ ...initialState, status: 'loading' });
    const fail = (kind: LoadError['kind'], error: unknown) => {
      if (myRun !== run) return;
      const message = error instanceof Error ? error.message : String(error);
      useGameStore.setState({ status: 'error', error: { kind, message } });
    };
    let stats;
    try {
      stats = await loadGameStats();
    } catch (error) {
      fail('load', error);
      return;
    }
    if (myRun !== run) return;
    let session;
    try {
      session = createSession(stats, seed, priceTick);
    } catch (error) {
      fail('generate', error);
      return;
    }
    // 플레이테스트에서 같은 판을 ?seed=로 다시 내려면 시드를 알아야 한다 (D-101).
    // 비정상 시세로 다시 만들었으면 횟수도 남긴다. 화면에는 보이지 않는다 (PT-11, D-102)
    const notes = [
      priceTick === 'tick' ? '호가 모드' : null,
      session.world.attempt > 0 ? `시세 다시 생성 ${session.world.attempt}번` : null,
    ].filter((note) => note !== null);
    console.info(`[coin-sim] 시드 ${seed}${notes.length > 0 ? ` (${notes.join(', ')})` : ''}`);
    useGameStore.setState({ status: 'ready', session, game: createGameState(session) });
  },

  /** /play를 떠날 때: 타이머를 멈추고 재생 중이면 일시정지. 진행 중인 불러오기는 버린다. 결과 화면이 쓰도록 판은 남긴다 */
  leaveGame: (): void => {
    stopTimer();
    run += 1;
    updateGame((game) => ({ ...game, clock: pauseClock(game.clock) }));
  },

  /**
   * 재생 (준비·일시정지 → 재생).
   * 이벤트 모달을 접은 채 누르면 재생하지 않고 시트를 펼친다 (선택 유도, S-04a). 그때 true를 돌려준다
   */
  play: (): boolean => {
    const { game, eventCollapsed } = useGameStore.getState();
    if (game?.clock.phase === 'event') {
      if (!eventCollapsed) return false;
      useGameStore.setState({ eventCollapsed: false, eventPrompted: true });
      return true;
    }
    updateGame((g) => ({ ...g, clock: playClock(g.clock) }));
    if (useGameStore.getState().game?.clock.phase === 'playing') startTimer();
    return false;
  },

  /** 일시정지 (직접·자동 모두, D-98 ⑨) */
  pause: (): void => {
    stopTimer();
    updateGame((game) => ({ ...game, clock: pauseClock(game.clock) }));
  },

  setSpeed: (speed: Speed): void => {
    updateGame((game) => ({ ...game, clock: setClockSpeed(game.clock, speed) }));
  },

  /** 주문·취소. 결과(거부 이유 포함)를 돌려준다. 문구는 화면이 정한다 */
  placeOrder: (action: OrderAction): OrderResult => {
    const { session, game } = useGameStore.getState();
    if (!session || !game) return { ok: false, reason: { code: 'gameEnded' } };
    const { state, result } = applyOrder(session, game, action);
    const instantLimit = action.type === 'limit' && result.ok && result.fill !== null;
    if (state !== game) {
      useGameStore.setState(
        instantLimit ? { game: state, instantLimitPlaced: true } : { game: state },
      );
    }
    return result;
  },

  /**
   * 이벤트 선택지 (S-04a): 성공하면 일시정지 가격에 체결하고 원래 배속으로 재생한다.
   * 실패하면 모달을 유지하고 이유를 돌려준다. 모달 중이 아니면 null
   */
  chooseEvent: (choice: EventChoice): ChoiceResult | null => {
    const { session, game } = useGameStore.getState();
    if (!session || !game) return null;
    const chosen = chooseEventChoice(session, game, choice);
    if (!chosen) return null;
    const { outcome } = chosen;
    if (!outcome.ok) return { ok: false, reason: outcome.reason, fills: 0 };
    resumedBy = 'choice';
    useGameStore.setState({ game: chosen.state });
    startTimer();
    return { ok: true, reason: null, fills: outcome.fills.length };
  },

  /** [주문 완료하고 재개] (직접 주문을 마침): 원래 배속으로 재생 */
  resumeEvent: (): void => {
    resumedBy = 'direct';
    updateGame((game) => resumeEventState(game));
    if (useGameStore.getState().game?.clock.phase === 'playing') startTimer();
  },

  /** 이벤트 시트 접기·펼치기 (모달 중일 때만) */
  setEventCollapsed: (collapsed: boolean): void => {
    if (useGameStore.getState().game?.clock.phase !== 'event') return;
    useGameStore.setState({ eventCollapsed: collapsed });
  },

  /** 그만두기 확인 창 열기 (P-6): 재생 중이면 일시정지한다. 이벤트 모달 중이면 그대로. 끝난 판이면 열지 않는다 */
  requestQuit: (): void => {
    const { game } = useGameStore.getState();
    if (!game || game.clock.phase === 'ended') return;
    stopTimer();
    useGameStore.setState({ game: { ...game, clock: pauseClock(game.clock) }, quitOpen: true });
  },

  /** [계속하기]: 확인 창을 닫는다. 일시정지(또는 이벤트 모달) 상태 그대로 */
  cancelQuit: (): void => {
    useGameStore.setState({ quitOpen: false });
  },

  /** 그만두기 (P-6, S-04b): 그 시점 가격으로 정산하고 끝낸다. 결과 화면 이동은 PlayPage가 한다 */
  quitGame: (): void => {
    stopTimer();
    const { session, game } = useGameStore.getState();
    const next = game && quitGameState(game);
    if (!session || !game || !next || next === game) {
      useGameStore.setState({ quitOpen: false });
      return;
    }
    useGameStore.setState({ game: next, quitOpen: false, result: finishGame(session, next) });
  },

  selectCoin: (coinId: number): void => {
    useGameStore.setState({ selectedCoin: coinId });
  },

  /**
   * 비율 버튼 (D-98 ②): 지금 상태로 계산한 값을 입력칸 글자로 돌려준다.
   * 시장가 매수는 금액(원), 나머지는 수량. price는 지정가 매수일 때만 쓴다
   */
  ratioInput: (
    order: { coinId: number; side: Side; type: 'market' | 'limit'; price: number },
    ratio: number,
  ): string => {
    const { game } = useGameStore.getState();
    if (!game) return '';
    const value = ratioValue(game, order, ratio);
    return order.side === 'buy' && order.type === 'market'
      ? formatWon(value)
      : formatQuantity(value);
  },
};

export type GameActions = typeof actions;

/** 선택지 결과 (화면이 재개 토스트·실패 이유를 고른다) */
export interface ChoiceResult {
  ok: boolean;
  reason: ChoiceRejection | null;
  /** 체결된 주문 수 ([그대로 보유]면 0) */
  fills: number;
}

/** 액션 묶음. 같은 객체라 effect 의존성에 넣어도 된다 */
export function useGameActions(): GameActions {
  return actions;
}

// ── 값 하나씩 반환하는 훅 (D-26) ────────────────────────────
// 문자열·숫자를 반환하므로 값이 같으면 다시 렌더링되지 않는다. 객체는 useShallow로.

function tickOf(state: GameStoreState): number {
  return state.game?.clock.tick ?? -1;
}

export function useGameStatus(): LoadStatus {
  return useGameStore((s) => s.status);
}

export function useGameError(): LoadError | null {
  return useGameStore((s) => s.error);
}

/** 시계 상태. 판이 없으면 null */
export function useClockPhase(): ClockPhase | null {
  return useGameStore((s) => s.game?.clock.phase ?? null);
}

export function useSpeed(): Speed {
  return useGameStore((s) => s.game?.clock.speed ?? 1);
}

/** 지금 틱 (준비 상태 −1) */
export function useTick(): number {
  return useGameStore(tickOf);
}

/** 코인 10개 (판이 바뀌기 전까지 같은 배열) */
export function useCoins(): readonly CoinSpec[] {
  return useGameStore((s) => s.session?.world.coins ?? NO_COINS);
}
const NO_COINS: readonly CoinSpec[] = [];

export function useSelectedCoin(): number {
  return useGameStore((s) => s.selectedCoin);
}

/** 코인 현재가 (원, 계산용). 판이 없으면 0 */
export function useCoinPrice(coinId: number): number {
  return useGameStore((s) => (s.session ? priceAt(s.session, coinId, tickOf(s)) : 0));
}

/** 코인 현재가 표시 글자. 글자가 바뀔 때만 다시 렌더링된다 */
export function useCoinPriceText(coinId: number): string {
  return useGameStore((s) => (s.session ? formatPrice(priceAt(s.session, coinId, tickOf(s))) : ''));
}

/** 코인 등락률 (24캔들 전 대비, D-100) 표시 */
export function useCoinChange(coinId: number): { text: string; direction: Direction } {
  return useGameStore(
    useShallow((s) =>
      s.session ? formatRate(priceChange(s.session, coinId, tickOf(s))) : NO_RATE,
    ),
  );
}
const NO_RATE = { text: '', direction: 'flat' } as const;

/** 쓸 수 있는 현금 표시 (묶인 현금 제외) */
export function useCashText(): string {
  return useGameStore((s) => (s.game ? formatWon(s.game.trade.cash) : ''));
}

/** 총자산 표시 (현금 + 묶인 현금 + 평가금액, 내림) */
export function useTotalAssetText(): string {
  return useGameStore((s) =>
    s.session && s.game ? formatWon(totalAssetOf(s.session, s.game)) : '',
  );
}

/** 총자산 수익률 (시작 자금 대비) 표시 */
export function useTotalReturn(): { text: string; direction: Direction } {
  return useGameStore(
    useShallow((s) =>
      s.session && s.game ? formatRate(totalReturnOf(s.session, s.game)) : NO_RATE,
    ),
  );
}

/** 코인 보유 (보유량, 매수 금액). 판이 없으면 빈 보유 */
export function useHolding(coinId: number): Holding {
  return useGameStore((s) => s.game?.trade.holdings[coinId] ?? NO_HOLDING);
}
const NO_HOLDING: Holding = { quantity: 0, cost: 0 };

/** 대기 중인 지정가 (넣은 순서). 바뀌지 않으면 같은 배열 */
export function useOrders(): readonly LimitOrder[] {
  return useGameStore((s) => s.game?.trade.orders ?? NO_ORDERS);
}
const NO_ORDERS: readonly LimitOrder[] = [];

/** 체결 수 (늘면 체결 토스트) */
export function useFillCount(): number {
  return useGameStore((s) => s.game?.trade.fills.length ?? 0);
}

// ── S-04 화면용 훅 (D-103) ────────────────────────────────

/** 수수료율 표시 (주문 패널 "수수료 0.05%") */
export function useFeeRateText(): string {
  return formatFeeRate();
}

/** 시작 안내 모달(D-105)과 메인 규칙 카드(D-134)의 숫자 (판 길이, 배속별 시간, 시작 자금, 코인 수). 설정값이라 판마다 같다 */
export function useGameGuide(): GameGuide {
  return GAME_GUIDE;
}
const GAME_GUIDE = formatGameGuide();

/** 상단바 게임 시각 (D+3 14:06) */
export function useGameTimeText(): string {
  return useGameStore((s) => formatGameTime(tickTime(tickOf(s))));
}

/** 진행 (지금 캔들 / 600, 준비 상태 0) */
export function useProgress(): { current: number; total: number } {
  return useGameStore(useShallow((s) => candleProgress(tickOf(s))));
}

/**
 * 마지막으로 끝난 캔들의 열쇠 (가격 깜빡임, PT-24): "칸번호:방향". 캔들이 끝날 때만 바뀐다.
 * 아직 끝난 캔들이 없거나 판이 없으면 ''
 */
export function useCandleFlash(coinId: number): string {
  return useGameStore((s) => {
    if (!s.session) return '';
    const closed = lastClosedCandle(s.session, coinId, tickOf(s));
    return closed ? `${closed.index}:${closed.direction}` : '';
  });
}

/** 묶인 현금 표시 */
export function useTiedCashText(): string {
  return useGameStore((s) => (s.game ? formatWon(tiedCash(s.game.trade)) : ''));
}

/** 보유한 코인 id (id 순서) */
export function useHeldCoins(): readonly number[] {
  return useGameStore(
    useShallow((s) =>
      (s.game?.trade.holdings ?? []).flatMap((h, coinId) => (h.quantity > 0 ? [coinId] : [])),
    ),
  );
}

/** 보유 현황 한 줄 (표시 글자). 보유하지 않으면 null */
export function useHoldingRow(coinId: number): {
  quantity: string;
  average: string;
  value: string;
  pnl: string;
  pnlDirection: Direction;
} | null {
  return useGameStore(
    useShallow((s) => {
      if (!s.session || !s.game) return null;
      const row = holdingSummary(s.session, s.game, coinId);
      if (!row) return null;
      const pnl = formatSignedWon(row.pnl);
      return {
        quantity: formatQuantity(row.quantity),
        average: formatPrice(row.average),
        value: formatWon(row.value),
        pnl: pnl.text,
        pnlDirection: pnl.direction,
      };
    }),
  );
}

/** 평균 매수가 (차트 선). 보유하지 않으면 null */
export function useAveragePrice(coinId: number): number | null {
  return useGameStore((s) =>
    s.session && s.game ? (holdingSummary(s.session, s.game, coinId)?.average ?? null) : null,
  );
}

/** 대기 중인 지정가 목록 (표시 글자) */
export function useOrderRows(): { id: number; coinId: number; what: string; detail: string }[] {
  const orders = useOrders();
  const coins = useCoins();
  return useMemo(
    () =>
      orders.map((o) => ({
        id: o.id,
        coinId: o.coinId,
        what: `${coins[o.coinId]?.ticker ?? ''} ${o.side === 'buy' ? '매수' : '매도'} · ${formatQuantity(o.quantity)}개`,
        detail: `지정가 ${formatPrice(o.price)}`,
      })),
    [orders, coins],
  );
}

/** 체결 알림 글자 (토스트): 매수 체결 / ARK 0.05개 · 2,410,500 (체결 금액, 수수료 제외) */
export interface FillMessage {
  title: string;
  body: string;
}

function fillMessage(fill: Fill, coins: readonly CoinSpec[]): FillMessage {
  return {
    title: fill.side === 'buy' ? '매수 체결' : '매도 체결',
    body: `${coins[fill.coinId]?.ticker ?? ''} ${formatQuantity(fill.quantity)}개 · ${formatWon(fill.amount)}`,
  };
}

/**
 * 이벤트 모달을 끝내고 다시 재생할 때의 토스트 하나 (S-04a "선택 후 재개 토스트" [초안]):
 * 제목은 선택지면 체결 방향(매도 체결·매수 체결) 또는 그대로 보유, 직접 주문이면 주문 완료. 본문은 배속
 */
function resumeMessage(newFills: readonly Fill[], speed: Speed): FillMessage {
  const title =
    resumedBy === 'direct'
      ? '주문 완료'
      : newFills.length === 0
        ? '그대로 보유'
        : newFills[0]!.side === 'buy'
          ? '매수 체결'
          : '매도 체결';
  return { title, body: `${speed}x로 다시 재생` };
}

/**
 * 새 체결이 생기면 그 알림 글자를 받는다 (체결 토스트, PT-25). 시장가 즉시 체결과 지정가 체결 모두.
 * 이벤트 모달을 끝내고 다시 재생할 때는 선택지 체결을 코인마다 알리지 않고 재개 토스트 하나로 합친다.
 * 같은 판 안에서만 부른다. 돌려준 함수로 해제
 */
export function subscribeFills(listener: (messages: FillMessage[]) => void): () => void {
  return useGameStore.subscribe((s, prev) => {
    const fills = s.game?.trade.fills;
    const before = prev.game?.trade.fills;
    if (!s.session || s.session !== prev.session || !fills || !before) return;
    const added = fills.slice(before.length);
    if (prev.game?.clock.phase === 'event' && s.game?.clock.phase === 'playing') {
      listener([resumeMessage(added, s.game.clock.speed)]);
      return;
    }
    if (added.length > 0) listener(added.map((f) => fillMessage(f, s.session!.world.coins)));
  });
}

/** 주문 가능 표시: 매수는 쓸 수 있는 현금(원), 매도는 주문 가능 수량 */
export function useOrderCapacityText(coinId: number, side: Side): string {
  return useGameStore((s) => {
    if (!s.game) return '';
    const value = orderCapacity(s.game, coinId, side);
    return side === 'buy' ? formatWon(value) : formatQuantity(value);
  });
}

/**
 * 주문 미리보기 (주문 패널): 넣으면 어떻게 될지와 표시 글자. 주문 입력이 없으면 null.
 * reasonValue는 이유에 맞춰 원·수량·호가 단위 글자로 바꿔 둔다
 */
export function useOrderPreview(action: OrderAction | null): {
  ok: boolean;
  reason: ReturnType<typeof previewOrder>['reason'];
  reasonValue: string;
  amount: string;
  fee: string;
  /** 바로 체결되는 지정가의 체결 가격 글자. 이번 판에서 이미 한 번 넣었으면 null (D-106) */
  instantPrice: string | null;
} | null {
  return useGameStore(
    useShallow((s) => {
      if (!action || !s.session || !s.game) return null;
      const p = previewOrder(s.session, s.game, action);
      const wonReason =
        p.reason === 'belowMinimum' ||
        (p.reason === 'insufficientCash' && action.type === 'marketBuy');
      return {
        ok: p.ok,
        reason: p.reason,
        reasonValue:
          p.reasonValue === null
            ? ''
            : wonReason
              ? formatWon(p.reasonValue)
              : formatQuantity(p.reasonValue),
        amount: p.amount > 0 ? formatWon(p.amount) : '—',
        fee: p.amount > 0 ? formatWon(p.fee) : '—',
        instantPrice:
          p.instantPrice === null || s.instantLimitPlaced ? null : formatPrice(p.instantPrice),
      };
    }),
  );
}

// ── 이벤트 모달 (S-04a, S-04b) ─────────────────────────────

/** 영향 코인 한 줄 (표시 글자) */
export interface ImpactRowView {
  key: string;
  /** "시장 전체" 줄이면 null */
  coinId: number | null;
  /** 티커. "시장 전체" 줄이면 null */
  ticker: string | null;
  role: 'source' | 'target' | 'market';
  /** 이벤트 직전 대비 등락 글자. 아직 반영 전이거나 "시장 전체" 줄이면 null */
  change: { text: string; direction: Direction } | null;
}

/** 모달에 보일 이벤트 (기사와 영향 코인). 이벤트마다 한 번 만들어 같은 객체를 돌려준다 */
export interface OpenEventView {
  id: number;
  scope: 'coin' | 'market';
  direction: 'up' | 'down';
  /** 처음 발생한 코인 (시장 전체 이벤트면 null) */
  sourceCoinId: number | null;
  /** 게임 시각 (D+3 14:06) */
  time: string;
  title: string;
  body: string;
  rows: ImpactRowView[];
}

const openEventViews = new WeakMap<GameSession, Map<number, OpenEventView>>();

function openEventView(session: GameSession, game: GameState): OpenEventView | null {
  const event = openEventOf(session, game);
  if (!event) return null;
  let views = openEventViews.get(session);
  if (!views) {
    views = new Map();
    openEventViews.set(session, views);
  }
  const cached = views.get(event.id);
  if (cached) return cached;
  const { coins, news } = session.world;
  const article = news.find((n) => n.eventId === event.id && n.kind === 'event')!;
  const view: OpenEventView = {
    id: event.id,
    scope: event.scope,
    direction: event.direction,
    sourceCoinId: event.sourceCoinId,
    time: formatGameTime(tickTime(game.clock.tick)),
    title: article.title,
    body: article.body ?? '',
    rows: eventImpact(session, game).map((row) => ({
      key: row.coinId === null ? 'market' : `${row.role}:${row.coinId}`,
      coinId: row.coinId,
      ticker: row.coinId === null ? null : (coins[row.coinId]?.ticker ?? ''),
      role: row.role,
      change: row.change === null ? null : formatRate(row.change),
    })),
  };
  views.set(event.id, view);
  return view;
}

/** 모달 중인 이벤트. 모달이 아니면 null. 같은 이벤트면 같은 객체 */
export function useOpenEvent(): OpenEventView | null {
  return useGameStore((s) => (s.session && s.game ? openEventView(s.session, s.game) : null));
}

/** 접은 채 [재생]을 눌러 시트를 다시 펼쳤는지 (안내 한 줄) */
export function useEventPrompted(): boolean {
  return useGameStore((s) => s.eventPrompted);
}

/** "이번 이벤트 주문": 모달을 연 뒤 체결된 주문 (넣은 순서). 체결 수가 바뀔 때만 다시 만든다 */
export function useEventFillRows(): readonly FillMessage[] {
  const session = useGameStore((s) => s.session);
  const fills = useGameStore((s) => s.game?.trade.fills ?? NO_FILLS);
  const from = useGameStore((s) => s.game?.event?.fillsAtOpen ?? null);
  return useMemo(
    () =>
      session && from !== null
        ? fills.slice(from).map((f) => fillMessage(f, session.world.coins))
        : NO_FILL_ROWS,
    [session, fills, from],
  );
}
const NO_FILLS: readonly Fill[] = [];
const NO_FILL_ROWS: readonly FillMessage[] = [];

/** 이벤트 시트를 접었는지 */
export function useEventCollapsed(): boolean {
  return useGameStore((s) => s.eventCollapsed);
}

/** 이번 이벤트에서 직접 주문으로 체결된 건수 (S-04b 안내 줄). 모달이 아니면 0 */
export function useEventFillCount(): number {
  return useGameStore((s) => (s.game ? eventFillCount(s.game) : 0));
}

/** 접은 채 재촉하기까지의 시간 (ms, PT-09) */
export function useEventNudgeMs(): number {
  return EVENT_NUDGE_MS;
}
const EVENT_NUDGE_MS = eventNudgeMs();

/**
 * 선택지 미리보기 (버튼 아래 한 줄의 숫자). 문구는 화면이 정한다.
 * 매도는 확보 금액, 추가 매수는 쓰는 금액(체결 금액 합, 수수료 제외). 모달이 아니면 null
 */
export interface ChoicePreviewView {
  ok: boolean;
  reason: ChoiceRejection | null;
  /** 주문할 코인 수 */
  count: number;
  /** 첫 번째 코인의 티커와 수량 글자 */
  firstTicker: string;
  firstQuantity: string;
  /** 체결 금액 합 글자 */
  amount: string;
  /** 쓸 수 있는 현금 글자 (추가 매수 미리보기) */
  cash: string;
  /** 추가 매수 비율 글자 (30%) */
  ratio: string;
  /** 추가 매수의 전체 주문 금액 글자 (실패해도 보인다: 현금 4,700의 30% · 약 1,410) */
  buyTotal: string;
}

export function useChoicePreview(choice: EventChoice): ChoicePreviewView | null {
  return useGameStore(
    useShallow((s) => {
      if (!s.session || !s.game) return null;
      const outcome = previewChoice(s.session, s.game, choice);
      if (!outcome) return null;
      const first = outcome.fills[0];
      const ratio = buyMoreRatio();
      return {
        ok: outcome.ok,
        reason: outcome.reason,
        count: outcome.fills.length,
        firstTicker: first ? (s.session.world.coins[first.coinId]?.ticker ?? '') : '',
        firstQuantity: first ? formatQuantity(first.quantity) : '',
        amount: formatWon(outcome.fills.reduce((sum, f) => sum + f.amount, 0)),
        cash: formatWon(s.game.trade.cash),
        ratio: `${ratio * 100}%`,
        buyTotal: formatWon(buyMoreTotal(s.game.trade)),
      };
    }),
  );
}

/** 그만두기 확인 창이 열렸는지 */
export function useQuitOpen(): boolean {
  return useGameStore((s) => s.quitOpen);
}

/** 판이 끝난 이유 (임시 결과의 "중도 종료"). 끝나지 않았거나 판이 없으면 null */
/** 방금 끝난 판의 결과. 끝나지 않았으면 null */
export function useLatestResult(): LatestResult | null {
  return useGameStore((s) => s.result);
}

export function useEndReason(): EndReason | null {
  return useGameStore((s) => s.game?.endReason ?? null);
}

// ── 뉴스 피드 (F-36) ─────────────────────────────────────

/** 피드 한 줄. 최신이 위 */
export interface NewsRow {
  id: number;
  /** 누르면 고를 코인 (시장 기사면 null) */
  coinId: number | null;
  /** 칩: 티커 또는 "시장" */
  chip: string;
  title: string;
  /** 게임 시각 (D+3 14:06) */
  time: string;
}

/** 지금까지 보이는 기사 (최신이 위). 보이는 기사 수가 바뀔 때만 다시 만든다 */
export function useNewsRows(): readonly NewsRow[] {
  const session = useGameStore((s) => s.session);
  const count = useGameStore((s) => (s.session ? visibleNewsCount(s.session, tickOf(s)) : 0));
  return useMemo(() => {
    if (!session) return NO_NEWS;
    const { news, coins } = session.world;
    return news
      .slice(0, count)
      .reverse()
      .map((n) => ({
        id: n.id,
        coinId: n.coinId,
        chip: n.coinId === null ? '시장' : (coins[n.coinId]?.ticker ?? ''),
        title: n.title,
        time: formatGameTime(tickTime(newsTick(n))),
      }));
  }, [session, count]);
}
const NO_NEWS: readonly NewsRow[] = [];

// ── 차트 구독 (D-28) ───────────────────────────────────────
// 차트는 React 렌더링 없이 처음 한 번 setData, 그 뒤로는 바뀐 캔들만 series.update 한다.

/**
 * 차트 시각: 게임 시각(D+1 00:00부터 흐른 초)에 하루의 배수를 더해 양수로 만든 값.
 * 하루의 배수라 차트의 날짜 경계가 게임의 자정과 맞는다
 */
const CHART_EPOCH = 10 * 24 * 60 * 60;

/** 차트에 넘기는 캔들 (time = 캔들 시작 시각) */
export interface ChartCandle extends Omit<Candle, 'substeps'> {
  index: number;
  time: number;
}

function toChart(index: number, candle: Candle): ChartCandle {
  const { open, high, low, close, volume } = candle;
  return { index, time: candleOpenTime(index) + CHART_EPOCH, open, high, low, close, volume };
}

/** 지금까지 보이는 캔들 전체 (setData용). 판이 없으면 빈 배열 */
export function getChartCandles(coinId: number): ChartCandle[] {
  const s = useGameStore.getState();
  return s.session ? candlesUpTo(s.session, coinId, tickOf(s)).map((c, i) => toChart(i, c)) : [];
}

/** 틱이 진행될 때마다 바뀐 캔들을 받는다. 같은 판 안에서만 부른다. 돌려준 함수로 해제 */
export function subscribeCandles(
  coinId: number,
  listener: (updates: ChartCandle[]) => void,
): () => void {
  return useGameStore.subscribe((s, prev) => {
    if (!s.session || s.session !== prev.session) return;
    const tick = tickOf(s);
    const before = tickOf(prev);
    if (tick > before) {
      listener(
        candleUpdates(s.session, coinId, before, tick).map((u) => toChart(u.index, u.candle)),
      );
    }
  });
}

/** 본게임이 시작하는 차트 시각 (준비 상태의 "재생 시작 지점") */
export function chartStartTime(): number {
  return tickTime(-1) + CHART_EPOCH;
}

/** 차트 글자: 가격 축은 가격 표시 규칙, 시간 축은 게임 시각 (D-103) */
export const chartFormat = {
  price: (price: number): string => formatPrice(price),
  time: (time: number): string => formatGameTime(time - CHART_EPOCH),
  day: (time: number): string => formatGameDay(time - CHART_EPOCH),
  timeOfDay: (time: number): string => formatTimeOfDay(time - CHART_EPOCH),
};

// D-29: tests/setup.ts에서 테스트마다 호출한다.
export function resetGameStore(): void {
  stopTimer();
  run += 1;
  useGameStore.setState(initialState, true);
}
