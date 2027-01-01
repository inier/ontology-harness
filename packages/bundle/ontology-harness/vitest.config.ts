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
      // 组合用例要驱动真实面板页组件与最小 hook 运行时，二者只经测试别名解析到源码
      '@ontology-harness/client-kit/testing': fileURLToPath(
        new URL('../../client/client-kit/src/testing.ts', import.meta.url),
      ),
      '@ontology-harness/client-kit': fileURLToPath(
        new URL('../../client/client-kit/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
