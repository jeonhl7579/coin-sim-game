// S-02 배경 캔들 (D-134). 화면을 꾸미는 가짜 시세라 통계·판의 세계와 상관없다.
// 캔들을 미리 만들어 되풀이한다(첫 캔들의 시가 = 마지막 캔들의 종가라 이음매가 없다). 그리기는 컴포넌트가 한다.

import { LOBBY_CHART } from '@/config/screen';
import { createRng, randNormal } from '@/engine/rng';

/** 캔들 하나. 값은 띠 안 위치 (0 = 띠 아래 끝, 1 = 위 끝) */
export interface LobbyCandle {
  open: number;
  high: number;
  low: number;
  close: number;
}

/** 지금 보일 캔들 (왼쪽부터 visible + 1개)과 한 칸 중 왼쪽으로 흘러간 몫 (0 이상 1 미만) */
export interface LobbyFrame {
  candles: LobbyCandle[];
  shift: number;
}

/** 그리기 설정 (config의 PT-32 값) */
export interface LobbyChartStyle {
  visible: number;
  opacity: number;
  band: { top: number; bottom: number };
  bodyRatio: number;
  edgeFade: number;
}

/** 가운데로 돌아가는 걸음으로 캔들을 만든다. 꼬리까지 띠 안(위아래 여유 margin)에 들어간다 */
export function makeLobbyCandles(
  seed: number = LOBBY_CHART.seed,
  count: number = LOBBY_CHART.count,
): LobbyCandle[] {
  const { reversion, step, wick, margin } = LOBBY_CHART.walk;
  const lowest = margin + wick;
  const highest = 1 - margin - wick;
  const rng = createRng(seed);
  const candles: LobbyCandle[] = [];
  let price = 0.5;
  for (let i = 0; i < count; i++) {
    const open = price;
    price = Math.min(
      highest,
      Math.max(lowest, price + (0.5 - price) * reversion + randNormal(rng) * step),
    );
    const close = price;
    candles.push({
      open,
      close,
      high: Math.max(open, close) + rng.next() * wick,
      low: Math.min(open, close) - rng.next() * wick,
    });
  }
  const first = candles[0];
  const last = candles[count - 1];
  if (first && last) {
    candles[0] = {
      ...first,
      open: last.close,
      high: Math.max(first.high, last.close),
      low: Math.min(first.low, last.close),
    };
  }
  return candles;
}

/** 흐른 시간(ms)에 보일 캔들. 캔들 하나가 candleMs마다 한 칸씩 왼쪽으로 가고, 끝나면 처음부터 되풀이한다 */
export function lobbyFrame(candles: readonly LobbyCandle[], elapsedMs: number): LobbyFrame {
  const position = elapsedMs / LOBBY_CHART.candleMs;
  const shift = position % 1;
  const first = (position - shift) % candles.length;
  return {
    candles: Array.from(
      { length: LOBBY_CHART.visible + 1 },
      (_, i) => candles[(first + i) % candles.length]!,
    ),
    shift,
  };
}

export function lobbyChartStyle(): LobbyChartStyle {
  const { visible, opacity, band, bodyRatio, edgeFade } = LOBBY_CHART;
  return { visible, opacity, band, bodyRatio, edgeFade };
}
