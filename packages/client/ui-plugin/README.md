# @ontology-harness/ui-plugin

插件扩展域 **Client 界面插件包**（阶段三 Slice 7 / D5）。交付 S18~S19 的**完整屏幕规格**
（元素、表格列、对话框、分页、汇总）、**8 个行动点控制器**与**纯 TS 离线 HTML 渲染器**；
界面只依赖 `@ontology-harness/contracts`，通过 `PluginClientGateway` 接口访问 Host，
不反向依赖 `@ontology-harness/plugin-extension`，也不引用 `ui-ontology` / `ui-knowledge` / `ui-skill` 内部实现（C-03 包独立性）。

## 贡献内容

- 菜单 `menu-plugin`「插件扩展」：yaml/mu L70~L78 建模 2 个叶子，**两个叶子全部有屏幕**，
  `PLUGIN_MENU` 即 yaml 原样副本，无延迟菜单项。
- 2 个屏幕与 8 个操作点，`prototypeRef` 对应 UI 原型 S18~S19：

| 屏幕 | 名称 | 类型 | 原型 | 元素数 | 操作点数 |
| --- | --- | --- | --- | --- | --- |
| `frmPluginManager` | 组合包与插件 | LIST_MAINTENANCE | S18 | 8 + 1 增补 | 6 |
| `frmPluginQuery` | 插件状态查询 | QUERY_LIST | S19 | 10 + 1 增补 | 2 |

每个操作点的 `behaviorRef` 必须存在于 `@ontology-harness/contracts` 行为台账，
`permissionRef` 必须与该行为的 `requiredPermissions` 完全一致；`tests/ui-plugin.test.ts` 对此逐项断言。

`layout` 是 MU block scalar 的**逐字副本**（`src/screens/layouts.ts`）；
`tests/ui-yaml-fidelity.test.ts` 重新读取 `yaml/mu-ui-model.yaml` 逐字比对（含行号区间
L1543~L1566 / L1638~L1649），`tests/ui-layout-contract.test.ts` 校验元素/控件/表格列/
对话框/分页/接线与 yaml 一致。

增补元素一律带 `supplementRef`，不冒充 yaml 建模内容：

| 屏幕 | 增补元素 | supplementRef |
| --- | --- | --- |
| S18 | `txtCompatDetail` | yaml/mu-ui-model.yaml S18 布局 L1562~L1566（只读详情弹窗字段，元素表未建模） |
| S19 | `cboExportFormat` | 需求规格说明书-V9 §5.2.5（REP-05 导出格式 XLSX/CSV） |

S19 表格列逐字取自 `REP05_RESULT_COLUMNS`（14 列），顶部汇总取 `REP05_SUMMARY_METRICS`
（组合包总数、已安装组合包数、不兼容插件数），分页取 `REP05_PAGINATION` + `REP05_PAGE_SIZE_OPTIONS`
（默认 20，可选 20/50/100，上限 100）。

**列名口径**：S19 布局框内第 12 列写「启用状态」是简写，结果列名以 `yaml/m7` REP-05
`resultColumns.label`「插件项启用状态」为准（D5-OPEN-03）；`tests/ui-yaml-fidelity.test.ts`
同时断言布局原文保留简写、列名取报表口径。

## 行动点

| 操作点 | 行为 | 说明 |
| --- | --- | --- |
| `actPluginRefresh` | FUNC-23 | 浏览/刷新插件与组合包清单 |
| `actPluginInstall` | FUNC-24 | 打开「安装组合包」对话框（本地编辑态） |
| `actPluginInstallConfirm` | FUNC-24 | 提交安装（`actionType=SUBMIT`），回显安装结果与投影刷新插件数 |
| `actPluginUninstall` | FUNC-24 | 卸载当前选中行所属组合包，回显移除插件数与清单 |
| `actPluginToggle` | FUNC-25 | 启用/停用当前选中插件项，同步触发 B-08；回显能力生效/撤销状态 |
| `actPluginViewCompat` | FUNC-26 | 查看当前选中插件项的只读兼容性与配置摘要 |
| `actPluginQuery` | Q-05 | REP-05 查询，回显总数/分页与三项汇总 |
| `actPluginQueryExport` | Q-05 | 按当前条件导出过滤后全量（不受分页限制）XLSX/CSV |

## 目录

| 目录 | 职责 |
| --- | --- |
| `src/menus.ts`、`src/client.ts` | MU 菜单副本、面板顺序常量、Client 清单与 `apply(ctx)` 入口 |
| `src/screens/` | 两屏规格、行动点绑定、layout 逐字副本、候选值与分页常量 |
| `src/controllers/` | `createPluginUiController` 与两个屏幕控制器，行动点权限门禁与结果封装 |
| `src/render/html.ts` | `renderScreenHtml` / `renderWorkspaceHtml` / `escapeHtml`，纯 TS 字符串渲染离线 HTML |

## 交互与提示

- `ui.invoke(screenId, actionId, form?)` 依次执行 `actionOf` → 权限校验 → 处理器，返回
  `{ ok, message, code?, data? }`；Host 抛出的 `DomainError` 的 `code` 与中文 `message` **原样透传**。
- 本地编辑态（对话框开合与取值、S19 查询条件与分页、导出格式）不触发 Host 调用。
- 权限不足时提示与 Host 守卫同文案：`缺少执行「<行为名>」所需的权限`。
- **S18 两个对话框**：MU 为 S18 建模安装与兼容性只读详情两个弹窗，共用 `btnCancel`；
  打开其中一个即关闭另一个，避免两套编辑态并存。只读详情弹窗没有独立的提交行动点，
  其 `submitActionId` 指向打开它的 `actPluginViewCompat`（命中 fallback 只读按钮，不产生额外行为）。
- **安装校验**：`txtBundleName` 必填（`组合包名称不能为空`），`txtBundleVersion` 可选；
  提交成功后关闭弹窗并刷新清单，安装失败时 Host 的 `PLUGIN_BUNDLE_INSTALL_FAILED` 等中文错误原样透出。
- **行操作**取当前列表页选中行；未选中提示先选择，选中行不在当前页时提示先翻页或刷新。
- **启停方向**：选中行 `pluginEnabledStatus === '启用'` 时调用 `togglePlugin({ action: '停用' })`，
  否则为 `启用`；B-08 收敛结果由 Host 返回的 `capabilityStatus`/`settled` 透传，界面不自算。
- **兼容与配置只读**：FUNC-26 只读取 `getPluginCompatConfig`，不在界面编辑兼容状态、配置来源或启用状态。
- **S19 汇总口径**：`FILTERED_ALL`（过滤后全量，而非当前页），翻页与改每页条数都按当前条件重新取数。
- **S19 条件**：安装状态/组合包启用状态/插件兼容状态/插件项启用状态支持单值或多值，
  空字符串/空数组按「不限」处理（对应 REP-05 `skipWhenParameterEmpty`）；
  两个关键词独立 AND 透传（D5-OPEN-02）。
- **候选值**：插件扩展域枚举（`PLUGIN_*`）未纳入 `OPTION_SETS`，走 `optionValues` 可选加性字段，
  不改写既有 `OptionSetRef` 联合类型。
- **一级导航顺序预留**：`PLUGIN_PANEL_ID='plugin-extension'`、`PLUGIN_PANEL_ORDER=60` 仅登记常量，
  本切片不修改平台导航台账与 `expectedNavEntries`，真实导航接线在 Slice 8 与平台统一装配完成。

## DSH 声明

`package.json` 的 `dsh.client`：`id=ui-plugin`、`platform=web`、`runtime=client`、
`entry=./lib/client.js`，并列出 `menu-plugin` 与 2 个屏幕；`exports["./client"]` 的 `import`
指向同一入口，`default` 指向 `./lib/client.js`（`scripts/build-client.mjs` 产出的浏览器 IIFE，
含 `__ModuleLoader__.load({ id: '@ontology-harness/ui-plugin', factory })` 注册与直接调用守卫）。
`apply(ctx)` 通过 `ctx.provide('plugin-ui', pluginClientManifest)` 贡献清单。
包根入口 `lib/index.js` 的 `default` 即插件对象（`export *` 不转发 default，缺该行 cordis 会判
`invalid plugin` 且 entry 不激活，启动图与 combo 产物随之缺失）。

DSH 运行时未引入（仅 optional peerDependency 声明）。渲染器输出离线 HTML
（含 `data-screen-id` / `data-element-id` / `data-action-id` / `data-supplement-ref` 等溯源属性），
不含浏览器事件绑定与真实前端框架。

真实 Host↔Client 链路集成与 8 行动点端到端演示位于组合包
`@ontology-harness/plugin-extension-bundle`（`pnpm demo:plugin`）；本包单测使用
`tests/fake-gateway.ts` 桩，以保持只依赖契约的分层约束。

## 验证状态

本包单测覆盖：MU 菜单/屏幕/行动点元数据与行为台账一致性、yaml 逐字保真与增补溯源、
布局与控件映射契约（含 8 行动点可达性）、渲染器（区域顺序、权限禁用、双弹窗、REP-05 列与汇总、分页、候选值、转义）、
两个屏幕控制器与统一入口的主路径及关键异常（必填、权限、未选中/失效选中、安装/卸载/启停/兼容查看、
条件枚举与跳过空值、导出格式与失败透传）。

**本切片尚未运行编译与测试**：按 SDLC 分步约束，编码步只做文件编辑与 commit，
`pnpm -r build` / `pnpm -r test` / 增量覆盖率（行 ≥80%、分支 ≥80%、场景 100%）与装载冒烟
在自测步统一执行并以证据为准，**未通过前不宣称已验证**。

**真实 DSH 前端装载验收预计 BLOCKED**：rc.2 要求 Node ≥ 24.22.3，本胶囊运行时为 Node v22.23.5、
运行时未安装；本包未在真实 DSH 运行时中装载验证，证据中如实标注「未真机验证」。
