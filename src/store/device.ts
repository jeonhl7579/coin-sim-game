import { isMobileDevice } from '@/game/device';

// 기기 판정 훅 (S-01). 상태가 없어 gameStore가 아니라 이 파일에 둔다.
// 판정 기준은 game·config에 있고, 이 훅은 브라우저에서 측정값만 읽는다.

/** 모바일이면 true (D-98 ⑦). 화면 크기는 창 크기가 아니라 기기 화면(screen)으로 본다 */
export function useIsMobile(): boolean {
  const coarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return isMobileDevice({
    coarsePointer,
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
  });
}
