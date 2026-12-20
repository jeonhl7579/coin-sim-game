import {
  useCashText,
  useClockPhase,
  useCoins,
  useGameActions,
  useHeldCoins,
  useHoldingRow,
  useNewsRows,
  useOrderRows,
  useTiedCashText,
} from '@/store/gameStore';
import styles from './BottomRow.module.css';

// S-04 아래 줄 (F-18, F-29, F-36): 보유 현황 · 대기 중인 지정가(취소) · 뉴스.
// 뉴스 피드 (NewsItem): 최신이 위, 칩(티커 또는 "시장")·한 줄 제목·게임 시각. 누르면 그 코인을 고른다.
// 시장 기사는 고를 코인이 없어 누를 수 없는 줄로 둔다. 호재·악재를 색으로 칠하지 않는다.

export function HoldingsPanel() {
  const cash = useCashText();
  const tied = useTiedCashText();
  const held = useHeldCoins();
  return (
    <section className={styles.panel} aria-label="보유 현황">
      <div className={styles.head}>
        <h2 className={`heading ${styles.title}`}>보유 현황</h2>
        <span className={`label ${styles.sub}`}>
          현금 <span className={`num ${styles.value}`}>{cash}</span> · 묶인 현금{' '}
          <span className={`num ${styles.value}`}>{tied}</span>
        </span>
      </div>
      {held.length === 0 ? (
        <p className={`body ${styles.sub}`}>아직 보유한 코인이 없어요</p>
      ) : (
        <div className={`cs-table ${styles.holdings}`} role="table" aria-label="보유 코인">
          <div className="cs-table__head label" role="row">
            <span role="columnheader">코인</span>
            <span role="columnheader" className="cs-table__num">
              수량
            </span>
            <span role="columnheader" className="cs-table__num">
              평균가
            </span>
            <span role="columnheader" className="cs-table__num">
              평가금액
            </span>
            <span role="columnheader" className="cs-table__num">
              손익
            </span>
          </div>
          {held.map((coinId) => (
            <HoldingRow key={coinId} coinId={coinId} />
          ))}
        </div>
      )}
    </section>
  );
}

function HoldingRow({ coinId }: { coinId: number }) {
  const ticker = useCoins()[coinId]?.ticker ?? '';
  const row = useHoldingRow(coinId);
  if (!row) return null;
  return (
    <div className="cs-table__row" role="row">
      <span className="body-strong" role="cell">
        {ticker}
      </span>
      <span className="cs-table__num num" role="cell">
        {row.quantity}
      </span>
      <span className="cs-table__num num" role="cell">
        {row.average}
      </span>
      <span className="cs-table__num num" role="cell">
        {row.value}
      </span>
      <span className={`cs-table__num cs-delta cs-delta--${row.pnlDirection} num`} role="cell">
        {row.pnl}
      </span>
    </div>
  );
}

export function PendingOrdersPanel() {
  const rows = useOrderRows();
  const { placeOrder } = useGameActions();
  const phase = useClockPhase();
  // 이벤트 모달 중 취소는 시트 안 직접 주문에서만 (D-108)
  const locked = phase === 'ended' || phase === 'event';
  return (
    <section className={styles.panel} aria-label="대기 중인 지정가">
      <h2 className={`heading ${styles.title}`}>대기 중인 지정가</h2>
      {rows.length === 0 ? (
        <p className={`body ${styles.sub}`}>대기 중인 주문이 없어요</p>
      ) : (
        <ul className={styles.list}>
          {rows.map((row) => (
            <li key={row.id} className={styles.order}>
              <span className={styles.orderText}>
                <span className="body-strong">{row.what}</span>
                <span className={`label num ${styles.sub}`}>{row.detail}</span>
              </span>
              <button
                type="button"
                className="cs-btn cs-btn--quiet body-strong"
                disabled={locked}
                aria-label={`${row.what} 취소`}
                onClick={() => placeOrder({ type: 'cancel', orderId: row.id })}
              >
                취소
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function NewsPanel() {
  const rows = useNewsRows();
  const { selectCoin } = useGameActions();
  return (
    <section className={styles.panel} aria-label="뉴스">
      <h2 className={`heading ${styles.title}`}>뉴스</h2>
      {rows.length === 0 ? (
        <p className={`body ${styles.sub}`}>아직 뉴스가 없어요</p>
      ) : (
        <ul className={styles.list} aria-label="기사">
          {rows.map((row) => {
            const inner = (
              <>
                <span className="cs-chip label">{row.chip}</span>
                <span className="cs-news__title body">{row.title}</span>
                <span className="cs-news__time label">{row.time}</span>
              </>
            );
            const { coinId } = row;
            return (
              <li key={row.id}>
                {coinId === null ? (
                  <div className={`cs-news ${styles.still}`}>{inner}</div>
                ) : (
                  <button type="button" className="cs-news" onClick={() => selectCoin(coinId)}>
                    {inner}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
