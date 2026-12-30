import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@ontology-harness/contracts': fileURLToPath(
        new URL('./packages/shared/contracts/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/ontology-modeling': fileURLToPath(
        new URL('./packages/ontology/modeling/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/ui-ontology': fileURLToPath(
        new URL('./packages/client/ui-ontology/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/knowledge-base': fileURLToPath(
        new URL('./packages/knowledge/knowledge-base/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/ui-knowledge': fileURLToPath(
        new URL('./packages/client/ui-knowledge/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['packages/*/*/tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'lcov'],
      reportsDirectory: 'coverage',
      include: ['packages/*/*/src/**/*.ts'],
      thresholds: {
        lines: 80,
        branches: 80,
        functions: 80,
        statements: 80,
      },
    },
  },
});