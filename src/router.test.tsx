import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '@/router';

// "연속 판" (7.6 버그, D-119, D-127): 앱의 경로 전체를 한 번만 띄운 채(store·기록을 비우지 않고)
// 화면의 버튼과 링크만으로 판을 여러 번 이어 한다. 판마다 새 판이 열리고, 지난 결과로 되돌아가지 않고, 기록이 쌓이는지 본다.
// 테스트마다 상태를 새로 만들면 지난 판 상태가 남아서 생기는 버그를 놓친다.

/** 동기 act (반환값 thenable은 기다릴 필요가 없다) */
function run(fn: () => void): void {
  void act(fn);
}

const ROUNDS = 3;

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

describe('연속 판', () => {
  it(`메인 → 시작하기 → 판 → 그만두기 → 결과 → 다시 하기를 ${ROUNDS}번, 기록이 쌓인다`, async () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    render(<RouterProvider router={router} />);

    const start = await screen.findByRole('link', { name: '시작하기' });
    run(() => start.click());
    const results: string[] = [];
    for (let round = 1; round <= ROUNDS; round += 1) {
      // 새 판: 로딩을 지나 시작 안내가 뜬다 (지난 결과 화면으로 돌아가면 여기서 실패)
      const intro = await screen.findByRole('dialog', {}, { timeout: 5_000 });
      expect(router.state.location.pathname).toBe('/play');
      run(() => within(intro).getByRole('button', { name: '차트 먼저 보기' }).click());

      // 준비 상태에서 한 코인을 사고 그만둔다
      const amount = screen.getAllByRole('textbox').at(-1)!;
      await userEvent.type(amount, '100000');
      run(() => screen.getByRole('button', { name: / 매수$/ }).click());
      run(() => screen.getByRole('button', { name: '그만두기' }).click());
      const dialog = screen.getByRole('alertdialog', { name: '게임을 그만둘까요?' });
      run(() => within(dialog).getByRole('button', { name: '그만두기' }).click());

      await screen.findByRole('heading', { name: '결과' });
      const path = router.state.location.pathname;
      expect(path).toMatch(/^\/result\//);
      expect(results).not.toContain(path);
      results.push(path);

      if (round < ROUNDS) run(() => screen.getByRole('link', { name: '다시 하기' }).click());
    }

    run(() => screen.getByRole('link', { name: '기록 보기' }).click());
    await screen.findByRole('heading', { name: '기록' });
    expect(screen.getByText(`${ROUNDS}판`)).toBeInTheDocument();
  });
});
