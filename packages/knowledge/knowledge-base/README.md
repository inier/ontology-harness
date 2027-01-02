# @ontology-harness/knowledge-base

知识库域（AGG-KNOWLEDGE-BASE）DSH **Host 插件包**。阶段三 Slice 3 / D2 端到端切片交付
「知识库 → 数据源 → 文档 → 异步解析 → 分块与向量索引 → 普通 RAG 检索 → REP-02 查询」核心链路；
Slice 4 在其上补齐「D1 发布版本编译 Schema → B-09/B-10 ABox 对象与链接实例 → 图谱投影与增强检索 →
FUNC-29/FUNC-10 作废（B-12 清理 + B-11 失效）→ Q-06/REP-06 图谱查询与导出」；
Slice 9 后续增强追加知识保鲜字段、扫描/校验/刷新任务与跨包保鲜快照适配器（GOV-01/GOV-02）。

- 插件标识：`knowledge-base`（`package.json` 的 `dsh.plugin`）
- 服务键：`knowledgeBase`（`ctx.provide`）；Remote 门面服务键 `knowledgeBaseRemote`（wire namespace `knowledgeBase`）
- 工具：21 个（`ctx.tools.register`）
- 只依赖 `@ontology-harness/contracts`，不依赖 DSH 核心源码，不依赖 D1 Host 包，
  不复制 jonex / code-paas / techbase 代码。D1 能力只经契约端口注入（见「Provider 扩展点」）。
  UI-G 起 `@deepseek-ai/dsh-typert-protocol`（0.4.0-rc.2）以 optional peer + devDep 声明，仅 Remote 门面使用。

## 能力与行为映射

| 行为 | 名称 | 入口方法 | 工具 | 权限 |
| --- | --- | --- | --- | --- |
| FUNC-06 | 新建/维护知识库 | `saveKnowledgeBase` / `listKnowledgeBases` / `getKnowledgeBase` | `kb_save` | PERM-FUNC-06 |
| FUNC-09 | 启用/停用知识库 | `toggleKnowledgeBase` | `kb_toggle` | PERM-FUNC-09 |
| FUNC-10 | 作废知识库 | `voidKnowledgeBase` | `kb_void` | PERM-FUNC-10 |
| FUNC-33 | 登记/维护知识数据源 | `saveDataSource` / `toggleDataSource` / `listDataSources` | `kb_data_source_save` | PERM-FUNC-33 |
| FUNC-34 | 触发数据源同步 | `syncDataSource` | `kb_data_source_sync` | PERM-FUNC-34 |
| FUNC-07 | 上传/录入知识文档 | `uploadDocument` / `pushDocument` / `listDocuments` / `getDocumentDetail` | `kb_document_upload`、`kb_document_push` | PERM-FUNC-07 |
| FUNC-08 | 触发文档解析与索引 | `triggerParse` | `kb_document_parse` | PERM-FUNC-08 |
| B-07 | 解析文档并生成分块 | `runParseTask` / `drainParseTasks` | `kb_parse_task_run` | 无（系统行为） |
| B-09 | 抽取本体对象实例 | `runExtractionTask` / `drainExtractionTasks` | `kb_extraction_task_run` | 无（系统行为） |
| B-10 | 建立本体链接实例 | 与 B-09 同一事务，`runExtractionTask` 内部 | `kb_extraction_task_run` | 无（系统行为） |
| FUNC-29 | 作废知识文档 | `voidKnowledgeDocument` | `kb_document_void` | PERM-FUNC-29 |
| B-12 | 作废清理（索引与计数） | `runVoidTask` / `drainVoidTasks` | `kb_void_task_run` | 无（系统行为） |
| B-11 | 本体实例失效 | B-12 / FUNC-10 内部（`OntologyInvalidationService`） | — | 无（系统行为） |
| B-13 | 数据源文档入库 | `syncDataSource` / `pushDocument` 内部 | — | 无（系统行为） |
| Q-02 | 查询知识库文档与索引状态 | `queryDocuments` / `exportDocuments` | `kb_document_query` | PERM-Q-02 |
| Q-06 | 查询本体对象与链接实例 | `queryOntologyGraph` / `exportOntologyGraph` | `kb_graph_query`、`kb_graph_export` | PERM-Q-06 |
| FUNC-11 | 知识检索测试 | `searchKnowledge` | `kb_search` | PERM-FUNC-11 |
| GOV-01 | 治理观测：知识保鲜资产清单/状态查询（旧数据缺失字段展示「未标注」） | `listFreshnessAssets` | `kb_freshness_status` | PERM-GOV-01 |
| GOV-02 | 知识保鲜扫描（到期置「已过期」） | `scanFreshness` | `kb_freshness_scan` | PERM-GOV-02 |
| GOV-02 | 知识保鲜人工校验（置「新鲜」并刷新校验时间） | `verifyFreshness` | `kb_freshness_verify` | PERM-GOV-02 |
| GOV-02 | 知识保鲜刷新入队（标记「待刷新」并登记刷新任务） | `refreshFreshness` | `kb_freshness_refresh` | PERM-GOV-02 |
| GOV-02 | 知识保鲜刷新任务执行/排空（复用重解析与重抽取） | `runRefreshTasks` | `kb_freshness_task_run` | PERM-GOV-02 |
| GOV-01/GOV-02 | 跨包保鲜快照与本体变更失鲜联动（供治理域端口消费） | `getFreshnessSnapshot` / `markAffectedByOntology` | — | PERM-GOV-01/02 |

角色：`ROLE-02` 知识库管理员（11 项既有权限，含 PERM-FUNC-10 / PERM-FUNC-29 / PERM-Q-06；另经 Slice 9 增补台账获 PERM-GOV-01..04）、
`ROLE-AUTO-02` 文档索引器（B-07/09/10/11/12/13）。GOV-01/GOV-02 权限来自 `@ontology-harness/contracts` 的 `SUPPLEMENT_PERMISSIONS`
与 `SUPPLEMENT_ROLE_GRANTS` 并集，既有权限/行为台账保持逐字不变。B-09~B-12 的 `requiredPermissions` 按 yaml 为空，
权限元数据仍按 M5 登记；`ROLE-AUTO-02` 不含 FUNC-10 / FUNC-29 / Q-06 三项角色权限。
权限守卫在事务外执行，`DomainError.message` 为 yaml `violationMessage` 中文原文。

## 目录结构（jonex 能力分层）

```
src/
  api/          应用服务编排、权限守卫、工具注册、Client 网关适配
  models/       聚合与实体记录（含 ABox 对象/链接实例、抽取任务、作废任务、保鲜刷新任务、保鲜字段）+ 状态机迁移表
  rules/        REF-04~09、INV-07/08/09/10/18/19/20、R-01/R-05/R-07 判定
  repository/   仓储接口 + 内存实现 + JSON 文件实现（事务快照回滚）
  services/     知识库/数据源/文档/分块/查询/检索/读服务 + 抽取/失效/图投影/图谱查询/知识保鲜 + 导出写盘器
                + D1 影响分析只读端口适配器（Slice D1-E）
  workers/      B-07 解析、B-09/B-10 抽取、B-12 作废清理、保鲜刷新四个异步任务执行器
  integrations/ 凭据加解密与脱敏、解析/索引/检索/出站拉取适配器、规则抽取、本地图存储、图谱增强降级、
                知识保鲜跨包适配器（KnowledgeFreshnessAdapter）
  contracts/    provider 扩展点接口（本包内定义，宿主可替换实现）
  dtos/         入参 DTO 与 ActorContext
  plugin.ts     DSH Host 插件入口
```

跨域端口（`OntologyExtractionSchemaPort`、`OntologyModelQueryPort`、`AgentAppBindingQueryPort`、
`KnowledgeOntologyImpactQueryPort`）定义在 `@ontology-harness/contracts`，本包只消费或实现接口，
不 import D1/D4 实现。

## 状态机

文档：`待解析 → 解析中 → 已索引`，失败分支 `解析中 → 解析失败`，`解析失败 → 解析中` 可重试；
Slice 4 落地作废边 `待解析 / 已索引 / 解析失败 → 作废中 → 已作废`，
清理失败分支 `作废中 → 解析失败`（写 `parseFailureReason`，可重试）。`已作废` 为终态。

知识库：`草稿 → 已启用 → 已停用 → 已启用`；`草稿 / 已停用 → 已作废`，`已作废` 为终态且不可维护。
仅「已启用」的知识库可接收文档、触发同步与执行检索测试。

ABox 对象实例与链接实例状态只有 `有效 / 失效`，失效是逻辑状态而非物理删除（`flag=0` 保留历史）。

## 异步任务语义（诚实说明）

`FUNC-08 triggerParse` 只做入队：写入 `ParseTask`（`待执行`）、文档置 `解析中`、
`attemptCount` 取该文档历史任务数 + 1，然后**立即返回**。
`B-07` 由 `ParseWorker.execute(parseTaskId)` / `drain()` 独立执行：取正文 → 切分 → 写向量索引 →
落分块 → 回写文档终态与任务终态。

Slice 4 追加两条同构的任务链，同样**入队与执行分离**：

- `LJ-09`：B-07 成功后按 R-05 判定入队 `ExtractionTask`。R-05 通过 → `待执行`；
  不通过 → 直接落一条 `成功` 终态任务并写 `skipReason`（供对账），文档仍为 `已索引`。
  与解析任务不同，抽取任务由 `KnowledgeApi.parseWithExtraction` 在**同一事务内立即续跑**
  （入队 → `ExtractionWorker.execute`），因此 `runParseTask` 的返回视图已带终态 `extractionTask`；
  `kb_extraction_task_run` / `drainExtractionTasks` 是对账重试入口。B-09/B-10 同一事务写入对象与链接实例。
- `FUNC-29`：文档置 `作废中` 并入队 `VoidTask`（`待执行`）后**立即返回**，不自动续跑；
  `B-12` 由 `VoidWorker.execute` / `drain()` 执行：清向量索引 → 同一事务内 B-11 失效 + 文档置 `已作废` +
  按有效文档重算知识库计数。Client 的 `actDocVoid` 显式先 FUNC-29 再 B-12（无消息队列）。

本包**没有接入真实消息队列或定时器**：三类任务队列都持久化在仓储中，解析与作废清理的执行时机由宿主
（工具 `kb_parse_task_run` / `kb_void_task_run`、Client 行动点或 e2e 演示）显式驱动，
抽取任务则在解析成功后由应用服务自动续跑。
接入 MQ / 调度器是后续切片的工作。终态任务不可重跑（`本体抽取任务不处于待执行状态` /
`作废清理任务不处于待执行状态`）。

失败处理按需求 Q-2-01：解析失败**不回滚** FUNC-07 / FUNC-08 已提交的文档与任务，
只把文档置 `解析失败` 并写 `parseFailureReason`、任务置 `失败`，不向调用方抛异常。
索引写入先于分块落库，索引不可用时不会留下半截分块。
B-09/B-10 失败整体回滚 ABox 写入并记录任务失败原因，**不回滚已成功的解析/索引**；
B-12 失败把文档退回 `解析失败` 并记原因，不留半截清理。

## Provider 扩展点

`KnowledgeApiDependencies` 的六个必选 provider，默认实现全部为本地零外部依赖版本：

| 扩展点 | 默认实现 | 替换目标 |
| --- | --- | --- |
| `CredentialCipher` | `LocalCredentialCipher`（AES-256-GCM + scrypt） | 宿主 KMS |
| `ParseProvider` | `LocalParseProvider`（按 DOC_TYPE 判多模态，从 `content` 取正文） | 真实多模态解析服务 |
| `IndexProvider` | `LocalVectorIndexProvider` + `LocalIndexStore`（词元倒排） | Milvus 类向量库 |
| `RetrievalProvider` | `LocalRetrievalProvider`（词元重合打分） | LightRAG 类检索服务 |
| `DataSourceProvider` | `LocalDataSourceProvider`（从接入配置读 `documents`） | 真实出站 API / 对象存储 |
| `GraphRetrievalProvider` | `UnavailableGraphRetrievalProvider`（恒不可用） | `LocalGraphStoreProvider` 或 Neo4j 类图数据库 |

Slice 4 追加的可选依赖（未注入时走各自的降级/空实现，不抛错）：

| 依赖键 | 缺省行为 | 装配后 |
| --- | --- | --- |
| `extractionSchemaPort` | `KnowledgeApi` 直连时为 `undefined` → 抽取链未装配；插件缺省 `UnavailableExtractionSchemaPort`（返回 `null`） | D1 `PublishedReleaseExtractionSchemaAdapter` 取最新可用发布版本的冻结 Schema |
| `extractionProvider` | 直连时 `undefined`；插件缺省 `LocalRuleExtractionProvider` | 真实 LLM 抽取服务 |
| `graphStore` | `undefined` → 跳过投影，`skipReason = 未装配本体图存储，已跳过图谱投影` | `LocalGraphStoreProvider`（同时充当 `graphProvider`） |
| `bindingQueryPort` | `EmptyAgentAppBindingQueryPort`（R-01 恒通过） | D4 应用能力绑定查询（Slice 6） |
| `modelQueryPort` | `EmptyOntologyModelQueryPort`（REP-06 `modelName` 落 `null`） | D1 `OntologyModelQueryAdapter` |
| `bindingPort` / `events` | 只发事件、不落库绑定（LJ-07 计数如实为 0） | 宿主事件通道 |
| `chunkOptions` | 默认分块上限 | 宿主按标注行长度调大（见组合包 README） |

`extractionSchemaPort` 与 `extractionProvider` **任一为 `undefined` 时抽取链不装配**，
`runExtractionTask` 抛 `PRECONDITION_FAILED`「本体抽取链未装配，无法执行抽取任务」；
`createKnowledgePlugin` 两者都有缺省值，因此插件形态默认装配抽取链并走 R-05 跳过路径。

图谱增强检索：`searchKnowledge({ graphEnhanced: true })` 在图 provider 不可用时降级为普通 RAG，
返回 `degraded: true` 与 `degradeReason`。未装配图存储时逐字为
`本体图谱增强检索当前不可用，已降级普通 RAG`（`GRAPH_ENHANCEMENT_PENDING_REASON`）；
装配了 `LocalGraphStoreProvider` 但被置为不可用时为
`本体图存储不可用，已跳过图谱投影并降级普通 RAG`（`GRAPH_STORE_UNAVAILABLE_REASON`）。
增强检索只做**一跳扩展且只增不减**：以有效对象实例为种子，沿有效链接扩展一跳，
再对扩展后的词元集合在向量索引上打分，因此命中数是普通 RAG 的超集；失效实例不参与扩展。

## ABox 抽取与建链（B-09 / B-10）

- **R-05 前置**：知识库 `ontologyEnabled = 启用`、关联本体模型存在**可用发布版本**、文档 `已索引`，
  三者缺一即跳过抽取并记录规则提示
  `知识库本体抽取条件校验不通过：本体启用状态必须为启用、关联本体模型存在可用发布版本，且文档状态必须为已索引`，
  再由 `r05SkipReason` 追加 `；失败项：…`（如 `关联本体模型无可用发布版本（modelCode=MDL_x）`），
  使只存字符串的任务台账可定位是哪一项准入不成立。
  跳过**不阻塞**解析、索引与知识库启用。
- **Schema 来源**：只消费 D1 发布版本的编译快照（`entityTypes` / `relationTypes`，含启用状态与属性），
  不读 D1 草稿态元素；只有 Schema 中定义且启用的对象类型/属性/链接类型才会落库。
- **INV-18 隔离合并**：按 `(kbCode, objectTypeKey, canonicalName)` 查既有实例，存在则键级合并
  `attributeValues`（新值覆盖同键）、刷新来源文档/分块与 `updatedAt`、状态回 `有效`；
  不存在则本地生成编码新建。规范名称经归一化（去首尾空白、压缩内部空白、小写）后参与键比对。
  不同来源文档提供的同名实例合并为一条，作废其一不会误伤其他来源。
- **INV-19 端点与归属**：链接端点必须落在**本次抽取生成的对象集合**内，且与链接类型的
  source/target 对象类型一致；`modelCode` 必须等于知识库 `ontologyModelCode`。
- **幂等重解析**：同一文档重解析时，来源仍指向该文档但本次未再抽出的实例/链接收敛为 `失效`，
  不产生物理删除、不产生重复行；链接按 `(kbCode, linkTypeKey, src, tgt)` 去重更新。
  来源文档/分块随**最近一次抽取**更新（后抽取者取得归属），因此收敛只作用于本文档当前拥有的记录，
  其他文档独占的实例不受影响。
- **图投影只是镜像**：`GraphStoreProvider` 只有 `upsertObjects` / `upsertLinks`，
  失效同样经 upsert 覆盖为 `失效`，图存储不自行推导状态。不可用时跳过投影并发
  `ONTOLOGY_EXTRACTION_DEGRADED`（LJ-09），ABox 权威记录照常落库。

默认 `LocalRuleExtractionProvider` 是**确定性标注行解析**（`[对象] 类型|规范名称|属性=值…`、
`[链接] 类型|源->目标`），不是 LLM，仅为让链路可离线跑通；真实抽取由宿主替换该 provider。

## 作废链路（FUNC-29 / FUNC-10 / B-12 / B-11）

- `FUNC-29 voidKnowledgeDocument`：守卫「仅待解析、已索引或解析失败的文档可作废」与
  「所属知识库已作废，不能作废文档」，置 `作废中` 并入队 `VoidTask`，立即返回。
- `B-12 runVoidTask`：向量索引不可用 → `PROVIDER_UNAVAILABLE`「向量索引服务不可用，无法清理文档索引」；
  可用则 `removeDocument` 后在同一事务内 B-11 失效、文档置 `已作废`（清 `indexDocId` /
  `parseFailureReason`）、按有效文档重算 `documentCount` / `indexedDocumentCount`
  （`已作废` 文档保留历史但不计入统计）。任务 `成功`，未装配图存储时写 `skipReason`。
- `B-11`：先失效来源文档（或所属知识库）的链接实例，再对**无其他有效来源**的对象实例置失效 ——
  判定口径是「是否仍被任一有效链接引用为源或目标」，因此 INV-18 的其他来源实例保持 `有效`。
  发 `ONTOLOGY_INSTANCES_INVALIDATED`（LJ-12 / LJ-11）与 `KNOWLEDGE_DOCUMENT_VOIDED`（LJ-12）。
- `FUNC-10 voidKnowledgeBase`：守卫「仅草稿或已停用的知识库可作废」；**R-01** 存在有效应用能力绑定时
  以 `PRECONDITION_FAILED` 出口，逐字「请先解除应用能力绑定或重新发布应用后再作废知识库」，
  `details.behaviorRef = FUNC-10`、`details.ruleRef = R-01`，状态与实例均不变。
  通过后级联作废该库全部未作废文档、逻辑删除分块、停用启用中的数据源，再 B-11 失效该库全部实例，
  发 `ONTOLOGY_INSTANCES_INVALIDATED` 与 `KNOWLEDGE_BASE_VOIDED`（LJ-11）。
  级联是聚合行为，`解析中` 文档无到作废态的单文档迁移边，此处直接置 `已作废`。
- **CR-01 遗留任务终态收敛（双层修复）**：级联在**同一事务**内把被作废文档的全部 `待执行`
  parse/void/extraction 任务收敛为 `成功 + skipReason`（`KB_VOID_CASCADE_SKIP_REASON`），
  并以 `convergedTaskCount` 透出收敛条数；已作废文档不重复计入 `voidedDocumentCount`，
  但其历史遗留任务同样被收敛。第二层是 `ParseWorker.drain` / `VoidWorker.drain` 的自愈：
  逐任务先判前提（文档不存在 / 已作废 / 状态或任务标识失配），失配即就地终态收敛并跳过，
  **不进 provider、不抛错**，因此单条毒化任务不再让整批 drain 每次必抛并回滚。
  单任务 `execute` 入口的 `PRECONDITION_FAILED` 语义原样保留；provider 真实失败仍标 `失败` 可重试。
  抽取队列沿用既有 R-05 重查自愈（`try` 内重判准入），三条队列口径一致。

## 知识保鲜（Slice 9 后续增强 GOV-01 / GOV-02）

- **字段与口径**：文档/分块/对象实例/链接实例记录的可选 `freshness?: KnowledgeFreshness` 包含
  `freshnessStatus`（`新鲜/待刷新/已过期`）、`freshnessTtlDays`（缺省 90）、`lastVerifiedAt`、`lastIndexTime`、
  `staleReason`、`refreshTaskId`、`ontologyReleaseId`、`schemaDigest`。旧数据缺失 `freshness` 时展示为 `未标注`，
  **不回填、不伪造**，且不计入治理 staleRatio 分母。
- **判定口径**：`evaluateFreshness` 优先 `lastVerifiedAt`，缺失回退 `lastIndexTime` / `updatedAt` 并以
  `verifiedAtCaliber` 标注实际口径；超过 TTL 判 `已过期`，显式标记 `待刷新` 保持待刷新。
- **扫描与校验**：`scanFreshness` 按当前/指定时间把已到期资产置为 `已过期` 并返回统计；
  `verifyFreshness` 人工置 `新鲜` 并刷新 `lastVerifiedAt`。
- **刷新任务（入队与执行分离，无 MQ/定时器）**：`refreshFreshness` 标记受影响资产 `待刷新` 并登记
  `RefreshTask`（`待执行`，记录 `triggerType`：到期/本体变更/人工、`refreshScope`：重新解析/重新抽取）；
  `runRefreshTasks` 经 `RefreshWorker` 执行或排空：复用 FUNC-08 重解析与 B-09/B-10 重抽取，
  成功后刷新资产保鲜基线并回写发布版本编码/Schema 摘要，失败保留原因可重试。
- **跨包端口**：`getFreshnessSnapshot` 实时聚合保鲜/置信度/漂移快照（不落库计算结果）；
  `KnowledgeFreshnessAdapter`（`integrations/knowledge-freshness-adapter.ts`）实现 contracts 的
  `KnowledgeFreshnessReadPort`，由治理观测组合根注入，D2 不依赖治理域内部实现（C-03）。

## 上下文溯源与上下文证据包（返工 CR-02）

契约登记见 `@ontology-harness/contracts` 的 `abox-provenance.ts`（13 要素台账与口径裁决）。本包负责写入与读出：

- **写入侧** `services/abox-provenance.ts#buildAboxProvenance`：只落「本次抽取确实知道」的事实 ——
  冻结快照提供 `ontologyReleaseId` / `ontologyReleaseVersionNo` / `schemaDigest`，
  任务提供 `extractionTaskId` / `extractedAt`，分块提供 `chunkOrdinal`，文档提供
  `sourceVersion = lastIndexTime ?? updatedAt`，provider 提供 `sourceCaliber` / `confidence`
  （默认本地规则适配器为 `确定性规则抽取（本地适配器）` 与 `1`）。任一事实不可得时留空，
  由读出侧完整性标记暴露，不回填。`tracePath` 按 `KB:… → DOC:… → CHUNK:… → EXT:… → OBJ|LINK:…` 拼接，
  分块未记录时写 `CHUNK:未记录`。对象与链接、新增与合并更新四条写入路径共用同一构造器（latest-wins）。
- **读出侧** `objectProvenanceView` / `linkProvenanceView`：类型标识、规范名称、来源文档/分块取 yaml 既有字段；
  链接无 `canonicalName`，按端点规范名称 `→` 拼接（与 REP-06 链接摘要同分隔符），端点缺失即计入缺失字段。
- **FUNC-11 证据包**：`knowledge-search-service` 在**普通 RAG 与图谱增强两条路径**上都为每条命中返回
  `evidence`（`ContextEvidencePack`）。证据索引只取本知识库 `有效` 实例并按 `sourceChunkCode` 归桶，
  失效实例不构成当前可用证据；命中分块无实例时 `evidenceAvailable = false` 并给出
  `该命中分块暂无本体实例证据`，不伪造溯源。
- **REP-06 增补列**：`provenanceCells` 把视图映射为 11 个增补单元格，缺失落 `null`，
  `provenanceCompleteness` 与 `missingProvenanceFields`（`、` 分隔）显式成列；
  对象主表与链接明细表共用同一组增补列，CSV/XLSX 表头同步追加，yaml 基准 11 列/9 列不动。

## Q-06 / REP-06 查询与导出

`queryOntologyGraph` 逐字实现 yaml REP-06 的 C01~C06、11 结果列、排序与分页；
需求 §5.2.6 的增补以 `REP06_SUPPLEMENT_*` 显式登记并标注 `sourceRef`：
C06 关键词扩为 `canonicalName OR attributeValues`、C07 链接类型标识、C08 链接状态、
C09 来源文档名称关键字、顶部两项汇总（对象实例数 / 有效链接实例数）、
计算列 `validLinkCount`（只数有效链接、按链接实例编码去重）与
`linkSummary`（`链接类型→目标规范名称`，`；` 分隔）。
C07/C08 按 V9 §5.2.6 参考 SQL 的**两个独立 EXISTS 子查询**过滤主行：C07 要求该对象为源存在该类型的
有效链接，C08 要求该对象为源存在任一指定状态的链接，二者不要求同一条链接同时满足；
链接明细工作表另按「C07 取该类型的有效链接、C08 按状态取」逐行过滤。
`modelName` 经 `OntologyModelQueryPort` LEFT JOIN，模型缺失落 `null` 而不报错。
返回视图的 `columns` 仍是 yaml 基准 11 列，溯源增补列单独由 `supplementColumns` 透出；
实际展示/导出列序为 `REP06_EXPORT_COLUMNS`（11+11）与 `REP06_LINK_EXPORT_COLUMNS`（9+11）。
汇总与导出行数基于**过滤后全量结果集**，与分页无关；每页条数 20/50/100。

`exportOntologyGraph`：XLSX 为**双表**（对象主表 + 链接明细表），CSV **只导出对象主表**
（`linkRowCount = 0`）；文件名 `REP-06-本体对象实例与链接实例.{xlsx,csv}`。
格式仅支持 XLSX 与 CSV。CSV 为 RFC4180 + UTF-8 BOM + CRLF；
XLSX 为最小 OOXML（inlineStr）+ 自写 ZIP，零第三方依赖。

## 凭据处理

数据源 `accessConfig` 明文只在入参出现，落库前经 `CredentialCipher.encrypt` 加密；
读接口出口一律 `maskAccessConfig` 脱敏为 `accessConfigMasked`，明文与密文都不进入 Client 契约。
密钥来源优先级：构造参数 `credentialSecret` → 环境变量 `ONTOLOGY_HARNESS_KB_SECRET` →
随机 32 字节临时密钥（`ephemeral = true`，进程重启后旧密文不可解密）。
**仓库内不含任何硬编码密钥**；单测使用的 `unit-test-secret` 只存在于测试文件。

## 持久化

- `createMemoryKnowledgeStore()`：内存仓储，事务用快照 / 还原实现回滚。
- `createJsonFileKnowledgeStore(dataFile)`：JSON 文件仓储，事务提交后 `tmp + rename` 原子落盘，
  默认路径 `data/knowledge-base.json`（相对进程工作目录）。
- ABox 对象/链接实例、抽取任务、作废任务与既有聚合同库同事务，重载后状态一致。

## REP-02 查询与导出

`queryDocuments` 逐字实现 yaml REP-02 的 C01~C06、11 结果列、
`kb.kbName ASC, doc.lastIndexTime DESC, doc.docCode ASC` 排序与 20/100 分页；
需求 §5.2.2 的关键词、文件大小范围、五项汇总、按知识库分组、XLSX/CSV 导出、
20/50/100 可选每页条数与 NULLS LAST 以 `REP02_SUPPLEMENT_*` 显式增补并标注来源。
汇总与分组基于**过滤后全量结果集**，与分页无关；导出行数同样等于全量行数。
CSV 为 RFC4180 + UTF-8 BOM + CRLF；XLSX 为最小 OOXML（inlineStr）+ 自写 ZIP，零第三方依赖。

## Remote 门面（UI-G：Client→Host Typert Remote）

`src/api/remote.ts` 的 `KnowledgeRemoteController` 继承官方 `TypertRemoteService`
（`@deepseek-ai/dsh-typert-protocol`），以 `@Remote` 暴露 **23 个方法 + actor**，
方法名与 `KnowledgeClientGateway` 端口逐字一致，入参一律必填单对象，`actor()` 无入参。
每个方法委托既有 `createKnowledgeClientGateway(api, actor)`，**既有服务签名、JSON 仓储、工具定义一律不动**；
权限守卫仍在 `KnowledgeApi` 内。

**主体（actor）映射口径**：沿用既有 Host 约定 `options.actor ?? DEFAULT_KNOWLEDGE_PLUGIN_ACTOR`
（`actorId=dsh-host`，`ROLE-02` 知识库管理员 + `ROLE-AUTO-02` 文档索引器，M5 角色→权限映射经
`grantedPermissionsOf` = 角色权限 + 显式授权位）。远端调用主体经 `principalOf(ctx.invocation)` 读取：
owner（或进程内无 invocation）沿用配置主体；**非 owner 主体未映射到知识库角色，按既有权限守卫口径以
`PERMISSION_DENIED` 拒绝**（中文提示「当前调用主体未映射到知识库角色，拒绝执行知识库操作」），
不自造身份、不硬编码账号。`knowledgeBase` 服务缺席时按 `PRECONDITION_FAILED` 拒绝。

**失败边界**：只写一处边界 catch——`DomainError` 转官方 `RemoteError(code, message, details, { cause })`，
**保留 code 与中文原文**，cause 挂原异常；其余异常原样上抛由 Gateway 折成 `gateway/internal`。
知识库域全部错误码经 declaration merging 并入 `RemoteErrorDetailsMap`（details 统一 `DomainErrorDetails`）。

**生成物前置条件**：`exports["./typert"]` → `lib/typert.host.js`、`exports["./remote"]` →
`lib/typert.remote-client.js`（`files` 含 `lib`）。这两个文件是 typert 管线**生成物，由自测步产出，
本步不手写**；`dsh-typert-protocol@0.4.0-rc.2` 的真实可解析性亦由自测步核验。
`src/api/remote.ts` 不进 `api/index.ts` barrel：Node 侧既有测试不拉入协议包，协议包未安装时不影响本包主链路。
manifest 只按官方形状增 `./typert` / `./remote` 两个导出、`files` 含 `lib` 与协议 peer 依赖，
不自造 `dsh.plugin` 子字段（0.4 forge manifest 无此字段，上游装载也不读）。

**凭据口径不变**：Remote 出口仍只有 `accessConfigMasked`，明文/密文不过线（见「凭据处理」）。

## 使用

```ts
import {
  KnowledgeApi,
  createMemoryKnowledgeStore,
  createKnowledgeClientGateway,
  createKnowledgePlugin,
  LocalCredentialCipher,
  LocalParseProvider,
  LocalIndexStore,
  LocalVectorIndexProvider,
  LocalRetrievalProvider,
  LocalDataSourceProvider,
  LocalGraphStoreProvider,
  LocalRuleExtractionProvider,
} from '@ontology-harness/knowledge-base';

const store = createMemoryKnowledgeStore();
const indexStore = new LocalIndexStore();
// 检索/图存储按 docCode 回查文档类型（多模态口径），不是常量字符串
const resolveDocType = (docCode: string) =>
  store.documents.list().find((doc) => doc.docCode === docCode)?.docType;
// graphStore 同时充当图投影与图谱增强检索实现；不传则增强检索降级、投影跳过
const graphStore = new LocalGraphStoreProvider(indexStore, resolveDocType);
const api = new KnowledgeApi(store, {
  cipher: new LocalCredentialCipher(process.env.ONTOLOGY_HARNESS_KB_SECRET),
  parseProvider: new LocalParseProvider(),
  indexProvider: new LocalVectorIndexProvider(indexStore),
  dataSourceProvider: new LocalDataSourceProvider(),
  retrievalProvider: new LocalRetrievalProvider(indexStore, resolveDocType),
  graphProvider: graphStore,
  graphStore,
  // 抽取链只在两个端口都注入时装配；schemaPort 由组合根从 D1 适配器注入
  extractionProvider: new LocalRuleExtractionProvider(),
});
const gateway = createKnowledgeClientGateway(api, { actorId: 'admin', roles: ['ROLE-02'] });
```

作为 DSH 插件装载时由 `createKnowledgePlugin(config)` 构造，`runtimeConfig` 覆盖构造期配置；
事件通道优先级为 `config.events` → `ctx.emit` → 内存收集器。
`KnowledgePluginConfig` 在 Slice 3 键之外新增 `graphStoreProvider`、`extractionSchemaPort`、
`extractionProvider`、`agentAppBindingQueryPort`、`ontologyModelQueryPort`；
`graphProvider` 缺省依次取 `graphStoreProvider` → `UnavailableGraphRetrievalProvider`。

插件形状按上游真实 seam 对齐（与 D1 同构）：模块导出 `inject = ['tools']`（cordis 据此注入服务，
不声明则 `ctx.tools` 不被注入、工具注册静默失效）；包根入口 `dist/index.js` 的 `default` 即插件对象
（`export *` 不转发 default，缺该行会被 `registry.plugin` 判 `invalid plugin`、entry 不激活）；
工具带 `output { schema, render }` 与异步 `execute`，注册完成后经 `ctx.logger.info` 输出全部工具名供启动日志核验。
与 D1 的一处有意差异：`ctx.tools` 缺失时本包保持容忍语义（不抛错、不注册、不回执），以支持无工具宿主的纯服务装载。
真实装载由根 `platform/` 基座核验，**结论以 smoke 证据为准，未通过前不宣称已验证**。

## 工具输出契约（宿主 lossless-JSON）

宿主 `dsh-util-values.walkJsonValue` 对 `undefined` 返回 `void 0`，且要求对象/数组是普通原型、
数字有限且非 `-0`；`dsh-tools.snapshotToolValue`
据此抛 `INVALID_TOOL_OUTPUT`（`value is not lossless JSON`），整棵返回值被拒、模型拿不到 `kbCode`。
视图映射恒列出可选键（`kbDescription`/`ontologyModelCode`/`enabledAt`/`parseTaskId`/`degradeReason`/
`skipReason`/`extractionTask` 等），未设置时值为 `undefined`，因此 `adaptKnowledgeTool` 在
**`execute` 出口**统一递归规范化：值为 `undefined` 的对象键省略，数组逐元素递归，
`null`/`false`/`0`/`''` 等已定义值逐字保留，不修改入参；契约中这些字段均为 `?:` 可选，
省略键与类型语义一致，业务口径不变。
`render` 走 `JSON.stringify` 会天然丢弃这些键，**渲染正常不代表 execute 合规**，不能替代本规范化。
REP-02 / REP-06 导出的 `content` 是 `Uint8Array`，非普通原型同样被宿主拒绝，故出口转成普通数字数组
（字节值与顺序逐字不变，不引入编码约定或新字段）；同进程 `handler` 与 `client-gateway` 仍返回
`Uint8Array`，公共签名未变。契约用例一律经 `execute` 断言（`tests/tool-output-contract.test.ts`）。

## D1 影响分析只读端口适配器（Slice D1-E / SUPP-D1-EVO-03）

`KnowledgeOntologyImpactQueryAdapter` 实现契约包的 `KnowledgeOntologyImpactQueryPort`（`available=true`），
供 D1 变更影响分析取数，**只读**：不触碰抽取/检索/状态机，也不回填实例的发布版本标注。

| 方法 | 口径 |
| --- | --- |
| `listKnowledgeBasesByModel(modelCode)` | 按 `ontologyModelCode` 过滤知识库，`ontologyEnabled` 由 `启用` 判真；对象/链接计数只算**有效**实例（失效已被 B-11 作废，不构成类型层占用），按 `kbCode` 升序 |
| `listInstanceReleaseUsage(modelCode)` | 对象按 `modelCode` 归属、链接按知识库归属分组到 `ontologyReleaseId`；未标注归入 `ONTOLOGY_IMPACT_UNLABELED_RELEASE_ID`；`schemaDigest` 取该组首个非空值，全缺则省略该键 |

只读 `flag=0` 记录（逻辑删除记录不参与计数）。装配在组合包
`@ontology-harness/knowledge-base-bundle` 的组合根完成，两个 Host 包之间不产生直接依赖（C-03）；
D1 侧未装配时该段显式标注不可用、计数为 0，不伪造数据。

## 非目标（后续切片）

- B-06（LJ-07）应用能力绑定落库属 D4 / Slice 6：本包只经 `KnowledgeBaseBindingPort` 发事件并返回零计数，
  R-01 所需的绑定查询经 `AgentAppBindingQueryPort` 注入，缺省为空实现（恒通过）。
- 真实 Neo4j / Milvus / 真实 LLM 抽取服务部署与调优：本包只提供可替换扩展点与本地确定性实现。
- 真实 DSH 运行时全量装载与浏览器验收属 Slice 8；MQ / 调度器接入亦属后续切片。

## 有意偏离与增补登记

| 项 | 口径 | 理由 |
| --- | --- | --- |
| `GraphStoreProvider` 只有 upsert | 无 delete 接口，失效经 upsert 覆盖 | 图存储只镜像权威记录，避免双写推导状态 |
| `graphProvider` 与 `graphStore` 同一实现 | `GraphStoreProvider extends GraphRetrievalProvider` | 投影与增强检索共用同一份图数据，口径不漂移 |
| R-01 以 `PRECONDITION_FAILED` 出口 | 规则自身保留 `R01_NOT_PASSED` 供判定侧区分 | 与 FUNC-10 其他前置守卫同一错误码，Client 文案一致 |
| FUNC-10 不清向量索引、不重算计数 | 级联直接置文档 `已作废` + 逻辑删除分块 | 知识库级作废是聚合行为；单文档索引清理属 B-12 职责 |
| `OntologyModelQueryPort` 新增端口 | REP-06 `modelName` LEFT JOIN | 保持本包不依赖 D1 Host 包（C-03） |
| 抽取链为可选依赖 | 两端口缺一即不装配 | Slice 3 主链路不因 D1 未就绪而失败 |
| LJ-09 抽取任务自动续跑 | 解析成功后同一事务内入队并执行，`kb_extraction_task_run` 只作对账重试 | 无 MQ 时保证「解析即抽取」的联动可观测；B-12 仍由宿主/界面显式驱动 |
| `buildXlsxWorkbook` 支持多表 | REP-06 XLSX 双表 | REP-02 单表调用签名不变 |
| 降级原因文案 | `本体图谱增强检索当前不可用，已降级普通 RAG` | 去掉「属 Slice 4」的阶段性措辞，实现已落地 |
| R-05 `skipReason` 追加失败项 | 规则提示 + `；失败项：…` | 台账只存字符串，无失败项无法对账定位哪一项准入不成立 |
| C07/C08 主行两个独立 EXISTS | 不要求同一条链接同时满足类型与状态 | 对齐 V9 §5.2.6 参考 SQL；链接明细表仍逐行过滤 |
| 来源文档随最近一次抽取更新 | 合并时覆盖 `sourceDocCode` / `sourceChunkCode` | 单值字段无法存多来源；收敛只作用于本文档当前拥有的记录 |
| FUNC-29 守卫顺序 | 先文档状态、后知识库状态（yaml 前置顺序） | FUNC-10 级联已把文档状态置 `已作废`，故级联后先命中文档状态守卫；知识库守卫由 `void-document` 单测覆盖 |
| CR-01 收敛为 `成功 + skipReason` 而非 `失败` | 与 ExtractionWorker R-05 自愈同范式 | 任务已失去执行前提不是执行失败；标失败会让重试队列永远重试一条不可能成功的任务 |
| CR-01 双层修复（级联收敛 + drain 自愈） | 不只修级联入口 | 历史遗留毒化任务在修复前已落库，只修入口无法清理，drain 仍需自愈 |
| CR-02 溯源字段全部可选 | 旧实例缺字段按缺失标记，不回填 | 回填等于伪造抽取事实；缺失必须显式可见（工单 L26/L41） |
| `confidence` 恒为 1（本地适配器） | 规则命中即确定，非 LLM 概率 | 真实 provider 接入后由其声明；契约只约束取值域 [0,1] |
| `sourceVersion` 取文档索引时间 | yaml/OBJ-07 未建模文档版本号 | 索引时间是本次抽取所依据的文档快照标识；与本体发布版本轴分开 |
| S-01 属性值 `%` `;` `=` 百分号转义 | 单趟还原三种序列，其余 `%` 序列原样保留 | 含分隔符的属性值此前会被截断/错配；先还原 `%25` 会二次解码 |
| S-02 先落任务终态再发布事件 | 发布失败只写 `eventPublishFailure` | ABox 已提交，发布失败不应把成功任务误标失败并触发无意义重抽 |
| S-03 尾换行只统一本切片文件 | 全仓既有文件同样缺尾换行 | 工单边界限定不修改无关文件，避免整仓风格改动混入业务 diff |
| S-04 只提取组合装配重复段 | 560 行线性演示台账不拆 | 台账是逐步可读的验收证据，拆分收益低于回归风险 |
| D1-E 影响端口只读且只算有效实例 | 不回填 `ontologyReleaseId`，失效实例不计数 | 回填等于伪造抽取事实；失效实例已被 B-11 作废，不构成对类型层的占用 |

## 验证状态

本包单测覆盖规则、状态机、仓储事务、各服务、三个 worker、provider 适配器、
权限守卫、工具与插件装载。同进程接线由 `@ontology-harness/knowledge-base-bundle` 的
集成测试与 e2e 演示覆盖（含 ABox 全链路、图存储故障降级、INV-18 隔离、R-01 边界、Q-06 双表导出）。

**Slice 3 基线证据（历史，不代表 Slice 4 结果）**：工具输出 lossless-JSON 契约修复（E2E 必做项 V12）
提交时 `pnpm -r build` / `pnpm build` / `pnpm typecheck` 均 exit 0，全仓 1003/1003 用例通过
（本包 196/196），`pnpm test:coverage` 同一次运行 67 文件 / 1003 用例通过，该轮增量行 12/12、
增量分支 14/14 均 100%；真实宿主 `dsh-util-values.isJsonValue` / `snapshotJsonValue` 复核
16/16 个返回值合规（当时 10 个工具）；真实 DSH 隔离 profile（D1+D2 并存）装载冒烟 10/10、
`platform:smoke` 7/7，10 个 `kb_*` 工具注册回执出现在启动 stdout。

**Slice 9 后续增强（知识保鲜）尚未运行编译与测试**：新增 `tests/freshness.test.ts` 覆盖字段口径、扫描/校验、
刷新入队/执行与旧数据不回填边界；5 个 `kb_freshness_*` 工具与 `KnowledgeFreshnessAdapter` 由自测步统一验证。

**Slice 4 返工（CR-01/CR-02 + S-01~S-06）尚未运行编译与测试**：按 SDLC 分步约束，编码步只做文件编辑与 commit，
`pnpm -r build` / `pnpm -r test` / 增量覆盖率（行 ≥80%、分支 ≥80%、场景 100%）与
16 工具装载冒烟在自测步统一执行并以证据为准，**未通过前不宣称已验证**。

**UI-G（Remote 门面）尚未运行编译与测试**：`src/api/remote.ts` 与新增 `tests/remote-facade.test.ts`
依赖 `@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2`，该包的可解析性、`TypertRemoteService` 构造对 ctx 的
最小要求、`RemoteError` 构造签名与 details 类型合并均待自测步安装后核验；typert 生成物
（`lib/typert.host.js` / `lib/typert.remote-client.js`）由自测步产出。既有 Node 侧测试不受影响
（门面不进 `api/index.ts` barrel）。
本轮新增/更新的用例：`task-convergence.test.ts`（级联收敛计数、三条 drain 自愈与混合批次、
单任务守卫语义保留、provider 失败仍可重试）、`extraction-worker.test.ts`（S-02 发布失败解耦、
溯源写入与 latest-wins 刷新）、`search-service.test.ts`（两条路径证据包同口径、失效实例不构成证据、
旧数据缺失显式标记）、`graph-query-service.test.ts` 与 `api-slice4.test.ts`（增补列与导出表头、
真实抽取溯源一致性）、`abox-rules.test.ts`（S-01 无损往返）。
真实浏览器 + agent loop 的端到端闭环仍由 E2E 角色验收。

**Slice D1-E 新增的影响查询适配器已在自测步通过编译与测试**：用例位于组合包
`@ontology-harness/knowledge-base-bundle` 的 `tests/ontology-impact-integration.test.ts`
（真实适配器 + 真实 `OntologyApi` 组合根装配、有效/失效与逻辑删除过滤、未标注分组、跨模型隔离、
无变更时「无需处理」、链接摘要回退、未装配端口降级），自测步全绿（证据见交付目录 `evidence/`）。
