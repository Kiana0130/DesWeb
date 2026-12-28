import {
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { OwnerApprovalService } from '../auth/owner-approval.service.js';
import type { EnvConfig } from '../config/env.schema.js';
import { ReconciliationService } from './reconciliation.service.js';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

/**
 * Menghitung milidetik menuju pukul 02:00:00 WITA (Asia/Makassar = UTC+8, tanpa DST).
 * 02:00 WITA == 18:00 UTC hari sebelumnya.
 */
function msUntilNextMakassar2Am(now: Date = new Date()): number {
  const witaOffsetMs = 8 * 60 * 60 * 1000;
  const witaNow = new Date(now.getTime() + witaOffsetMs);
  const nextRunWita = new Date(
    Date.UTC(
      witaNow.getUTCFullYear(),
      witaNow.getUTCMonth(),
      witaNow.getUTCDate(),
      2,
      0,
      0,
      0,
    ),
  );
  if (nextRunWita.getTime() <= witaNow.getTime()) {
    nextRunWita.setUTCDate(nextRunWita.getUTCDate() + 1);
  }
  return nextRunWita.getTime() - witaNow.getTime();
}

@Injectable()
export class ReconciliationScheduler implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(ReconciliationScheduler.name);
  private initialTimer: ReturnType<typeof setTimeout> | null = null;
  private dailyInterval: ReturnType<typeof setInterval> | null = null;
  private scheduled = false;
  private lastRunAt: string | null = null;
  private lastOverallStatus: 'PASSED' | 'MISMATCH' | 'ERROR' | null = null;
  private lastError: string | null = null;

  constructor(
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly reconciliationService: ReconciliationService,
    private readonly ownerApprovalService: OwnerApprovalService,
  ) {}

  onModuleInit(): void {
    const nodeEnv = this.configService.get('NODE_ENV', { infer: true });
    if (nodeEnv === 'test') {
      return;
    }

    const delayMs = msUntilNextMakassar2Am();
    this.initialTimer = setTimeout(() => {
      void this.runScheduledCheck();
      this.dailyInterval = setInterval(() => {
        void this.runScheduledCheck();
      }, TWENTY_FOUR_HOURS_MS);
      this.dailyInterval.unref();
    }, delayMs);
    this.initialTimer.unref();

    this.scheduled = true;
    this.logger.log({
      event: 'daily_stock_reconciliation_scheduled',
      timezone: 'Asia/Makassar',
      nextRunInMs: delayMs,
    });
  }

  getStatus() {
    return {
      scheduled: this.scheduled,
      timezone: 'Asia/Makassar',
      lastRunAt: this.lastRunAt,
      lastOverallStatus: this.lastOverallStatus,
      lastError: this.lastError,
    };
  }

  onApplicationShutdown(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.dailyInterval) {
      clearInterval(this.dailyInterval);
      this.dailyInterval = null;
    }
  }

  /**
   * Job terjadwal bersifat read-only: hanya mendeteksi & mencatat anomali ke audit_logs,
   * tidak pernah memanipulasi saldo stok atau ledger.
   */
  async runScheduledCheck(): Promise<void> {
    try {
      const [report, expiredApprovalTokensCleaned] = await Promise.all([
        this.reconciliationService.reconcile(),
        this.ownerApprovalService.cleanupExpiredConsumedTokens(),
      ]);
      this.lastRunAt = new Date().toISOString();
      this.lastOverallStatus = report.overallStatus;
      this.lastError = null;
      this.logger.log({
        event: 'daily_stock_reconciliation_completed',
        overallStatus: report.overallStatus,
        totalPoolsChecked: report.totalPoolsChecked,
        anomalousPools: report.anomalousPools,
        expiredApprovalTokensCleaned,
      });
    } catch (error: unknown) {
      this.lastRunAt = new Date().toISOString();
      this.lastOverallStatus = 'ERROR';
      this.lastError = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error({
        event: 'daily_stock_reconciliation_error',
        errorMessage: this.lastError,
      });
    }
  }
}
