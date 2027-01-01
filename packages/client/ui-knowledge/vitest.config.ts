import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@ontology-harness/client-kit/browser': fileURLToPath(
        new URL('../client-kit/src/browser-kit.ts', import.meta.url),
      ),
      '@ontology-harness/client-kit/testing': fileURLToPath(
        new URL('../client-kit/src/testing.ts', import.meta.url),
      ),
      '@ontology-harness/client-kit': fileURLToPath(
        new URL('../client-kit/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/contracts': fileURLToPath(
        new URL('../../shared/contracts/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
