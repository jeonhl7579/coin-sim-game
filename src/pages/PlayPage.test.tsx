import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { loadGameStatsMock } from '@tests/statsMock';
import type { StatsFile } from '@/engine/statsSchema';
import { PlayPage } from '@/pages/PlayPage';
import { ResultPage, resultLoader } from '@/pages/ResultPage';
import {
  useClockPhase,
  useGameActions,
  useLatestResult,
  type GameActions,
} from '@/store/gameStore';

const loadGameStats = loadGameStatsMock;
let actions: GameActions;
let router: ReturnType<typeof createMemoryRouter>;

function renderPlay(url = '/play?seed=7') {
  router = createMemoryRouter(
    [
      { path: '/play', element: <PlayPage /> },
      { path: '/result/:recordId', element: <ResultPage />, loader: resultLoader },
    ],
    { initialEntries: [url] },
  );
  render(<RouterProvider router={router} />);
}

/** 판 준비 + 카드 공개 + 멈춤을 지나 S-04로 들어간 뒤 */
async function renderEntered(url?: string) {
  renderPlay(url);
  await screen.findByRole('list', { name: '코인 목록' });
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
  vi.unstubAllGlobals();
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
    // 시장에 들어오면 시작 안내 모달 (D-105)
    expect(screen.getByRole('dialog', { name: '이번 판의 코인이에요' })).toBeInTheDocument();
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
    expect(screen.queryByRole('list', { name: '코인 목록' })).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(screen.getByRole('list', { name: '코인 목록' })).toBeInTheDocument();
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
    await screen.findByRole('list', { name: '코인 목록' });
    expect(router.state.location.search).toBe('?tick=1');
    expect(console.info).toHaveBeenLastCalledWith(
      expect.stringMatching(/^\[coin-sim] 시드 \d+ \(호가 모드\)$/),
    );
  });
});

describe('판 끝 (D-114 ⑨)', () => {
  it('지난 판이 끝난 채로 다시 들어와도([다시 하기]·[시작하기]) 결과로 되돌아가지 않고 새 판을 시작한다', async () => {
    // 지난 판: 시작해서 그만둠 → store에 끝난 판과 그 결과가 남아 있다
    await act(() => actions.startGame({ seed: '7', tick: null }));
    run(() => actions.quitGame());
    const old = renderHook(() => useLatestResult()).result.current!;
    renderPlay('/play?seed=7');
    await screen.findByRole('list', { name: '코인 목록' });
    expect(router.state.location.pathname).toBe('/play');
    expect(phase()).toBe('ready');
    // 새 판을 그만두면 새 판의 결과로
    run(() => actions.quitGame());
    await screen.findByRole('heading', { name: '결과' });
    const fresh = renderHook(() => useLatestResult()).result.current!;
    expect(fresh.record.id).not.toBe(old.record.id);
    expect(router.state.location.pathname).toBe(`/result/${fresh.record.id}`);
  });

  it('마지막 캔들이 끝나면 저장한 기록의 결과(/result/<id>)로 바꿔 이동한다', async () => {
    // 프레임 콜백을 직접 부른다: 큰 시각을 한 번 넘기면 밀린 틱을 모두 처리해 판이 끝난다 (D-100)
    let frame: FrameRequestCallback | null = null;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frame = cb;
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {
      frame = null;
    });
    await renderEntered();
    run(() => actions.play());
    run(() => frame?.(0));
    run(() => frame?.(10_000_000));
    await screen.findByRole('heading', { name: '결과' });
    expect(router.state.location.pathname).toMatch(/^\/result\/\d+-7$/);
    expect(router.state.historyAction).toBe('REPLACE');
    // 방금 끝난 판: 지난 기록 표시 없이 [다시 하기]·[메인]·[기록 보기]
    expect(screen.queryByText('지난 기록')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '다시 하기' })).toHaveAttribute('href', '/play');
    expect(screen.getByRole('link', { name: '기록 보기' })).toHaveAttribute('href', '/records');
  });
});

describe('뒤로 가기 막기 (S-04b)', () => {
  function renderFromMain() {
    router = createMemoryRouter(
      [
        { path: '/', element: <p>메인 화면</p> },
        { path: '/play', element: <PlayPage /> },
        { path: '/result/:recordId', element: <ResultPage />, loader: resultLoader },
      ],
      { initialEntries: ['/', '/play?seed=7'], initialIndex: 1 },
    );
    render(<RouterProvider router={router} />);
  }
  const dialog = () => screen.getByRole('alertdialog', { name: '게임을 그만둘까요?' });

  it('재생 중 뒤로 가면 막고 확인 창. [계속하기]면 그대로, [그만두기]면 중도 종료 결과로', async () => {
    renderFromMain();
    await screen.findByRole('list', { name: '코인 목록' });
    run(() => screen.getByRole('button', { name: '차트 먼저 보기' }).click());
    run(() => actions.play());
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe('/play');
    expect(dialog()).toBeInTheDocument();
    expect(phase()).toBe('paused');

    run(() => within(dialog()).getByRole('button', { name: '계속하기' }).click());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/play');

    await act(() => router.navigate(-1));
    run(() => within(dialog()).getByRole('button', { name: '그만두기' }).click());
    await screen.findByRole('heading', { name: '결과' });
    expect(router.state.location.pathname).toMatch(/^\/result\/\d+-7$/);
    expect(screen.getByText(/^중도 종료 · \d+\/600 캔들$/)).toBeInTheDocument();
  });

  it('준비 상태도 막는다 (PROCESS 3장). 그만두면 중도 종료 · 0/600 캔들', async () => {
    renderFromMain();
    await screen.findByRole('list', { name: '코인 목록' });
    expect(phase()).toBe('ready');
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe('/play');
    run(() => within(dialog()).getByRole('button', { name: '그만두기' }).click());
    await screen.findByRole('heading', { name: '결과' });
    expect(screen.getByText('중도 종료 · 0/600 캔들')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '매매 없음' })).toBeInTheDocument();
  });

  it('로딩 화면(카드 공개)에서는 막지 않는다 (확인 창을 그릴 화면이 없음)', async () => {
    renderFromMain();
    await act(() => actions.startGame({ seed: '7', tick: null }));
    expect(screen.queryByRole('list', { name: '코인 목록' })).not.toBeInTheDocument();
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe('/');
  });
});

describe('결과가 없을 때', () => {
  it('끝난 판이 없으면 [메인]만', () => {
    router = createMemoryRouter([{ path: '/result/:recordId', element: <ResultPage /> }], {
      initialEntries: ['/result/latest'],
    });
    render(<RouterProvider router={router} />);
    expect(screen.getByRole('heading', { name: '보여 줄 결과가 없어요' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '다시 하기' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '메인' })).toHaveAttribute('href', '/');
  });
});
