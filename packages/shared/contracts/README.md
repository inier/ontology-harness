# @ontology-harness/contracts

跨包契约包。所有枚举、字段口径、行为台账、权限台账、报表口径与错误码均逐条取自仓库根 `yaml/` 七模型，
是 Host 插件、Client 插件与组合包共同依赖的唯一契约层。需求规格说明书（§5.2.1 / §5.2.2 / §5.2.6 等）中
yaml 未建模或口径不同的增补项单独标注 `sourceRef` / `openItemRef`，与 yaml 建模内容严格区分。

| 模块 | 内容 | 来源 |
| --- | --- | --- |
| `enums.ts` | 元素类型、启用状态、模型状态、校验结论、版本状态、条目状态、知识库/文档状态、文档类型、接入类型、对象实例与链接实例状态、任务状态、技能状态/调用策略/来源类型、分隔符常量 | M1 + 需求 §2.2.7 |
| `base-record.ts` | 默认字段 `id/createdAt/updatedAt/createdBy/updatedBy/flag`、`touchRecord`、`markDeleted`、`generateCode` | 工单架构约束 3 |
| `errors.ts` | `DomainError { code, message, details }`、`ERROR_CODES`（含 INV-18/INV-19、REF-10/REF-11、INV-11/INV-12、R02、技能格式三码、EVO-01~03 与制品两码）、`isDomainError` | M1/M3 violationMessage + SUPP-D1-EVO |
| `behaviors.ts` | 38 条行为台账（D1 14 条 + D2 17 条 + D3 7 条：FUNC-12~16/30、Q-03），含 ownerAggregate / requiredPermissions / syncTriggers | M2 |
| `permissions.ts` | ROLE-01/02/03/04、ROLE-AUTO-01/02/03 与 38 条权限，`findRole` / `permissionsOfRoles`（ROLE-04 本切片只登记 PERM-Q-03） | M5 |
| `report-rep01.ts` | REP-01 参数 C01~C06、10 列结果列与中文表头、排序与分页口径；§5.2.1 增补口径（见下） | M7 + 需求 §5.2.1 |
| `report-rep02.ts` | REP-02 参数 C01~C06、11 列结果列与中文表头、排序与分页口径；§5.2.2 增补口径 | M7 + 需求 §5.2.2 |
| `report-rep06.ts` | REP-06 参数 C01~C06、11 列结果列与中文表头、J01~J05 关联、linkAgg 预聚合、排序与分页；§5.2.6 增补口径（见下） | M7 + 需求 §5.2.6 |
| `client-ui-contracts.ts` | Client 界面契约：屏幕/控件类型、I/O、选项集、控件映射与布局规则、表格列/对话框/分页/汇总贡献、`ClientScreenSpec`、`ClientScreenSupplement`（挂既有宿主屏幕的增补区） | MU + 工单架构约束 1 + SUPP-D1-EVO |
| `client-gateway.ts` | `OntologyClientGateway` 接口与全部视图/命令 DTO（模型、元素、校验、版本、资产查询、资产导出、YAML 导入导出） | UI 原型 S01~S04 |
| `knowledge-client-gateway.ts` | `KnowledgeClientGateway` 接口与知识库域视图/命令 DTO（知识库、数据源、文档、分块、解析/抽取/作废任务、REP-02 查询导出、REP-06 图谱查询导出、检索测试） | UI 原型 S05~S10 |
| `agent-app-port.ts` | B-06 跨域端口 `AgentAppBindingPort`、`InvalidateBindingsCommand/Outcome`、默认实现 `EventOnlyAgentAppBindingPort` | M2 B-06 |
| `knowledge-base-port.ts` | LJ-07 知识库侧端口 `KnowledgeBaseBindingPort`、默认实现 `EventOnlyKnowledgeBaseBindingPort` | M2 B-06 / M3 R-04 |
| `agent-app-binding-query-port.ts` | R-01 只读查询端口 `AgentAppBindingQueryPort`、绑定/应用状态投影枚举、默认实现 `EmptyAgentAppBindingQueryPort` | M3 R-01 + M1 D4 属性 |
| `ontology-extraction-port.ts` | B-09 抽取输入端口 `OntologyExtractionSchemaPort`、`ExtractionSchemaSnapshot`、默认实现 `UnavailableExtractionSchemaPort` | M2 B-09 + M3 R-05 |
| `ontology-model-query-port.ts` | Q-06 J02 模型名称只读端口 `OntologyModelQueryPort`、默认实现 `EmptyOntologyModelQueryPort`（LEFT JOIN 缺失落 null） | M7 REP-06 J02 |
| `events.ts` | `ONTOLOGY_RELEASE_INVALIDATED` 事件契约与 `InMemoryEventSink` | M2 B-06 |
| `knowledge-events.ts` | `KnowledgeDomainEvent` 联合（LJ-07 停用、LJ-11 知识库作废、LJ-12 文档作废、B-11 失效明细、B-09 抽取降级）与 `InMemoryKnowledgeEventSink` | M2 B-06/B-09/B-11/B-12 + 需求 §4.1 |
| `dsh-contracts.ts` | DSH / Cordis 最小本地类型契约（`provide` / `tools.register` / `skills.registerProvider` / `emit`、Client 与 Bundle 清单类型） | 工单架构约束 1 |
| `dsh-skill-contracts.ts` | `ctx.skills` 契约（provider/control/registry、candidate/definition/summary、lookup options）、名称语法、rank 阶梯、目录描述上限、四种调用策略双布尔映射 | DSH 0.4.0-rc.2 `dsh-skill` / `dsh-skill-filesystem` / `dsh-tool-skill` |
| `report-rep03.ts` | REP-03 参数 C01~C04、10 列结果列与中文表头、绑定预聚合、排序与分页；§5.2.3 增补口径（见下） | M7 + 需求 §5.2.3 |
| `skill-client-gateway.ts` | `SkillClientGateway` 接口与技能域视图/命令 DTO（技能来源、技能、技能版本、导入、策略、启停、下架、删除、REP-03 查询导出） | UI 原型 S11~S13 |
| `skill-events.ts` | `SKILL_DISABLED`（LJ-08）事件契约与 `InMemorySkillEventSink` | M2 B-06 + 需求 §4.1 LJ-08 |
| `skill-binding-port.ts` | LJ-08 技能侧写端口 `SkillBindingPort`、默认实现 `EventOnlySkillBindingPort` | M2 B-06 / M3 R-04 |
| `skill-binding-query-port.ts` | R-02 与 REP-03 统计只读端口 `SkillBindingQueryPort`、`SkillBindingView`、默认实现 `EmptySkillBindingQueryPort` | M3 R-02 + M7 REP-03 |
| `ontology-evolution.ts` | SUPP-D1-EVO-01~04 台账、演化标记与规范化、运行时制品结构与摘要规范化、版本差异与影响视图、5 个增补工具与 5 个增补行动点台账、跨域影响/制品端口与空实现 | 工单 10010（yaml 未建模） |
| `ontology-evolution-client-gateway.ts` | `OntologyEvolutionClientGateway` 接口与增补命令/视图 DTO（演化标记保存、制品查询/导出、版本差异、影响分析） | 工单 10010 + UI 原型 S01~S03 之后 |
| `knowledge-freshness.ts` | 知识保鲜字段 `KnowledgeFreshness`、状态 `新鲜/待刷新/已过期`（缺失字段展示「未标注」）、TTL 默认 90 天、`evaluateFreshness` / `freshMetadata` 判定口径 | 工单 10012 Slice 9 后续增强 §4.1 |
| `correction-memory.ts` | 纠错记忆类型（纠错/拒答/反馈）、状态（待复核/生效/停用）、复用动作（采用纠错/触发拒答/无命中）、确定性分词 `tokenizeCorrectionQuestion` 与重叠分 `scoreCorrectionOverlap` | 工单 10012 Slice 9 后续增强 §4.2 |
| `governance.ts` | 治理观测契约：六项指标定义、`GovernanceDashboardView` / 保鲜清单 / 纠错记忆 / 报表导出视图、`GovernanceClientGateway`、共享端口 `GovernanceOntologyReadPort` / `KnowledgeFreshnessReadPort` / `GovernanceAppBindingReadPort` / `GovernanceRefusalReadPort` / `CorrectionMemoryReusePort`、`GOVERNANCE_REMOTE_NAMESPACE` | 工单 10012 Slice 9 后续增强 |
| `report-rep-s9.ts` | 增补报表 `REP-SUPP-S9-01/02/03` 的列序、中文表头、`sourceRef='工单 10012'`、分页与 CSV/XLSX MIME/扩展名；不覆盖 yaml REP-01~REP-06 编号 | 工单 10012 |
| `supplement-ledger.ts` | Slice 9 增补权限 `PERM-GOV-01..04`、角色授权、行为 `GOV-01..04` 与并集解析 `permissionsOfRolesWithSupplements` / `findAnyBehavior`（既有台账保持逐字不变） | 工单 10012 Slice 9 后续增强 §4.5 |

## REP-01 需求增补口径（Slice 1 OPEN-01~04 闭环）

yaml REP-01 的 C01~C06 与 10 列结果列**原样保留不变**，增补项独立导出并携带 `openItemRef`：

| 导出 | 编号 | 口径 |
| --- | --- | --- |
| `REP01_SUPPLEMENT_KEYWORD` | OPEN-01 | 条件 `C01-S`，`modelKeyword` 对 `model.modelName` / `model.modelCode` 任一 LIKE 命中（`matchMode=ANY`） |
| `REP01_SUPPLEMENT_PARAMETERS` | OPEN-02 | 条件 `C07/C08`，`releasedFrom`/`releasedTo` 按 `MAX(release.releaseTime)` 过滤 |
| `REP01_SUMMARY_METRICS` | OPEN-03 | `totalModels` / `publishedModels` / `validationFailedModels`，基于过滤后全量结果集 |
| `REP01_EXPORT_FORMATS`、`REP01_COLUMN_LABELS`、`REP01_PAGE_SIZE_OPTIONS` | OPEN-04 | XLSX/CSV 格式与 MIME、10 列中文表头、每页 20/50/100 |

`REP01_SUPPLEMENT_SOURCE_REF = '需求规格说明书-V9 §5.2.1'`。

## REP-06 需求增补口径与冲突裁决（Slice 4 D-01）

yaml REP-06（`yaml/m7-report-model.yaml` L1122~L1372）的 C01~C06、11 列结果列与中文表头、
J01~J05 关联、`groupBy: []` / `having: []`、三键升序与分页锚点 `*id001` **原样保留不变**
（`REP06_YAML_LINK_AGG` 即 yaml 的 `COUNT(linkInstanceCode)` / `MAX(linkTypeKey)` 逐字副本）。
与需求 §5.2.6 口径不同或 yaml 未建模的部分独立导出并携带 `sourceRef`：

| 导出 | 口径 |
| --- | --- |
| `REP06_SUPPLEMENT_KEYWORD` | C06 关键词由 yaml 单字段 `obj.attributeValues` 扩为 `obj.canonicalName` OR `obj.attributeValues` |
| `REP06_SUPPLEMENT_PARAMETERS` | C07 `linkTypeKey`、C08 `linkStatus`（链接侧 EXISTS 半连接）、C09 `sourceDocKeyword` |
| `REP06_SUPPLEMENT_LINK_AGG` | 只统计 `linkStatus='有效'`、`COUNT(DISTINCT linkInstanceCode)`、摘要 `STRING_AGG(DISTINCT CONCAT(linkTypeKey,'→',目标规范名称),'；')` |
| `REP06_LINK_SUMMARY_ARROW` / `REP06_LINK_SUMMARY_SEPARATOR` | 摘要拼接符 `→` 与 `；`（参考 SQL 逐字） |
| `REP06_SUMMARY_METRICS` | `objectInstanceCount` / `validLinkInstanceCount`，基于过滤后全量结果集 |
| `REP06_EXPORT_FORMATS`、`REP06_EXPORT_SHEETS`、`REP06_CSV_SCOPE` | XLSX 含「对象实例」「链接实例」双工作表；CSV 仅对象实例主表 |
| `REP06_LINK_RESULT_COLUMNS`、`REP06_LINK_COLUMN_LABELS`、`Rep06LinkRow` | 链接实例工作表 9 列（M1 链接实例属性 + 两端规范名称） |
| `REP06_PAGE_SIZE_OPTIONS` | 每页 20/50/100 |
| `REP06_SUPPLEMENT_PROVENANCE`、`REP06_SUPPLEMENT_PROVENANCE_COLUMNS`、`REP06_PROVENANCE_COLUMN_LABELS` | 溯源增补 11 列追加在 yaml 基准列之后（对象主表 11+11、链接明细表 9+11），基准列名/列序/标签不改；`sourceRef = '需求规格说明书-V9 §5.2.6 + 工单上下文溯源增补'` |
| `REP06_EXPORT_COLUMNS`、`REP06_LINK_EXPORT_COLUMNS` 及对应 `*_LABELS` | 导出/展示的实际列序 = 基准列 + 增补列，Host 与 Client 共用同一份列台账 |

裁决原则：**列名/列序/标签/排序/分页以 yaml 为准，链接聚合口径以 V9 §5.2.6 计算列与参考 SQL 为准**；
先按 `srcObjectInstanceCode` 预聚合有效链接再关联主表，避免一对多重复计数（需求 §5.4 第 5 条）。
`REP06_SUPPLEMENT_SOURCE_REF = '需求规格说明书-V9 §5.2.6'`。

## ABox 上下文溯源与 FUNC-11 证据包（Slice 4 返工 CR-02）

`abox-provenance.ts` 登记 13 项溯源要素（工单 task-brief L25）与取数来源。yaml/m1 OBJ-18/OBJ-19
未建模溯源字段，按架构约束「增补字段/口径以 contracts 与 README 显式登记」在此登记，yaml 与 V9 文档只读不改：

| 要素 | 取数字段 | 来源 |
| --- | --- | --- |
| `ontologyReleaseId` | `ontologyReleaseId`（= 发布版本 `releaseCode`） | 增补 |
| `schemaDigest` | `schemaDigest`（编译 Schema 规范化 sha256） | 增补 |
| `typeKey` | `objectTypeKey` / `linkTypeKey` | yaml/m1 |
| `canonicalName` | `canonicalName`（链接取端点规范名称 `→` 拼接） | yaml/m1 |
| `sourceDocId` | `sourceDocCode` | yaml/m1 |
| `sourceChunkId` | `sourceChunkCode` | yaml/m1 |
| `chunkOrdinal` | `chunkOrdinal`（= `DocumentChunk.chunkSeq`） | 增补 |
| `sourceCaliber` | `sourceCaliber` | 增补 |
| `sourceVersion` | `sourceVersion`（文档索引时间，缺失回退 `updatedAt`） | 增补 |
| `extractedAt` | `extractedAt` | 增补 |
| `confidence` | `confidence` | 增补 |
| `extractionTaskId` | `extractionTaskId` | 增补 |
| `tracePath` | `tracePath`（`KB → DOC → CHUNK → EXT → OBJ\|LINK`） | 增补 |

- 10 项增补字段全部**可选**持久化在实例记录上；`AboxProvenanceView` 把 `ontologyReleaseId` 拆出
  `ontologyReleaseVersionNo`，故视图为 14 键，`ABOX_PROVENANCE_VIEW_FIELDS` 是完整性判定的唯一键序。
- 口径裁决（返工方案 D-02）：`ABOX_CONFIDENCE_DETERMINISTIC = 1` —— 本地确定性规则适配器命中即确定，
  **不是 LLM 置信度**；`ABOX_SOURCE_CALIBER_RULE = '确定性规则抽取（本地适配器）'` 显式标注口径来源；
  `sourceVersion` 是**文档版本轴**，与 `ontologyReleaseVersionNo`（本体发布版本轴）不可混用；
  溯源随最近一次成功抽取整体刷新（latest-wins，与 B-09 来源合并同口径）。
- `assessProvenance` 逐项判定 `完整 / 部分缺失 / 缺失`（空串与空白按缺失计，`confidence = 0` 算有值）；
  旧数据缺失字段一律显式标记，**不回填、不伪造**。
- `ContextEvidencePack` / `summarizeEvidencePack` 是 FUNC-11 命中项的证据包：合并包内对象/链接证据的
  缺失字段并集，无证据时 `evidenceAvailable = false` 且 `missingReason = CONTEXT_EVIDENCE_UNAVAILABLE_REASON`
  （`'该命中分块暂无本体实例证据'`），不伪造溯源。
- `schemaDigestPayload` 是摘要的规范化输入：只取参与抽取的元素/关系类型与发布版本标识，
  按键升序、字段固定顺序序列化，保证同一冻结快照在不同进程/不同插入顺序下 digest 一致。

`task-convergence.ts` 登记 CR-01 的四类终态收敛原因文案（`KB_VOID_CASCADE_SKIP_REASON` /
`DOC_VOIDED_TASK_SKIP_REASON` / `DOC_MISSING_TASK_SKIP_REASON` / `STALE_TASK_SKIP_REASON`）。
放在契约包是因为 Host 与 Client 都要用同一口径，而 `ui-knowledge` 只依赖本包、不依赖 Host 包。

## REP-03 需求增补口径（Slice 5）

yaml REP-03 的 C01~C04、10 列结果列与中文表头、J01/J02 关联、`bindingAgg` 预聚合
（`COUNT_DISTINCT appCode`）、`groupBy: []` / `having: []`、有效绑定数 DESC + 技能编码 ASC 与分页锚点
`*id001` **原样保留不变**。与需求 §5.2.3 口径不同或 yaml 未建模的部分独立导出并携带 `sourceRef`：

| 导出 | 口径 |
| --- | --- |
| `REP03_SUPPLEMENT_HAS_VALID_BINDING` | C05 `hasValidBinding`：是=`validAppCount > 0`，否=`= 0` |
| `REP03_SUPPLEMENT_BOUND_APP` | C06 `boundAppCode`：存在该应用对该技能的**有效**绑定（EXISTS 半连接） |
| `REP03_SUPPLEMENT_KEYWORD_FIELDS` | C04 关键词由 yaml 单字段 `skill.displayName` 扩为 `skill.skillKey` OR `skill.displayName` |
| `REP03_SUPPLEMENT_COLUMN`、`REP03_FULL_RESULT_COLUMNS`、`REP03_FULL_COLUMN_LABELS`、`Rep03FullRow` | 第 11 列「绑定应用」= 有效绑定的应用名称去重列表；基准 10 列名/列序/标签不改，增补列追加在后 |
| `REP03_SUMMARY_METRICS` | `totalSkills` / `enabledSkills` / `boundSkills`，基于过滤后全量结果集（与分页无关） |
| `REP03_EXPORT_FORMATS`、`REP03_PAGE_SIZE_OPTIONS` | XLSX/CSV 格式与 MIME、每页 20/50/100 |

裁决原则：**列名/列序/标签/排序/分页以 yaml 为准，绑定统计与过滤口径以 V9 §5.2.3 计算列与参考 SQL 为准**；
有效/失效绑定应用数均按 `appCode` 去重（Q-5-03 已确认），先按 `bindingTargetKey` 预聚合再关联主表。
`REP03_SUPPLEMENT_SOURCE_REF = '需求规格说明书-V9 §5.2.3'`。

## DSH 技能子系统契约口径（Slice 5 硬要求 B）

`dsh-skill-contracts.ts` 按上游 **0.4.0-rc.2** 已发布包只读核对（不改 DSH 核心、不引入运行时硬依赖）：

| 契约点 | 口径 |
| --- | --- |
| 注册 | `ctx.skills.registerProvider(create)` 同步调用，返回 disposer；provider 名不得为保留名 `runtime` |
| provider | `list(options)` / `get(candidate, options)` **异步**；list 可返回候选数组或 `{candidates, complete}` |
| 生命周期 | `control.signal` 在注册失败或该注册被 dispose 时 abort；`control.invalidate()` 仅在注册存活时失效缓存 |
| 名称语法 | `^[a-z0-9]+(?:-[a-z0-9]+)*$`（`isDshSkillName`） |
| 描述长度 | `DSH_CATALOG_DESCRIPTION_MAX_LENGTH = 500`（`dsh-tool-skill` 的 `catalogDescriptionMaxLength` 默认值） |
| rank 阶梯 | project-dsh 100 < project-agents 200 < custom 300 < **本体 350** < user-dsh 400 < user-agents 500 < bundled 600 |
| 调用策略 | 四种 M1 枚举 ↔ `{modelInvocable, userInvocable}` 一一映射；`均不可调用` = `false/false`（上游允许，由消费侧过滤） |
| 变更事件 | `skills/change`（`DSH_SKILLS_CHANGE_EVENT`） |

本项目只注册**一个**自定义 provider `ontology-harness-skills`（`ONTOLOGY_SKILL_PROVIDER_NAME`），
不重建第二套技能运行时；技能文件仍遵循 DSH 格式 `<name>/SKILL.md` 或 `<name>.md`。

## SUPP-D1-EVO 演化治理与运行时制品契约（Slice D1-E）

yaml 七模型未建模演化治理，本包以 `SUPP_D1_EVO_LEDGER` 四条增补显式登记（`sourceRef` 均指向工单 10010），
**不改 yaml、不改 V9 文档编号**：

| 编号 | 契约常量 / 类型 | 口径 |
| --- | --- | --- |
| SUPP-D1-EVO-01 | `ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION`、`RuntimeArtifact*`、`runtimeArtifactDigestPayload`、`OntologyRuntimeArtifactPort` | 制品只从「已发布 + 可用」冻结快照编译；摘要按数组排序 + 可选值归一化后 sha256，血缘不含可变的 `releaseStatus` |
| SUPP-D1-EVO-02 | `OntologyEvolutionInput`、`normalizeEvolution`、`ONTOLOGY_CHANGE_TYPES`、`ERROR_CODES.EVOLUTION_REF_INVALID` / `EVOLUTION_CYCLE` / `EVOLUTION_ALIAS_INVALID` | 五个标记字段；别名去空格去重升序；`deprecated` 只在为真时落库；全空返回 `undefined`（不落标记） |
| SUPP-D1-EVO-03 | `OntologyReleaseDiffView`、`OntologyImpactView`、`KnowledgeOntologyImpactQueryPort`、`AgentAppOntologyBindingQueryPort`、`ONTOLOGY_IMPACT_*` | 四类变更（新增/修改/废弃/重命名）；影响段未装配时 `available=false` + 显式原因常量，计数为 0 不伪造 |
| SUPP-D1-EVO-04 | `ONTOLOGY_EVOLUTION_TOOLS`、`ONTOLOGY_EVOLUTION_ACTIONS`、`ERROR_CODES.ARTIFACT_RELEASE_UNAVAILABLE` / `ARTIFACT_DIGEST_MISMATCH` | 5 个增补工具缺省不注册；制品导出为规范化 JSON 文本，独立于 REP-01 CSV/XLSX |

`ONTOLOGY_RUNTIME_RULES` 中 REF-01 / INV-01 / INV-16 / INV-17 / INV-04 / R-06 逐条带 `yaml/` 的 `sourceRef`
且不带 `supplementRef`；EVO-01~03 标 `origin='增补'` + `supplementRef='SUPP-D1-EVO-02'`，两类不混淆。

## 治理观测增补契约（Slice 9 后续增强）

新增契约模块独立追加，不改既有 yaml 编号、既有 `PERMISSIONS` / `ROLES` / `BEHAVIORS` 与既有报表口径：

| 契约项 | 口径 |
| --- | --- |
| 保鲜状态机与时间口径 | `freshnessDisplayStatus` 缺失保鲜字段返回「未标注」（不伪造为新鲜/已过期）；`evaluateFreshness` 优先 `lastVerifiedAt`，缺失回退 `lastIndexTime` / `updatedAt` 并在 `verifiedAtCaliber` 标注；TTL 缺省 `DEFAULT_FRESHNESS_TTL_DAYS=90` |
| 纠错记忆复用 | `tokenizeCorrectionQuestion` 小写化并按空白与中英文标点切词去重；`scoreCorrectionOverlap` 计算问句词元重叠分，仅「生效」记忆可命中，纠错→采用纠错、拒答→触发拒答，无命中返回 `无命中` |
| 六项指标 | `GOV-01`：本体规模、置信度分布、知识保鲜（`staleRatio` 分母不含未标注）、拦截统计、待处理缺口、版本漂移；每项含 `implementedInSlice` 与可选 `degradationReason` |
| 共享端口边界 | 治理域只消费 contracts 端口，不 import D1/D2/D4 内部实现；D1/D2 适配器分别位于 `ontology-modeling` / `knowledge-base`，由组合包组合根注入 |
| 报表与导出 | `REP-SUPP-S9-01` 治理总览、`02` 知识保鲜清单、`03` 纠错记忆台账；分页默认 20 / 最大 100；CSV 带 UTF-8 BOM，XLSX 为最小 OOXML |
| 权限与行为增补 | `SUPPLEMENT_BEHAVIORS`：GOV-01 查询、GOV-02 命令、GOV-03 命令、GOV-04 查询，`implementedInSlice=true`；`SUPPLEMENT_ROLE_GRANTS`：ROLE-01（GOV-01/02/04）、ROLE-02（全部）、ROLE-03（GOV-01/04）、ROLE-04（GOV-01/03/04） |
| Remote 命名空间 | `GOVERNANCE_REMOTE_NAMESPACE='governanceObservability'`；`ClientRemoteLike.governanceObservability` 为可选以兼容既有测试替身；`GovernanceClientGatewayPort` / `AsyncGovernanceClientGateway` 与既有域同构 |

## 边界

B-06 属 Agent 应用域（D4）：本包只定义端口契约与默认的事件型实现（`EventOnlyAgentAppBindingPort`
发出 `ONTOLOGY_RELEASE_INVALIDATED` 并返回零计数），不做 Agent 应用持久化。
R-01 判定所需的绑定/应用状态由 `AgentAppBindingQueryPort` 只读投影提供，默认 `EmptyAgentAppBindingQueryPort`
返回空列表（D4 未落地时无绑定可查，R-01 恒通过）；判定逻辑本身在知识库域按 yaml 表达式实现。
B-09 抽取消费的发布版本编译 Schema 由 `OntologyExtractionSchemaPort` 提供，D1 适配器在 `ontology-modeling`
包内实现并由组合根注入，默认 `UnavailableExtractionSchemaPort` 返回 `null`（R-05 不通过，降级跳过不阻塞主链路）。
Q-06 / REP-06 已在 Slice 4 落地，查询权限仍只绑定 Q-06 行为，不直接绑定 REP 对象（需求 §5.4 第 3 条）。
技能侧同口径：LJ-08（FUNC-15 停用 → B-06）只经 `SkillBindingPort` 发事件并返回零计数，
R-02 判定与 REP-03 绑定统计所需投影由 `SkillBindingQueryPort` 提供，默认空实现使 R-02 恒通过、统计恒为 0；
D4（Slice 6）落地后由组合根注入实现替换默认端口。**D2 的 `AgentAppBindingQueryPort` 签名保持不变**，
技能侧并列新增端口而非扩展旧接口，避免波及 D2 既有实现与测试。

D1-E 同口径：影响分析所需的知识库/实例投影由 `KnowledgeOntologyImpactQueryPort` 提供（D2 包内实现适配器），
应用绑定投影由 `AgentAppOntologyBindingQueryPort` 提供（D4 未落地，默认空实现使该段显式标注不可用）；
运行时制品跨域消费由 `OntologyRuntimeArtifactPort` 提供，默认 `UnavailableOntologyRuntimeArtifactPort` 返回 `null`。
三个端口都是**新增并列接口**，既有 `AgentAppBindingQueryPort` / `OntologyExtractionSchemaPort` 签名不变。

DSH 运行时不引入硬依赖，`dsh-contracts.ts` 是兜底的结构化契约，形状按上游真实 seam 对齐：
`ToolDefinitionLike` 含 `output { schema, render }` 与异步 `execute`（`ToolRuntime.register` 要求），
`CordisContextLike` 含可选 `logger`，`ClientPluginManifest` 含上游必填 `platform` 与 `browserEntry`，
`BundleManifest` 登记「上游只读 `patch`，`id`/`plugins` 是自有台账」。
真实装载结论以根 `platform/` 的 smoke 证据为准，未通过前不宣称已验证。

```bash
pnpm --filter @ontology-harness/contracts test
pnpm --filter @ontology-harness/contracts build
```
