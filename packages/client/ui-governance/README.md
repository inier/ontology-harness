# @ontology-harness/ui-governance

治理观测域 Client 界面插件（`ui-governance`）。贡献一级导航 `governance`（order 60）与三屏：

| 屏幕 | 类型 | 说明 | 行为权限 |
| --- | --- | --- | --- |
| `frmGovernanceDashboard` | `LIST_MAINTENANCE` | 治理观测总览六项可重算指标与降级说明 | GOV-01 / GOV-02 / GOV-04 |
| `frmKnowledgeFreshnessList` | `QUERY_LIST` | 知识保鲜清单、保鲜扫描、刷新任务与导出 | GOV-01 / GOV-02 / GOV-04 |
| `frmCorrectionMemoryList` | `LIST_MAINTENANCE` | 纠错记忆新增/查询/停用/复用测试与导出 | GOV-01 / GOV-03 / GOV-04 |

- 权限走 `PERM-GOV-01..04` 增补台账，角色授权由 Host 守卫复核。
- 浏览器入口经 Typert Remote 命名空间 `governanceObservability` 调 Host 服务；Remote 调用不 reject，统一按 `RemoteResultLike.ok` 折成 `DomainError` 并保留 Host 中文原文。
- `scripts/build-client.mjs` 打包 `src/client.ts` 为 `lib/client.js`，把 `@ontology-harness/governance-observability/remote` 内联到同一 Bundle；该生成物由自测步 Typert 管线产出。
- `dsh.client` 声明平台 web 与 7 个官方 inject；`ontologyHarness.client` 登记菜单 `menu-governance` 与三屏清单。

## 开发与验证

```bash
pnpm --filter @ontology-harness/ui-governance typecheck
pnpm --filter @ontology-harness/ui-governance test
pnpm --filter @ontology-harness/ui-governance build:client
```
