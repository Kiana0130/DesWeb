import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, Roles, TokenScopes } from '../common/auth/auth.decorators.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { getRequestId, type RequestWithId } from '../common/constants/request-id.constant.js';
import {
  CreateShoppingNoteDto,
  ListShoppingNotesQueryDto,
  UpdateShoppingNoteDto,
} from './dto/shopping-notes.dto.js';
import { ShoppingNotesService } from './shopping-notes.service.js';

@ApiTags('Shopping Notes (Kulakan)')
@ApiBearerAuth('bearer')
@Controller('shopping-notes')
export class ShoppingNotesController {
  constructor(private readonly service: ShoppingNotesService) {}

  @Get()
  @Roles('OWNER', 'CASHIER')
  @TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
  @ApiOperation({
    summary: 'Daftar belanja kulakan bersama (Bengalon, Sangatta, Sales/Agen)',
  })
  @ApiOkResponse({ description: 'Daftar catatan belanja berhasil diambil.' })
  async list(@Query() query: ListShoppingNotesQueryDto, @Req() req: RequestWithId) {
    const data = await this.service.list(query);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post()
  @Roles('OWNER', 'CASHIER')
  @TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Tambah catatan barang mau habis ke daftar belanja kulakan',
  })
  async create(
    @Body() dto: CreateShoppingNoteDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    const data = await this.service.create(dto, actor);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Patch(':id')
  @Roles('OWNER', 'CASHIER')
  @TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
  @ApiOperation({
    summary: 'Perbarui atau centang sudah dibeli pada catatan belanja kulakan',
  })
  async update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateShoppingNoteDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: RequestWithId,
  ) {
    const data = await this.service.update(id, dto, actor);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Delete(':id')
  @Roles('OWNER')
  @TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
  @ApiOperation({
    summary: 'Hapus satu catatan belanja kulakan (khusus OWNER)',
  })
  async remove(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: RequestWithId,
  ) {
    const data = await this.service.remove(id);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post('clear-bought')
  @Roles('OWNER')
  @TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Bersihkan seluruh item belanja yang sudah dicentang selesai (khusus OWNER)',
  })
  async clearBought(@Req() req: RequestWithId) {
    const data = await this.service.clearBought();
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}
