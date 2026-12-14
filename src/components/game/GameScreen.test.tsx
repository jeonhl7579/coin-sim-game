import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameActions, type GameActions } from '@/store/gameStore';
import { GameScreen } from './GameScreen';

let actions: GameActions;

/** 판을 만들고 S-04를 그린다. 시작 안내 모달(D-105)은 [차트 먼저 보기]로 닫아 준비 상태에서 시작한다 */
async function renderGame({ intro = false }: { intro?: boolean } = {}) {
  await act(() => actions.startGame({ seed: '7', tick: null }));
  render(<GameScreen />);
  if (!intro) run(() => screen.getByRole('button', { name: '차트 먼저 보기' }).click());
}

/** 동기 act (반환값 thenable은 기다릴 필요가 없다) */
function run(fn: () => void): void {
  void act(fn);
}

const cards = () => within(screen.getByRole('list', { name: '코인 목록' })).getAllByRole('button');

beforeEach(() => {
  actions = renderHook(() => useGameActions()).result.current;
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('S-04 시작 안내 모달 (D-105)', () => {
  const dialog = () => screen.getByRole('dialog', { name: '이번 판의 코인이에요' });

  it('시장에 들어오면 코인 10개와 진행 방법을 띄우고 뒤 화면을 막는다', async () => {
    await renderGame({ intro: true });
    const coins = within(within(dialog()).getByRole('list', { name: '이번 판의 코인' }));
    expect(coins.getAllByRole('listitem')).toHaveLength(10);
    expect(within(dialog()).getByText(/게임 안 25일\(캔들 600개\)/)).toBeInTheDocument();
    expect(within(dialog()).getByText(/1,000만 원/)).toBeInTheDocument();
    expect(screen.getByRole('banner').closest('[inert]')).not.toBeNull();
    expect(within(dialog()).getByRole('button', { name: '바로 시작' })).toHaveFocus();
  });

  it('덮개를 누르거나 Esc를 눌러도 닫히지 않는다', async () => {
    const user = userEvent.setup();
    await renderGame({ intro: true });
    const scrim = dialog().parentElement;
    if (!scrim) throw new Error('덮개가 없음');
    await user.click(scrim);
    await user.keyboard('{Escape}');
    expect(dialog()).toBeInTheDocument();
  });

  it('[차트 먼저 보기]는 닫고 준비 상태로 남는다', async () => {
    const user = userEvent.setup();
    await renderGame({ intro: true });
    await user.click(screen.getByRole('button', { name: '차트 먼저 보기' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('banner').closest('[inert]')).toBeNull();
    expect(screen.getByRole('button', { name: '▶ 재생' })).toBeInTheDocument();
  });

  it('[바로 시작]은 닫고 재생한다', async () => {
    const user = userEvent.setup();
    await renderGame({ intro: true });
    await user.click(screen.getByRole('button', { name: '바로 시작' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: '진행' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '▶재생' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('S-04 상단바', () => {
  it('준비 상태: [▶ 재생]과 안내, D+1 09:00, 총자산 10,000,000 보합', async () => {
    await renderGame();
    expect(screen.getByRole('button', { name: '▶ 재생' })).toBeInTheDocument();
    expect(screen.getByText(/준비 중이에요/)).toBeInTheDocument();
    expect(screen.getByText('D+1 09:00')).toBeInTheDocument();
    const topBar = within(screen.getByRole('banner'));
    expect(topBar.getByText('10,000,000')).toBeInTheDocument();
    expect(topBar.getByText('0.0%')).toHaveClass('cs-delta--flat');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('재생하면 진행 막대·재생 조작·배속, 일시정지하면 "일시정지됨"', async () => {
    const user = userEvent.setup();
    await renderGame();
    await user.click(screen.getByRole('button', { name: '▶ 재생' }));
    expect(screen.getByRole('progressbar', { name: '진행' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '▶재생' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: '3x' }));
    expect(screen.getByRole('button', { name: '3x' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: '⏸일시정지' }));
    expect(screen.getByText('일시정지됨')).toBeInTheDocument();
  });

  it('시간이 지나면 게임 시각과 진행이 바뀐다 (세부 단계마다 6분)', async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    await renderGame();
    run(() => actions.play());
    run(() => vi.advanceTimersByTime(3_400));
    // 1배속 300ms마다 한 틱(6분): 약 11틱 = 10:06 전후, 2번째 캔들
    expect(screen.getByText(/^D\+1 10:0\d$/)).toBeInTheDocument();
    expect(screen.getByText('2/600')).toBeInTheDocument();
  });
});

describe('S-04 코인 카드와 헤더', () => {
  it('카드를 누르면 그 코인이 선택되고 헤더가 바뀐다', async () => {
    const user = userEvent.setup();
    await renderGame();
    expect(cards()).toHaveLength(10);
    expect(cards()[0]).toHaveAttribute('aria-pressed', 'true');
    await user.click(cards()[3]!);
    expect(cards()[3]).toHaveAttribute('aria-pressed', 'true');
    expect(cards()[0]).toHaveAttribute('aria-pressed', 'false');
    const ticker = within(cards()[3]!).getByText(/^[A-Z]{3}$/).textContent;
    const header = screen.getByRole('region', { name: '차트' });
    expect(within(header).getByText(ticker)).toBeInTheDocument();
    expect(within(header).getByText(/코인 · /)).toBeInTheDocument();
  });

  it('보유하면 카드에 ● 보유 중', async () => {
    await renderGame();
    expect(within(cards()[2]!).queryByText('보유 중')).not.toBeInTheDocument();
    run(() => void actions.placeOrder({ type: 'marketBuy', coinId: 2, amount: 100_000 }));
    expect(within(cards()[2]!).getByText('보유 중')).toBeInTheDocument();
  });

  it('캔들이 끝나면 현재가 칸이 한 번 깜빡인다 (PT-24)', async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    await renderGame();
    const flashing = () =>
      document.querySelectorAll('.cs-coin__price.is-flash-up, .cs-coin__price.is-flash-down')
        .length;
    run(() => actions.play());
    run(() => vi.advanceTimersByTime(2_000));
    expect(flashing()).toBe(0);
    run(() => vi.advanceTimersByTime(1_500));
    expect(flashing()).toBeGreaterThan(0);
  });
});
