import type { ReactNode } from 'react';
import type { ResultView } from '@/store/resultView';
import styles from './ResultCards.module.css';

// S-05 그래프 아래 카드 3개 (디자인 시스템 ResultCard): 최대 낙폭, 끝까지 들고 있었다면, 매매.
// 연출 중에는 빈 자리("· · ·")로 있다가 ②~④ 차례로 나타난다. 방금 나타난 카드는 테두리를 진하게

interface Props {
  cards: ResultView['cards'];
  /** 연출 단계 (1~3이면 그 카드까지 보임, 5는 모두) */
  stage: number;
  /** 지난 기록은 연출이 없어 "방금 나타남" 강조도 없다 */
  past: boolean;
}

function Card({
  index,
  stage,
  past,
  children,
}: {
  index: number;
  stage: number;
  past: boolean;
  children: ReactNode;
}) {
  const on = stage >= index;
  const latest = on && stage === index && !past;
  return (
    <div className={`cs-rcard${on ? ' is-on' : ''}${latest ? ' is-latest' : ''}`}>
      <span className="cs-rcard__wait body" aria-hidden="true">
        · · ·
      </span>
      <div className="cs-rcard__face" aria-hidden={!on}>
        {children}
      </div>
    </div>
  );
}

export function ResultCards({ cards, stage, past }: Props) {
  const { drawdown, hold, trades } = cards;
  return (
    <div className={styles.cards}>
      <Card index={1} stage={stage} past={past}>
        <span className="label cs-sub">최대 낙폭</span>
        <span className={`cs-delta cs-delta--${drawdown.delta.direction} num-lg`}>
          {drawdown.delta.text}
        </span>
        {drawdown.when && <span className="label num cs-sub">{drawdown.when}</span>}
      </Card>
      <Card index={2} stage={stage} past={past}>
        <span className="label cs-sub">끝까지 들고 있었다면</span>
        {hold ? (
          <>
            <span className={`cs-delta cs-delta--${hold.delta.direction} num-lg`}>
              {hold.delta.text}
            </span>
            <span className={`label ${styles.note}`}>{hold.note}</span>
            <span className="label num cs-sub">{hold.basis}</span>
          </>
        ) : (
          <span className="num-lg">—</span>
        )}
      </Card>
      <Card index={3} stage={stage} past={past}>
        <span className="label cs-sub">매매</span>
        <span className="num-lg">{trades.total}</span>
        <span className="label num cs-sub">{trades.detail}</span>
        {(trades.best || trades.worst) && (
          <span className="label num cs-sub">
            {trades.best && (
              <>
                최고 {trades.best.ticker}{' '}
                <span className="cs-delta cs-delta--up">{trades.best.text}</span>
              </>
            )}
            {trades.best && trades.worst && ' · '}
            {trades.worst && (
              <>
                최저 {trades.worst.ticker}{' '}
                <span className="cs-delta cs-delta--down">{trades.worst.text}</span>
              </>
            )}
          </span>
        )}
      </Card>
    </div>
  );
}
