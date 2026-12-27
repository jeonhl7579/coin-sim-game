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

/**
 * S-02 배경 캔들 (D-134). 진하기·속도·위치는 플레이테스트로 확정 (PT-32)
 * - count: 미리 만들어 두고 되풀이하는 캔들 수. 마지막 캔들 다음에 첫 캔들이 이어진다
 * - visible: 화면 너비에 보이는 캔들 수 (PT-32)
 * - candleMs: 캔들 하나가 한 칸 흘러가는 시간 (PT-32)
 * - opacity: 금색 불투명도 (PT-32)
 * - band: 캔들 띠의 위·아래 끝 (화면 높이 비율, 푸터 위에서 끝남). 처음 55~85%에서 캔들 높이 2배로 (D-135) (PT-32)
 * - bodyRatio: 한 칸 너비 중 몸통 너비
 * - edgeFade: 좌우 끝에서 흐려지는 폭 (화면 너비 비율)
 * - walk: 가격 걸음 (띠 안 0~1 위치). reversion 가운데로 돌아가는 세기, step 걸음 크기(정규분포 표준편차),
 *   wick 꼬리 최대 길이, margin 띠 위아래 여유
 * - seed: 흐름 시드. 들어올 때마다 같은 흐름이다
 */
export const LOBBY_CHART = {
  count: 240,
  visible: 34,
  candleMs: 1400,
  opacity: 0.2,
  band: { top: 0.25, bottom: 0.85 },
  bodyRatio: 0.56,
  edgeFade: 0.12,
  walk: { reversion: 0.06, step: 0.07, wick: 0.06, margin: 0.05 },
  seed: 20261227,
} as const;
