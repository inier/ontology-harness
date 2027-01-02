# @ontology-harness/knowledge-base-bundle

知识库域（D2 / Slice 3 解析索引检索 + Slice 4 ABox 与作废链路）的 **DSH 组合包**：
把知识库 Host 插件与 Client 界面插件组合挂载，**不修改 DSH 核心配置**（C-01）。

## 挂载清单

| 半区 | 被挂载包 | id | 贡献 |
| --- | --- | --- | --- |
| host | `@ontology-harness/knowledge-base` | `knowledge-base` | 服务键 `knowledgeBase` + 16 个 `kb_*` 工具 |
| client | `@ontology-harness/ui-knowledge` | `ui-knowledge` | 菜单 `menu-kb`（六个叶子全部有屏幕）+ 6 个界面（S05~S10） |

Slice 4 补齐 S10（`frmOntologyGraphQuery` / Q-06）后，MU 六个叶子与 yaml 副本一致，
不再剔除任何叶子，`src/menus.ts` 中的剔除登记随之移除。

组合包另依赖 `@ontology-harness/ontology-modeling`（D1），**只用于端到端演示与集成测试的组合根装配**：
把 D1 的可用发布版本编译 Schema 端口注入知识库 Host 插件；Slice D1-E 反向把本域的
`KnowledgeOntologyImpactQueryAdapter` 注入 D1 的 `OntologyApi`（影响分析只读端口）。
它不是本组合包挂载的插件，`dsh.bundle.plugins` 与 `cordis.patch.yml` 仍只有上述两行；
两个 Host 包之间不产生直接依赖（C-03），只在组合根相遇。

## 声明与补丁

- `package.json` 的 `dsh.bundle`：`id=knowledge-base`，`patch="./cordis.patch.yml"`；
  `plugins` 是本仓库的挂载台账，DSH 实际消费的是 `patch`。
- `cordis.patch.yml`：语法对齐 `dsh-harness/packages/bundle/*/cordis.patch.yml` —— 顶层是操作数组，
  一次 `- insert:` 新增两行，行形如 `{id, name, config?}`，`name` 为被挂载包名；
  Host 行 `config.dataFile` 缺省 `data/knowledge-base.json`。
  行内不写 `runtime/entry`：Host/Client 半区由被挂载包自身的 `dsh.plugin` / `dsh.client` 声明。
- `exports["./cordis.patch.yml"]` 与 `files` 均包含补丁文件，保证随包发布后可被 plugin-manager 解析。
- `src/bundle.ts` 导出 `knowledgeBaseBundle`（含 `patch`），与上述声明保持一致；
  `src/index.ts` 另导出 `src/e2e-demo.ts` 的 `runKbDemo` 与报告类型，供测试与外部复用。

`tests/bundle.test.ts` 读取 `cordis.patch.yml`，断言补丁为操作数组、两行 `id/name` 与清单一致、
行内不含非 DSH 字段，并核对三处声明（代码清单 / `dsh.bundle` / 补丁）以及被挂载包的 `dsh.plugin`、
`dsh.client` 入口逐项一致，另在本地 ctx 桩上同时装载两个插件验证服务贡献与 16 个工具注册。
补丁解析只实现本包用到的 `- insert:` 子集，不复用 D1 的受限 YAML 编解码器，保持知识库域包独立性（C-03）。

DSH 运行时未引入，装载验证基于本地最小契约桩，**未在真实 DSH 运行时中装载验证**。

## Host↔Client 真实链路集成

组合包同时依赖 Host 与 Client，因此在此承载两者的**真实装配**（Client 包本身只依赖契约）：
`createMemoryKnowledgeStore()` → `new KnowledgeApi(store, deps)` →
`createKnowledgeClientGateway(api, actor)` → `createKnowledgeUiController(gateway)`，
界面行动点直接驱动真实 Host 服务与仓储。

- `tests/kb-integration.test.ts`：建库 → 启用 → 建数据源 → 同步 → 触发解析 → 执行解析任务的全链路，
  断言 Host 聚合与分块落地、`kb_*` 工具与界面共用同一仓储、yaml `violationMessage` 逐字透传
  （REF-04 / REF-07 整批回滚 / INV-20 / 前置条件）、解析失败不回滚录入、
  LJ-07 停用事件经 `ctx.emit` 发出且联动计数如实为 0、接入凭据只以脱敏字段离开 Host、
  REP-02 CSV/XLSX 真实字节，以及 JSON 文件仓储重载后界面仍读到同一批数据。
  Slice 4 追加「ABox 抽取链经组合包配置接线」一组：经 `KnowledgePluginConfig` 注入
  `extractionSchemaPort`（D1 发布版本适配器）、`graphStoreProvider`、`ontologyModelQueryPort`、
  `agentAppBindingQueryPort`，断言解析即触发 B-09/B-10 并投影、图存储故障只降级不阻塞、
  FUNC-29 联动 B-12/B-11 且 INV-18 保留其他来源实例、R-01 有效绑定阻止 FUNC-10 与解除后 LJ-11 级联，
  以及缺省配置下 R-05 跳过抽取、作废任务记录「未装配本体图存储」跳过原因。
- `tests/ontology-impact-integration.test.ts`（Slice D1-E）：把**真实**知识库影响适配器注入**真实**
  `OntologyApi`，用两个已发布版本的冻结快照做差异与影响分析，断言知识库段可用 / 应用段显式不可用、
  有效与失效实例计数、未标注发布版本分组、逻辑删除与跨模型隔离、重建建议与中文摘要，
  并核对两个 Host 包的 `dependencies` 仍只有 `@ontology-harness/contracts`（C-03）。
- `src/e2e-demo.ts` + `scripts/e2e.mjs`：可运行的端到端演示，逐个执行 **MU 19 个行动点**并覆盖关键异常与边界，
  任一步失败返回非零退出码。演示使用临时随机密钥与显式标注的占位口令，不含真实凭据。

### 演示的两套插件配置

同一份步骤台账与行动点覆盖集下跑两条链路，各自独立仓储与组合根（互不污染统计口径）：

| 组合 | 配置 | 覆盖 |
| --- | --- | --- |
| A 纯解析索引 | `chunkSize=20`，不装配抽取链与图存储 | 弹窗与脱敏回填、数据源同步、异步解析成功/失败、REP-02 查询导出、普通 RAG 与图谱增强降级、权限拒绝、FUNC-29/FUNC-10 作废（B-11 计数为 0）、**CR-01 遗留待解析任务的级联收敛与作废后 drain 可用性**、空结果 S10 |
| B ABox 全链路 | `chunkSize=200`，装配 D1 发布版本端口 + 本地规则抽取 + 本地图存储 | R-05 发布前跳过 → D1 发布 → B-09/B-10 抽取建链与投影 → **CR-02 溯源 13 要素写入核对** → 图存储故障降级 → 图谱增强一跳扩展 → **FUNC-11 证据包（有证据/无证据两条命中）** → Q-06/REP-06 查询与双表导出（**含溯源增补列与导出表头**）→ FUNC-29（B-12/B-11 + INV-18 隔离）→ FUNC-10（R-01 边界 + LJ-11 级联） |

分块上限必须分开：标注行（`[对象] …` / `[链接] …`）要整行落在同一分块才能被按行解析，
而组合 A 的 `chunkSize=20` 恰好把两段正文切成 2 块以演示 S09 本地分页，两者不能共用一个值。

作废行动点一律经 `makeVoidAct` 执行（S-06）：先重选当前行撤销残留确认态，再触发一次「只登记确认态、
不进 Host」的调用并以界面元素入台账（步骤名后缀 ` · 未确认不提交`），最后才真实提交。
因此行动点覆盖集与作废步骤断言仍只统计真实提交，确认步不污染 19 个行动点口径。
组合 A 在 FUNC-10 之前额外留一篇「待解析遗留件」及其待执行解析任务，用于核对
`convergedTaskCount = 1`、任务收敛为 `成功 + skipReason`，以及作废后 `drainParseTasks` /
`drainVoidTasks` 均返回空批而不抛错（CR-01）。该文档使组合 A 的级联作废口径由 2 篇变为 **3 篇**。

产物：`kb-demo.html`（组合 A 六屏）、`kb-demo-abox.html`（组合 B 六屏）、`kb-demo.log`、
`kb-demo-report.json`（含 `aboxHtmlPath`）、REP-02 CSV/XLSX 与 REP-06 XLSX（双表）/CSV（仅对象主表）。
两份 HTML 的渲染状态一律取自 Client 控制器当前态，不写死样例数据。

```bash
pnpm --filter @ontology-harness/knowledge-base-bundle test
pnpm --filter @ontology-harness/knowledge-base-bundle build
pnpm --filter @ontology-harness/knowledge-base-bundle demo:kb           # 需先 build，产物落到临时目录
pnpm --filter @ontology-harness/knowledge-base-bundle demo:kb <目录>   # 指定产物目录（用于留存证据）
```

根目录 `pnpm demo:kb` 会先 `pnpm -r build` 再运行本包演示。
演示验证的是「Client 控制器 → 进程内真实 Host 服务 → 仓储」的业务链路，
**不等同于真实 DSH 前端渲染验收**（属 Slice 8）。
