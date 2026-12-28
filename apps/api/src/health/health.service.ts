import { statfs } from 'node:fs/promises';
import {
  type BeforeApplicationShutdown,
  Injectable,
  type OnApplicationBootstrap,
  Optional,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';

import { DatabaseService } from '../database/database.service.js';
import { ReconciliationScheduler } from '../inventory/reconciliation.scheduler.js';
import { StorageService } from '../storage/storage.service.js';

export interface HealthStatusData {
  status: 'ok';
  check: 'live' | 'ready';
  uptimeSeconds: number;
  database?: 'up';
  storage?: 'up';
}

export interface DependencyReadinessStatus {
  database: boolean;
  storage: boolean;
}

@Injectable()
export class HealthService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private ready = false;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly storageService: StorageService,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  private resolveReconciliationScheduler(): ReconciliationScheduler | undefined {
    if (!this.moduleRef) return undefined;
    try {
      return this.moduleRef.get(ReconciliationScheduler, { strict: false });
    } catch {
      return undefined;
    }
  }

  onApplicationBootstrap(): void {
    this.ready = true;
  }

  beforeApplicationShutdown(): void {
    this.ready = false;
  }

  isReady(): boolean {
    return this.ready;
  }

  async checkDependencies(): Promise<DependencyReadinessStatus> {
    const [database, storage] = await Promise.all([
      this.databaseService.isHealthy(),
      this.storageService.isHealthy(),
    ]);
    return { database, storage };
  }

  getLiveness(): HealthStatusData {
    return {
      status: 'ok',
      check: 'live',
      uptimeSeconds: Number(process.uptime().toFixed(2)),
    };
  }

  getReadiness(): HealthStatusData {
    return {
      status: 'ok',
      check: 'ready',
      database: 'up',
      storage: 'up',
      uptimeSeconds: Number(process.uptime().toFixed(2)),
    };
  }

  async getOwnerMonitoringStatus() {
    const deps = await this.checkDependencies();
    const mem = process.memoryUsage();
    let disk: {
      availableMb: number;
      totalMb: number;
      usedPercent: number;
      warning: boolean;
    } | null = null;

    try {
      const fsStat = await statfs(process.cwd());
      const totalBytes = Number(fsStat.blocks) * Number(fsStat.bsize);
      const availBytes = Number(fsStat.bavail) * Number(fsStat.bsize);
      if (totalBytes > 0) {
        const usedPercent = Number((((totalBytes - availBytes) / totalBytes) * 100).toFixed(1));
        disk = {
          availableMb: Math.floor(availBytes / (1024 * 1024)),
          totalMb: Math.floor(totalBytes / (1024 * 1024)),
          usedPercent,
          warning: usedPercent >= 85,
        };
      }
    } catch {
      disk = null;
    }

    const healthy = deps.database && deps.storage && (!disk || !disk.warning);
    return {
      status: healthy ? 'ok' : 'degraded',
      uptimeSeconds: Number(process.uptime().toFixed(2)),
      dependencies: {
        database: deps.database ? 'up' : 'down',
        storage: deps.storage ? 'up' : 'down',
      },
      scheduledJobs: {
        dailyReconciliation: this.resolveReconciliationScheduler()?.getStatus() ?? {
          scheduled: false,
          timezone: 'Asia/Makassar',
          lastRunAt: null,
          lastOverallStatus: null,
          lastError: null,
        },
      },
      disk,
      memory: {
        rssMb: Math.round(mem.rss / (1024 * 1024)),
        heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
      },
    };
  }
}
