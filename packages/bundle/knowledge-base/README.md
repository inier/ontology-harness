# @ontology-harness/knowledge-base-bundle

知识库域（D2 / Slice 3）的 **DSH 组合包**：把知识库 Host 插件与 Client 界面插件组合挂载，
**不修改 DSH 核心配置**（C-01）。

## 挂载清单

| 半区 | 被挂载包 | id | 贡献 |
| --- | --- | --- | --- |
| host | `@ontology-harness/knowledge-base` | `knowledge-base` | 服务键 `knowledgeBase` + 10 个 `kb_*` 工具 |
| client | `@ontology-harness/ui-knowledge` | `ui-knowledge` | 菜单 `menu-kb`（五个已实现叶子）+ 5 个界面（S05~S09） |

MU 第六个叶子 `menu-kb-graph-query`（S10 / Q-06）属 Slice 4 非目标，不贡献死菜单项，
剔除项与理由在 Client 包 `src/menus.ts` 中显式登记。

## 声明与补丁

- `package.json` 的 `dsh.bundle`：`id=knowledge-base`，`patch="./cordis.patch.yml"`；
  `plugins` 是本仓库的挂载台账，DSH 实际消费的是 `patch`。
- `cordis.patch.yml`：语法对齐 `dsh-harness/packages/bundle/*/cordis.patch.yml` —— 顶层是操作数组，
  一次 `- insert:` 新增两行，行形如 `{id, name, config?}`，`name` 为被挂载包名；
  Host 行 `config.dataFile` 缺省 `data/knowledge-base.json`。
  行内不写 `runtime/entry`：Host/Client 半区由被挂载包自身的 `dsh.plugin` / `dsh.client` 声明。
- `exports["./cordis.patch.yml"]` 与 `files` 均包含补丁文件，保证随包发布后可被 plugin-manager 解析。
- `src/bundle.ts` 导出 `knowledgeBaseBundle`（含 `patch`），与上述声明保持一致；
  `src/index.ts` 另导出 `src/e2e-demo.ts` 的 `runKbDemo` 与报告类型，供测试与外部复用。

`tests/bundle.test.ts` 读取 `cordis.patch.yml`，断言补丁为操作数组、两行 `id/name` 与清单一致、
行内不含非 DSH 字段，并核对三处声明（代码清单 / `dsh.bundle` / 补丁）以及被挂载包的 `dsh.plugin`、
`dsh.client` 入口逐项一致，另在本地 ctx 桩上同时装载两个插件验证服务贡献与工具注册。
补丁解析只实现本包用到的 `- insert:` 子集，不复用 D1 的受限 YAML 编解码器，保持知识库域包独立性（C-03）。

DSH 运行时未引入，装载验证基于本地最小契约桩，**未在真实 DSH 运行时中装载验证**。

## Host↔Client 真实链路集成

组合包同时依赖 Host 与 Client，因此在此承载两者的**真实装配**（Client 包本身只依赖契约）：
`createMemoryKnowledgeStore()` → `new KnowledgeApi(store, deps)` →
`createKnowledgeClientGateway(api, actor)` → `createKnowledgeUiController(gateway)`，
界面行动点直接驱动真实 Host 服务与仓储。

- `tests/kb-integration.test.ts`：建库 → 启用 → 建数据源 → 同步 → 触发解析 → 执行解析任务的全链路，
  断言 Host 聚合与分块落地、`kb_*` 工具与界面共用同一仓储、yaml `violationMessage` 逐字透传
  （REF-04 / REF-07 整批回滚 / INV-20 / 前置条件）、解析失败不回滚录入、
  LJ-07 停用事件经 `ctx.emit` 发出且联动计数如实为 0、接入凭据只以脱敏字段离开 Host、
  REP-02 CSV/XLSX 真实字节，以及 JSON 文件仓储重载后界面仍读到同一批数据。
- `src/e2e-demo.ts` + `scripts/e2e.mjs`：可运行的端到端演示，逐个执行 **MU 17 个行动点**并覆盖关键异常与边界，
  产出离线 HTML（`kb-demo.html`）、逐步日志（`kb-demo.log`）、JSON 报告（`kb-demo-report.json`）
  与 REP-02 CSV/XLSX 导出文件；任一步失败返回非零退出码。
  Slice 4 非目标行动点（`actKbVoid` / `actDocVoid`）如实被拒绝并留痕，不静默跳过；
  图谱增强按扩展点降级为普通 RAG。演示使用临时随机密钥与显式标注的占位口令，不含真实凭据。

```bash
pnpm --filter @ontology-harness/knowledge-base-bundle test
pnpm --filter @ontology-harness/knowledge-base-bundle build
pnpm --filter @ontology-harness/knowledge-base-bundle demo:kb           # 需先 build，产物落到临时目录
pnpm --filter @ontology-harness/knowledge-base-bundle demo:kb <目录>   # 指定产物目录（用于留存证据）
```

根目录 `pnpm demo:kb` 会先 `pnpm -r build` 再运行本包演示。
演示验证的是「Client 控制器 → 进程内真实 Host 服务 → 仓储」的业务链路，
**不等同于真实 DSH 前端渲染验收**（属 Slice 8）。