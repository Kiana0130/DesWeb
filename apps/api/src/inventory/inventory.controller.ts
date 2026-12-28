import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { CurrentUser, Roles, TokenScopes } from '../common/auth/auth.decorators.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { getRequestId, type RequestWithId } from '../common/constants/request-id.constant.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import {
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENT_REPLAYED_HEADER,
} from '../idempotency/idempotency.service.js';
import {
  CreatePurchaseDto,
  CreateStockPoolDto,
  ListMovementsQueryDto,
  OpeningBalanceDto,
  PackageBreakDto,
  ReconcileInventoryDto,
  StockAdjustmentDto,
  UpdateStockPoolDto,
} from './dto/inventory.dto.js';
import { InventoryService } from './inventory.service.js';
import { ReconciliationService } from './reconciliation.service.js';

@ApiTags('Inventory — Stock Pools')
@ApiBearerAuth('bearer')
@Roles('OWNER')
@TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
@Controller()
export class StockPoolsController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get('stock-pools')
  @ApiOperation({ summary: 'Daftar seluruh stock pool beserta status stok menipis (khusus OWNER)' })
  @ApiResponse({ status: 200, description: 'Daftar stock pools.' })
  async list(@Req() req: RequestWithId) {
    const data = await this.inventoryService.listStockPools();
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post('products/:id/stock-pools')
  @ApiOperation({ summary: 'Tambah stock pool baru untuk produk mode SEPARATE (khusus OWNER)' })
  @ApiResponse({ status: 201, description: 'Stock pool berhasil ditambahkan dengan saldo awal 0.' })
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) productId: string,
    @Body() dto: CreateStockPoolDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.inventoryService.createStockPool(actor, productId, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Patch('stock-pools/:poolId')
  @ApiOperation({
    summary: 'Perbarui nama, batas minimum, atau target stok pool (khusus OWNER)',
    description: 'Saldo on_hand/reserved tidak pernah dapat diubah langsung lewat endpoint ini.',
  })
  @ApiResponse({ status: 200, description: 'Stock pool berhasil diperbarui.' })
  async update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('poolId', ParseUUIDPipe) poolId: string,
    @Body() dto: UpdateStockPoolDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.inventoryService.updateStockPool(actor, poolId, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}

@ApiTags('Inventory — Engine, MWA & Reconciliation')
@ApiBearerAuth('bearer')
@Roles('OWNER')
@TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly reconciliationService: ReconciliationService,
  ) {}

  @Post('opening-balance')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID v4 unik untuk operasi opening balance',
  })
  @ApiOperation({ summary: 'Catat saldo awal dan modal awal stock pool (khusus OWNER, Idempotent)' })
  @ApiResponse({ status: 201, description: 'Opening balance berhasil dicatat.' })
  @ApiResponse({ status: 409, description: 'Konflik idempotency atau pool sudah bermutasi.', type: ErrorResponseDto })
  async openingBalance(
    @CurrentUser() actor: AuthenticatedUser,
    @Headers(IDEMPOTENCY_KEY_HEADER) idempotencyKey: string | undefined,
    @Body() dto: OpeningBalanceDto,
    @Req() req: RequestWithId,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.inventoryService.recordOpeningBalance(actor, idempotencyKey, dto);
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

  @Post('adjustments')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID v4 unik untuk operasi stock adjustment',
  })
  @ApiOperation({ summary: 'Catat penyesuaian stok masuk/keluar (khusus OWNER, Idempotent)' })
  @ApiResponse({ status: 201, description: 'Adjustment berhasil dicatat.' })
  async adjustment(
    @CurrentUser() actor: AuthenticatedUser,
    @Headers(IDEMPOTENCY_KEY_HEADER) idempotencyKey: string | undefined,
    @Body() dto: StockAdjustmentDto,
    @Req() req: RequestWithId,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.inventoryService.recordAdjustment(actor, idempotencyKey, dto);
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

  @Post('package-breaks')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID v4 unik untuk operasi pecah kemasan',
  })
  @ApiOperation({ summary: 'Pemecahan kemasan atomik antar 2 pool dari produk sama (khusus OWNER, Idempotent)' })
  @ApiResponse({ status: 201, description: 'Package break berhasil dicatat atomik.' })
  async packageBreak(
    @CurrentUser() actor: AuthenticatedUser,
    @Headers(IDEMPOTENCY_KEY_HEADER) idempotencyKey: string | undefined,
    @Body() dto: PackageBreakDto,
    @Req() req: RequestWithId,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.inventoryService.recordPackageBreak(actor, idempotencyKey, dto);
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

  @Get('movements')
  @ApiOperation({ summary: 'Riwayat ledger stock_movements terurut (khusus OWNER)' })
  @ApiResponse({ status: 200, description: 'Daftar mutasi stok dengan pagination.' })
  async listMovements(@Query() query: ListMovementsQueryDto, @Req() req: RequestWithId) {
    const result = await this.inventoryService.listMovements(query);
    return {
      data: result.items,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
        pagination: result.pagination,
      },
    };
  }

  @Get('low-stock')
  @ApiOperation({ summary: 'Daftar pool dengan availableQty <= minStockQty (khusus OWNER)' })
  async lowStock(@Req() req: RequestWithId) {
    const data = await this.inventoryService.getLowStock();
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get('shopping-list')
  @ApiOperation({ summary: 'Daftar belanja otomatis max(0, target - available) (khusus OWNER)' })
  async shoppingList(@Req() req: RequestWithId) {
    const data = await this.inventoryService.getShoppingList();
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post('reconcile')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Jalankan rekonsiliasi read-only ledger stok & reservasi web (khusus OWNER)',
    description:
      'Memeriksa pool baru (last_movement_seq=0), agregat SUM, sequence gap (COUNT/MIN/MAX/LAG), kontinuitas saldo & rantai biaya MWA, serta reservasi aktif web_orders tanpa memodifikasi saldo.',
  })
  @ApiResponse({ status: 200, description: 'Laporan rekonsiliasi stok.' })
  async reconcile(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: ReconcileInventoryDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.reconciliationService.reconcile(actor, dto?.stockPoolId);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}

@ApiTags('Inventory — Purchases')
@ApiBearerAuth('bearer')
@Roles('OWNER')
@TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
@Controller('purchases')
export class PurchasesController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  @ApiOperation({ summary: 'Daftar pembelian barang (khusus OWNER)' })
  async list(@Req() req: RequestWithId) {
    const data = await this.inventoryService.listPurchases();
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post()
  @ApiOperation({ summary: 'Buat draft pembelian barang baru (khusus OWNER)' })
  @ApiResponse({ status: 201, description: 'Draft pembelian berhasil dibuat.' })
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreatePurchaseDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.inventoryService.createPurchase(actor, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post(':id/receive')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID v4 unik untuk penerimaan pembelian',
  })
  @ApiOperation({ summary: 'Terima barang pembelian secara atomik + hitung ulang MWA (khusus OWNER, Idempotent)' })
  @ApiResponse({ status: 200, description: 'Pembelian diterima dan stok + MWA diperbarui.' })
  async receive(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers(IDEMPOTENCY_KEY_HEADER) idempotencyKey: string | undefined,
    @Req() req: RequestWithId,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.inventoryService.receivePurchase(actor, id, idempotencyKey);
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
