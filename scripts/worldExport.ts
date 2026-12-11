// 현실감 검증 리포트용 가상 시세 내보내기 (개발용, 게임에 들어가지 않음).
// 고정 시드 목록으로 세계를 만들어 캔들(OHLCV)과 시장 상태·시장 수익률을 분석 도구가 읽기 쉬운 형식으로 바꾼다.
// 엔진은 바꾸지 않는다. 상태와 시장 수익률은 세계를 만든 시드(attempt 반영)로 수익률 뼈대를 다시 만들어 얻는다.

import { CANDLES } from '@/config/world';
import { createReturns } from '@/engine/correlation';
import type { RegimeState, StatsFile } from '@/engine/statsSchema';
import type { CoinSpec, CrashPlan, GameEvent, GameWorld } from '@/engine/types';
import { attemptSeed, generateWorld } from '@/engine/world';

/** 내보내기 형식 버전. 아래 구조를 바꾸면 올린다 */
export const EXPORT_FORMAT = 1;

/** 캔들 필드 순서 (ohlcv 파일의 두 번째 축) */
export const FIELDS = ['open', 'high', 'low', 'close', 'volume'] as const;

/** 상태 문자열의 글자 (캔들 하나에 한 글자) */
export const STATE_CODES = {
  bull: 'U',
  bear: 'D',
  sideways: 'S',
} as const satisfies Record<RegimeState, string>;

const LENGTH = CANDLES.history + CANDLES.game;

/** 세계 하나의 요약 (이름·티커·소개와 일시정지 가격은 뺌) */
export interface WorldSummary {
  seed: number;
  attempt: number;
  /** 판의 시장 분위기 배율 (config MARKET_MOOD) */
  mood: number;
  /** 캔들별 시장 상태, STATE_CODES 글자 LENGTH개 */
  states: string;
  coins: Omit<CoinSpec, 'name' | 'ticker' | 'intro'>[];
  events: GameEvent[];
  crash: CrashPlan | null;
}

export interface ExportedWorld {
  summary: WorldSummary;
  /** [코인][필드][칸] 순서로 편 값. 길이 = 코인 수 × FIELDS.length × LENGTH */
  ohlcv: Float64Array;
  /** 캔들별 시장 수익률 (엔진의 수익률 뼈대), 길이 LENGTH */
  market: Float64Array;
}

/** 시드 하나로 세계를 만들어 내보낼 값으로 바꾼다 (호가 모드 'none') */
export function exportWorld(stats: StatsFile, seed: number): ExportedWorld {
  const world: GameWorld = generateWorld(stats, seed, 'none');
  const paths = createReturns(stats, world.coins, attemptSeed(seed, world.attempt));
  // 세계와 같은 시드로 만든 뼈대인지 확인 (폭락 계획은 뼈대에서 정해진다)
  if (JSON.stringify(paths.crash) !== JSON.stringify(world.crash)) {
    throw new Error(`exportWorld: 시드 ${seed}의 수익률 뼈대가 세계와 맞지 않는다`);
  }

  const ohlcv = new Float64Array(world.coins.length * FIELDS.length * LENGTH);
  world.candles.forEach((candles, coinId) => {
    if (candles.length !== LENGTH) {
      throw new Error(`exportWorld: 코인 ${coinId}의 캔들 수가 ${candles.length}개다`);
    }
    FIELDS.forEach((field, f) => {
      const base = (coinId * FIELDS.length + f) * LENGTH;
      candles.forEach((c, t) => {
        ohlcv[base + t] = c[field];
      });
    });
  });

  return {
    summary: {
      seed,
      attempt: world.attempt,
      mood: paths.mood,
      states: paths.states.map((s) => STATE_CODES[s]).join(''),
      coins: world.coins.map(
        ({ id, displayArchetype, archetype, beta, volatility, crashVolatility, startPrice }) => ({
          id,
          displayArchetype,
          archetype,
          beta,
          volatility,
          crashVolatility,
          startPrice,
        }),
      ),
      events: world.events.map((event): GameEvent => {
        const { pausePrices, ...rest } = event;
        void pausePrices; // 일시정지 가격은 캔들에서 다시 구할 수 있어 뺀다
        return rest;
      }),
      crash: world.crash,
    },
    ohlcv,
    market: Float64Array.from(paths.market),
  };
}

/** float64 배열을 리틀 엔디안 바이트로 (기기와 관계없이 같은 바이트 순서) */
export function toLittleEndian(values: Float64Array): Uint8Array {
  const bytes = new Uint8Array(values.length * 8);
  const view = new DataView(bytes.buffer);
  values.forEach((v, i) => view.setFloat64(i * 8, v, true));
  return bytes;
}

/** 내보낸 파일들의 설명서 (worlds.json). 분석 쪽은 이것만 보고 바이너리를 읽는다 */
export function manifestOf(stats: StatsFile, coinCount: number, worlds: WorldSummary[]) {
  const n = worlds.length;
  return {
    format: EXPORT_FORMAT,
    schemaVersion: stats.schemaVersion,
    statsDataFrom: stats.meta.dataFrom,
    statsDataUntil: stats.meta.dataUntil,
    priceTick: 'none',
    history: CANDLES.history,
    game: CANDLES.game,
    coins: coinCount,
    fields: FIELDS,
    stateCodes: STATE_CODES,
    files: {
      ohlcv: { name: 'ohlcv.f64', dtype: '<f8', shape: [n, coinCount, FIELDS.length, LENGTH] },
      market: { name: 'market.f64', dtype: '<f8', shape: [n, LENGTH] },
    },
    worlds,
  };
}
