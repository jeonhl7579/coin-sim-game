import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useClockPhase, useEndReason, useGameActions, type GameActions } from '@/store/gameStore';
import { GameScreen } from './GameScreen';

// 고정 통계 시드 7: 첫 이벤트는 코인 6에서 처음 발생(틱 592)
const SOURCE = 6;

let actions: GameActions;

function run(fn: () => void): void {
  void act(fn);
}

const phase = () => renderHook(() => useClockPhase()).result.current;
const dialog = () => screen.getByRole('alertdialog', { name: '게임을 그만둘까요?' });

async function renderGame(buy: Record<number, number> = {}) {
  await act(() => actions.startGame({ seed: '7', tick: null }));
  for (const [coinId, amount] of Object.entries(buy)) {
    actions.placeOrder({ type: 'marketBuy', coinId: Number(coinId), amount });
  }
  render(<GameScreen />);
  run(() => screen.getByRole('button', { name: '차트 먼저 보기' }).click());
}

beforeEach(() => {
  actions = renderHook(() => useGameActions()).result.current;
  vi.useFakeTimers({
    toFake: [
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'performance',
      'setTimeout',
      'clearTimeout',
    ],
  });
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('S-04b 그만두기 확인 창', () => {
  it('상단바 [그만두기]: 일시정지하고 창을 연다. 뒤 화면은 막고 [계속하기]에 포커스', async () => {
    await renderGame();
    run(() => actions.play());
    run(() => vi.advanceTimersByTime(3_000));
    run(() => screen.getByRole('button', { name: '그만두기' }).click());
    expect(phase()).toBe('paused');
    expect(dialog()).toBeInTheDocument();
    expect(
      within(dialog()).getByText(
        '지금 그만두면 현재 가격으로 결과가 확정돼요. 기록에는 중도 종료로 남아요.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog()).getByText('현재 수익률')).toBeInTheDocument();
    expect(screen.getByRole('banner').closest('[inert]')).not.toBeNull();
    expect(within(dialog()).getByRole('button', { name: '계속하기' })).toHaveFocus();
  });

  it('[계속하기]와 Esc는 창을 닫고 일시정지 그대로. 덮개를 눌러도 닫히지 않는다', async () => {
    await renderGame();
    run(() => actions.play());
    run(() => screen.getByRole('button', { name: '그만두기' }).click());
    run(() => dialog().parentElement!.click());
    expect(dialog()).toBeInTheDocument();
    run(() => within(dialog()).getByRole('button', { name: '계속하기' }).click());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(phase()).toBe('paused');
    run(() => screen.getByRole('button', { name: '그만두기' }).click());
    run(() => void fireEvent.keyDown(document, { key: 'Escape' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('[그만두기]: 판이 끝나고 종료 이유는 중도 종료', async () => {
    await renderGame();
    run(() => screen.getByRole('button', { name: '그만두기' }).click());
    run(() => within(dialog()).getByRole('button', { name: '그만두기' }).click());
    expect(phase()).toBe('ended');
    expect(renderHook(() => useEndReason()).result.current).toBe('quit');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('이벤트 모달 위: 선택지 미적용 안내, 이미 체결된 직접 주문 건수, [계속하기 (이벤트로)]', async () => {
    await renderGame({ [SOURCE]: 1_000_000 });
    run(() => actions.play());
    run(() => vi.advanceTimersByTime(200_000));
    run(() => vi.advanceTimersByTime(1_000));
    expect(phase()).toBe('event');
    actions.placeOrder({ type: 'marketBuy', coinId: 2, amount: 100_000 });
    run(() => screen.getByRole('button', { name: '그만두기' }).click());
    expect(phase()).toBe('event');
    expect(within(dialog()).getByText(/이벤트 선택지는 적용되지 않아요\.$/)).toBeInTheDocument();
    expect(
      within(dialog()).getByText('이번 이벤트에서 넣은 주문 1건은 이미 체결됐어요.'),
    ).toBeInTheDocument();
    run(() => within(dialog()).getByRole('button', { name: '계속하기 (이벤트로)' }).click());
    expect(phase()).toBe('event');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
