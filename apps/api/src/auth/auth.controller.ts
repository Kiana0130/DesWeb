import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';

import { CurrentUser, Public, RequireActiveDevice, Roles, TokenScopes } from '../common/auth/auth.decorators.js';
import {
  type AuthenticatedUser,
  DEVICE_ID_HEADER,
  REFRESH_COOKIE_NAME,
} from '../common/auth/auth.types.js';
import { getRequestId, type RequestWithId } from '../common/constants/request-id.constant.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import type { EnvConfig } from '../config/env.schema.js';
import { AuthService } from './auth.service.js';
import {
  LoginDto,
  LogoutDto,
  OwnerApprovalDto,
  RefreshTokenDto,
  SetOwnerPinDto,
} from './dto/auth.dto.js';
import { OwnerApprovalService } from './owner-approval.service.js';

type RequestWithCookies = RequestWithId & {
  cookies?: Record<string, string | undefined>;
};

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly ownerApprovalService: OwnerApprovalService,
    private readonly configService: ConfigService<EnvConfig, true>,
  ) {}

  private setRefreshCookie(res: Response, token: string): void {
    const isProduction = this.configService.get('NODE_ENV', { infer: true }) === 'production';
    const ttlDays = this.configService.get('REFRESH_TOKEN_TTL_DAYS', { infer: true });

    res.cookie(REFRESH_COOKIE_NAME, token, {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      path: '/api/v1/auth',
      maxAge: ttlDays * 24 * 60 * 60 * 1000,
    });
  }

  private clearRefreshCookie(res: Response): void {
    const isProduction = this.configService.get('NODE_ENV', { infer: true }) === 'production';
    res.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      path: '/api/v1/auth',
    });
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Login WEB_ADMIN atau POS Android',
    description:
      'Autentikasi akun OWNER (WEB_ADMIN) atau OWNER/CASHIER (POS). Perangkat POS baru otomatis terdaftar dengan status PENDING dan menerima token terbatas POS_PENDING. Tidak ada endpoint registrasi Owner publik.',
  })
  @ApiResponse({ status: 200, description: 'Login berhasil.' })
  @ApiResponse({ status: 401, description: 'Kredensial tidak valid.', type: ErrorResponseDto })
  @ApiResponse({
    status: 403,
    description: 'Role tidak sesuai kanal atau perangkat dicabut (DEVICE_REVOKED).',
    type: ErrorResponseDto,
  })
  @ApiResponse({ status: 429, description: 'Batas percobaan login terlampaui.', type: ErrorResponseDto })
  async login(
    @Body() dto: LoginDto,
    @Req() req: RequestWithCookies,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(dto);

    if (result.setRefreshCookie && result.refreshToken) {
      this.setRefreshCookie(res, result.refreshToken);
    }

    return {
      data: {
        accessToken: result.accessToken,
        expiresInSeconds: result.expiresInSeconds,
        tokenScope: result.tokenScope,
        ...(!result.setRefreshCookie && result.refreshToken
          ? { refreshToken: result.refreshToken }
          : {}),
        user: result.user,
        ...(result.device ? { device: result.device } : {}),
      },
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get('me')
  @TokenScopes('WEB_ADMIN', 'POS_PENDING', 'POS_ACTIVE')
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Informasi akun & status perangkat saat ini',
    description:
      'Diizinkan untuk WEB_ADMIN, POS_PENDING (polling status persetujuan Owner), dan POS_ACTIVE.',
  })
  @ApiResponse({ status: 200, description: 'Profil pengguna dan status perangkat.' })
  @ApiResponse({ status: 401, description: 'Token tidak valid atau kedaluwarsa.', type: ErrorResponseDto })
  async getMe(@CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithCookies) {
    const data = await this.authService.getMe(user);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post('session/upgrade')
  @HttpCode(HttpStatus.OK)
  @TokenScopes('POS_PENDING')
  @ApiBearerAuth('bearer')
  @ApiHeader({
    name: 'X-Device-Id',
    required: true,
    description: 'UUID v4 perangkat POS yang harus cocok dengan klaim token dan database',
  })
  @ApiOperation({
    summary: 'Upgrade sesi POS_PENDING menjadi POS_ACTIVE',
    description:
      'Setelah Owner mengaktifkan perangkat pada Website Admin, menukar JWT POS_PENDING menjadi JWT POS_ACTIVE dan menerbitkan refresh token terikat perangkat.',
  })
  @ApiResponse({ status: 200, description: 'Sesi berhasil ditingkatkan ke POS_ACTIVE.' })
  @ApiResponse({
    status: 403,
    description: 'Perangkat masih PENDING (DEVICE_NOT_ACTIVE) atau telah dicabut (DEVICE_REVOKED).',
    type: ErrorResponseDto,
  })
  async upgradeSession(@CurrentUser() user: AuthenticatedUser, @Req() req: RequestWithCookies) {
    const headerDeviceId = req.headers[DEVICE_ID_HEADER];
    const result = await this.authService.upgradePendingSession(
      user,
      typeof headerDeviceId === 'string' ? headerDeviceId : undefined,
    );

    return {
      data: {
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        expiresInSeconds: result.expiresInSeconds,
        tokenScope: result.tokenScope,
        user: result.user,
        device: result.device,
      },
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth('cm_refresh_token')
  @ApiHeader({
    name: 'X-Device-Id',
    required: false,
    description: 'Wajib untuk refresh sesi POS Android',
  })
  @ApiOperation({
    summary: 'Rotasi refresh token dan penerbitan access token baru',
    description:
      'Menerima refresh token dari HttpOnly cookie (WEB_ADMIN) atau body JSON (POS). Dilengkapi deteksi reuse yang mencabut seluruh rantai token bila token lama digunakan ulang.',
  })
  @ApiResponse({ status: 200, description: 'Token berhasil dirotasi.' })
  @ApiResponse({ status: 401, description: 'Refresh token tidak valid, kedaluwarsa, atau terdeteksi reuse.', type: ErrorResponseDto })
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Req() req: RequestWithCookies,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const rawCookie = cookies?.[REFRESH_COOKIE_NAME];
    const tokenFromCookie = typeof rawCookie === 'string' ? rawCookie : undefined;
    const refreshToken = dto.refreshToken ?? tokenFromCookie;
    const headerDeviceId = req.headers[DEVICE_ID_HEADER];

    const result = await this.authService.refresh(
      refreshToken,
      typeof headerDeviceId === 'string' ? headerDeviceId : undefined,
    );

    if (result.setRefreshCookie && result.refreshToken) {
      this.setRefreshCookie(res, result.refreshToken);
    }

    return {
      data: {
        accessToken: result.accessToken,
        expiresInSeconds: result.expiresInSeconds,
        tokenScope: result.tokenScope,
        ...(!result.setRefreshCookie && result.refreshToken
          ? { refreshToken: result.refreshToken }
          : {}),
        user: result.user,
        ...(result.device ? { device: result.device } : {}),
      },
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @TokenScopes('WEB_ADMIN', 'POS_PENDING', 'POS_ACTIVE')
  @ApiBearerAuth('bearer')
  @ApiCookieAuth('cm_refresh_token')
  @ApiOperation({
    summary: 'Logout dan pencabutan refresh token sesi aktif',
  })
  @ApiResponse({ status: 200, description: 'Logout berhasil.' })
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: LogoutDto,
    @Req() req: RequestWithCookies,
    @Res({ passthrough: true }) res: Response,
  ) {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const rawCookie = cookies?.[REFRESH_COOKIE_NAME];
    const tokenFromCookie = typeof rawCookie === 'string' ? rawCookie : undefined;
    await this.authService.logout(user, dto.refreshToken ?? tokenFromCookie);

    if (user.tokenScope === 'WEB_ADMIN') {
      this.clearRefreshCookie(res);
    }

    return {
      data: { loggedOut: true },
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Put('owner-pin')
  @Roles('OWNER')
  @TokenScopes('WEB_ADMIN')
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Atur atau ubah PIN persetujuan 6 digit khusus OWNER (OPEN-02)',
    description:
      'Memerlukan verifikasi ulang password akun OWNER aktif. PIN di-hash dengan Argon2id ke users.pin_hash dan dicatat di audit_logs tanpa pernah menyimpan atau mengembalikan PIN/hash.',
  })
  @ApiResponse({ status: 200, description: 'PIN Owner berhasil diatur.' })
  @ApiResponse({ status: 401, description: 'Password saat ini salah.', type: ErrorResponseDto })
  @ApiResponse({ status: 403, description: 'Bukan akun OWNER.', type: ErrorResponseDto })
  async setOwnerPin(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: SetOwnerPinDto,
    @Req() req: RequestWithCookies,
  ) {
    const data = await this.ownerApprovalService.setOwnerPin(actor, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post('owner-approval')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Roles('OWNER', 'CASHIER')
  @TokenScopes('POS_ACTIVE')
  @RequireActiveDevice()
  @ApiBearerAuth('bearer')
  @ApiHeader({
    name: 'X-Device-Id',
    required: true,
    description: 'UUID v4 perangkat POS aktif',
  })
  @ApiOperation({
    summary: 'Verifikasi PIN 6 digit Owner pada perangkat POS untuk persetujuan override harga (OPEN-02)',
    description:
      'Menerbitkan approvalToken sekali pakai berumur pendek terikat ke perangkat, kasir, satuan produk, dan harga target tanpa membuat sesi login Owner. Rate-limited ketat dan mencatat audit sukses maupun gagal.',
  })
  @ApiResponse({ status: 200, description: 'PIN valid; approvalToken diterbitkan.' })
  @ApiResponse({ status: 401, description: 'PIN Owner salah (INVALID_OWNER_PIN).', type: ErrorResponseDto })
  @ApiResponse({ status: 409, description: 'PIN Owner belum diatur (OWNER_PIN_NOT_SET).', type: ErrorResponseDto })
  @ApiResponse({ status: 429, description: 'Batas percobaan PIN terlampaui (RATE_LIMITED).', type: ErrorResponseDto })
  async ownerApproval(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: OwnerApprovalDto,
    @Req() req: RequestWithCookies,
  ) {
    const data = await this.ownerApprovalService.issueOwnerApprovalToken(actor, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}
