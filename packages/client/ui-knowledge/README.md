# @ontology-harness/ui-knowledge

知识库域 **Client 界面插件包**。Slice 3 交付 S05~S09 的**完整屏幕规格**（元素、表格列、对话框、分页、汇总）、
**17 个行动点控制器**与**纯 TS 离线 HTML 渲染器**；界面只依赖 `@ontology-harness/contracts`，
通过 `KnowledgeClientGateway` 接口访问 Host，不反向依赖 Host 包，也不引用 `ui-ontology` 内部实现（C-03 包独立性）。

## 贡献内容

- 菜单 `menu-kb`「知识库」：yaml/mu L22~L40 建模 6 个叶子，本包贡献其中 5 个已实现叶子。
  `KNOWLEDGE_MENU_MU` 保存 yaml 原样副本（保真核对用），`KNOWLEDGE_MENU_DEFERRED_LEAVES` 显式登记剔除的
  `menu-kb-graph-query`（本体图谱查询，Q-06 / REP-06 / S10 属 Slice 4），避免贡献没有屏幕的死菜单项。
- 5 个屏幕与 17 个操作点，`prototypeRef` 对应 UI 原型 S05~S09：

| 屏幕 | 名称 | 类型 | 原型 | 元素数 | 操作点数 |
| --- | --- | --- | --- | --- | --- |
| `frmKbList` | 知识库维护 | LIST_MAINTENANCE | S05 | 10 | 5 |
| `frmKbDataSourceList` | 知识数据源 | LIST_MAINTENANCE | S06 | 10 | 5 |
| `frmKbDocumentList` | 知识文档 | LIST_MAINTENANCE | S07 | 10 | 4 |
| `frmKbDocQuery` | 知识库查询 | QUERY_LIST | S08 | 10 + 4 增补 | 2 |
| `frmKbSearchTest` | 知识检索测试 | QUERY_LIST | S09 | 6 + 1 增补 | 1 |

每个操作点的 `behaviorRef` 必须存在于 `@ontology-harness/contracts` 行为台账，
`permissionRef` 必须与该行为的 `requiredPermissions` 完全一致；`tests/ui-knowledge.test.ts` 对此逐项断言。

`layout` 是 MU block scalar 的**逐字副本**（`src/screens/layouts.ts`，受限 YAML 编解码器不支持块标量，
故在 TS 中按原缩进保真保存）；`tests/ui-yaml-fidelity.test.ts` 重新读取 `yaml/mu-ui-model.yaml` 逐字节比对，
`tests/ui-layout-contract.test.ts` 校验元素/控件/表格列/对话框/分页与 yaml 一致。

增补元素一律带 `supplementRef`，不冒充 yaml 建模内容：

| 屏幕 | 增补元素 | supplementRef |
| --- | --- | --- |
| S08 | `txtKeyword`、`numFileSizeFrom`、`numFileSizeTo`、`cboExportFormat` | 需求规格说明书-V9 §5.2.2（REP-02 参数 C07~C09 与导出格式） |
| S09 | `chkGraphEnhanced` | 需求规格说明书-V9 FUNC-11 操作步骤 3（启用本体时可结合本体图谱增强检索） |

## 行动点与 Slice 4 非目标

| 操作点 | 行为 | 说明 |
| --- | --- | --- |
| `actKbAdd` / `actKbEdit` / `actKbSave` | FUNC-06 | 新增/编辑/保存知识库 |
| `actKbToggle` | FUNC-09 | 启用/停用，停用时经 `KnowledgeBaseBindingPort` 联动失效应用绑定（LJ-07） |
| `actKbVoid` | FUNC-10 | **Slice 4 非目标**，MU 已建模故保留在规格中，调用即拒绝 |
| `actDsAdd` / `actDsEdit` / `actDsSave` / `actDsToggle` | FUNC-33 | 数据源维护与启停 |
| `actDsSync` | FUNC-34 | 出站拉取同步入库 |
| `actDocUpload` / `actDocSave` | FUNC-07 | 上传/录入对话框与保存 |
| `actDocParse` | FUNC-08 | 入队解析任务后显式驱动 B-07 执行 |
| `actDocVoid` | FUNC-29 | **Slice 4 非目标**，同上 |
| `actDocQuery` / `actDocQueryExport` | Q-02 | REP-02 查询与 XLSX/CSV 导出 |
| `actKbSearch` | FUNC-11 | 普通 RAG 检索，图不可用时降级并提示原因 |

`assertImplementedInSlice` 对 `FUNC-10` / `FUNC-29` 抛
`PRECONDITION_FAILED`：`「<行为名>」属 Slice 4 非目标，本切片未实现`。**不提供任何假作废能力。**

## 目录

| 目录 | 职责 |
| --- | --- |
| `src/menus.ts`、`src/client.ts` | MU 菜单副本、实际贡献菜单、Client 清单与 `apply(ctx)` 入口 |
| `src/screens/` | 五屏规格、行动点绑定、layout 逐字副本、候选值与分页常量 |
| `src/controllers/` | `createKnowledgeUiController` 与五个屏幕控制器，行动点权限门禁与结果封装 |
| `src/render/html.ts` | `renderScreenHtml` / `renderWorkspaceHtml` / `escapeHtml`，纯 TS 字符串渲染离线 HTML |

## 交互与提示

- `ui.invoke(screenId, actionId, form?)` 依次执行 `actionOf` → 权限校验 → Slice 4 拦截 → 处理器，返回
  `{ ok, message, code?, data? }`；Host 抛出的 `DomainError` 的 `code` 与中文 `message` **原样透传**。
- 本地编辑态（对话框开合与取值、S08 查询条件与分页、S09 条件与本地分页）不触发 Host 调用。
- 权限不足时提示与 Host 守卫同文案：`缺少执行「<行为名>」所需的权限`。
- **凭据掩码保护**：S06 编辑回填 `accessConfigMasked`，未触碰 `accessConfig` 时保存命令**省略该字段**，
  Host 保留原密文，避免把掩码串写成真实凭据。
- **异步解析语义**：`actDocParse` 先 `triggerParse`（FUNC-08 入队），再 `runParseTask`（B-07 执行）。
  本切片未接入消息队列或定时器，执行环节由界面显式驱动；真实宿主可交给 worker。
- **S09 分页**：Host 一次返回 topK 条命中且不分页，MU 画了分页区，故由控制器对 `hits` 本地切片。
- **候选值优先级**：`state.options` > `element.optionValues` > `optionsRef` 枚举集。知识库域枚举
  （`KB_STATUSES` / `DOC_STATUSES` / `DOC_TYPES` / `ACCESS_TYPES`）未纳入 `OPTION_SETS`，走 `optionValues`
  这条可选加性字段，不改写既有 `OptionSetRef` 联合类型。
- S06 的编辑/同步/启停取当前列表页选中行（网关无 `getDataSource`）；选中行不在当前页时提示先翻页或刷新。

## DSH 声明

`package.json` 的 `dsh.client`：`id=ui-knowledge`、`runtime=client`、`entry=./dist/client.js`，
并列出 `menu-kb` 与 5 个屏幕；`exports["./client"]` 指向同一入口。
`apply(ctx)` 通过 `ctx.provide('knowledge-ui', knowledgeClientManifest)` 贡献清单。
包根入口 `dist/index.js` 的 `default` 即插件对象（`export *` 不转发 default，缺该行 cordis 会判
`invalid plugin` 且 entry 不激活，启动图与 combo 产物随之缺失）。

DSH 运行时未引入（仅 optional peerDependency 声明）。**已在真实 DSH 运行时（隔离 profile，D1+D2 并存）
验证装载**：本包进入启动图、Client 入口产物可取且含 `__ModuleLoader__.load` 注册，组合树含 `ui-knowledge` 行。
渲染器输出离线 HTML（含 `data-screen-id` / `data-element-id` / `data-action-id` / `data-supplement-ref` 等溯源属性），
不含浏览器事件绑定与真实前端框架；真实 DSH 前端渲染验收属后续切片。

真实 Host↔Client 链路集成与 17 行动点端到端演示位于组合包
`@ontology-harness/knowledge-base-bundle`（`pnpm demo:kb`）；本包单测使用
`tests/fake-gateway.ts` 桩，以保持只依赖契约的分层约束。

```bash
pnpm --filter @ontology-harness/ui-knowledge test
pnpm --filter @ontology-harness/ui-knowledge build
```