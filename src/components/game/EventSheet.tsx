import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { EventChoice } from '@/game/events';
import {
  useChoicePreview,
  useCoins,
  useEventFillRows,
  useEventPrompted,
  useGameActions,
  useHeldCoins,
  useHolding,
  useHoldingRow,
  useOpenEvent,
  useOrderRows,
  useSelectedCoin,
  type ChoicePreviewView,
  type OpenEventView,
} from '@/store/gameStore';
import { OrderPanel } from './OrderPanel';
import styles from './EventSheet.module.css';

// S-04a 이벤트 모달 (오른쪽 사이드 시트, EventSheet). 모달 중에는 게임이 멈춰 있고, 선택지를 고르거나
// 직접 주문을 마쳐야 다시 재생한다. 왼쪽(코인 카드, 차트)은 옅게만 덮어 누를 수 있다.
// 선택지의 대상·수량·금액은 game이 계산하고(useChoicePreview), 화면은 문구만 고른다 (D-108). 문구는 [초안] (SCREENS 4장)

const CHOICES: readonly { choice: EventChoice; label: string }[] = [
  { choice: 'sellAll', label: '전량 매도' },
  { choice: 'sellHalf', label: '절반 매도' },
  { choice: 'hold', label: '그대로 보유' },
  { choice: 'buyMore', label: '현금 30%로 추가 매수' },
];

/** 선택지 실패·비활성 이유 */
function reasonText(choice: EventChoice, reason: ChoicePreviewView['reason']): string {
  if (reason === 'noTargets') return '보유한 코인이 없어요.';
  return choice === 'buyMore'
    ? '현금이 최소 주문 금액보다 적어요. 다른 선택지를 골라 주세요.'
    : '팔 수 있는 수량이 최소 주문 금액보다 적어요. 다른 선택지를 골라 주세요.';
}

/** 버튼 아래 미리보기 한 줄 */
function previewText(choice: EventChoice, p: ChoicePreviewView): string {
  switch (choice) {
    case 'hold':
      return '주문 없이 다시 재생해요';
    case 'buyMore':
      return `쓸 수 있는 현금 ${p.cash}의 ${p.ratio} · 약 ${p.buyTotal}`;
    case 'sellAll':
    case 'sellHalf': {
      if (p.count === 0) return '—';
      const more = p.count > 1 ? ` 외 ${p.count - 1}개 코인` : '';
      return `${p.firstTicker} ${p.firstQuantity}개${more} · 약 ${p.amount} 확보`;
    }
  }
}

/**
 * 시트 스크롤 표시 (D-111 ⑨): 내용이 보이는 높이보다 길고 맨 아래까지 내리지 않았으면 true.
 * 스크롤·창 크기·내용(직접 주문 모드, 주문 목록)이 바뀔 때마다 다시 잰다
 */
function useMoreBelow(ref: RefObject<HTMLElement | null>): boolean {
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 1);
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    window.addEventListener('resize', measure);
    const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(measure);
    observer?.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      el.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [ref]);
  return more;
}

/** 시트 맨 아래로 (동작 줄이기 설정이면 바로) */
function scrollToEnd(el: HTMLElement | null): void {
  if (!el) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  el.scrollTo({ top: el.scrollHeight, behavior: reduce ? 'auto' : 'smooth' });
}

export function EventSheet({
  entering,
  onCollapse,
}: {
  entering: boolean;
  onCollapse: () => void;
}) {
  const event = useOpenEvent();
  const [direct, setDirect] = useState(false);
  const titleId = useId();
  const sheetRef = useRef<HTMLElement>(null);
  const more = useMoreBelow(sheetRef);
  if (!event) return null;
  return (
    <>
      <div
        className={`cs-scrim cs-scrim--light ${styles.scrim}${entering ? ` ${styles.fadeIn}` : ''}`}
        aria-hidden="true"
      />
      <aside
        ref={sheetRef}
        className={`cs-sheet ${styles.sheet}${entering ? ' is-entering' : ''}`}
        role="dialog"
        aria-labelledby={titleId}
      >
        <div className="cs-sheet__head">
          <span className="cs-chip cs-chip--event label">⚠ 속보</span>
          <span className="label num cs-sub">{event.time}</span>
          <span className={styles.spacer} />
          <button type="button" className="cs-btn cs-btn--quiet body" onClick={onCollapse}>
            접기 ▾
          </button>
        </div>
        {direct ? (
          <DirectOrder event={event} titleId={titleId} onBack={() => setDirect(false)} />
        ) : (
          <Choices event={event} titleId={titleId} onDirect={() => setDirect(true)} />
        )}
      </aside>
      {/* 아래에 내용이 더 있을 때만: 옅어지는 띠와 [▾]. 튕기는 움직임 없이 페이드만 (zones.md) */}
      <div className={`${styles.more}${more ? ` ${styles.moreShown}` : ''}`} aria-hidden={!more}>
        <button
          type="button"
          className={styles.moreButton}
          aria-label="아래 내용 더 보기"
          tabIndex={more ? 0 : -1}
          onClick={() => scrollToEnd(sheetRef.current)}
        >
          ▾
        </button>
      </div>
    </>
  );
}

function Choices({
  event,
  titleId,
  onDirect,
}: {
  event: OpenEventView;
  titleId: string;
  onDirect: () => void;
}) {
  const prompted = useEventPrompted();
  const sourceHeld = useHolding(event.sourceCoinId ?? 0).quantity > 0;
  const notice =
    event.scope === 'market'
      ? '모든 코인에 충격이 절반 반영된 가격으로 체결돼요.'
      : sourceHeld
        ? '처음 발생한 코인은 충격이 절반 반영된 가격으로 체결돼요.'
        : '전파 우려 코인은 지금 가격으로 체결돼요.';
  return (
    <>
      <div className={styles.article}>
        <h2 id={titleId} className={`title ${styles.flat}`}>
          {event.title}
        </h2>
        <p className={`body cs-sub ${styles.flat}`}>{event.body}</p>
      </div>
      <hr className="cs-divider" />
      <Impact event={event} />
      <hr className="cs-divider" />
      <MyHoldings event={event} />
      <hr className="cs-divider" />
      <div className="cs-sheet__row">
        <h3 className={`heading ${styles.flat}`}>어떻게 할까요?</h3>
        <button type="button" className="cs-btn cs-btn--quiet body" onClick={onDirect}>
          직접 주문 ▾
        </button>
      </div>
      {prompted && (
        <p className={`cs-reason label ${styles.flat}`}>선택지를 골라야 다시 재생돼요.</p>
      )}
      <div className="cs-choices">
        {CHOICES.map(({ choice, label }) => (
          <ChoiceButton key={choice} choice={choice} label={label} />
        ))}
      </div>
      <p className={`label cs-sub ${styles.flat}`}>{notice}</p>
    </>
  );
}

function ChoiceButton({ choice, label }: { choice: EventChoice; label: string }) {
  const preview = useChoicePreview(choice);
  const { chooseEvent } = useGameActions();
  const [failed, setFailed] = useState<ChoicePreviewView['reason']>(null);
  if (!preview) return null;
  // 보유 코인이 없는 시장 전체 이벤트의 매도·추가 매수: 비활성과 이유 (D-108)
  const disabled = preview.reason === 'noTargets';
  const reason = disabled ? preview.reason : failed;
  return (
    <div>
      <button
        type="button"
        className={`cs-choice ${styles.choice}${failed ? ' is-failed' : ''}`}
        disabled={disabled}
        onClick={() => {
          const result = chooseEvent(choice);
          if (result && !result.ok) setFailed(result.reason);
        }}
      >
        <span className="body-strong">{label}</span>
        <span className="cs-choice__preview label num">{previewText(choice, preview)}</span>
      </button>
      {reason && <p className="cs-reason label">{reasonText(choice, reason)}</p>}
    </div>
  );
}

/**
 * 영향 코인: 처음 발생 코인(또는 "시장 전체"와 보유 코인)은 한 줄씩 등락과 함께,
 * 전파 우려 코인은 최대 9개라 한 줄로 묶는다 (1280×720에서 선택지가 밀리지 않게)
 */
function Impact({ event }: { event: OpenEventView }) {
  const targets = event.rows.filter((r) => r.role === 'target');
  return (
    <section className="cs-sheet__group" aria-label="영향 코인">
      <h3 className={`label cs-sub ${styles.flat}`}>영향 코인</h3>
      {event.rows
        .filter((r) => r.role !== 'target')
        .map((row) => (
          <div key={row.key} className="cs-sheet__row">
            <span className={styles.coin}>
              <span className="body-strong">{row.ticker ?? '시장 전체'}</span>
              {row.role === 'source' && <span className="label cs-sub">처음 발생</span>}
            </span>
            {row.change && (
              <span className={`cs-delta cs-delta--${row.change.direction} num`}>
                {row.change.text}
              </span>
            )}
          </div>
        ))}
      {targets.length > 0 && (
        <div className="cs-sheet__row">
          <span className={styles.coin}>
            <span className="body-strong">{targets.map((r) => r.ticker).join(' · ')}</span>
            <span className={`label cs-sub ${styles.keep}`}>전파 우려</span>
          </span>
          <span className={`label cs-sub ${styles.keep}`}>아직 반영 전</span>
        </div>
      )}
    </section>
  );
}

/** 내 보유: 영향 코인 중 보유한 것 */
function MyHoldings({ event }: { event: OpenEventView }) {
  const coins = event.rows.flatMap((r) => (r.coinId === null ? [] : [r.coinId]));
  const held = useHeldCoins().filter((id) => coins.includes(id));
  return (
    <section className="cs-sheet__group" aria-label="내 보유">
      <h3 className={`label cs-sub ${styles.flat}`}>내 보유</h3>
      {held.length === 0 ? (
        <p className={`label cs-sub ${styles.flat}`}>아직 보유한 코인이 없어요</p>
      ) : (
        held.map((coinId) => <HoldingLine key={coinId} coinId={coinId} />)
      )}
    </section>
  );
}

function HoldingLine({ coinId }: { coinId: number }) {
  const ticker = useCoins()[coinId]?.ticker ?? '';
  const row = useHoldingRow(coinId);
  if (!row) return null;
  return (
    <div className="cs-sheet__row">
      <span className="body-strong">{ticker}</span>
      <span className="label num cs-sub">
        {row.quantity}개 · 평균 {row.average}
      </span>
      <span className={`cs-delta cs-delta--${row.pnlDirection} num`}>{row.pnl}</span>
    </div>
  );
}

/** 직접 주문 (S-04a): 기사·영향·보유를 한 줄로 줄이고 주문 패널을 시트 안에 둔다. 코인은 왼쪽 코인 카드로 바꾼다 */
function DirectOrder({
  event,
  titleId,
  onBack,
}: {
  event: OpenEventView;
  titleId: string;
  onBack: () => void;
}) {
  const coinId = useSelectedCoin();
  const fills = useEventFillRows();
  const orders = useOrderRows();
  const { placeOrder, resumeEvent } = useGameActions();
  const first = event.rows.find((r) => r.change !== null);
  const halfPrice = event.scope === 'market' || coinId === event.sourceCoinId;
  return (
    <>
      <p id={titleId} className={`label ${styles.flat}`}>
        {event.title}
        {first && (
          <>
            {' · '}
            {first.ticker}{' '}
            <span className={`cs-delta cs-delta--${first.change!.direction} num`}>
              {first.change!.text}
            </span>
          </>
        )}
      </p>
      <hr className="cs-divider" />
      <div className="cs-sheet__row">
        <h3 className={`heading ${styles.flat}`}>직접 주문</h3>
        <button type="button" className="cs-btn cs-btn--quiet body" onClick={onBack}>
          ← 선택지
        </button>
      </div>
      {halfPrice && <p className={`label cs-sub ${styles.flat}`}>체결 가격 (충격 절반 반영)</p>}
      <OrderPanel key={coinId} coinId={coinId} embedded />
      <hr className="cs-divider" />
      <section className="cs-sheet__group" aria-label="이번 이벤트 주문">
        <h3 className={`label cs-sub ${styles.flat}`}>이번 이벤트 주문</h3>
        {fills.length === 0 ? (
          <p className={`label cs-sub ${styles.flat}`}>아직 넣은 주문이 없어요</p>
        ) : (
          fills.map((f, i) => (
            <div key={i} className="cs-sheet__row">
              <span className="body-strong">{f.title}</span>
              <span className="label num">{f.body}</span>
            </div>
          ))
        )}
      </section>
      {orders.length > 0 && (
        <section className="cs-sheet__group" aria-label="대기 중인 지정가">
          <h3 className={`label cs-sub ${styles.flat}`}>대기 중인 지정가</h3>
          {orders.map((row) => (
            <div key={row.id} className="cs-sheet__row">
              <span className={styles.coin}>
                <span className="body-strong">{row.what}</span>
                <span className="label num cs-sub">{row.detail}</span>
              </span>
              <button
                type="button"
                className="cs-btn cs-btn--quiet body-strong"
                aria-label={`${row.what} 취소`}
                onClick={() => placeOrder({ type: 'cancel', orderId: row.id })}
              >
                취소
              </button>
            </div>
          ))}
        </section>
      )}
      <button
        type="button"
        className="cs-btn cs-btn--primary cs-btn--block body-strong"
        onClick={resumeEvent}
      >
        주문 완료하고 재개
      </button>
    </>
  );
}
