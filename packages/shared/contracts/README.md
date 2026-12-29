# @ontology-harness/contracts

跨包契约包。所有枚举、字段口径、行为台账、权限台账、报表口径与错误码均逐条取自仓库根 `yaml/` 七模型，
是 Host 插件、Client 插件与组合包共同依赖的唯一契约层。

| 模块 | 内容 | yaml 来源 |
| --- | --- | --- |
| `enums.ts` | 元素类型、启用状态、模型状态、校验结论、版本状态、条目状态、分隔符常量 | M1 |
| `base-record.ts` | 默认字段 `id/createdAt/updatedAt/createdBy/updatedBy/flag`、`touchRecord`、`markDeleted`、`generateCode` | 工单架构约束 3 |
| `errors.ts` | `DomainError { code, message, details }`、`ERROR_CODES`、`isDomainError` | M1/M3 violationMessage |
| `behaviors.ts` | 14 条行为台账（FUNC-01~05/27/28、Q-01、B-01~B-06），含 ownerAggregate / requiredPermissions / syncTriggers | M2 |
| `permissions.ts` | ROLE-01、ROLE-AUTO-01 与 14 条权限 | M5 |
| `report-rep01.ts` | REP-01 参数 C01~C06、10 列结果列、排序与分页口径 | M7 |
| `events.ts` | `ONTOLOGY_RELEASE_INVALIDATED` 事件契约与 `InMemoryEventSink` | M2 B-06 |
| `dsh-contracts.ts` | DSH / Cordis 最小本地类型契约（`provide` / `tools.register` / `emit`、Client 与 Bundle 清单类型） | 工单架构约束 1 |

B-06 属 Agent 应用域（D4），本切片只声明事件契约，不做持久化。
`PERM-Q-06` 按 M5 登记，但 Q-06 不在本切片实现范围。

DSH 运行时未引入，`dsh-contracts.ts` 是兜底的结构化契约，**未在真实 DSH 运行时中装载验证**。

```bash
pnpm --filter @ontology-harness/contracts test
pnpm --filter @ontology-harness/contracts build
```
