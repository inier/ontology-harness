# @ontology-harness/ui-knowledge

知识库域 **Client 界面插件包**。Slice 3 交付 S05~S09，Slice 4 补齐 S10 与作废链路，现为 S05~S10 的
**完整屏幕规格**（元素、表格列、对话框、分页、汇总）、**19 个行动点控制器**与**纯 TS 离线 HTML 渲染器**；
UI-G 切片进一步接通**真实 DSH Web（0.4.0-rc.2）一级导航**：控制器异步化后经官方 Typert Remote
访问 Host `knowledgeBase` 服务，由 `@ontology-harness/client-kit` 的 `mountPanel` 贡献导航行与页面。
界面依赖 `@ontology-harness/contracts` 与 `@ontology-harness/client-kit`，通过 `KnowledgeClientGatewayPort`
接口访问 Host，不反向依赖 Host 包，也不引用 `ui-ontology` 内部实现（C-03 包独立性）。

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
| `src/menus.ts`、`src/client.ts` | MU 菜单副本、Client 清单与 `apply(ctx)` 入口（Node 台账 / 浏览器 mountPanel 双口径） |
| `src/screens/` | 六屏规格、行动点绑定、layout 逐字副本、候选值与分页常量 |
| `src/controllers/` | `createKnowledgeUiController`（异步）与六个屏幕控制器，行动点权限门禁与结果封装 |
| `src/remote/gateway.ts` | `createKnowledgeRemoteGateway`：官方 Remote ok 分支 → 异步网关，失败折 DomainError 保 code/中文/details |
| `src/remote/contribution.ts` | Remote 生成物装载缝：仅浏览器路径动态 import `@ontology-harness/knowledge-base/remote`，取其 **default** 出口交 `$mount`（装载器可注入，便于单测） |
| `src/panel/adapters.ts` | 六屏 `ScreenAdapter`：rows 键名逐字等于表格列 field，dialog 逐字取自规格 |
| `src/panel/context.ts` | `KNOWLEDGE_CONTEXT_KEYS` / `knowledgeContextOf`：S05 选中行 → 面板上下文（只含 `kbCode`） |
| `src/panel/action-dialogs.ts` | `KNOWLEDGE_ACTION_DIALOGS`：S07 录入文档的文件大小入参弹窗声明 |
| `src/screens/action-inputs.ts` | 19 个行动点的必填入参映射，message 逐字取自控制器原文 |
| `src/render/html.ts` | `renderScreenHtml` / `renderWorkspaceHtml` / `escapeHtml`，纯 TS 字符串渲染离线 HTML |

## 交互与提示

- `ui.invoke(screenId, actionId, form?)`（异步，返回 `Promise<UiActionResult>`）依次执行
  `actionOf` → 权限校验 → 处理器，结果 `{ ok, message, code?, data? }`；Host 抛出的 `DomainError`
  的 `code` 与中文 `message` **原样透传**。工厂 `createKnowledgeUiController` 与各屏工厂均为异步
  （构造即 await 刷新列表）；S09 本地分页（gotoPage/setPageSize）仍是同步切片。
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

## 真实 DSH Web 一级导航接线（UI-G）

**双口径入口**：`apply(ctx)` 先 `ctx.provide('knowledge-ui', knowledgeClientManifest)`；
`isClientRuntimeContext(ctx)` 判定官方 seam（slots/locale/layout/remote/remoteAccess/effect/inject）
齐备时才走浏览器贡献，缺任一项即回落 Node 台账口径，不做半套注册。浏览器路径动态 import
`@ontology-harness/client-kit/browser`（React + 官方 primitives）与 Remote 生成物装载缝，
`inject` 声明 `['remote', 'remote:knowledgeBase', 'slots', 'locale', 'layout', 'remoteAccess']`。

**PanelSpec 取值**（经 client-kit `mountPanel` 贡献，`validatePanelSpec` 装载期自检行动点可达性）：

| 字段 | 值 | 说明 |
| --- | --- | --- |
| `panelId` | `knowledge` | 同时是 `sidebar.panellist` 行 id 与 `main` 卡位 key |
| `order` | `40` | 一级导航排序分配：plugins=0 / schedules=10 / forge=20 / ontology=30 / knowledge=40 |
| `namespace` | `knowledgeBase` | `KNOWLEDGE_REMOTE_NAMESPACE`，Host @Remote 门面 wire 命名空间 |
| `localeNamespace` | `knowledge.ui` | 壳层词典；业务文案仍是 yaml 逐字副本与 Host 中文原文 |
| `dictionaries` | `panelDictionaries('知识库', 'Knowledge Base')` | `labelKey=panel.label` |
| `accessEndpoint` | `knowledgeBase/listKnowledgeBases` | 呈现层门禁；Host 仍逐调用鉴权 |
| `hashPrefix` | `/knowledge` | 插件自有 hash 深链约定（官方无 UI URL 路由） |
| `icon` | `createGlyphIcon` 16×16 自绘书册 glyph | 不引用平台内部图标资源 |

**Remote 适配器**（`src/remote/gateway.ts`）：官方 Remote 调用不 reject，一律按 `result.ok` 分支；
失败折成 `DomainError` 并**原样保留 Host code / 中文 message / details**。激活即取 `actor()` 并缓存，
失败则激活失败；进程内可选的五个列表/查询入参显式补 `{}`（严格 Remote 必填简参）。
既有同步契约 `KnowledgeClientGateway` 不改，控制器改依赖 `KnowledgeClientGatewayPort`（Awaitable），
进程内 fake 网关与离线 demo 无需改动。

**屏幕适配器**（`src/panel/adapters.ts`）：`view().rows` 键名逐字等于 `grids[].columns[].field`；
dialog 的 `title/elementIds/submitActionId/cancelElementId` 逐字取自屏幕规格。
S06/S07 表格首列是 `kbName` 而控制器按 `dataSourceCode/docCode` 选中，适配器做显式双向映射
（**首列重名时取第一行**，属已知限制）。S08/S10 刷新即执行 Q-02/Q-06 查询，汇总按
`REP02/REP06_SUMMARY_METRICS` 成列；S09 未检索前刷新为空操作，分页仍是本地切片。
S07 上传载荷中的 `content/contentSummary` 非必填，仍只能经 `invoke(actionId, form)` 显式传入；
必填的 `fileSizeKb` 已由面板层参数弹窗补上输入路径（见下）。

**M5 角色→权限映射**：按钮可用性按 `permissionRef` 与 `gateway.actor.permissions` 计算，
后者 = `permissionsOfRoles(roles)` + 显式授权位（Host `grantedPermissionsOf` 同口径）。
Host 门面默认主体沿用 `DEFAULT_KNOWLEDGE_PLUGIN_ACTOR`（`ROLE-02` 知识库管理员 + `ROLE-AUTO-02` 文档索引器）；
非 owner 远端主体未映射到知识库角色时按 `PERMISSION_DENIED` 拒绝（映射口径见 knowledge-base README）。

**前置条件**：`@ontology-harness/knowledge-base/remote` 指向 Host 包 `lib/typert.remote-client.js`
（typert 生成物，自测步产出，本包不手写）；`@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2` 以
optional peer + devDep 声明于 Host 包，真实可解析性自测核验。`$mount` 收生成物 **default 出口**的
`TypertRemoteContribution`（`{package, descriptors}`）而非模块命名空间（依据：0.4 forge
`src/client/index.ts:7` 的 `import remote from '.../remote'`，gateway `client/index.ts:222-227` 读 `contribution.package`）。
生成物缺失时浏览器装载失败，
Node 台账口径与控制器单测不受影响（装载缝只在浏览器路径被动态 import）。

**凭据掩码保护不变**：数据源凭据仍只以 `accessConfigMasked` 出口，Remote 适配器不触碰明文/密文。

### 跨屏上下文通道（S05 → S09）

`contextKeys: ['kbCode']`；`contextOf` 只认 S05 的选中行（`selectedKey` 即 `kbCode`），
尚无选中行时返回 `undefined` 保留既有上下文。S06/S07 的所属知识库、S08/S10 的查询条件
都有本屏输入控件，不走上下文强制；它们的选中键语义是数据源/文档/结果行，不是「当前知识库」。

S09 检索测试适配器实现 `activate(context)`：上下文里的 `kbCode` 与当前不同时才 `setKb`，
缺省或空串不覆盖用户已选。取数 effect 顺序是 `activate` → `refresh`（未检索前 refresh 仍是空操作）。
`kbCode` 也可经 hash query 深链恢复：`#/knowledge/frmKbSearchTest?kbCode=<编码>`。

### 面板层参数弹窗（S07 文件大小）

| 屏 | 行动点 | 字段 | 标签来源 | 溯源 |
| --- | --- | --- | --- | --- |
| S07 | `actDocSave` | `fileSizeKb` text 必填 | `REP02_COLUMN_LABELS.fileSizeKb`「文件大小(KB)」 | FUNC-07 |

yaml 的 S07 规格没有文件大小输入元素（只有 S08 查询条件的文件大小上下限），
故这一条入参的输入路径声明在 `PanelSpec.actionDialogs`——**不新增 MU 元素、不进
`ClientScreenSpec.dialogs`、不改 yaml 编号**。其余四项（所属知识库/文档名称/文档类型/文件来源）
仍由规格弹窗 `dlgDocument` 收集：控制器从 `dialog.values` 读它们、从 `form` 读 `fileSizeKb`，
两条路径互不覆盖。`tests/panel-adapters.test.ts` 有一条反向用例：撤掉该弹窗后
`validatePanelSpec` 必须报「必填入参 fileSizeKb 没有任何输入控件」。

### 必填入参映射

`actionInputs(screenId, actionId)` 覆盖全部 19 个行动点，声明顺序等于控制器求值顺序：

| 屏 | 必填入参 | 输入路径 |
| --- | --- | --- |
| S05 | 编辑/启停/作废 → `kbCode`；保存 → `kbName`、`ontologyEnabled` | 行选中 / 规格弹窗 `dlgKnowledgeBase` |
| S06 | 编辑/启停/同步 → `dataSourceCode`；保存 → `kbCode`、`dataSourceName`、`accessType`、`enabledStatus`、`accessConfig` | 行选中 / 规格弹窗 `dlgDataSource` |
| S07 | 解析/作废 → `docCode`；保存 → `kbCode`、`docName`、`docType`、`fileSource`、`fileSizeKb` | 行选中 / 规格弹窗 `dlgDocument` + 面板层弹窗 |
| S08/S10 | 无（条件与导出格式非必填，格式有默认值） | — |
| S09 | `kbCode`、`keyword` | 本屏 `pslKb` / `txtKeyword`（`kbCode` 也可由上下文带入） |

条件必填：S06 的 `accessConfig` 只在新增模式或改过接入配置时必填（编辑态沿用掩码值），
映射按最严口径声明，保证新增路径一定有输入控件。无 binding 的前置条件不入映射：
保存类要求规格弹窗已打开、S05/S07 作废的二次确认、S08/S10 分页与导出要求先执行查询。

`tests/action-inputs.test.ts` 双重核对：键集合逐屏等于行动点集合；每条 message 用**真实控制器实跑**
缺该入参的分支比对原文（枚举项有默认值时先模拟用户清空），而不是把文案抄一份到用例里。

**能力缺口（如实披露）**：官方 0.4.0-rc.2 无 UI URL 路由（面板选择是纯内存态，hash 前缀由本插件独占）、
无导航分组 API（二级导航在页面内自绘）、无面板级 RBAC（呈现门禁只控可见性，Host 逐调用鉴权）；
官方 primitives 缺 Table/Select/Textarea，渲染层以现有组件近似；`POPUP_SELECT`（本体模型/知识库/数据源）
无远端候选查询，候选由宿主弹窗提供；S06/S07 首列 `kbName` 重名时选中映射取第一行。

## DSH 声明

`package.json` 的 `dsh.client`：`id=ui-knowledge`、`runtime=client`、`entry=./dist/client.js`，
并列出 `menu-kb` 与 6 个屏幕；`exports["./client"]` 指向同一入口。
`dsh.client.inject` 声明依赖的平台包行：`@deepseek-ai/dsh-api-remote-access`、
`@deepseek-ai/dsh-api-remotes`、`@deepseek-ai/dsh-client-locale`、`@deepseek-ai/dsh-client-ui-layout`、
`@deepseek-ai/dsh-client-ui-slots`、`@deepseek-ai/dsh-client-ui-sidebar`
（与 ui-ontology 逐行一致：导航行由 `ui-sidebar` 的 `sidebar.panellist` 卡位拥有、页面由 `ui-slots`
渲染，两行显式声明以免依赖他包的传递装载）。**该行列清单按上游审计推定，逐行有效性待自测步真机核验。**
react 与官方 primitives 不进 `dsh.client.external`，由浏览器入口装载期 `factory(require)` 注入。
`apply(ctx)` 通过 `ctx.provide('knowledge-ui', knowledgeClientManifest)` 贡献清单。
包根入口 `dist/index.js` 的 `default` 即插件对象（`export *` 不转发 default，缺该行 cordis 会判
`invalid plugin` 且 entry 不激活，启动图与 combo 产物随之缺失）。

DSH 运行时未引入（仅 optional peerDependency 声明）。**Slice 3 已在真实 DSH 运行时（隔离 profile，D1+D2 并存）
验证装载**：本包进入启动图、Client 入口产物可取且含 `__ModuleLoader__.load` 注册，组合树含 `ui-knowledge` 行。
UI-G 的一级导航贡献（mountPanel + Remote 门面）按官方 0.4.0-rc.2 契约接线，**真机装载与端到端验收属自测步**：
typert 生成物产出、`dsh-typert-protocol` 可解析性、Remote 严格编解码（含 Uint8Array 导出载荷）均待真机核验。
渲染器输出离线 HTML（含 `data-screen-id` / `data-element-id` / `data-action-id` / `data-supplement-ref` 等溯源属性），
不含浏览器事件绑定与真实前端框架；离线 HTML 与 client-kit 页面渲染是两条并存口径。

真实 Host↔Client 链路集成与 19 行动点端到端演示位于组合包
`@ontology-harness/knowledge-base-bundle`（`pnpm demo:kb`）；本包单测使用
`tests/fake-gateway.ts` 桩，以保持只依赖契约的分层约束。

```bash
pnpm --filter @ontology-harness/ui-knowledge test
pnpm --filter @ontology-harness/ui-knowledge build
```
