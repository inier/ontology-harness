# @ontology-harness/ui-knowledge

知识库域 **Client 界面插件包**。Slice 3 交付 S05~S09，Slice 4 补齐 S10 与作废链路，现为 S05~S10 的
**完整屏幕规格**（元素、表格列、对话框、分页、汇总）、**19 个行动点控制器**与**纯 TS 离线 HTML 渲染器**；
界面只依赖 `@ontology-harness/contracts`，通过 `KnowledgeClientGateway` 接口访问 Host，
不反向依赖 Host 包，也不引用 `ui-ontology` 内部实现（C-03 包独立性）。

## 贡献内容

- 菜单 `menu-kb`「知识库」：yaml/mu L22~L42 建模 6 个叶子，S10 落地后**六个叶子全部有屏幕**，
  `KNOWLEDGE_MENU` 即 yaml 原样副本，不再剔除 `menu-kb-graph-query`，也不保留延迟菜单机制。
- 6 个屏幕与 19 个操作点，`prototypeRef` 对应 UI 原型 S05~S10：

| 屏幕 | 名称 | 类型 | 原型 | 元素数 | 操作点数 |
| --- | --- | --- | --- | --- | --- |
| `frmKbList` | 知识库维护 | LIST_MAINTENANCE | S05 | 10 | 5 |
| `frmKbDataSourceList` | 知识数据源 | LIST_MAINTENANCE | S06 | 10 | 5 |
| `frmKbDocumentList` | 知识文档 | LIST_MAINTENANCE | S07 | 10 | 4 |
| `frmKbDocQuery` | 知识库查询 | QUERY_LIST | S08 | 10 + 4 增补 | 2 |
| `frmKbSearchTest` | 知识检索测试 | QUERY_LIST | S09 | 6 + 1 增补 | 1 |
| `frmOntologyGraphQuery` | 本体图谱查询 | QUERY_LIST | S10 | 10 + 3 增补 | 2 |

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
| S10 | `txtKeyword`、`txtSourceDocKeyword`、`cboExportFormat` | 需求规格说明书-V9 §5.2.6（REP-06 参数 C06/C09 与导出格式） |

S10 的 `modelCode`（yaml C02）是控制器可设条件，MU 未建模为元素，故不增补元素；
表格列逐字取自 `REP06_RESULT_COLUMNS`（11 列），顶部汇总取 `REP06_SUMMARY_METRICS`（对象实例数、有效链接实例数）。

## 行动点

| 操作点 | 行为 | 说明 |
| --- | --- | --- |
| `actKbAdd` / `actKbEdit` / `actKbSave` | FUNC-06 | 新增/编辑/保存知识库 |
| `actKbToggle` | FUNC-09 | 启用/停用，停用时经 `KnowledgeBaseBindingPort` 联动失效应用绑定（LJ-07） |
| `actKbVoid` | FUNC-10 | 作废知识库：级联作废文档并触发 B-11 实例/链接失效；R-01 不通过时原样透出 Host 中文提示 |
| `actDsAdd` / `actDsEdit` / `actDsSave` / `actDsToggle` | FUNC-33 | 数据源维护与启停 |
| `actDsSync` | FUNC-34 | 出站拉取同步入库 |
| `actDocUpload` / `actDocSave` | FUNC-07 | 上传/录入对话框与保存 |
| `actDocParse` | FUNC-08 | 入队解析任务后显式驱动 B-07 执行 |
| `actDocVoid` | FUNC-29 | 入队作废清理任务后显式驱动 B-12 清理与 B-11 失效，回写文档终态与知识库计数 |
| `actDocQuery` / `actDocQueryExport` | Q-02 | REP-02 查询与 XLSX/CSV 导出 |
| `actKbSearch` | FUNC-11 | 普通 RAG 检索，图不可用时降级并提示原因 |
| `actGraphQuery` / `actGraphQueryExport` | Q-06 | REP-06 查询与导出（XLSX 双工作表：对象实例 + 链接实例；CSV 仅对象实例） |

Slice 3 的「Slice 4 非目标」拦截（`assertImplementedInSlice` / `DEFERRED_BEHAVIOR_REFS`）已随 FUNC-10 / FUNC-29
落地而**整体删除**，不留空清单或空转守卫；作废与图谱查询一律走真实 Host 网关。

## 目录

| 目录 | 职责 |
| --- | --- |
| `src/menus.ts`、`src/client.ts` | MU 菜单副本、Client 清单与 `apply(ctx)` 入口 |
| `src/screens/` | 六屏规格、行动点绑定、layout 逐字副本、候选值与分页常量 |
| `src/controllers/` | `createKnowledgeUiController` 与六个屏幕控制器，行动点权限门禁与结果封装 |
| `src/render/html.ts` | `renderScreenHtml` / `renderWorkspaceHtml` / `escapeHtml`，纯 TS 字符串渲染离线 HTML |

## 交互与提示

- `ui.invoke(screenId, actionId, form?)` 依次执行 `actionOf` → 权限校验 → 处理器，返回
  `{ ok, message, code?, data? }`；Host 抛出的 `DomainError` 的 `code` 与中文 `message` **原样透传**。
- 本地编辑态（对话框开合与取值、S08/S10 查询条件与分页、S09 条件与本地分页）不触发 Host 调用。
- 权限不足时提示与 Host 守卫同文案：`缺少执行「<行为名>」所需的权限`。
- **凭据掩码保护**：S06 编辑回填 `accessConfigMasked`，未触碰 `accessConfig` 时保存命令**省略该字段**，
  Host 保留原密文，避免把掩码串写成真实凭据。
- **异步解析语义**：`actDocParse` 先 `triggerParse`（FUNC-08 入队），再 `runParseTask`（B-07 执行）。
  本切片未接入消息队列或定时器，执行环节由界面显式驱动；真实宿主可交给 worker。
- **异步作废语义**：`actDocVoid` 先 `voidKnowledgeDocument`（FUNC-29 入队），再 `runVoidTask`（B-12 清理 + B-11 失效）；
  任务失败时提示 `作废失败：<文档名>，原因 <failureReason>`，不谎报作废成功。
- **S09 分页**：Host 一次返回 topK 条命中且不分页，MU 画了分页区，故由控制器对 `hits` 本地切片。
- **S10 分页与汇总**：Host 按 REP-06 真分页（默认 20，可选 20/50/100，上限 100），
  汇总口径为 `FILTERED_ALL`（过滤后全量，而非当前页）；`links` 是过滤后全量链接明细，供 XLSX 第二工作表使用。
- **候选值优先级**：`state.options` > `element.optionValues` > `optionsRef` 枚举集。知识库域枚举
  （`KB_STATUSES` / `DOC_STATUSES` / `DOC_TYPES` / `ACCESS_TYPES` / `OBJECT_STATUSES` / `LINK_STATUSES`）
  未纳入 `OPTION_SETS`，走 `optionValues` 这条可选加性字段，不改写既有 `OptionSetRef` 联合类型。
- S06 的编辑/同步/启停取当前列表页选中行（网关无 `getDataSource`）；选中行不在当前页时提示先翻页或刷新。
- **作废二次确认（S-06）**：V9 FUNC-10 操作步骤3 / FUNC-29 操作步骤2 要求「确认作废」。
  `actKbVoid` / `actDocVoid` 首次触发只登记确认态并回显 `txtaKbVoidConfirm` / `txtaDocVoidConfirm`
  提示文案，**不调用 Host**；同一选中行再次触发才真正提交。切换选中行即撤销待确认态，
  避免误作废上一行。确认步不新增行动点，MU 19 个行动点覆盖集不变。
- **S09 上下文证据列（CR-02）**：命中列表在既有 3 列之后追加「溯源完整性」「缺失溯源字段」
  「对象/链接溯源路径」三列，取值来自 Host `hit.evidence`；无实例证据时完整性为 `缺失` 并显示
  `该命中分块暂无本体实例证据`，部分缺失时列出缺失字段，不在界面侧补算或伪造。
- **S10 溯源增补列与模型筛选（CR-02 / S-05）**：结果表在 yaml 基准 11 列之后追加
  `supplementColumns` 的 11 列（发布版本标识/版本号、Schema 摘要、抽取口径、来源文档版本、
  抽取时间、置信度、抽取任务标识、溯源路径、溯源完整性、缺失溯源字段）；
  导出列序与 Host `REP06_EXPORT_COLUMNS` 一致。C02 本体模型筛选补齐 `pslModel` 元素
  （`POPUP_SELECT`，`dataBinding=modelCode`，与 S05 `pslOntologyModel` 同范式：候选由宿主弹窗提供，
  本包不内置模型列表），查询条件 `modelCode` 原样透传 Host C02。

## DSH 声明

`package.json` 的 `dsh.client`：`id=ui-knowledge`、`runtime=client`、`entry=./dist/client.js`，
并列出 `menu-kb` 与 6 个屏幕；`exports["./client"]` 指向同一入口。
`apply(ctx)` 通过 `ctx.provide('knowledge-ui', knowledgeClientManifest)` 贡献清单。
包根入口 `dist/index.js` 的 `default` 即插件对象（`export *` 不转发 default，缺该行 cordis 会判
`invalid plugin` 且 entry 不激活，启动图与 combo 产物随之缺失）。

DSH 运行时未引入（仅 optional peerDependency 声明）。**Slice 3 已在真实 DSH 运行时（隔离 profile，D1+D2 并存）
验证装载**：本包进入启动图、Client 入口产物可取且含 `__ModuleLoader__.load` 注册，组合树含 `ui-knowledge` 行。
Slice 4 新增的 S10 屏幕与作废行动点沿用同一 `scripts/build-client.mjs` 与 `dsh.client` 声明（构建脚本不枚举屏幕，
无需改动），其真实 DSH 全量装载验收属 Slice 8。
渲染器输出离线 HTML（含 `data-screen-id` / `data-element-id` / `data-action-id` / `data-supplement-ref` 等溯源属性），
不含浏览器事件绑定与真实前端框架；真实 DSH 前端渲染验收属后续切片。

真实 Host↔Client 链路集成与 19 行动点端到端演示位于组合包
`@ontology-harness/knowledge-base-bundle`（`pnpm demo:kb`）；本包单测使用
`tests/fake-gateway.ts` 桩，以保持只依赖契约的分层约束。

```bash
pnpm --filter @ontology-harness/ui-knowledge test
pnpm --filter @ontology-harness/ui-knowledge build
```
