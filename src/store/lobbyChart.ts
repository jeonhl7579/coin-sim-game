import {
  lobbyChartStyle,
  lobbyFrame,
  makeLobbyCandles,
  type LobbyCandle,
  type LobbyChartStyle,
  type LobbyFrame,
} from '@/game/lobbyChart';

// S-02 배경 캔들 (D-134). 판과 상관없는 꾸밈이라 gameStore가 아니라 이 파일에 둔다.
// 캔들은 처음 그릴 때 한 번 만들어 둔다

let candles: LobbyCandle[] | null = null;

/** 흐른 시간(ms)에 보일 캔들 */
export function lobbyChartFrame(elapsedMs: number): LobbyFrame {
  candles ??= makeLobbyCandles();
  return lobbyFrame(candles, elapsedMs);
}

/** 그리기 설정 (진하기, 띠 위치 등, PT-32) */
export const LOBBY_CHART_STYLE: LobbyChartStyle = lobbyChartStyle();
