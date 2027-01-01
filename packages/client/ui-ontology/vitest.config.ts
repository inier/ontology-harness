import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // 别名按前缀匹配：/browser、/testing 子路径必须排在裸包名之前
    alias: {
      '@ontology-harness/contracts': fileURLToPath(
        new URL('../../shared/contracts/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/client-kit/browser': fileURLToPath(
        new URL('../client-kit/src/browser-kit.ts', import.meta.url),
      ),
      '@ontology-harness/client-kit/testing': fileURLToPath(
        new URL('../client-kit/src/testing.ts', import.meta.url),
      ),
      '@ontology-harness/client-kit': fileURLToPath(
        new URL('../client-kit/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});