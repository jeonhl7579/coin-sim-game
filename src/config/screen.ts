// 화면 설정값 (game이 import해 store에 넘긴다). [임시값]은 근거를 주석으로 단다.

/**
 * 모바일 판정 (S-01, D-98 ⑦): 주 입력이 터치((pointer: coarse))이고 화면의 짧은 변이 이 값(CSS px)보다 작으면 모바일.
 * 좁은 데스크톱 창은 모바일이 아니다(S-04 가로 스크롤) [임시값]
 */
export const MOBILE = {
  maxShortSide: 1024,
} as const;

/**
 * 게임 시각 표시 (S-04 상단바·차트 시간축, D-103): 본게임은 D+1 09:00에 시작하고 캔들 하나가 1시간이다.
 * 과거 구간은 D-1, D-2…로 거꾸로 센다(0일 없음). 시작 시각은 화면 시안을 따랐다
 */
export const GAME_CLOCK = {
  startHour: 9,
} as const;

/**
 * 기록 목록 (S-06): 판별 수익률 막대에 보이는 최근 판 수 [임시값] (SCREENS S-06 "최근 20판", PLAYTEST 항목 없음)
 */
export const RECORDS_VIEW = {
  recentBars: 20,
} as const;
