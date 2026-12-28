import {
  Body,
  Controller,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
import { CancelPaymentDto, RecordWebOrderPaymentDto } from './dto/payments.dto.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('Payments Ledger (Owner)')
@ApiBearerAuth('bearer')
@Roles('OWNER')
@TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
@Controller()
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('web-orders/:id/payments')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID v4 unik untuk pencatatan pembayaran/refund pesanan website',
  })
  @ApiOperation({
    summary: 'Catat pembayaran masuk (IN) atau refund keluar (OUT) untuk pesanan website (khusus OWNER, Idempotent)',
    description:
      'Mengunci baris web_orders FOR UPDATE untuk menolak overpayment (> total_amount) secara atomik dan menghitung ulang payment_status.',
  })
  @ApiResponse({ status: 201, description: 'Entri ledger pembayaran berhasil dicatat.' })
  @ApiResponse({
    status: 422,
    description: 'Overpayment (PAYMENT_EXCEEDS_ORDER_TOTAL) atau refund melebihi total bayar.',
    type: ErrorResponseDto,
  })
  async recordWebOrderPayment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers(IDEMPOTENCY_KEY_HEADER) idempotencyKey: string | undefined,
    @Body() dto: RecordWebOrderPaymentDto,
    @Req() req: RequestWithId,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.paymentsService.recordWebOrderPayment(actor, id, idempotencyKey, dto);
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

  @Patch('payments/:id/confirm')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID v4 unik untuk konfirmasi pembayaran PENDING',
  })
  @ApiOperation({
    summary: 'Konfirmasi pembayaran PENDING menjadi COMPLETED (khusus OWNER, Idempotent)',
  })
  @ApiResponse({ status: 200, description: 'Pembayaran dikonfirmasi dan payment_status diperbarui.' })
  @ApiResponse({ status: 409, description: 'Pembayaran bukan PENDING (INVALID_STATUS_TRANSITION).', type: ErrorResponseDto })
  @ApiResponse({ status: 422, description: 'Konfirmasi akan menyebabkan overpayment.', type: ErrorResponseDto })
  async confirmPayment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers(IDEMPOTENCY_KEY_HEADER) idempotencyKey: string | undefined,
    @Req() req: RequestWithId,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.paymentsService.confirmPendingPayment(actor, id, idempotencyKey);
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

  @Patch('payments/:id/cancel')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'UUID v4 opsional untuk pembatalan pembayaran PENDING',
  })
  @ApiOperation({
    summary: 'Batalkan pembayaran PENDING menjadi CANCELLED (khusus OWNER)',
    description: 'Ditolak 409 PAYMENT_IMMUTABLE apabila pembayaran sudah berstatus COMPLETED.',
  })
  @ApiResponse({ status: 200, description: 'Pembayaran PENDING berhasil dibatalkan.' })
  @ApiResponse({ status: 409, description: 'Pembayaran sudah COMPLETED (PAYMENT_IMMUTABLE).', type: ErrorResponseDto })
  async cancelPayment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers(IDEMPOTENCY_KEY_HEADER) idempotencyKey: string | undefined,
    @Body() dto: CancelPaymentDto,
    @Req() req: RequestWithId,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.paymentsService.cancelPendingPayment(actor, id, idempotencyKey, dto);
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
