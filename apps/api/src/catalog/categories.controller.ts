import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { CurrentUser, Public, Roles, TokenScopes } from '../common/auth/auth.decorators.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { getRequestId, type RequestWithId } from '../common/constants/request-id.constant.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import { CategoriesService } from './categories.service.js';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/categories.dto.js';

@ApiTags('Catalog — Categories')
@ApiBearerAuth('bearer')
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Get()
  @Roles('OWNER', 'CASHIER')
  @TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
  @ApiHeader({
    name: 'X-Device-Id',
    required: false,
    description: 'Wajib saat dipanggil menggunakan token POS_ACTIVE',
  })
  @ApiOperation({ summary: 'Daftar seluruh kategori (OWNER & POS_ACTIVE)' })
  @ApiResponse({ status: 200, description: 'Daftar kategori terurut sort_order.' })
  async list(@Req() req: RequestWithId) {
    const data = await this.categoriesService.listAll();
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post()
  @Roles('OWNER')
  @TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
  @ApiOperation({ summary: 'Buat kategori baru (khusus OWNER)' })
  @ApiResponse({ status: 201, description: 'Kategori berhasil dibuat.' })
  @ApiResponse({ status: 403, description: 'Bukan OWNER.', type: ErrorResponseDto })
  @ApiResponse({ status: 409, description: 'Slug duplikat (DUPLICATE_SLUG).', type: ErrorResponseDto })
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateCategoryDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.categoriesService.create(actor, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Patch(':id')
  @Roles('OWNER')
  @TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
  @ApiOperation({
    summary: 'Perbarui kategori termasuk deaktivasi aman tanpa menghapus produk (khusus OWNER)',
  })
  @ApiResponse({ status: 200, description: 'Kategori berhasil diperbarui.' })
  @ApiResponse({ status: 404, description: 'Kategori tidak ditemukan.', type: ErrorResponseDto })
  @ApiResponse({ status: 409, description: 'Slug duplikat (DUPLICATE_SLUG).', type: ErrorResponseDto })
  async update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.categoriesService.update(actor, id, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}

@ApiTags('Public — Catalog')
@Public()
@Controller('public/categories')
export class PublicCategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Get()
  @ApiOperation({ summary: 'Daftar kategori aktif untuk website pelanggan' })
  @ApiResponse({ status: 200, description: 'Daftar kategori aktif terurut sort_order.' })
  async listPublic(@Req() req: RequestWithId) {
    const data = await this.categoriesService.listPublicActive();
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}
