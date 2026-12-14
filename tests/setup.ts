// ui 프로젝트(jsdom) 공용 설정
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import type { StatsFile } from '@/engine/statsSchema';
import type * as Session from '@/game/session';
import { resetGameStore } from '@/store/gameStore';

// 테스트는 실제 통계가 아니라 고정 통계를 쓴다 (CLAUDE.md "테스트").
// store를 위에서 먼저 불러오므로 테스트 파일이 아니라 여기서 mock해야 store에 적용된다.
// 실패를 시험하려면 테스트에서 tests/statsMock.ts의 loadGameStatsMock.mockRejectedValueOnce(…)
vi.mock('@/game/session', async (importOriginal) => ({
  ...(await importOriginal<typeof Session>()),
  loadGameStats: vi.fn(() => Promise.resolve(fixture as StatsFile)),
}));

afterEach(() => {
  cleanup();
  resetGameStore(); // D-29
});
