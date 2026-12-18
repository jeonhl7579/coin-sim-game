// 뉴스 기사 문구 [초안] (F-13, SCREENS 4장). 게임 속 기사라 기사체로 쓴다.
// 코인 이름은 영문 음절 조합이라, 이름·티커 바로 뒤에는 받침과 관계없는 말(의, 에서, 도, 까지, 쉼표, 띄어쓰기)만 붙인다.
// 실제 거래소·기관·코인 이름은 넣지 않는다 (일반 명사만).

import type { CoinEventType, MarketEventType } from '@/config/events';

/** 개별 코인 이벤트에 들어가는 코인 정보 */
export interface NewsCoin {
  name: string;
  ticker: string;
}

/** 개별 코인 이벤트 기사. 제목은 피드와 모달에, 본문은 모달에 보인다 */
export const COIN_EVENT_NEWS: Record<
  CoinEventType,
  { title: (c: NewsCoin) => string; body: (c: NewsCoin) => string }
> = {
  hack: {
    title: (c) => `${c.name} 주요 거래소에서 해킹 의혹 제기`,
    body: (c) =>
      `${c.name}(${c.ticker}) 주요 거래소에서 비정상 출금 정황이 포착됐다. 거래소 측은 입출금을 멈추고 확인 중이라고 밝혔다.`,
  },
  tradingHalt: {
    title: (c) => `${c.name} 일부 거래소에서 거래 일시 정지`,
    body: (c) =>
      `${c.name}(${c.ticker}) 네트워크 점검 문제로 일부 거래소의 입출금과 거래가 멈췄다. 재개 시점은 아직 정해지지 않았다.`,
  },
  investigation: {
    title: (c) => `${c.name} 발행사, 당국 조사 착수 보도`,
    body: (c) =>
      `${c.name}(${c.ticker}) 발행사의 공시 내용을 두고 당국이 사실관계를 확인하고 있다는 보도가 나왔다.`,
  },
  partnership: {
    title: (c) => `${c.name}, 대형 기업과 파트너십 체결`,
    body: (c) =>
      `${c.name}(${c.ticker}) 개발팀이 결제 서비스 기업과 기술 제휴를 맺었다고 발표했다.`,
  },
  listing: {
    title: (c) => `${c.name}, 신규 거래소 상장 확정`,
    body: (c) =>
      `${c.name}(${c.ticker}) 신규 상장 소식에 거래 접근성이 넓어질 것이라는 기대가 나온다.`,
  },
  upgrade: {
    title: (c) => `${c.name} 네트워크 업그레이드 완료`,
    body: (c) =>
      `${c.name}(${c.ticker}) 네트워크 업그레이드가 예정대로 끝나 처리 속도가 빨라졌다고 개발팀이 밝혔다.`,
  },
};

/** 시장 전체 이벤트 기사 */
export const MARKET_EVENT_NEWS: Record<MarketEventType, { title: string; body: string }> = {
  regulation: {
    title: '가상자산 거래 규제 강화 발표',
    body: '당국이 가상자산 거래에 대한 새 규제안을 발표했다. 시장 전반의 투자 심리가 위축될 것이라는 우려가 나온다.',
  },
  exchangeBankruptcy: {
    title: '대형 거래소 파산 신청 소식',
    body: '한 대형 해외 거래소가 파산 절차를 신청했다는 소식에 시장 전반에서 매도세가 나오고 있다.',
  },
  institutionalApproval: {
    title: '기관 투자 상품 승인 소식',
    body: '가상자산 기반 기관 투자 상품이 승인됐다는 소식에 시장 전반으로 자금이 들어올 것이라는 기대가 커지고 있다.',
  },
  rateCut: {
    title: '기준금리 인하 발표',
    body: '중앙은행이 기준금리를 내렸다. 위험자산 선호가 살아나며 시장 전반에 매수세가 들어오고 있다.',
  },
};

/** 전파 언급에 이름을 적는 대상 수. 넘으면 앞에서부터 이만큼 적고 "등 N개 코인"을 붙인다 (D-109) */
export const MENTION_MAX_NAMES = 3;

/**
 * 전파 대상 목록 표기 (엔진이 정한 대상 순서).
 * 예: "Hoxa(HXA)·Arkon(ARK)", 4개 이상이면 "Hoxa(HXA)·Arkon(ARK)·Jolt(JLT) 등 6개 코인"
 */
export function formatTargets(targets: readonly NewsCoin[]): string {
  const names = targets
    .slice(0, MENTION_MAX_NAMES)
    .map((c) => `${c.name}(${c.ticker})`)
    .join('·');
  return targets.length > MENTION_MAX_NAMES ? `${names} 등 ${targets.length}개 코인` : names;
}

/**
 * 전파 언급 (전파되는 개별 이벤트의 본문 끝에 붙인다, D-108 ⑤).
 * 처음 발생 방향으로 고르고, 결과(영향 없음·반대 방향)는 드러내지 않는다
 */
export const PROPAGATION_MENTION: Record<'up' | 'down', (targets: string) => string> = {
  down: (t) => `함께 거래되는 ${t}까지 불안이 번질 수 있다는 우려도 나온다.`,
  up: (t) => `${t}에도 관심이 옮겨 갈 수 있다는 전망이 나온다.`,
};

/** 후속 기사의 결과 구분. 같은·반대 방향은 대상 코인이 실제로 움직인 방향으로 나눈다 */
export type FollowUpKind = 'none' | 'sameDown' | 'sameUp' | 'oppositeUp' | 'oppositeDown';

/** 후속 기사 제목 (본문 없음). ticker = 대상 코인, src = 처음 발생 코인의 티커 */
export const FOLLOW_UP_NEWS: Record<FollowUpKind, (ticker: string, src: string) => string> = {
  none: (t, s) => `${t}, ${s} 여파 우려와 달리 영향 제한적`,
  sameDown: (t, s) => `${t} 동반 약세… ${s} 악재 여파`,
  sameUp: (t, s) => `${t} 동반 강세… ${s} 호재 영향`,
  oppositeUp: (t, s) => `${t}, ${s} 악재 속 반사 이익 기대감`,
  oppositeDown: (t, s) => `${t}, ${s} 쪽으로 관심 쏠리며 약세`,
};
