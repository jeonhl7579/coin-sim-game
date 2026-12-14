import { describe, expect, it } from 'vitest';
import { isMobileDevice } from './device';

describe('모바일 판정 (S-01, D-98 ⑦)', () => {
  it('터치가 주 입력이고 짧은 변 < 1024px이면 모바일', () => {
    expect(isMobileDevice({ coarsePointer: true, screenWidth: 390, screenHeight: 844 })).toBe(true);
    // 가로로 돌려도 짧은 변으로 본다
    expect(isMobileDevice({ coarsePointer: true, screenWidth: 844, screenHeight: 390 })).toBe(true);
    // iPad (짧은 변 820)
    expect(isMobileDevice({ coarsePointer: true, screenWidth: 820, screenHeight: 1180 })).toBe(
      true,
    );
  });

  it('짧은 변이 1024px 이상이거나 마우스가 주 입력이면 모바일이 아니다', () => {
    expect(isMobileDevice({ coarsePointer: true, screenWidth: 1024, screenHeight: 1366 })).toBe(
      false,
    );
    // 좁은 데스크톱 창 (마우스)
    expect(isMobileDevice({ coarsePointer: false, screenWidth: 390, screenHeight: 844 })).toBe(
      false,
    );
  });
});
