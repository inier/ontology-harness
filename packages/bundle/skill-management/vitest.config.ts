import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@ontology-harness/contracts': fileURLToPath(
        new URL('../../shared/contracts/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/skill-management': fileURLToPath(
        new URL('../../skill/management/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/ui-skill': fileURLToPath(
        new URL('../../client/ui-skill/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});