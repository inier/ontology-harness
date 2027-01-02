# @ontology-harness/ontology-modeling

本体建模域 **Host 服务插件包**（D1）。实现 Palantir Ontology 口径的本体建模、校验、发布、
语义注册表登记、下线/归档、资产清单查询与导出，并向 DSH 宿主贡献应用服务与 `ontology_*` 工具；
Slice 2 补齐 UI 支撑读接口、REP-01 需求增补口径、资产导出与 B-06 跨域端口，另提供进程内 Client 网关适配器。
Slice D1-E 追加演化治理（标记维护 + EVO-01~03）、只从可用冻结快照编译的运行时制品与查询/导出、
版本差异四类变更、跨域影响分析，以及 5 个缺省不注册的增补 `ontology_*` 工具与增补 Client 网关。

## 分层

| 目录 | 职责 |
| --- | --- |
| `src/models/` | 四个聚合记录与子实体、状态机迁移表、端点/引用键解析 |
| `src/rules/` | REF-01~03、INV-01~06/16/17、R-06 准入规则，返回 yaml 中文 `violationMessage`；D1-E 追加 EVO-01~03（增补口径） |
| `src/repository/` | `Repository`/`OntologyStore` 接口、内存仓储、JSON 文件仓储（原子写）、快照式事务 |
| `src/dtos/` | 应用服务入参/出参 DTO 与 `ActorContext` |
| `src/services/` | 单聚合应用服务：模型、校验、发布、YAML 导入导出、查询、读接口、资产导出、Schema 编译、受限 YAML 编解码、B-09 抽取 Schema 端口适配器、Q-06 模型名称只读端口适配器、治理观测本体只读适配器；D1-E 追加演化标记、制品编译/查询导出、版本差异、影响分析与制品只读端口适配器 |
| `src/services/export/` | 纯 TS 导出 writer：CSV（BOM + RFC4180 + CRLF）、最小 OOXML XLSX、ZIP（deflateRaw + CRC32） |
| `src/api/` | 权限守卫、跨聚合编排 `OntologyApi`、7 个 `ontology_*` 工具 + 5 个增补工具（可选）、`createOntologyClientGateway` 与 `createOntologyEvolutionClientGateway`、Typert Remote 门面 `remote.ts` |
| `src/plugin.ts` | Host 插件入口（`ctx.provide` / `ctx.tools.register` / `ctx.emit`） |
| `src/smoke.ts` | 端到端 smoke（19 步真实断言，失败返回非零退出码） |

## 聚合与行为映射

| 聚合 | 行为 | 说明 |
| --- | --- | --- |
| AGG-ONTOLOGY-MODEL | FUNC-01/02/03/04/05/28 | 模型属性与 `OntologyElementDefinition` 子实体同属一个聚合 |
| AGG-ONTOLOGY-VALIDATION | B-03 | 校验记录只增不改（append-only） |
| AGG-ONTOLOGY-RELEASE | B-01、B-04、FUNC-27 | 版本快照不可变 |
| AGG-SEMANTIC-ENTRY | B-02、B-05 | 语义注册表条目登记与失效 |
| AGG-AGENT-APP（D4） | B-06 | 经 `AgentAppBindingPort` 跨域失效绑定；默认实现只发出 `ONTOLOGY_RELEASE_INVALIDATED` 事件，不持久化 |

跨聚合联动由 `OntologyApi` 在**同一事务**内同步编排，任一步失败整体回滚：

- FUNC-02 → B-03
- FUNC-03 → B-01 → B-02
- FUNC-04 → B-04 → B-05（→ B-06 端口）
- FUNC-27 → B-05（→ B-06 端口）

B-06 端口调用发生在 `OntologyReleaseService.emitInvalidated`，仍处于 `OntologyApi` 的事务内：
端口抛错则整次状态迁移与条目失效一并回滚（`agent-app-port.test.ts`、smoke 第 19 步覆盖）。
端口可由 `new OntologyApi(store, events, agentAppPort)` 注入，便于 D4 落地后替换为真实实现。

权限守卫在事务外执行，`requiredPermissions` 逐条取自 yaml/m2，角色映射取自 yaml/m5；
系统行为 B-01~B-06 的 `requiredPermissions` 为空，不受角色限制。

## 状态机（严格按 M1）

- 模型：草稿 → 已发布 → 已归档；草稿 → 已归档；已发布 → 已发布（再次发布）。已归档只读。
- 发布版本：可用 → 已停用 → 已归档；可用 → 已归档。
- 语义条目：有效 → 失效。
- 删除（FUNC-28）：仅草稿且从未发布，逻辑删除模型、元素与校验记录（`flag=1`）。

## 校验项（FUNC-02 固定 6 项）

1. 元素结构完整性（含 ONE_OR_MORE 基数与必填/枚举）
2. 元素标识唯一性（INV-01，同类型内）
3. 链接类型端点有效性（INV-16）
4. 引用定义有效性（INV-17）
5. 接口实现一致性
6. 操作类型写回目标与函数引用有效

`passedCheckItems == totalCheckItems` 才判 `通过`（INV-03），校验结论回填模型 `latestValidationResult`。
R-06 发布准入要求：模型状态 ∈ {草稿, 已发布} 且最近校验结论 = 通过。

## 持久化

零原生依赖。默认 `createJsonFileStore('data/ontology-harness.json')`：事务成功后临时文件 + rename 原子写盘，
启动时自动加载；`createMemoryStore()` 供测试使用。两者实现同一接口，后续可替换 SQLite 而不改服务层。
事务通过 `structuredClone` 快照实现，失败时四个集合整体还原。

## 工具清单（`dsh.plugin.tools`）

| 工具 | 行为 |
| --- | --- |
| `ontology_model_save` | FUNC-01（无 `modelCode` 新建，有则维护属性） |
| `ontology_element_save` | FUNC-01（元素定义，`mode=merge|replace`） |
| `ontology_model_validate` | FUNC-02 → B-03 |
| `ontology_model_publish` | FUNC-03 → B-01 → B-02 |
| `ontology_release_transition` | FUNC-27 → B-05 → B-06 |
| `ontology_model_archive` | FUNC-04 → B-04 → B-05 → B-06 |
| `ontology_asset_query` | Q-01 / REP-01 |

工具参数在入口做类型/枚举校验，错误统一为 `DomainError`，`message` 为中文提示。

### 增补工具（SUPP-D1-EVO-04，缺省不注册）

`package.json` 的 `dsh.plugin.supplementTools` 单独登记下列 5 个工具，**既有 `tools` 七项不变**；
只有插件配置 `evolutionTools: true`（组合包补丁已置真）或运行时配置覆盖为真时才注册，共 12 个：

| 工具 | 增补编号 | 权限 |
| --- | --- | --- |
| `ontology_evolution_save` | SUPP-D1-EVO-02 | PERM-FUNC-01 |
| `ontology_runtime_artifact_get` | SUPP-D1-EVO-01 | PERM-Q-01 |
| `ontology_runtime_artifact_export` | SUPP-D1-EVO-04 | PERM-Q-01 |
| `ontology_release_diff` | SUPP-D1-EVO-03 | PERM-Q-01 |
| `ontology_impact_analyze` | SUPP-D1-EVO-03 | PERM-Q-01 |

入参 `evolution` 为 `null` 与缺省等价（保留既有标记），空对象 `{}` 清除标记；
`aliases` 必须是字符串数组、`deprecated` 必须是布尔值，越界即中文报错。

## UI 支撑读接口（Slice 2）

`OntologyReadService` 提供界面所需的只读视图，均经 `OntologyApi` 的权限守卫：

| 方法 | 用途 | 口径 |
| --- | --- | --- |
| `listModels` | S01 列表 | 全部 `flag=0` 模型（含已归档），`updatedAt` DESC → `modelCode` ASC |
| `getModelDetail` | S02 主从表单 | 单模型视图 + 有效元素定义；不存在报 `本体模型不存在或已删除` |
| `listReleases` | S03 列表 | 可按 `modelCode` 过滤，`releaseTime` DESC → `releaseCode` ASC |

`toModelView` / `toReleaseView` 把 Host 记录映射为契约中的中立视图，供网关与渲染共用。

## REP-01 查询与资产导出（Slice 2）

yaml 建模的 C01~C06、10 列结果列、排序与分页口径保持不变；需求 §5.2.1 的四项增补按契约常量实现：

- **OPEN-01**：`modelKeyword` 对 `modelName` / `modelCode` 任一 `includes` 命中。
- **OPEN-02**：`releasedFrom` / `releasedTo` 按模型下所有版本 `releaseTime` 的最大值过滤；
  无发布版本的模型在给定时间范围时被排除。
- **OPEN-03**：`summary` 三指标基于**过滤后全量**结果集计算，与分页无关。
- **OPEN-04**：`AssetExportService.exportAssetList` 复用同一过滤口径（`queryExportRows`，忽略分页），
  CSV 带 UTF-8 BOM、CRLF、RFC4180 转义；XLSX 为最小 OOXML（`inlineStr`，工作表名 `本体模型资产清单`），
  文件名 `ontology-asset-list.csv` / `.xlsx`。非法格式报 `导出格式只支持 XLSX 或 CSV`。

导出链路零第三方依赖（`services/export/` 内的 CSV/XLSX/ZIP writer 均为纯 TS）。

## Client 网关适配器

`createOntologyClientGateway(api, actor)` 把 `OntologyClientGateway` 命令转成 `OntologyApi` 调用，
并暴露 `actor.permissions`（角色权限 ∪ 显式权限）供界面做行动点门禁。
权限守卫仍在 Host 侧，`DomainError` 的 `code` / `message` 原样透传，界面不改写文案。
进程内网关保持同步口径不变；真实 DSH 的 Client→Host 传输由下述 Typert Remote 门面承载。

## Typert Remote 门面（`src/api/remote.ts`）

`OntologyRemoteController extends TypertRemoteService`（`@deepseek-ai/dsh-typert-protocol`），
`super(ctx, 'ontologyRemote', { namespace: 'ontology' })`，以 `@Remote('<端口名>')` 暴露
`actor()` + 15 个网关方法（方法名与 `OntologyClientGateway` 逐字一致；严格 Remote 要求
**必填单对象入参**，进程内可选的 `PageCommand` 等在 wire 面必填，Client 适配器缺省补 `{}`）。
全部委托既有 `createOntologyClientGateway(api, actor)`，既有服务签名、JSON 仓储与工具定义零变更。

- **失败边界（唯一 catch）**：`DomainError` → `RemoteError(code, message, details, { cause })`，
  code 与中文 `violationMessage` 原样保留；非 DomainError 原样抛出（上游折成 `gateway/internal`）。
- **actor 来源**：`options.actor` 显式注入；缺省沿用 Host 插件既有口径 `DEFAULT_PLUGIN_ACTOR`
  （`actorId='dsh-host'`，ROLE-01 本体建模师）。**当前未做平台 Peer 主体 → ActorContext 的映射**，
  多用户按调用方鉴权的接线待自测步核验；权限守卫仍逐调用执行（M5：ROLE-01 授予
  PERM-FUNC-01/02/03/04/05/27/28 + PERM-Q-01/Q-06）。
- **远端主体门禁**：每次调用先经 `principalOf(ctx.invocation)` 判定主体。owner 与进程内调用
  （上游返回 `undefined`）沿用配置主体；**非 owner 主体以 `PERMISSION_DENIED` 拒绝**
  （中文「当前调用主体未映射到本体建模角色，拒绝执行本体建模操作」，details 带 `principalKind`），
  避免远端调用沿用 ROLE-01 配置主体提权。与知识库域门面同口径。
- **服务来源**：`options.api` 显式注入，缺省读 `ctx.ontology`（由 `ontology-modeling` 插件 provide）；
  缺失时显式抛错，不静默降级。
- 本文件**不进 `api/index.ts` barrel**：Node 侧既有测试不因门面拉入 typert-protocol。

### 生成物与依赖前置条件（自测步核验）

- `exports["./typert"] → lib/typert.host.js`、`exports["./remote"] → lib/typert.remote-client.js`
  为**官方 Typert 生成器产物**，本步不手写、不生成；生成前 Client 打包（ui-ontology `build:client`）会显式报错。
- `@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2` 已按上游 cookbook 声明为 optional peer + devDependency
  （版本取自 `platform/runtime-version.json` 的 `dshVersion`）；**真实可解析性未验证，本步不安装**，
  安装前本包 `tsc -b` 无法通过 `remote.ts` 的模块解析。
- `@Remote` 是标准（TC39）方法装饰器，收 `ClassMethodDecoratorContext`；本包 tsconfig **不开**
  `experimentalDecorators`（开启会降级成 legacy 三参调用，与上游签名不兼容）。
  依据：0.4 `docs/api-gateway.md` 明写「Standard decorator initializers」，上游 base tsconfig 亦未开该开关。
- **code 约定张力**：上游约定 RemoteError code 为 `<domain>/<reason>` 且经 `RemoteErrorDetailsMap`
  声明合并收窄；本域按工单要求保留 DomainError 既有 code（如 `REF_01_VIOLATION`）原样过线，
  未注册进上游 code 表，类型上以构造参数断言过渡——是否改码表属后续决策，本步不扩scope。
- 门面单测 `tests/remote-facade.test.ts` 以 vi.mock 替身驱动 protocol（记录 @Remote 注册名、
  同构 RemoteError），真实协议行为待自测步核验。

## B-09 抽取 Schema 端口适配器（Slice 4）

`PublishedReleaseExtractionSchemaAdapter` 实现契约包的 `OntologyExtractionSchemaPort`，
是知识库域 B-09 本体抽取的唯一 Schema 输入来源（需求 §2.2.7 B-09 步骤 1「按可用发布版本编译 Schema 抽取」）：

- 只取 `releaseStatus='可用'` 的发布版本，按 `releaseTime` DESC → `releaseCode` ASC 选最新一条
  （与 `OntologyReadService.listReleases` 同口径）。
- 复用 `parseVersionSnapshot` 读取**发布时冻结**的 `compiledSchema`，不读草稿元素定义、不重新编译；
  发布后维护草稿不影响抽取输入（`extraction-schema-adapter.test.ts` 覆盖快照冻结）。
- 最新版本下线后自动回退到上一个可用版本；全部下线/归档或模型无发布版本时返回 `null`，
  调用方按 R-05 不通过降级跳过，不阻塞文档解析/索引/知识库启用。
- 纯只读：不写入任何仓储记录，也不需要 `ActorContext`（B-09 `requiredPermissions` 为空）。
- 快照携带 `schemaDigest`（返工 CR-02）：对 `schemaDigestPayload` 的规范化输入取 sha256，
  只覆盖参与抽取的元素/关系类型与发布版本标识，元素/属性/接口插入顺序不影响结果，
  换发布版本即变化；`modelName` 等非抽取事实不参与摘要。适配器本身仍只读，摘要即时计算不落库。

适配器由组合根（`bundle/knowledge-base`）注入知识库 Host 插件，
`ontology-modeling` 与 `knowledge-base` 两个 Host 包之间不产生直接依赖。

## Q-06 模型名称只读端口适配器（Slice 4）

`OntologyModelQueryAdapter`（`services/ontology-model-query-adapter.ts`）实现契约包的
`OntologyModelQueryPort.findModelName(modelCode)`，供知识库域 Q-06 / REP-06 的 J02 关联取模型名称：

- 只读 `store.models.list()` 按 `modelCode` 精确匹配，返回 `modelName`；未命中返回 `undefined`，
  由查询侧按 LEFT JOIN 落 `null`，不抛错、不阻断查询。
- 与 B-09 端口口径不同：**不要求存在可用发布版本**，草稿模型与发布版本下线后仍返回名称，
  历史 ABox 实例的查询结果不受发布状态影响；模型改名后返回最新名称。
- 纯只读：不写入任何仓储记录，也不需要 `ActorContext`（Q-06 权限只绑定行为，不绑定 REP 对象）。
- 缺省实现为契约包的 `EmptyOntologyModelQueryPort`（恒返回 `undefined`），
  D1 适配器由组合根（`bundle/knowledge-base`）注入，两个 Host 包之间不产生直接依赖（C-03）。
- `model-query-adapter.test.ts` 覆盖草稿取名、多模型互不串名、未知/空编码落 `undefined`、
  发布版本下线后仍取名、改名后取最新名称。

## 演化治理与运行时制品（Slice D1-E）

### 演化标记（SUPP-D1-EVO-02）

`OntologyEvolutionService.saveEvolution` 维护单个元素的 `deprecated / supersededBy / aliases[] /
changeSummary / effectiveRelease`：**省略 `evolution` 保留既有标记，空对象清除标记**；
`saveElements` 整表保存同样保留未提及元素的标记。落库前按 EVO-01 → EVO-02 → EVO-03 校验，
任一不通过整次保存回滚（`store.models.list()` 字节不变）：

| 规则 | 口径 | 错误码 |
| --- | --- | --- |
| EVO-01 | `supersededBy` 必须指向同模型同元素类型的既有元素，且不能指向自身 | `EVOLUTION_REF_INVALID` |
| EVO-02 | 替代关系不得成环（`details.cycle` 给出闭环路径；自环由 EVO-01 先拒绝） | `EVOLUTION_CYCLE` |
| EVO-03 | 别名不得与自身标识、其他元素标识或其他元素的别名重复 | `EVOLUTION_ALIAS_INVALID` |

### 运行时制品（SUPP-D1-EVO-01 / 04）

`compileRuntimeArtifact(release, snapshot)` **只消费发布版本的冻结快照**，产出 O-R-R-A 全要素
（对象/属性/链接类型、接口、操作类型、函数、规则）+ 抽取 Schema + 操作/工具规格 + 权限映射 +
结构版本 / 内容摘要 / 血缘。摘要按 `runtimeArtifactDigestPayload` 规范化后 sha256：
数组一律排序、可选值归一为 `null`，**血缘不含 `releaseStatus`**，故版本下线不改变历史制品字节。

- `OntologyArtifactService.getArtifact` 省略版本时取最新「可用」版本（`releaseTime` DESC → `releaseCode` ASC）；
  草稿模型 / 已停用 / 已归档一律 `ARTIFACT_RELEASE_UNAVAILABLE`，跨模型版本 `PRECONDITION_FAILED`。
- `exportArtifact` 输出 `JSON.stringify(artifact, null, 2) + '\n'`，文件名
  `ontology-artifact-<releaseCode>.json`、`mimeType=application/json`，重复导出字节一致。
- `assertArtifactDigest` 在出口校验内容与摘要，被篡改报 `ARTIFACT_DIGEST_MISMATCH`。
- `PublishedReleaseRuntimeArtifactAdapter` 实现跨域只读端口，无可用版本 / 跨模型 / 已停用一律返回 `null`（降级不抛错）。

### 版本差异与影响分析（SUPP-D1-EVO-03）

`diffElementDefinitions` 只比对两个冻结快照：定义字段变化判「修改」（字段名升序，演化字段以
`evolution.<field>` 报告）；目标版本新标记 `deprecated` 判「废弃」；被移除元素由新增元素的
`aliases` 或旧元素的 `supersededBy` 承接时判「重命名」，**一个旧元素只被承接一次**，跨元素类型不承接。
同一版本比对报 `INVALID_QUERY_PARAM`，跨模型报 `PRECONDITION_FAILED`；已停用/已归档版本仍可比对。

`OntologyImpactService` 在差异之上经跨域只读端口取知识库、实例占用与应用绑定，给出
「重建知识库抽取 / 重新发布Agent应用 / 无需处理」建议与中文理由，**不自动迁移、不自动重新发布**。
端口未装配时对应段 `available=false`、计数为 0，并在 `unavailableReasons` 显式给出原因常量。

## 治理观测本体只读端口适配器（Slice 9 后续增强）

`GovernanceOntologyReadAdapter`（`services/governance-ontology-read-adapter.ts`）实现契约包的
`GovernanceOntologyReadPort.snapshot()`，为治理观测指标（`ontology-scale` / `pending-gaps` / `version-drift`）
提供 D1 只读快照：

- 统计模型总数/已发布与已归档模型数、有效元素总数（`activeElements`）、可用发布版本数、最近校验不通过模型数，
  并逐模型给出当前可用发布基线（`currentReleaseCode` 与按 `schemaDigestPayload` 计算的 `currentSchemaDigest`）；
  可用发布版本选择口径与 B-09 `PublishedReleaseExtractionSchemaAdapter` 一致（`releaseTime` DESC → `releaseCode` ASC）。
- 纯只读，不写仓储、不要求 `ActorContext`；由治理观测组合包在组合根注入，两个 Host 包之间不产生直接依赖（C-03）。
- `tests/governance-read-adapter.test.ts` 覆盖空仓储、多模型统计、可用版本基线与摘要稳定性、归档/校验失败计数。

## 约定与残留风险

- 分隔符：链接类型 `relatedDefKey` 用 `->`，其余元素用 `,`（yaml 未显式规定，按最小实现约定）。
- INV-17 保存期只校验 `parentDefKey`（严格按 yaml 表达式）；`relatedDefKey` 的写回目标与函数引用完整性由校验项 6 覆盖。
- yaml FUNC-01 未规定编辑元素后重置最近校验结论，故编辑后可能保留旧的 `通过`；FUNC-05 导入则按 yaml 后置条件重置为 `未校验`。
- INV-06 是「同一发布版本内跨元素类型」唯一，跨类型同标识可保存、可校验通过，但会在 B-02 失败并回滚整次发布。
- `saveElements` 对相同 `(elementType, elementKey)` 的行按合并处理，故 INV-01 不会由界面重复行触发；
  保存期拒绝路径由 INV-16/INV-17 覆盖，INV-01 由 `rules.test.ts` 覆盖。
- REP-01 的 yaml 口径 C01~C06 不变，需求 §5.2.1 的四项差异已按增补口径实现（OPEN-01~04，见根 README）。
- DSH 运行时不引入硬依赖（仅 optional peerDependency 声明），插件只依赖本地最小契约。
  形状已按上游真实 seam 对齐：模块导出 `inject = ['tools']`（cordis 据此注入服务），
  `ctx.tools` 缺失时**显式抛错**而非静默跳过；工具带 `output { schema, render }` 与异步 `execute`
  （上游 `ToolRuntime.register` 的硬性要求），`handler` 保留为 Node 侧同步口径；
  注册完成后经 `ctx.logger.info` 输出全部工具名，供启动日志核验。
  包根入口 `dist/index.js` 的 `default` 即插件对象，cordis 按包名解析可直接装载。
  `dsh.plugin` 是本项目自有台账字段，**上游不存在该字段**，不参与装载。
  真实装载由根 `platform/` 基座核验，**结论以 smoke 证据为准，未通过前不宣称已验证**。
- D1-E：`exportYaml` / `importYaml` 仍按 yaml 七模型字段往返，**不携带演化标记**，导出再导入会丢标记；
  如需 YAML 承载须先改 yaml（本切片不改）。
- D1-E：制品只能从「可用」版本编译，版本下线后历史制品不可再编译（差异与影响分析仍可比对），
  需长期留存应在版本可用时导出落盘。
- D1-E：应用绑定影响段恒为空（D4 未落地，默认空端口显式标注不可用），Slice 6 注入真实端口后才有应用侧建议。
- D1-E 的编译、测试与增量覆盖率**已在自测步执行并通过**（`pnpm -r build`、`pnpm test`、
  `pnpm demo:ui` 107/107，增量行 99.87% / 分支 95.88%）；
  **真实 DSH 运行时的 12 工具装载冒烟仍未执行**，属 Slice 8。

## 命令

```bash
pnpm --filter @ontology-harness/ontology-modeling test
pnpm --filter @ontology-harness/ontology-modeling build
pnpm --filter @ontology-harness/ontology-modeling smoke   # 需先 build，入口 scripts/smoke.mjs 加载 dist
```
