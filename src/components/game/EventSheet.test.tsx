import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useClockPhase,
  useCoins,
  useGameActions,
  useHolding,
  useOpenEvent,
  type GameActions,
} from '@/store/gameStore';
import { stubFrames } from '@tests/frames';
import { GameScreen } from './GameScreen';

// 고정 통계(tests/fixtures)의 시드 36: 첫 이벤트는 코인 4에서 처음 발생(틱 322), 즉시 전파 대상 0·6·7.
// 컴포넌트 테스트는 game을 import할 수 없어(계층 규칙) 번호를 적어 두고, 내용은 store 훅으로 읽는다
const SEED = '36';
const SOURCE = 4;
const TARGET = 0;
const TARGET_COUNT = 3;
const ticker = (coinId: number) => renderHook(() => useCoins()).result.current[coinId]!.ticker;
const openEvent = () => renderHook(() => useOpenEvent()).result.current!;

let actions: GameActions;
let frames: ReturnType<typeof stubFrames>;

function run(fn: () => void): void {
  void act(fn);
}

/** 코인을 사고 화면을 그린 뒤 첫 이벤트까지 진행한다. 시트 등장 타이머는 돌리지 않는다 */
async function toEvent(buy: Record<number, number>) {
  await act(() => actions.startGame({ seed: SEED, tick: null }));
  for (const [coinId, amount] of Object.entries(buy)) {
    actions.placeOrder({ type: 'marketBuy', coinId: Number(coinId), amount });
  }
  render(<GameScreen />);
  run(() => screen.getByRole('button', { name: '차트 먼저 보기' }).click());
  run(() => actions.play());
  frames.elapse(200_000);
}

/** 시트 등장까지 */
function enter() {
  run(() => vi.advanceTimersByTime(1_000));
}

const sheet = () => screen.getByRole('dialog');
const phase = () => renderHook(() => useClockPhase()).result.current;
const click = (name: string | RegExp, scope: Pick<typeof screen, 'getByRole'> = screen) =>
  run(() => scope.getByRole('button', { name }).click());

beforeEach(() => {
  actions = renderHook(() => useGameActions()).result.current;
  frames = stubFrames();
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout'],
  });
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('S-04a 등장', () => {
  it('상단바 강조가 먼저 켜지고, 시트가 들어오면 꺼진다. 일시정지 칩, 배속 잠김', async () => {
    await toEvent({ [SOURCE]: 1_000_000 });
    expect(phase()).toBe('event');
    expect(screen.getByRole('banner')).toHaveClass('is-event');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    enter();
    expect(sheet()).toBeInTheDocument();
    expect(screen.getByRole('banner')).not.toHaveClass('is-event');
    expect(screen.getByText('일시정지됨')).toBeInTheDocument();
    const speeds = within(screen.getByRole('group', { name: '배속' })).getAllByRole('button');
    expect(speeds.every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
  });

  it('기사, 영향 코인(처음 발생 등락, 전파 우려는 아직 반영 전), 내 보유, 체결 가격 안내', async () => {
    await toEvent({ [SOURCE]: 1_000_000 });
    enter();
    const s = within(sheet());
    const event = openEvent();
    expect(event.sourceCoinId).toBe(SOURCE);
    expect(s.getByRole('heading', { name: event.title })).toBeInTheDocument();
    expect(s.getByText(event.body)).toBeInTheDocument();
    const impact = within(s.getByRole('region', { name: '영향 코인' }));
    expect(impact.getByText('처음 발생')).toBeInTheDocument();
    // 전파 우려 코인은 한 줄로 묶는다
    expect(impact.getByText('전파 우려')).toBeInTheDocument();
    expect(impact.getByText('아직 반영 전')).toBeInTheDocument();
    expect(impact.getByText('전파 우려').previousSibling!.textContent!.split(' · ')).toHaveLength(
      TARGET_COUNT,
    );
    const mine = within(s.getByRole('region', { name: '내 보유' }));
    expect(mine.getByText(ticker(SOURCE))).toBeInTheDocument();
    expect(
      s.getByText('처음 발생한 코인은 충격이 절반 반영된 가격으로 체결돼요.'),
    ).toBeInTheDocument();
  });
});

describe('S-04a 선택지', () => {
  it('미리보기 한 줄, 고르면 체결하고 다시 재생, 재개 토스트 하나', async () => {
    await toEvent({ [SOURCE]: 1_000_000 });
    enter();
    const s = within(sheet());
    // 전량·절반 매도 둘 다 처음 발생 코인 하나
    expect(
      s.getAllByText(new RegExp(`^${ticker(SOURCE)} [\\d.,]+개 · 약 [\\d,]+ 확보$`), {
        selector: '.cs-choice__preview',
      }),
    ).toHaveLength(2);
    expect(s.getByText('주문 없이 다시 재생해요')).toBeInTheDocument();
    expect(s.getByText(/^쓸 수 있는 현금 [\d,]+의 30% · 약 [\d,]+$/)).toBeInTheDocument();
    click(/^전량 매도/, s);
    expect(phase()).toBe('playing');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(renderHook(() => useHolding(SOURCE)).result.current.quantity).toBe(0);
    const toasts = screen.getAllByRole('status').filter((t) => t.classList.contains('cs-toast'));
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toHaveTextContent('매도 체결');
    expect(toasts[0]).toHaveTextContent('1x로 다시 재생');
  });

  it('실패가 확실한 매도는 처음부터 비활성 + 이유 (D-113)', async () => {
    // 전파 대상만 조금 보유: 절반이면 최소 주문 금액 미만
    await toEvent({ [TARGET]: 6_000 });
    enter();
    const s = within(sheet());
    expect(s.getByText('전파 우려 코인은 지금 가격으로 체결돼요.')).toBeInTheDocument();
    expect(s.getByRole('button', { name: /^절반 매도/ })).toBeDisabled();
    expect(
      s.getByText('팔 수 있는 수량이 최소 주문 금액보다 적어요. 다른 선택지를 골라 주세요.'),
    ).toBeInTheDocument();
    expect(s.getByRole('button', { name: /^전량 매도/ })).toBeEnabled();
  });

  it('현금이 모자란 추가 매수는 처음부터 비활성 + 이유 (D-113)', async () => {
    // 현금을 거의 다 써서 30%가 최소 주문 금액 미만
    await toEvent({ [SOURCE]: 9_990_000 });
    enter();
    const s = within(sheet());
    expect(s.getByRole('button', { name: /^현금 30%로 추가 매수/ })).toBeDisabled();
    expect(
      s.getByText('현금이 최소 주문 금액보다 적어요. 다른 선택지를 골라 주세요.'),
    ).toBeInTheDocument();
    expect(phase()).toBe('event');
  });
});

describe('S-04a 접기', () => {
  it('접으면 차트 위 띠, 바깥 주문 패널과 아래 줄 취소는 잠김. 띠를 누르면 펼친다', async () => {
    await toEvent({ [SOURCE]: 1_000_000 });
    actions.placeOrder({ type: 'limit', coinId: 2, side: 'buy', price: 1, quantity: 10_000 });
    enter();
    click('접기 ▾');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const strip = screen.getByText('이벤트 대기 중:').closest('.cs-strip')!;
    expect(strip).toBeInTheDocument();
    expect(screen.getByText('이벤트 창에서만 주문할 수 있어요.')).toBeInTheDocument();
    const pending = within(screen.getByRole('region', { name: '대기 중인 지정가' }));
    expect(pending.getByRole('button', { name: /취소$/ })).toBeDisabled();
    run(() => (strip as HTMLElement).click());
    expect(sheet()).toBeInTheDocument();
  });

  it('접은 채 [재생]을 누르면 재생하지 않고 펼치며 안내한다', async () => {
    await toEvent({ [SOURCE]: 1_000_000 });
    enter();
    click('접기 ▾');
    click('▶재생');
    expect(phase()).toBe('event');
    expect(within(sheet()).getByText('선택지를 골라야 다시 재생돼요.')).toBeInTheDocument();
  });

  it('접은 채 15초가 지나면 띠 테두리를 한 번 강조한다 (PT-09)', async () => {
    await toEvent({ [SOURCE]: 1_000_000 });
    enter();
    click('접기 ▾');
    const strip = () => screen.getByText('이벤트 대기 중:').closest('.cs-strip')!;
    // 처음부터 강조색 ⚠ (약한 강조, D-113)
    expect(within(strip() as HTMLElement).getByText('⚠')).toBeInTheDocument();
    run(() => vi.advanceTimersByTime(14_000));
    expect(strip()).not.toHaveClass('is-nudged');
    run(() => vi.advanceTimersByTime(1_000));
    expect(strip()).toHaveClass('is-nudged');
  });
});

describe('S-04a 직접 주문', () => {
  it('시트 안에서 주문하면 이번 이벤트 주문에 쌓이고, 대기 지정가를 취소하고, [주문 완료하고 재개]', async () => {
    await toEvent({ [SOURCE]: 1_000_000 });
    actions.placeOrder({ type: 'limit', coinId: 2, side: 'buy', price: 1, quantity: 10_000 });
    enter();
    click('직접 주문 ▾');
    const s = within(sheet());
    expect(s.getByText('아직 넣은 주문이 없어요')).toBeInTheDocument();
    fireEvent.change(s.getByRole('textbox', { name: '금액' }), { target: { value: '100000' } });
    click(/^[A-Z]{3} 매수$/, s);
    const placed = within(s.getByRole('region', { name: '이번 이벤트 주문' }));
    expect(placed.getByText('매수 체결')).toBeInTheDocument();
    expect(phase()).toBe('event');
    click(/취소$/, s);
    expect(s.queryByRole('region', { name: '대기 중인 지정가' })).not.toBeInTheDocument();
    click('← 선택지', s);
    expect(s.getByRole('button', { name: /^전량 매도/ })).toBeInTheDocument();
    click('직접 주문 ▾');
    click('주문 완료하고 재개');
    expect(phase()).toBe('playing');
    const toasts = screen.getAllByRole('status').filter((t) => t.classList.contains('cs-toast'));
    expect(toasts.at(-1)).toHaveTextContent('주문 완료');
  });
});

describe('S-04a 시장 전체 이벤트', () => {
  it('보유가 없어도 뜨고, "시장 전체" 줄, 매도·추가 매수는 비활성과 이유', async () => {
    // 시드 20261214: 보유가 없으면 첫 모달은 시장 전체 이벤트
    await act(() => actions.startGame({ seed: '20261214', tick: null }));
    render(<GameScreen />);
    run(() => screen.getByRole('button', { name: '차트 먼저 보기' }).click());
    run(() => actions.play());
    frames.elapse(1_200_000);
    expect(phase()).toBe('event');
    enter();
    const s = within(sheet());
    const impact = within(s.getByRole('region', { name: '영향 코인' }));
    expect(impact.getByText('시장 전체')).toBeInTheDocument();
    expect(s.getByText('모든 코인에 충격이 절반 반영된 가격으로 체결돼요.')).toBeInTheDocument();
    for (const name of [/^전량 매도/, /^절반 매도/, /^현금 30%로 추가 매수/]) {
      expect(s.getByRole('button', { name })).toBeDisabled();
    }
    expect(s.getAllByText('보유한 코인이 없어요.')).toHaveLength(3);
    expect(
      within(s.getByRole('region', { name: '내 보유' })).getByText('아직 보유한 코인이 없어요'),
    ).toBeInTheDocument();
    click(/^그대로 보유/, s);
    expect(phase()).toBe('playing');
  });
});

describe('S-04a 스크롤 표시 (D-111 ⑨)', () => {
  /** jsdom은 높이를 재지 않아 시트 높이를 넣어 준다 */
  function sizes(el: HTMLElement, { scroll, client }: { scroll: number; client: number }) {
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scroll });
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: client });
  }
  const more = () => screen.getByRole('button', { name: '아래 내용 더 보기', hidden: true });

  it('아래에 내용이 더 있으면 보이고, 누르면 맨 아래로, 맨 아래면 사라진다', async () => {
    await toEvent({ [SOURCE]: 1_000_000 });
    enter();
    const el = sheet();
    sizes(el, { scroll: 800, client: 664 });
    const scrollTo = vi.fn();
    el.scrollTo = scrollTo;
    run(() => el.dispatchEvent(new Event('scroll')));
    expect(more().parentElement).toHaveAttribute('aria-hidden', 'false');
    run(() => more().click());
    expect(scrollTo).toHaveBeenCalledWith({ top: 800, behavior: 'smooth' });
    el.scrollTop = 136;
    run(() => el.dispatchEvent(new Event('scroll')));
    expect(more().parentElement).toHaveAttribute('aria-hidden', 'true');
    expect(more()).toHaveAttribute('tabindex', '-1');
  });

  it('내용이 다 들어가면 처음부터 보이지 않는다', async () => {
    await toEvent({ [SOURCE]: 1_000_000 });
    enter();
    expect(more().parentElement).toHaveAttribute('aria-hidden', 'true');
  });
});
