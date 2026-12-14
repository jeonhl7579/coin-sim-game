import { describe, expect, it } from 'vitest';
import { formatPrice, formatQuantity, formatRate, formatWon, tickDecimals } from './format';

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
