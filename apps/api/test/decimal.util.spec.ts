import { describe, expect, it } from 'vitest';

import {
  computeCostIdr,
  computeLineSubtotalIdr,
  computeMwaScaled4,
  computeTransferUnitCost4,
  computeUnitCostPerBase4,
  exceedsDiscountThreshold,
  formatScaled3,
  formatScaled4,
  isWholeScaled3,
  mulScaled3ToScaled3,
  parseScaled3,
  parseScaled4,
} from '../src/common/utils/decimal.util.js';
import { getMakassarDateKey, isSameMakassarOperationalDay } from '../src/common/utils/time.util.js';
import { computeRequestHash } from '../src/idempotency/idempotency.service.js';

describe('Decimal / MWA / Discount / Operational Time Utilities', () => {
  it('computes Moving Weighted Average accurately across repeated purchases without float drift', () => {
    // Purchase 1: 10 pcs @ Rp 2,500 => avg = 2500.0000
    const q0 = parseScaled3('0.000');
    const c0 = parseScaled4('0.0000');
    const q1 = parseScaled3('10.000');
    const c1 = computeUnitCostPerBase4(25_000, q1);
    expect(formatScaled4(c1)).toBe('2500.0000');
    const avg1 = computeMwaScaled4(q0, c0, q1, c1);
    expect(formatScaled4(avg1)).toBe('2500.0000');

    // Purchase 2: 20 pcs @ Rp 3,100 => ((10*2500) + (20*3100)) / 30 = 87000 / 30 = 2900.0000
    const q2 = parseScaled3('20.000');
    const c2 = computeUnitCostPerBase4(62_000, q2);
    const avg2 = computeMwaScaled4(q1, avg1, q2, c2);
    expect(formatScaled4(avg2)).toBe('2900.0000');

    // Purchase 3: 5 pcs @ Rp 3,250 => ((30*2900) + (5*3250)) / 35 = 103250 / 35 = 2950.0000
    const q3 = parseScaled3('5.000');
    const c3 = computeUnitCostPerBase4(16_250, q3);
    const avg3 = computeMwaScaled4(q1 + q2, avg2, q3, c3);
    expect(formatScaled4(avg3)).toBe('2950.0000');
  });

  it('computes package break transfer cost and fractional quantities accurately', () => {
    // 1 karton (cost 100,000) -> 40 bungkus => transfer cost 2,500.0000 / bks
    const transferCost = computeTransferUnitCost4(parseScaled4('100000.0000'), parseScaled3('40.000'));
    expect(formatScaled4(transferCost)).toBe('2500.0000');

    expect(formatScaled3(mulScaled3ToScaled3(parseScaled3('2.500'), parseScaled3('1.000')))).toBe('2.500');
    expect(isWholeScaled3(parseScaled3('2.000'))).toBe(true);
    expect(isWholeScaled3(parseScaled3('2.500'))).toBe(false);
    expect(computeCostIdr(parseScaled4('15.5000'), parseScaled3('1000.000'))).toBe(15_500);
    expect(computeLineSubtotalIdr(16_000, parseScaled3('0.500'))).toBe(8_000);
  });

  it('evaluates OPEN-03 discount threshold exactly without floating-point rounding bugs', () => {
    // Default price 20,000, threshold 5.00%
    expect(exceedsDiscountThreshold(20_000, 19_000, '5.00')).toBe(false); // exact 5%
    expect(exceedsDiscountThreshold(20_000, 18_999, '5.00')).toBe(true);  // 5.005% > 5%
    expect(exceedsDiscountThreshold(20_000, 18_000, '5.00')).toBe(true);  // 10% > 5%
    expect(exceedsDiscountThreshold(20_000, 21_000, '5.00')).toBe(false); // price increase
  });

  it('determines operational calendar day strictly in Asia/Makassar (UTC+8)', () => {
    // 2026-12-27T15:59:59Z = 2026-12-27 23:59:59 WITA
    // 2026-12-27T16:00:00Z = 2026-12-28 00:00:00 WITA (next operational day!)
    const beforeMidnightWita = new Date('2026-12-27T15:59:59.000Z');
    const afterMidnightWita = new Date('2026-12-27T16:00:00.000Z');

    expect(getMakassarDateKey(beforeMidnightWita)).toBe('2026-12-27');
    expect(getMakassarDateKey(afterMidnightWita)).toBe('2026-12-28');
    expect(isSameMakassarOperationalDay(beforeMidnightWita, afterMidnightWita)).toBe(false);
    expect(
      isSameMakassarOperationalDay(
        new Date('2026-12-27T01:00:00.000Z'),
        beforeMidnightWita,
      ),
    ).toBe(true);
  });

  it('computes deterministic canonical SHA-256 request hashes regardless of object key order', () => {
    const h1 = computeRequestHash({ b: 2, a: { y: 1, x: 0 } });
    const h2 = computeRequestHash({ a: { x: 0, y: 1 }, b: 2 });
    const h3 = computeRequestHash({ a: { x: 0, y: 2 }, b: 2 });

    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toHaveLength(64);
  });
});
