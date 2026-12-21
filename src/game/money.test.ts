import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buyAmount,
  ceilWon,
  feeOf,
  floorQuantity,
  floorWon,
  isMultipleOf,
  maxBuyAmount,
  normalizeQuantity,
  sellAmount,
} from './money';

describe('원 단위 반올림', () => {
  it('정수여야 할 값의 부동소수 끝자리 오차는 한 칸 올리거나 내리지 않는다', () => {
    // 48,210,000 × 0.05 = 2410500.0000000005
    expect(buyAmount(48_210_000, 0.05)).toBe(2_410_500);
    expect(sellAmount(48_210_000, 0.05)).toBe(2_410_500);
    expect(floorWon(0.1 * 3 * 10)).toBe(3);
  });

  it('매수 체결 금액은 올리고 매도로 받는 금액은 내린다 (D-98 ⑩)', () => {
    expect(buyAmount(812.4, 3)).toBe(2438); // 2437.2
    expect(sellAmount(812.4, 3)).toBe(2437);
    expect(ceilWon(0.5)).toBe(1);
    expect(floorWon(0.5)).toBe(0);
  });

  it('수수료 0.05%는 올린다', () => {
    expect(feeOf(1000)).toBe(1); // 0.5
    expect(feeOf(2000)).toBe(1); // 1
    expect(feeOf(2001)).toBe(2); // 1.0005
    expect(feeOf(2_410_500)).toBe(1206); // 1205.25
    expect(feeOf(0)).toBe(0);
  });

  it('반올림 결과는 정수이고 원래 값과 1원 안이다', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1e10, noNaN: true }), (x) => {
        const up = ceilWon(x);
        const down = floorWon(x);
        expect(Number.isInteger(up) && Number.isInteger(down)).toBe(true);
        expect(up - x).toBeLessThan(1);
        expect(x - down).toBeLessThan(1);
        expect(up).toBeGreaterThanOrEqual(down);
      }),
    );
  });
});

describe('수량', () => {
  it('소수 8자리 아래를 내린다', () => {
    expect(floorQuantity(0.123456789)).toBe(0.12345678);
    expect(floorQuantity(0.29)).toBe(0.29); // 0.29 × 1e8 = 28999999.999999996
    expect(floorQuantity(1200)).toBe(1200);
    expect(floorQuantity(0.000000009)).toBe(0);
  });

  it('보유량 찌꺼기를 없앤다', () => {
    expect(normalizeQuantity(0.3 - 0.1 - 0.2)).toBe(0);
    expect(normalizeQuantity(0.1 + 0.2)).toBe(0.3);
  });

  it('100만 개가 넘는 수량도 올리지 않는다 (싼 코인 전량 매도, 7.7)', () => {
    for (const q of [
      1_234_567.89012345, 6_249_053.80821295, 5_895_708.58515119, 12_345_678.90123456,
      // CI fast-check가 찾은 반례: 한 자리 차이가 끝자리 오차보다 작은 크기
      43_576_287.90874796,
    ]) {
      const held = normalizeQuantity(q);
      expect(floorQuantity(held)).toBe(held);
      expect(floorQuantity(held * 0.5)).toBeLessThanOrEqual(held * 0.5);
    }
  });

  it('내린 값은 원래보다 크지 않고, 소수 8자리에 맞는 값은 그대로 (fast-check)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 9_000_000_000_000_000 }), (units) => {
        const q = units / 1e8;
        expect(floorQuantity(q)).toBe(q);
      }),
      { numRuns: 5000 },
    );
    fc.assert(
      fc.property(fc.double({ min: 0, max: 9e7, noNaN: true }), (q) => {
        const f = floorQuantity(q);
        expect(f).toBeLessThanOrEqual(q);
        expect(q - f).toBeLessThan(1e-8 * (1 + 1e-6) + q * 1e-15);
      }),
      { numRuns: 5000 },
    );
  });

  it('아주 큰 수량(1원 미만 코인)도 그대로 둔다', () => {
    const q = 987_654_321.123;
    // 소수 8자리를 담을 수 없는 크기라 그대로 둔다 (보유량 정리는 끝자리 오차 안에서 같으면 된다)
    expect(Math.abs(floorQuantity(q) - q) / q).toBeLessThan(3e-14);
    expect(Math.abs(normalizeQuantity(q) - q) / q).toBeLessThan(3e-14);
  });
});

describe('maxBuyAmount', () => {
  it('금액 + 수수료가 현금 안에 드는 가장 큰 정수', () => {
    expect(maxBuyAmount(10_000_000)).toBe(9_995_002);
    expect(maxBuyAmount(0)).toBe(0);
    expect(maxBuyAmount(1)).toBe(0);
  });

  it('하나 더 크면 현금을 넘는다', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1e10 }), (cash) => {
        const a = maxBuyAmount(cash);
        expect(a + feeOf(a)).toBeLessThanOrEqual(cash);
        expect(a + 1 + feeOf(a + 1)).toBeGreaterThan(cash);
      }),
    );
  });
});

describe('isMultipleOf', () => {
  it('호가 단위 배수를 부동소수 오차와 함께 판정한다', () => {
    expect(isMultipleOf(47_500_000, 1000)).toBe(true);
    expect(isMultipleOf(47_500_500, 1000)).toBe(false);
    expect(isMultipleOf(812.4, 0.1)).toBe(true);
    expect(isMultipleOf(0.0123, 0.0001)).toBe(true);
    expect(isMultipleOf(0.01234, 0.0001)).toBe(false);
  });
});
