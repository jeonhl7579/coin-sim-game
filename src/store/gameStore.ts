import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import type { Speed } from '@/config/game';
import type { Candle, CoinSpec } from '@/engine/types';
import { pause as pauseClock, play as playClock, setSpeed as setClockSpeed } from '@/game/clock';
import type { ClockPhase } from '@/game/clock';
import { formatRate, formatWon, formatPrice, type Direction } from '@/game/format';
import {
  applyOrder,
  candlesUpTo,
  candleUpdates,
  createGameState,
  createSession,
  loadGameStats,
  parsePriceTick,
  parseSeed,
  priceAt,
  priceChange,
  SEED_MAX,
  stepGame,
  totalAssetOf,
  totalReturnOf,
  type GameSession,
  type GameState,
  type IndexedCandle,
  type OrderAction,
} from '@/game/session';
import type { Holding, LimitOrder, OrderResult } from '@/game/types';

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

interface GameStoreState {
  status: LoadStatus;
  /** 불러오기·생성 실패 (S-03 안내) */
  error: LoadError | null;
  session: GameSession | null;
  game: GameState | null;
  /** 선택한 코인 (차트·주문 패널) */
  selectedCoin: number;
}

const initialState: GameStoreState = {
  status: 'idle',
  error: null,
  session: null,
  game: null,
  selectedCoin: 0,
};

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
  if (next !== game) useGameStore.setState({ game: next });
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

  /** 재생 (준비·일시정지 → 재생) */
  play: (): void => {
    updateGame((game) => ({ ...game, clock: playClock(game.clock) }));
    if (useGameStore.getState().game?.clock.phase === 'playing') startTimer();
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
    if (state !== game) useGameStore.setState({ game: state });
    return result;
  },

  selectCoin: (coinId: number): void => {
    useGameStore.setState({ selectedCoin: coinId });
  },
};

export type GameActions = typeof actions;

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

// ── 차트 구독 (D-28) ───────────────────────────────────────
// 차트는 React 렌더링 없이 처음 한 번 setData, 그 뒤로는 바뀐 캔들만 series.update 한다.

/** 지금까지 보이는 캔들 전체 (setData용). 판이 없으면 빈 배열 */
export function getChartCandles(coinId: number): Candle[] {
  const s = useGameStore.getState();
  return s.session ? candlesUpTo(s.session, coinId, tickOf(s)) : [];
}

/** 틱이 진행될 때마다 바뀐 캔들을 받는다. 같은 판 안에서만 부른다. 돌려준 함수로 해제 */
export function subscribeCandles(
  coinId: number,
  listener: (updates: IndexedCandle[]) => void,
): () => void {
  return useGameStore.subscribe((s, prev) => {
    if (!s.session || s.session !== prev.session) return;
    const tick = tickOf(s);
    const before = tickOf(prev);
    if (tick > before) listener(candleUpdates(s.session, coinId, before, tick));
  });
}

// D-29: tests/setup.ts에서 테스트마다 호출한다.
export function resetGameStore(): void {
  stopTimer();
  run += 1;
  useGameStore.setState(initialState, true);
}
