# @ontology-harness/plugin-extension

插件扩展域（AGG-PLUGIN-PACKAGE / AGG-PLUGIN-BUNDLE / AGG-PLUGIN-ACTIVATION）DSH **Host 插件包**。
阶段三 Slice 7 / D5 交付「浏览/刷新插件与组合包清单（FUNC-23）→ 安装/卸载组合包（FUNC-24）→
启用/停用插件项并同步触发 B-08 装载/撤销插件能力（FUNC-25）→ 查看兼容性与配置（FUNC-26）→
Q-05 / REP-05 查询与 XLSX/CSV 导出」核心链路。

- 插件标识：`plugin-extension`（`package.json` 的 `ontologyHarness.plugin.id`）
- 服务键：`pluginExtension`（`ctx.provide`）
- 工具：8 个（`ctx.tools.register`，`plugin_*`）
- 只依赖 `@ontology-harness/contracts`，不依赖 DSH 核心源码，不依赖 D1~D4 Host 包，不复制 code-paas / jonex / DSH 代码。

## 能力与行为映射

| 行为 | 名称 | 入口方法 | 工具 | 权限 |
| --- | --- | --- | --- | --- |
| FUNC-23 | 浏览插件/组合包清单 | `listPlugins` / `refreshPluginList` | `plugin_bundle_list`、`plugin_bundle_refresh` | PERM-FUNC-23 |
| FUNC-24 | 安装/卸载组合包 | `installBundle` / `uninstallBundle` | `plugin_bundle_install`、`plugin_bundle_uninstall` | PERM-FUNC-24 |
| FUNC-25 | 启用/停用插件项 | `togglePlugin`（同步触发 B-08） | `plugin_toggle` | PERM-FUNC-25 |
| FUNC-26 | 查看插件兼容性与配置 | `getPluginCompatConfig` | `plugin_compat_config` | PERM-FUNC-26 |
| Q-05 | 查询插件与组合包启用状态（REP-05） | `queryPluginStatus` / `exportPluginStatus` | `plugin_status_query`、`plugin_status_export` | PERM-Q-05 |
| B-08 | 装载/撤销插件能力 | 经 `PluginManagerPort.awaitCapabilitySettled` 下沉并在收敛后发出 `PLUGIN_CAPABILITY_SETTLED` | — | 无（`ROLE-AUTO-04` 承载运行时） |

角色：`ROLE-05` 平台管理员（PERM-FUNC-23/24/25/26 + PERM-Q-05，5 项）、
`ROLE-AUTO-04` 插件装载器（DSH Cordis 运行时，PERM-B-08）。权限守卫在事务外执行，
`DomainError { code, message, details }` 的 `message` 为中文原文。

## 目录结构

```
src/
  api/          应用服务编排（权限守卫/事务/安装失败先提交再抛错）、工具注册与 lossless-JSON 出口、Client 网关适配、视图映射
  models/       插件包/组合包/插件启用配置记录 + 安装状态机迁移表与动作目标映射
  rules/        FUNC-24 安装/卸载前置、FUNC-25 插件存在/已安装/兼容状态前置（判定不改状态）
  repository/   仓储接口 + 内存实现 + JSON 文件实现（事务快照回滚、tmp+rename 原子落盘）
  services/     投影刷新、组合包安装/卸载/启停/兼容配置服务、REP-05 查询导出、CSV/XLSX/ZIP 写入器
  integrations/ DSH plugin-manager 端口本地模拟适配器 LocalPluginManagerMock
  dtos/         入参 DTO 与 ActorContext
  plugin.ts     DSH Host 插件入口（ctx.provide + ctx.tools + ctx.logger + ctx.emit 事件适配）
```

## 状态机与规则

- 组合包安装状态：`未安装 / 安装失败 → 已安装`（安装），`已安装 → 未安装`（卸载）；`安装失败` 为可重试态，`未安装` 不可卸载。
- 组合包启用状态 `enableStatus` 由投影刷新从 DSH profile 派生（`readProfileEnablement`），不新增行动点（D5-OPEN-04）。
- 插件启用配置：`未配置` 为缺省；FUNC-25 写 `configSource=用户覆盖`、`enabledStatus=启用/禁用`，并同步经端口写回与等待 B-08 收敛。
- FUNC-25 前置：插件包存在、所属组合包已安装、`compatStatus=兼容`；否则分别抛 `NOT_FOUND` / `PRECONDITION_FAILED` / `PLUGIN_INCOMPATIBLE`。
- 强一致：安装/卸载/启停均在同一事务内；任一投影刷新或能力收敛失败整体回滚，仅 FUNC-24「安装失败」状态先提交再抛出 `PLUGIN_BUNDLE_INSTALL_FAILED`。

## Client 网关

`createPluginClientGateway(api, actor)` 提供 in-process `PluginClientGateway` 适配：`actor`、`listPlugins`、`refreshPluginList`、
`installBundle`、`uninstallBundle`、`togglePlugin`、`getPluginCompatConfig`、`queryPluginStatus`、`exportPluginStatus`。
Client 界面插件（`@ontology-harness/ui-plugin`）只依赖 `@ontology-harness/contracts` 中的网关契约，不依赖本包。

## Q-05 / REP-05 口径

- 主表 `plugin` LEFT JOIN `bundle`、按 `bundleName` 预聚合的 `bundleAgg`（`pluginCount` / `compatibleCount` / `incompatibleCount`）与 `activation`，先聚合再关联防重复计数。
- C01~C06 全部 AND 且 `skipWhenParameterEmpty`（空多选/空关键词等于不限）；C05/C06 为两个独立关键词 AND（D5-OPEN-02）。
- 14 列顺序与中文标签逐字取自 yaml REP-05（第 12 列 `插件项启用状态`，D5-OPEN-03）；排序 `bundleName ASC, pluginName ASC`；分页默认 20 / 上限 100。
- 顶部三指标（组合包总数 / 已安装数 / 不兼容插件数）基于过滤后全量结果集，与分页无关（D5-SUP-01）。
- 导出 XLSX / CSV 为过滤后全量结果集（不受分页限制），CSV 带 UTF-8 BOM + CRLF 与 RFC4180 转义，XLSX 为最小 OOXML + 自研 ZIP 写入器（D5-SUP-02）。

## DSH plugin-manager 桥接与未真机验证

- `PluginManagerPort`（契约位于 `@ontology-harness/contracts`）封装 `listBundles` / `listPlugins` / `listActivations` /
  `readProfileEnablement` / `installBundle` / `uninstallBundle` / `writeActivationOverride` / `awaitCapabilitySettled`。
- 本切片缺省注入本地状态机适配器 `LocalPluginManagerMock`（支持失败注入与能力收敛覆盖），用于单元/集成/端到端契约级验证；
  真实 `dsh-plugin-manager` 桥接适配器在 Slice 8 接入并注入替换。
- 真实 DSH 运行时要求 `@deepseek-ai/dsh` 的 Node `^24.22.3 || >=26.13.1`，本胶囊环境 Node v22 不满足、运行时未安装：
  **本包未在真实 DSH 运行时中装载验证**，装载/启停/卸载真机验收留待 Slice 8；证据中如实标注「未真机验证」。

## 测试

`pnpm --filter @ontology-harness/plugin-extension test`（vitest）。覆盖模型/状态机/规则/权限、内存与 JSON 仓储事务回滚/落盘、
投影刷新与端口调用序列、FUNC-23/24/25/26 主路径与全部异常分支、B-08 事件与能力撤销、REP-05 过滤/预聚合/排序/分页/
汇总/LEFT JOIN 边界/CSV 与 XLSX 导出、8 个工具的 lossless-JSON 出口与入参校验、Host 插件入口/包根 default 导出/C-03 导入扫描、
`LocalPluginManagerMock` 端口契约。

## 口径差异与 OPEN 项

| 编号 | 说明 |
| --- | --- |
| D5-OPEN-01 | 需求规格 1.2.4 写插件扩展「不新增独立 repo；可选只读 Client 插件」，工单要求 Host + Client + bundle 三包；以工单与 M1/M2/M5/M7/MU 建模为准 |
| D5-OPEN-02 | 关键词以 yaml 双参数 AND 为准；规格 §5.2.5 单参数 OR 未实现 |
| D5-OPEN-03 | 第 12 列标签取 yaml `插件项启用状态`（规格 §5.2.5 为 `启用状态`） |
| D5-OPEN-04 | 规格 3.16 含组合包启停迁移，但 M2 FUNC-24 无启停行为、MU S18 无行动点；`enableStatus` 由 profile 投影派生，待澄清 |
| D5-OPEN-05 | D4 Agent 功能块代码未进入仓库任何分支；功能块组合包核对只覆盖已有三块，Agent 块登记 OPEN |
| D5-SUP-01/02 | REP-05 顶部汇总与 XLSX/CSV 导出、可选每页 20/50/100 按需求 §5.2.5 与 Q-5-02 以 `REP05_SUPPLEMENT_*` 增补并标注 sourceRef；不改 yaml 与 V9 文档 |
