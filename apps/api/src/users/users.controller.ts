import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { CurrentUser, Roles, TokenScopes } from '../common/auth/auth.decorators.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { getRequestId, type RequestWithId } from '../common/constants/request-id.constant.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import { CreateCashierDto, UpdateUserDto } from './dto/users.dto.js';
import { UsersService } from './users.service.js';

@ApiTags('Users (Owner)')
@ApiBearerAuth('bearer')
@Roles('OWNER')
@TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @ApiOperation({ summary: 'Daftar akun Owner dan Cashier (khusus OWNER)' })
  @ApiResponse({ status: 200, description: 'Daftar akun tanpa hash password.' })
  @ApiResponse({ status: 403, description: 'Bukan OWNER.', type: ErrorResponseDto })
  async list(@Req() req: RequestWithId) {
    const data = await this.usersService.listUsers();
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post()
  @ApiOperation({
    summary: 'Buat akun CASHIER individual baru (khusus OWNER)',
    description: 'Tidak dapat membuat akun OWNER kedua melalui endpoint ini.',
  })
  @ApiResponse({ status: 201, description: 'Akun CASHIER berhasil dibuat.' })
  @ApiResponse({ status: 409, description: 'Username duplikat (DUPLICATE_USERNAME).', type: ErrorResponseDto })
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateCashierDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.usersService.createCashier(actor, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Perbarui nama, status aktif, atau reset password akun (khusus OWNER)',
    description:
      'Menonaktifkan akun atau mereset password otomatis mencabut seluruh refresh token aktif akun tersebut.',
  })
  @ApiResponse({ status: 200, description: 'Akun berhasil diperbarui.' })
  @ApiResponse({ status: 404, description: 'Akun tidak ditemukan.', type: ErrorResponseDto })
  async update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.usersService.updateUser(actor, id, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}
