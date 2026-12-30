# @ontology-harness/ui-ontology

本体建模域 **Client 界面插件包**。Slice 2 交付 S01~S04 的**完整屏幕规格**（元素、表格列、对话框、分页、汇总）、
**21 个行动点控制器**与**纯 TS 离线 HTML 渲染器**；界面只依赖 `@ontology-harness/contracts`，
通过 `OntologyClientGateway` 接口访问 Host，不反向依赖 Host 包。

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
| `src/menus.ts`、`src/client.ts` | MU 菜单、Client 清单与 `apply(ctx)` 入口 |
| `src/screens/` | 四屏规格、行动点绑定、layout 逐字副本 |
| `src/controllers/` | `createOntologyUiController` 与四个屏幕控制器（列表/主从/版本/查询），行动点权限门禁与结果封装 |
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
依赖全部内联（只依赖自有 `contracts`，纯 TS、无 node 内置依赖），零 external。
**不复制 DSH 的客户端打包预设**（C-01），只对齐其输出契约。

`apply(ctx)` 通过 `ctx.provide('ontology-ui', ontologyClientManifest)` 贡献清单。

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