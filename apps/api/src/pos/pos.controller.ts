import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import {
  CurrentUser,
  RequireActiveDevice,
  Roles,
  TokenScopes,
} from '../common/auth/auth.decorators.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { getRequestId, type RequestWithId } from '../common/constants/request-id.constant.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import {
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENT_REPLAYED_HEADER,
} from '../idempotency/idempotency.service.js';
import {
  CreatePosSaleDto,
  CreateSaleReturnDto,
  ListPosSalesQueryDto,
  PosSyncCatalogQueryDto,
  ValidatePosCartDto,
} from './dto/pos.dto.js';
import { PosService } from './pos.service.js';

@ApiTags('POS Operations')
@ApiBearerAuth('bearer')
@Controller('pos')
export class PosController {
  constructor(private readonly posService: PosService) {}

  @Get('sync/catalog')
  @Roles('OWNER', 'CASHIER')
  @TokenScopes('POS_ACTIVE')
  @RequireActiveDevice()
  @ApiHeader({ name: 'X-Device-Id', required: true, description: 'UUID v4 perangkat POS aktif' })
  @ApiOperation({ summary: 'Delta sync katalog untuk cache SQLite aplikasi POS Android' })
  async syncCatalog(@Query() query: PosSyncCatalogQueryDto, @Req() req: RequestWithId) {
    const data = await this.posService.syncCatalog(query);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get('lookup/code/:code')
  @Roles('OWNER', 'CASHIER')
  @TokenScopes('POS_ACTIVE')
  @RequireActiveDevice()
  @ApiHeader({ name: 'X-Device-Id', required: true, description: 'UUID v4 perangkat POS aktif' })
  @ApiOperation({ summary: 'Lookup real-time barcode pabrik / QR internal -> tepat 1 product_unit' })
  @ApiResponse({ status: 200, description: 'Satuan produk ditemukan.' })
  @ApiResponse({ status: 404, description: 'Kode tidak ditemukan atau nonaktif.', type: ErrorResponseDto })
  async lookupCode(@Param('code') code: string, @Req() req: RequestWithId) {
    const data = await this.posService.lookupByCode(code);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post('cart/validate')
  @HttpCode(HttpStatus.OK)
  @Roles('OWNER', 'CASHIER')
  @TokenScopes('POS_ACTIVE')
  @RequireActiveDevice()
  @ApiHeader({ name: 'X-Device-Id', required: true, description: 'UUID v4 perangkat POS aktif' })
  @ApiOperation({
    summary: 'Validasi read-only draft keranjang POS (harga, stok, diskon & status approval Owner)',
  })
  async validateCart(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: ValidatePosCartDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.posService.validateCart(actor, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post('sales')
  @Roles('OWNER', 'CASHIER')
  @TokenScopes('POS_ACTIVE')
  @RequireActiveDevice()
  @ApiHeader({ name: 'X-Device-Id', required: true, description: 'UUID v4 perangkat POS aktif' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID v4 unik untuk checkout transaksi POS',
  })
  @ApiOperation({
    summary: 'Checkout final POS atomik (Two-Phase Idempotency, row locking, MWA, split payment)',
  })
  @ApiResponse({ status: 201, description: 'Transaksi POS selesai (payment_status = paid).' })
  @ApiResponse({ status: 403, description: 'Override harga memerlukan approval PIN Owner.', type: ErrorResponseDto })
  @ApiResponse({ status: 409, description: 'Stok tidak mencukupi atau konflik idempotency.', type: ErrorResponseDto })
  async checkoutSale(
    @CurrentUser() actor: AuthenticatedUser,
    @Headers(IDEMPOTENCY_KEY_HEADER) idempotencyKey: string | undefined,
    @Body() dto: CreatePosSaleDto,
    @Req() req: RequestWithId,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.posService.checkoutSale(actor, idempotencyKey, dto);
    if (result.replayed) {
      res.setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
    }
    res.status(result.statusCode);
    return {
      data: result.body,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get('sales')
  @Roles('OWNER', 'CASHIER')
  @TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
  @ApiOperation({ summary: 'Riwayat transaksi POS (CASHIER hanya melihat transaksi miliknya)' })
  async listSales(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListPosSalesQueryDto,
    @Req() req: RequestWithId,
  ) {
    const result = await this.posService.listSales(actor, query);
    return {
      data: result.items,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
        pagination: result.pagination,
      },
    };
  }

  @Get('sales/:id/receipt')
  @Roles('OWNER', 'CASHIER')
  @TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
  @ApiOperation({ summary: 'Payload struk digital & cetak ulang transaksi POS' })
  async getReceipt(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithId,
  ) {
    const data = await this.posService.getSaleReceipt(actor, id);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post('sales/:id/returns')
  @Roles('OWNER')
  @TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID v4 unik untuk eksekusi retur/reversal POS',
  })
  @ApiOperation({
    summary: 'Eksekusi REVERSAL, PARTIAL_RETURN, atau FULL_RETURN POS (khusus OWNER, OPEN-04, Idempotent)',
  })
  @ApiResponse({ status: 201, description: 'Retur/reversal dan refund berhasil dicatat atomik.' })
  @ApiResponse({ status: 422, description: 'Melanggar kebijakan OPEN-04 atau kuantitas/refund melebihi batas.', type: ErrorResponseDto })
  async createReturn(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers(IDEMPOTENCY_KEY_HEADER) idempotencyKey: string | undefined,
    @Body() dto: CreateSaleReturnDto,
    @Req() req: RequestWithId,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.posService.createSaleReturn(actor, id, idempotencyKey, dto);
    if (result.replayed) {
      res.setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
    }
    res.status(result.statusCode);
    return {
      data: result.body,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}
