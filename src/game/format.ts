// 숫자 표시 (SCREENS 1장 "숫자 표시", D-98 ③, D-100). 화면은 이 함수가 만든 문자열만 쓴다.
// 반올림은 Intl 표시 반올림만 쓰고, 금액 내림은 money.ts에 맡긴다 (D-33).
// ▲▼ 기호와 색은 붙이지 않는다. 등락은 방향을 따로 돌려주고 화면의 cs-delta가 기호를 붙인다 (디자인 시스템 PriceDelta)

import { COIN_COMPOSITION } from '@/config/coins';
import { GAME_CLOCK } from '@/config/screen';
import { CANDLES, SUBSTEPS } from '@/config/world';
import { tickOf } from '@/engine/candles';
import { MONEY, TEMPO, type Speed } from '@/config/game';
import { floorWon } from './money';

export type Direction = 'up' | 'down' | 'flat';

const LOCALE = 'ko-KR';

const WON = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });
const QUANTITY = new Intl.NumberFormat(LOCALE, {
  maximumFractionDigits: MONEY.quantityDecimals,
});
const RATE = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** 1원 미만 코인 가격: 유효숫자 4자리 */
const SMALL_PRICE = new Intl.NumberFormat(LOCALE, {
  minimumSignificantDigits: 4,
  maximumSignificantDigits: 4,
});
/** 1원 이상 코인 가격: 소수 자릿수별 */
const PRICE_BY_DECIMALS = new Map<number, Intl.NumberFormat>();

function priceFormat(decimals: number): Intl.NumberFormat {
  let format = PRICE_BY_DECIMALS.get(decimals);
  if (!format) {
    format = new Intl.NumberFormat(LOCALE, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    PRICE_BY_DECIMALS.set(decimals, format);
  }
  return format;
}

/** 호가 단위의 소수 자릿수 (1000 → 0, 0.1 → 1, 0.001 → 3) */
export function tickDecimals(tick: number): number {
  const text = String(tick);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : text.length - dot - 1;
}

/** 원 금액: 원 단위로 내린 정수, 천 단위 쉼표 (10,234,000). 평가금액·총자산도 표시할 때 내린다 (conventions 6장) */
export function formatWon(amount: number): string {
  return WON.format(floorWon(amount));
}

/**
 * 코인 가격: 호가 단위 표의 소수 자릿수 (48,210,000 / 812.4 / 96.12 / 1.234).
 * 1원 미만은 유효숫자 4자리 (0.01234)
 */
export function formatPrice(price: number): string {
  if (price < 1) return SMALL_PRICE.format(price);
  return priceFormat(tickDecimals(tickOf(price))).format(price);
}

/** 수량: 끝의 0을 뺀 최대 소수 8자리, 천 단위 쉼표 (0.05 / 1,200 / 0.00012345) */
export function formatQuantity(quantity: number): string {
  return QUANTITY.format(quantity);
}

/**
 * 등락률·수익률 (비율 0.031 → "3.1%", 방향 up). 숫자는 절대값이고 기호는 화면이 방향으로 붙인다.
 * 보이는 값이 0.0%이면 보합(flat)이다 (D-100)
 */
export function formatRate(ratio: number): { text: string; direction: Direction } {
  const digits = RATE.format(Math.abs(ratio) * 100);
  const text = `${digits}%`;
  if (digits === RATE.format(0)) return { text, direction: 'flat' };
  return { text, direction: ratio > 0 ? 'up' : 'down' };
}

/** 수익률 차이 (%p, S-05 "내 매매가 8.2%p 더 나았어요"): 절대값, 소수 한 자리 */
export function formatRatePoint(ratio: number): string {
  return `${RATE.format(Math.abs(ratio) * 100)}%p`;
}

const BOUND = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });

/** 등급 눈금의 경계 (S-05): 0.3 → "+30%", −0.05 → "−5%", 가장 낮은 등급(null) → "미만" */
export function formatGradeBound(min: number | null): string {
  if (min === null) return '미만';
  const digits = BOUND.format(Math.abs(min) * 100);
  return `${min < 0 ? '−' : '+'}${digits}%`;
}

/** 기록 시각 짧게 (S-06 최고 기록): "11-15 22:30" */
export function formatRecordShortDate(at: number): string {
  return formatRecordDate(at).slice(5);
}

/** 기록 시각 (S-05 지난 기록, S-06 날짜): 이 기기 시간대의 "2026-11-16 21:40" */
export function formatRecordDate(at: number): string {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** 수수료율 표시 (0.05%) */
export function formatFeeRate(): string {
  return `${QUANTITY.format(MONEY.feeRate * 100)}%`;
}

/**
 * 손익 금액 (원): 절대값을 원 단위로 내린 글자와 방향. 빼기 부호는 붙이지 않고 ▲▼는 화면이 붙인다 (D-103).
 * 보이는 값이 0이면 보합
 */
export function formatSignedWon(amount: number): { text: string; direction: Direction } {
  const text = formatWon(Math.abs(amount));
  if (text === WON.format(0)) return { text, direction: 'flat' };
  return { text, direction: amount > 0 ? 'up' : 'down' };
}

// ── 게임 시각 (D-103) ─────────────────────────────────────
// 시각은 "D+1 00:00부터 흐른 초"로 다룬다. 과거 구간은 음수다.

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** 세부 단계 하나 = 캔들(1시간) ÷ SUBSTEPS */
const SUBSTEP_SECONDS = HOUR / SUBSTEPS;

/** a ÷ b의 몫을 내림 (반올림 함수 없이, b > 0) */
function divFloor(a: number, b: number): number {
  return (a - (((a % b) + b) % b)) / b;
}

/** 캔들 칸 index(과거 0~99, 본게임 100~699)가 시작하는 시각 */
export function candleOpenTime(index: number): number {
  return GAME_CLOCK.startHour * HOUR + (index - CANDLES.history) * HOUR;
}

/** 그 틱의 세부 단계가 끝난 시각. 준비 상태(−1)는 본게임 시작 시각 (틱 0 = 시작 + 6분) */
export function tickTime(tick: number): number {
  return GAME_CLOCK.startHour * HOUR + (tick + 1) * SUBSTEP_SECONDS;
}

/** 날짜: 본게임 첫날이 D+1, 그 전날부터 D-1, D-2… */
export function formatGameDay(seconds: number): string {
  const day = divFloor(seconds, DAY);
  return day >= 0 ? `D+${day + 1}` : `D${day}`;
}

/** 하루 안의 시각 (14:06) */
export function formatTimeOfDay(seconds: number): string {
  const inDay = seconds - divFloor(seconds, DAY) * DAY;
  const hour = divFloor(inDay, HOUR);
  const minute = divFloor(inDay - hour * HOUR, MINUTE);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** 게임 시각 (D+3 14:06) */
export function formatGameTime(seconds: number): string {
  return `${formatGameDay(seconds)} ${formatTimeOfDay(seconds)}`;
}

// ── 시작 안내 모달 (D-105)·메인 규칙 카드 (D-134) ────────────
// 문구의 숫자는 설정값에서 만든다 (설정을 바꾸면 안내도 따라 바뀜)

const GUIDE_NUMBER = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });
const MAN = 10_000;

export interface GameGuide {
  /** 한 판의 게임 안 날짜 수 (25) */
  days: string;
  /** 본게임 캔들 수 (600) */
  candles: string;
  /** 배속별 한 판의 실제 시간 (분) */
  minutes: Record<Speed, string>;
  /** 시작 자금. 만 원으로 나누어떨어지면 "1,000만", 아니면 원 단위 */
  startCash: string;
  /** 한 판의 코인 수 (10) */
  coins: string;
}

/** 시작 안내 모달과 메인 규칙 카드의 숫자: 판 길이(게임 안 날짜·캔들 수), 배속별 실제 시간, 시작 자금, 코인 수 */
export function formatGameGuide(): GameGuide {
  const minutes = (speed: Speed) =>
    GUIDE_NUMBER.format((CANDLES.game * TEMPO.candleMs[speed]) / (MINUTE * 1000));
  return {
    days: GUIDE_NUMBER.format((CANDLES.game * HOUR) / DAY),
    candles: WON.format(CANDLES.game),
    minutes: { 1: minutes(1), 2: minutes(2), 3: minutes(3) },
    startCash:
      MONEY.startCash % MAN === 0
        ? `${WON.format(MONEY.startCash / MAN)}만`
        : formatWon(MONEY.startCash),
    coins: WON.format(Object.values(COIN_COMPOSITION).reduce((sum, n) => sum + n, 0)),
  };
}
