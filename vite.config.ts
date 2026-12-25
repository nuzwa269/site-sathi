import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import pkg from './package.json' with { type: 'json' };
export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  worker: { format: 'es' },
  build: { target: 'es2022', assetsInlineLimit: 0, sourcemap: false, chunkSizeWarningLimit: 900 },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  test: { environment: 'node', include: ['tests/**/*.test.{ts,tsx}'], testTimeout: 30000, setupFiles: ['tests/setup.ts'] },
});
