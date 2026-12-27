import { Body, Controller, Get, Patch, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { CurrentUser, Public, Roles, TokenScopes } from '../common/auth/auth.decorators.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { getRequestId, type RequestWithId } from '../common/constants/request-id.constant.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import { UpdateStoreSettingsDto } from './dto/settings.dto.js';
import { SettingsService } from './settings.service.js';

@ApiTags('Settings (Owner)')
@ApiBearerAuth('bearer')
@Roles('OWNER')
@TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Membaca pengaturan toko dan kuota perangkat (khusus OWNER)' })
  @ApiResponse({ status: 200, description: 'Konfigurasi store_settings saat ini.' })
  async get(@Req() req: RequestWithId) {
    const data = await this.settingsService.getSettings();
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Patch()
  @ApiOperation({
    summary: 'Memperbarui profil toko dan kuota maksimal perangkat POS aktif (khusus OWNER)',
    description:
      'Perubahan maxActivePosDevices dikunci dengan row lock dan tidak boleh lebih kecil dari jumlah perangkat ACTIVE saat ini. Kebijakan OPEN-02/OPEN-03 tidak diubah.',
  })
  @ApiResponse({ status: 200, description: 'Pengaturan toko berhasil diperbarui.' })
  @ApiResponse({ status: 409, description: 'Kuota di bawah perangkat aktif.', type: ErrorResponseDto })
  async update(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: UpdateStoreSettingsDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.settingsService.updateSettings(actor, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}

@ApiTags('Public Storefront')
@Public()
@Controller('public/store-profile')
export class PublicStoreProfileController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  @ApiOperation({ summary: 'Profil toko publik untuk Website Pelanggan' })
  @ApiResponse({ status: 200, description: 'Profil toko publik.' })
  async getPublicProfile(@Req() req: RequestWithId) {
    const data = await this.settingsService.getPublicStoreProfile();
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}
