// 게임 시계 (F-15): 준비·재생·일시정지·끝, 배속, 경과 시간 → 틱. 기준: OVERVIEW 2장, PROCESS P-2·P-3, D-100.
// 시간은 store가 잰 경과 시간(ms)을 인자로 받는다. 틱 처리(지정가 판정, 정산)는 session.ts가 한다.

import { TEMPO, type Speed } from '@/config/game';
import { SUBSTEPS } from '@/config/world';

/**
 * - ready: 준비 상태. 판이 만들어졌고 아직 재생하지 않음 (일시정지로 시작, FR-11)
 * - playing: 재생 중
 * - paused: 일시정지 (직접·자동 모두. 칩 문구가 같다, D-98 ⑨)
 * - event: 이벤트 모달 중 (P-4). 재생·일시정지로 바뀌지 않고, 선택하거나 직접 주문을 마쳐야 재생으로 돌아간다
 * - ended: 마지막 틱을 처리했거나 그만둠
 */
export type ClockPhase = 'ready' | 'playing' | 'paused' | 'event' | 'ended';

export interface ClockState {
  phase: ClockPhase;
  speed: Speed;
  /** 마지막으로 처리한 틱 (준비 상태는 −1) */
  tick: number;
  /** 다음 틱까지 쌓인 진행 (세부 단계 하나 = 1). 0 이상 1 미만이라 배속을 바꿔도 비율이 유지된다 */
  progress: number;
}

export function createClock(): ClockState {
  return { phase: 'ready', speed: 1, tick: -1, progress: 0 };
}

/** 세부 단계 하나의 실제 시간 (ms) */
export function substepMs(speed: Speed): number {
  return TEMPO.candleMs[speed] / SUBSTEPS;
}

/** 재생: 준비·일시정지 → 재생. 그 밖에는 그대로 */
export function play(clock: ClockState): ClockState {
  return clock.phase === 'ready' || clock.phase === 'paused'
    ? { ...clock, phase: 'playing' }
    : clock;
}

/** 일시정지: 재생 → 일시정지. 그 밖에는 그대로 */
export function pause(clock: ClockState): ClockState {
  return clock.phase === 'playing' ? { ...clock, phase: 'paused' } : clock;
}

/** 배속 변경. 끝난 판과 이벤트 모달 중(S-04a 배속 변경 불가)은 그대로 */
export function setSpeed(clock: ClockState, speed: Speed): ClockState {
  return clock.phase === 'ended' || clock.phase === 'event' || clock.speed === speed
    ? clock
    : { ...clock, speed };
}

/**
 * 경과 시간만큼 시계를 진행한다. 재생 중일 때만 움직이고, 밀린 틱은 모두 진행한다 (D-100).
 * tickCount번째 틱(마지막 tickCount − 1)을 지나면 끝으로 바꾼다.
 * 처리할 틱은 (이전 tick + 1) ~ (새 tick)이다
 */
export function advanceClock(clock: ClockState, elapsedMs: number, tickCount: number): ClockState {
  if (clock.phase !== 'playing' || !(elapsedMs > 0) || !Number.isFinite(elapsedMs)) return clock;
  const last = tickCount - 1;
  let progress = clock.progress + elapsedMs / substepMs(clock.speed);
  let tick = clock.tick;
  // 반올림 함수는 money.ts에서만 쓰므로(D-33) 빼기로 센다. 한 판이 6,000틱이라 충분히 빠르다
  while (progress >= 1 && tick < last) {
    progress -= 1;
    tick += 1;
  }
  if (tick >= last) return { ...clock, phase: 'ended', tick: last, progress: 0 };
  return { ...clock, tick, progress };
}

/** 이벤트 모달 열기: 그 틱에서 멈추고 쌓인 진행을 버린다 (모달 뒤 남은 경과 시간은 쓰지 않음) */
export function openEvent(clock: ClockState, tick: number): ClockState {
  return { ...clock, phase: 'event', tick, progress: 0 };
}

/** 이벤트 모달 닫기: 원래 배속으로 재생. 모달 중이 아니면 그대로 */
export function closeEvent(clock: ClockState): ClockState {
  return clock.phase === 'event' ? { ...clock, phase: 'playing' } : clock;
}

/** 끝내기 (그만두기, P-6): 지금 틱에서 끝 상태로 */
export function endClock(clock: ClockState): ClockState {
  return clock.phase === 'ended' ? clock : { ...clock, phase: 'ended', progress: 0 };
}
