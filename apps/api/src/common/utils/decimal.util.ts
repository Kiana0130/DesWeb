import { BadRequestException } from '@nestjs/common';

/**
 * Aritmetika desimal eksak berbasis BigInt (bebas galat floating-point):
 * - Scale 3 (`NUMERIC(14,3)`): kuantitas & faktor konversi (1.000 => 1000n)
 * - Scale 4 (`NUMERIC(16,4)`): biaya modal rata-rata per base_unit (15.5000 => 155000n)
 * - Scale 2 (`NUMERIC(5,2)`): persentase batas diskon kasir (5.00 => 500n)
 * - Nominal Rupiah: integer (`BIGINT`)
 */

export function parseScaled(value: string | number, scale: 2 | 3 | 4): bigint {
  const raw = typeof value === 'number' ? String(value) : value;
  const trimmed = raw.trim();
  const regex = new RegExp(`^(-)?(\\d+)(?:\\.(\\d{1,${scale}}))?$`);
  const match = regex.exec(trimmed);
  if (!match) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: `Format angka desimal (maks ${scale} desimal) tidak valid: "${raw}".`,
    });
  }
  const negative = Boolean(match[1]);
  const whole = BigInt(match[2]);
  const fracStr = (match[3] ?? '').padEnd(scale, '0');
  const frac = BigInt(fracStr);
  const factor = 10n ** BigInt(scale);
  const combined = whole * factor + frac;
  return negative ? -combined : combined;
}

export function formatScaled(scaled: bigint, scale: 2 | 3 | 4): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const factor = 10n ** BigInt(scale);
  const whole = abs / factor;
  const frac = (abs % factor).toString().padStart(scale, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${frac}`;
}

export const parseScaled2 = (value: string | number): bigint => parseScaled(value, 2);
export const parseScaled3 = (value: string | number): bigint => parseScaled(value, 3);
export const parseScaled4 = (value: string | number): bigint => parseScaled(value, 4);

export const formatScaled2 = (scaled: bigint): string => formatScaled(scaled, 2);
export const formatScaled3 = (scaled: bigint): string => formatScaled(scaled, 3);
export const formatScaled4 = (scaled: bigint): string => formatScaled(scaled, 4);

export function isWholeScaled3(scaled: bigint): boolean {
  return scaled % 1000n === 0n;
}

/**
 * Rounding half-up untuk hasil pembagian integer non-negatif.
 */
function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new Error('Denominator must be positive');
  }
  return (numerator + denominator / 2n) / denominator;
}

/**
 * Mengalikan dua nilai scale-3 dan membulatkan half-up ke scale-3:
 * contoh: qty (scale 3) * deduction_qty (scale 3) -> base_qty (scale 3)
 *         source_qty (scale 3) * conversion_factor (scale 3) -> target_qty (scale 3)
 */
export function mulScaled3ToScaled3(a3: bigint, b3: bigint): bigint {
  return divRoundHalfUp(a3 * b3, 1000n);
}

/**
 * Moving Weighted Average (MWA) dalam scale-4:
 * C_new = ((Q_old * C_old) + (Q_in * C_in)) / (Q_old + Q_in)
 * Jika Q_old == 0 dan Q_in > 0 => C_new = C_in.
 */
export function computeMwaScaled4(
  qOld3: bigint,
  cOld4: bigint,
  qIn3: bigint,
  cIn4: bigint,
): bigint {
  const totalQ3 = qOld3 + qIn3;
  if (totalQ3 <= 0n) {
    return 0n;
  }
  if (qOld3 <= 0n) {
    return cIn4;
  }
  const numerator = qOld3 * cOld4 + qIn3 * cIn4;
  return divRoundHalfUp(numerator, totalQ3);
}

/**
 * Biaya modal per satuan dasar (scale-4) dari total biaya pembelian (integer IDR) dan baseQty (scale-3):
 * unit_cost_per_base = lineTotalCost / (baseQty3 / 1000)
 * Dalam scale-4: lineTotalCost * 10_000_000 / baseQty3
 */
export function computeUnitCostPerBase4(lineTotalCostIdr: number, baseQty3: bigint): bigint {
  if (lineTotalCostIdr < 0 || baseQty3 <= 0n) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Biaya total harus >= 0 dan kuantitas dasar harus > 0.',
    });
  }
  return divRoundHalfUp(BigInt(lineTotalCostIdr) * 10_000_000n, baseQty3);
}

/**
 * Biaya modal transfer untuk package break:
 * C_transfer = C_src / conversion_factor
 */
export function computeTransferUnitCost4(sourceAvgCost4: bigint, conversionFactor3: bigint): bigint {
  if (sourceAvgCost4 < 0n || conversionFactor3 <= 0n) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Biaya sumber harus >= 0 dan conversion factor harus > 0.',
    });
  }
  return divRoundHalfUp(sourceAvgCost4 * 1000n, conversionFactor3);
}

/**
 * Estimasi biaya modal dalam integer Rupiah:
 * ROUND(avg_unit_cost (scale 4) * qty (scale 3))
 */
export function computeCostIdr(avgUnitCost4: bigint, baseQty3: bigint): number {
  const prod = avgUnitCost4 * baseQty3; // scale 10^7
  return Number(divRoundHalfUp(prod, 10_000_000n));
}

/**
 * Subtotal baris dalam integer Rupiah:
 * ROUND(unitPrice (IDR) * qty (scale 3))
 */
export function computeLineSubtotalIdr(unitPriceIdr: number, qty3: bigint): number {
  return Number(divRoundHalfUp(BigInt(unitPriceIdr) * qty3, 1000n));
}

/**
 * Mengevaluasi apakah diskon efektif melebihi batas maxDiscountPct (scale-2, mis. "5.00"):
 * discount_pct = (defaultPrice - finalPrice) / defaultPrice * 100
 * discount_pct > maxPct  <=>  (defaultPrice - finalPrice) * 10_000 > defaultPrice * maxPct2
 * Bebas floating-point 100%.
 */
export function exceedsDiscountThreshold(
  defaultPriceIdr: number,
  finalPriceIdr: number,
  maxDiscountPct: string,
): boolean {
  if (finalPriceIdr >= defaultPriceIdr) {
    return false;
  }
  const maxPct2 = parseScaled2(maxDiscountPct);
  const discountDiff = BigInt(defaultPriceIdr - finalPriceIdr);
  return discountDiff * 10_000n > BigInt(defaultPriceIdr) * maxPct2;
}
