# ontology-harness

本体驱动 Harness 的 DSH 插件 monorepo。当前交付 **阶段三 Slice 1：本体建模域（D1）最小纵切**。

语义唯一来源是仓库根目录 `yaml/` 下的七模型（M1/M2/M3/M5/M6/M7/MU）。代码中的枚举、字段、状态机、
校验项、权限、报表口径与界面操作点均逐条溯源到 yaml 编号；yaml 只在开发期作为规格读取，**不作为运行期依赖解析**。

## 目录结构

```
packages/
  shared/contracts          跨包契约：枚举、默认字段、错误、行为台账、权限、报表口径、DSH 最小类型契约、领域事件
  ontology/modeling         Host 服务插件：模型/规则/仓储/应用服务/权限守卫/工具/插件入口/smoke
  client/ui-ontology        Client 界面插件：MU 菜单与 S01~S04 屏幕、操作点元数据
  bundle/ontology-harness   DSH 组合包：dsh.bundle 声明 + cordis.patch.yml 挂载补丁
yaml/                       七模型 YAML（语义来源，只读）
```

## 环境与命令

需要 Node.js ≥ 22、pnpm ≥ 10（验证环境：Node v22.23.5 / pnpm 11.25.0）。

```bash
pnpm install          # 安装工作区依赖
pnpm build            # tsc -b 逐包编译（composite project references）
pnpm typecheck        # 类型检查
pnpm test             # 各包 vitest run
pnpm test:coverage    # 根聚合覆盖率（行/分支/函数/语句阈值 80%）
pnpm smoke            # 编译后运行端到端 smoke（真实断言，失败返回非零退出码）
```

测试不需要先构建：各包 `vitest.config.ts` 与根 `vitest.config.ts` 均把工作区包名别名到 `src/index.ts`。

## 本切片范围

| 能力 | yaml 行为 | 落地位置 |
| --- | --- | --- |
| 新建/维护本体模型与六类元素定义 | FUNC-01 | `OntologyModelService` |
| 一致性校验并追加校验记录 | FUNC-02 → B-03 | `ValidationService` |
| 发布版本并登记语义注册表条目 | FUNC-03 → B-01 → B-02 | `OntologyApi.publishModel` |
| 归档模型并联动归档版本 | FUNC-04 → B-04 → B-05 | `OntologyApi.archiveModel` |
| 导入/导出本体定义 YAML | FUNC-05 | `OntologyYamlService` |
| 下线/归档发布版本 | FUNC-27 → B-05 → B-06 | `OntologyReleaseService` |
| 删除草稿模型（逻辑删除） | FUNC-28 | `OntologyModelService.deleteDraft` |
| 本体模型资产清单查询 | Q-01 / REP-01 | `OntologyQueryService` |
| 界面菜单与操作点元数据 | MU S01~S04 | `packages/client/ui-ontology` |

B-06（Agent 应用域 D4）只声明事件契约 `ONTOLOGY_RELEASE_INVALIDATED`，不做持久化、不实现 Agent 应用。
D2 知识库、D3 技能、D4 Agent 应用、D5 插件管理、完整前端渲染、AI 对话、账号/多租户、真实 LLM 与图数据库均不在本切片。

## 关键工程约定

- **一个行为只修改一个聚合**：跨聚合联动由 `OntologyApi` 在同一 `store.transaction` 内同步编排，任一步失败整体回滚。
- **默认字段**：`id / createdAt / updatedAt / createdBy / updatedBy / flag`（`flag=0` 有效，`flag=1` 逻辑删除）；
  业务编码（`MDL_ / DEF_ / VAL_ / REL_ / ENT_`）本地生成且唯一。
- **错误契约**：统一 `DomainError { code, message, details }`，`message` 为 yaml 中的中文 `violationMessage`。
- **持久化零原生依赖**：默认 JSON 文件仓储 `data/ontology-harness.json`（临时文件 + rename 原子写），
  另有内存仓储；两者实现同一 `Repository`/`OntologyStore` 接口，后续可替换 SQLite 而不改服务层。
- **分隔符约定**（yaml 未显式规定，按最小实现约定并在此登记）：
  链接类型 `relatedDefKey` 用 `->` 分隔源/目标对象标识；其余元素 `relatedDefKey` 用 `,` 分隔被引用标识。
- **校验项固定 6 项**：元素结构完整性、INV-01、INV-16、INV-17、接口实现一致性、操作类型写回目标与函数引用有效。
- **YAML 编解码**：`ontology-yaml-codec.ts` 是纯 TS 的受限 YAML 子集实现（块状映射/序列/标量），
  不支持流式集合、块标量、锚点、别名、标签、多文档与行尾注释，遇到即报中文错误；不引入第三方 yaml 依赖。

## DSH 接入

- Host 插件 `packages/ontology/modeling`：`dsh.plugin` 声明 `entry=./dist/plugin.js`、`provides=["ontology"]` 与 7 个 `ontology_*` 工具。
  `apply(ctx)` 通过 `ctx.provide('ontology', api)` 贡献应用服务，通过 `ctx.tools.register(tool)` 注册工具，
  领域事件经 `ctx.emit(eventName, payload)` 转发（无 `ctx.emit` 时退化为内存事件汇，仍可观测）。
- Client 插件 `packages/client/ui-ontology`：`dsh.client` 声明 `entry=./dist/client.js`、菜单与 4 个屏幕；
  `apply(ctx)` 贡献 `ontology-ui` 清单。本切片只交付元数据，不做完整页面渲染。
- 组合包 `packages/bundle/ontology-harness`：`dsh.bundle` + `cordis.patch.yml` 只新增两个插件挂载项，不改动 DSH 核心配置（C-01）。

**DSH 运行时可用性未验证**：仓库未引入 `@deepseek-ai/dsh` 运行期依赖（仅保留 optional peerDependency 声明），
插件只依赖 `packages/shared/contracts/src/dsh-contracts.ts` 中的最小结构化契约，
因此**未在真实 DSH 运行时中装载验证**；接入时需由宿主把 `provide / tools.register / emit` 适配到既有 seam。

## 待裁决差异（OPEN）

需求规格说明书 5.2.1 提到但 yaml REP-01 未建模的四项，按「yaml 是唯一语义来源」本切片不实现：

| 编号 | 差异 | 现状 |
| --- | --- | --- |
| OPEN-01 | 关键词同时匹配模型编码 | 仅匹配 `modelName`（yaml C01 `sourceField=model.modelName`） |
| OPEN-02 | 最近发布时间范围过滤 | 未实现（yaml 只有 C05/C06 创建时间范围） |
| OPEN-03 | 顶部汇总指标 | 未实现（yaml REP-01 无汇总定义） |
| OPEN-04 | XLSX/CSV 导出 | 未实现（MU `actOntoQueryExport` 只登记操作点元数据） |

## 残留风险

1. yaml FUNC-01 未规定「编辑元素后重置最近校验结论」，因此编辑后仍可能保留旧的 `通过` 结论并据此发布；
   已按 yaml 实现并在 `model-service.test.ts` 固化该行为，需求侧若要求重置需先改 yaml。
2. INV-06 的语义标识唯一性是「同一发布版本内跨元素类型」口径，比 INV-01（同类型内唯一）更严；
   跨类型同标识可保存、可校验通过，但会在 B-02 登记时失败并回滚整次发布（已有用例覆盖）。
3. DSH 运行时未装载验证（见上）。
4. `PERM-Q-06` 按 yaml/m5 登记，但 Q-06 本体图谱查询不在本切片实现范围。