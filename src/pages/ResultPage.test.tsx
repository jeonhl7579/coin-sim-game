import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResultPage, resultLoader } from '@/pages/ResultPage';
import { useGameActions, useLatestResult } from '@/store/gameStore';

// 연출 시간 토큰 (jsdom에는 tokens.css가 없어 0으로 읽히므로 연출을 시험할 때만 값을 준다)
const durations: { value: Record<string, number> } = vi.hoisted(() => ({ value: {} }));
vi.mock('@/components/common/tokens', () => ({
  readDurationMs: (name: string) => durations.value[name] ?? 0,
  readToken: () => '',
}));

const TIMES = {
  '--duration-result-replay': 3000,
  '--duration-result-step': 400,
  '--duration-result-final': 800,
  '--duration-base': 300,
};

let frame: FrameRequestCallback | null = null;

beforeEach(() => {
  durations.value = {};
  frame = null;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frame = cb;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {
    frame = null;
  });
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 시드 7 판을 시작해 준비 상태에서 사고 그만둔다 (store가 기록을 저장한다) */
async function quitGame(buy = true): Promise<string> {
  const actions = renderHook(() => useGameActions()).result.current;
  await act(() => actions.startGame({ seed: '7', tick: null }));
  void act(() => {
    if (buy) actions.placeOrder({ type: 'marketBuy', coinId: 0, amount: 1_000_000 });
    actions.quitGame();
  });
  return renderHook(() => useLatestResult()).result.current!.record.id;
}

function renderResult(path: string, state?: unknown) {
  const router = createMemoryRouter(
    [
      { path: '/result/:recordId', element: <ResultPage />, loader: resultLoader },
      { path: '/records', element: <p>기록 목록</p> },
    ],
    { initialEntries: [{ pathname: path, state }] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

const fresh = { fresh: true };

describe('결과 화면 (S-05)', () => {
  it('방금 끝난 판: [다시 하기]·[메인]·[기록 보기], 등급·최종 자산·중도 종료 칩', async () => {
    const id = await quitGame();
    renderResult(`/result/${id}`, fresh);
    expect(await screen.findByRole('heading', { name: '결과' })).toBeInTheDocument();
    expect(screen.queryByText('지난 기록')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '다시 하기' })).toHaveAttribute('href', '/play');
    expect(screen.getByRole('link', { name: '기록 보기' })).toHaveAttribute('href', '/records');
    expect(screen.getByText('중도 종료 · 0/600 캔들')).toBeInTheDocument();
    expect(screen.getByText('재생을 시작하기 전에 그만둔 판이에요.')).toBeInTheDocument();
    expect(screen.getByText('최종 자산').nextSibling).toHaveTextContent(/^9,99\d,\d{3}$/);
    expect(screen.getByText('매수 1 · 매도 0')).toBeInTheDocument();
  });

  it('연출: ① 재생 중에는 금액·버튼을 숨기고, 화면을 누르면 ⑤로 건너뛴다', async () => {
    durations.value = TIMES;
    const actions = renderHook(() => useGameActions()).result.current;
    await act(() => actions.startGame({ seed: '7', tick: null }));
    // 재생해서 몇 캔들 지나 사고 그만둔다 (그래프 재생이 있는 판)
    actions.placeOrder({ type: 'marketBuy', coinId: 0, amount: 1_000_000 });
    void act(() => actions.play());
    const game = frame;
    void act(() => game?.(0));
    void act(() => game?.(30_000));
    void act(() => actions.quitGame());
    const id = renderHook(() => useLatestResult()).result.current!.record.id;
    renderResult(`/result/${id}`, fresh);
    await screen.findByRole('heading', { name: '결과' });
    void act(() => frame?.(0));
    expect(screen.getByText(/^▶ 재생 중 · D\+1 \d{2}:00$/)).toBeInTheDocument();
    expect(screen.getByText('최종 자산').nextSibling).toHaveTextContent('—');
    expect(screen.queryByRole('link', { name: '다시 하기' })).not.toBeInTheDocument();
    // ②: 재생이 끝나면 낙폭 카드부터
    void act(() => frame?.(3000));
    expect(screen.queryByText(/재생 중/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '다시 하기', hidden: true })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('heading', { name: '결과' }));
    expect(screen.getByRole('link', { name: '다시 하기' })).toBeInTheDocument();
    expect(screen.getByText('최종 자산').nextSibling).not.toHaveTextContent('—');
  });

  it('연출은 시간표대로 끝까지 가면 ⑤가 된다', async () => {
    durations.value = TIMES;
    const id = await quitGame();
    renderResult(`/result/${id}`, fresh);
    await screen.findByRole('heading', { name: '결과' });
    // 준비 상태에서 그만둔 판은 ①을 건너뛰어 ②부터
    void act(() => frame?.(0));
    expect(screen.queryByRole('link', { name: '다시 하기' })).not.toBeInTheDocument();
    // 끝 시각이 지나면 ⑤가 되고 프레임을 더 요청하지 않는다
    const last = frame;
    frame = null;
    void act(() => last?.(3 * 400 + 500));
    expect(screen.getByRole('link', { name: '다시 하기' })).toBeInTheDocument();
    expect(frame).toBeNull();
  });

  it('매매 없음: 연출 없이 바로 ⑤, 카드 없이 안내', async () => {
    durations.value = TIMES;
    const id = await quitGame(false);
    renderResult(`/result/${id}`, fresh);
    expect(await screen.findByRole('heading', { name: '매매 없음' })).toBeInTheDocument();
    expect(
      screen.getByText('현금 10,000,000이 그대로예요. 다음 판에는 첫 매수부터 해 보세요.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('끝까지 들고 있었다면')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '다시 하기' })).toBeInTheDocument();
  });

  it('지난 기록: 저장소에서 읽어 연출 없이, 날짜와 "지난 기록", [목록으로]·[메인]', async () => {
    durations.value = TIMES;
    const id = await quitGame();
    // 이동 상태 없이 들어오면(새로고침, 기록 목록) store에 같은 판이 있어도 지난 기록
    renderResult(`/result/${id}`);
    expect(await screen.findByText('지난 기록')).toBeInTheDocument();
    expect(screen.getByText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '목록으로' })).toHaveAttribute('href', '/records');
    expect(screen.getByRole('link', { name: '메인' })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('link', { name: '다시 하기' })).not.toBeInTheDocument();
  });

  it('저장에 실패한 판은 /result/latest에서 보이고, 연출이 끝난 뒤 저장 실패 안내', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('막힘', 'SecurityError');
    });
    await quitGame();
    renderResult('/result/latest', fresh);
    expect(await screen.findByRole('status')).toHaveTextContent(
      '이번 결과를 저장하지 못했어요. 기록 목록에는 나타나지 않아요.',
    );
  });

  it('없는 기록이면 "보여 줄 결과가 없어요"와 [메인]', async () => {
    renderResult('/result/123-4');
    expect(
      await screen.findByRole('heading', { name: '보여 줄 결과가 없어요' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '메인' })).toHaveAttribute('href', '/');
  });
});
