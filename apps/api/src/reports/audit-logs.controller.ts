import { Controller, Get, Param, ParseUUIDPipe, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { Roles, TokenScopes } from '../common/auth/auth.decorators.js';
import { getRequestId, type RequestWithId } from '../common/constants/request-id.constant.js';
import { AuditLogQueryDto } from './dto/reports-query.dto.js';
import { ReportsService } from './reports.service.js';

/**
 * Audit Log Viewer read-only khusus OWNER.
 * Tidak menyediakan endpoint POST/PATCH/PUT/DELETE karena audit_logs bersifat append-only immutable.
 */
@ApiTags('Audit Logs (Owner Read-Only)')
@ApiBearerAuth('bearer')
@Roles('OWNER')
@TokenScopes('WEB_ADMIN')
@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get()
  @ApiOperation({ summary: 'Daftar audit log dengan filter & pagination (khusus OWNER)' })
  @ApiOkResponse({ description: 'Daftar event audit log.' })
  async listAuditLogs(@Query() query: AuditLogQueryDto, @Req() req: RequestWithId) {
    const result = await this.reportsService.listAuditLogs(query);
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
  @ApiOperation({ summary: 'Detail satu entri audit log (khusus OWNER)' })
  @ApiOkResponse({ description: 'Detail lengkap event audit log.' })
  async getAuditLogDetail(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: RequestWithId,
  ) {
    const data = await this.reportsService.getAuditLogDetail(id);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}
