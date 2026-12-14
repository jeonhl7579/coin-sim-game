import { act, render, renderHook, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayPage } from '@/pages/PlayPage';
import { useClockPhase, useGameActions, type GameActions } from '@/store/gameStore';

async function renderPlay(url = '/play?seed=7') {
  const router = createMemoryRouter([{ path: '/play', element: <PlayPage /> }], {
    initialEntries: [url],
  });
  render(<RouterProvider router={router} />);
  await screen.findByText(/^ready/);
}

const phase = () => renderHook(() => useClockPhase()).result.current;
let actions: GameActions;

/** 동기 act (반환값 thenable은 기다릴 필요가 없다) */
function run(fn: () => void): void {
  void act(fn);
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

function beforeUnloadPrevented(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(() => {
  actions = renderHook(() => useGameActions()).result.current;
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  setVisibility('visible');
  vi.restoreAllMocks();
});

describe('PlayPage 판의 수명', () => {
  it('들어오면 ?seed=로 판을 시작한다', async () => {
    await renderPlay('/play?seed=7&tick=1');
    expect(console.info).toHaveBeenCalledWith('[coin-sim] 시드 7 (호가 모드)');
    expect(phase()).toBe('ready');
  });

  it('탭을 숨기면 자동 일시정지하고, 돌아와도 재개하지 않는다', async () => {
    await renderPlay();
    run(() => actions.play());
    expect(phase()).toBe('playing');
    run(() => setVisibility('hidden'));
    expect(phase()).toBe('paused');
    run(() => setVisibility('visible'));
    expect(phase()).toBe('paused');
  });

  it('새로고침 경고는 재생·일시정지 중에만 (준비 상태 제외, D-101)', async () => {
    await renderPlay();
    expect(beforeUnloadPrevented()).toBe(false);
    run(() => actions.play());
    expect(beforeUnloadPrevented()).toBe(true);
    run(() => actions.pause());
    expect(beforeUnloadPrevented()).toBe(true);
  });
});
