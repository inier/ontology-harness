# @ontology-harness/ui-ontology

本体建模域 **Client 界面插件包**。交付 S01~S04 的**完整屏幕规格**（元素、表格列、对话框、分页、汇总）、
**21 个行动点控制器**、**纯 TS 离线 HTML 渲染器**，以及经官方插件机制贡献的
**「本体建模」一级导航入口**（`@ontology-harness/client-kit` 的 `mountPanel`）。
界面业务只依赖 `@ontology-harness/contracts` 的 `OntologyClientGatewayPort`（异步端口），
通过 Typert Remote 访问 Host，不反向依赖 Host 实现包。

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

## 目录

| 目录 | 职责 |
| --- | --- |
| `src/menus.ts`、`src/client.ts` | MU 菜单、Client 清单与 `apply(ctx)` 入口（Node 台账 / 浏览器贡献双口径） |
| `src/screens/` | 四屏规格、行动点绑定、layout 逐字副本 |
| `src/controllers/` | `createOntologyUiController`（异步工厂）与四个屏幕控制器，行动点权限门禁与结果封装 |
| `src/remote/contribution.ts` | Remote 生成物装载缝：取 `@ontology-harness/ontology-modeling/remote` 的 **default** 出口交 `$mount`（装载器可注入，便于单测） |
| `src/remote/gateway.ts` | `createOntologyRemoteGateway`：`ctx.remote.ontology` 的 RemoteResult → 网关契约（失败折 DomainError，code/中文/details 原样保留） |
| `src/panel/adapters.ts` | S01~S04 四个 `ScreenAdapter`：控制器状态 → 规格驱动渲染层（rows 键名逐字等于表格列 field） |
| `src/render/html.ts` | `renderScreenHtml` / `renderWorkspaceHtml` / `escapeHtml`，纯 TS 字符串渲染离线 HTML |

## 交互与提示

- `ui.invoke(screenId, actionId, form?)` 先校验行动点权限，再执行处理器，返回
  `{ ok, message, code?, data? }`；Host 抛出的 `DomainError` 的 `code` 与中文 `message` **原样透传**。
- 本地编辑态（S02 增加行/删除行/改行、S04 条件与分页、对话框开合与取值）不触发 Host 调用，
  保存/校验/发布等行动点才落到 Host。
- 权限不足时提示与 Host 守卫同文案：`缺少执行「<行为名>」所需的权限`。

## DSH 声明

`package.json` 的 `dsh.client`：`id=ui-ontology`、**`platform=web`（上游必填，缺失即拒绝激活）**、
`runtime=client`、`entry=./dist/client.js`，并列出菜单与 4 个屏幕。
`runtime/entry/menus/screens` 是本项目自有清单字段，上游只读 `platform`。

宿主真正解析的浏览器入口是 **`exports["./client"].default = ./lib/client.js`**（上游 `clientExportOf`
要求字符串 `default`）；`import` 仍指向 `./dist/client.js` 供 Node 侧测试使用。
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
- **S01/S02 的发布与导入导出行动点缺输入元素**：屏幕规格（yaml 逐字）没有发布版本号 / YAML 文本输入元素，
  面板缺省 form 不携带这些字段，需调用方显式传 form（或后续增补元素）才能走通；已在适配器用例中按实际行为断言。
- **S02 无模型选择元素**：`load(modelCode)` 依赖外部接线（hash/后续联动），面板内暂无选定模型的入口。

真实装载由根 `platform/` 基座核验（`pnpm platform:smoke` 断言页面启动图含本包、combo 脚本可加载）；
**真实启动结论以 smoke 证据为准，未通过前不宣称已验证。**
渲染器输出离线 HTML（含 `data-screen-id` / `data-element-id` / `data-action-id` 等溯源属性），
不含浏览器事件绑定与真实前端框架；真实 DSH 前端渲染验收属 Slice 8。

真实 Host↔Client 链路集成与 21 行动点端到端演示位于组合包
`@ontology-harness/ontology-harness-bundle`（`pnpm demo:ui`）；本包单测使用
`tests/fake-gateway.ts` 桩，以保持只依赖契约的分层约束。

```bash
pnpm --filter @ontology-harness/ui-ontology test
pnpm --filter @ontology-harness/ui-ontology build
```