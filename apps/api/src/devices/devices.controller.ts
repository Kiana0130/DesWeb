import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { CurrentUser, Roles, TokenScopes } from '../common/auth/auth.decorators.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { getRequestId, type RequestWithId } from '../common/constants/request-id.constant.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import { DevicesService } from './devices.service.js';

@ApiTags('Devices (Owner)')
@ApiBearerAuth('bearer')
@Roles('OWNER')
@TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
@Controller('devices')
export class DevicesController {
  constructor(private readonly devicesService: DevicesService) {}

  @Get()
  @ApiOperation({ summary: 'Daftar perangkat POS dan ringkasan kuota aktif (khusus OWNER)' })
  @ApiResponse({ status: 200, description: 'Daftar perangkat dan informasi kuota.' })
  async list(@Req() req: RequestWithId) {
    const data = await this.devicesService.listDevices();
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Aktifkan perangkat POS PENDING menjadi ACTIVE (khusus OWNER)',
    description:
      'Memeriksa kuota max_active_pos_devices secara atomik dengan row lock pada store_settings.',
  })
  @ApiResponse({ status: 200, description: 'Perangkat berhasil diaktifkan.' })
  @ApiResponse({
    status: 409,
    description: 'Kuota perangkat aktif penuh (DEVICE_LIMIT_REACHED) atau transisi status tidak valid.',
    type: ErrorResponseDto,
  })
  async activate(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithId,
  ) {
    const data = await this.devicesService.activateDevice(actor, id);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cabut akses perangkat POS menjadi REVOKED (khusus OWNER)',
    description:
      'Langsung mencabut seluruh refresh token aktif perangkat tersebut dan memblokir akses lewat DeviceGuard.',
  })
  @ApiResponse({ status: 200, description: 'Perangkat berhasil dicabut.' })
  async revoke(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithId,
  ) {
    const data = await this.devicesService.revokeDevice(actor, id);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}
