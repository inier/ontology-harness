# @ontology-harness/governance-observability-bundle

治理观测域（Slice 9 后续增强）的 **DSH 组合包**：把治理观测 Host 插件与 Client 界面插件组合挂载，
不改动 DSH 核心配置（C-01）。

## 挂载清单

| 半区 | 被挂载包 | id | 贡献 |
| --- | --- | --- | --- |
| host | `@ontology-harness/governance-observability` | `governance-observability` | 服务键 `governanceObservability` + 6 个 `gov_*` 工具 + Remote 门面 |
| client | `@ontology-harness/ui-governance` | `ui-governance` | 菜单 `menu-governance`（3 个叶子）+ 治理总览/知识保鲜/纠错记忆三屏 |

组合包另依赖 `@ontology-harness/ontology-modeling` 与 `@ontology-harness/knowledge-base`：
仅用于组合根装配与集成测试，把 D1 本体只读适配器与 D2 保鲜适配器经共享契约端口注入治理 Host；
两个域包之间无直接依赖（C-03），`dsh.bundle.plugins` 与 `cordis.patch.yml` 仍只有上述两行。

## 声明与补丁

- `package.json` 的 `dsh.bundle.patch` 指向 `./cordis.patch.yml`；`ontologyHarness.bundle` 为仓库内挂载台账。
- `cordis.patch.yml`：一次 `- insert:` 新增 Host 行 `governance-observability`（`dataFile` 缺省
  `data/governance-observability.json`）与 Client 行 `ui-governance`，行形如 `{id, name, config?}`。
- `src/bundle.ts` 导出 `governanceObservabilityBundle`，与上述声明保持一致。

治理观测 Host 的降级口径（D4 应用能力绑定/拒答策略未落地时诚实记 0 并标注 `implementedInSlice=false`）
见 `packages/governance/observability/README.md`。

## 验证

```bash
pnpm --filter @ontology-harness/governance-observability-bundle typecheck
pnpm --filter @ontology-harness/governance-observability-bundle test
```
