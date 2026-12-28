import { Controller, Get, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, Roles, TokenScopes } from '../common/auth/auth.decorators.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { getRequestId, type RequestWithId } from '../common/constants/request-id.constant.js';
import {
  InventoryValuationQueryDto,
  PaginatedReportQueryDto,
  ReconciliationStatusQueryDto,
  ReportDateRangeQueryDto,
  SalesByProductQueryDto,
} from './dto/reports-query.dto.js';
import { ReportsService } from './reports.service.js';

@ApiTags('Reports (Owner Only)')
@ApiBearerAuth('bearer')
@Roles('OWNER')
@TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('sales-summary')
  @ApiOperation({
    summary: 'Ringkasan penjualan harian/mingguan/bulanan/rentang tanggal (WITA, khusus OWNER)',
  })
  @ApiOkResponse({ description: 'Ringkasan penjualan POS & pesanan web selesai.' })
  async getSalesSummary(@Query() query: ReportDateRangeQueryDto, @Req() req: RequestWithId) {
    const data = await this.reportsService.getSalesSummary(query);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get('sales-by-product')
  @ApiOperation({
    summary: 'Penjualan per produk dan satuan jual (multi-unit terpisah, khusus OWNER)',
  })
  @ApiOkResponse({ description: 'Daftar penjualan per produk & satuan dengan pagination.' })
  async getSalesByProduct(@Query() query: SalesByProductQueryDto, @Req() req: RequestWithId) {
    const result = await this.reportsService.getSalesByProduct(query);
    return {
      data: {
        range: result.range,
        items: result.items,
      },
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
        pagination: result.pagination,
      },
    };
  }

  @Get('sales-by-cashier')
  @ApiOperation({ summary: 'Penjualan, diskon, retur, dan refund per kasir (khusus OWNER)' })
  @ApiOkResponse({ description: 'Rekap kinerja transaksi per akun kasir.' })
  async getSalesByCashier(@Query() query: PaginatedReportQueryDto, @Req() req: RequestWithId) {
    const result = await this.reportsService.getSalesByCashier(query);
    return {
      data: {
        range: result.range,
        items: result.items,
      },
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
        pagination: result.pagination,
      },
    };
  }

  @Get('payments-cash-flow')
  @ApiOperation({
    summary: 'Laporan arus kas dan pembayaran dari ledger payments (IN/OUT, metode, status)',
  })
  @ApiOkResponse({ description: 'Ringkasan arus kas masuk/keluar per metode pembayaran.' })
  async getPaymentsCashFlow(@Query() query: ReportDateRangeQueryDto, @Req() req: RequestWithId) {
    const data = await this.reportsService.getPaymentsCashFlow(query);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get('hpp-gross-profit')
  @ApiOperation({
    summary: 'Estimasi HPP dan laba kotor berbasis MWA historical snapshot (khusus OWNER)',
  })
  @ApiOkResponse({ description: 'Perhitungan HPP & laba kotor konsisten POS + web selesai.' })
  async getHppGrossProfit(@Query() query: ReportDateRangeQueryDto, @Req() req: RequestWithId) {
    const data = await this.reportsService.getHppAndGrossProfit(query);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get('inventory-valuation')
  @ApiOperation({ summary: 'Valuasi persediaan per stock pool aktual (khusus OWNER)' })
  @ApiOkResponse({ description: 'Valuasi stok on-hand, reserved, available, dan nilai modal.' })
  async getInventoryValuation(
    @Query() query: InventoryValuationQueryDto,
    @Req() req: RequestWithId,
  ) {
    const result = await this.reportsService.getInventoryValuation(query);
    return {
      data: {
        totals: result.totals,
        items: result.items,
      },
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
        pagination: result.pagination,
      },
    };
  }

  @Get('reconciliation-status')
  @ApiOperation({ summary: 'Status rekonsiliasi ledger stok read-only & riwayat pemeriksaan' })
  @ApiOkResponse({ description: 'Status rekonsiliasi stok terbaru dan riwayat audit.' })
  async getReconciliationStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ReconciliationStatusQueryDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.reportsService.getReconciliationStatus(actor, query);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}
