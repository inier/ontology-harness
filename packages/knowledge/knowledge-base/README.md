# @ontology-harness/knowledge-base

知识库域（AGG-KNOWLEDGE-BASE）DSH **Host 插件包**。阶段三 Slice 3 / D2 端到端切片，
交付「知识库 → 数据源 → 文档 → 异步解析 → 分块与向量索引 → 普通 RAG 检索 → REP-02 查询」核心链路。

- 插件标识：`knowledge-base`（`package.json` 的 `dsh.plugin`）
- 服务键：`knowledgeBase`（`ctx.provide`）
- 工具：10 个（`ctx.tools.register`）
- 只依赖 `@ontology-harness/contracts`，不依赖 DSH 核心源码，不复制 jonex / code-paas / techbase 代码。

## 能力与行为映射

| 行为 | 名称 | 入口方法 | 工具 | 权限 |
| --- | --- | --- | --- | --- |
| FUNC-06 | 新建/维护知识库 | `saveKnowledgeBase` / `listKnowledgeBases` / `getKnowledgeBase` | `kb_save` | PERM-FUNC-06 |
| FUNC-09 | 启用/停用知识库 | `toggleKnowledgeBase` | `kb_toggle` | PERM-FUNC-09 |
| FUNC-33 | 登记/维护知识数据源 | `saveDataSource` / `toggleDataSource` / `listDataSources` | `kb_data_source_save` | PERM-FUNC-33 |
| FUNC-34 | 触发数据源同步 | `syncDataSource` | `kb_data_source_sync` | PERM-FUNC-34 |
| FUNC-07 | 上传/录入知识文档 | `uploadDocument` / `pushDocument` / `listDocuments` / `getDocumentDetail` | `kb_document_upload`、`kb_document_push` | PERM-FUNC-07 |
| FUNC-08 | 触发文档解析与索引 | `triggerParse` | `kb_document_parse` | PERM-FUNC-08 |
| B-07 | 解析文档并生成分块 | `runParseTask` / `drainParseTasks` | `kb_parse_task_run` | 无（系统行为） |
| B-13 | 数据源文档入库 | `syncDataSource` / `pushDocument` 内部 | — | 无（系统行为） |
| Q-02 | 查询知识库文档与索引状态 | `queryDocuments` / `exportDocuments` | `kb_document_query` | PERM-Q-02 |
| FUNC-11 | 知识检索测试 | `searchKnowledge` | `kb_search` | PERM-FUNC-11 |

角色：`ROLE-02` 知识库管理员（11 项权限）、`ROLE-AUTO-02` 文档索引器（B-07/09/10/11/12/13）。
权限守卫在事务外执行，`DomainError.message` 为 yaml `violationMessage` 中文原文。

## 目录结构（jonex 能力分层）

```
src/
  api/          应用服务编排、权限守卫、工具注册、Client 网关适配
  models/       聚合与实体记录 + 状态机迁移表
  rules/        REF-04~09、INV-07/08/09/10/20、R-07 判定
  repository/   仓储接口 + 内存实现 + JSON 文件实现（事务快照回滚）
  services/     知识库/数据源/文档/分块/查询/检索/读服务 + 导出写盘器
  workers/      B-07 异步解析任务执行器
  integrations/ 凭据加解密与脱敏、解析/索引/检索/出站拉取适配器、图谱增强占位
  contracts/    provider 扩展点接口（本包内定义，宿主可替换实现）
  dtos/         入参 DTO 与 ActorContext
  plugin.ts     DSH Host 插件入口
```

## 文档状态机

`待解析 → 解析中 → 已索引`，失败分支 `解析中 → 解析失败`，`解析失败 → 解析中` 可重试。
`作废中 / 已作废` 属 Slice 4（FUNC-10 / FUNC-29 / B-11 / B-12），本切片只登记台账与枚举，不实现迁移。

知识库状态机：`草稿 → 已启用 → 已停用 → 已启用`；`已作废` 不可维护。
仅「已启用」的知识库可接收文档、触发同步与执行检索测试。

## 异步解析任务语义（诚实说明）

`FUNC-08 triggerParse` 只做入队：写入 `ParseTask`（`待执行`）、文档置 `解析中`、
`attemptCount` 取该文档历史任务数 + 1，然后**立即返回**。
`B-07` 由 `ParseWorker.execute(parseTaskId)` / `drain()` 独立执行：取正文 → 切分 → 写向量索引 →
落分块 → 回写文档终态与任务终态。

本切片**没有接入真实消息队列或定时器**：任务队列持久化在仓储中，执行时机由宿主（工具
`kb_parse_task_run`、Client 行动点或 e2e 演示）显式驱动。接入 MQ / 调度器是后续切片的工作。

失败处理按需求 Q-2-01：解析失败**不回滚** FUNC-07 / FUNC-08 已提交的文档与任务，
只把文档置 `解析失败` 并写 `parseFailureReason`、任务置 `失败`，不向调用方抛异常。
索引写入先于分块落库，索引不可用时不会留下半截分块。

## Provider 扩展点

`KnowledgeApiDependencies` 注入六个 provider，默认实现全部为本地零外部依赖版本：

| 扩展点 | 默认实现 | 替换目标 |
| --- | --- | --- |
| `CredentialCipher` | `LocalCredentialCipher`（AES-256-GCM + scrypt） | 宿主 KMS |
| `ParseProvider` | `LocalParseProvider`（按 DOC_TYPE 判多模态，从 `content` 取正文） | 真实多模态解析服务 |
| `IndexProvider` | `LocalVectorIndexProvider` + `LocalIndexStore`（词元倒排） | Milvus 类向量库 |
| `RetrievalProvider` | `LocalRetrievalProvider`（词元重合打分） | LightRAG 类检索服务 |
| `DataSourceProvider` | `LocalDataSourceProvider`（从接入配置读 `documents`） | 真实出站 API / 对象存储 |
| `GraphRetrievalProvider` | `UnavailableGraphRetrievalProvider` | Slice 4 本体图谱增强检索 |

图谱增强检索本切片**只留扩展点与降级开关**：`searchKnowledge({ graphEnhanced: true })`
在图 provider 不可用时降级为普通 RAG，返回 `degraded: true` 与
`degradeReason = 本体图谱增强检索属 Slice 4，当前不可用，已降级普通 RAG`。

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

## REP-02 查询与导出

`queryDocuments` 逐字实现 yaml REP-02 的 C01~C06、11 结果列、
`kb.kbName ASC, doc.lastIndexTime DESC, doc.docCode ASC` 排序与 20/100 分页；
需求 §5.2.2 的关键词、文件大小范围、五项汇总、按知识库分组、XLSX/CSV 导出、
20/50/100 可选每页条数与 NULLS LAST 以 `REP02_SUPPLEMENT_*` 显式增补并标注来源。
汇总与分组基于**过滤后全量结果集**，与分页无关；导出行数同样等于全量行数。
CSV 为 RFC4180 + UTF-8 BOM + CRLF；XLSX 为最小 OOXML（inlineStr）+ 自写 ZIP，零第三方依赖。

## 使用

```ts
import {
  KnowledgeApi,
  createMemoryKnowledgeStore,
  createKnowledgeClientGateway,
  createKnowledgePlugin,
  LocalCredentialCipher,
  LocalParseProvider,
  LocalVectorIndexProvider,
  LocalRetrievalProvider,
  LocalDataSourceProvider,
  UnavailableGraphRetrievalProvider,
} from '@ontology-harness/knowledge-base';

const store = createMemoryKnowledgeStore();
const indexStore = new LocalIndexStore();
const api = new KnowledgeApi(store, {
  cipher: new LocalCredentialCipher(process.env.ONTOLOGY_HARNESS_KB_SECRET),
  parseProvider: new LocalParseProvider(),
  indexProvider: new LocalVectorIndexProvider(indexStore),
  dataSourceProvider: new LocalDataSourceProvider(),
  retrievalProvider: new LocalRetrievalProvider(indexStore),
  graphProvider: new UnavailableGraphRetrievalProvider(),
});
const gateway = createKnowledgeClientGateway(api, { actorId: 'admin', roles: ['ROLE-02'] });
```

作为 DSH 插件装载时由 `createKnowledgePlugin(config)` 构造，`runtimeConfig` 覆盖构造期配置；
事件通道优先级为 `config.events` → `ctx.emit` → 内存收集器。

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
视图映射恒列出可选键（`kbDescription`/`ontologyModelCode`/`enabledAt`/`parseTaskId`/`degradeReason` 等），
未设置时值为 `undefined`，因此 `adaptKnowledgeTool` 在 **`execute` 出口**统一递归规范化：
值为 `undefined` 的对象键省略，数组逐元素递归，`null`/`false`/`0`/`''` 等已定义值逐字保留，
不修改入参；契约中这些字段均为 `?:` 可选，省略键与类型语义一致，业务口径不变。
`render` 走 `JSON.stringify` 会天然丢弃这些键，**渲染正常不代表 execute 合规**，不能替代本规范化。
REP-02 导出的 `content` 是 `Uint8Array`，非普通原型同样被宿主拒绝，故出口转成普通数字数组
（字节值与顺序逐字不变，不引入编码约定或新字段）；同进程 `handler` 与 `client-gateway` 仍返回
`Uint8Array`，公共签名未变。契约用例一律经 `execute` 断言（`tests/tool-output-contract.test.ts`）。

## 非目标（Slice 4）

FUNC-10 / FUNC-29 作废、B-09~B-12 本体抽取 / ABox 落库 / 失效 / 清理、Q-06、S10 图谱查询、
图谱增强检索实现。B-06（LJ-07）只通过 `KnowledgeBaseBindingPort` 发事件并返回零计数，
不落库应用能力绑定 —— 该聚合属 D4。

## 验证状态

本包单测覆盖规则、状态机、仓储事务、六个服务、解析 worker、provider 适配器、
权限守卫、工具与插件装载。同进程接线由 `@ontology-harness/knowledge-base-bundle` 的 e2e 演示覆盖。
**已在真实 DSH 运行时（隔离 profile，D1+D2 并存）装载验证**：10 个 `kb_*` 工具注册回执出现在启动
stdout，启动图与 Client 产物齐备，stderr 无装载错误；装载冒烟 10/10 通过。

工具输出 lossless-JSON 契约修复（E2E 必做项 V12）已提交并自测通过：`pnpm -r build` / `pnpm build` /
`pnpm typecheck` 均 exit 0，全仓 1003/1003 用例通过（本包 196/196），`pnpm test:coverage` 同一次运行
67 文件 / 1003 用例通过，本轮增量行 12/12、增量分支 14/14 均 100%。契约用例
`tests/tool-output-contract.test.ts` 覆盖十个工具的 `execute` 返回值、嵌套与边界视图、falsy 保真、
无副作用与 REP-02/导出不回退；另用真实宿主 `dsh-util-values.isJsonValue` / `snapshotJsonValue`
复核 16/16 个返回值合规（10/10 工具，修复前原始视图作对照仍被拒）。真实 DSH 隔离 profile
（D1+D2 并存）装载冒烟 10/10、`platform:smoke` 7/7。
真实浏览器 + agent loop 的 V12 端到端闭环仍由 E2E 角色验收。