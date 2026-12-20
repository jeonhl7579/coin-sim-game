import { describe, expect, it } from 'vitest';
import {
  advanceClock,
  closeEvent,
  createClock,
  endClock,
  openEvent,
  pause,
  play,
  setSpeed,
  substepMs,
  type ClockState,
} from './clock';

const TICKS = 6000;

function playing(overrides: Partial<ClockState> = {}): ClockState {
  return { ...play(createClock()), ...overrides };
}

describe('상태 전환 (F-15)', () => {
  it('준비 상태로 시작한다: 1배속, 틱 −1', () => {
    expect(createClock()).toEqual({ phase: 'ready', speed: 1, tick: -1, progress: 0 });
  });

  it('재생은 준비·일시정지에서만, 일시정지는 재생에서만', () => {
    const ready = createClock();
    expect(play(ready).phase).toBe('playing');
    expect(pause(ready)).toBe(ready);
    const paused = pause(play(ready));
    expect(paused.phase).toBe('paused');
    expect(play(paused).phase).toBe('playing');
    const ended: ClockState = { ...ready, phase: 'ended' };
    expect(play(ended)).toBe(ended);
    expect(pause(ended)).toBe(ended);
  });

  it('배속은 끝난 판이 아니면 바꾼다', () => {
    expect(setSpeed(createClock(), 3).speed).toBe(3);
    expect(setSpeed(pause(playing()), 2).speed).toBe(2);
    const ended: ClockState = { ...createClock(), phase: 'ended' };
    expect(setSpeed(ended, 3)).toBe(ended);
  });
});

describe('경과 시간 → 틱 (OVERVIEW 2장 템포)', () => {
  it('세부 단계 하나는 1배속 300ms, 2배속 150ms, 3배속 100ms', () => {
    expect([substepMs(1), substepMs(2), substepMs(3)]).toEqual([300, 150, 100]);
  });

  it('1배속 300ms마다 한 틱, 남은 시간은 이어진다', () => {
    let clock = advanceClock(playing(), 299, TICKS);
    expect(clock.tick).toBe(-1);
    clock = advanceClock(clock, 1, TICKS);
    expect(clock.tick).toBe(0);
    clock = advanceClock(clock, 450, TICKS);
    expect(clock.tick).toBe(1);
    expect(clock.progress).toBeCloseTo(0.5);
  });

  it('밀린 시간은 틱을 모두 진행한다 (D-100)', () => {
    const clock = advanceClock(playing({ speed: 3 }), 2_000, TICKS);
    expect(clock.tick).toBe(19);
  });

  it('배속을 바꿔도 세부 단계 안의 진행 비율이 유지된다', () => {
    let clock = advanceClock(playing(), 150, TICKS);
    clock = setSpeed(clock, 3);
    expect(clock.progress).toBeCloseTo(0.5);
    clock = advanceClock(clock, 50, TICKS);
    expect(clock.tick).toBe(0);
  });

  it('재생 중이 아니거나 경과 시간이 0 이하·숫자가 아니면 그대로', () => {
    const ready = createClock();
    expect(advanceClock(ready, 10_000, TICKS)).toBe(ready);
    const paused = pause(playing());
    expect(advanceClock(paused, 10_000, TICKS)).toBe(paused);
    const clock = playing();
    for (const elapsed of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(advanceClock(clock, elapsed, TICKS)).toBe(clock);
    }
  });

  it('마지막 틱을 지나면 끝: 틱은 tickCount − 1에서 멈춘다', () => {
    const atEnd = advanceClock(playing(), 300 * TICKS, TICKS);
    expect(atEnd).toEqual({ phase: 'ended', speed: 1, tick: TICKS - 1, progress: 0 });
    const over = advanceClock(playing({ tick: TICKS - 3 }), 1e12, TICKS);
    expect(over.tick).toBe(TICKS - 1);
    expect(over.phase).toBe('ended');
    expect(advanceClock(playing(), 300 * (TICKS - 1), TICKS).phase).toBe('playing');
  });
});

describe('이벤트 모달과 끝내기 (P-4, P-6)', () => {
  const running: ClockState = { phase: 'playing', speed: 2, tick: 40, progress: 0.7 };

  it('모달을 열면 그 틱에서 멈추고 쌓인 진행을 버린다. 재생·일시정지·시간으로는 움직이지 않는다', () => {
    const event = openEvent(running, 37);
    expect(event).toEqual({ phase: 'event', speed: 2, tick: 37, progress: 0 });
    expect(play(event)).toBe(event);
    expect(pause(event)).toBe(event);
    expect(advanceClock(event, 10_000, TICKS)).toBe(event);
    // 모달 중에는 배속을 바꿀 수 없다 (S-04a)
    expect(setSpeed(event, 1)).toBe(event);
  });

  it('모달을 닫으면 원래 배속으로 재생, 모달이 아니면 그대로', () => {
    expect(closeEvent(openEvent(running, 37))).toEqual({ ...running, tick: 37, progress: 0 });
    expect(closeEvent(running)).toBe(running);
  });

  it('끝내기는 지금 틱에서 끝 상태로, 이미 끝났으면 그대로', () => {
    const ended = endClock(running);
    expect(ended).toEqual({ ...running, phase: 'ended', progress: 0 });
    expect(endClock(ended)).toBe(ended);
  });
});
