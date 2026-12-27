import {
  type BeforeApplicationShutdown,
  Injectable,
  type OnApplicationBootstrap,
} from '@nestjs/common';

export interface HealthStatusData {
  status: 'ok';
  check: 'live' | 'ready';
  uptimeSeconds: number;
}

@Injectable()
export class HealthService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private ready = false;

  onApplicationBootstrap(): void {
    this.ready = true;
  }

  beforeApplicationShutdown(): void {
    this.ready = false;
  }

  isReady(): boolean {
    return this.ready;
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
      uptimeSeconds: Number(process.uptime().toFixed(2)),
    };
  }
}
