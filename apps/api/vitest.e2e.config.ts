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
