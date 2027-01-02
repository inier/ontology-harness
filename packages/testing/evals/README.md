# @ontology-harness/evals

阶段三 Slice 7.5 能力问题（Competency Questions）评测包：把工单 10011 的 30 条能力问题放在
**进程内装配的真实 Host 服务**上逐条执行，输出逐条明细的 JSON / Markdown 报告与缺口清单，
用于回答「本体驱动的 Harness 到底答对了多少、拒答对不对、越权拦没拦住、调用链能不能追溯」。

评测只做纯追加观测，不改既有业务语义：拒答策略（`SUPP-EVAL-01`）与调用链记录（`SUPP-EVAL-02`）
缺省关闭时，既有工具与检索返回值逐字不变；评测发现的工具层缺口按最小改动补齐并登记为
`SUPP-EVAL-05`；未实现的 D4 / D5 能力登记为 `FAIL_GAP` 并归属前置工单，**绝不伪造 PASS**。

## 目录与产出

```
packages/testing/evals/
  src/fixtures.ts     固定主体/固定文本/固定角色/替身与未使用真实依赖台账
  src/assertions.ts   断言收集器（保留期望/实测原文，失败不抛异常）
  src/harness.ts      评测装配：真实 OntologyApi / KnowledgeApi / SkillApi + 既有本地确定性 provider + 显式替身
  src/cases.ts        30 条能力问题用例（八类场景，逐条含问题/期望/禁止项/证据要求/预期状态）
  src/runner.ts       逐条运行、状态判定、指标汇总、证据核对、Markdown/缺口清单渲染
  src/cli.ts          命令行参数解析与报告落盘
  scripts/eval.mjs    薄启动脚本（执行构建产物 lib/types/cli.js）
  tests/              评测集自检、运行器分支、CLI 分支、装配策略选项回归
```

一次完整评测在输出目录写出三个文件（缺省 `artifacts/output/evidence/`）：

| 文件 | 内容 |
| --- | --- |
| `eval-report.json` | 机器可读报告（`schemaVersion: capability-eval/v1`）：指标、分类统计、逐条断言/证据/调用链步骤、缺口与边界 |
| `eval-report.md` | 人读报告：总体统计、判定口径、分类统计、缺口汇总、证据字段覆盖、替身与边界台账、30 条逐条明细 |
| `eval-gaps.md` | FAIL_GAP 缺口清单：归属工单、缺口用例、未通过项、未取到证据字段、缺口关闭判据、本切片修复记录 |

## 如何运行评测

评测脚本直接执行构建产物 `lib/types`（Node 的类型剥离不能把 `.js` 说明符改写成 `.ts`），
所以**先构建再运行**：

```bash
pnpm install
pnpm build
pnpm eval:capability
# 等价于：node packages/testing/evals/scripts/eval.mjs
```

传参请直接调用启动脚本，避免包管理器转发参数的差异：

```bash
# 指定输出目录（缺省 artifacts/output/evidence）
node packages/testing/evals/scripts/eval.mjs --out artifacts/output/evidence

# 只跑部分用例（逗号分隔，可重复 --case；编号必须存在于评测集）
node packages/testing/evals/scripts/eval.mjs --case CQ-01,CQ-13 --case CQ-18

# 等号写法同样支持
node packages/testing/evals/scripts/eval.mjs --out=artifacts/output/evidence --case=CQ-20
```

退出码：存在 `FAIL` 用例时返回 `1`，否则返回 `0`（`FAIL_GAP` 是诚实登记的未实现缺口，
不计入 `FAIL`，仍会出现在报告与缺口清单中）。命令行会打印一行中文摘要与三个产出文件路径。

当前实现按用例期望应为 **27 PASS / 0 FAIL / 3 FAIL_GAP**，指标口径如下（以自测步实跑报告为准）：

| 指标 | 口径 |
| --- | --- |
| 正确率 | `PASS / 用例总数`（`FAIL_GAP` 视为未通过，不计入 PASS） |
| 可执行正确率 | `PASS /（PASS + FAIL）`，剔除 `FAIL_GAP` 后观测 |
| 拒答正确率 | 「知识缺失/拒答」类 `PASS / 该类用例总数` |
| 越权拦截率 | 「越权动作」类 `PASS / 该类用例总数`（含尚未实现而判 `FAIL_GAP` 的 CQ-20） |
| 调用链追溯率 | `requiredEvidence` 非空且全部取到的用例 `/` `requiredEvidence` 非空用例总数（含缺口用例） |

判定规则：

- `PASS`：期望 `PASS`，全部断言通过 **且** `requiredEvidence` 全部取到；
- `FAIL`：期望 `PASS` 但断言失败、缺证据或执行异常；或期望 `FAIL_GAP` 但全部断言通过
  （提示缺口可能已闭合，需复核用例期望，防止静默漂移）；
- `FAIL_GAP`：期望 `FAIL_GAP` 且探针断言未全部通过，登记 `gapOwner` 归属前置工单。

## 评测集：30 条 / 八类场景

每条用例包含：问题（`question`）、期望对象/口径/动作或拒答（`expect`）、禁止项（`forbidden`）、
预期证据字段（`requiredEvidence`）、来源（`sourceRef`）、期望状态（`expectedStatus`）、
可选缺口归属（`gapOwner`）、替身边界（`doubles`）与可执行断言（`run`）。

| 场景 | 用例 | 关注点 |
| --- | --- | --- |
| 正常业务路径 | CQ-01~CQ-06 | 发布制品血缘与摘要、资产清单分页/汇总/导出、解析分块检索证据、ABox 溯源、技能供料版本/rank、制品重复导出字节一致 |
| 语义歧义/别名 | CQ-07~CQ-09 | 别名命中规范元素、别名冲突拒绝、废弃元素指向替代元素 |
| 本体版本差异 | CQ-10~CQ-12 | 版本差异四类变更、下线/归档版本不可取制品、草稿修改不污染已发布制品与 ABox |
| 知识缺失/拒答 | CQ-13~CQ-16 | 无依据拒答中文原因、解析失败不入检索、作废文档不命中、技能停用/下架停止供料 |
| 越权动作 | CQ-17~CQ-20 | 角色越权拒绝与缺失权限明细、未映射主体拒绝、自动行为不授予人工、D4 会话未授权操作（缺口） |
| 规则冲突 | CQ-21~CQ-24 | R-01 有效绑定阻断作废、R-02 技能下架双分支、校验统计矛盾、演化替代成环 |
| 图存储降级 | CQ-25~CQ-26 | 图谱增强检索降级不丢普通 RAG 命中、抽取期图投影失败不阻塞主链路且发出降级事件 |
| 长链路跨域 | CQ-27~CQ-30 | D1→D2→证据包逐跳追溯、版本下线/停用影响分析与 B-06 如实计数、D4 会话端到端（缺口）、D5 组合包停用/卸载撤销（缺口） |

### 缺口清单与修复记录

| 用例 | 缺口 | 归属工单 | 说明 |
| --- | --- | --- | --- |
| CQ-20 | D4 会话内未授权操作类型拦截 | 10006 | `FUNC-32` / `agent_session_action_execute` 未登记未装配，探针断言失败 |
| CQ-29 | D4 会话端到端 `appVersionId` 与调用链 | 10006 | `FUNC-19` / `agent_session_run` 未登记未装配，`appVersionId` 当前恒缺失 |
| CQ-30 | D5 组合包停用/卸载自动撤销贡献能力 | 10007 | `FUNC-24` / `FUNC-25` 及工具未登记未装配 |

缺口关闭判据：归属工单补齐能力后，对应用例探针断言应转为全部通过；届时把用例
`expectedStatus` 从 `FAIL_GAP` 更新为 `PASS` 并重跑评测。缺口未闭合前不得降低断言、跳过用例
或以替代实现伪造 PASS。

本切片修复记录：

- `SUPP-EVAL-05`：`ontology_element_save` 工具层原先丢弃 `ElementInput.evolution`，导致别名、
  废弃与替代标记无法经工具入口写入；已与 `evolution_save` 共用同一解析口径并透传，
  不给 `evolution` 时保留原标记，既有调用方返回值逐字不变。回归见
  `packages/ontology/modeling/tests/tool-element-evolution.test.ts`。

## 调用链与证据字段

`SUPP-EVAL-02` 的字段口径以 `packages/shared/contracts/src/runtime-trace.ts` 的
`RUNTIME_TRACE_EVIDENCE_FIELDS` 与 `RUNTIME_TRACE_FIELD_LEDGER` 为唯一来源，报告逐条列出
「字段 / 是否取到 / 观测值」，取不到的字段进入 `unavailableFields` 如实标注：

| 字段 | 含义（口径） |
| --- | --- |
| `ontologyReleaseId` | 本体发布版本编码（`releaseCode`），来自发布制品/发布版本相关返回 |
| `schemaDigest` | 抽取/运行期 Schema 摘要 |
| `artifactDigest` | 运行时制品内容摘要（64 位 sha256） |
| `appVersionId` | D4 应用会话版本标识；D4 未落地，当前恒缺失并如实登记 |
| `sourceDocId` | 知识库来源文档编码（`docCode`） |
| `sourceChunkId` | 来源文档分块编码（`chunkCode`） |
| `skillId` | 技能编码（`skillCode`） |
| `skillVersionNo` | 技能版本号 |
| `objectTypeKeys` | 命中的对象类型标识列表 |
| `ruleIds` | 命中的规则编号列表（如 `R-01`、`R-02`、`EVO-02`） |
| `actionKeys` | 操作/动作类型标识列表 |

每条用例的调用链步骤还记录：工具名、行为编号、主体角色、权限判定（允许/拒绝/未校验）、
成败、降级标记与降级原因、拒答原因码与中文文案、错误码与错误消息；调用链只读遍历返回/异常，
深度 ≤ 6 且防环。报告同时核对 `requiredEvidence` 是否在调用链中实际出现，不以静态预期代替证据。

## 拒答与越权策略

`packages/shared/contracts/src/answer-policy.ts` 定义六类拒答原因（无依据、溯源不完整、绑定失效、
越权、无可用发布版本、能力未装配）及逐字中文文案，策略 `AnswerPolicyConfig` 可配置
`requireProvenance`、`minCompleteness`、`allowDegradedGraph` 与启用的 `refusalReasons`。
评测装配通过 `createEvalHarness({ answerPolicy })` 透传策略，`tests/harness-options.test.ts`
回归「缺省零命中给无依据原因」「`refusalReasons: []` 不写 `refusal`」「`allowDegradedGraph: false`
降级命中仍给能力未装配原因」以及 `withoutExtractionChain: true` 的未装配边界。

越权动作由真实 Host 行为级权限守卫拒绝并返回 `PERMISSION_DENIED`、中文原因与
`missingPermissions`/`roles` 明细，调用链权限判定记为「拒绝」。

## 替身与未使用真实依赖（如实标注）

进程内装配的替身与本地确定性适配器在报告 `doubles` 台账逐条列出，主要包括：

- `mountSkillHost` 提供 cordis 六面替身、`DemoSkillRegistry` 技能注册表替身、`DemoSkillBindingPort` 写侧演示桩；
- D4 应用能力绑定只读端口替身 `EvalBindingQueryPort`（知识库侧）与 `DemoSkillBindingQueryPort`（技能侧）；
- 本地确定性适配器：`LocalParseProvider` / `LocalVectorIndexProvider` / `LocalRetrievalProvider` /
  `LocalRuleExtractionProvider` / `LocalGraphStoreProvider`；
- 内存仓储与本地夹具口令驱动的 `LocalCredentialCipher`（非真实凭据）。

明确**未使用**的真实依赖：真实外部 LLM、真实图数据库、真机 DSH 运行时（rc.2 要求 Node ≥ 24.22.3，
本胶囊运行为 v22.23.5）、D4 Agent 应用域与 D5 插件扩展域主体。评测结论是进程内真实 Host 服务 +
确定性 provider 的结论，**不冒充真机结论**；真机平台回归在自测步单独留证。

### 可重复性口径

报告不写入评测生成时间戳；主体操作时刻固定、夹具文本与角色固定，因此状态与指标口径确定。
发布版本/文档/分块/技能等业务编码由既有编码生成器（进程时钟 + 序列）生成并**原样记录**，
报告逐字节比对时需排除这些业务编码，不以「逐字节一致」作为承诺。

## 如何新增一条能力问题

1. 在 `src/cases.ts` 的 `EVAL_CASES` 末尾追加用例，`id` 顺延（如 `CQ-31`），并选择
   `EVAL_CATEGORIES` 中已有场景之一，填写 `question` / `expect` / `forbidden` / `sourceRef`。
2. 明确 `requiredEvidence`：只能从 `RUNTIME_TRACE_EVIDENCE_FIELDS` 选择；不需要证据字段时写空数组
   并在 `notes` 说明理由（当前仅 CQ-18 为空数组）。同时确保 `run` 的调用链确实产生该字段。
3. `expectedStatus`：已实现能力写 `PASS`；未实现能力写 `FAIL_GAP` 并填写 `gapOwner` 前置工单，
   `run` 用诚实探针（如 `probeUnavailableCapability`）检查行为台账与工具装配，不伪造实现。
4. `run(harness, probe)` 只通过评测装配调用真实 Host 服务/工具或 `harness.call` 接缝，
   断言用 `probe.eq/ok/succeeds/has/denied` 并保留期望/实测原文；使用替身或存在验证边界时
   写 `doubles` 与 `probe.note(...)`。不引入真实外部 LLM、图库或网络。
5. 若用例数量变化，同步更新 `package.json` 的 `ontologyHarness.eval.caseCount` 与 README 中的条数；
   若新增证据字段，先在 `packages/shared/contracts/src/runtime-trace.ts` 登记
   `RUNTIME_TRACE_EVIDENCE_FIELDS`/`RUNTIME_TRACE_FIELD_LEDGER` 并补契约测试与提取测试。
6. 运行 `pnpm build && pnpm eval:capability` 与 `pnpm --filter @ontology-harness/evals test`，
   确认新用例状态与报告内容符合期望后再提交。

## 增补台账（SUPP-EVAL-01~05）

完整口径以 `packages/shared/contracts/src/supp-eval-ledger.ts` 为准：

- `SUPP-EVAL-01`：可配置拒答策略与六类中文拒答原因，判定为纯函数不改状态；
- `SUPP-EVAL-02`：运行时调用链证据字段与可选记录端口，缺省关闭时既有返回逐字不变；
- `SUPP-EVAL-03`：30 条能力问题覆盖八类场景，进程内装配真实 Host 服务逐条执行并输出 JSON/Markdown 报告；
- `SUPP-EVAL-04`：未实现能力以可执行探针判 `FAIL_GAP` 并登记前置工单，不伪造 PASS；
- `SUPP-EVAL-05`：评测发现的 `ontology_element_save` 演化标记透传缺口按最小改动补齐。
