import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@ontology-harness/contracts': fileURLToPath(
        new URL('../../shared/contracts/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/governance-observability': fileURLToPath(
        new URL('../../governance/observability/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/ui-governance': fileURLToPath(
        new URL('../../client/ui-governance/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/knowledge-base': fileURLToPath(
        new URL('../../knowledge/knowledge-base/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/ontology-modeling': fileURLToPath(
        new URL('../../ontology/modeling/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
