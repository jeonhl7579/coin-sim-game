import { useId, useState } from 'react';
import type { OrderAction } from '@/game/session';
import {
  useClockPhase,
  useCoinPriceText,
  useCoins,
  useFeeRateText,
  useGameActions,
  useOrderCapacityText,
  useOrderPreview,
} from '@/store/gameStore';
import styles from './OrderPanel.module.css';

// S-04 주문 패널 (F-16, F-17, F-29, OrderPanel). 위에서부터 매수·매도와 시장가·지정가 / 가격 / 수량(또는 금액)과 비율 /
// 주문 금액·수수료·주문 가능 / 주문 버튼과 이유. 시장가 매수는 수량 대신 금액(원)을 넣는다 (D-98 ②).
// 넣을 수 있는지와 금액은 game이 주문을 넣어 본 결과(useOrderPreview)로 보이고, 화면은 문구만 고른다 (D-103 ⑥).
// 코인을 바꾸면 GameScreen이 이 패널을 새로 만들어 입력이 비워진다.
// 이벤트 모달 중에는 바깥 패널을 잠그고, 시트 안의 직접 주문(embedded)에서만 주문한다 (S-04a, D-108).

type Side = 'buy' | 'sell';
type OrderType = 'market' | 'limit';

const RATIOS = [0.25, 0.5, 1] as const;

/** 입력 글자 → 숫자. 천 단위 쉼표는 무시. 비었으면 NaN */
function parse(text: string): number {
  const cleaned = text.replace(/,/g, '').trim();
  return cleaned === '' ? Number.NaN : Number(cleaned);
}

export function OrderPanel({ coinId, embedded = false }: { coinId: number; embedded?: boolean }) {
  const ticker = useCoins()[coinId]?.ticker ?? '';
  const phase = useClockPhase();
  const currentPrice = useCoinPriceText(coinId);
  const feeRate = useFeeRateText();
  const { placeOrder, ratioInput } = useGameActions();
  const [side, setSide] = useState<Side>('buy');
  const [type, setType] = useState<OrderType>('market');
  const [priceText, setPriceText] = useState('');
  const [sizeText, setSizeText] = useState('');
  const capacity = useOrderCapacityText(coinId, side);
  const sizeId = useId();

  const byAmount = side === 'buy' && type === 'market';
  const action: OrderAction =
    type === 'limit'
      ? { type: 'limit', coinId, side, price: parse(priceText), quantity: parse(sizeText) }
      : side === 'buy'
        ? { type: 'marketBuy', coinId, amount: parse(sizeText) }
        : { type: 'marketSell', coinId, quantity: parse(sizeText) };
  const preview = useOrderPreview(action);
  const locked = phase === 'event' && !embedded;
  const ended = phase === 'ended' || phase === null || locked;
  const reason = locked
    ? '이벤트 창에서만 주문할 수 있어요.'
    : ended || !preview || preview.ok
      ? null
      : reasonText();

  function reasonText(): string {
    if (!preview) return '';
    const v = preview.reasonValue;
    switch (preview.reason) {
      case 'invalidInput':
        if (type === 'limit' && !(parse(priceText) > 0)) return '가격을 입력해 주세요.';
        return byAmount ? '금액을 입력해 주세요.' : '수량을 입력해 주세요.';
      case 'belowMinimum':
        return `최소 주문 금액은 ${v}원이에요.`;
      case 'insufficientCash':
        return byAmount
          ? `현금이 부족해요. 금액을 ${v}원 이하로 줄여 주세요.`
          : `현금이 부족해요. 수량을 ${v} 이하로 줄여 주세요.`;
      case 'insufficientQuantity':
        return `주문 가능 수량보다 많아요. 수량을 ${v} 이하로 줄여 주세요.`;
      case 'offTick':
        return `호가 단위(${v}원)에 맞춰 주세요.`;
      case 'unknownOrder':
      case 'gameEnded':
      case null:
        return '';
    }
  }

  const priceInvalid = preview?.reason === 'offTick';
  const sizeInvalid =
    preview?.reason === 'insufficientCash' ||
    preview?.reason === 'insufficientQuantity' ||
    preview?.reason === 'belowMinimum';

  function chooseSide(next: Side) {
    setSide(next);
    setSizeText('');
  }

  function chooseType(next: OrderType) {
    setType(next);
    setSizeText('');
    // 지정가는 그 순간의 현재가로 미리 채운다 (화면 시안)
    setPriceText(next === 'limit' ? currentPrice : '');
  }

  function fillRatio(ratio: number) {
    setSizeText(ratioInput({ coinId, side, type, price: parse(priceText) }, ratio));
  }

  function submit() {
    const result = placeOrder(action);
    if (result.ok) setSizeText('');
  }

  return (
    <section className={`cs-order ${embedded ? styles.embedded : styles.panel}`} aria-label="주문">
      <div className="cs-order__row">
        <span className="cs-seg cs-seg--trade" role="group" aria-label="주문 종류">
          {(['buy', 'sell'] as const).map((s) => (
            <button
              key={s}
              type="button"
              className="body"
              data-side={s}
              aria-pressed={side === s}
              disabled={ended}
              onClick={() => chooseSide(s)}
            >
              {s === 'buy' ? '매수' : '매도'}
            </button>
          ))}
        </span>
        <span className="cs-seg" role="group" aria-label="주문 방식">
          {(['market', 'limit'] as const).map((t) => (
            <button
              key={t}
              type="button"
              className="body"
              aria-pressed={type === t}
              disabled={ended}
              onClick={() => chooseType(t)}
            >
              {t === 'market' ? '시장가' : '지정가'}
            </button>
          ))}
        </span>
      </div>

      <label className="cs-field">
        <span className="cs-field__label label">가격</span>
        <span
          className={`cs-input${type === 'market' || ended ? ' is-disabled' : ''}${priceInvalid ? ' is-invalid' : ''}`}
        >
          <input
            className="num"
            inputMode="decimal"
            value={type === 'market' ? currentPrice : priceText}
            disabled={type === 'market' || ended}
            onChange={(e) => setPriceText(e.target.value)}
          />
          <span className="cs-input__unit label">원</span>
        </span>
      </label>

      <div className="cs-field">
        <div className="cs-order__labelrow">
          <label htmlFor={sizeId} className="cs-field__label label">
            {byAmount ? '금액' : '수량'}
          </label>
          <span className="cs-seg" role="group" aria-label="비율">
            {RATIOS.map((r) => (
              <button
                key={r}
                type="button"
                className="label num"
                disabled={ended}
                onClick={() => fillRatio(r)}
              >
                {r * 100}%
              </button>
            ))}
          </span>
        </div>
        <span
          className={`cs-input${ended ? ' is-disabled' : ''}${sizeInvalid ? ' is-invalid' : ''}`}
        >
          <input
            id={sizeId}
            className="num"
            inputMode="decimal"
            value={sizeText}
            disabled={ended}
            onChange={(e) => setSizeText(e.target.value)}
          />
          <span className="cs-input__unit label">{byAmount ? '원' : ticker}</span>
        </span>
      </div>

      <div className="cs-order__sum">
        <div className="cs-order__line">
          <span className="label">주문 금액</span>
          <span className="num">{preview?.amount ?? '—'}</span>
        </div>
        <div className="cs-order__line">
          <span className="label">수수료 {feeRate}</span>
          <span className="num">{preview?.fee ?? '—'}</span>
        </div>
        <div className="cs-order__line">
          <span className="label">주문 가능</span>
          <span className="num">
            {capacity}
            {side === 'buy' ? '원' : ` ${ticker}`}
          </span>
        </div>
      </div>

      <div className="cs-order__foot">
        <button
          type="button"
          className="cs-btn cs-btn--primary cs-btn--block body-strong"
          disabled={ended || !preview?.ok}
          onClick={submit}
        >
          {ticker} {side === 'buy' ? '매수' : '매도'}
        </button>
        {reason && <p className="cs-reason label">{reason}</p>}
        {/* 바로 체결되는 지정가: 넣기 전에 알린다. 한 판에서 처음 한 번만 (D-106) */}
        {!reason && preview?.instantPrice && (
          <p className="cs-reason label">
            지금 가격이 더 유리해서 바로 {preview.instantPrice}에 체결돼요.
          </p>
        )}
      </div>
    </section>
  );
}
