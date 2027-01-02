# ontology-harness

本体驱动 Harness 的 DSH 插件 monorepo。当前交付 **阶段三 Slice 7：插件扩展域（D5）与功能块组合包装配**
（Host 插件 `@ontology-harness/plugin-extension` 提供 `pluginExtension` 服务与 8 个 `plugin_*` 工具，
覆盖 FUNC-23 浏览/刷新清单、FUNC-24 安装/卸载组合包、FUNC-25 启停插件项并触发 B-08 能力生效/撤销、
FUNC-26 查看兼容性与配置、Q-05 / REP-05 14 列查询与 XLSX/CSV 导出；Client 插件 `@ontology-harness/ui-plugin`
交付 S18~S19 两屏与 8 个行动点；DSH 组合包 `@ontology-harness/plugin-extension-bundle` 通过 `dsh.bundle` +
`cordis.patch.yml` 纳入统一 profile / 组合根装配；核对本体建模/知识库/技能管理三个既有功能块声明，
D4 Agent 应用功能块缺失登记 `D5-OPEN-05`）。

本仓库同时保留 **阶段三 Slice D1-E：本体演化治理与运行时制品**
（元素演化标记 deprecated / supersededBy / aliases[] / changeSummary / effectiveRelease 与 EVO-01~03 校验、
只从「已发布 + 可用」冻结快照确定性编译的 O-R-R-A 运行时制品与查询/导出、版本差异四类变更、
跨域变更影响分析与重建/重新发布建议、S01~S03 之后的 5 个增补区与 5 个增补行动点、
5 个增补 `ontology_*` 工具供 D2/D4 消费），**类型层冻结、实例层自由生长**的口径不变；
以及 **阶段三 Slice 7.5 / Eval（工单 10011）** 能力问题评测与运行时调用链可观测增补：
30 条能力问题覆盖八类场景、进程内装配真实 Host 服务与既有确定性 provider 的自动化评测运行器、
调用链证据字段与可配置中文拒答策略（SUPP-EVAL-01~05）；D4 / D5 未实现能力登记为 `FAIL_GAP`
并归属工单 10006 / 10007，**绝不伪造 PASS**。

已交付并在本仓库内保留：**Slice 5 技能管理域（D3）**
（技能来源登记/维护/启停、导入与版本追加、调用策略、启用/停用与 B-06 联动端口、R-02 下架校验、
删除已下架技能、Q-03 / REP-03 查询与双格式导出、S11~S13 完整界面与 13 行动点，
并经**唯一自定义 SkillProvider** `ontology-harness-skills` 向 DSH `ctx.skills` 供料，不新建第二套技能运行时）、
**Slice 3 + Slice 4 知识库域（D2）**
（知识库/数据源/文档维护、四种接入方式、多模态异步解析任务与文档状态机、分块与向量索引、
普通 RAG 检索、Q-02 / REP-02 查询与导出；Slice 4 追加 D1 发布版本 Schema 驱动的 B-09/B-10 ABox
对象与链接实例、图谱投影与增强检索、FUNC-29/FUNC-10 作废与 B-12/B-11 清理失效、
Q-06 / REP-06 图谱查询与双表导出、S05~S10 完整界面）与 **Slice 2 本体建模域（D1）**。
各域（D1 / D1-E / D2 / D3 / D5）各自独立成包（C-03），互不 import 内部实现；D1-E 的跨域影响取数只经 contracts 端口 + 组合根注入。
**Slice P：可运行平台基座**（锁定 DSH 运行时 + `ontology-harness` profile + 一键安装/启动/停止/冒烟）
把插件组合成可浏览器访问的平台实例；Slice P 不新增业务功能，Slice 3~8 的域能力与回归都以本基座为统一启动入口。

语义唯一来源是仓库根目录 `yaml/` 下的七模型（M1/M2/M3/M5/M6/M7/MU）。代码中的枚举、字段、状态机、
校验项、权限、报表口径、屏幕元素与界面操作点均逐条溯源到 yaml 编号；yaml 只在开发期作为规格读取，
**不作为运行期依赖解析**。需求规格说明书中 yaml 未建模的差异以 `supplementRef` / `openItemRef`
显式标注为增补口径（D1：OPEN-01~04；D2：§5.2.2 关键词/文件大小范围/分组汇总/导出/分页与空值位置，
§5.2.6 链接类型与状态过滤/关键词 OR 双字段/顶部汇总/XLSX 双表与 CSV 单表；
D3：§5.2.3 关键词 OR 双字段/C05 是否被有效绑定/C06 绑定应用/第 11 列绑定应用/顶部三汇总/导出与分页；
D5：§5.2.5 / REP-05 顶部三汇总指标/导出与分页增补，以及 D5-OPEN-01~05、D5-SUP-01~02；
D1-E：SUPP-D1-EVO-01~04 运行时制品/演化标记/差异与影响/增补工具面），
不冒充 yaml 建模内容。**yaml 七模型与 V9 文档编号一律不改**，增补口径只登记在 contracts 台账与 README。

## 目录结构

```
packages/
  shared/contracts          跨包契约：枚举、默认字段、错误、行为台账、权限、报表口径与增补、
                            Client 界面/网关契约、B-06 跨域端口、抽取 Schema/模型查询/绑定查询端口、
                            DSH 最小类型契约、领域事件、演化治理与运行时制品契约（SUPP-D1-EVO-01~04）
  ontology/modeling         D1 Host 服务插件：模型/规则/仓储/应用服务/读接口/资产导出/权限守卫/
                            工具/Client 网关/插件入口/smoke；D1-E 追加演化标记服务、EVO-01~03 规则、
                            运行时制品编译与查询导出、版本差异、影响分析、5 个增补工具与增补网关
  client/ui-ontology        D1 Client 界面插件：MU 菜单与 S01~S04 完整屏幕规格、21 行动点控制器、纯 TS 渲染器；
                            D1-E 追加 5 个增补区（挂 S01~S03）、演化控制器与增补区渲染器
  client/client-kit         可复用一级导航贡献器：官方 slots/layout/locale/remoteAccess seam 接线、
                            hash 深链、规格驱动 React 渲染、面板状态存储与浏览器/测试双入口
  bundle/ontology-harness   D1 DSH 组合包：dsh.bundle + cordis.patch.yml，并承载 Host↔Client 真实链路集成与 UI 端到端演示
                            （D1-E 演示链路覆盖 5 个增补行动点，并把运行时制品 JSON 导出落盘）
  knowledge/knowledge-base  D2 Host 服务插件：知识库/数据源/文档/分块/解析任务/ABox 实例/抽取与作废任务模型与状态机、
                            规则、仓储、应用服务、分块与索引、检索、REP-02/REP-06 查询与导出、
                            抽取/失效/图投影服务、外部适配器契约与本地实现、
                            凭据加解密与脱敏、权限守卫、16 个 kb_* 工具、Client 网关、插件入口、
                            D1-E 只读影响查询适配器（供 D1 影响分析取数，不反向依赖 D1）
  client/ui-knowledge       D2 Client 界面插件：MU menu-kb 与 S05~S10 完整屏幕规格、19 行动点控制器、纯 TS 渲染器
  bundle/knowledge-base     D2 DSH 组合包：dsh.bundle + cordis.patch.yml，并承载 Host↔Client 真实链路集成与知识库端到端演示
                            （另依赖 D1 包，仅用于组合根装配抽取 Schema 与影响查询端口，不挂载为插件）
  skill/management          D3 Host 服务插件：技能来源/技能/技能版本模型与状态机、REF-10 与 INV-11/12、
                            R-02 下架校验、DSH 技能文件格式与正文规范化、仓储、应用服务、
                            REP-03 查询与导出、ctx.skills 供料 provider 与目录失效信号、
                            B-06 绑定端口、权限守卫、9 个 skill_* 工具、Client 网关、插件入口
  client/ui-skill           D3 Client 界面插件：MU menu-skill 与 S11~S13 完整屏幕规格、13 行动点控制器、纯 TS 渲染器
  bundle/skill-management   D3 DSH 组合包：dsh.bundle + cordis.patch.yml，并承载 Host↔Client 真实链路集成与技能管理端到端演示
                            （含按 rc.2 口径实现的 ctx.skills 宿主替身，仅用于契约级验证）
  plugin/extension          D5 Host 服务插件：插件/组合包/启用配置模型与状态机、投影刷新、安装/卸载/启停服务、
                            能力收敛校验、B-08 事件、REP-05 查询与导出、8 个 plugin_* 工具、Client 网关、插件入口
  client/ui-plugin          D5 Client 界面插件：MU menu-plugin 与 S18~S19 完整屏幕规格、8 行动点控制器、纯 TS 渲染器
  bundle/plugin-extension   D5 DSH 组合包：dsh.bundle + cordis.patch.yml，并承载功能块组合包声明核对、
                            统一 profile 装配台账核对与端到端演示桩
  testing/evals             Slice 7.5 能力问题评测包：30 条用例/八类场景、进程内装配真实 Host 服务与确定性 provider、
                            调用链证据核对、可配置拒答策略回归、JSON/Markdown 报告与缺口清单（SUPP-EVAL-01~05）
platform/                   平台装配层：运行时版本锁定、profile 安装、启动/停止/冒烟脚本与其单元测试
yaml/                       七模型 YAML（语义来源，只读）
```

D1 / D2 / D3 / D5 之间不互相 import 内部实现，只共用 `shared/contracts`（C-03）。

运行期还会生成两个**不入库**目录：`platform/.runtime/`（npm 模式隔离安装的 DSH）与
`.dsh-home/`（项目自包含 DSH home：profile、日志、运行状态、冒烟报告）。

## 环境与命令

构建与测试需要 Node.js `^22.19.0 || >=24.0.0`（仓库根 `engines` 基线）、pnpm ≥ 10
（构建/测试验证环境：Node v22.23.5 / pnpm 11.25.0）。
**运行 DSH 平台另需 Node `^24.22.3 || >=26.13.1`**：这是 `@deepseek-ai/dsh@0.4.0-rc.2` 的 `engines.node`，
由 `platform/lib/env.mjs` 在 `platform:install/start/stop/smoke` 入口强制断言，
Node 22/23/25 与低于 24.22.3 的 24.x 会直接报错退出（升级办法见 `platform/README.md` 故障排查）。

```bash
pnpm install          # 安装工作区依赖
pnpm build            # tsc -b 逐包编译 + 生成四个 Client 浏览器产物 lib/client.js（ui-ontology / ui-knowledge / ui-skill / ui-plugin）
pnpm typecheck        # 类型检查（只做 tsc -b）
pnpm test             # 各包 vitest run + 平台装配层 vitest run
pnpm test:platform    # 只跑 platform/tests（不触网、不依赖真实 DSH）
pnpm test:coverage    # 根聚合覆盖率（行/分支/函数/语句阈值 80%，含 platform）
pnpm smoke            # 编译后运行 D1 Host 端到端 smoke（19 步真实断言，失败返回非零退出码）
pnpm demo:ui          # 编译后运行 D1 UI 端到端演示（21 行动点 + 5 增补行动点，产出 HTML/日志/JSON 报告/CSV+XLSX/运行时制品 JSON）
pnpm demo:kb          # 编译后运行 D2 知识库端到端演示（19 行动点、两套插件配置，产出两份 HTML/日志/JSON 报告/REP-02+REP-06 导出）
pnpm demo:skill       # 编译后运行 D3 技能管理端到端演示（13 行动点、两套端口组合，产出两份 HTML/日志/JSON 报告/REP-03 导出）
pnpm demo:plugin      # 编译后运行 D5 插件扩展端到端演示（8 行动点、功能块声明核对，产出 HTML/日志/JSON 报告/REP-05 导出）
pnpm eval:capability  # 编译后运行 30 条能力问题评测，产出 eval-report.json / eval-report.md / eval-gaps.md 到 artifacts/output/evidence/
pnpm platform:install # 安装锁定版 DSH 运行时并组装 ontology-harness profile
pnpm platform:start   # 后台启动 Web 平台，打印可访问地址（含 token）
pnpm platform:stop    # 停止平台并有界等待端口释放
pnpm platform:smoke   # 对运行中的平台做 8 项装载断言，产出脱敏报告
pnpm platform:nav -- --evidence <真机快照 JSON>   # 一级导航生命周期断言（安装→出现→选中→直达→停用→撤收→再启用）
```

测试不需要先构建：各包 `vitest.config.ts` 与根 `vitest.config.ts` 均把工作区包名别名到 `src/index.ts`。
`platform/tests` 全部走依赖注入，不触网、不依赖真实 DSH 安装。
`smoke`、`demo:ui`、`demo:kb`、`demo:skill` 与 `demo:plugin` 加载 `dist`，故必须先 build（脚本已内置 `pnpm -r build`）；
`platform:start` 同样加载 `dist` 与 `lib/client.js`，故必须先 `pnpm build`。
`pnpm eval:capability`（等价于 `node packages/testing/evals/scripts/eval.mjs`）直接执行构建产物 `lib/types`，
同样必须先 `pnpm build`，脚本不重跑构建；传参用 `node packages/testing/evals/scripts/eval.mjs --out <目录> --case <编号>`，
详见 [`packages/testing/evals/README.md`](packages/testing/evals/README.md)。

`demo:ui` / `demo:kb` / `demo:skill` 可指定产物目录，便于把证据落到工单产物区：

```bash
pnpm --filter @ontology-harness/ontology-harness-bundle demo:ui <输出目录>
pnpm --filter @ontology-harness/knowledge-base-bundle demo:kb <输出目录>
pnpm --filter @ontology-harness/skill-management-bundle demo:skill <输出目录>
pnpm --filter @ontology-harness/plugin-extension-bundle demo:plugin <输出目录>
```

## 平台启动（Slice 3~8 统一基线）

```bash
pnpm install && pnpm build     # 先产出 dist 与 Client 浏览器产物 lib/client.js
pnpm platform:install          # 装 DSH 运行时 + 建 profile + link 十四个包（D1+D2+D3+D5）+ 装 logger exporter + 落盘组合树
pnpm platform:start            # 打印 dsh web: http://127.0.0.1:3080/?token=...
pnpm platform:smoke            # 8 项装载断言，全部 PASS 才算平台可用
pnpm platform:stop
```

- 运行时锁定 `@deepseek-ai/dsh@0.4.0-rc.2`（npm `latest`，上游 tag `dsh-v0.4.0-rc.2` /
  commit `29eacede0b60be1d4943f53ab40854d55a207ffd`，见 `platform/runtime-version.json`）；
  **不修改、不复制 DSH 源码**，本仓库只保留装配层与插件。
- 三种模式：`DSH_BIN`（已装好的可执行文件）> `DSH_SOURCE_DIR`（本地只读源码，用 tsx 跑上游 CLI）>
  默认 npm 隔离安装到 `platform/.runtime/`。
- 端口用 `DSH_PORT` 指定（默认 3080）；端口被占用时 `platform:start` 直接失败，**不静默换端口**。
- token 只打印到控制台，不写入运行状态文件；冒烟报告落盘前统一脱敏。
- `web` 模板不带 cordis logger exporter，`ctx.logger.info` 会被静默丢弃；平台用官方 `--patch` 叠加
  `platform/cordis.observability.yml`（上游 console exporter `@1.3.0`）补齐日志出口，Host 工具注册回执才可断言。
  阈值 `levels.default=2` 对应 0.4.0-rc.2 附带 cordis `~4.3.0` 的 INFO（旧版 `4.0.5-alpha.2` 的 INFO 是 1，
  沿用旧值会滤掉全部 info 回执）。该覆盖层只属平台基座，不进业务组合包。
- 完整环境变量、装载机制、8 项断言口径与故障排查表见 [`platform/README.md`](platform/README.md)。

## 本切片范围（Slice 7.5 / Eval：能力问题评测与调用链可观测，SUPP-EVAL-01~05）

| 能力 | 需求 / 增补编号 | 落地位置 |
| --- | --- | --- |
| 30 条能力问题评测集，覆盖八类场景（正常业务路径、语义歧义/别名、本体版本差异、知识缺失/拒答、越权动作、规则冲突、图存储降级、长链路跨域） | SUPP-EVAL-03 / 04 | `packages/testing/evals/src/cases.ts`、`src/fixtures.ts` |
| 逐条含问题、期望对象/口径/动作或拒答、禁止项、预期证据字段、来源、期望状态与缺口归属 | SUPP-EVAL-03 | `EvalCase`（`cases.ts`） |
| 自动化评测运行器：进程内装配真实 Host 服务（OntologyApi / KnowledgeApi / SkillApi）与仓库既有确定性 provider，逐条 PASS/FAIL/FAIL_GAP | SUPP-EVAL-03 / 04 | `src/harness.ts`、`src/runner.ts` |
| JSON + Markdown 报告与缺口清单落到 `artifacts/output/evidence/`；逐条含状态、实际输出/动作、调用链摘要、失败原因、证据路径；总体含正确率、拒答正确率、越权拦截率、调用链追溯率 | SUPP-EVAL-03 | `src/runner.ts`、`src/cli.ts`、`scripts/eval.mjs` |
| 运行时调用链可观测：appVersionId、ontologyReleaseId/编译摘要、对象类型/规则/动作、KB 来源文档/分块、技能/工具、降级与拒答原因；D2 检索/ABox 保留溯源字段 | SUPP-EVAL-02 | `contracts/src/runtime-trace.ts`、三域工具适配层、`KnowledgeSearchService` |
| 拒答/越权策略可配置并测试：无依据/绑定失效/越权动作返回明确中文原因并记录（「宁可不答，绝不错答」） | SUPP-EVAL-01 | `contracts/src/answer-policy.ts`、`packages/testing/evals/tests/harness-options.test.ts` |
| 评测发现的工具层缺口按最小改动补齐：`ontology_element_save` 透传 `evolution` | SUPP-EVAL-05 | `ontology/modeling/src/api/tools.ts`、`evolution-tools.ts`、`tests/tool-element-evolution.test.ts` |

按用例期望当前实现应为 **27 PASS / 0 FAIL / 3 FAIL_GAP**（以自测步实跑报告为准）：
CQ-20（越权动作，D4 会话未授权操作）与 CQ-29（D4 会话端到端 `appVersionId`）归属工单 **10006**，
CQ-30（D5 组合包停用/卸载自动撤销）归属工单 **10007**；三条用例以可执行探针检查行为台账与工具装配，
缺口未闭合前不降低断言、不跳过、不伪造 PASS。评测在进程内装配真实 Host 服务与仓库既有确定性 provider，
替身与未使用真实依赖（外部 LLM、真实图库、真机 DSH 运行时、D4/D5 主体）逐条登记；报告不写入评测生成时间戳，
但业务编码由既有生成器按进程时钟生成并原样记录，逐字节比对需排除业务编码。运行方式、指标口径、字段台账、
缺口清单与「如何新增能力问题」见 [`packages/testing/evals/README.md`](packages/testing/evals/README.md)。

## 本切片范围（Slice D1-E：本体演化治理与运行时制品）

| 能力 | 需求 / 增补编号 | 落地位置 |
| --- | --- | --- |
| 元素演化标记维护（deprecated / supersededBy / aliases[] / changeSummary / effectiveRelease） | SUPP-D1-EVO-02 | `OntologyEvolutionService.saveEvolution` + `normalizeEvolution` |
| 省略 evolution 保留既有标记、空对象清除标记；整表保存不抹标记 | SUPP-D1-EVO-02 | `OntologyEvolutionService`、`OntologyModelService.saveElements` |
| EVO-01 替代元素必须同模型同类型且非自身 | SUPP-D1-EVO-02 | `rules/evolution-invariants.ts` `checkEvo01` |
| EVO-02 替代关系不得成环（自环由 EVO-01 拒绝） | SUPP-D1-EVO-02 | `checkEvo02`（`details.cycle` 给出闭环路径） |
| EVO-03 别名不得与自身标识、其他元素标识或其他别名重复 | SUPP-D1-EVO-02 | `checkEvo03` |
| 运行时制品只从「已发布 + 可用」冻结快照确定性编译 | SUPP-D1-EVO-01 | `services/ontology-artifact-compiler.ts` `compileRuntimeArtifact` |
| O-R-R-A 全要素 + 抽取 Schema + 操作/工具规格 + 权限映射 + 结构版本/内容摘要/血缘 | SUPP-D1-EVO-01 | `RuntimeArtifact*` 契约 + `ONTOLOGY_RUNTIME_RULES` |
| 制品查询与规范化 JSON 导出（重复导出字节一致、出口校验摘要） | SUPP-D1-EVO-01 / 04 | `OntologyArtifactService`、`assertArtifactDigest` |
| 版本差异四类变更（新增/修改/废弃/重命名）与差异摘要 | SUPP-D1-EVO-03 | `services/ontology-diff-service.ts` |
| 重命名判定：被移除元素由别名或 supersededBy 承接，且只承接一次 | SUPP-D1-EVO-03 | `diffElementDefinitions` |
| 变更影响分析（知识库 / 非目标版本实例 / Agent 应用绑定）与重建、重新发布建议 | SUPP-D1-EVO-03 | `services/ontology-impact-service.ts` |
| 知识库域只读影响取数（有效实例计数、按发布版本分组、未标注归固定标识） | SUPP-D1-EVO-03 | `knowledge-base/src/services/ontology-impact-query-adapter.ts` |
| 跨域端口未装配时显式标注不可用，不伪造计数 | SUPP-D1-EVO-03 | `EmptyKnowledgeOntologyImpactQueryPort`、`EmptyAgentAppOntologyBindingQueryPort` |
| D2/D4 消费入口：5 个增补 `ontology_*` 工具（缺省不注册） | SUPP-D1-EVO-04 | `api/evolution-tools.ts` + `plugin.ts` `evolutionTools` |
| S01~S03 之后 5 个增补区与 5 个增补行动点（宿主 21 行动点与 layout 不改） | SUPP-D1-EVO-01~04 | `client/ui-ontology/src/screens/evolution-supplement.ts`、`controllers/evolution.ts`、`render/supplement-html.ts` |
| 组合根装配与端到端演示（制品导出落盘、增补行动点单独计数） | 工单验收 | `bundle/ontology-harness/cordis.patch.yml`、`src/ui-demo.ts`、`bundle/knowledge-base/tests/ontology-impact-integration.test.ts` |

### 类型层冻结、实例层自由生长

- 制品与差异**只读发布版本的冻结快照**（`versionSnapshot`）：草稿改动不影响已发布制品与差异结论；
  发布状态（可用/已停用/已归档）不进内容摘要，故下线不改变历史制品字节。
- 制品**只能从「可用」版本编译**：草稿模型、已停用、已归档版本一律 `ARTIFACT_RELEASE_UNAVAILABLE`，
  跨模型版本 `PRECONDITION_FAILED`；差异与影响分析允许比对已停用/已归档版本（历史分析口径）。
- 实例层（D2 ABox）不被类型层演化阻断：影响分析只给建议与理由，**不自动迁移、不自动重新发布**。

### 本切片非目标

不做纠错记忆与新鲜度看板（工单 10012）；不做自动大规模数据迁移；不改 yaml 七模型与 V9 文档编号；
不实现 D4 Agent 应用域（只交付绑定查询端口契约 + 空实现）；不复制 jonex / DSH 代码，不改 DSH 核心。

## Slice UI-G：一级导航贡献（本体建模 / 知识库）

在真实 DSH Web 平台左侧主导航（新会话 / 插件 / 自动化任务 / 工作区）中，把 **本体建模**（S01~S04）与
**知识库**（S05~S10）作为与「插件」「自动化任务」同级的一级入口贡献进去。
**只走 DSH 0.4.0-rc.2 官方插件安装/启用 + 菜单/界面贡献机制**：装上并启用即自动出现，
停用或卸载即自动撤收（含路由与选中态回落）。不改 DSH 核心、不复制 DSH 源码、
不在外部脚本里硬编码侧边栏或操作 DOM。

### 官方 seam 对位

| DSH rc.2 seam | 本仓库对位 | 说明 |
| --- | --- | --- |
| `ctx.slots.inject('sidebar.panellist', …)` + `ctx.slots.register({name:'sidebar.panellist', id, order, locale, label}, Icon)` | `mountPanel` 内注册导航行 | 一级入口的唯一官方通道。行 DOM、排序、选中态（`aria-current`）全部由壳层拥有 |
| `ctx.slots.register({name:'main', key, locale}, Page)` | 整页贡献 | `key` 必须与 panellist 行的 `id` **同一个值**，壳层据此把导航行与整页配对 |
| `ctx.layout.selectPanel(id)` / `selectPanel(null)` | hash 深链与二级屏切换 | 面板未注册时上游会抛错，故注册在 `remoteAccess.whenAccess` 内、依赖就绪后才接线 |
| `ctx.locale.register(ns, dictionaries)` + `bind(ns)` | 中文标签与提示 | 导航标签走 `label: () => t(key)`，不写死字符串 |
| `ctx.remote.$mount(contribution)` + `ctx.remote.<ns>.<method>()` | Host `ontology` / `knowledgeBase` 服务 | Typert Remote 主通道，返回 `RemoteResult`，按 `result.ok` 分支而非 try/catch |
| `ctx.effect(() => disposer, label)` | 撤收链 | 作用域销毁即注销；`retainMainPanels` 在面板消失时把 `activePanelId` 复位为 null |

上游**没有**导航分组 API、没有 per-registration `visible`、没有面板级 RBAC、没有官方 UI URL 路由。
因此：菜单分组用二级子导航表达；权限不足由行动点守卫给出中文提示（`缺少执行「…」所需的权限`），
不靠隐藏入口；深链用 hash（`#/ontology/<screenId>`）自管，刷新与直达走同一套选中逻辑。

### order 分配

| 入口 | id | order | 归属包 |
| --- | --- | --- | --- |
| 插件 | `plugins` | 0 | 上游 `@deepseek-ai/dsh-client-ui-plugin-manager` |
| 自动化任务 | `schedules` | 10 | 上游 `@deepseek-ai/dsh-client-ui-schedule` |
| 本体建模 | `ontology` | 30 | `@ontology-harness/ui-ontology` |
| 知识库 | `knowledge` | 40 | `@ontology-harness/ui-knowledge` |

不改上游既有 order；30/40 之间留白供 D3/D4/D5 后续插入。D5 的插件扩展面板 `menu-plugin` / `order=60` 已在
`ui-plugin` 声明，页内导航接线与真实 DSH 装载留给 Slice 8，本台账暂不扩展 `navPanels` / `expectedNavEntries`。
台账落在 `platform/runtime-version.json` 的 `expectedNavEntries` / `builtinNavIds` / `navPanels`，验收脚本直接读它。
「新会话」是壳层硬编码按钮、「工作区」是 `sidebar.workspaces` 单例槽，两者不是 panellist 行，
验收时单独校验其存在，防止「整体替换导航列」被误判为通过。

### 可复用贡献模式（供 D3/D4/D5 复用）

`packages/client/client-kit` 把上述接线收敛成一个函数，域插件只提供规格与适配器：

```ts
const dispose = await mountPanel(ctx, spec, {
  contribution,   // Host 生成物的 default 出口（TypertRemoteContribution），不是模块命名空间
  react,          // 平台提供的 React（浏览器入口 require('react')）
  kit,            // 官方 primitives 组件表
  hashHost,       // 可注入，Node 单测用假 host
});
```

- `PanelSpec` 只描述**规格**：`panelId` / `order` / `labelKey` / `localeNamespace` / `dictionaries` /
  `accessEndpoint` / `namespace` / `hashPrefix` / MU 菜单 / 屏幕规格 / 屏幕适配器 / 图标，
  以及元素→行动点接线函数 `actionIdOfElement` 与 `isLocalElement`（由各域既有 action-bindings 提供，
  渲染层不复制业务映射）。
- `validatePanelSpec` 在**装载期**自检既有界面契约：每个行动点必须可从工具栏按钮、弹窗提交或表格行操作触达；
  菜单叶子必须指向存在的屏幕；声明表格内编辑/增行/删行的表格必须有对应适配器方法。缺口在装载期报错，
  不拖到真机点击才发现。
- 撤收顺序与上游官方 forge 组合包一致：**先撤 UI 再撤 Remote**；`ctx.inject` 失败时同样按此顺序回滚。
- 双入口：`.`（`src/index.ts`，Node 可加载，不拉浏览器依赖）与 `./browser`
  （`src/browser-kit.ts`，`require('react')` + `require('@deepseek-ai/dsh-client-ui-primitives')`）。
  两者都是 **baseline** 模块，
  esbuild 标 `external` 走宿主模块表（避免第二份 React），但**不写进 `dsh.client.external`**——
  该字段按上游 `protocol.ts` 定义只用于 non-baseline 模块。
- 域插件入口用 `isClientRuntimeContext(ctx)` 判别：浏览器 ctx 才做界面贡献，
  Node 台账 ctx 只走 `ctx.provide`，不做半套注册。浏览器专用依赖在 `apply` 内动态 `import()`，
  保证 `factory(require)` 装载期不发生外部 require。

### 角色与权限

本体建模对应 M5 `ROLE-01`（本体建模师），知识库对应 `ROLE-02`（知识库管理员），
Q-06 图谱查询为双角色可见。权限判定仍由各域既有权限守卫在**行动点**上执行，
界面按 `permissionRef` 计算按钮可用性并给出中文受限提示；入口本身不做面板级隐藏（上游无此能力）。

### 生命周期验收

`pnpm platform:nav -- --evidence <真机快照 JSON>` 对六个阶段逐条判定：
安装前缺席 → 启用后四行齐备 → 点击选中态唯一 → 带 hash 刷新直达 → 停用后撤收并回落会话页 → 再启用恢复。
每域 11 条断言，**缺任一采集阶段即判失败**。断言是纯函数（`platform/lib/nav-verify.mjs`），
真机采集与截图在自测步完成，脚本自身不开浏览器、不造快照。口径与采集配方见
[`platform/README.md`](platform/README.md#一级导航生命周期验收)。

### 构建前置

Client 浏览器产物依赖 Host 侧 Typert 生成物 `lib/typert.remote-client.js`（`exports["./remote"]`）。
该产物由官方生成器产出、**不手写、不入库手写副本**；缺失时 `build-client.mjs` 显式报错而非静默跳过。
生成器可用性与依赖解析属自测步门禁（G1 / R7），未通过时按事实记为阻塞，不伪造产物。

### 本切片非目标

不做 D3/D4/D5 业务页面；不改 DSH 核心或绕过导航机制；不接真实外部 LLM / 图数据库；
不扩展工单范围外的业务能力。

## 本切片范围（Slice 5：技能管理域 D3）

| 能力 | yaml 行为 / 需求编号 | 落地位置 |
| --- | --- | --- |
| 登记/维护技能来源（名称长度与重名、REF-11 路径非空、维护不改状态） | FUNC-12 | `SkillSourceService` |
| 启用/停用技能来源（停用不级联技能，但阻断导入） | FUNC-12 | `SkillSourceService.toggleSkillSource` + `SkillService.importSkill` 前置 |
| 导入/安装技能与追加版本（新建/追加双模式、跨来源拒绝） | FUNC-13 | `SkillService.importSkill` |
| DSH 技能文件格式校验与正文规范化（kebab-case、描述 ≤500、frontmatter 自洽） | 硬性要求 B / DSH 技能格式 | `rules/skill-format.ts` + `integrations/skill-document.ts` |
| 版本号唯一与唯一当前版本 | INV-11 / INV-12 | `rules/invariants.ts` |
| 设置调用策略并同步技能文件调用开关（四策略 → 双布尔） | FUNC-14 | `SkillService.setSkillPolicy` + `renderSkillDocumentForPolicy` |
| 启用/停用技能并联动 D4 绑定失效端口 | FUNC-15 → B-06 / LJ-08 | `SkillService.toggleSkill` + `SkillBindingPort` |
| 下架技能（R-02 有效绑定 / 需重新发布应用两条阻断分支） | FUNC-16 / R-02 | `SkillService.removeSkill` + `rules/r02.ts` |
| 删除已下架技能并逻辑删除全部版本 | FUNC-30 | `SkillService.deleteSkill` |
| 技能目录查询、11 列、三项汇总、C01~C06 条件与排序分页 | Q-03 / REP-03 | `SkillQueryService` |
| REP-03 CSV/XLSX 导出（过滤后全量、绑定应用名称聚合） | 需求 §5.2.3 增补 | `services/export/` |
| 向 DSH `ctx.skills` 供料：唯一自定义 provider、rank 350、目录失效广播 | 硬性要求 B | `integrations/skill-provider.ts` + `integrations/skill-catalog.ts` |
| 界面支撑读接口（来源列表/技能列表/详情与版本） | UI 原型 S11~S13 | `SkillService.listSkills` / `getSkillDetail` + `SkillSourceService.listSkillSources` |
| S11~S13 完整屏幕规格与 13 行动点交互（下架/删除二次确认） | MU / UI 原型 S11~S13 | `packages/client/ui-skill` |
| Host↔Client 真实链路集成与端到端演示（两套端口组合） | 工单验收 | `packages/bundle/skill-management` |

### DSH ctx.skills 对位（只扩展宿主既有 seam，不新建技能运行时）

| DSH rc.2 seam | 本仓库对位实现 | 说明 |
| --- | --- | --- |
| `ctx.skills.registerProvider(create)` | `registerOntologySkillProvider(skills, reader, signal)` | **同步**返回 disposer，在 `ctx.effect` 内注册，作用域销毁即注销；`inject=['tools','skills']` 缺一即静默失效，故冒烟单列 provider 回执断言 |
| provider `list()` / `get(name)` | `createOntologySkillProvider` | 均为**异步**契约；只贡献「来源已启用 + 技能已启用」的当前版本，`get` 返回规范化正文与 `whenToUse` |
| 候选字段 `name/description/rank/provider/source` | `ONTOLOGY_SKILL_PROVIDER_NAME` / `ONTOLOGY_SKILL_PROVIDER_RANK=350` / `ONTOLOGY_SKILL_SOURCE` | 名称 `ontology-harness-skills`（保留名 `runtime` 不占用）；描述上限 `DSH_CATALOG_DESCRIPTION_MAX_LENGTH=500` |
| 同名合并 precedence | rank 升序 → 注册顺序 → provider 内顺序 | 显式 rank 350 落在 filesystem 阶梯 100/200/300/400/500/600 之间：被 300 项目目录覆盖、覆盖 400 用户目录，已有用例固化 |
| `control.invalidate()` | `createSkillCatalogSignal()` + 每次写变更调用 | 失效目录缓存并广播 `skills/change`；provider 内按 revision 缓存，未变更不重复取数 |
| 技能文件 `<name>/SKILL.md` / `<name>.md` | `defaultInstructionPath` + `parseSkillDocument` / `renderSkillDocument` | 目录形式为缺省；单文件形式经 Host `instructionPath` 指定（Client 导入表单不透传该字段） |
| 四种调用策略 | `modelInvocable` / `userInvocable` 双布尔 | 「模型与用户均可调用 / 仅模型调用 / 仅用户调用 / 均不可调用」逐条映射，并同步 frontmatter 开关 |

### Slice 5 非目标（后续切片）

不重建 DSH 技能运行时；D1/D2/D4/D5 主实现不动（B-06 真实绑定失效属 Slice 6，本切片只交付**端口契约 + 默认事件实现 + 可注入演示桩**）；
真实 DSH 全量装载与浏览器渲染验收（Slice 8）、账号/多租户/审批流均不在本切片；不复制 code-paas / jonex / DSH 核心代码。

## Slice 3 + Slice 4 范围（知识库域 D2，已交付）

| 能力 | yaml 行为 / 需求编号 | 落地位置 |
| --- | --- | --- |
| 新建/维护知识库（名称长度、重名、本体引用必填） | FUNC-06 | `KnowledgeBaseService` |
| 启用/停用知识库并联动 D4 绑定失效端口 | FUNC-09 → B-06 / LJ-07 | `KnowledgeBaseService.toggleKnowledgeBase` + `KnowledgeBaseBindingPort` |
| 登记/维护知识数据源（四类接入、凭据加密与脱敏） | FUNC-33 | `DataSourceService` |
| 触发数据源同步并批量入库 | FUNC-34 → B-13 | `KnowledgeApi.syncDataSource` + `DataSourceProvider` |
| 上传/录入知识文档（含 API 推送 ingest key 校验） | FUNC-07 | `DocumentService` |
| 触发文档解析与索引 | FUNC-08 → B-07 | `KnowledgeApi.triggerParse` |
| 异步解析任务执行、失败原因与重试计数 | B-07 / R-07 | `ParseWorker` + `ParseTask` 持久化 |
| 分块（定长 + 重叠）与向量索引写入 | B-07 | `splitIntoChunks` + `IndexProvider` |
| 普通 RAG 检索测试与本体图谱增强（一跳扩展，不可用时降级） | FUNC-11 | `KnowledgeSearchService` + `RetrievalProvider` / `GraphStoreProvider` |
| 文档与索引状态查询、分组汇总、排序分页 | Q-02 / REP-02 | `KnowledgeQueryService` |
| REP-02 CSV/XLSX 导出 | 需求 §5.2.2 增补 | `services/export/` |
| D1 可用发布版本编译 Schema 端口与 R-05 前置判定 | B-09 前置 / R-05 / LJ-09 | `OntologyExtractionSchemaPort`（D1 `PublishedReleaseExtractionSchemaAdapter` 注入）+ `rules/r05.ts` |
| ABox 对象实例隔离合并与链接实例去重建链 | B-09 / B-10、INV-18 / INV-19 | `OntologyExtractionService` + `ExtractionWorker` |
| 图谱投影镜像与图存储故障降级（不阻塞主链路） | B-09 步骤 4 / LJ-09 | `services/graph-projection.ts` + `GraphStoreProvider` |
| 作废知识文档与异步清理（清索引 + 重算计数） | FUNC-29 → B-12 / LJ-12 | `DocumentService.voidDocument` + `VoidWorker` |
| 本体实例失效（无其他有效来源才失效） | B-11 / LJ-11 / LJ-12 | `OntologyInvalidationService` |
| 作废知识库（R-01 绑定边界 + 级联作废与停用数据源） | FUNC-10 → B-11 / LJ-11 | `KnowledgeBaseService.voidKnowledgeBase` + `rules/r01.ts` |
| 本体对象与链接实例查询、顶部汇总、XLSX 双表 / CSV 单表导出 | Q-06 / REP-06 | `OntologyGraphQueryService` |
| 界面支撑读接口（列表/详情/选项） | UI 原型 S05~S10 | `KnowledgeReadService` |
| S05~S10 完整屏幕规格与 19 行动点交互 | MU / UI 原型 S05~S10 | `packages/client/ui-knowledge` |
| Host↔Client 真实链路集成与端到端演示（两套插件配置） | 工单验收 | `packages/bundle/knowledge-base` |

### jonex 链路映射（只参考设计与分层，不复制代码）

| jonex 链路环节 | 本仓库对位实现 | 说明 |
| --- | --- | --- |
| `access_type: file / api / storage / api_push` | `ACCESS_TYPES` 四类接入 + `DataSourceProvider` | 文件上传直接入库；API 拉取/对象存储经 `pull` 出站后复用 B-13；API 推送经 ingest key 校验后复用 FUNC-07 |
| 文档状态 `pending/parsing/ready/failed/deleting/deleted` | `DOC_STATUSES` 待解析/解析中/已索引/解析失败/作废中/已作废 | 逐字取自 yaml m1；Slice 4 落地 `作废中 → 已作废` 与清理失败退回 `解析失败`，`已作废` 为终态 |
| 异步解析任务与重试 | `ParseTask` + `ParseWorker` | 任务持久化在仓储内，`attemptCount` 累加；失败不回滚 FUNC-07/08 的录入 |
| 多模态解析 | `ParseProvider` + `LocalParseProvider` | `PARSE_MODALITIES` 六类片段；本地适配器解析入库正文，扫描件/音视频真实 OCR/ASR provider 可替换注入 |
| 分块 | `splitIntoChunks`（`services/chunk-service.ts`） | 定长 + 重叠，`chunkSeq` 从 1 连续唯一，`charCount>0` |
| LightRAG + Milvus 向量索引 | `IndexProvider` + `LocalVectorIndexProvider` | 返回 `indexDocId`（对位 `rag_doc_ids`）与逐块 `indexRefs`；本地为确定性词袋索引，不下载模型 |
| 普通 RAG 检索 | `RetrievalProvider` + `LocalRetrievalProvider` | 命中分块 + 来源文档，`topK` 1~50 |
| 图谱增强检索（LightRAG 图谱侧） | `GraphRetrievalProvider` + `LocalGraphStoreProvider`（缺省 `UnavailableGraphRetrievalProvider`） | 有效对象实例为种子沿有效链接**一跳扩展**后在向量索引上打分，命中只增不减；图存储不可用/未装配时降级普通 RAG 并带中文原因 |
| ABox 抽取与建链（jonex 无对位，按需求 §2.2.7） | `ExtractionProvider` + `OntologyExtractionService` | 只消费 D1 可用发布版本的编译 Schema；INV-18 按 `(kbCode, objectTypeKey, canonicalName)` 隔离合并，INV-19 校验端点与归属，重解析幂等收敛为 `失效` |
| 文档删除清理（`deleting/deleted`） | `VoidTask` + `VoidWorker` + `OntologyInvalidationService` | 清向量索引 → 同事务 B-11 失效 + 文档 `已作废` + 按有效文档重算计数；知识库级作废走聚合级联（FUNC-10） |
| 凭据加密保存、展示脱敏 | `CredentialCipher` + `LocalCredentialCipher` / `credential-mask` | AES-256-GCM；密钥经配置或环境变量注入，缺省时进程内临时生成并标记 `ephemeral`；对外只出 `accessConfigMasked` |

jonex 未声明开源许可，故本仓库**不复制其任何代码**，仅按上表对位设计。

### D2 非目标（后续切片）

D4 Agent 应用内部实现（D3 技能管理已由 Slice 5 交付）、D5 插件管理扩展、真实 Neo4j / Milvus / 真实 LLM 抽取服务部署与调优、
真实 DSH 全量装载与浏览器验收（Slice 8）、MQ / 调度器接入。
B-06 知识库侧仍只交付**端口契约 + 默认事件实现**：停用时发 `KNOWLEDGE_BASE_DISABLED`，
联动失效绑定/标记应用计数如实返回 0（D4 未落地），不实现 R-04 判定与 D4 落库；
FUNC-10 的 R-01 判定经 `AgentAppBindingQueryPort` 取有效绑定，缺省空实现恒通过，D4 落地后注入真实查询。

Slice 4 已把原「如实拒绝」的占位收口：`actKbVoid` / `actDocVoid` 成为真实作废入口，
S10（`frmOntologyGraphQuery`）补齐后 MU 六个叶子全部有屏幕，
`client/ui-knowledge/src/menus.ts` 的剔除登记随之移除。

## Slice 2 范围（本体建模域 D1，已交付）与平台基座（Slice P）

Slice P 只新增装配层与插件装载适配，业务能力沿用下表（Slice 2 收口结果）：

| 能力 | yaml 行为 / 需求编号 | 落地位置 |
| --- | --- | --- |
| 锁定 DSH 运行时并一键安装/启动/停止/冒烟 | 工单 Slice P 目标 1~4 | `platform/`（`runtime-version.json` + 四个脚本 + `lib/`） |
| Host/Client 插件按上游真实 seam 装载 | C-01 | `modeling/src/plugin.ts`、`modeling/src/api/tool-adapter.ts`、`client/scripts/build-client.mjs` |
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

## 回溯矩阵（Slice D1-E：语义 ↔ 需求/增补 ↔ 代码 ↔ 测试）

| 语义项 | 需求 / 增补编号 | 契约 | 实现 | 测试 |
| --- | --- | --- | --- | --- |
| 增补台账四条与溯源 | 工单 10010 | `contracts/src/ontology-evolution.ts` `SUPP_D1_EVO_LEDGER` | 同上 | `contracts/tests/ontology-evolution.test.ts` |
| 演化标记规范化（去空格/别名去重升序/空值不落库） | SUPP-D1-EVO-02 | `normalizeEvolution` | `OntologyEvolutionService` | `contracts/tests/ontology-evolution.test.ts`、`modeling/tests/evolution-invariants.test.ts` |
| EVO-01/02/03 校验与失败不落库 | SUPP-D1-EVO-02 | `ERROR_CODES.EVOLUTION_*` | `modeling/src/rules/evolution-invariants.ts` | `modeling/tests/evolution-invariants.test.ts` |
| 制品结构版本与内容摘要规范化 | SUPP-D1-EVO-01 | `ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION`、`runtimeArtifactDigestPayload` | `ontology-artifact-compiler.ts` | `contracts/tests/ontology-evolution.test.ts`、`modeling/tests/runtime-artifact.test.ts` |
| O-R-R-A 全要素与规则/工具/权限投影 | SUPP-D1-EVO-01 | `RuntimeArtifact*`、`ONTOLOGY_RUNTIME_RULES` | 同上 | `modeling/tests/runtime-artifact.test.ts` |
| 只从可用版本编译 + 出口摘要校验 | SUPP-D1-EVO-01 | `ERROR_CODES.ARTIFACT_RELEASE_UNAVAILABLE`、`ARTIFACT_DIGEST_MISMATCH` | `ontology-artifact-service.ts` | 同上 |
| 跨域制品只读端口与降级 | SUPP-D1-EVO-01 | `OntologyRuntimeArtifactPort`、`UnavailableOntologyRuntimeArtifactPort` | `ontology-runtime-artifact-adapter.ts` | 同上 |
| 四类变更与重命名承接 | SUPP-D1-EVO-03 | `ONTOLOGY_CHANGE_TYPES`、`OntologyReleaseDiffView` | `ontology-diff-service.ts` | `modeling/tests/evolution-diff-impact.test.ts` |
| 影响分析与建议口径 | SUPP-D1-EVO-03 | `OntologyImpactView`、`ONTOLOGY_IMPACT_*` | `ontology-impact-service.ts` | 同上 |
| 知识库只读影响取数与组合根装配 | SUPP-D1-EVO-03 | `KnowledgeOntologyImpactQueryPort` | `knowledge-base/src/services/ontology-impact-query-adapter.ts` | `bundle/knowledge-base/tests/ontology-impact-integration.test.ts` |
| 5 个增补工具与增补网关 | SUPP-D1-EVO-04 | `ONTOLOGY_EVOLUTION_TOOLS`、`OntologyEvolutionClientGateway` | `api/evolution-tools.ts`、`api/evolution-client-gateway.ts` | `modeling/tests/evolution-tools.test.ts` |
| 增补区规格与离线渲染 | SUPP-D1-EVO-01~04 | `ClientScreenSupplement` | `screens/evolution-supplement.ts`、`render/supplement-html.ts` | `client/ui-ontology/tests/ui-evolution-supplement.test.ts` |
| 增补行动点控制器与权限门禁 | SUPP-D1-EVO-01~04 | `ONTOLOGY_EVOLUTION_ACTIONS` | `controllers/evolution.ts` | 同上 |
| 组合包装配与端到端演示 | 工单验收 | `dsh.bundle` | `cordis.patch.yml`、`src/ui-demo.ts` | `bundle/ontology-harness/tests/evolution-integration.test.ts` |

增补行动点 **5 个**（`actOntoEvolutionSave` / `actOntoArtifactView` / `actOntoArtifactExport` /
`actOntoReleaseDiff` / `actOntoImpactAnalyze`），与既有 21 个 yaml 行动点**分开计数**：
`ui-demo` 的 `coveredActionIds` 仍为 21，`supplementCoveredActionIds` 为 5。

## 回溯矩阵（Slice 5 / D3：语义 ↔ yaml/需求 ↔ 代码 ↔ 测试）

| 语义项 | yaml / 需求编号 | 契约 | 实现 | 测试 |
| --- | --- | --- | --- | --- |
| 技能来源类型/状态、技能状态、调用策略、版本状态枚举 | m1 | `contracts/src/enums.ts` | `skill/src/models/` | `models-repository.test.ts` |
| 默认字段与业务编码（`SKILLSRC_ / SKILL_ / SKILLVER_`） | 工单架构约束 3 | `contracts/src/base-record.ts` | `skill/src/repository/`、`services/support.ts` | `models-repository.test.ts` |
| D3 行为台账与同步触发链 | m2（FUNC-12~16/30、Q-03、B-06） | `contracts/src/behaviors.ts` | `skill/src/api/skill-api.ts` | `tools.test.ts`、`client-gateway.test.ts` |
| REF-10 技能标识长度 / REF-11 来源路径非空 | m1 refRules / m3 | `contracts/src/errors.ts` | `skill/src/rules/ref-rules.ts` | `rules.test.ts`、`skill-service.test.ts`、`skill-source-service.test.ts` |
| INV-11 版本号唯一 / INV-12 唯一当前版本 | m3 | 同上 | `skill/src/rules/invariants.ts` | `rules.test.ts`、`skill-service.test.ts`、`skill-integration.test.ts` |
| R-02 下架绑定边界（有效绑定 / 需重新发布应用） | m3 | `ERROR_CODES.R02` | `skill/src/rules/r02.ts` | `rules.test.ts`、`skill-service.test.ts`、`e2e-demo.test.ts` |
| 技能/来源/版本状态机与非法迁移拒绝 | m1 lifecycle | `skill/src/models/` 迁移表 | `SkillService`、`SkillSourceService` | `models-repository.test.ts`、`skill-service.test.ts` |
| DSH 技能格式与 kebab-case / 描述 500 上限 / frontmatter 自洽 | 硬性要求 B | `dsh-skill-contracts.ts`（`DSH_CATALOG_DESCRIPTION_MAX_LENGTH`）、`ERROR_CODES.SKILL_NAME_INVALID` / `SKILL_DESCRIPTION_TOO_LONG` / `INVALID_SKILL_FORMAT` | `skill/src/rules/skill-format.ts`、`integrations/skill-document.ts` | `rules.test.ts`、`skill-document.test.ts`、`skill-integration.test.ts` |
| 唯一自定义 provider、rank 350、双布尔映射、opaque 资源基址 | 硬性要求 B | `ONTOLOGY_SKILL_PROVIDER_NAME` / `_RANK` / `ONTOLOGY_SKILL_SOURCE` | `integrations/skill-provider.ts` | `skill-provider.test.ts`、`bundle.test.ts`、`e2e-demo.test.ts` |
| 目录 revision 缓存与写变更 `control.invalidate()` | 硬性要求 B | `DSH_SKILLS_CHANGE_EVENT` | `integrations/skill-catalog.ts` + 各写路径 | `skill-provider.test.ts`、`skill-integration.test.ts` |
| rank 合并 precedence（300 < 350 < 400）与作用域销毁注销 | 硬性要求 B | `dsh-skill-contracts.ts` | `ctx.effect` 内注册 + disposer | `bundle.test.ts`、`skill-integration.test.ts`、`e2e-demo.test.ts` |
| 角色与权限台账（ROLE-03 / ROLE-04 只读 / ROLE-AUTO-03） | m5 | `contracts/src/permissions.ts` | `skill/src/api/permission-guard.ts` | `tools.test.ts`、`client-gateway.test.ts`、`e2e-demo.test.ts` |
| REP-03 条件/10 列/排序/分页 | m7 | `contracts/src/report-rep03.ts` | `skill/src/services/skill-query-service.ts` | `skill-query-service.test.ts` |
| §5.2.3 关键词 OR 双字段、C05/C06、第 11 列、三汇总、导出与每页可选 | 需求 §5.2.3 | `REP03_SUPPLEMENT_*`、`REP03_SUMMARY_METRICS`、`REP03_EXPORT_FORMATS`、`REP03_PAGE_SIZE_OPTIONS` | 同上 + `services/export/` | `skill-query-service.test.ts`、`controllers-skill-query.test.ts`、`e2e-demo.test.ts` |
| B-06 技能停用跨域联动（LJ-08） | m2 B-06 / LJ-08 | `contracts/src/skill-binding-port.ts`、`skill-events.ts` | `SkillService.toggleSkill`（`SkillApi` 事务内） | `skill-service.test.ts`、`skill-integration.test.ts`、`e2e-demo.test.ts` |
| B-06 仍为跨域端口（D4 / Slice 6 边界） | 工单非目标 | `skill-binding-query-port.ts`（`EmptySkillBindingQueryPort`）、`EventOnlySkillBindingPort` | 缺省组合只发 `SKILL_DISABLED`、计数如实为 0 | `skill-integration.test.ts`、`e2e-demo.test.ts` |
| Client 网关与视图契约 | UI 原型 S11~S13 | `contracts/src/skill-client-gateway.ts` | `skill/src/api/client-gateway.ts` | `client-gateway.test.ts` |
| MU menu-skill / 屏幕 / 元素 / 行动点 | mu | `contracts/src/client-ui-contracts.ts` | `ui-skill/src/screens/`、`menus.ts` | `ui-skill.test.ts`、`ui-layout-contract.test.ts` |
| MU layout 逐字保真 | mu block scalar | — | `ui-skill/src/screens/layouts.ts` | `ui-yaml-fidelity.test.ts`（重读 yaml 逐字节比对） |
| 13 行动点交互与中文提示、下架/删除二次确认 | mu + UI 原型 | `skill-client-gateway.ts` | `ui-skill/src/controllers/` | `controllers-skill-source.test.ts`、`controllers-skill-list.test.ts`、`controllers-skill-query.test.ts`、`controllers-index.test.ts` |
| 离线 HTML 渲染 | mu layout | `client-ui-contracts.ts` | `ui-skill/src/render/html.ts` | `render-html.test.ts` |
| 工具出口 lossless JSON 契约 | C-01 / 上游 ToolDefinition | `dsh-contracts.ts` | `skill/src/api/tool-adapter.ts` | `tool-output-contract.test.ts`、`skill-integration.test.ts` |
| Host↔Client 全链路 + 端到端演示 | 工单验收 | 上述全部 | `bundle/skill-management/src/e2e-demo.ts` | `skill-integration.test.ts`、`e2e-demo.test.ts` |
| DSH 挂载补丁与 provider 冒烟断言 | 工单架构约束 1 / C-01 / 硬性要求 B | `contracts/src/dsh-contracts.ts` | `bundle/skill-management/cordis.patch.yml`、`src/bundle.ts`、`platform/lib/verify.mjs` | `bundle/skill-management/tests/bundle.test.ts`、`platform/tests/verify.test.ts` |

## Slice 7 范围（插件扩展域 D5，已编码待自测）

| 能力 | yaml 行为 / 需求编号 | 落地位置 |
| --- | --- | --- |
| 浏览/刷新插件与组合包清单（投影刷新、排序、过滤） | FUNC-23 | `PluginApi.listPlugins` / `refreshPluginList` + `PluginProjectionService` |
| 安装/卸载组合包（失败落库安装失败态、重复拒绝、卸载置组合包未安装并保留插件投影） | FUNC-24 | `PluginService.installBundle` / `uninstallBundle` + `PluginManagerPort` |
| 启用/停用插件项（兼容/安装前置校验、能力收敛、用户覆盖写回、B-08 事件） | FUNC-25 → B-08 | `PluginService.togglePlugin` + `LocalPluginManagerMock` |
| 查看插件兼容性与配置摘要（只读，已配置/未配置口径） | FUNC-26 | `PluginService.getPluginCompatConfig` |
| 查询插件与组合包启用状态（14 列、三汇总、C01~C06 AND、排序分页） | Q-05 / REP-05 | `PluginQueryService` + `contracts/src/report-rep05.ts` |
| REP-05 XLSX/CSV 导出（过滤后全量） | 需求 §5.2.5 增补 | `services/export/` |
| 8 个 `plugin_*` Host 工具（lossless-JSON 出口） | C-01 / 上游 ToolDefinition | `plugin/extension/src/api/tools.ts`、`tool-adapter.ts` |
| S18~S19 完整屏幕规格与 8 行动点控制器、离线 HTML 渲染 | MU / UI 原型 S18~S19 | `packages/client/ui-plugin` |
| DSH 组合包挂载（Host + Client 两条 insert 行） | 工单架构约束 1 / C-01 | `bundle/plugin-extension/cordis.patch.yml` + `package.json` |
| 功能块组合包装配核对（本体建模/知识库/技能管理/插件扩展）+ D4 Agent 缺失登记 | 工单验收 / D5-OPEN-05 | `bundle/plugin-extension/src/functional-blocks.ts` |
| 统一 profile / 组合根台账（4 组合包 / 4 Client / 14 link 包 / 8 挂载行 / 40 工具） | 工单验收 | `platform/runtime-version.json`、`platform/lib/verify.mjs` |
| 端到端演示与契约桩（独立启停/卸载互不影响、ctx.emit 事件通道） | 工单验收 | `bundle/plugin-extension/src/e2e-demo.ts`、`demo-host.ts` |

功能块组合包核对结论：本体建模（`@ontology-harness/ontology-harness-bundle` / 7 工具）、
知识库（`@ontology-harness/knowledge-base-bundle` / 16 工具）、技能管理（`@ontology-harness/skill-management-bundle` / 9 工具）
三个既有声明只读核对通过；插件扩展域（`@ontology-harness/plugin-extension-bundle` / 8 工具 / 2 屏幕）为第四个组合包；
**D4「Agent 应用」在仓库当前所有分支均无 Host/Client/组合包**，登记 `D5-OPEN-05`，不虚构包名、不写入统一装配清单。

### 回溯矩阵（Slice 7 / D5：语义 ↔ yaml/需求 ↔ 代码 ↔ 测试）

| 语义项 | yaml / 需求编号 | 契约 | 实现 | 测试 |
| --- | --- | --- | --- | --- |
| 插件兼容/安装/组合包启用/插件项启用/配置来源枚举 | m1 | `contracts/src/enums.ts` | `plugin/src/models/` | `rules-models.test.ts`、`repository.test.ts` |
| FUNC-23~26、Q-05、B-08 行为台账与角色权限 | m2 / m5（ROLE-05、ROLE-AUTO-04） | `contracts/src/behaviors.ts`、`permissions.ts` | `plugin/src/api/permission-guard.ts`、`plugin-api.ts` | `tools.test.ts`、`projection-and-api.test.ts`、`e2e-demo.test.ts` |
| 组合包安装/卸载状态机与投影刷新 | m1 lifecycle / FUNC-24 | `plugin-manager-port.ts`、`errors.ts` | `PluginService` + `PluginProjectionService` | `projection-and-api.test.ts`、`plugin-manager-mock.test.ts`、`plugin-integration.test.ts` |
| 启停前置校验、能力收敛失败不落库、用户覆盖 | FUNC-25 / B-08 | `plugin-events.ts`、`plugin-manager-port.ts` | `PluginService.togglePlugin` | `projection-and-api.test.ts`、`bundle.test.ts`、`plugin-integration.test.ts` |
| 兼容性与配置只读摘要 | FUNC-26 | `plugin-client-gateway.ts` | `PluginService.getPluginCompatConfig` | `projection-and-api.test.ts`、`e2e-demo.test.ts` |
| REP-05 14 列/三汇总/C01~C06 AND/分页/导出 | m7 + 需求 §5.2.5 增补（D5-SUP-01/02） | `report-rep05.ts` | `PluginQueryService` + `services/export/` | `query-service.test.ts`、`controllers-plugin-query.test.ts`、`e2e-demo.test.ts` |
| 8 个 plugin_* 工具与 lossless-JSON 出口 | C-01 | `dsh-contracts.ts` | `api/tools.ts`、`api/tool-adapter.ts` | `tools.test.ts`、`plugin-integration.test.ts` |
| MU menu-plugin / S18~S19 / 8 行动点 | mu | `client-ui-contracts.ts`、`plugin-client-gateway.ts` | `ui-plugin/src/screens/`、`menus.ts`、`controllers/` | `ui-plugin.test.ts`、`ui-yaml-fidelity.test.ts`、`controllers-*.test.ts`、`render-html.test.ts` |
| 组合包声明、补丁行与统一 profile 台账 | 工单架构约束 1 / 工单验收 | `dsh-contracts.ts` | `bundle/plugin-extension/`、`platform/runtime-version.json` | `bundle.test.ts`、`plugin-integration.test.ts`、`platform/tests/*` |
| 功能块声明核对与 D5-OPEN-05 | 工单验收 | `functional-blocks.ts` | `bundle/plugin-extension/src/functional-blocks.ts` | `bundle.test.ts`、`e2e-demo.test.ts`、`plugin-integration.test.ts` |
| 全链路演示与产物 | 工单验收 | 上述全部 | `bundle/plugin-extension/src/e2e-demo.ts` | `e2e-demo.test.ts`、`plugin-integration.test.ts` |

### Slice 7 非目标

不改 DSH 核心、`yaml/` 七模型、两份 V9 文档与 D1~D4 既有实现/测试；不虚构 D4 Agent 包；
真实 `dsh-plugin-manager` 桥接与真实 DSH 装载验收留 Slice 8；不接真实云端插件仓库。

## 回溯矩阵（Slice 3 + Slice 4 / D2：语义 ↔ yaml/需求 ↔ 代码 ↔ 测试）

| 语义项 | yaml / 需求编号 | 契约 | 实现 | 测试 |
| --- | --- | --- | --- | --- |
| 知识库/文档/任务状态、ABox 实例状态、接入方式、文档类型枚举 | m1 | `contracts/src/enums.ts`（`OBJECT_STATUSES` / `LINK_STATUSES`） | `knowledge/src/models/` | `models.test.ts`、`slice4-contracts.test.ts` |
| 默认字段与业务编码（`KB_ / DS_ / DOC_ / CHK_ / TASK_ / OBJ_ / LNK_ / EXT_ / VOID_`） | 工单架构约束 3 | `contracts/src/base-record.ts` | `knowledge/src/repository/`、`services/support.ts` | `repository.test.ts`、`abox-repository.test.ts` |
| D2 行为台账与同步触发链 | m2（FUNC-06~11/29/33/34、Q-02/Q-06、B-07/B-09~B-13） | `contracts/src/behaviors.ts` | `knowledge/src/api/knowledge-api.ts` | `tools.test.ts`、`client-gateway.test.ts`、`api-slice4.test.ts` |
| REF-04~09 | m1 refRules / m3 | `contracts/src/errors.ts` | `knowledge/src/rules/ref-rules.ts` | `rules.test.ts`、`knowledge-base-service.test.ts`、`document-service.test.ts` |
| INV-07/08/09/10/20 | m3 | 同上 | `knowledge/src/rules/invariants.ts` | `rules.test.ts`、`data-source-service.test.ts`、`parse-worker.test.ts` |
| INV-18 隔离合并 / INV-19 端点与归属 | m1 / m3（需求 §2.2.7） | 同上 | `knowledge/src/rules/invariants.ts`、`services/ontology-extraction-service.ts` | `abox-rules.test.ts`、`abox-extraction-service.test.ts`、`kb-integration.test.ts` |
| R-05 抽取前置 / R-01 作废绑定边界 | m3（需求 §2.2.7、§3.18） | `ERROR_CODES.R01`、`PRECONDITION_FAILED` | `knowledge/src/rules/r05.ts`、`r01.ts` | `abox-rules.test.ts`、`extraction-worker.test.ts`、`void-knowledge-base.test.ts` |
| R-07 解析结果判定 | m3（reusedBy B-07） | — | `knowledge/src/rules/r07.ts` | `rules.test.ts`、`parse-worker.test.ts` |
| 知识库/文档状态机与非法迁移拒绝 | m1 lifecycle | `knowledge/src/models/` 迁移表 | `KnowledgeBaseService`、`DocumentService` | `models.test.ts`、`knowledge-base-service.test.ts`、`document-service.test.ts` |
| 四类接入与同步准入 | m1 accessType / FUNC-34 | `contracts/src/enums.ts` | `DataSourceService`、`integrations/local-data-source-provider.ts` | `data-source-service.test.ts`、`integrations.test.ts` |
| API 推送 ingest key 校验 | 需求 §2.2.7 | `knowledge-client-gateway.ts` | `DocumentService.pushDocument` | `document-service.test.ts`、`tools.test.ts` |
| 凭据加密保存与展示脱敏 | m1 accessConfig | `knowledge/src/contracts/credential-cipher.ts` | `integrations/credential-cipher.ts`、`credential-mask.ts` | `integrations.test.ts`、`data-source-service.test.ts`、`kb-integration.test.ts` |
| 异步解析任务、失败原因与重试计数 | 需求 §2.2.7 B-07 | `PARSE_TASK_STATUSES`（增补，带 sourceRef） | `workers/parse-worker.ts` | `parse-worker.test.ts`、`kb-integration.test.ts` |
| 分块定长 + 重叠、序号连续唯一 | B-07 | `knowledge/src/models/document-chunk.ts` | `services/chunk-service.ts` | `chunk-service.test.ts` |
| 向量索引写入与 `indexDocId` | B-07（对位 jonex `rag_doc_ids`） | `contracts/index-provider.ts` | `integrations/local-index-provider.ts`、`local-index-store.ts` | `integrations.test.ts`、`parse-worker.test.ts` |
| 普通 RAG 检索与 topK 边界 | FUNC-11 | `contracts/retrieval-provider.ts` | `KnowledgeSearchService`、`local-retrieval-provider.ts` | `search-service.test.ts`、`integrations.test.ts` |
| 图谱增强一跳扩展（只增不减）与降级中文原因 | FUNC-11 / Q-3-01 | `GraphRetrievalProvider`、`GraphStoreProvider` | `integrations/local-graph-store-provider.ts`、`unavailable-graph-provider.ts`、`KnowledgeSearchService` | `search-service.test.ts`、`graph-store-provider.test.ts`、`e2e-demo.test.ts` |
| D1 可用发布版本编译 Schema 端口 | B-09 前置（需求 §2.2.7） | `contracts/src/ontology-extraction-port.ts` | `modeling/src/services/ontology-extraction-schema-adapter.ts`、`ontology-schema-compiler.ts` | `extraction-schema-adapter.test.ts`、`schema-compiler.test.ts` |
| 确定性标注行抽取 provider（可替换 LLM） | B-09 步骤 1 | `knowledge/src/contracts/extraction-provider.ts` | `integrations/local-rule-extraction-provider.ts` | `extraction-provider.test.ts` |
| 图谱投影 upsert 镜像与故障降级事件 | B-09 步骤 4 / LJ-09 | `knowledge-events.ts`（`ONTOLOGY_EXTRACTION_DEGRADED`） | `services/graph-projection.ts` | `graph-store-provider.test.ts`、`extraction-worker.test.ts`、`kb-integration.test.ts` |
| 抽取任务台账、R-05 跳过与重解析幂等 | B-09/B-10（需求 §2.2.7 增补） | `PARSE_TASK_STATUSES` 复用、`ExtractionTaskRecord` | `workers/extraction-worker.ts`、`services/ontology-extraction-service.ts` | `extraction-worker.test.ts`、`abox-extraction-service.test.ts`、`api-slice4.test.ts` |
| FUNC-29 作废文档入队与守卫 | m2 FUNC-29 → B-12 | `knowledge-client-gateway.ts`（`VoidDocumentView`） | `DocumentService.voidDocument` | `void-document.test.ts`、`client-gateway.test.ts` |
| B-12 清索引、重算计数与失败退回 | m2 B-12（需求 §2.2.7） | `VoidTaskRecord`、`VoidDocumentResultView` | `workers/void-worker.ts`、`DocumentService.recomputeKbCounts` | `void-worker.test.ts`、`kb-integration.test.ts` |
| B-11 实例失效（保留其他有效来源） | m2 B-11 / LJ-11 / LJ-12 | `ONTOLOGY_INSTANCES_INVALIDATED`、`KNOWLEDGE_DOCUMENT_VOIDED` | `services/ontology-invalidation-service.ts` | `ontology-invalidation.test.ts`、`void-worker.test.ts`、`kb-integration.test.ts` |
| FUNC-10 作废知识库、R-01 边界与 LJ-11 级联 | m2 FUNC-10 → B-11 / LJ-11 | `KNOWLEDGE_BASE_VOIDED`、`AgentAppBindingQueryPort` | `KnowledgeBaseService.voidKnowledgeBase` | `void-knowledge-base.test.ts`、`kb-integration.test.ts`、`e2e-demo.test.ts` |
| REP-06 条件/11 列/排序/分页与链接聚合 | m7 | `contracts/src/report-rep06.ts` | `knowledge/src/services/ontology-graph-query-service.ts` | `graph-query-service.test.ts` |
| §5.2.6 链接过滤、关键词 OR、顶部汇总、双表导出 | 需求 §5.2.6 | `REP06_SUPPLEMENT_*`、`REP06_SUMMARY_METRICS` | 同上 + `services/export/`（多表 XLSX） | `graph-query-service.test.ts`、`controllers-ontology-graph-query.test.ts`、`e2e-demo.test.ts` |
| 模型名称 LEFT JOIN 端口 | REP-06 结果列 | `contracts/src/ontology-model-query-port.ts` | `modeling/src/services/ontology-model-query-adapter.ts` | `model-query-adapter.test.ts`、`graph-query-service.test.ts` |
| 角色与权限台账（ROLE-02 / ROLE-AUTO-02） | m5 | `contracts/src/permissions.ts` | `knowledge/src/api/permission-guard.ts` | `permission-guard.test.ts`、`tools.test.ts` |
| REP-02 条件/11 列/排序/分页 | m7 | `contracts/src/report-rep02.ts` | `knowledge/src/services/knowledge-query-service.ts` | `query-service.test.ts` |
| §5.2.2 关键词与文件大小范围 | 需求 §5.2.2 | `REP02_SUPPLEMENT_KEYWORD`、`REP02_SUPPLEMENT_PARAMETERS` | 同上 | `query-service.test.ts`、`controllers-document-query-search.test.ts` |
| §5.2.2 按知识库分组汇总五指标 | 需求 §5.2.2 | `REP02_SUMMARY_METRICS` | 同上（过滤后全量） | `query-service.test.ts`、`e2e-demo.test.ts` |
| §5.2.2 CSV/XLSX 导出与空值位置、每页可选 | 需求 §5.2.2 | `REP02_EXPORT_FORMATS`、`REP02_NULLS_POSITION`、`REP02_PAGE_SIZE_OPTIONS` | `services/export/` | `query-service.test.ts`、`kb-integration.test.ts` |
| B-06 知识库停用跨域联动（LJ-07） | m2 B-06 / LJ-07 | `contracts/src/knowledge-base-port.ts`、`knowledge-events.ts` | `KnowledgeBaseService.toggleKnowledgeBase`（`KnowledgeApi` 事务内） | `knowledge-base-service.test.ts`、`kb-integration.test.ts` |
| Client 网关与视图契约 | UI 原型 S05~S10 | `contracts/src/knowledge-client-gateway.ts` | `knowledge/src/api/client-gateway.ts` | `client-gateway.test.ts`、`api-slice4.test.ts` |
| MU menu-kb / 屏幕 / 元素 / 行动点 | mu | `contracts/src/client-ui-contracts.ts` | `ui-knowledge/src/screens/`、`menus.ts` | `ui-knowledge.test.ts`、`ui-layout-contract.test.ts` |
| MU layout 逐字保真 | mu block scalar | — | `ui-knowledge/src/screens/layouts.ts` | `ui-yaml-fidelity.test.ts`（重读 yaml 逐字节比对） |
| 19 行动点交互与中文提示 | mu + UI 原型 | `knowledge-client-gateway.ts` | `ui-knowledge/src/controllers/` | `controllers-kb-datasource.test.ts`、`controllers-document-query-search.test.ts`、`controllers-ontology-graph-query.test.ts`、`controllers-index.test.ts` |
| S10 增补元素与导出格式守卫 | mu + 需求 §5.2.6 | `GraphQueryConditions`、`EXPORT_FORMAT_MESSAGE` | `ui-knowledge/src/controllers/ontology-graph-query.ts` | `controllers-ontology-graph-query.test.ts`、`render-html.test.ts` |
| B-06 仍为跨域端口（唯一 `implementedInSlice:false`） | 工单非目标（D4 / Slice 6） | `behaviors.ts`、`knowledge-base-port.ts` | `EventOnlyKnowledgeBaseBindingPort` | `knowledge-base-service.test.ts`、`kb-integration.test.ts` |
| 离线 HTML 渲染 | mu layout | `client-ui-contracts.ts` | `ui-knowledge/src/render/html.ts` | `render-html.test.ts` |
| Host↔Client 全链路 + 端到端演示 | 工单验收 | 上述全部 | `bundle/knowledge-base/src/e2e-demo.ts` | `kb-integration.test.ts`、`e2e-demo.test.ts` |
| DSH 挂载补丁 | 工单架构约束 1 / C-01 | `contracts/src/dsh-contracts.ts` | `bundle/knowledge-base/cordis.patch.yml`、`src/bundle.ts` | `bundle/knowledge-base/tests/bundle.test.ts` |

屏幕元素与行动点数量：S05 / S06 / S07 / S08 / S09 / S10 共 **19 个行动点**
（S05 5、S06 5、S07 4、S08 2、S09 1、S10 2），`demo:kb` 逐个执行并断言全覆盖。

## 回溯矩阵（Slice 2 / D1：语义 ↔ yaml/需求 ↔ 代码 ↔ 测试）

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
| 工具上游形状适配 | 上游 `ToolRuntime.register` | `contracts/src/dsh-contracts.ts` | `modeling/src/api/tool-adapter.ts` | `tool-adapter.test.ts`、`plugin.test.ts` |
| Client 浏览器产物与加载器契约 | 上游 `parseDshClient` / `__ModuleLoader__` | `client/package.json` `dsh.client` | `client/scripts/build-client.mjs` | `client-browser-bundle.test.ts` |
| 平台安装/启动/停止/冒烟 | 工单 Slice P 目标 1~4 | `platform/runtime-version.json`、`platform/cordis.observability.yml` | `platform/*.mjs`、`platform/lib/*.mjs` | `platform/tests/*.test.ts`（8 个文件） |

屏幕元素与操作点数量：S01 12 元素 / 9 行动点，S02 12 / 6，S03 8 / 4，S04 11 yaml 元素 + 3 增补元素 / 2，
合计 **21 个行动点**，`ui-demo` 逐个执行并断言全覆盖。

## 关键工程约定

- **一个行为只修改一个聚合**：跨聚合联动由 `OntologyApi` / `KnowledgeApi` 在同一 `store.transaction` 内同步编排，任一步失败整体回滚；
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

D2 追加约定（与上述一致，仅登记差异）：

- **业务编码**：`KB_ / DS_ / DOC_ / CHK_ / TASK_`，本地生成且唯一；编码含时间戳与序列，**不保证可预测**，
  调用方（演示/测试/宿主）必须从返回视图取编码，不得硬编码。
- **持久化隔离**：D2 默认 JSON 文件仓储 `data/knowledge-base.json`，与 D1 数据文件互不影响；
  五个仓储（kb / dataSource / document / chunk / parseTask）共用同一 `transaction` 快照回滚。
- **Client 分层**：`client/ui-knowledge` 只依赖 `@ontology-harness/contracts`，经 `KnowledgeClientGateway` 访问 Host；
  真实装配放在 `bundle/knowledge-base`。D1 与 D2 不互相 import 内部实现（C-03），
  连组合包测试用的补丁 YAML 解析也各自实现。
- **凭据边界**：`accessConfig` 明文只在 provider 调用期间存在；仓储内只存 AES-256-GCM 密文
  （`iv.tag.payload` 三段 base64），对外视图只出 `accessConfigMasked`。
  密钥经插件配置或 `ONTOLOGY_HARNESS_KB_SECRET` 注入；两者都缺省时进程内临时生成并置 `ephemeral=true`
  （重启后旧密文不可解密），**代码内不硬编码任何密钥**。编辑数据源时未提交 `accessConfig` 则保留原密文。
- **统计字段只由系统路径写入**：`documentCount` / `indexedDocumentCount` 由 `recomputeKbCounts` 重算，
  FUNC-06 维护路径不改状态也不改统计字段（yaml FUNC-06 后置：统计字段只读）。
- **解析失败不回滚录入**：B-07 失败只写文档 `解析失败` + `parseFailureReason` 与任务 `失败`，
  FUNC-07/08 已入库的文档保留，可重新解析并累加 `attemptCount`；
  但 FUNC-34 同步是**整批事务**，批内任一文档违反 REF-07 则整批回滚。
- **索引先写后落块**：先调 `IndexProvider.upsertDocument` 再落分块，索引抛错时不留半成品分块。

D3 追加约定（与上述一致，仅登记差异）：

- **业务编码**：`SKILLSRC_ / SKILL_ / SKILLVER_`，本地生成且唯一，同样含时间戳与序列、**不保证可预测**。
- **持久化隔离**：D3 默认 JSON 文件仓储 `data/skill-management.json`，与 D1/D2 数据文件互不影响；
  三个仓储（source / skill / version）共用同一 `transaction` 快照回滚，B-06 端口调用同样在事务内。
- **Client 分层**：`client/ui-skill` 只依赖 `@ontology-harness/contracts`，经 `SkillClientGateway` 访问 Host；
  真实装配放在 `bundle/skill-management`。补丁 YAML 解析同样各自实现（C-03）。
- **技能正文是唯一权威载体**：`instructionContent` 入库前一律经 `renderSkillDocument` 规范化为合法 DSH 技能文件
  （frontmatter 的 `name`/`description` 与记录自洽），调用策略变更经 `renderSkillDocumentForPolicy` 同步双布尔开关；
  追加版本只更新 `currentVersionNo`，**不改已有技能的 `instructionPath`**。
- **目录供料只读已启用**：provider 只贡献「来源已启用 + 技能已启用」的当前版本；
  每次写变更都调 `control.invalidate()`，provider 内按 revision 缓存，`list`/`get` 保持异步契约。
- **二次确认在界面层**：下架/删除首次点击只登记确认态并返回中文提示，不进 Host；
  切换选中行即撤销确认态（沿用 S-06 先例），Host 侧守卫仍是最终判定。

## DSH 接入

- Host 插件 `packages/ontology/modeling`：`apply(ctx)` 通过 `ctx.provide('ontology', api)` 贡献应用服务，
  通过 `ctx.tools.register(tool)` 注册 7 个 `ontology_*` 工具（组合包补丁置 `evolutionTools: true` 时
  追加 5 个增补工具，共 12 个；缺省不扩面），领域事件经 `ctx.emit(eventName, payload)` 转发
  （无 `ctx.emit` 时退化为内存事件汇，仍可观测）。模块导出 `name` / `inject=['tools']` / `apply` / `default`，
  包根 barrel 也重导出 `default`，供 cordis 行按包名解析。`ctx.tools` 缺失时**显式抛错**，不静默跳过工具注册。
  工具经 `api/tool-adapter.ts` 补齐上游必需的 `output.{schema,render}` 与 `execute(args, exec)`；
  `ontologyHarness.plugin` 是本项目自有台账字段，**上游不存在该字段**，Host 挂载靠 `cordis.patch.yml` 的 insert 行。
- Client 插件 `packages/client/ui-ontology`：`dsh.client` 声明 `platform="web"`（上游必填）、`entry=./dist/client.js`、
  菜单与 4 个屏幕（D1-E 另贡献 5 个增补区，挂 S01~S03，宿主屏幕规格与 21 行动点不改）；浏览器入口取 `exports["./client"].default = ./lib/client.js`，由 `scripts/build-client.mjs`
  用 esbuild 打成自包含 CJS 并套上 `window.__ModuleLoader__.load({id, factory})` 工厂外壳。
  `apply(ctx)` 贡献 `ontology-ui` 清单。本切片交付完整屏幕规格（元素/表格列/对话框/分页/汇总）、21 行动点控制器
  与纯 TS 离线 HTML 渲染器；界面通过 `OntologyClientGateway` 访问 Host，本仓库内由
  `createOntologyClientGateway(api, actor)` 提供进程内真实实现。
- 组合包 `packages/bundle/ontology-harness`：`dsh.bundle` + `cordis.patch.yml` 只新增两个插件挂载项，不改动 DSH 核心配置（C-01）。
  补丁为 DSH 操作数组语法（`- insert:` + `{id, name, config?}`），行内不写 `runtime/entry`。
  上游 `parseDshBundle` **只读 `patch`**，`id`/`plugins` 是本项目台账。
- Host 插件 `packages/knowledge/knowledge-base`：`dsh.plugin` 声明 `entry=./dist/plugin.js`、`provides=["knowledgeBase"]`
  与 16 个 `kb_*` 工具（`kb_save`、`kb_toggle`、`kb_void`、`kb_data_source_save`、`kb_data_source_sync`、
  `kb_document_upload`、`kb_document_push`、`kb_document_parse`、`kb_parse_task_run`、`kb_document_void`、
  `kb_extraction_task_run`、`kb_void_task_run`、`kb_document_query`、`kb_graph_query`、`kb_graph_export`、`kb_search`）。
  `apply(ctx, config?)` 把补丁 `config` 与构造期选项合并后 `ctx.provide('knowledgeBase', api)`，
  解析/索引/出站/检索/图谱 provider、抽取 Schema 与抽取 provider、图存储、绑定查询与模型查询端口、
  凭据密钥与分块参数均可注入替换；
  `kb_parse_task_run` / `kb_extraction_task_run` / `kb_void_task_run` 不带任务号时排空全部待执行任务，便于宿主定时驱动。
- Client 插件 `packages/client/ui-knowledge`：`dsh.client` 声明 `entry=./dist/client.js`、菜单 `menu-kb` 与 6 个屏幕；
  `apply(ctx)` 贡献 `knowledge-ui` 清单。交付完整屏幕规格（元素/表格列/对话框/分页/汇总）、19 行动点控制器
  与纯 TS 离线 HTML 渲染器；界面经 `KnowledgeClientGateway` 访问 Host，本仓库内由
  `createKnowledgeClientGateway(api, actor)` 提供进程内真实实现。
- 组合包 `packages/bundle/knowledge-base`：`dsh.bundle` + `cordis.patch.yml` 只新增两个插件挂载项，
  Host 行 `config.dataFile=data/knowledge-base.json`，同样不改动 DSH 核心配置（C-01）。
  组合包另依赖 D1 包，**只在 e2e 演示与集成测试的组合根**注入 `PublishedReleaseExtractionSchemaAdapter`，
  不新增挂载行、不产生两个 Host 包之间的直接依赖（C-03）。

- Host 插件 `packages/skill/management`：`dsh.plugin` 声明 `entry=./dist/plugin.js`、`provides=["skillsManagement"]`
  与 9 个 `skill_*` 工具（`skill_source_save`、`skill_source_toggle`、`skill_import`、`skill_policy_set`、
  `skill_toggle`、`skill_remove`、`skill_delete`、`skill_catalog_query`、`skill_catalog_export`）。
  `apply(ctx, config?)` 合并补丁 `config` 与构造期选项后 `ctx.provide('skillsManagement', api)`，
  并在 `ctx.effect` 内 `ctx.skills.registerProvider(...)` 注册**唯一**自定义 provider `ontology-harness-skills`，
  作用域销毁时注销注册并退订目录信号；`inject=['tools','skills']`（模块级导出同一常量）。
  绑定失效写侧端口、绑定只读查询端口、数据文件、主体与事件汇均可注入替换。
- Client 插件 `packages/client/ui-skill`：`dsh.client` 声明 `platform="web"`、`entry=./dist/client.js`、
  菜单 `menu-skill` 与 3 个屏幕（S11~S13）；浏览器入口取 `exports["./client"].default = ./lib/client.js`。
  `apply(ctx)` 贡献 `skill-ui` 清单；13 行动点控制器经 `SkillClientGateway` 访问 Host，
  本仓库内由 `createSkillClientGateway(api, actor)` 提供进程内真实实现。
- 组合包 `packages/bundle/skill-management`：`dsh.bundle` + `cordis.patch.yml` 只新增两个插件挂载项，
  Host 行 `config.dataFile=data/skill-management.json`，不改动 DSH 核心配置（C-01）。
  组合包另提供按 rc.2 口径实现的 `ctx.skills` **宿主替身**（`src/demo-host.ts`）用于契约级验证，
  以及**显式标注的 D4 演示桩端口**（不落库绑定、不改应用状态、不实现 R-04），只用于演示与集成测试。

- Host 插件 `packages/plugin/extension`：`ontologyHarness.plugin` 声明 `entry=./lib/index.js`、
  `provides=["pluginExtension"]` 与 8 个 `plugin_*` 工具；`inject=['tools']`，模块导出 `name` / `inject` / `apply` / `default`。
  `apply(ctx, config?)` 合并补丁 `config` 与构造期选项后 `ctx.provide('pluginExtension', api)`；
  事件优先走注入事件汇，否则退化为 `ctx.emit('PLUGIN_CAPABILITY_SETTLED', payload)`，再否则内存事件汇；
  通过 `ctx.effect` 注册作用域销毁清理：注销已注册的 8 个 `plugin_*` 工具并移除 `pluginExtension` 服务，
  重复 `dispose` 幂等（宿主未提供 `unregister`/`removeService` 可选钩子时保持既有注册行为且装载不抛错）；
  默认 JSON 文件仓储 `data/plugin-extension.json`（原子写盘）；`LocalPluginManagerMock` 是 `PluginManagerPort` 的本地替身，
  真实 `dsh-plugin-manager` 适配器留 Slice 8。
- Client 插件 `packages/client/ui-plugin`：`dsh.client` 声明 `platform="web"` 与 7 个官方 inject seam；
  `exports["./client"].default = ./lib/client.js`；`apply(ctx)` 贡献 `plugin-ui` 清单与 `menu-plugin` / S18~S19 两屏；
  8 行动点控制器经 `PluginClientGateway` 访问 Host，Client 只依赖 `@ontology-harness/contracts`（C-03）。
- 组合包 `packages/bundle/plugin-extension`：`dsh.bundle.patch=./cordis.patch.yml`，两条 `- insert:` 挂载行
  （`plugin-extension` 带 `config.dataFile=data/plugin-extension.json`，`ui-plugin` 无配置），不携带 `runtime/entry`；
  本包还提供 `auditFunctionalBlocks()` 只读核对与 `createFunctionalBlockSeed()` 契约桩种子。

**DSH 运行时验证口径**：仓库不引入 `@deepseek-ai/dsh` 运行期硬依赖（仅 optional peerDependency），
插件只依赖 `packages/shared/contracts/src/dsh-contracts.ts` 中的最小结构化契约，契约形状已按上游源码逐条对齐
（`ToolRuntime.register` 的 `output`/`execute`、JSON Schema 支持子集、`TextBlock`、`inject` 解析、
`unwrapExports`、`parseDshClient` 的 `platform` 与浏览器入口、启动图 `__DSH_BOOT__` 与 combo 产物地址）。
**D1/平台基座的真实 install/start/stop/smoke 已在 Slice P 自测步执行**：`platform:smoke` 当时 7 项断言全部 PASS（现已新增 `skill-provider`，共 8 项），
启动 stderr 为空（无 `skippedBundles`、无 `failed to import` / `entry did not activate`），
Host 7 个 `ontology_*` 工具注册回执与 Client combo 产物均取回成功；证据见交付目录 `evidence/`。
**D2 知识库插件的 Slice 3 基线已在隔离 profile（D1+D2 并存）装载冒烟 10/10**（证据口径见该包 README「验证状态」）；
**Slice 4 的 16 工具装载冒烟尚未执行**，与编译/测试/增量覆盖率一并在自测步统一执行，真实全量业务装载验收属 Slice 8。
**D3 技能管理插件同样尚未在真实 DSH 运行时中装载**：`@deepseek-ai/dsh@0.4.0-rc.2` 要求 Node `^24.22.3 || >=26.13.1`，
本胶囊运行时不满足，故 D3 的装载与 `ctx.skills` 供料证据全部来自契约级替身，如实登记为 **BLOCKED（真实运行时）**。
平台冒烟因此新增第 8 项 `skill-provider`：工具注册成功不代表供料成功（`inject` 少了 `'skills'` 时 provider 注册会静默失效），
必须单独核对 Host 的 `registered skill provider: ontology-harness-skills` 回执。
**Slice D1-E 的 5 个增补工具同样尚未在真实 DSH 运行时中装载**：`evolutionTools: true` 只改了组合包补丁行。
自测步已执行并通过 `pnpm -r build`（10 包 Done）、`pnpm test`（116 文件 / 1841 用例）与
`pnpm demo:ui`（107/107 步骤，宿主行动点 21/21 + 增补行动点 5/5）；
真实 DSH 的 12 工具注册回执与增补区浏览器渲染仍属 Slice 8。
接入时需由宿主把 `provide / tools.register / emit` 与 Client 网关适配到既有 seam。
真实浏览器渲染与全量业务装载验收仍属 Slice 8。`demo:ui` / `demo:kb` / `demo:skill` / `demo:plugin` 验证的是
「Client 控制器 → 进程内真实 Host 服务 → 仓储 / `ctx.skills` 供料」的完整业务链路，不等同于真实 DSH 前端渲染验收。
**D5 插件扩展域未真机验证**：`@deepseek-ai/dsh@0.4.0-rc.2` 要求 Node `^24.22.3 || >=26.13.1`，本胶囊 Node 为 v22.23.5，
D5 的装载、B-08 事件与端口结论全部来自 `LocalPluginManagerMock` 与最小宿主替身（`bundle/plugin-extension/src/demo-host.ts`）；
真实 `dsh-plugin-manager` 桥接、Client 浏览器挂载与导航接线留 Slice 8，不宣称已真机验证。

## Slice 3 增补口径（需求 §5.2.2，yaml REP-02 未建模）

yaml REP-02 建模口径保持不变，需求 §5.2.2 的增补以 `sourceRef=需求规格说明书-V9 §5.2.2` 显式溯源：

| 增补项 | 实现 | 溯源标记 |
| --- | --- | --- |
| 关键词按文档名称模糊匹配 | `keyword` 对 `docName` `includes` 命中 | `REP02_SUPPLEMENT_KEYWORD`（C07，LIKE） |
| 文件大小范围（KB） | `fileSizeFrom`/`fileSizeTo` 对 `fileSizeKb` GE/LE 过滤 | `REP02_SUPPLEMENT_PARAMETERS`（C08/C09） |
| 按知识库分组汇总五指标 | 文档总数 / 已索引 / 解析中 / 解析失败 / 作废中，基于**过滤后全量**，与分页无关 | `REP02_SUMMARY_METRICS`、`Rep02KbGroupSummary` |
| XLSX/CSV 导出 | 导出过滤后全量（忽略分页），11 列中文表头逐字取自契约；CSV 带 BOM，XLSX 为合法 ZIP/OOXML | `REP02_EXPORT_FORMATS`、`REP02_EXPORT_SOURCE_REF` |
| 每页 20 条、可选 20/50/100 | 默认 20，页大小切换后回到首页 | `REP02_PAGINATION`、`REP02_PAGE_SIZE_OPTIONS` |
| 最后索引时间 DESC NULLS LAST | 无 `lastIndexTime` 的文档排在末尾；索引时间范围过滤会排除这类文档 | `REP02_NULLS_POSITION` |
| 解析任务状态四态 | 待执行/执行中/成功/失败（B-07 异步任务持久化载体，非新增 M1 业务对象） | `PARSE_TASK_STATUSES`、`PARSE_TASK_STATUS_SOURCE_REF`（§2.2.7） |

`作废中` 指标按契约保留并参与统计；Slice 4 起 FUNC-29 会真实产生该状态（入队后、B-12 执行前），
清理完成后文档转 `已作废` 并退出统计口径，故稳态下仍可能为 0。

## Slice 4 增补口径（需求 §5.2.6 / §2.2.7，yaml REP-06 与任务台账未建模）

yaml REP-06 的 C01~C06、11 结果列、排序与分页口径保持不变，增补以
`sourceRef=需求规格说明书-V9 §5.2.6` 显式溯源：

| 增补项 | 实现 | 溯源标记 |
| --- | --- | --- |
| 关键词扩为规范名称 OR 属性值 | `keyword` 对 `canonicalName` / `attributeValues` 任一 `includes` 命中 | `REP06_SUPPLEMENT_KEYWORD`（C06，LIKE + OR） |
| 链接类型标识 / 链接状态过滤 | 以「该对象为源且存在满足条件的链接」的 EXISTS 语义过滤；C07 只保留有**有效**链接的对象 | `REP06_SUPPLEMENT_PARAMETERS`（C07/C08） |
| 来源文档名称关键字 | `sourceDocKeyword` 对 `docName` `includes` 命中 | `REP06_SUPPLEMENT_PARAMETERS`（C09） |
| 顶部汇总两指标 | 对象实例数 / 有效链接实例数，基于**过滤后全量**，与分页无关 | `REP06_SUMMARY_METRICS` |
| 计算列：有效链接数与链接摘要 | 只数有效链接、按链接实例编码去重；摘要 `链接类型→目标规范名称`，`；` 分隔 | `REP06_SUPPLEMENT_LINK_AGG`、`REP06_LINK_SUMMARY_ARROW` / `SEPARATOR` |
| XLSX 双表 / CSV 单表导出 | XLSX = 对象主表 + 链接明细表；CSV 只导出对象主表（`linkRowCount=0`）；导出过滤后全量 | `REP06_EXPORT_FORMATS`、`REP06_EXPORT_SHEETS`、`REP06_CSV_SCOPE`、`buildXlsxWorkbook`（多表） |
| 每页 20 条、可选 20/50/100 | 默认 20，页大小切换后回到首页 | `REP06_PAGINATION`、`REP06_PAGE_SIZE_OPTIONS` |
| 模型名称 LEFT JOIN | 模型不存在时 `modelName` 落 `null`，查询与导出不失败 | `OntologyModelQueryPort` + `EmptyOntologyModelQueryPort` |
| 抽取 / 作废任务台账四态 | 复用 `PARSE_TASK_STATUSES`（待执行/执行中/成功/失败）；跳过落 `成功` + `skipReason` + 零计数 | `ExtractionTaskRecord`、`VoidTaskRecord`（需求 §2.2.7 增补，yaml 未建模该实体） |
| ABox 实例编码与状态 | `OBJ_` / `LNK_` 本地生成，状态只有 `有效` / `失效`（逻辑失效，不物理删除） | m1 `OBJECT_STATUSES` / `LINK_STATUSES`、INV-18 / INV-19 |

## Slice 5 增补口径（需求 §5.2.3，yaml REP-03 未建模）

| 增补项 | 需求口径 | 本切片实现 | 溯源标记 |
| --- | --- | --- | --- |
| 关键词覆盖范围 | 同时匹配技能标识与显示名称（yaml 仅 `displayName`） | `keyword` 去空格转小写后对 `skillKey`/`displayName` 任一命中 | `REP03_SUPPLEMENT_KEYWORD_FIELDS` |
| C05 是否被有效绑定 | 是/否 | `validAppCount > 0` 判真；界面层把「是/否」转布尔后传 Host | `REP03_SUPPLEMENT_HAS_VALID_BINDING` |
| C06 绑定应用 | 按应用编码筛选存在有效绑定的技能 | 只对**有效**绑定匹配 `appCode` | `REP03_SUPPLEMENT_BOUND_APP` |
| 第 11 结果列 绑定应用 | 有效绑定的应用名称去重聚合 | `boundAppNames` 去重列表，界面/导出以 `,` 连接；yaml 10 列原样保留在前 | `REP03_SUPPLEMENT_COLUMN`、`REP03_FULL_RESULT_COLUMNS` |
| 顶部汇总三指标 | 技能总数 / 已启用技能数 / 被有效绑定技能数 | 基于**过滤后全量**结果集，与分页无关 | `REP03_SUMMARY_METRICS` |
| XLSX / CSV 导出 | 导出过滤后全量（忽略分页） | 列序与中文表头取自契约；CSV 带 BOM + CRLF，XLSX 为合法 ZIP/OOXML；文件名取报表口径 | `REP03_EXPORT_FORMATS`、`REP03_EXPORT_SOURCE_REF` |
| 每页条数可选 | 默认 20，可选 20/50/100 | 界面与 Host 同一可选集 | `REP03_PAGE_SIZE_OPTIONS` |

## Slice D1-E 增补口径（SUPP-D1-EVO-01~04，yaml 七模型未建模）

| 编号 | 增补项 | 口径 | 溯源标记 |
| --- | --- | --- | --- |
| SUPP-D1-EVO-01 | 运行时制品 | 只从「已发布 + 可用」版本的冻结快照编译；含 O-R-R-A 全要素、抽取 Schema、操作/工具规格、权限映射、结构版本、内容摘要与血缘；摘要不含可变的发布状态 | `SUPP_D1_EVO_LEDGER`、`ONTOLOGY_RUNTIME_ARTIFACT_SCHEMA_VERSION` |
| SUPP-D1-EVO-02 | 演化标记与 EVO 规则 | 五个标记字段随元素定义保存并冻结进快照；省略保留、空对象清除；EVO-01/02/03 在落库前校验，失败整次保存回滚 | `ONTOLOGY_CHANGE_TYPES`、`ERROR_CODES.EVOLUTION_REF_INVALID` / `EVOLUTION_CYCLE` / `EVOLUTION_ALIAS_INVALID` |
| SUPP-D1-EVO-03 | 版本差异与影响分析 | 四类变更（新增/修改/废弃/重命名）；影响分析经跨域只读端口取知识库、实例与绑定，未装配段显式标注不可用；只给建议不自动迁移 | `ONTOLOGY_IMPACT_KNOWLEDGE_UNAVAILABLE_REASON`、`ONTOLOGY_IMPACT_AGENT_APP_UNAVAILABLE_REASON`、`ONTOLOGY_IMPACT_UNLABELED_RELEASE_ID` |
| SUPP-D1-EVO-04 | 增补工具面与制品导出 | 5 个 `ontology_*` 工具缺省不注册，组合包补丁置 `evolutionTools: true` 后共 12 个；制品导出为规范化 JSON 文本，不计入既有 REP-01 CSV/XLSX 清单 | `ONTOLOGY_EVOLUTION_TOOLS`、`ONTOLOGY_EVOLUTION_ACTIONS` |

四条增补的 `sourceRef` 均指向工单 10010。制品内嵌规则中 REF-01 / INV-01 / INV-16 / INV-17 / INV-04 / R-06
逐条溯源 `yaml/`；EVO-01~03 标注 `origin='增补'` + `supplementRef='SUPP-D1-EVO-02'`，不冒充 yaml 建模内容。

## Slice 7.5 增补口径（SUPP-EVAL-01~05，yaml 七模型未建模）

| 编号 | 增补项 | 口径 | 溯源标记 |
| --- | --- | --- | --- |
| SUPP-EVAL-01 | 可配置拒答策略与中文拒答原因 | 六类拒答原因（无依据/溯源不完整/绑定失效/越权/无可用发布版本/能力未装配）各配逐字中文文案；策略可配置 `requireProvenance` / `minCompleteness` / `allowDegradedGraph` / `refusalReasons`；判定为纯函数不改状态；缺省关闭时既有返回逐字不变 | `REFUSAL_REASONS`、`DEFAULT_ANSWER_POLICY`、`evaluateAnswerability` |
| SUPP-EVAL-02 | 运行时调用链证据字段与可选记录端口 | 每次工具调用记录工具/行为/角色/权限判定/成败与 11 类证据字段（ontologyReleaseId、schemaDigest、artifactDigest、appVersionId、sourceDocId、sourceChunkId、skillId、skillVersionNo、objectTypeKeys、ruleIds、actionKeys）及降级/拒答原因；取不到的进 `unavailableFields` 如实标注；端口缺省不装配，既有返回逐字不变 | `RUNTIME_TRACE_EVIDENCE_FIELDS`、`RUNTIME_TRACE_FIELD_LEDGER`、`RUNTIME_TRACE_PORT_KEY` |
| SUPP-EVAL-03 | 能力问题评测集与自动化运行器 | 30 条能力问题覆盖八类场景，进程内装配真实 Host 服务逐条执行，输出 JSON 与 Markdown 逐条明细报告到 `artifacts/output/evidence/`；报告不写入评测生成时间戳，状态与指标口径确定，业务编码按既有生成器原样记录 | `packages/testing/evals`、`capability-eval/v1` |
| SUPP-EVAL-04 | 未实现能力如实登记缺口并判 FAIL | D4 会话 `appVersionId`、D5 组合包能力撤销等未落地能力以可执行探针判 `FAIL_GAP`，登记 `gapOwner` 前置工单，不降低断言、不跳过用例、不以替代实现冒充 | `EVAL_CASES` CQ-20/29/30、`gapOwner` |
| SUPP-EVAL-05 | 评测发现的工具层缺口按最小改动补齐 | `ontology_element_save` 工具层原先丢弃 `ElementInput.evolution`，已与 `evolution_save` 共用同一解析口径并透传；未给 `evolution` 时保留原标记，既有调用方返回值逐字不变 | `parseEvolution`（`modeling/src/api/tools.ts`） |

五条增补的 `sourceRef` 均指向工单 10011；yaml 七模型与 V9 文档编号一律未改。
`appVersionId` 属 D4 会话能力，当前恒缺失并如实登记 `unavailableFields`，不以模型编码或发布编码冒充。

## Slice 7 决定与增补口径（D5-OPEN-01~05 / D5-SUP-01~02）

| 编号 | 口径 | 本切片实现 |
| --- | --- | --- |
| D5-OPEN-01 | 工单口径优先于规格 1.2.4 冲突项 | 以工单描述的行为与验收路径为准，冲突处不做双重语义 |
| D5-OPEN-02 | 组合包关键词与插件关键词双条件 AND | `PluginQueryService` 同时应用 `bundleKeyword` 与 `pluginKeyword`（均去空格忽略大小写） |
| D5-OPEN-03 | REP-05 第 12 列标签为「插件项启用状态」 | `REP05_COLUMN_LABELS.pluginEnabledStatus` 与界面/导出表头逐字一致 |
| D5-OPEN-04 | 组合包启用状态由 profile 推导，不新增独立动作 | `installStatus`/`enableStatus` 随安装与 profile 启用态投影，不设单独「启用组合包」行动点 |
| D5-OPEN-05 | D4「Agent 应用」功能块缺失 | 登记在 `ABSENT_FUNCTIONAL_BLOCKS`，不虚构 Agent 包名、不写入统一装配清单 |
| D5-SUP-01 | REP-05 顶部汇总指标 | 组合包总数 / 已安装组合包数 / 不兼容插件数，基于过滤后全量，与分页无关 |
| D5-SUP-02 | REP-05 导出与每页条数 | XLSX/CSV 导出过滤后全量；默认 20、可选 20/50/100、上限 100 |

Slice 7 已知边界登记：

- **REPORT 排序与激活去重 collation（N-02）**：REPORT 结果排序使用 `localeCompare(..., 'zh-Hans-CN')`（ICU 中文排序），
  激活投影去重按 `activationCode` 码点升序取首条；两者用途不同，不强行统一，跨环境排序表现以本口径为准。
- **CSV 公式注入边界（N-03）**：CSV 导出严格按 RFC4180 转义引号、逗号与换行，**不中和** `=`/`+`/`-`/`@` 开头的单元格内容；
  导出面向数据保真与下游系统消费，公式注入防护由消费端负责。
- **`PluginManagerPort` 同步契约（N-04）**：本切片端口为同步契约（`LocalPluginManagerMock` 同步实现）；
  真实 `dsh-plugin-manager` 异步桥接由 Slice 8 在宿主侧完成收敛后同步回传，届时再补异步适配层。
- **`auditFunctionalBlocks` 核对范围（N-06）**：`auditProfile` 对 manifest/profile 做单向包含核对（允许运行清单含共享包等额外项），
  工具数量取自 `ontologyHarness.plugin.tools` 声明值而非运行时注册回执；运行时实际注册数与注销清理由 `plugin.test.ts` 与 `e2e-demo` 核对。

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
4. 真实 DSH 装载（D1/平台基座）已由 `platform:smoke` 验证（7/7 PASS，自建 esbuild 工厂外壳被真实 Loader 接受）；
   但断言止于 HTTP 取回产物与启动图，**未在真实浏览器中执行渲染**；
   **D2 知识库插件的 Slice 3 基线已在隔离 profile 装载冒烟 10/10，Slice 4 的 16 工具冒烟尚未执行**（见上，真实全量装载属 Slice 8）。
   离线 HTML 渲染器为纯 TS 字符串渲染，不含浏览器事件绑定与真实前端框架。
5. `PERM-Q-06` 按 yaml/m5 登记在 ROLE-01 与 ROLE-02 两侧，Q-06 查询行为由 D2 知识库域落地（REP-06）。
6. 组合包实际包名为 `@ontology-harness/ontology-harness-bundle`，与验收文字里的
   `@ontology-harness/bundle-ontology-harness` 不一致；本切片保持既有包名不变，差异登记在组合包 README，待评审确认。

Slice 3 / D2 追加：

7. **本地 provider 都是确定性替身**：解析适配器只处理入库正文，不做真实 PDF 解码 / OCR / ASR；
   向量索引是本地词袋（中文按字切分）而非 embedding 模型；出站拉取从 `accessConfig` 的 `documents` 读取条目，
   不发真实 HTTP / OSS 请求。真实服务需按 `contracts/` 中的 provider 接口注入替换，业务链路无需改动。
8. **凭据密钥缺省是进程内临时密钥**（`ephemeral=true`），重启后旧密文不可解密；
   生产接入必须注入 `credentialSecret` 或 `ONTOLOGY_HARNESS_KB_SECRET`。
9. **解析任务无外部调度与自动对账**：任务已持久化，但推进需宿主调用 `kb_parse_task_run`
   （不带任务号即排空）或 `KnowledgeApi.drainParseTasks`；`执行中` 任务若进程中断不会自动回到 `待执行`，
   需宿主自行对账。`attemptCount` 只累加，不做自动重试上限判定。
10. **图谱增强检索是进程内投影实现**：`LocalGraphStoreProvider` 以有效对象实例为种子沿有效链接一跳扩展，
    不是真实图数据库；未注入图存储时默认 `UnavailableGraphRetrievalProvider` 恒不可用，
    检索结果带 `degraded` 与中文原因。B-06 知识库停用只发 `KNOWLEDGE_BASE_DISABLED` 事件，
    失效绑定/标记应用计数如实为 0（D4 未落地）。
11. **FUNC-10 级联不清向量索引**：知识库级作废直接置文档 `已作废` 并逻辑删除分块，
    不调用 `indexProvider.removeDocument`（单文档索引清理属 B-12 职责），真实向量库中的残留条目需宿主自行清理；
    检索出口按文档状态过滤，已作废文档不会被命中。REP-02 的 `deletingDocs` 只在 FUNC-29 入队后、B-12 完成前非 0。
12. **业务编码不可预测**（含时间戳 + 序列），演示与测试一律从返回视图取编码；
    宿主若需要稳定外部标识，应自行维护映射，不要依赖编码格式。
13. **向量索引与图投影都不持久化**：索引存于进程内 `LocalIndexStore`，图投影存于 `LocalGraphStoreProvider`；
    `JsonFileKnowledgeStore` 落盘知识库/数据源/文档/分块/解析任务/对象实例/链接实例/抽取任务/作废任务九类记录；
    重启后文档仍显示 `已索引`、分块与 ABox 可读，但检索命中与图投影为空。FUNC-08 只允许 `待解析`/`解析失败` 触发，
    `已索引` 文档无法经界面重新索引，生产接入须注入可持久化的 index provider 与图存储实现。

Slice 4 / D2 追加：

14. **抽取 provider 是确定性标注行解析**：`LocalRuleExtractionProvider` 只识别 `[对象]` / `[链接]` 标注行，
    不是 LLM 语义抽取；真实抽取需按 `contracts/extraction-provider.ts` 注入替换。
    Schema 只取 D1 **可用发布版本**的冻结快照，草稿期改动不影响已抽取实例。
15. **图存储只有 upsert、没有 delete**：失效经 upsert 覆盖为 `失效`，图存储始终镜像权威记录；
    不可用时跳过投影并发 `ONTOLOGY_EXTRACTION_DEGRADED`，ABox 仍落库，主链路不阻塞。
16. **R-01 缺省恒通过**：`AgentAppBindingQueryPort` 缺省为空实现（D4 未落地），
    因此有效应用能力绑定当前不会阻止 FUNC-10；这是显式降级而非遗漏，D4 接入后必须注入真实绑定查询。
17. **抽取与作废任务同样无外部调度与自动对账**（同第 9 条）：抽取任务在解析成功后由应用服务同一事务内自动续跑，
    作废清理需宿主调用 `kb_void_task_run`（不带任务号即排空）或 `drainVoidTasks`；
    `kb_extraction_task_run` / `drainExtractionTasks` 只作对账重试入口。
    终态任务不可重跑，`执行中` 任务进程中断后不会自动回到 `待执行`。
18. **Slice 4 的编译、测试、增量覆盖率与 16 工具装载冒烟尚未执行**：编码步只做文件编辑与 commit，
    结论以自测步证据为准，未通过前不宣称已验证。

Slice 5 / D3 追加：

19. **真实 DSH 装载与 `ctx.skills` 供料未在真机验证（BLOCKED）**：`@deepseek-ai/dsh@0.4.0-rc.2` 的
    `engines.node` 为 `^24.22.3 || >=26.13.1`，本胶囊 Node 为 v22.23.5，无法安装/启动真实运行时。
    D3 的 provider 注册、候选校验、rank 合并 precedence、`control.invalidate()` 与销毁注销结论
    全部来自 `bundle/skill-management/src/demo-host.ts` 的契约级替身（按上游源码形状对齐），
    **不替代真机结论**；平台 `skill-provider` 冒烟断言与真实全量装载验收待运行时满足后执行（Slice 8）。
20. **provider rank 350 是显式选定而非上游默认**：落在 filesystem 阶梯 300（项目目录）与 400（用户目录）之间，
    因此同名技能会被项目目录覆盖、并覆盖用户目录。该 precedence 已有用例固化；
    若产品口径要求平台库优先，需改 `ONTOLOGY_SKILL_PROVIDER_RANK` 并同步用例。
21. **B-06 缺省只发事件、计数如实为 0**：`EventOnlySkillBindingPort` 发 `SKILL_DISABLED`，
    失效绑定数与需重新发布应用数返回 0；`EmptySkillBindingQueryPort` 使 R-02 恒通过、REP-03 绑定统计恒 0。
    这是 D4 未落地的显式降级，Slice 6 必须注入真实端口，不实现 R-04 判定与 D4 落库。
22. **演示桩端口不落库**：`DemoSkillBindingQueryPort` / `DemoSkillBindingPort` 的绑定数据由演示显式设置，
    仅用于核对 R-02 两条阻断分支、REP-03 统计与 B-06 计数回传，重启即失；不得当作 D4 实现。
23. **技能正文不做真实文件系统落盘**：`instructionPath` 是符合 DSH 格式的逻辑路径，正文存于仓储记录；
    provider 对平台库内正文使用 `opaque` 资源基址而非伪造本地文件 URL。
    真实技能目录落盘与 DSH filesystem provider 的协同属后续切片。
24. **Slice 5 的编译、测试、增量覆盖率与装载冒烟尚未执行**：编码步只做文件编辑与 commit，
    结论以自测步证据为准，未通过前不宣称已验证。

Slice 7 / D5 追加：

25. **真实 DSH 运行时未真机验证**：`@deepseek-ai/dsh@0.4.0-rc.2` 要求 Node `^24.22.3 || >=26.13.1`，
    当前胶囊 Node 为 v22.23.5。D5 的 Host 装载、B-08 事件、plugin-manager 端口、JSON 持久化与 Client 控制器结论
    全部来自 `LocalPluginManagerMock` / 最小宿主替身 / 进程内网关；真实 `dsh-plugin-manager` 桥接、跨进程网关、
    Client 浏览器产物在宿主内的挂载与导航接线由 Slice 8 完成并验证，本切片不冒充真机结论。
26. **D4「Agent 应用」功能块缺失（D5-OPEN-05）**：仓库当前所有分支均无 Agent Host/Client/组合包，
    本切片不虚构包名、不将不存在的包写入 `platform/runtime-version.json`；待 D4 交付后补挂并扩展功能块核对。
27. **组合包启用状态由 profile 推导（D5-OPEN-04）**：不提供独立「启用/停用组合包」行动点；
    组合包卸载后置为未安装，其下插件项投影保留、启用配置复位未配置，其它组合包的用户覆盖不受影响。
28. **功能块契约桩种子不代表真实安装**：`createFunctionalBlockSeed()` 只用于核对独立启用/停用/卸载的组合包契约，
    数据均标注为契约桩，不表示真实 DSH 已安装本体建模/知识库/技能管理组合包。
29. **Slice 7 的编译、测试、增量覆盖率与装载冒烟尚未执行**：编码步只做文件编辑与 commit，
    结论以自测步证据为准，未通过前不宣称已验证。
30. **宿主作用域销毁清理与重复销毁幂等**：`plugin.ts` 通过 `ctx.effect` 注册清理，注销已注册的 `plugin_*` 工具并移除 `pluginExtension` 服务；
    该行为依赖宿主可选钩子 `tools.unregister` / `ctx.removeService`，最小宿主未提供时保持既有注册行为且装载不抛错。
    `demo-host.ts` 对非 `LocalPluginManagerMock` 的自定义端口显式抛 `TypeError`，不静默丢弃注入端口。

35. **YAML 往返不携带演化标记**：`exportYaml` / `importYaml` 仍按 yaml 七模型字段往返，
    演化标记只存于仓储与发布快照，导出再导入会丢失标记；如需 YAML 承载须先改 yaml（本切片不改）。
36. **制品只能从「可用」版本编译**：版本下线后历史制品不可再编译（差异与影响分析仍可比对），
    需长期留存的制品应在版本可用时导出落盘；`ui-demo` 已把导出文件写入输出目录。
37. **D4 应用绑定段恒为空**：`EmptyAgentAppOntologyBindingQueryPort` 使应用绑定影响段显式标注不可用、
    计数为 0，这是 D4 未落地的显式降级；Slice 6 注入真实端口后才有应用侧建议。
33. **Slice D1-E 的编译、测试与增量覆盖率已在自测步执行并通过**：`pnpm -r build` 10 包 Done、
    `pnpm test` 116 文件 / 1841 用例全绿、`pnpm demo:ui` 107/107，增量行 99.87% / 分支 95.88%
    （口径与逐文件明细见交付目录 `evidence/coverage-report.md`）；
    **真实 DSH 运行时的 12 工具装载冒烟仍未执行**，属 Slice 8。

Slice 7.5 / Eval 追加：

34. **Slice 7.5 的编译、测试、增量覆盖率与评测实跑尚未执行**：编码步只做文件编辑与 commit，
    结论以自测步证据为准；`pnpm build && pnpm eval:capability` 预期 27 PASS / 0 FAIL / 3 FAIL_GAP，
    未实跑前不宣称已验证。
35. **评测边界**：进程内装配真实 Host 服务与仓库既有确定性 provider，替身与未使用真实依赖逐条登记；
    不引入真实外部 LLM、真实图数据库与真机 DSH 运行时（rc.2 需 Node ≥24.22.3，本胶囊 v22.23.5 不满足）。
    D4（工单 10006）/ D5（工单 10007）未实现能力对应 CQ-20/29/30 登记为 `FAIL_GAP`，**绝不伪造 PASS**。
36. **调用链可观测口径**：`appVersionId` 当前恒缺失并进 `unavailableFields`；报告不写入评测生成时间戳，
    但发布/文档/分块/技能等业务编码由既有生成器按进程时钟生成并原样记录，逐字节比对需排除业务编码。
37. **SUPP-EVAL-05 工具层修复**：`ontology_element_save` 现透传 `evolution`（与 `evolution_save` 同解析口径），
    未给时保留原标记；YAML 往返仍不携带演化标记（同第 25 条），导出再导入仍会丢失标记。
