import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';

import { CurrentUser, Public, Roles, TokenScopes } from '../common/auth/auth.decorators.js';
import type { AuthenticatedUser } from '../common/auth/auth.types.js';
import { getRequestId, type RequestWithId } from '../common/constants/request-id.constant.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import { MAX_PRODUCT_IMAGE_BYTES } from '../storage/storage.service.js';
import {
  CreateProductCodeDto,
  CreateProductDto,
  CreateProductUnitDto,
  ListProductsQueryDto,
  UpdateProductCodeDto,
  UpdateProductDto,
  UpdateProductUnitDto,
} from './dto/products.dto.js';
import { ProductsService } from './products.service.js';

@ApiTags('Catalog — Products')
@ApiBearerAuth('bearer')
@Roles('OWNER')
@TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  @ApiOperation({ summary: 'Daftar produk katalog admin (khusus OWNER)' })
  @ApiResponse({ status: 200, description: 'Daftar produk dengan pagination, stock pools, satuan, dan signed URL gambar.' })
  async list(@Query() query: ListProductsQueryDto, @Req() req: RequestWithId) {
    const result = await this.productsService.listAdminProducts(query);
    return {
      data: result.items,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
        pagination: result.pagination,
      },
    };
  }

  @Post()
  @ApiOperation({
    summary: 'Buat produk baru beserta stock pool (saldo 0) dan satuan awal secara atomik (khusus OWNER)',
    description:
      'Semua stock pool awal dimulai dengan on_hand_qty=0, reserved_qty=0, avg_unit_cost=0, last_movement_seq=0. Pengisian stok awal dilakukan melalui modul inventaris pada Fase 2.',
  })
  @ApiResponse({ status: 201, description: 'Produk, stock pools, dan satuan awal berhasil dibuat.' })
  @ApiResponse({ status: 409, description: 'Slug atau SKU duplikat.', type: ErrorResponseDto })
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateProductDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.productsService.createProduct(actor, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Perbarui metadata produk (khusus OWNER)' })
  @ApiResponse({ status: 200, description: 'Produk berhasil diperbarui.' })
  @ApiResponse({ status: 404, description: 'Produk tidak ditemukan.', type: ErrorResponseDto })
  async update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.productsService.updateProduct(actor, id, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Hapus permanen (hard delete) produk yang belum pernah dipakai transaksi (khusus OWNER)',
    description:
      'Menghapus permanen produk beserta stock pools, satuan, barcode, foto MinIO, dan riwayat stok/harga awal apabila belum pernah dipakai di transaksi POS, pesanan website, atau pembelian. Jika sudah pernah bertransaksi, mengembalikan 409 PRODUCT_IN_USE.',
  })
  @ApiResponse({ status: 200, description: 'Produk berhasil dihapus permanen.' })
  @ApiResponse({ status: 404, description: 'Produk tidak ditemukan.', type: ErrorResponseDto })
  @ApiResponse({ status: 409, description: 'Produk sudah pernah dipakai transaksi.', type: ErrorResponseDto })
  async hardDelete(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithId,
  ) {
    const data = await this.productsService.hardDeleteProduct(actor, id);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post(':id/units')
  @ApiOperation({
    summary: 'Tambah satuan jual baru untuk produk (khusus OWNER)',
    description:
      'Composite FK PostgreSQL memastikan stockPoolId benar-benar milik produk yang sama.',
  })
  @ApiResponse({ status: 201, description: 'Satuan produk berhasil ditambahkan.' })
  @ApiResponse({ status: 400, description: 'Validasi atau composite FK gagal.', type: ErrorResponseDto })
  async createUnit(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateProductUnitDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.productsService.createProductUnit(actor, id, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post(':id/image')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: MAX_PRODUCT_IMAGE_BYTES,
        files: 1,
      },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'Foto produk (JPEG, PNG, WebP; maks 5 MB; EXIF dibersihkan otomatis)',
        },
      },
    },
  })
  @ApiOperation({ summary: 'Unggah atau ganti foto produk ke MinIO Object Storage (khusus OWNER)' })
  @ApiResponse({ status: 201, description: 'Foto produk berhasil diunggah dan dikembalikan sebagai signed URL.' })
  @ApiResponse({ status: 400, description: 'Format file tidak valid atau rusak.', type: ErrorResponseDto })
  @ApiResponse({ status: 413, description: 'Ukuran file melebihi batas 5 MB.', type: ErrorResponseDto })
  async uploadImage(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: { buffer?: Buffer } | undefined,
    @Req() req: RequestWithId,
  ) {
    if (!file || !file.buffer) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Field multipart "file" wajib diisi.',
      });
    }

    const data = await this.productsService.uploadProductImage(actor, id, file.buffer);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Delete(':id/image')
  @ApiOperation({ summary: 'Hapus foto produk dari database dan MinIO Object Storage (khusus OWNER)' })
  @ApiResponse({ status: 200, description: 'Foto produk berhasil dihapus.' })
  @ApiResponse({ status: 404, description: 'Produk tidak ditemukan.', type: ErrorResponseDto })
  async deleteImage(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithId,
  ) {
    const data = await this.productsService.deleteProductImage(actor, id);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}

@ApiTags('Catalog — Product Units & Price Histories')
@ApiBearerAuth('bearer')
@Roles('OWNER')
@TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
@Controller('product-units')
export class ProductUnitsController {
  constructor(private readonly productsService: ProductsService) {}

  @Patch(':unitId')
  @ApiOperation({
    summary: 'Perbarui satuan jual atau harga baku (khusus OWNER)',
    description:
      'Tidak mengizinkan pemindahan product_id/stock_pool_id. Perubahan harga wajib menyertakan reason dan otomatis mencatat price_histories + audit_logs secara atomik.',
  })
  @ApiResponse({ status: 200, description: 'Satuan produk berhasil diperbarui.' })
  @ApiResponse({ status: 400, description: 'Validasi gagal atau reason kosong saat mengubah harga.', type: ErrorResponseDto })
  async updateUnit(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('unitId', ParseUUIDPipe) unitId: string,
    @Body() dto: UpdateProductUnitDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.productsService.updateProductUnit(actor, unitId, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Get(':unitId/price-histories')
  @ApiOperation({ summary: 'Daftar riwayat perubahan harga baku (append-only, khusus OWNER)' })
  @ApiResponse({ status: 200, description: 'Riwayat harga terurut terbaru.' })
  async listPriceHistories(
    @Param('unitId', ParseUUIDPipe) unitId: string,
    @Req() req: RequestWithId,
  ) {
    const data = await this.productsService.listPriceHistories(unitId);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Post(':unitId/codes')
  @ApiOperation({
    summary: 'Daftarkan barcode pabrik atau generate QR internal untuk satuan produk (khusus OWNER)',
  })
  @ApiResponse({ status: 201, description: 'Kode berhasil dibuat.' })
  @ApiResponse({ status: 409, description: 'Kode aktif duplikat (DUPLICATE_CODE).', type: ErrorResponseDto })
  async createCode(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('unitId', ParseUUIDPipe) unitId: string,
    @Body() dto: CreateProductCodeDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.productsService.createProductCode(actor, unitId, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}

@ApiTags('Catalog — Product Codes')
@ApiBearerAuth('bearer')
@Roles('OWNER')
@TokenScopes('WEB_ADMIN', 'POS_ACTIVE')
@Controller('product-codes')
export class ProductCodesController {
  constructor(private readonly productsService: ProductsService) {}

  @Patch(':codeId')
  @ApiOperation({ summary: 'Perbarui kode atau status aktif barcode/QR (khusus OWNER)' })
  @ApiResponse({ status: 200, description: 'Kode produk berhasil diperbarui.' })
  @ApiResponse({ status: 409, description: 'Kode aktif duplikat (DUPLICATE_CODE).', type: ErrorResponseDto })
  async updateCode(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('codeId', ParseUUIDPipe) codeId: string,
    @Body() dto: UpdateProductCodeDto,
    @Req() req: RequestWithId,
  ) {
    const data = await this.productsService.updateProductCode(actor, codeId, dto);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Delete(':codeId')
  @ApiOperation({
    summary: 'Nonaktifkan barcode/QR produk (soft deactivation, khusus OWNER)',
    description: 'Menandai is_active = false tanpa menghapus baris historis. Kode nonaktif dapat didaftarkan ulang.',
  })
  @ApiResponse({ status: 200, description: 'Kode produk berhasil dinonaktifkan.' })
  async deactivateCode(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('codeId', ParseUUIDPipe) codeId: string,
    @Req() req: RequestWithId,
  ) {
    const data = await this.productsService.deactivateProductCode(actor, codeId);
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
@Controller('public/products')
export class PublicProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  @ApiOperation({
    summary: 'Katalog produk publik untuk website pelanggan',
    description:
      'Hanya mengembalikan produk aktif dalam kategori aktif beserta satuan dengan is_web_visible=true, ketersediaan real-time (on_hand_qty - reserved_qty), dan signed URL foto.',
  })
  @ApiResponse({ status: 200, description: 'Daftar produk aktif dengan pagination.' })
  async listPublic(@Query() query: ListProductsQueryDto, @Req() req: RequestWithId) {
    const result = await this.productsService.listPublicProducts(query);
    return {
      data: result.items,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
        pagination: result.pagination,
      },
    };
  }

  @Get(':idOrSlug')
  @ApiOperation({ summary: 'Detail produk publik berdasarkan UUID atau slug' })
  @ApiResponse({ status: 200, description: 'Detail produk aktif beserta satuan web.' })
  @ApiResponse({ status: 404, description: 'Produk tidak ditemukan atau nonaktif.', type: ErrorResponseDto })
  async getPublicDetail(@Param('idOrSlug') idOrSlug: string, @Req() req: RequestWithId) {
    const data = await this.productsService.getPublicProductDetail(idOrSlug);
    return {
      data,
      meta: {
        requestId: getRequestId(req),
        timestamp: new Date().toISOString(),
      },
    };
  }
}
