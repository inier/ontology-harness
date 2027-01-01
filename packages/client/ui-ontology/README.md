# @ontology-harness/ui-ontology

本体建模域 **Client 界面插件包**。交付 S01~S04 的**完整屏幕规格**（元素、表格列、对话框、分页、汇总）、
**21 个行动点控制器**、**纯 TS 离线 HTML 渲染器**，以及经官方插件机制贡献的
**「本体建模」一级导航入口**（`@ontology-harness/client-kit` 的 `mountPanel`）。
界面业务只依赖 `@ontology-harness/contracts` 的 `OntologyClientGatewayPort`（异步端口），
通过 Typert Remote 访问 Host，不反向依赖 Host 实现包。
Slice D1-E 以**增补区**（`ClientScreenSupplement`）在 S01~S03 之后交付演化治理能力：
宿主四屏的元素清单、表格列、layout 逐字副本与 21 个行动点**一律不改**。

## 贡献内容

- 菜单 `menu-ontology`「本体建模」及 4 个叶子菜单（yaml/mu L7~L21）。
- 4 个屏幕与 21 个操作点，`prototypeRef` 对应 UI 原型 S01~S04：

| 屏幕 | 名称 | 类型 | 原型 | 元素数 | 操作点数 |
| --- | --- | --- | --- | --- | --- |
| `frmOntologyModelList` | 本体模型维护 | LIST_MAINTENANCE | S01 | 12 | 9 |
| `frmOntologyElementEdit` | 本体元素定义 | MASTER_DETAIL_FORM | S02 | 12 | 6 |
| `frmOntologyReleaseList` | 本体发布版本 | LIST_MAINTENANCE | S03 | 8 | 4 |
| `frmOntologyQuery` | 本体资产查询 | QUERY_LIST | S04 | 11 + 3 增补 | 2 |

每个操作点的 `behaviorRef` 必须存在于 `@ontology-harness/contracts` 行为台账，
`permissionRef` 必须与该行为的 `requiredPermissions` 完全一致；`tests/ui-ontology.test.ts` 对此逐项断言。

`layout` 是 MU block scalar 的**逐字副本**（`src/screens/layouts.ts`，受限 YAML 编解码器不支持块标量，
故在 TS 中按原缩进保真保存）；`tests/ui-yaml-fidelity.test.ts` 重新读取 `yaml/mu-ui-model.yaml` 逐字节比对，
`tests/ui-layout-contract.test.ts` 校验元素/控件/表格列/对话框/分页与 yaml 一致。

S04 的三个增补元素（`dtpReleasedFrom`、`dtpReleasedTo`、`cboExportFormat`）与顶部汇总区一律带
`supplementRef`（OPEN-02 / OPEN-04），不冒充 yaml 建模内容。

### D1-E 增补区（挂既有宿主屏幕，不改宿主规格）

| 增补区 | 宿主屏幕 | 增补编号 | 行动点 |
| --- | --- | --- | --- |
| `supOntoImpact` | S01 `frmOntologyModelList` | SUPP-D1-EVO-03 | `actOntoImpactAnalyze` |
| `supOntoEvolution` | S02 `frmOntologyElementEdit` | SUPP-D1-EVO-02 | `actOntoEvolutionSave` |
| `supOntoArtifact` | S03 `frmOntologyReleaseList` | SUPP-D1-EVO-01 | `actOntoArtifactView` |
| `supOntoArtifactExport` | S03 `frmOntologyReleaseList` | SUPP-D1-EVO-04 | `actOntoArtifactExport` |
| `supOntoReleaseDiff` | S03 `frmOntologyReleaseList` | SUPP-D1-EVO-03 | `actOntoReleaseDiff` |

增补元素、表格列与行动点逐项带 `supplementRef`；行动点元数据（名称/类型/`behaviorRef`/`permissionRef`）
逐字取自 `ONTOLOGY_EVOLUTION_ACTIONS` 台账。`package.json` 的 `ontologyHarness.client.supplements` 与代码清单逐项一致，
由 `tests/ui-evolution-supplement.test.ts` 断言。**增补行动点 5 个与既有 21 个分开计数**。

## 目录

| 目录 | 职责 |
| --- | --- |
| `src/menus.ts`、`src/client.ts` | MU 菜单、Client 清单与 `apply(ctx)` 入口（Node 台账 / 浏览器贡献双口径） |
| `src/screens/` | 四屏规格、行动点绑定、layout 逐字副本；`evolution-supplement.ts` 登记 5 个增补区与行动点绑定 |
| `src/controllers/` | `createOntologyUiController`（异步工厂）与四个屏幕控制器，行动点权限门禁与结果封装；`evolution.ts` 为增补区控制器（别名按 `;`/`；` 切分、废弃勾选转布尔、始终传 `evolution`） |
| `src/remote/contribution.ts` | Remote 生成物装载缝：取 `@ontology-harness/ontology-modeling/remote` 的 **default** 出口交 `$mount`（装载器可注入，便于单测） |
| `src/remote/gateway.ts` | `createOntologyRemoteGateway`：`ctx.remote.ontology` 的 RemoteResult → 网关契约（失败折 DomainError，code/中文/details 原样保留） |
| `src/panel/adapters.ts` | S01~S04 四个 `ScreenAdapter`：控制器状态 → 规格驱动渲染层（rows 键名逐字等于表格列 field） |
| `src/panel/context.ts` | `ONTOLOGY_CONTEXT_KEYS` / `ontologyContextOf`：S01 选中行 → 面板上下文（只含 `modelCode`） |
| `src/panel/action-dialogs.ts` | `ONTOLOGY_ACTION_DIALOGS`：S01/S02 发布与导入的面板层参数弹窗声明 |
| `src/screens/action-inputs.ts` | 21 个行动点的必填入参映射，message 逐字取自控制器原文 |
| `src/render/html.ts` | `renderScreenHtml` / `renderWorkspaceHtml` / `escapeHtml`，纯 TS 字符串渲染离线 HTML |
| `src/render/supplement-html.ts` | 增补区渲染：`data-supplement-for/-id/-ref` 溯源属性、权限门禁按钮（`disabled` + `title` 缺失权限）、多用表格取数 |

包根 `src/index.ts` 除菜单/屏幕/控制器/HTML 渲染与 `default` 插件对象外，也导出 `src/panel/` 的接线件
（`createOntologyScreenAdapters`、`ONTOLOGY_ACTION_DIALOGS`、`ONTOLOGY_CONTEXT_KEYS`、`ontologyContextOf`），
组合包据此用同一份声明装配真实面板页，不另抄一份。

## 交互与提示

- `ui.invoke(screenId, actionId, form?)` 先校验行动点权限，再执行处理器，返回
  `{ ok, message, code?, data? }`；Host 抛出的 `DomainError` 的 `code` 与中文 `message` **原样透传**。
- 本地编辑态（S02 增加行/删除行/改行、S04 条件与分页、对话框开合与取值）不触发 Host 调用，
  保存/校验/发布等行动点才落到 Host。
- 权限不足时提示与 Host 守卫同文案：`缺少执行「<行为名>」所需的权限`。

## DSH 声明

`package.json` 的 `dsh.client`：**`platform=web`（上游必填，缺失即拒绝激活）**与 `inject` 依赖服务清单。
自有清单（`id=ui-ontology`、`runtime=client`、`entry=./lib/client.js`、菜单与 4 个屏幕）
登记在 `ontologyHarness.client`，上游不解析。
D1-E 另在 `ontologyHarness.client.supplements` 登记 5 个增补区（同属自有台账字段，上游不解析）。

宿主真正解析的浏览器入口是 **`exports["./client"].default = ./lib/client.js`**（上游 `clientExportOf`
要求字符串 `default`）。
`lib/client.js` 由 `scripts/build-client.mjs` 用 esbuild 打成 browser CJS 后包 closure-factory 外壳，
按 `window.__ModuleLoader__.load({id, factory})` 注册，`id` 等于包名；
自有 workspace 源码（contracts、client-kit、Host 生成的 remote 客户端）全部内联，
仅基线身份 `react` 与 `@deepseek-ai/dsh-client-ui-primitives` 留给平台 module table
（官方夹具实证属基线，**不写入 `dsh.client.external`**）。
**不复制 DSH 的客户端打包预设**（C-01），只对齐其输出契约。

## 一级导航贡献（DSH Web 0.4.0-rc.2）

`apply(ctx)` 双口径：

1. **Node 台账口径**：`ctx.provide('ontology-ui', ontologyClientManifest)` 后，若官方 seam 不齐备
   （`isClientRuntimeContext` 为假）立即返回，不做半套注册。
2. **浏览器口径**：动态 `import()` 浏览器依赖（`client-kit/browser`）与生成物装载缝
   （`src/remote/contribution.ts` → `@ontology-harness/ontology-modeling/remote` 的 default 出口），
   经 `createOntologyRemoteGateway(ctx.remote)`
   取 actor 与首屏数据，再 `mountPanel(ctx, spec, deps)`；disposer 经 `ctx.effect` 归属，
   撤收顺序先 UI 后 Remote。动态 import 保证 `factory(require)` 装载期不 require 任何外部身份。

`PanelSpec` 关键取值：`panelId='ontology'`、**`order=30`**、`namespace='ontology'`、
`localeNamespace='ontology.ui'`、`accessEndpoint='ontology/listModels'`（呈现层门禁，Host 仍逐调用鉴权）、
`hashPrefix='/ontology'`（插件自有 hash 约定）。导航行 label 取词典 `panel.label`：zh「本体建模」/ en「Ontology」。

**order 分配表**：现网 plugins=0 / schedules=10 / forge=20；本仓 ontology=30 / knowledge=40，后续 D3~D5 从 50 起。

`dsh.client.inject` 声明平台包行：`@deepseek-ai/dsh-api-remote-access`、`@deepseek-ai/dsh-api-remotes`、
`@deepseek-ai/dsh-client-locale`、`@deepseek-ai/dsh-client-ui-layout`、`@deepseek-ai/dsh-client-ui-slots`、
`@deepseek-ai/dsh-client-ui-sidebar`。**该行列清单按上游审计推定，逐行有效性待自测步真机核验。**

### M5 角色 → 权限映射（呈现层口径）

按钮可用性按 `gateway.actor.permissions` 与行动点 `permissionRef` 计算；权限来自 Host 侧
`grantedPermissionsOf(actor)`（yaml/m5）。本体建模师 **ROLE-01** 授予
`PERM-FUNC-01/02/03/04/05/27/28` 与 `PERM-Q-01/Q-06`，覆盖本包全部 21 个行动点；
缺权限时按钮禁用并提示 `缺少权限：<权限清单>`，行动点执行仍被 Host 守卫二次拒绝。

### 生成物前置条件

- `@ontology-harness/ontology-modeling/remote` 指向 Host 包 `lib/typert.remote-client.js`，
  由官方 Typert 生成器在**自测步**产出；产出前 `build:client` 会显式报错（打包脚本内置检查），
  本包 `src/types/ontology-modeling-remote.d.ts` 仅为不透明模块的环境声明（先例：client-kit 的 primitives 声明）。
- `$mount` 收的是生成物 **default 出口**的 `TypertRemoteContribution`（`{package, descriptors}`），
  不是 `await import()` 的模块命名空间。依据：0.4 `packages/experimental/client-ui-forge/src/client/index.ts:7`
  用 `import remote from '.../remote'`，`packages/api/gateway/src/client/index.ts:222-227` 读 `contribution.package`。
- `@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2`（Host 包 peer/dev 依赖）的真实可解析性未验证，本步不安装。

### 如实披露的能力缺口

- DSH 0.4.0-rc.2 **无官方 UI URL 路由**：`/ontology` hash 深链是插件自有约定，刷新保持面板不承诺。
- **无导航分组 API**：「本体建模」只能平铺为一级行，二级屏切换由面板内部 subnav 承担。
- **无面板级 RBAC**：`whenAccess('ontology/listModels')` 只是呈现层门禁，鉴权仍在 Host 逐调用执行。
- 官方 primitives **无 Table / Select / Textarea**：表格用原生 table、枚举用原生 select、长文本用原生 textarea。
- **S01/S02 的发布版本号与 YAML 文本仍不在屏幕规格里**：输入路径由**面板层参数弹窗**提供（见下），
  yaml/MU 逐字副本未改；导出来源 `source` / `releaseCode` 非必填，仍只能由调用方显式传 form。
- **S02 仍无模型选择元素**：模型编码由跨屏上下文通道带入（见下），S02 屏内不提供模型下拉。
- 上下文只在面板存活期间保持：`hash` query 可深链恢复，但官方无 UI 路由，刷新保持面板不承诺。

### 跨屏上下文通道（S01 → S02）

`contextKeys: ['modelCode']`，`contextOf` 只认 S01 的选中行：

| 屏 | 贡献 | 说明 |
| --- | --- | --- |
| S01 | `{ modelCode: selectedKey }` | 选中行即「当前维护的模型」 |
| S02/S03/S04 | `undefined` | 不贡献；S03 的选中键是 `releaseCode`，语义不同 |

S01 尚无选中行时返回 `undefined`（保留既有上下文）——控制器没有卸载模型的入口，
清空上下文只会让 S02 显示引导态却仍持有上一个模型的草稿。

S02 适配器的 `activate(context)` **只登记上下文不取数**（缺省或空串不覆盖已登记值），
取数统一由随后的 `refresh()` 发起，故一次进入只取数一次；`refresh` 在未选定模型时不取数也不报错。
未选定模型时 `view().guidance = { code: 'model-required', message: '请先选择要维护的本体模型' }`，
四态枚举不变（仍是 `empty`），但渲染层带 `data-guidance` 与后续动作提示，与「已选模型但零元素」的纯空态区分。
文案逐字等于控制器 `requireModel()` 原文，由 `tests/panel-adapters.test.ts` 与四态矩阵用例守住不漂移。

### 面板层参数弹窗

声明在 `PanelSpec.actionDialogs`，**不新增 MU 元素、不进 `ClientScreenSpec.dialogs`、不改 yaml 编号**：

| 屏 | 行动点 | 字段（binding / 控件 / 必填） | 溯源 |
| --- | --- | --- | --- |
| S01 | `actOntoModelPublish` | `releaseVersionNo` text 必填、`releaseNote` textarea 选填 | FUNC-03 |
| S01 | `actOntoModelImport` | `yamlText` upload 必填（`.yaml,.yml`） | FUNC-05 |
| S02 | `actElementPublish` | 同 S01 发布 | FUNC-03 |
| S02 | `actElementImport` | 同 S01 导入 | FUNC-05 |

标题与标签沿用 yaml 既有原文（S03 `dlgOntologyRelease` 的「发布本体模型版本」/「发布版本号」/「发布说明」）；
「本体定义 YAML」是面板层新增标签，yaml 无对应元素。上传控件读 `File.text()` 后按文本入参提交，
读取失败经 `panel.uploadFailed` 词典透出原因，不静默吞掉。

### 必填入参映射

`actionInputs(screenId, actionId)` 覆盖全部 21 个行动点，`kind` 决定装载期校验的输入路径：

| kind | 输入路径 | 本域用例 |
| --- | --- | --- |
| `field` | 本屏可写元素 / 规格弹窗元素 / 面板层弹窗字段 | S01 保存的 `modelName`、`businessDomain`；S03 确认发布的 `modelCode`、`releaseVersionNo` |
| `upload` | 面板层上传字段或可写元素 | S01/S02 导入的 `yamlText` |
| `selection` | 本屏可选行表格 | S01 行操作、S03 下线/归档 |
| `context` | `contextKeys` 白名单 + 适配器 `activate` | S02 全部六个行动点的 `modelCode` |

无 binding 的前置条件不入映射：S01 保存 / S03 确认发布要求规格弹窗已打开（由 `openedByActionId` 保证），
S02 保存要求从表至少一行（由增加行/表格内编辑保证）。S04 查询条件与导出格式均非必填，故声明为空数组。

`tests/action-inputs.test.ts` 双重核对：键集合逐屏等于行动点集合；每条 message 用**真实控制器实跑**
缺该入参的分支比对原文，而不是把文案抄一份到用例里。

真实装载由根 `platform/` 基座核验（`pnpm platform:smoke` 断言页面启动图含本包、combo 脚本可加载）；
**真实启动结论以 smoke 证据为准，未通过前不宣称已验证。**
渲染器输出离线 HTML（含 `data-screen-id` / `data-element-id` / `data-action-id` 等溯源属性），
不含浏览器事件绑定与真实前端框架；真实 DSH 前端渲染验收属 Slice 8。

真实 Host↔Client 链路集成与 21 行动点端到端演示位于组合包
`@ontology-harness/ontology-harness-bundle`（`pnpm demo:ui`，D1-E 另覆盖 5 个增补行动点）；本包单测使用
`tests/fake-gateway.ts` 桩，以保持只依赖契约的分层约束；增补区单测自带
`createFakeEvolutionGateway()` 桩，同样只依赖契约。
组合包里面板页端到端用例走 vitest 别名指向 **`src` 而非 `dist`**、react/组件表/运行时为替身，
属**源码级端到端，非 dist/真机**平台验收证据。

```bash
pnpm --filter @ontology-harness/ui-ontology test
pnpm --filter @ontology-harness/ui-ontology build
```