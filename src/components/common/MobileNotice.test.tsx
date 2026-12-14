import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MobileNotice } from './MobileNotice';

function mockClipboard(writeText: () => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('S-01 모바일 안내', () => {
  it('[주소 복사]가 되면 "주소를 복사했어요"', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(() => Promise.resolve());
    mockClipboard(writeText);
    render(<MobileNotice />);
    expect(screen.getByRole('textbox', { name: '게임 주소' })).toHaveValue(window.location.origin);
    await user.click(screen.getByRole('button', { name: '주소 복사' }));
    expect(writeText).toHaveBeenCalledWith(window.location.origin);
    expect(screen.getByRole('status')).toHaveTextContent('주소를 복사했어요');
  });

  it('복사하지 못하면 주소 칸을 선택해 두고 직접 복사하도록 안내', async () => {
    const user = userEvent.setup();
    mockClipboard(() => Promise.reject(new Error('권한 없음')));
    render(<MobileNotice />);
    await user.click(screen.getByRole('button', { name: '주소 복사' }));
    expect(screen.getByRole('alert')).toHaveTextContent('주소를 길게 눌러 직접 복사해 주세요');
    expect(screen.getByRole('textbox', { name: '게임 주소' })).toHaveFocus();
  });
});
