# ontology-harness

本体驱动 Harness 的 DSH 插件 monorepo。当前交付 **阶段三 Slice 2：本体建模域（D1）端到端收口**
（在 Slice 1 最小纵切之上补齐 S01~S04 完整界面、UI 支撑读接口、REP-01 需求增补口径与 B-06 跨域端口）。

语义唯一来源是仓库根目录 `yaml/` 下的七模型（M1/M2/M3/M5/M6/M7/MU）。代码中的枚举、字段、状态机、
校验项、权限、报表口径、屏幕元素与界面操作点均逐条溯源到 yaml 编号；yaml 只在开发期作为规格读取，
**不作为运行期依赖解析**。需求规格说明书 §5.2.1 中 yaml 未建模的四项差异以 `supplementRef` / `openItemRef`
显式标注为增补口径（OPEN-01~04），不冒充 yaml 建模内容。

## 目录结构

```
packages/
  shared/contracts          跨包契约：枚举、默认字段、错误、行为台账、权限、报表口径与增补、
                            Client 界面/网关契约、B-06 跨域端口、DSH 最小类型契约、领域事件
  ontology/modeling         Host 服务插件：模型/规则/仓储/应用服务/读接口/资产导出/权限守卫/
                            工具/Client 网关/插件入口/smoke
  client/ui-ontology        Client 界面插件：MU 菜单与 S01~S04 完整屏幕规格、21 行动点控制器、纯 TS 渲染器
  bundle/ontology-harness   DSH 组合包：dsh.bundle + cordis.patch.yml，并承载 Host↔Client 真实链路集成与 UI 端到端演示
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
pnpm smoke            # 编译后运行 Host 端到端 smoke（19 步真实断言，失败返回非零退出码）
pnpm demo:ui          # 编译后运行 UI 端到端演示（21 行动点，产出 HTML/日志/JSON 报告/CSV+XLSX）
```

测试不需要先构建：各包 `vitest.config.ts` 与根 `vitest.config.ts` 均把工作区包名别名到 `src/index.ts`。
`smoke` 与 `demo:ui` 加载 `dist`，故必须先 build（脚本已内置 `pnpm -r build`）。

`demo:ui` 可指定产物目录，便于把证据落到工单产物区：

```bash
pnpm --filter @ontology-harness/ontology-harness-bundle demo:ui -- <输出目录>
```

## 本切片范围

| 能力 | yaml 行为 / 需求编号 | 落地位置 |
| --- | --- | --- |
| 新建/维护本体模型与六类元素定义 | FUNC-01 | `OntologyModelService` |
| 一致性校验并追加校验记录 | FUNC-02 → B-03 | `ValidationService` |
| 发布版本并登记语义注册表条目 | FUNC-03 → B-01 → B-02 | `OntologyApi.publishModel` |
| 归档模型并联动归档版本 | FUNC-04 → B-04 → B-05 | `OntologyApi.archiveModel` |
| 导入/导出本体定义 YAML | FUNC-05 | `OntologyYamlService` |
| 下线/归档发布版本 | FUNC-27 → B-05 → B-06 | `OntologyReleaseService` |
| 删除草稿模型（逻辑删除） | FUNC-28 | `OntologyModelService.deleteDraft` |
| 本体模型资产清单查询 | Q-01 / REP-01 | `OntologyQueryService` |
| 界面支撑读接口（列表/详情/版本列表） | UI 原型 S01~S03 | `OntologyReadService` |
| 资产清单 CSV/XLSX 导出 | OPEN-04 | `AssetExportService` |
| Agent 应用域绑定失效端口 | B-06（D4 边界） | `AgentAppBindingPort` + `EventOnlyAgentAppBindingPort` |
| S01~S04 完整屏幕规格与 21 行动点交互 | MU / UI 原型 S01~S04 | `packages/client/ui-ontology` |
| Host↔Client 真实链路集成与 UI 端到端演示 | 工单验收 | `packages/bundle/ontology-harness` |

D2 知识库、D3 技能、D4 Agent 应用内部实现、D5 插件管理扩展、真实 DSH 全量装载验收（Slice 8）、
账号/多租户/审批流、真实 LLM 与图数据库均不在本切片。B-06 只交付**端口契约 + 默认事件实现 + 可注入桩**，
不实现 Agent 应用本体。

## 回溯矩阵（语义 ↔ yaml/需求 ↔ 代码 ↔ 测试）

| 语义项 | yaml / 需求编号 | 契约 | 实现 | 测试 |
| --- | --- | --- | --- | --- |
| 元素类型/状态/校验结论等枚举 | m1 | `contracts/src/enums.ts` | `modeling/src/models/` | `contracts.test.ts`、`models.test.ts` |
| 默认字段与业务编码 | 工单架构约束 3 | `contracts/src/base-record.ts` | `modeling/src/repository/` | `repository.test.ts` |
| 行为台账与同步触发链 | m2（FUNC-01~05/27/28、Q-01、B-01~06） | `contracts/src/behaviors.ts` | `modeling/src/api/ontology-api.ts` | `contracts.test.ts`、`tools.test.ts` |
| REF-01~03 | m3 | `contracts/src/errors.ts` | `modeling/src/rules/ref-rules.ts` | `rules.test.ts`、`model-service.test.ts` |
| INV-01/16/17 | m3 | 同上 | `modeling/src/rules/ontology-invariants.ts` | `rules.test.ts`、`model-service.test.ts` |
| INV-02/03 | m3 | 同上 | `modeling/src/rules/validation-invariants.ts` | `validation-service.test.ts` |
| INV-04 / INV-05/06 | m3 | 同上 | `rules/release-invariants.ts`、`rules/semantic-invariants.ts` | `release-service.test.ts`、`rules.test.ts` |
| R-06 发布准入 | m3 | 同上 | `modeling/src/rules/r06-publish-admission.ts` | `rules.test.ts`、`release-service.test.ts` |
| 模型/版本/条目状态机 | m1 | `modeling/src/models/` 迁移表 | `OntologyModelService`、`OntologyReleaseService` | `models.test.ts`、`release-service.test.ts` |
| 角色与权限台账 | m5 | `contracts/src/permissions.ts` | `modeling/src/api/permission-guard.ts` | `permission-guard.test.ts` |
| REP-01 C01~C06、10 列、排序分页 | m7 | `contracts/src/report-rep01.ts` | `modeling/src/services/ontology-query-service.ts` | `query-service.test.ts` |
| OPEN-01 关键词含模型编码 | 需求 §5.2.1 | `REP01_SUPPLEMENT_KEYWORD` | `OntologyQueryService.queryAssetList` | `query-supplement.test.ts`、`ui-integration.test.ts` |
| OPEN-02 最近发布时间范围 | 需求 §5.2.1 | `REP01_SUPPLEMENT_PARAMETERS` | 同上（`MAX(release.releaseTime)`） | 同上 |
| OPEN-03 顶部汇总三指标 | 需求 §5.2.1 | `REP01_SUMMARY_METRICS` | 同上（过滤后全量） | 同上 |
| OPEN-04 CSV/XLSX 导出 | 需求 §5.2.1 | `REP01_EXPORT_FORMATS`、`REP01_COLUMN_LABELS` | `AssetExportService`、`services/export/` | `asset-export.test.ts`、`ui-integration.test.ts` |
| B-06 跨域绑定失效 | m2 B-06 | `contracts/src/agent-app-port.ts`、`events.ts` | `OntologyReleaseService.emitInvalidated`（`OntologyApi` 事务内） | `agent-app-port.test.ts`、`slice2-contracts.test.ts`、`smoke.test.ts` |
| Client 网关与视图契约 | UI 原型 S01~S04 | `contracts/src/client-gateway.ts` | `modeling/src/api/client-gateway.ts` | `client-gateway.test.ts` |
| MU 菜单/屏幕/元素/操作点 | mu | `contracts/src/client-ui-contracts.ts` | `client/src/screens/`、`menus.ts` | `ui-ontology.test.ts`、`ui-layout-contract.test.ts` |
| MU layout 逐字保真 | mu block scalar | — | `client/src/screens/layouts.ts` | `ui-yaml-fidelity.test.ts`（重读 yaml 逐字节比对） |
| 21 行动点交互与中文提示 | mu + UI 原型 | `client-gateway.ts` | `client/src/controllers/` | `controllers-model-release.test.ts`、`controllers-element-query.test.ts` |
| 离线 HTML 渲染 | mu layout | `client-ui-contracts.ts` | `client/src/render/html.ts` | `render-html.test.ts` |
| Host↔Client 全链路 + 端到端演示 | 工单验收 | 上述全部 | `bundle/src/ui-demo.ts` | `bundle/tests/ui-integration.test.ts`、`ui-demo.test.ts` |
| DSH 挂载补丁 | 工单架构约束 1 / C-01 | `contracts/src/dsh-contracts.ts` | `bundle/cordis.patch.yml`、`src/bundle.ts` | `bundle.test.ts` |

屏幕元素与操作点数量：S01 12 元素 / 9 行动点，S02 12 / 6，S03 8 / 4，S04 11 yaml 元素 + 3 增补元素 / 2，
合计 **21 个行动点**，`ui-demo` 逐个执行并断言全覆盖。

## 关键工程约定

- **一个行为只修改一个聚合**：跨聚合联动由 `OntologyApi` 在同一 `store.transaction` 内同步编排，任一步失败整体回滚；
  B-06 端口调用同样在事务内，端口抛错则整次状态迁移回滚。
- **默认字段**：`id / createdAt / updatedAt / createdBy / updatedBy / flag`（`flag=0` 有效，`flag=1` 逻辑删除）；
  业务编码（`MDL_ / DEF_ / VAL_ / REL_ / ENT_`）本地生成且唯一。
- **错误契约**：统一 `DomainError { code, message, details }`，`message` 为 yaml 中的中文 `violationMessage`；
  Client 控制器原样透传 Host 的 `code`/`message`，不改写文案。
- **Client 分层**：`client/ui-ontology` 只依赖 `@ontology-harness/contracts`，通过 `OntologyClientGateway` 接口访问 Host；
  真实 Host↔Client 装配放在组合包，避免 Client 反向依赖 Host。
- **持久化零原生依赖**：默认 JSON 文件仓储 `data/ontology-harness.json`（临时文件 + rename 原子写），
  另有内存仓储；两者实现同一 `Repository`/`OntologyStore` 接口，后续可替换 SQLite 而不改服务层。
- **导出零第三方依赖**：CSV 为 UTF-8 BOM + RFC4180 + CRLF；XLSX 为最小 OOXML（`inlineStr`）+ 纯 TS ZIP
  （`node:zlib.deflateRawSync` + CRC32），不引入 exceljs/jszip 等依赖。
- **分隔符约定**（yaml 未显式规定，按最小实现约定并在此登记）：
  链接类型 `relatedDefKey` 用 `->` 分隔源/目标对象标识；其余元素 `relatedDefKey` 用 `,` 分隔被引用标识。
- **校验项固定 6 项**：元素结构完整性、INV-01、INV-16、INV-17、接口实现一致性、操作类型写回目标与函数引用有效。
- **YAML 编解码**：`ontology-yaml-codec.ts` 是纯 TS 的受限 YAML 子集实现（块状映射/序列/标量），
  不支持流式集合、块标量、锚点、别名、标签、多文档与行尾注释，遇到即报中文错误；不引入第三方 yaml 依赖。
  MU 的 layout 块标量因此在 `client/src/screens/layouts.ts` 中逐字保真保存，并由测试重读 yaml 比对。

## DSH 接入

- Host 插件 `packages/ontology/modeling`：`dsh.plugin` 声明 `entry=./dist/plugin.js`、`provides=["ontology"]` 与 7 个 `ontology_*` 工具。
  `apply(ctx)` 通过 `ctx.provide('ontology', api)` 贡献应用服务，通过 `ctx.tools.register(tool)` 注册工具，
  领域事件经 `ctx.emit(eventName, payload)` 转发（无 `ctx.emit` 时退化为内存事件汇，仍可观测）。
- Client 插件 `packages/client/ui-ontology`：`dsh.client` 声明 `entry=./dist/client.js`、菜单与 4 个屏幕；
  `apply(ctx)` 贡献 `ontology-ui` 清单。本切片交付完整屏幕规格（元素/表格列/对话框/分页/汇总）、21 行动点控制器
  与纯 TS 离线 HTML 渲染器；界面通过 `OntologyClientGateway` 访问 Host，本仓库内由
  `createOntologyClientGateway(api, actor)` 提供进程内真实实现。
- 组合包 `packages/bundle/ontology-harness`：`dsh.bundle` + `cordis.patch.yml` 只新增两个插件挂载项，不改动 DSH 核心配置（C-01）。
  补丁为 DSH 操作数组语法（`- insert:` + `{id, name, config?}`），行内不写 `runtime/entry`。

**DSH 运行时可用性未验证**：仓库未引入 `@deepseek-ai/dsh` 运行期依赖（仅保留 optional peerDependency 声明），
插件只依赖 `packages/shared/contracts/src/dsh-contracts.ts` 中的最小结构化契约，
因此**未在真实 DSH 运行时中装载验证**（真实全量装载属 Slice 8）；接入时需由宿主把
`provide / tools.register / emit` 与 Client 网关适配到既有 seam。UI 端到端演示验证的是
「Client 控制器 → 进程内真实 Host 服务 → 仓储」的完整业务链路，不等同于真实 DSH 前端渲染验收。

## Slice 1 差异闭环（OPEN-01~04）

Slice 1 遗留的四项需求 §5.2.1 与 yaml REP-01 差异，本切片按「yaml 建模口径保持不变 + 增补口径显式溯源」全部实现：

| 编号 | 差异 | 本切片实现 | 溯源标记 |
| --- | --- | --- | --- |
| OPEN-01 | 关键词同时匹配模型编码 | `modelKeyword` 对 `modelName`/`modelCode` 任一 `includes` 命中；yaml C01 原样保留 | `REP01_SUPPLEMENT_KEYWORD`（C01-S，ANY） |
| OPEN-02 | 最近发布时间范围过滤 | `releasedFrom`/`releasedTo` 按模型下 `MAX(release.releaseTime)` 过滤，无发布版本的模型被排除 | `REP01_SUPPLEMENT_PARAMETERS`（C07/C08） |
| OPEN-03 | 顶部汇总指标 | 模型总数 / 已发布模型数 / 最近校验不通过模型数，基于**过滤后全量**结果集，与分页无关 | `REP01_SUMMARY_METRICS`，`summary.scope=FILTERED_ALL` |
| OPEN-04 | XLSX/CSV 导出 | `AssetExportService` 导出过滤后全量（忽略分页），列序与中文表头取自契约；CSV 带 BOM，XLSX 为合法 ZIP/OOXML | `REP01_EXPORT_FORMATS`、`REP01_EXPORT_OPEN_ITEM_REF` |

## 残留风险

1. yaml FUNC-01 未规定「编辑元素后重置最近校验结论」，因此编辑后仍可能保留旧的 `通过` 结论并据此发布；
   已按 yaml 实现并在 `model-service.test.ts` 固化该行为，需求侧若要求重置需先改 yaml。
   （FUNC-05 导入按 yaml 后置条件重置为 `未校验`。）
2. INV-06 的语义标识唯一性是「同一发布版本内跨元素类型」口径，比 INV-01（同类型内唯一）更严；
   跨类型同标识可保存、可校验通过，但会在 B-02 登记时失败并回滚整次发布（已有用例覆盖）。
3. `saveElements` 对相同 `(elementType, elementKey)` 的行按合并处理，故 INV-01 无法通过界面重复行触发；
   保存期拒绝路径由 INV-16/INV-17 覆盖，INV-01 由规则层单测覆盖。
4. DSH 运行时未装载验证（见上）；离线 HTML 渲染器为纯 TS 字符串渲染，不含浏览器事件绑定与真实前端框架。
5. `PERM-Q-06` 按 yaml/m5 登记，但 Q-06 本体图谱查询不在本切片实现范围。