import {
  type BeforeApplicationShutdown,
  Injectable,
  type OnApplicationBootstrap,
} from '@nestjs/common';

import { DatabaseService } from '../database/database.service.js';

export interface HealthStatusData {
  status: 'ok';
  check: 'live' | 'ready';
  uptimeSeconds: number;
  database?: 'up';
}

@Injectable()
export class HealthService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private ready = false;

  constructor(private readonly databaseService: DatabaseService) {}

  onApplicationBootstrap(): void {
    this.ready = true;
  }

  beforeApplicationShutdown(): void {
    this.ready = false;
  }

  isReady(): boolean {
    return this.ready;
  }

  async isDatabaseReady(): Promise<boolean> {
    return this.databaseService.isHealthy();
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
      uptimeSeconds: Number(process.uptime().toFixed(2)),
    };
  }
}
