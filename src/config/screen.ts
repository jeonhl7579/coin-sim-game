// 화면 설정값 (game이 import해 store에 넘긴다). [임시값]은 근거를 주석으로 단다.

/**
 * 모바일 판정 (S-01, D-98 ⑦): 주 입력이 터치((pointer: coarse))이고 화면의 짧은 변이 이 값(CSS px)보다 작으면 모바일.
 * 좁은 데스크톱 창은 모바일이 아니다(S-04 가로 스크롤) [임시값]
 */
export const MOBILE = {
  maxShortSide: 1024,
} as const;
