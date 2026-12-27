import { describe, expect, it } from 'vitest';
import { LOBBY_CHART } from '@/config/screen';
import { lobbyFrame, makeLobbyCandles } from './lobbyChart';

describe('S-02 배경 캔들 (D-134)', () => {
  it('같은 시드면 같은 캔들', () => {
    expect(makeLobbyCandles(7, 50)).toEqual(makeLobbyCandles(7, 50));
    expect(makeLobbyCandles(7, 50)).not.toEqual(makeLobbyCandles(8, 50));
  });

  it('고가 ≥ 시가·종가 ≥ 저가이고 꼬리까지 띠 안(위아래 여유 안)에 있다', () => {
    const { margin } = LOBBY_CHART.walk;
    for (const c of makeLobbyCandles()) {
      expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close));
      expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close));
      expect(c.low).toBeGreaterThanOrEqual(margin);
      expect(c.high).toBeLessThanOrEqual(1 - margin);
    }
  });

  it('되풀이할 때 이음매가 없다: 첫 시가 = 마지막 종가, 그 밖에는 시가 = 앞 캔들 종가', () => {
    const candles = makeLobbyCandles();
    candles.forEach((c, i) => {
      const prev = candles[(i - 1 + candles.length) % candles.length]!;
      expect(c.open).toBe(prev.close);
    });
  });

  it('보일 캔들: candleMs마다 한 칸씩 흐르고 끝나면 처음부터', () => {
    const candles = makeLobbyCandles(7, 50);
    const { candleMs, visible } = LOBBY_CHART;
    const start = lobbyFrame(candles, 0);
    expect(start.shift).toBe(0);
    expect(start.candles).toHaveLength(visible + 1);
    expect(start.candles[0]).toBe(candles[0]);

    const half = lobbyFrame(candles, candleMs * 1.5);
    expect(half.shift).toBeCloseTo(0.5);
    expect(half.candles[0]).toBe(candles[1]);

    const wrapped = lobbyFrame(candles, candleMs * 49);
    expect(wrapped.candles[0]).toBe(candles[49]);
    expect(wrapped.candles[1]).toBe(candles[0]);
    expect(lobbyFrame(candles, candleMs * 50).candles[0]).toBe(candles[0]);
  });
});
