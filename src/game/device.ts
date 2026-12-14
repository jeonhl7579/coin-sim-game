// 기기 판정 (S-01). 측정값은 store가 브라우저에서 읽어 넘긴다 (game은 DOM을 쓰지 않는다).

import { MOBILE } from '@/config/screen';

/** 모바일 판정 (D-98 ⑦): 터치가 주 입력이고 화면의 짧은 변이 기준보다 작다 */
export function isMobileDevice(device: {
  coarsePointer: boolean;
  screenWidth: number;
  screenHeight: number;
}): boolean {
  const shortSide = Math.min(device.screenWidth, device.screenHeight);
  return device.coarsePointer && shortSide < MOBILE.maxShortSide;
}
