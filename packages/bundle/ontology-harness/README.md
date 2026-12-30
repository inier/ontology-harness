# @ontology-harness/ontology-harness-bundle

本体驱动 Harness 的 **DSH 组合包**：把本体建模 Host 插件与 Client 界面插件组合挂载，
**不修改 DSH 核心配置**（C-01）。

## 声明与补丁

- `package.json` 的 `dsh.bundle`：`id=ontology-harness`，`patch="./cordis.patch.yml"`；
  `plugins` 是本仓库的挂载台账，登记 `@ontology-harness/ontology-modeling`（host）与
  `@ontology-harness/ui-ontology`（client）。DSH 实际消费的是 `patch`。
- `cordis.patch.yml`：语法对齐 `dsh-harness/packages/bundle/*/cordis.patch.yml` —— 顶层是操作数组，
  一次 `- insert:` 新增两行，行形如 `{id, name, config?}`，`name` 为被挂载包名；
  Host 行 `config.dataFile` 缺省 `data/ontology-harness.json`。
  行内不写 `runtime/entry`：Host/Client 半区由被挂载包自身的 `dsh.plugin` / `dsh.client` 声明。
- `exports["./cordis.patch.yml"]` 与 `files` 均包含补丁文件，保证随包发布后可被 plugin-manager 解析。
- `src/bundle.ts` 导出 `ontologyHarnessBundle`（含 `patch`），与上述声明保持一致。

`tests/bundle.test.ts` 用受限 YAML 解析器读取 `cordis.patch.yml`，断言补丁为操作数组、
两行 `id/name` 与清单一致、行内不含非 DSH 字段，并核对三处声明（代码清单 / `dsh.bundle` / 补丁）
以及被挂载包的 `dsh.plugin`、`dsh.client` 入口逐项一致，另在本地 ctx 桩上同时装载两个插件验证服务贡献与工具注册。

DSH 运行时未引入，装载验证基于本地最小契约桩，**未在真实 DSH 运行时中装载验证**。

```bash
pnpm --filter @ontology-harness/ontology-harness-bundle test
pnpm --filter @ontology-harness/ontology-harness-bundle build
```
