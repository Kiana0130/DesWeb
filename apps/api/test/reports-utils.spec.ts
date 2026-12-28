import { describe, expect, it } from 'vitest';

import { envSchema } from '../src/config/env.schema.js';
import {
  calculateHppAndGrossProfit,
  computeMarginPctString,
  getTodayWitaDateString,
  resolveWitaDateRange,
} from '../src/reports/reports.utils.js';

describe('Fase 6A — Reporting Utilities (WITA, HPP/MWA, Margin) & Production Env Hardening', () => {
  it('converts UTC timestamps cleanly to Asia/Makassar (WITA UTC+8) calendar dates', () => {
    // 2026-12-27 16:30 UTC == 2026-12-28 00:30 WITA
    expect(getTodayWitaDateString(new Date('2026-12-27T16:30:00.000Z'))).toBe('2026-12-28');
    // 2026-12-27 15:59 UTC == 2026-12-27 23:59 WITA
    expect(getTodayWitaDateString(new Date('2026-12-27T15:59:59.000Z'))).toBe('2026-12-27');
  });

  it('resolves daily, weekly, monthly, and explicit date ranges accurately in WITA', () => {
    const fixedNow = new Date('2026-12-28T04:00:00.000Z'); // 2026-12-28 12:00 WITA

    const daily = resolveWitaDateRange({ period: 'daily' }, fixedNow);
    expect(daily.fromDate).toBe('2026-12-28');
    expect(daily.toDate).toBe('2026-12-28');
    expect(daily.startUtc.toISOString()).toBe('2026-12-27T16:00:00.000Z');
    expect(daily.endUtcExclusive.toISOString()).toBe('2026-12-28T16:00:00.000Z');

    const weekly = resolveWitaDateRange({ period: 'weekly' }, fixedNow);
    expect(weekly.fromDate).toBe('2026-12-22');
    expect(weekly.toDate).toBe('2026-12-28');

    const monthly = resolveWitaDateRange({ period: 'monthly' }, fixedNow);
    expect(monthly.fromDate).toBe('2026-12-01');
    expect(monthly.toDate).toBe('2026-12-28');

    expect(() =>
      resolveWitaDateRange({ from: '2026-12-29', to: '2026-12-20' }, fixedNow),
    ).toThrow();
    expect(() =>
      resolveWitaDateRange({ from: '2025-01-01', to: '2026-12-28' }, fixedNow),
    ).toThrow();
  });

  it('calculates HPP, gross profit, and BigInt margin % accurately without floating-point drift', () => {
    const res = calculateHppAndGrossProfit({
      posGrossRevenueAfterDiscount: 200_000,
      posHistoricalCost: 150_000,
      posReturnRevenue: 40_000, // 20k good restock + 20k damaged no-restock
      posRestockedHistoricalCost: 15_000, // only good restock reverses COGS
      webFulfilledRevenue: 100_000,
      webFulfilledHistoricalCost: 70_000,
      webRefundOutCompleted: 0,
    });

    // POS net revenue = 160,000; POS net cost = 135,000; POS profit = 25,000
    expect(res.posNetRevenue).toBe(160_000);
    expect(res.posNetCost).toBe(135_000);
    expect(res.posGrossProfit).toBe(25_000);

    // Web net revenue = 100,000; Web cost = 70,000; Web profit = 30,000
    expect(res.webNetRevenue).toBe(100_000);
    expect(res.webNetCost).toBe(70_000);
    expect(res.webGrossProfit).toBe(30_000);

    // Combined = 260,000 revenue, 205,000 COGS, 55,000 profit => 55000/260000 = 21.15%
    expect(res.combinedNetRevenue).toBe(260_000);
    expect(res.combinedNetCost).toBe(205_000);
    expect(res.combinedGrossProfit).toBe(55_000);
    expect(res.grossMarginPct).toBe('21.15');
    expect(computeMarginPctString(0, 0)).toBe('0.00');
    expect(computeMarginPctString(-10_000, 100_000)).toBe('-10.00');
  });

  it('rejects insecure placeholder secrets, HTTP/localhost CORS, and default MinIO creds in production mode', () => {
    const baseProd = {
      NODE_ENV: 'production',
      HOST: '0.0.0.0',
      PORT: '3000',
      CORS_ORIGINS: 'https://toko.cahayamaspul.example',
      DATABASE_URL: 'postgresql://app:strongpass@db.internal:5432/cahaya_maspul',
      JWT_SECRET: '9f4a8d2c7b1e6045a3d8f2c1b9e04712839abcf0123456789abcdef012345678',
      S3_ENDPOINT: 'https://s3.cahayamaspul.example',
      S3_REGION: 'ap-southeast-1',
      S3_ACCESS_KEY: 'prod_storage_key_strong',
      S3_SECRET_KEY: 'prod_storage_secret_strong',
      S3_BUCKET: 'cahaya-maspul-media',
    };

    expect(envSchema.safeParse(baseProd).success).toBe(true);

    // Reject HTTP origin in production
    expect(
      envSchema.safeParse({ ...baseProd, CORS_ORIGINS: 'http://localhost:5173' }).success,
    ).toBe(false);

    // Reject wildcard origin
    expect(envSchema.safeParse({ ...baseProd, CORS_ORIGINS: '*' }).success).toBe(false);

    // Reject placeholder JWT_SECRET in production
    expect(
      envSchema.safeParse({
        ...baseProd,
        JWT_SECRET: 'change_me_dev_only_secret_at_least_32_chars',
      }).success,
    ).toBe(false);

    // Reject default minioadmin credentials in production
    expect(
      envSchema.safeParse({ ...baseProd, S3_ACCESS_KEY: 'minioadmin', S3_SECRET_KEY: 'minioadmin' })
        .success,
    ).toBe(false);
  });
});
