import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@ontology-harness/contracts': fileURLToPath(
        new URL('./packages/shared/contracts/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/client-kit/browser': fileURLToPath(
        new URL('./packages/client/client-kit/src/browser-kit.ts', import.meta.url),
      ),
      '@ontology-harness/client-kit/testing': fileURLToPath(
        new URL('./packages/client/client-kit/src/testing.ts', import.meta.url),
      ),
      '@ontology-harness/client-kit': fileURLToPath(
        new URL('./packages/client/client-kit/src/index.ts', import.meta.url),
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
      '@ontology-harness/governance-observability': fileURLToPath(
        new URL('./packages/governance/observability/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/ui-governance': fileURLToPath(
        new URL('./packages/client/ui-governance/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/governance-observability-bundle': fileURLToPath(
        new URL('./packages/bundle/governance-observability/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/skill-management': fileURLToPath(
        new URL('./packages/skill/management/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/ui-skill': fileURLToPath(
        new URL('./packages/client/ui-skill/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/skill-management-bundle': fileURLToPath(
        new URL('./packages/bundle/skill-management/src/index.ts', import.meta.url),
      ),
      '@ontology-harness/evals': fileURLToPath(
        new URL('./packages/testing/evals/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['packages/*/*/tests/**/*.test.ts', 'platform/tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'lcov'],
      reportsDirectory: 'coverage',
      include: [
        'packages/*/*/src/**/*.ts',
        // 两域同构的 Client 打包脚本与两个组合包的可运行入口都纳入取数，避免只测一侧造成口径不对称
        'packages/client/ui-ontology/scripts/build-client.mjs',
        'packages/client/ui-knowledge/scripts/build-client.mjs',
        'packages/client/ui-governance/scripts/build-client.mjs',
        'packages/bundle/knowledge-base/scripts/e2e.mjs',
        'packages/bundle/ontology-harness/scripts/ui-demo.mjs',
        'packages/testing/evals/scripts/eval.mjs',
        'platform/lib/**/*.mjs',
        'platform/*.mjs',
      ],
      // 默认排除含 **/*{.,-}test.*，会把 S09 源码 search-test.ts / kb-search-test.ts 误判为测试文件；
      // include 已限定源码路径，这里只排除声明文件
      exclude: ['**/*.d.ts'],
      thresholds: {
        lines: 80,
        branches: 80,
        functions: 80,
        statements: 80,
      },
    },
  },
});
