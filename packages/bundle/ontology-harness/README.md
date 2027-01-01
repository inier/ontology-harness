# @ontology-harness/ontology-harness-bundle

本体驱动 Harness 的 **DSH 组合包**：把本体建模 Host 插件与 Client 界面插件组合挂载，
**不修改 DSH 核心配置**（C-01）。

## 声明与补丁

- `package.json` 的 `dsh.bundle`：`id=ontology-harness`，`patch="./cordis.patch.yml"`；
  `plugins` 是本仓库的挂载台账，登记 `@ontology-harness/ontology-modeling`（host）与
  `@ontology-harness/ui-ontology`（client）。**上游 `parseDshBundle` 只读 `patch`**，
  `id` / `plugins` 被忽略，不是装载依据；真实挂载来自 `cordis.patch.yml` 的 insert 行，
  profile 侧由 `dsh.profile.bundles` 登记组合包名。
- `cordis.patch.yml`：语法对齐 `dsh-harness/packages/bundle/*/cordis.patch.yml` —— 顶层是操作数组，
  一次 `- insert:` 新增两行，行形如 `{id, name, config?}`，`name` 为被挂载包名；
  Host 行 `config.dataFile` 缺省 `data/ontology-harness.json`；D1-E 另置 `config.evolutionTools: true`
  显式开启 5 个增补 `ontology_*` 工具（缺省不注册，既有 7 个工具面不变）。补丁仍只有 1 个 insert 操作、2 行。
  行内不写 `runtime/entry`：Host/Client 半区由被挂载包自身的 `dsh.plugin` / `dsh.client` 声明。
- `exports["./cordis.patch.yml"]` 与 `files` 均包含补丁文件，保证随包发布后可被 plugin-manager 解析。
- `src/bundle.ts` 导出 `ontologyHarnessBundle`（含 `patch`），与上述声明保持一致；
  `src/index.ts` 另导出 `src/ui-demo.ts` 的 `runUiDemo` 与报告类型，供测试与外部复用。

`tests/bundle.test.ts` 用受限 YAML 解析器读取 `cordis.patch.yml`，断言补丁为操作数组、
两行 `id/name` 与清单一致、行内不含非 DSH 字段，并核对三处声明（代码清单 / `dsh.bundle` / 补丁）
以及被挂载包的 `dsh.plugin`、`dsh.client` 入口逐项一致，另在本地 ctx 桩上同时装载两个插件验证服务贡献与工具注册。

装载路径见根 `platform/README.md`：`pnpm platform:install` 把锁定清单（`linkedPackages`，D1 四包 + D2 三包）以
`link:<绝对路径>` 装进项目自包含 profile `ontology-harness`，`pnpm platform:start` 启动 DSH Web，
`pnpm platform:smoke` 核验启动图与 Client 入口。**真实启动结论以 smoke 证据为准，未通过前不宣称已验证。**

组合包名保持 `@ontology-harness/ontology-harness-bundle`（工单验收文字写作
`@ontology-harness/bundle-ontology-harness`，改名会波及 Slice 1/2 已交付测试与文档，故不改名并在此登记）。

## Host↔Client 真实链路集成

组合包同时依赖 Host 与 Client，因此在此承载两者的**真实装配**（Client 包本身只依赖契约）：
`createMemoryStore()` → `new OntologyApi(store)` → `createOntologyClientGateway(api, actor)` →
`createOntologyUiController(gateway)`，界面行动点直接驱动真实 Host 服务与仓储。

- `tests/ui-integration.test.ts`：S01 新建 → S02 元素/校验/发布 → S03 版本发布/下线/归档的全链路，
  断言 Host 聚合状态与语义条目落地、控制器中文提示取自真实结果、yaml `violationMessage` 逐字透传
  （REF-01 / R-06 / INV-16 / INV-04 / 非法状态迁移 / 前置条件 / NOT_FOUND）、权限拒绝文案界面与 Host 一致，
  以及 OPEN-01~04 经界面可用与渲染产物取自真实 Host 状态。
  另含面板层弹窗的**在途重复提交幂等**用例：导入未决时连点提交，断言 Host 导入事务只发起一次、
  模型聚合只 +1、成功提示不被第二次失败事务覆盖，收敛后再导入才追加第二个模型。
  **证明力边界**：这些用例走 vitest 别名指向 `src` 而非 `dist`，react/组件表/Client 运行时为替身，
  属源码级端到端，**不构成 dist 产物或真机平台验收证据**。
- `src/ui-demo.ts` + `scripts/ui-demo.mjs`：可运行的 UI 端到端演示，逐个执行 **21 个行动点**并覆盖关键异常与边界，
  产出离线 HTML、逐步日志、JSON 报告与 CSV/XLSX 导出文件；任一步失败返回非零退出码。
  D1-E 追加 SUPP-D1-EVO 链路（演化标记 → 发布 → 运行时制品 → 版本差异 → 影响分析），
  **5 个增补行动点单独计数**（`supplementCoveredActionIds`），`coveredActionIds` 仍为 21；
  运行时制品 JSON 另落盘为 `artifactExportPath`，**不计入既有 `exportPaths`（CSV/XLSX 两项）**。
- `tests/evolution-integration.test.ts`：按补丁 `config` 真实装载 Host 插件断言 12 个工具（缺省仍 7 个）、
  增补行动点全覆盖、EVO-01/02/03 与制品版本守卫异常路径、导出制品文件与摘要自洽、
  离线 HTML 含全部增补区/元素/行动点，且既有 21 行动点与 CSV/XLSX 清单口径不变。

```bash
pnpm --filter @ontology-harness/ontology-harness-bundle test
pnpm --filter @ontology-harness/ontology-harness-bundle build
pnpm --filter @ontology-harness/ontology-harness-bundle demo:ui            # 需先 build，产物落到临时目录
pnpm --filter @ontology-harness/ontology-harness-bundle demo:ui <目录>  # 指定产物目录（用于留存证据）
```

根目录 `pnpm demo:ui` 会先 `pnpm -r build` 再运行本包演示。
演示验证的是「Client 控制器 → 进程内真实 Host 服务 → 仓储」的业务链路，
**不等同于真实 DSH 前端渲染验收**（属 Slice 8）。
