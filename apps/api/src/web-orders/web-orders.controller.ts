import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';

import { CurrentUser, Public, Roles, TokenScopes } from '../common/auth/auth.decorators.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { getRequestId, type RequestWithId } from '../common/constants/request-id.constant.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import {
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENT_REPLAYED_HEADER,
} from '../idempotency/idempotency.service.js';
import {
  CreatePublicWebOrderDto,
  ListWebOrdersQueryDto,
  UpdateWebOrderStatusDto,
} from './dto/web-orders.dto.js';
import { WebOrdersService } from './web-orders.service.js';

@ApiTags('Public — Web Orders')
@Public()
@Controller('public/web-orders')
export class PublicWebOrdersController {
  constructor(private readonly webOrdersService: WebOrdersService) {}

  @Post()
  @UseGuards(ThrottlerGuard)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID v4 unik untuk pembuatan pesanan website',
  })
  @ApiOperation({
    summary: 'Ajukan pesanan ambil di toko dari website pelanggan (Public, Rate-limited, Idempotent)',
    description:
      'Membuat pesanan dengan order_status=baru, payment_status=unpaid, stock_reserved=false, dan cost snapshot=NULL.',
  })
  @ApiResponse({ status: 201, description: 'Pesanan website berhasil dibuat.' })
  @ApiResponse({ status: 429, description: 'Batas permintaan terlampaui.', type: ErrorResponseDto })
  async createPublicOrder(
    @Headers(IDEMPOTENCY_KEY_HEADER) idempotencyKey: string | undefined,
    @Body() dto: CreatePublicWebOrderDto,
    @Req() req: RequestWithId,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.webOrdersService.createPublicOrder(idempotencyKey, dto);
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

@ApiTags('Web Orders Management (Owner)')
@ApiBearerAuth('bearer')
@Roles('OWNER')
@TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
@Controller('web-orders')
export class WebOrdersController {
  constructor(private readonly webOrdersService: WebOrdersService) {}

  @Get()
  @ApiOperation({ summary: 'Daftar pesanan website beserta filter status & pembayaran (khusus OWNER)' })
  async list(@Query() query: ListWebOrdersQueryDto, @Req() req: RequestWithId) {
    const result = await this.webOrdersService.listOrders(query);
    return {
      data: result.items,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
        pagination: result.pagination,
      },
    };
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detail pesanan website beserta item, reservasi, dan ledger payments (khusus OWNER)' })
  async detail(@Param('id', ParseUUIDPipe) id: string, @Req() req: RequestWithId) {
    const data = await this.webOrdersService.getOrderDetail(id);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Patch(':id/status')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID v4 unik untuk setiap transisi status pesanan website',
  })
  @ApiOperation({
    summary: 'Ubah status pesanan website (WEB_ORDER_RESERVE / WEB_ORDER_RELEASE / WEB_ORDER_FULFILL, khusus OWNER, Idempotent)',
  })
  @ApiResponse({ status: 200, description: 'Status pesanan berhasil diperbarui secara atomik.' })
  @ApiResponse({ status: 409, description: 'Transisi tidak valid atau stok tidak mencukupi.', type: ErrorResponseDto })
  async updateStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers(IDEMPOTENCY_KEY_HEADER) idempotencyKey: string | undefined,
    @Body() dto: UpdateWebOrderStatusDto,
    @Req() req: RequestWithId,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.webOrdersService.updateOrderStatus(actor, id, idempotencyKey, dto);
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
