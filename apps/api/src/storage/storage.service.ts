import { randomUUID } from 'node:crypto';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';

import type { EnvConfig } from '../config/env.schema.js';

export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_IMAGE_MIMES = new Map<
  string,
  { ext: 'jpg' | 'png' | 'webp'; contentType: string; sharpFormat: 'jpeg' | 'png' | 'webp' }
>([
  ['image/jpeg', { ext: 'jpg', contentType: 'image/jpeg', sharpFormat: 'jpeg' }],
  ['image/png', { ext: 'png', contentType: 'image/png', sharpFormat: 'png' }],
  ['image/webp', { ext: 'webp', contentType: 'image/webp', sharpFormat: 'webp' }],
]);

export interface UploadedImageResult {
  objectKey: string;
  contentType: string;
  sizeBytes: number;
}

function getS3StatusCode(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const metadata = (error as { $metadata?: { httpStatusCode?: unknown } }).$metadata;
  if (typeof metadata?.httpStatusCode === 'number') {
    return metadata.httpStatusCode;
  }
  return undefined;
}

function getS3ErrorName(error: unknown): string {
  if (!error || typeof error !== 'object') {
    return 'UnknownError';
  }
  const name = (error as { name?: unknown }).name;
  return typeof name === 'string' ? name : 'UnknownError';
}

function isBucketNotFoundError(error: unknown): boolean {
  const status = getS3StatusCode(error);
  const name = getS3ErrorName(error);
  return status === 404 || name === 'NotFound' || name === 'NoSuchBucket';
}

@Injectable()
export class StorageService implements OnApplicationShutdown {
  private readonly logger = new Logger(StorageService.name);
  private readonly client: S3Client;
  private readonly signingClient: S3Client;
  private readonly bucket: string;
  private readonly defaultSignedUrlTtlSeconds: number;
  private bucketEnsured = false;

  constructor(private readonly configService: ConfigService<EnvConfig, true>) {
    this.bucket = this.configService.get('S3_BUCKET', { infer: true });
    this.defaultSignedUrlTtlSeconds = this.configService.get('S3_SIGNED_URL_TTL_SECONDS', {
      infer: true,
    });

    const endpoint = this.configService.get('S3_ENDPOINT', { infer: true });
    const publicEndpoint = this.configService.get('S3_PUBLIC_ENDPOINT', { infer: true });
    const region = this.configService.get('S3_REGION', { infer: true });
    const forcePathStyle = this.configService.get('S3_FORCE_PATH_STYLE', { infer: true });
    const credentials = {
      accessKeyId: this.configService.get('S3_ACCESS_KEY', { infer: true }),
      secretAccessKey: this.configService.get('S3_SECRET_KEY', { infer: true }),
    };

    this.client = new S3Client({
      endpoint,
      region,
      forcePathStyle,
      credentials,
      maxAttempts: 2,
    });

    this.signingClient =
      publicEndpoint && publicEndpoint !== endpoint
        ? new S3Client({
            endpoint: publicEndpoint,
            region,
            forcePathStyle,
            credentials,
            maxAttempts: 1,
          })
        : this.client;
  }

  onApplicationShutdown(): void {
    this.client.destroy();
    if (this.signingClient !== this.client) {
      this.signingClient.destroy();
    }
  }

  getBucketName(): string {
    return this.bucket;
  }

  /**
   * Memastikan bucket privat tersedia secara idempotent (tidak pernah mengaktifkan akses publik/anonymous).
   */
  async ensureBucketExists(): Promise<void> {
    if (this.bucketEnsured) {
      return;
    }

    const abortController = new AbortController();
    const timer = setTimeout(() => abortController.abort(), 3_000);
    try {
      await this.client.send(
        new HeadBucketCommand({ Bucket: this.bucket }),
        { abortSignal: abortController.signal },
      );
      this.bucketEnsured = true;
    } catch (error: unknown) {
      if (isBucketNotFoundError(error)) {
        try {
          await this.client.send(
            new CreateBucketCommand({ Bucket: this.bucket }),
            { abortSignal: abortController.signal },
          );
          this.bucketEnsured = true;
          return;
        } catch (createError: unknown) {
          const name = getS3ErrorName(createError);
          if (name === 'BucketAlreadyOwnedByYou' || name === 'BucketAlreadyExists') {
            this.bucketEnsured = true;
            return;
          }
          this.logger.error(`Gagal membuat bucket object storage (error=${name})`);
          throw new InternalServerErrorException({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Object storage tidak tersedia saat ini.',
          });
        }
      }

      const name = getS3ErrorName(error);
      this.logger.error(`Gagal memverifikasi bucket object storage (error=${name})`);
      throw new InternalServerErrorException({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Object storage tidak tersedia saat ini.',
      });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Memeriksa kesiapan koneksi ke MinIO / S3-compatible object storage untuk readiness probe.
   * Tidak pernah mencetak credentials ke log.
   */
  async isHealthy(): Promise<boolean> {
    const abortController = new AbortController();
    const timer = setTimeout(() => abortController.abort(), 2_500);
    try {
      await this.client.send(
        new HeadBucketCommand({ Bucket: this.bucket }),
        { abortSignal: abortController.signal },
      );
      this.bucketEnsured = true;
      return true;
    } catch (error: unknown) {
      if (isBucketNotFoundError(error)) {
        try {
          await this.client.send(
            new CreateBucketCommand({ Bucket: this.bucket }),
            { abortSignal: abortController.signal },
          );
          this.bucketEnsured = true;
          return true;
        } catch (createError: unknown) {
          const name = getS3ErrorName(createError);
          if (name === 'BucketAlreadyOwnedByYou' || name === 'BucketAlreadyExists') {
            this.bucketEnsured = true;
            return true;
          }
          return false;
        }
      }
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Memvalidasi magic bytes gambar (JPEG/PNG/WebP, maks 5 MB), menghapus metadata/EXIF
   * melalui re-encoding sharp, lalu mengunggah dengan object key acak.
   */
  async processAndUploadProductImage(
    productId: string,
    rawBuffer: Buffer,
  ): Promise<UploadedImageResult> {
    if (!rawBuffer || rawBuffer.length === 0) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'File gambar tidak boleh kosong.',
      });
    }

    if (rawBuffer.length > MAX_PRODUCT_IMAGE_BYTES) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Ukuran gambar maksimal 5 MB.',
      });
    }

    const detected = await fileTypeFromBuffer(rawBuffer);
    if (!detected) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Format file tidak dikenali. Hanya JPEG, PNG, dan WebP yang diizinkan.',
      });
    }

    const spec = ALLOWED_IMAGE_MIMES.get(detected.mime);
    if (!spec) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: `Format file "${detected.mime}" tidak diizinkan. Hanya JPEG, PNG, dan WebP yang diizinkan.`,
      });
    }

    let sanitizedBuffer: Buffer;
    try {
      // Re-encoding penuh menghapus seluruh EXIF, GPS, XMP, dan ICC metadata sensitif.
      const pipeline = sharp(rawBuffer, { failOn: 'error', limitInputPixels: 25_000_000 }).rotate();
      if (spec.sharpFormat === 'jpeg') {
        sanitizedBuffer = await pipeline.jpeg({ quality: 85, mozjpeg: true }).toBuffer();
      } else if (spec.sharpFormat === 'png') {
        sanitizedBuffer = await pipeline.png({ compressionLevel: 8 }).toBuffer();
      } else {
        sanitizedBuffer = await pipeline.webp({ quality: 85 }).toBuffer();
      }
    } catch {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'File gambar rusak atau tidak dapat diproses.',
      });
    }

    await this.ensureBucketExists();

    const objectKey = `products/${productId}/${randomUUID()}.${spec.ext}`;
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: objectKey,
          Body: sanitizedBuffer,
          ContentType: spec.contentType,
          CacheControl: 'private, max-age=3600',
        }),
      );
    } catch (error: unknown) {
      this.logger.error(`Gagal mengunggah objek ke storage (error=${getS3ErrorName(error)})`);
      throw new InternalServerErrorException({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Gagal menyimpan foto produk ke object storage.',
      });
    }

    return {
      objectKey,
      contentType: spec.contentType,
      sizeBytes: sanitizedBuffer.length,
    };
  }

  /**
   * Menghapus objek secara idempotent dari bucket privat.
   */
  async deleteObject(objectKey: string): Promise<void> {
    if (!objectKey) {
      return;
    }

    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: objectKey,
        }),
      );
    } catch (error: unknown) {
      this.logger.warn(
        `Gagal menghapus objek storage key=${objectKey} (error=${getS3ErrorName(error)})`,
      );
      // eslint-disable-next-line preserve-caught-error -- avoid leaking S3 credentials
      throw new Error(`STORAGE_DELETE_FAILED:${getS3ErrorName(error)}`);
    }
  }

  /**
   * Membuat signed URL sementara untuk akses baca objek privat.
   * Signed URL tidak pernah disimpan ke database.
   */
  async getSignedObjectUrl(
    objectKey: string | null | undefined,
    expiresInSeconds?: number,
  ): Promise<string | null> {
    if (!objectKey) {
      return null;
    }

    const ttl = expiresInSeconds ?? this.defaultSignedUrlTtlSeconds;
    return getSignedUrl(
      this.signingClient,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
      }),
      { expiresIn: ttl },
    );
  }
}
