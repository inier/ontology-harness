# @ontology-harness/ontology-harness-bundle

本体驱动 Harness 的 **DSH 组合包**：把本体建模 Host 插件与 Client 界面插件组合挂载，
**不修改 DSH 核心配置**（C-01）。

## 声明与补丁

- `package.json` 的 `dsh.bundle`：`id=ontology-harness`，挂载
  `@ontology-harness/ontology-modeling`（host）与 `@ontology-harness/ui-ontology`（client）。
- `cordis.patch.yml`：只新增上述两个插件挂载项，逐项给出 `name / package / runtime / entry`，
  Host 插件 `config.dataFile` 缺省 `data/ontology-harness.json`。
- `src/bundle.ts` 导出 `ontologyHarnessBundle`，与上述两处声明保持一致。

`tests/bundle.test.ts` 用受限 YAML 解析器读取 `cordis.patch.yml`，断言三处声明（代码清单 / `dsh.bundle` / 补丁）
以及被挂载包的 `dsh.plugin`、`dsh.client` 入口逐项一致，并在本地 ctx 桩上同时装载两个插件验证服务贡献与工具注册。

DSH 运行时未引入，装载验证基于本地最小契约桩，**未在真实 DSH 运行时中装载验证**。

```bash
pnpm --filter @ontology-harness/ontology-harness-bundle test
pnpm --filter @ontology-harness/ontology-harness-bundle build
```
