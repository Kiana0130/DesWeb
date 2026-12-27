import {
  type BeforeApplicationShutdown,
  Injectable,
  type OnApplicationBootstrap,
} from '@nestjs/common';

import { DatabaseService } from '../database/database.service.js';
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
  ) {}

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
}
