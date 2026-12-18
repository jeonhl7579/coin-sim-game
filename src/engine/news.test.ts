import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import fixture from '@tests/fixtures/stats.small.json';
import { COIN_EVENT_TYPES, MARKET_EVENT_TYPES } from '@/config/events';
import { createCoins } from './coinFactory';
import { createEvents } from './events';
import { createNews, followUpKind } from './news';
import {
  COIN_EVENT_NEWS,
  FOLLOW_UP_NEWS,
  MARKET_EVENT_NEWS,
  MENTION_MAX_NAMES,
  formatTargets,
} from './newsTemplates';
import type { NewsCoin } from './newsTemplates';
import type { StatsFile } from './statsSchema';
import type { GameEvent, PropagationTarget } from './types';
import { generateWorld } from './world';

const stats: StatsFile = fixture;
const coins = createCoins(stats, 1);
const [a, b, c] = [coins[0]!, coins[1]!, coins[2]!];

function event(over: Partial<GameEvent>): GameEvent {
  return {
    id: 0,
    candle: 150,
    substep: 4,
    scope: 'coin',
    type: 'hack',
    direction: 'down',
    sourceCoinId: a.id,
    shock: -0.1,
    marketShocks: null,
    propagation: null,
    ...over,
  };
}

function target(over: Partial<PropagationTarget>): PropagationTarget {
  return {
    coinId: b.id,
    result: 'same',
    shock: -0.05,
    candle: 150,
    substep: 5,
    dropped: false,
    ...over,
  };
}

describe('followUpKind', () => {
  it.each([
    ['none', 'down', 'none'],
    ['none', 'up', 'none'],
    ['same', 'down', 'sameDown'],
    ['same', 'up', 'sameUp'],
    ['opposite', 'down', 'oppositeUp'],
    ['opposite', 'up', 'oppositeDown'],
  ] as const)('결과 %s, 처음 발생 %s → %s', (result, direction, kind) => {
    expect(followUpKind(result, direction)).toBe(kind);
  });
});

describe('createNews: 이벤트 기사', () => {
  it.each([...COIN_EVENT_TYPES.down, ...COIN_EVENT_TYPES.up])(
    '개별 이벤트 %s: 종류의 문구, 칩은 처음 발생 코인, 이벤트 시각',
    (type) => {
      const direction = (COIN_EVENT_TYPES.up as readonly string[]).includes(type) ? 'up' : 'down';
      const [item] = createNews([event({ type, direction })], coins);
      expect(item).toEqual({
        id: 0,
        eventId: 0,
        kind: 'event',
        coinId: a.id,
        candle: 150,
        substep: 4,
        title: COIN_EVENT_NEWS[type].title(a),
        body: COIN_EVENT_NEWS[type].body(a),
      });
      expect(item!.title).toContain(a.name);
      expect(item!.body).toContain(`${a.name}(${a.ticker})`);
    },
  );

  it.each([...MARKET_EVENT_TYPES.down, ...MARKET_EVENT_TYPES.up])(
    '시장 이벤트 %s: 칩 없음(coinId null), 종류의 문구',
    (type) => {
      const direction = (MARKET_EVENT_TYPES.up as readonly string[]).includes(type) ? 'up' : 'down';
      const news = createNews(
        [event({ scope: 'market', type, direction, sourceCoinId: null, marketShocks: [] })],
        coins,
      );
      expect(news).toHaveLength(1);
      expect(news[0]).toMatchObject({
        kind: 'event',
        coinId: null,
        title: MARKET_EVENT_NEWS[type].title,
        body: MARKET_EVENT_NEWS[type].body,
      });
    },
  );

  it('전파되지 않으면 본문에 전파 언급이 없다', () => {
    const [item] = createNews([event({})], coins);
    expect(item!.body).toBe(COIN_EVENT_NEWS.hack.body(a));
  });

  it('전파되면 본문 끝에 대상 전부(영향 없음·버려짐 포함)를 방향별 문장으로 언급한다', () => {
    const targets = [
      target({ coinId: b.id, result: 'none', shock: 0 }),
      target({ coinId: c.id, result: 'opposite', dropped: true }),
    ];
    const down = createNews(
      [event({ propagation: { delay: 0, strength: 0.5, targets } })],
      coins,
    )[0]!;
    expect(down.body).toBe(
      `${COIN_EVENT_NEWS.hack.body(a)} 함께 거래되는 ${b.name}(${b.ticker})·${c.name}(${c.ticker})까지 불안이 번질 수 있다는 우려도 나온다.`,
    );
    const up = createNews(
      [
        event({
          type: 'listing',
          direction: 'up',
          propagation: { delay: 0, strength: 0.5, targets },
        }),
      ],
      coins,
    )[0]!;
    expect(up.body).toBe(
      `${COIN_EVENT_NEWS.listing.body(a)} ${b.name}(${b.ticker})·${c.name}(${c.ticker})에도 관심이 옮겨 갈 수 있다는 전망이 나온다.`,
    );
  });
});

describe('formatTargets', () => {
  const named = (cs: readonly NewsCoin[]) => cs.map((x) => `${x.name}(${x.ticker})`).join('·');

  it.each([1, 2, MENTION_MAX_NAMES])('%i개면 전부 적는다', (n) => {
    const cs = coins.slice(0, n);
    expect(formatTargets(cs)).toBe(named(cs));
  });

  it.each([MENTION_MAX_NAMES + 1, 9])('%i개면 앞 3개 + "등 N개 코인"', (n) => {
    const cs = coins.slice(0, n);
    expect(formatTargets(cs)).toBe(`${named(cs.slice(0, MENTION_MAX_NAMES))} 등 ${n}개 코인`);
  });
});

describe('createNews: 후속 기사', () => {
  it('전파 대상마다 도착 시각에 제목만, 버려진 도착은 만들지 않는다', () => {
    const news = createNews(
      [
        event({
          propagation: {
            delay: 2,
            strength: 0.5,
            targets: [
              target({ coinId: b.id, result: 'opposite', candle: 152, substep: 7 }),
              target({ coinId: c.id, result: 'none', candle: 152, substep: 3, dropped: true }),
            ],
          },
        }),
      ],
      coins,
    );
    expect(news).toHaveLength(2);
    expect(news[1]).toEqual({
      id: 1,
      eventId: 0,
      kind: 'followUp',
      coinId: b.id,
      candle: 152,
      substep: 7,
      title: FOLLOW_UP_NEWS.oppositeUp(b.ticker, a.ticker),
      body: null,
    });
  });

  it('보이는 시각 순서로 정렬하고, 같은 시각이면 대상 순서를 지킨다', () => {
    const news = createNews(
      [
        event({
          propagation: {
            delay: 1,
            strength: 0.5,
            targets: [
              target({ coinId: b.id, candle: 151, substep: 8 }),
              target({ coinId: c.id, candle: 151, substep: 2 }),
              target({ coinId: coins[3]!.id, candle: 151, substep: 2 }),
            ],
          },
        }),
        event({ id: 1, candle: 190, substep: 3, type: 'upgrade', direction: 'up' }),
      ],
      coins,
    );
    expect(news.map((n) => [n.id, n.coinId, n.candle, n.substep])).toEqual([
      [0, a.id, 150, 4],
      [1, c.id, 151, 2],
      [2, coins[3]!.id, 151, 2],
      [3, b.id, 151, 8],
      [4, a.id, 190, 3],
    ]);
  });
});

describe('createNews: 생성한 세계', () => {
  it('어떤 시드든 이벤트마다 기사 하나 + 버려지지 않은 전파 대상마다 후속 기사, 시각 순서', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 32 - 1 }), (seed) => {
        const cs = createCoins(stats, seed);
        const { events } = createEvents(stats, cs, seed);
        const news = createNews(events, cs);
        const followUps = events.flatMap((e) =>
          (e.propagation?.targets ?? []).filter((t) => !t.dropped),
        );
        expect(news.filter((n) => n.kind === 'event')).toHaveLength(events.length);
        expect(news.filter((n) => n.kind === 'followUp')).toHaveLength(followUps.length);
        news.forEach((n, i) => {
          expect(n.id).toBe(i);
          if (i > 0) {
            const p = news[i - 1]!;
            expect(p.candle * 100 + p.substep).toBeLessThanOrEqual(n.candle * 100 + n.substep);
          }
          // 채우지 못한 자리나 잘못된 값이 문장에 들어가지 않는다
          expect(`${n.title} ${n.body ?? ''}`).not.toMatch(/undefined|null|NaN|\{|\}/);
        });
      }),
      { numRuns: 200 },
    );
  });

  it('GameWorld.news는 같은 시드면 같다', () => {
    expect(generateWorld(stats, 7).news).toEqual(generateWorld(stats, 7).news);
    expect(generateWorld(stats, 7).news.length).toBeGreaterThan(0);
  });
});
