# @ontology-harness/ontology-modeling

本体建模域 **Host 服务插件包**（D1 最小纵切）。实现 Palantir Ontology 口径的本体建模、校验、发布、
语义注册表登记、下线/归档与资产清单查询，并向 DSH 宿主贡献应用服务与 `ontology_*` 工具。

## 分层

| 目录 | 职责 |
| --- | --- |
| `src/models/` | 四个聚合记录与子实体、状态机迁移表、端点/引用键解析 |
| `src/rules/` | REF-01~03、INV-01~06/16/17、R-06 准入规则，返回 yaml 中文 `violationMessage` |
| `src/repository/` | `Repository`/`OntologyStore` 接口、内存仓储、JSON 文件仓储（原子写）、快照式事务 |
| `src/services/` | 单聚合应用服务：模型、校验、发布、YAML 导入导出、查询、Schema 编译、受限 YAML 编解码 |
| `src/api/` | 权限守卫、跨聚合编排 `OntologyApi`、7 个 `ontology_*` 工具 |
| `src/plugin.ts` | Host 插件入口（`ctx.provide` / `ctx.tools.register` / `ctx.emit`） |
| `src/smoke.ts` | 端到端 smoke（11 步真实断言，失败返回非零退出码） |

## 聚合与行为映射

| 聚合 | 行为 | 说明 |
| --- | --- | --- |
| AGG-ONTOLOGY-MODEL | FUNC-01/02/03/04/05/28 | 模型属性与 `OntologyElementDefinition` 子实体同属一个聚合 |
| AGG-ONTOLOGY-VALIDATION | B-03 | 校验记录只增不改（append-only） |
| AGG-ONTOLOGY-RELEASE | B-01、B-04、FUNC-27 | 版本快照不可变 |
| AGG-SEMANTIC-ENTRY | B-02、B-05 | 语义注册表条目登记与失效 |
| AGG-AGENT-APP（D4） | B-06 | 只发出 `ONTOLOGY_RELEASE_INVALIDATED` 事件契约，不持久化 |

跨聚合联动由 `OntologyApi` 在**同一事务**内同步编排，任一步失败整体回滚：

- FUNC-02 → B-03
- FUNC-03 → B-01 → B-02
- FUNC-04 → B-04 → B-05（→ B-06 事件）
- FUNC-27 → B-05（→ B-06 事件）

权限守卫在事务外执行，`requiredPermissions` 逐条取自 yaml/m2，角色映射取自 yaml/m5；
系统行为 B-01~B-06 的 `requiredPermissions` 为空，不受角色限制。

## 状态机（严格按 M1）

- 模型：草稿 → 已发布 → 已归档；草稿 → 已归档；已发布 → 已发布（再次发布）。已归档只读。
- 发布版本：可用 → 已停用 → 已归档；可用 → 已归档。
- 语义条目：有效 → 失效。
- 删除（FUNC-28）：仅草稿且从未发布，逻辑删除模型、元素与校验记录（`flag=1`）。

## 校验项（FUNC-02 固定 6 项）

1. 元素结构完整性（含 ONE_OR_MORE 基数与必填/枚举）
2. 元素标识唯一性（INV-01，同类型内）
3. 链接类型端点有效性（INV-16）
4. 引用定义有效性（INV-17）
5. 接口实现一致性
6. 操作类型写回目标与函数引用有效

`passedCheckItems == totalCheckItems` 才判 `通过`（INV-03），校验结论回填模型 `latestValidationResult`。
R-06 发布准入要求：模型状态 ∈ {草稿, 已发布} 且最近校验结论 = 通过。

## 持久化

零原生依赖。默认 `createJsonFileStore('data/ontology-harness.json')`：事务成功后临时文件 + rename 原子写盘，
启动时自动加载；`createMemoryStore()` 供测试使用。两者实现同一接口，后续可替换 SQLite 而不改服务层。
事务通过 `structuredClone` 快照实现，失败时四个集合整体还原。

## 工具清单（`dsh.plugin.tools`）

| 工具 | 行为 |
| --- | --- |
| `ontology_model_save` | FUNC-01（无 `modelCode` 新建，有则维护属性） |
| `ontology_element_save` | FUNC-01（元素定义，`mode=merge|replace`） |
| `ontology_model_validate` | FUNC-02 → B-03 |
| `ontology_model_publish` | FUNC-03 → B-01 → B-02 |
| `ontology_release_transition` | FUNC-27 → B-05 → B-06 |
| `ontology_model_archive` | FUNC-04 → B-04 → B-05 → B-06 |
| `ontology_asset_query` | Q-01 / REP-01 |

工具参数在入口做类型/枚举校验，错误统一为 `DomainError`，`message` 为中文提示。

## 约定与残留风险

- 分隔符：链接类型 `relatedDefKey` 用 `->`，其余元素用 `,`（yaml 未显式规定，按最小实现约定）。
- INV-17 保存期只校验 `parentDefKey`（严格按 yaml 表达式）；`relatedDefKey` 的写回目标与函数引用完整性由校验项 6 覆盖。
- yaml FUNC-01 未规定编辑元素后重置最近校验结论，故编辑后可能保留旧的 `通过`；FUNC-05 导入则按 yaml 后置条件重置为 `未校验`。
- INV-06 是「同一发布版本内跨元素类型」唯一，跨类型同标识可保存、可校验通过，但会在 B-02 失败并回滚整次发布。
- REP-01 只实现 yaml 建模的 C01~C06；需求文档另有四项未建模差异，见根 README OPEN-01~04。
- DSH 运行时未引入（仅 optional peerDependency 声明），插件只依赖本地最小契约，**未在真实 DSH 运行时中装载验证**。

## 命令

```bash
pnpm --filter @ontology-harness/ontology-modeling test
pnpm --filter @ontology-harness/ontology-modeling build
pnpm --filter @ontology-harness/ontology-modeling smoke   # 需先 build，入口 scripts/smoke.mjs 加载 dist
```
