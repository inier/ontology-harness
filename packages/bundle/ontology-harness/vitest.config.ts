import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@ontology-harness/contracts': fileURLToPath(
        new URL('../../shared/contracts/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/ontology-modeling': fileURLToPath(
        new URL('../../ontology/modeling/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/ui-ontology': fileURLToPath(
        new URL('../../client/ui-ontology/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
