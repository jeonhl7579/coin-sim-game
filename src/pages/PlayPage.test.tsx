import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { loadGameStatsMock } from '@tests/statsMock';
import type { StatsFile } from '@/engine/statsSchema';
import { PlayPage } from '@/pages/PlayPage';
import { useClockPhase, useGameActions, type GameActions } from '@/store/gameStore';

const loadGameStats = loadGameStatsMock;
let actions: GameActions;
let router: ReturnType<typeof createMemoryRouter>;

function renderPlay(url = '/play?seed=7') {
  router = createMemoryRouter([{ path: '/play', element: <PlayPage /> }], {
    initialEntries: [url],
  });
  render(<RouterProvider router={router} />);
}

/** 판 준비 + 카드 공개 + 멈춤을 지나 S-04로 들어간 뒤 */
async function renderEntered(url?: string) {
  renderPlay(url);
  await screen.findByRole('heading', { name: '게임 (S-04)' });
}

const phase = () => renderHook(() => useClockPhase()).result.current;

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
  document.documentElement.style.cssText = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('PlayPage 판의 수명', () => {
  it('들어오면 ?seed=로 판을 시작한다', async () => {
    await renderEntered('/play?seed=7&tick=1');
    expect(console.info).toHaveBeenCalledWith('[coin-sim] 시드 7 (호가 모드)');
    expect(phase()).toBe('ready');
  });

  it('탭을 숨기면 자동 일시정지하고, 돌아와도 재개하지 않는다', async () => {
    await renderEntered();
    run(() => actions.play());
    expect(phase()).toBe('playing');
    run(() => setVisibility('hidden'));
    expect(phase()).toBe('paused');
    run(() => setVisibility('visible'));
    expect(phase()).toBe('paused');
  });

  it('새로고침 경고는 재생·일시정지 중에만 (준비 상태 제외, D-101)', async () => {
    await renderEntered();
    expect(beforeUnloadPrevented()).toBe(false);
    run(() => actions.play());
    expect(beforeUnloadPrevented()).toBe(true);
    run(() => actions.pause());
    expect(beforeUnloadPrevented()).toBe(true);
  });
});

describe('S-03 로딩', () => {
  it('카드 10장을 0.6초 간격으로 공개하고 1초 멈춘 뒤 S-04로 들어간다 (PT-22)', async () => {
    document.documentElement.style.setProperty('--duration-reveal-step', '600ms');
    document.documentElement.style.setProperty('--duration-enter-hold', '1s');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    renderPlay();
    expect(screen.getByRole('heading', { name: '코인 생성 중...' })).toBeInTheDocument();
    // 통계 불러오기(가짜, 바로 끝남)
    await act(() => vi.advanceTimersByTimeAsync(0));
    const cards = within(screen.getByRole('list', { name: '이번 판의 코인' })).getAllByRole(
      'listitem',
    );
    const open = () => cards.filter((card) => card.classList.contains('is-open')).length;
    expect(open()).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(600 * 4));
    expect(open()).toBe(5);
    await act(() => vi.advanceTimersByTimeAsync(600 * 5));
    expect(open()).toBe(10);
    expect(
      screen.getByRole('heading', { name: '이번 판의 코인이 정해졌어요' }),
    ).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(999));
    expect(screen.queryByRole('heading', { name: '게임 (S-04)' })).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(screen.getByRole('heading', { name: '게임 (S-04)' })).toBeInTheDocument();
  });

  it('불러오기 실패: 네트워크 안내와 [다시 시도]·[메인으로]', async () => {
    loadGameStats.mockRejectedValueOnce(new Error('청크를 불러오지 못함'));
    renderPlay();
    expect(
      await screen.findByRole('heading', { name: '코인 생성에 실패했어요' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('네트워크 상태를 확인하고');
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '메인으로' })).toHaveAttribute('href', '/');
  });

  it('생성 실패: [다시 시도]는 ?seed=를 빼고 무작위 시드로 새 판 (D-102)', async () => {
    loadGameStats.mockResolvedValueOnce({ ...fixture, regimes: null } as unknown as StatsFile);
    renderPlay('/play?seed=7&tick=1');
    expect(await screen.findByRole('alert')).toHaveTextContent('이번 판의 시세를 만들지 못했어요');
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    await screen.findByRole('heading', { name: '게임 (S-04)' });
    expect(router.state.location.search).toBe('?tick=1');
    expect(console.info).toHaveBeenLastCalledWith(
      expect.stringMatching(/^\[coin-sim] 시드 \d+ \(호가 모드\)$/),
    );
  });
});
