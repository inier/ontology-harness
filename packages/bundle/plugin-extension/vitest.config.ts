import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@ontology-harness/contracts': fileURLToPath(
        new URL('../../shared/contracts/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/plugin-extension': fileURLToPath(
        new URL('../../plugin/extension/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/ui-plugin': fileURLToPath(
        new URL('../../client/ui-plugin/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
