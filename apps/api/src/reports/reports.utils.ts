import { BadRequestException } from '@nestjs/common';

export type ReportPeriodType = 'daily' | 'weekly' | 'monthly' | 'range';

export interface ResolvedWitaRange {
  timezone: 'Asia/Makassar';
  period: ReportPeriodType;
  fromDate: string; // YYYY-MM-DD (WITA)
  toDate: string; // YYYY-MM-DD (WITA)
  startUtc: Date; // inclusive
  endUtcExclusive: Date; // exclusive
  bucketUnit: 'day' | 'week' | 'month';
}

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const WITA_OFFSET_MS = 8 * 60 * 60 * 1000;

/**
 * Mengembalikan tanggal hari ini (YYYY-MM-DD) menurut zona waktu Asia/Makassar (WITA, UTC+8).
 */
export function getTodayWitaDateString(now: Date = new Date()): string {
  const wita = new Date(now.getTime() + WITA_OFFSET_MS);
  const y = wita.getUTCFullYear();
  const m = String(wita.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wita.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function parseStrictWitaDate(raw: string, fieldName: string): string {
  const trimmed = raw.trim();
  if (!DATE_ONLY_REGEX.test(trimmed)) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: `Parameter "${fieldName}" harus berformat YYYY-MM-DD (WITA).`,
    });
  }
  const [y, m, d] = trimmed.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: `Tanggal "${raw}" pada parameter "${fieldName}" tidak valid.`,
    });
  }
  return trimmed;
}

/**
 * Mengonversi filter tanggal/periode WITA (Asia/Makassar, UTC+08:00 tanpa DST)
 * menjadi rentang UTC `[startUtc, endUtcExclusive)` yang ramah index PostgreSQL.
 */
export function resolveWitaDateRange(
  params: { period?: ReportPeriodType; from?: string; to?: string },
  now: Date = new Date(),
): ResolvedWitaRange {
  const todayWita = getTodayWitaDateString(now);
  const hasExplicitDates = Boolean(params.from?.trim() || params.to?.trim());
  const period: ReportPeriodType = params.period ?? (hasExplicitDates ? 'range' : 'daily');

  let fromDate: string;
  let toDate: string;

  if (hasExplicitDates) {
    fromDate = params.from?.trim()
      ? parseStrictWitaDate(params.from, 'from')
      : parseStrictWitaDate(params.to!, 'to');
    toDate = params.to?.trim() ? parseStrictWitaDate(params.to, 'to') : fromDate;
  } else if (period === 'daily') {
    fromDate = todayWita;
    toDate = todayWita;
  } else if (period === 'weekly') {
    toDate = todayWita;
    fromDate = addDaysToDateString(todayWita, -6);
  } else if (period === 'monthly') {
    toDate = todayWita;
    fromDate = `${todayWita.slice(0, 8)}01`;
  } else {
    toDate = todayWita;
    fromDate = addDaysToDateString(todayWita, -29);
  }

  if (fromDate > toDate) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Tanggal awal (from) tidak boleh melebihi tanggal akhir (to).',
    });
  }

  // Batas maksimal 366 hari per query untuk mencegah beban agregasi berlebih
  const startUtc = new Date(`${fromDate}T00:00:00.000+08:00`);
  const nextDayAfterTo = addDaysToDateString(toDate, 1);
  const endUtcExclusive = new Date(`${nextDayAfterTo}T00:00:00.000+08:00`);
  const diffDays = Math.round((endUtcExclusive.getTime() - startUtc.getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays > 366) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Rentang tanggal laporan maksimal 366 hari per permintaan.',
    });
  }

  const bucketUnit: 'day' | 'week' | 'month' =
    period === 'monthly' && diffDays > 62
      ? 'month'
      : period === 'weekly' && diffDays > 45
        ? 'week'
        : 'day';

  return {
    timezone: 'Asia/Makassar',
    period,
    fromDate,
    toDate,
    startUtc,
    endUtcExclusive,
    bucketUnit,
  };
}

/**
 * Menghitung persentase margin kotor dalam string 2 desimal (mis. "24.50")
 * secara eksak menggunakan BigInt tanpa floating-point.
 */
export function computeMarginPctString(grossProfitIdr: number, netRevenueIdr: number): string {
  if (netRevenueIdr <= 0) {
    return '0.00';
  }
  const negative = grossProfitIdr < 0;
  const absProfit = BigInt(Math.abs(grossProfitIdr));
  const rev = BigInt(netRevenueIdr);
  // basis points (scale 2): ROUND(absProfit * 10000 / rev)
  const scaled = (absProfit * 10_000n + rev / 2n) / rev;
  const whole = scaled / 100n;
  const frac = (scaled % 100n).toString().padStart(2, '0');
  return `${negative && scaled > 0n ? '-' : ''}${whole.toString()}.${frac}`;
}

/**
 * Formula HPP & Laba Kotor konsisten (POS bersih + Web Orders selesai).
 */
export interface HppCalculationInput {
  posGrossRevenueAfterDiscount: number;
  posHistoricalCost: number;
  posReturnRevenue: number;
  posRestockedHistoricalCost: number;
  webFulfilledRevenue: number;
  webFulfilledHistoricalCost: number;
  webRefundOutCompleted: number;
}

export interface HppCalculationResult {
  posNetRevenue: number;
  posNetCost: number;
  posGrossProfit: number;
  webNetRevenue: number;
  webNetCost: number;
  webGrossProfit: number;
  combinedNetRevenue: number;
  combinedNetCost: number;
  combinedGrossProfit: number;
  grossMarginPct: string;
}

export function calculateHppAndGrossProfit(input: HppCalculationInput): HppCalculationResult {
  const posNetRevenue = input.posGrossRevenueAfterDiscount - input.posReturnRevenue;
  const posNetCost = Math.max(0, input.posHistoricalCost - input.posRestockedHistoricalCost);
  const posGrossProfit = posNetRevenue - posNetCost;

  const webNetRevenue = input.webFulfilledRevenue - input.webRefundOutCompleted;
  const webNetCost = input.webFulfilledHistoricalCost;
  const webGrossProfit = webNetRevenue - webNetCost;

  const combinedNetRevenue = posNetRevenue + webNetRevenue;
  const combinedNetCost = posNetCost + webNetCost;
  const combinedGrossProfit = combinedNetRevenue - combinedNetCost;

  return {
    posNetRevenue,
    posNetCost,
    posGrossProfit,
    webNetRevenue,
    webNetCost,
    webGrossProfit,
    combinedNetRevenue,
    combinedNetCost,
    combinedGrossProfit,
    grossMarginPct: computeMarginPctString(combinedGrossProfit, combinedNetRevenue),
  };
}
