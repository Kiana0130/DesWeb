import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    env: {
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '3000',
      CORS_ORIGINS: 'http://localhost:5173',
      DATABASE_URL: 'postgresql://test_user:test_pass@127.0.0.1:5432/test_db',
      JWT_SECRET: 'test_only_jwt_secret_key_minimum_32_chars_long',
      JWT_ACCESS_TTL_SECONDS: '900',
      REFRESH_TOKEN_TTL_DAYS: '14',
      LOGIN_RATE_LIMIT_TTL_SECONDS: '60',
      LOGIN_RATE_LIMIT_MAX: '20',
      S3_ENDPOINT: 'http://127.0.0.1:9000',
      S3_REGION: 'us-east-1',
      S3_ACCESS_KEY: 'test_minio_user',
      S3_SECRET_KEY: 'test_minio_secret',
      S3_BUCKET: 'cahaya-maspul-test-media',
      S3_FORCE_PATH_STYLE: 'true',
      S3_SIGNED_URL_TTL_SECONDS: '900',
    },
    include: ['test/**/*.e2e-spec.ts'],
    exclude: ['node_modules/**', 'dist/**'],
  },
  plugins: [
    swc.vite({
      module: { type: 'es6' },
      jsc: {
        target: 'es2023',
        parser: {
          syntax: 'typescript',
          decorators: true,
        },
        transform: {
          legacyDecorator: true,
          decoratorMetadata: true,
        },
      },
    }),
  ],
});
