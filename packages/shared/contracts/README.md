# @ontology-harness/contracts

跨包契约包。所有枚举、字段口径、行为台账、权限台账、报表口径与错误码均逐条取自仓库根 `yaml/` 七模型，
是 Host 插件、Client 插件与组合包共同依赖的唯一契约层。需求规格说明书 §5.2.1 中 yaml 未建模的增补口径
单独标注 `sourceRef` / `openItemRef`，与 yaml 建模内容严格区分。

| 模块 | 内容 | 来源 |
| --- | --- | --- |
| `enums.ts` | 元素类型、启用状态、模型状态、校验结论、版本状态、条目状态、分隔符常量 | M1 |
| `base-record.ts` | 默认字段 `id/createdAt/updatedAt/createdBy/updatedBy/flag`、`touchRecord`、`markDeleted`、`generateCode` | 工单架构约束 3 |
| `errors.ts` | `DomainError { code, message, details }`、`ERROR_CODES`、`isDomainError` | M1/M3 violationMessage |
| `behaviors.ts` | 14 条行为台账（FUNC-01~05/27/28、Q-01、B-01~B-06），含 ownerAggregate / requiredPermissions / syncTriggers | M2 |
| `permissions.ts` | ROLE-01、ROLE-AUTO-01 与 14 条权限，`findRole` / `permissionsOfRoles` | M5 |
| `report-rep01.ts` | REP-01 参数 C01~C06、10 列结果列与中文表头、排序与分页口径；§5.2.1 增补口径（见下） | M7 + 需求 §5.2.1 |
| `client-ui-contracts.ts` | Client 界面契约：屏幕/控件类型、I/O、选项集、控件映射与布局规则、表格列/对话框/分页/汇总贡献、`ClientScreenSpec` | MU + 工单架构约束 1 |
| `client-gateway.ts` | `OntologyClientGateway` 接口与全部视图/命令 DTO（模型、元素、校验、版本、资产查询、资产导出、YAML 导入导出） | UI 原型 S01~S04 |
| `agent-app-port.ts` | B-06 跨域端口 `AgentAppBindingPort`、`InvalidateBindingsCommand/Outcome`、默认实现 `EventOnlyAgentAppBindingPort` | M2 B-06 |
| `events.ts` | `ONTOLOGY_RELEASE_INVALIDATED` 事件契约与 `InMemoryEventSink` | M2 B-06 |
| `dsh-contracts.ts` | DSH / Cordis 最小本地类型契约（`provide` / `tools.register` / `emit`、Client 与 Bundle 清单类型） | 工单架构约束 1 |

## REP-01 需求增补口径（Slice 1 OPEN-01~04 闭环）

yaml REP-01 的 C01~C06 与 10 列结果列**原样保留不变**，增补项独立导出并携带 `openItemRef`：

| 导出 | 编号 | 口径 |
| --- | --- | --- |
| `REP01_SUPPLEMENT_KEYWORD` | OPEN-01 | 条件 `C01-S`，`modelKeyword` 对 `model.modelName` / `model.modelCode` 任一 LIKE 命中（`matchMode=ANY`） |
| `REP01_SUPPLEMENT_PARAMETERS` | OPEN-02 | 条件 `C07/C08`，`releasedFrom`/`releasedTo` 按 `MAX(release.releaseTime)` 过滤 |
| `REP01_SUMMARY_METRICS` | OPEN-03 | `totalModels` / `publishedModels` / `validationFailedModels`，基于过滤后全量结果集 |
| `REP01_EXPORT_FORMATS`、`REP01_COLUMN_LABELS`、`REP01_PAGE_SIZE_OPTIONS` | OPEN-04 | XLSX/CSV 格式与 MIME、10 列中文表头、每页 20/50/100 |

`REP01_SUPPLEMENT_SOURCE_REF = '需求规格说明书-V9 §5.2.1'`。

## 边界

B-06 属 Agent 应用域（D4）：本包只定义端口契约与默认的事件型实现（`EventOnlyAgentAppBindingPort`
发出 `ONTOLOGY_RELEASE_INVALIDATED` 并返回零计数），不做 Agent 应用持久化。
`PERM-Q-06` 按 M5 登记，但 Q-06 不在本切片实现范围。

DSH 运行时不引入硬依赖，`dsh-contracts.ts` 是兜底的结构化契约，形状按上游真实 seam 对齐：
`ToolDefinitionLike` 含 `output { schema, render }` 与异步 `execute`（`ToolRuntime.register` 要求），
`CordisContextLike` 含可选 `logger`，`ClientPluginManifest` 含上游必填 `platform` 与 `browserEntry`，
`BundleManifest` 登记「上游只读 `patch`，`id`/`plugins` 是自有台账」。
真实装载结论以根 `platform/` 的 smoke 证据为准，未通过前不宣称已验证。

```bash
pnpm --filter @ontology-harness/contracts test
pnpm --filter @ontology-harness/contracts build
```