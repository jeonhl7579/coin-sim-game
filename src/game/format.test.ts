import { describe, expect, it } from 'vitest';
import {
  candleOpenTime,
  formatGameDay,
  formatFeeRate,
  formatGameGuide,
  formatGameTime,
  formatPrice,
  formatQuantity,
  formatRate,
  formatSignedWon,
  formatWon,
  tickDecimals,
  tickTime,
} from './format';

describe('숫자 표시 (SCREENS 1장, D-98 ③)', () => {
  it('원 금액: 정수로 내리고 천 단위 쉼표', () => {
    expect(formatWon(10_234_000)).toBe('10,234,000');
    expect(formatWon(1_234.9)).toBe('1,234');
    expect(formatWon(0)).toBe('0');
    // 부동소수 끝자리 오차로 1원 내려가지 않는다 (money.ts 여유)
    expect(formatWon(2_410_499.9999999995)).toBe('2,410,500');
  });

  it('호가 단위의 소수 자릿수', () => {
    expect([1000, 1, 0.1, 0.01, 0.001, 0.0001].map(tickDecimals)).toEqual([0, 0, 1, 2, 3, 4]);
  });

  it('코인 가격: 호가 단위 표의 자릿수, 1원 미만은 유효숫자 4자리', () => {
    expect(formatPrice(48_210_000)).toBe('48,210,000');
    expect(formatPrice(1_234.56)).toBe('1,235');
    expect(formatPrice(812.4)).toBe('812.4');
    expect(formatPrice(812)).toBe('812.0');
    expect(formatPrice(96.123)).toBe('96.12');
    expect(formatPrice(1.2345)).toBe('1.235');
    expect(formatPrice(0.012344)).toBe('0.01234');
    expect(formatPrice(0.5)).toBe('0.5000');
  });

  it('수량: 끝의 0을 뺀 최대 8자리, 천 단위 쉼표', () => {
    expect(formatQuantity(0.05)).toBe('0.05');
    expect(formatQuantity(1_200)).toBe('1,200');
    expect(formatQuantity(0.00012345)).toBe('0.00012345');
    expect(formatQuantity(0.1 + 0.2)).toBe('0.3');
  });

  it('등락률: 절대값 소수 한 자리 + %, 방향은 따로', () => {
    expect(formatRate(0.031)).toEqual({ text: '3.1%', direction: 'up' });
    expect(formatRate(-0.021)).toEqual({ text: '2.1%', direction: 'down' });
    expect(formatRate(12.345)).toEqual({ text: '1,234.5%', direction: 'up' });
  });

  it('보이는 값이 0.0%이면 보합 (D-100)', () => {
    expect(formatRate(0)).toEqual({ text: '0.0%', direction: 'flat' });
    expect(formatRate(0.0004)).toEqual({ text: '0.0%', direction: 'flat' });
    expect(formatRate(-0.0004)).toEqual({ text: '0.0%', direction: 'flat' });
    expect(formatRate(0.0005).direction).toBe('up');
  });
});

describe('손익 금액 (D-103)', () => {
  it('빼기 부호 없이 절대값을 내리고 방향을 따로', () => {
    expect(formatSignedWon(54_500.9)).toEqual({ text: '54,500', direction: 'up' });
    expect(formatSignedWon(-307_200.4)).toEqual({ text: '307,200', direction: 'down' });
    expect(formatSignedWon(0.4)).toEqual({ text: '0', direction: 'flat' });
  });
});

describe('게임 시각 (D-103)', () => {
  it('본게임은 D+1 09:00에 시작, 세부 단계마다 6분', () => {
    expect(formatGameTime(tickTime(-1))).toBe('D+1 09:00');
    expect(formatGameTime(tickTime(0))).toBe('D+1 09:06');
    expect(formatGameTime(tickTime(9))).toBe('D+1 10:00');
    // 15시간 뒤 자정을 넘는다
    expect(formatGameTime(tickTime(149))).toBe('D+2 00:00');
    expect(formatGameTime(tickTime(5999))).toBe('D+26 09:00');
  });

  it('캔들 시작 시각: 본게임 첫 캔들 D+1 09:00, 과거 구간은 D-1부터 거꾸로', () => {
    expect(formatGameTime(candleOpenTime(100))).toBe('D+1 09:00');
    expect(formatGameTime(candleOpenTime(99))).toBe('D+1 08:00');
    expect(formatGameTime(candleOpenTime(90))).toBe('D-1 23:00');
    expect(formatGameTime(candleOpenTime(0))).toBe('D-4 05:00');
    expect(formatGameDay(candleOpenTime(699))).toBe('D+26');
  });
});

it('수수료율 표시', () => {
  expect(formatFeeRate()).toBe('0.05%');
});

it('시작 안내·메인 규칙 카드 숫자는 설정값에서 만든다 (D-105, D-134)', () => {
  expect(formatGameGuide()).toEqual({
    days: '25',
    candles: '600',
    minutes: { 1: '30', 2: '15', 3: '10' },
    startCash: '1,000만',
    coins: '10',
  });
});
