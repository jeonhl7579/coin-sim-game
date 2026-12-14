import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameActions, useHolding, useOrders, type GameActions } from '@/store/gameStore';
import { OrderPanel } from './OrderPanel';

let actions: GameActions;

async function renderPanel(tick: string | null = null) {
  await act(() => actions.startGame({ seed: '7', tick }));
  render(<OrderPanel coinId={0} />);
  return userEvent.setup();
}

const orderButton = () => screen.getByRole('button', { name: /^[A-Z]{3} 매[수도]$/ });
const sizeInput = () => screen.getByRole('textbox', { name: /^(금액|수량)$/ });
const priceInput = () => screen.getByRole('textbox', { name: /^가격/ });
const holding = () => renderHook(() => useHolding(0)).result.current;

beforeEach(() => {
  actions = renderHook(() => useGameActions()).result.current;
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('S-04 주문 패널', () => {
  it('처음: 시장가 매수, 금액 칸, 입력이 없으면 비활성과 이유 (D-103 ③)', async () => {
    await renderPanel();
    expect(screen.getByRole('button', { name: '매수' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '시장가' })).toHaveAttribute('aria-pressed', 'true');
    expect(priceInput()).toBeDisabled();
    expect(screen.getByText('금액')).toBeInTheDocument();
    expect(orderButton()).toBeDisabled();
    expect(screen.getByText('금액을 입력해 주세요.')).toBeInTheDocument();
    expect(screen.getByText('수수료 0.05%')).toBeInTheDocument();
    expect(screen.getByText('10,000,000원')).toBeInTheDocument();
  });

  it('시장가 매수: 금액을 넣으면 주문 금액·수수료, 누르면 체결하고 칸을 비운다', async () => {
    const user = await renderPanel();
    await user.type(sizeInput(), '1,000,000');
    expect(orderButton()).toBeEnabled();
    expect(screen.queryByText(/입력해 주세요/)).not.toBeInTheDocument();
    await user.click(orderButton());
    expect(holding().quantity).toBeGreaterThan(0);
    expect(sizeInput()).toHaveValue('');
  });

  it('최소 금액 미달과 현금 부족 문구', async () => {
    const user = await renderPanel();
    await user.type(sizeInput(), '100');
    expect(screen.getByText('최소 주문 금액은 5,000원이에요.')).toBeInTheDocument();
    await user.clear(sizeInput());
    await user.type(sizeInput(), '20000000');
    expect(
      screen.getByText(/^현금이 부족해요\. 금액을 [\d,]+원 이하로 줄여 주세요\.$/),
    ).toBeInTheDocument();
    expect(orderButton()).toBeDisabled();
  });

  it('비율 100%: 수수료까지 낼 수 있는 최대 금액', async () => {
    const user = await renderPanel();
    await user.click(screen.getByRole('button', { name: '100%' }));
    expect(sizeInput()).toHaveValue('9,995,002');
    expect(orderButton()).toBeEnabled();
  });

  it('매도: 보유가 없으면 수량 초과, 산 뒤 100%면 전량', async () => {
    const user = await renderPanel();
    await user.click(screen.getByRole('button', { name: '매도' }));
    expect(screen.getByText('수량')).toBeInTheDocument();
    await user.type(sizeInput(), '1');
    expect(
      screen.getByText('주문 가능 수량보다 많아요. 수량을 0 이하로 줄여 주세요.'),
    ).toBeInTheDocument();
    act(() => void actions.placeOrder({ type: 'marketBuy', coinId: 0, amount: 1_000_000 }));
    await user.clear(sizeInput());
    await user.click(screen.getByRole('button', { name: '100%' }));
    await user.click(orderButton());
    expect(holding().quantity).toBe(0);
  });

  it('지정가: 현재가로 미리 채우고, 낮춘 가격이면 대기 주문', async () => {
    const user = await renderPanel();
    await user.click(screen.getByRole('button', { name: '지정가' }));
    expect(priceInput()).toBeEnabled();
    expect(priceInput()).not.toHaveValue('');
    await user.clear(priceInput());
    expect(screen.getByText('가격을 입력해 주세요.')).toBeInTheDocument();
    await user.type(priceInput(), '1');
    await user.type(sizeInput(), '10000');
    await user.click(orderButton());
    expect(renderHook(() => useOrders()).result.current).toHaveLength(1);
  });

  it('바로 체결되는 지정가는 넣기 전에 알리고, 한 판에서 한 번 넣은 뒤로는 알리지 않는다 (D-106)', async () => {
    const user = await renderPanel();
    await user.click(screen.getByRole('button', { name: '지정가' }));
    const current = Number(String((priceInput() as HTMLInputElement).value).replace(/,/g, ''));
    const notice = /^지금 가격이 더 유리해서 바로 .+에 체결돼요\.$/;
    await user.clear(priceInput());
    await user.type(priceInput(), String(current * 2));
    await user.type(sizeInput(), String(20_000 / current));
    expect(screen.getByText(notice)).toBeInTheDocument();
    // 지금 가격보다 낮으면 대기 주문이라 안내 없음
    await user.clear(priceInput());
    await user.type(priceInput(), String(current / 2));
    expect(screen.queryByText(notice)).not.toBeInTheDocument();
    // 바로 체결되는 지정가를 한 번 넣으면 그 판에서는 다시 보이지 않는다
    await user.clear(priceInput());
    await user.type(priceInput(), String(current * 2));
    await user.click(orderButton());
    expect(holding().quantity).toBeGreaterThan(0);
    await user.type(sizeInput(), String(20_000 / current));
    expect(screen.queryByText(notice)).not.toBeInTheDocument();
  });

  it('호가 모드: 호가 단위에 맞지 않는 지정가 (D-98 ④)', async () => {
    const user = await renderPanel('1');
    await user.click(screen.getByRole('button', { name: '지정가' }));
    const current = Number((priceInput() as HTMLInputElement).value.replace(/,/g, ''));
    await user.clear(priceInput());
    await user.type(priceInput(), String(current * 0.9 + 0.00001));
    await user.type(sizeInput(), '1');
    expect(screen.getByText(/^호가 단위\(.+원\)에 맞춰 주세요\.$/)).toBeInTheDocument();
  });
});
