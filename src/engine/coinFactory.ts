// 가상 코인 10개 생성 (F-09, FR-08).
// 난수 흐름: 'coins'(구성·폭락형·순서·분위수 위치·시작 가격), 'names'(이름·티커·소개).
// 이름을 다시 뽑아도 가격에 쓰는 숫자는 바뀌지 않는다.

import { COIN_COMPOSITION, CRASH_COIN, START_PRICE_RANGE } from '@/config/coins';
import { makeName, makeTicker, pickIntro } from './coinNames';
import { quantileAt } from './quantile';
import { createRealNameCheck, normalizeName } from './realNames';
import type { Rng } from './rng';
import { createRng, deriveSeed, pickWeighted, randInt } from './rng';
import type { Archetype, RegimeState, StatsFile } from './statsSchema';
import type { CoinArchetype, CoinSpec } from './types';

const ARCHETYPE_ORDER: readonly Archetype[] = ['leader', 'large', 'mid', 'small'];
const STATES: readonly RegimeState[] = ['bull', 'bear', 'sideways'];
const MAX_NAME_ATTEMPTS = 100;

interface Slot {
  displayArchetype: Archetype;
  archetype: CoinArchetype;
}

/** 고정 비율 자리를 만들고, 확률에 따라 소형·밈 또는 중형 한 자리를 폭락형으로 바꾼 뒤 순서를 섞는다 */
function makeSlots(rng: Rng): Slot[] {
  const slots: Slot[] = ARCHETYPE_ORDER.flatMap((a) =>
    Array.from({ length: COIN_COMPOSITION[a] }, () => ({ displayArchetype: a, archetype: a })),
  );
  if (rng.next() < CRASH_COIN.probability) {
    const { small, mid } = CRASH_COIN.slotWeights;
    const target = pickWeighted(rng, ['small', 'mid'] as const, [small, mid]);
    const candidates = slots.filter((s) => s.archetype === target);
    candidates[randInt(rng, candidates.length)]!.archetype = 'crash';
  }
  // Fisher-Yates: 화면 순서는 전부 무작위 (개수는 그대로)
  for (let i = slots.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    [slots[i], slots[j]] = [slots[j]!, slots[i]!];
  }
  return slots;
}

function logUniform(u: number, min: number, max: number): number {
  return Math.exp(Math.log(min) + u * (Math.log(max) - Math.log(min)));
}

/** 시드로 코인 10개를 만든다. 같은 시드와 통계면 같은 코인이 나온다 */
export function createCoins(stats: StatsFile, seed: number): CoinSpec[] {
  const rng = createRng(deriveSeed(seed, 'coins'));
  const nameRng = createRng(deriveSeed(seed, 'names'));
  const isRealName = createRealNameCheck(stats.realNames);
  const usedNames = new Set<string>();
  const usedTickers = new Set<string>();

  return makeSlots(rng).map((slot, id) => {
    const group = stats.archetypes[slot.displayArchetype];
    const beta = quantileAt(group.beta, rng.next());
    const volatility = {} as CoinSpec['volatility'];
    for (const state of STATES) {
      volatility[state] = quantileAt(group.volatility[state], rng.next());
    }
    const crashVolatility =
      slot.archetype === 'crash' ? quantileAt(stats.archetypes.crash.volatility, rng.next()) : null;
    const range = START_PRICE_RANGE[slot.displayArchetype];
    const startPrice = logUniform(rng.next(), range.min, range.max);

    const { name, ticker } = pickName(nameRng, isRealName, usedNames, usedTickers);
    const intro = pickIntro(nameRng, slot.displayArchetype);

    return { id, name, ticker, intro, ...slot, beta, volatility, crashVolatility, startPrice };
  });
}

/** 실제 이름·티커, 같은 판의 다른 코인과 겹치지 않는 이름을 뽑는다 */
function pickName(
  rng: Rng,
  isRealName: (text: string) => boolean,
  usedNames: Set<string>,
  usedTickers: Set<string>,
): { name: string; ticker: string } {
  for (let attempt = 0; attempt < MAX_NAME_ATTEMPTS; attempt++) {
    const name = makeName(rng);
    const ticker = makeTicker(name);
    const nameKey = normalizeName(name);
    const tickerKey = normalizeName(ticker);
    if (usedNames.has(nameKey) || usedTickers.has(tickerKey)) continue;
    if (isRealName(name) || isRealName(ticker)) continue;
    usedNames.add(nameKey);
    usedTickers.add(tickerKey);
    return { name, ticker };
  }
  throw new Error(`코인 이름을 ${MAX_NAME_ATTEMPTS}번 안에 만들지 못했다`);
}
