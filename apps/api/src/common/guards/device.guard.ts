import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { eq } from 'drizzle-orm';
import type { Request } from 'express';

import { DRIZZLE_DB } from '../../database/database.constants.js';
import type { DrizzleDb } from '../../database/database.provider.js';
import * as schema from '../../database/schema/index.js';
import { IS_PUBLIC_KEY, REQUIRE_ACTIVE_DEVICE_KEY } from '../auth/auth.decorators.js';
import { type AuthenticatedUser, DEVICE_ID_HEADER } from '../auth/auth.types.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class DeviceGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const user = request.user;
    if (!user) {
      return false;
    }

    const requireActiveDevice = this.reflector.getAllAndOverride<boolean>(
      REQUIRE_ACTIVE_DEVICE_KEY,
      [context.getHandler(), context.getClass()],
    );

    const mustValidateActivePosDevice = requireActiveDevice || user.tokenScope === 'POS_ACTIVE';
    if (!mustValidateActivePosDevice) {
      return true;
    }

    if (!user.deviceId) {
      throw new ForbiddenException({
        code: 'DEVICE_NOT_ACTIVE',
        message: 'Endpoint ini memerlukan perangkat POS yang aktif.',
      });
    }

    const headerDeviceIdentifier = request.headers[DEVICE_ID_HEADER];
    if (
      typeof headerDeviceIdentifier !== 'string' ||
      !UUID_REGEX.test(headerDeviceIdentifier.trim())
    ) {
      throw new ForbiddenException({
        code: 'DEVICE_NOT_ACTIVE',
        message: 'Header X-Device-Id wajib berisi UUID perangkat yang valid.',
      });
    }

    const [device] = await this.db
      .select({
        id: schema.devices.id,
        deviceIdentifier: schema.devices.deviceIdentifier,
        status: schema.devices.status,
      })
      .from(schema.devices)
      .where(eq(schema.devices.id, user.deviceId))
      .limit(1);

    if (!device) {
      throw new ForbiddenException({
        code: 'DEVICE_REVOKED',
        message: 'Perangkat POS tidak terdaftar atau telah dicabut.',
      });
    }

    if (device.status === 'REVOKED') {
      throw new ForbiddenException({
        code: 'DEVICE_REVOKED',
        message: 'Akses perangkat POS ini telah dicabut oleh Owner.',
      });
    }

    if (device.deviceIdentifier.toLowerCase() !== headerDeviceIdentifier.trim().toLowerCase()) {
      throw new ForbiddenException({
        code: 'DEVICE_NOT_ACTIVE',
        message: 'Header X-Device-Id tidak cocok dengan perangkat sesi.',
      });
    }

    if (device.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'DEVICE_NOT_ACTIVE',
        message: 'Perangkat POS belum disetujui oleh Owner.',
      });
    }

    return true;
  }
}
