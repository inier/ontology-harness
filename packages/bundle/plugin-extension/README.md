# @ontology-harness/plugin-extension-bundle

插件扩展域（D5）的 DSH 组合包：通过 `dsh.bundle` 声明与 `cordis.patch.yml` 挂载行，把插件扩展 Host 插件（`@ontology-harness/plugin-extension`）与 Client 界面插件（`@ontology-harness/ui-plugin`）纳入统一 profile / 组合根装配，并提供功能块组合包声明核对与端到端演示桩。

## 组合包声明

- `package.json`：`dsh.bundle.patch` 指向 `./cordis.patch.yml`；`ontologyHarness.bundle` 声明 `id: plugin-extension` 与两个插件（`runtime: host` / `runtime: client`，版本均 `0.1.0`）。
- `cordis.patch.yml`：包含两条 `- insert:` 挂载行：
  - `plugin-extension`（`@ontology-harness/plugin-extension`，配置 `dataFile: data/plugin-extension.json`）；
  - `ui-plugin`（`@ontology-harness/ui-plugin`，无运行期配置）。
- 两条挂载行不携带 `runtime` / `entry` 字段：这两个字段由各包 `package.json` 的 `ontologyHarness.plugin` / `ontologyHarness.client` 声明，避免在组合包重复维护。

## 统一 profile / 组合根装配

`platform/runtime-version.json` 是平台统一装配台账，本组合包已登记：

- `bundlePackages`：`@ontology-harness/plugin-extension-bundle`
- `clientPackages`：`@ontology-harness/ui-plugin`
- `hostRowIds` / `clientRowIds`：`plugin-extension` / `ui-plugin`
- `linkedPackages`：新增 `packages/bundle/plugin-extension`、`packages/plugin/extension`、`packages/client/ui-plugin`（共 14 个）
- `expectedTools`：新增 8 个 `plugin_*` Host 工具（共 40 个）

本切片不调整导航顺序：插件扩展面板顺序 `60`（`PLUGIN_PANEL_ORDER`）与 `menu-plugin` 已在 Client 界面插件中声明，导航接线与真实 DSH 装载由 Slice 8 完成。

## 功能块组合包装配核对

`auditFunctionalBlocks()` 只读核对磁盘声明（各包 `package.json`、`cordis.patch.yml` 与 `platform/runtime-version.json`）：

| 功能块 | 组合包 | Host 插件 | Client 界面插件 | 声明工具数 |
| --- | --- | --- | --- | --- |
| 本体建模 | `@ontology-harness/ontology-harness-bundle` | `@ontology-harness/ontology-modeling` | `@ontology-harness/ui-ontology` | 7 |
| 知识库 | `@ontology-harness/knowledge-base-bundle` | `@ontology-harness/knowledge-base` | `@ontology-harness/ui-knowledge` | 16 |
| 技能管理 | `@ontology-harness/skill-management-bundle` | `@ontology-harness/skill-management` | `@ontology-harness/ui-skill` | 9 |
| 插件扩展（D5） | `@ontology-harness/plugin-extension-bundle` | `@ontology-harness/plugin-extension` | `@ontology-harness/ui-plugin` | 8 |

- 三个已存在功能块只核对既有声明，不改动其实现、测试或 `cordis.patch.yml`。
- **D4「Agent 应用」功能块在仓库当前所有分支均无 Host/Client/组合包**：登记 `D5-OPEN-05`，本模块不虚构 Agent 包名，也不将不存在的包写入统一装配清单；待 D4 交付后补挂。
- `createFunctionalBlockSeed(report)` 由声明核对结果生成三个既有功能块的契约桩种子（3 个组合包、6 个插件项），仅用于验证功能块组合包「独立启用/停用/卸载互不影响」的契约；它不代表真实 DSH 已安装这些包。

## 切片决定与增补口径

- **D5-OPEN-01**：工单口径优先于规格 1.2.4 冲突项。
- **D5-OPEN-02**：组合包关键词与插件关键词双条件 AND 过滤。
- **D5-OPEN-03**：REP-05 查询结果第 12 列标签为「插件项启用状态」。
- **D5-OPEN-04**：组合包启用状态由 profile 启用状态推导，不新增独立动作。
- **D5-OPEN-05**：D4 Agent 应用功能块缺失，不虚构包名、不写入装配清单。
- **D5-SUP-01 / D5-SUP-02**：REP-05 顶部汇总指标、导出（XLSX/CSV）与每页条数（20/50/100 上限 100）按增补口径落地。

## 端到端演示

```bash
# 仓库根执行（先全量构建再跑本组合包演示）
pnpm demo:plugin

# 仅跑本包（需先 pnpm -r build）
pnpm --filter @ontology-harness/plugin-extension-bundle demo:plugin

# 指定产物目录
pnpm --filter @ontology-harness/plugin-extension-bundle demo:plugin ./tmp/plugin-demo
```

`src/demo-host.ts` 提供最小宿主替身（`ctx.provide` / `ctx.tools` / `ctx.logger` / `ctx.emit` / `ctx.effect`），同步装载真实 Host 插件（内存 store + `LocalPluginManagerMock` 端口）。`runPluginDemo(outDir)` 输出：

- `plugin-demo.html`：S18 / S19 离线静态页面（含全部元素、行动点与当前控制器状态行）；
- `plugin-demo-blocks.html`：功能块声明核对、统一 profile 装配台账与 D5-OPEN-05 缺失登记；
- `plugin-demo.log`：逐步 PASS/FAIL 日志；
- `plugin-demo-report.json`：步骤台账、行动点覆盖集、产物路径；
- `REP-05-插件与组合包启用状态.xlsx` / `.csv`、`filtered-REP-05-插件与组合包启用状态.csv`。

演示覆盖：

1. 浏览/刷新清单（投影 7 条，含未配置/默认组合包口径）；
2. 安装组合包失败（端口异常落库安装失败、保留弹窗输入）→ 重试成功（投影刷新 2 条）→ 重复安装拒绝；
3. 启用/停用插件项前置拒绝（不兼容/未知）、能力收敛未收敛拒绝、生效/撤销主路径与 B-08 事件字段；
4. 查看兼容性与配置摘要（已配置/未配置两种口径）；
5. 卸载组合包（仅影响本组合包，保留其他组合包用户覆盖）与重复卸载拒绝、已卸载组合包下插件启停拒绝；
6. 权限门禁拒绝浏览/启停/查询/导出并原样透传中文提示；
7. S19 全量查询、枚举/关键词/双关键词 AND 过滤、分页与上限边界、非法条件与格式拒绝、XLSX/CSV 导出与过滤后全量导出；
8. 真实功能块契约桩独立启用/停用/卸载互不影响；`ctx.emit` 宿主事件通道收到 B-08 事件；
9. 功能块声明核对（三个既有功能块 + 插件扩展域 + 统一 profile 台账 + D5-OPEN-05）。

## 测试与验证状态

- 测试：`vitest run`（`tests/bundle.test.ts`、`tests/e2e-demo.test.ts`、`tests/plugin-integration.test.ts`），与仓库根 `vitest.config.ts` 别名/覆盖率配置对齐。
- **真实 DSH 运行时未真机验证**：`@deepseek-ai/dsh@0.4.0-rc.2` 要求 Node `^24.22.3 || >=26.13.1`，当前胶囊环境为 Node `v22.23.5`，因此本包只提供本地 mock / 契约桩装载证据；真实 Cordis 运行时装载、Client 浏览器产物在宿主内的挂载以及跨进程网关由 Slice 8 的 `dsh-plugin-manager` 适配器完成并验证。
- 本次编码步骤只做文件编辑与 git commit，未运行 `build` / `typecheck` / `test`；编译、测试、增量覆盖率与装载冒烟在下一步统一执行。
