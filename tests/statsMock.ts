import { vi } from 'vitest';
import { loadGameStats } from '@/game/session';

/**
 * setup.ts가 고정 통계로 mock한 통계 불러오기. 실패를 시험할 때 쓴다
 * (pages·components 테스트는 계층 규칙상 game을 직접 import할 수 없어 여기서 받는다)
 */
export const loadGameStatsMock = vi.mocked(loadGameStats);
