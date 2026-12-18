// 뉴스 생성 (F-13, F-36). 이벤트 목록과 코인으로 기사 목록을 만든다 (순수 함수).
// - 이벤트마다 기사 하나: 이벤트 시각(캔들, 세부 단계)에 보인다. 전파되는 개별 이벤트는 본문 끝에 전파 언급을 붙인다.
// - 전파 대상마다 후속 기사 하나: 도착 시각에 보인다. 600번째 캔들 뒤 도착(dropped)이면 만들지 않는다.
// 난수: 지금은 종류당 문구가 하나라 쓰지 않는다. 종류당 문구를 늘리면 deriveSeed(seed, 'news') 흐름으로 고른다
// (다른 용도의 난수가 밀리지 않게).

import type { CoinSpec, GameEvent, NewsItem, PropagationTarget } from './types';
import type { FollowUpKind, NewsCoin } from './newsTemplates';
import {
  COIN_EVENT_NEWS,
  FOLLOW_UP_NEWS,
  MARKET_EVENT_NEWS,
  PROPAGATION_MENTION,
  formatTargets,
} from './newsTemplates';
import type { CoinEventType, MarketEventType } from '@/config/events';

function coinOf(coins: readonly CoinSpec[], id: number): NewsCoin {
  const coin = coins[id];
  if (!coin) throw new RangeError(`createNews: 코인 ${id}이 없다`);
  return coin;
}

/** 후속 기사 구분: 같은 방향이면 처음 발생 방향, 반대 방향이면 그 반대 */
export function followUpKind(
  result: PropagationTarget['result'],
  direction: GameEvent['direction'],
): FollowUpKind {
  if (result === 'none') return 'none';
  const moved = result === 'same' ? direction : direction === 'up' ? 'down' : 'up';
  if (result === 'same') return moved === 'up' ? 'sameUp' : 'sameDown';
  return moved === 'up' ? 'oppositeUp' : 'oppositeDown';
}

function eventArticle(
  event: GameEvent,
  coins: readonly CoinSpec[],
): { title: string; body: string } {
  if (event.scope === 'market') return MARKET_EVENT_NEWS[event.type as MarketEventType];
  const source = coinOf(coins, event.sourceCoinId!);
  const template = COIN_EVENT_NEWS[event.type as CoinEventType];
  const body = template.body(source);
  if (!event.propagation) return { title: template.title(source), body };
  const targets = formatTargets(event.propagation.targets.map((t) => coinOf(coins, t.coinId)));
  return {
    title: template.title(source),
    body: `${body} ${PROPAGATION_MENTION[event.direction](targets)}`,
  };
}

/** 기사 목록. 보이는 시각(캔들, 세부 단계) 순서이고, 같은 시각이면 이벤트 기사, 전파 대상 순서 */
export function createNews(events: readonly GameEvent[], coins: readonly CoinSpec[]): NewsItem[] {
  const items: Omit<NewsItem, 'id'>[] = [];
  for (const event of events) {
    items.push({
      eventId: event.id,
      kind: 'event',
      coinId: event.sourceCoinId,
      candle: event.candle,
      substep: event.substep,
      ...eventArticle(event, coins),
    });
    if (!event.propagation || event.sourceCoinId === null) continue;
    const src = coinOf(coins, event.sourceCoinId).ticker;
    for (const target of event.propagation.targets) {
      if (target.dropped) continue;
      items.push({
        eventId: event.id,
        kind: 'followUp',
        coinId: target.coinId,
        candle: target.candle,
        substep: target.substep,
        title: FOLLOW_UP_NEWS[followUpKind(target.result, event.direction)](
          coinOf(coins, target.coinId).ticker,
          src,
        ),
        body: null,
      });
    }
  }
  // 안정 정렬이라 같은 시각에서는 넣은 순서(이벤트 기사 → 전파 대상 순서)가 유지된다
  items.sort((a, b) => a.candle - b.candle || a.substep - b.substep);
  return items.map((item, id) => ({ id, ...item }));
}
