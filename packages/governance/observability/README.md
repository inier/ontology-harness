# @ontology-harness/governance-observability

治理观测域（工单 10012 Slice 9 后续增强）Host 服务插件包：

- **六项可重算治理指标**（GOV-01）：本体规模、置信度分布、知识保鲜、拦截统计、待处理缺口、版本漂移，全部由 D1/D2/D4 端口快照与治理台账实时聚合，不落库、不随机。
- **知识保鲜编排**（GOV-02）：经共享端口 `KnowledgeFreshnessReadPort` 读取/扫描/校验/入队刷新/执行刷新任务；D2 未装配时诚实降级。
- **纠错记忆台账**（GOV-03/GOV-01）：待复核/生效/停用三态，确定性分词检索与复用决策（`CorrectionMemoryReusePort` 供检索/拒答链消费），JSON 文件仓储可跨进程重载。
- **REP-SUPP-S9 报表导出**（GOV-04）：`REP-SUPP-S9-01` 治理总览、`REP-SUPP-S9-02` 知识保鲜清单、`REP-SUPP-S9-03` 纠错记忆台账，支持 CSV（UTF-8 BOM + CRLF）与最小 OOXML XLSX，零第三方导出依赖。

## 指标公式与降级口径

| metricId | 名称 | 公式 | 数据路径 |
| --- | --- | --- | --- |
| `ontology-scale` | 本体规模 | 模型总数 `modelCount` | D1 `GovernanceOntologyReadPort` |
| `confidence-distribution` | 置信度分布 | 已标注/未标注置信度桶的人数（`labeled`/`unlabeled` 分母实时重算） | D2 快照 `confidenceBuckets` |
| `freshness` | 知识保鲜 | `staleRatio = (待刷新 + 已过期) / 已标注资产数`（未标注不进分母，round4） | D2 快照 `staleAssetCount`/`labeledAssetCount` |
| `interception` | 拦截统计 | 权限守卫实际拒绝次数 `unauthorizedCount` + 拒答策略命中次数 | 治理守卫 + D4 拒答端口 |
| `pending-gaps` | 待处理缺口 | 待复核纠错记忆数 + 待刷新/已过期资产数 + 本体校验不通过数 | 治理台账 + D1/D2 快照 |
| `version-drift` | 版本漂移 | 绑定发布版本与模型当前可用版本不一致的应用数 | D1 快照 + D4 应用绑定端口 |

降级口径（诚实记 0 并标注 `implementedInSlice=false` 与 `degradationReason`，在 `notes` 中同步说明）：

- D1 本体只读端口未装配：本体规模、校验缺口按 0 降级；
- D2 知识保鲜端口未装配：保鲜、置信度、漂移指标按 0 降级，`REP-SUPP-S9-02` 导出报 `PRECONDITION_FAILED`；
- D4 应用能力绑定/拒答策略尚未在 Slice 9 落地（缺省不可用端口）：受影响应用数与拒答次数按 0 降级，对应子项 `implementedInSlice=false`。

## 端口与依赖边界

只依赖 `@ontology-harness/contracts` 的共享端口接口（C-03），不 import 其他域内部实现：

- `GovernanceOntologyReadPort`：D1 适配器 `GovernanceOntologyReadAdapter`（位于 `packages/ontology/modeling`）；
- `KnowledgeFreshnessReadPort`：D2 适配器 `KnowledgeFreshnessAdapter`（位于 `packages/knowledge/knowledge-base`）；
- `GovernanceAppBindingReadPort` / `GovernanceRefusalReadPort`：D4 端口，缺省用不可用端口占位；
- 真实组合装配在组合包 `packages/bundle/governance-observability`。

## Host 插件与工具

- 插件入口 `createGovernancePlugin(config)` / 默认导出：`ctx.provide('governanceObservability', api)`，注入 `['tools']` 后注册 6 个工具并输出注册日志，同时向 cordis 贡献 Typert Remote 门面 `GovernanceRemoteController`。
- 工具清单（`ctx.tools.register`）：`gov_dashboard_query`、`gov_freshness_list`、`gov_report_export`、`gov_correction_save`、`gov_correction_query`、`gov_correction_reuse`；输出经 `renderGovernanceToolValue` 走 lossless-JSON 契约。
- Remote 门面：namespace `governanceObservability`，10 个方法与 actor 逐字对应 `GovernanceClientGateway`；DomainError 在边界转 `RemoteError` 保留 code/message/details 并挂 `cause`；`lib/typert.host.js` / `lib/typert.remote-client.js` 由构建期 Typert 生成管线产出，本包不手写生成物。

## 权限与行为台账

增补台账（`@ontology-harness/contracts` `supplement-ledger.ts`）：

| 行为 | 权限 | 类型 | 说明 |
| --- | --- | --- | --- |
| GOV-01 | PERM-GOV-01 | 查询 | 治理总览/保鲜清单/纠错记忆查询（REP-SUPP-S9-01） |
| GOV-02 | PERM-GOV-02 | 命令 | 失鲜标记、刷新任务入队、刷新执行 |
| GOV-03 | PERM-GOV-03 | 命令 | 纠错记忆保存、纠错记忆停用与复用 |
| GOV-04 | PERM-GOV-04 | 查询 | 治理报表导出（REP-SUPP-S9-01/02/03） |

角色授权：`ROLE-01`（GOV-01/02/04）、`ROLE-02`（全部四项）、`ROLE-03`（GOV-01/04）、`ROLE-04`（GOV-01/03/04）。

## 存储

- 默认 JSON 文件仓储 `data/governance-observability.json`（`createJsonFileGovernanceStore`）：写操作在 `MemoryGovernanceStore.transaction` 快照回滚内执行，成功后经临时文件原子 rename 落盘，进程重启可恢复。
- `GovernanceStore` 仅承载纠错记忆台账；指标与报表全部实时重算，不存计算结果。

## 评测夹具

`eval/governance-fixtures.json` 提供治理观测域确定性评测夹具（共 3 组：指标聚合含 D4 降级、知识保鲜扫描与刷新、纠错记忆检索复用），
供后续工单 10011 的评测 runner 消费；本包测试只校验夹具结构与口径一致性，不内置 runner。
