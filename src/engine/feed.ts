// 시세 공급 (F-14, NFR-09). game은 가격을 이 인터페이스로만 읽는다.
// 틱 = 본게임의 세부 단계 하나 (0부터, CANDLES.game × SUBSTEPS개). game이 경과 시간으로 틱 번호를 정하고 꺼내 쓴다.
// 지금은 미리 만든 세계에서 꺼낸다. 서버 방식으로 바꿀 때는 받은 틱을 쌓아 두고 같은 인터페이스로 내준다.
// 인터페이스를 넓히지 않는다 (CLAUDE.md).

import { CANDLES, SUBSTEPS } from '@/config/world';
import type { Candle, GameWorld } from './types';

export interface Feed {
  /** 본게임 틱 수 */
  readonly tickCount: number;
  /** 과거 구간 캔들 (차트를 처음 그릴 때) */
  history(coinId: number): readonly Candle[];
  /** 그 틱의 세부 단계 가격 */
  price(coinId: number, tick: number): number;
  /** 그 틱까지 진행된 캔들. 틱이 캔들의 마지막 세부 단계면 완성된 캔들과 같다 */
  candle(coinId: number, tick: number): Candle;
}

/** 틱 → 캔들 칸 번호 t와 세부 단계(1부터) */
export function tickPosition(tick: number): { candle: number; substep: number } {
  if (!Number.isInteger(tick) || tick < 0 || tick >= CANDLES.game * SUBSTEPS) {
    throw new RangeError(`feed: 틱은 0~${CANDLES.game * SUBSTEPS - 1}의 정수여야 한다 (${tick})`);
  }
  return {
    candle: CANDLES.history + Math.floor(tick / SUBSTEPS),
    substep: (tick % SUBSTEPS) + 1,
  };
}

/**
 * 진행 중인 캔들: 시가는 그대로, 고가·저가·종가는 substep까지의 세부 단계로,
 * 거래량은 (substep ÷ SUBSTEPS)만큼만 보인다
 */
export function partialCandle(full: Candle, substep: number): Candle {
  const substeps = full.substeps.slice(0, substep);
  return {
    open: full.open,
    high: Math.max(full.open, ...substeps),
    low: Math.min(full.open, ...substeps),
    close: substeps[substep - 1]!,
    volume: full.volume * (substep / SUBSTEPS),
    substeps,
  };
}

export function createFeed(world: GameWorld): Feed {
  const candlesOf = (coinId: number): Candle[] => {
    const candles = world.candles[coinId];
    if (!candles) throw new RangeError(`feed: 없는 코인 ${coinId}`);
    return candles;
  };
  const histories = world.candles.map((c) => c.slice(0, CANDLES.history));
  return {
    tickCount: CANDLES.game * SUBSTEPS,
    history(coinId) {
      candlesOf(coinId);
      return histories[coinId]!;
    },
    price(coinId, tick) {
      const { candle, substep } = tickPosition(tick);
      return candlesOf(coinId)[candle]!.substeps[substep - 1]!;
    },
    candle(coinId, tick) {
      const { candle, substep } = tickPosition(tick);
      return partialCandle(candlesOf(coinId)[candle]!, substep);
    },
  };
}
