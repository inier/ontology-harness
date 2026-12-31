# @ontology-harness/skill-management

技能管理域（AGG-SKILL / AGG-SKILL-SOURCE）DSH **Host 插件包**。阶段三 Slice 5 / D3 端到端切片交付
「技能来源登记 → 导入/安装技能与版本 → 调用策略 → 启用/停用（B-06 联动）→ 下架（R-02 准入）→
删除已下架 → Q-03/REP-03 技能目录与绑定情况查询导出」核心链路，并把本平台技能库接入 DSH
`ctx.skills`，使模型与用户在真实会话中可发现、可调用这些技能。

- 插件标识：`skill-management`（`package.json` 的 `dsh.plugin`）
- 服务键：`skillsManagement`（`ctx.provide`）
- 工具：9 个（`ctx.tools.register`）
- 自定义 SkillProvider：**恰好一个**，名称 `ontology-harness-skills`（`ctx.skills.registerProvider`）
- 只依赖 `@ontology-harness/contracts`，不依赖 DSH 核心源码，不依赖 D1/D2/D4 Host 包，
  不复制 code-paas / jonex / DSH 代码。跨域能力只经契约端口注入（见「跨域端口」）。

## 能力与行为映射

| 行为 | 名称 | 入口方法 | 工具 | 权限 |
| --- | --- | --- | --- | --- |
| FUNC-12 | 登记/维护技能来源 | `saveSkillSource` / `toggleSkillSource` / `listSkillSources` | `skill_source_save`、`skill_source_toggle` | PERM-FUNC-12 |
| FUNC-13 | 导入/安装技能 | `importSkill` / `listSkills` / `getSkillDetail` | `skill_import` | PERM-FUNC-13 |
| FUNC-14 | 配置技能调用策略 | `setSkillPolicy` | `skill_policy_set` | PERM-FUNC-14 |
| FUNC-15 | 启用/停用技能 | `toggleSkill` | `skill_toggle` | PERM-FUNC-15 |
| FUNC-16 | 下架技能 | `removeSkill` | `skill_remove` | PERM-FUNC-16 |
| FUNC-30 | 删除已下架技能 | `deleteSkill` | `skill_delete` | PERM-FUNC-30 |
| Q-03 | 查询技能目录与绑定情况 | `querySkillCatalog` / `exportSkillCatalog` | `skill_catalog_query`、`skill_catalog_export` | PERM-Q-03 |
| B-06 | 失效应用能力绑定（LJ-08） | `toggleSkill` 停用分支内，经 `SkillBindingPort` | — | 无（`requiredPermissions` 为空） |

角色：`ROLE-03` 技能管理员（7 项权限，FUNC-12/13/14/15/16/30 + Q-03）、
`ROLE-04` Agent 应用管理员（本切片只授予 PERM-Q-03，用于查看技能被绑定情况）、
`ROLE-AUTO-03` 应用装配器（PERM-B-06）。权限守卫在事务外执行，
`DomainError.message` 为 yaml `violationMessage` 中文原文。

## 目录结构

```
src/
  api/          应用服务编排、权限守卫、工具注册与 lossless-JSON 出口规范化、视图映射、Client 网关适配
  models/       技能/技能来源/技能版本记录 + 状态机迁移表与可操作状态集合
  rules/        REF-10/11、INV-11/12、R-02 判定 + DSH 技能格式校验（名称语法、描述长度、指令路径）
  repository/   仓储接口 + 内存实现 + JSON 文件实现（事务快照回滚、tmp+rename 原子落盘）
  services/     来源服务、技能服务（导入/策略/启停/下架/删除）、REP-03 查询导出、共用取数与分页
  integrations/ 技能文件解析与规范化渲染、目录变更信号、唯一 SkillProvider 实现与注册
  dtos/         入参 DTO 与 ActorContext
  plugin.ts     DSH Host 插件入口（ctx.provide + ctx.tools + ctx.skills + ctx.effect）
```

## 状态机

技能：`已登记 → 已启用 ⇄ 已停用`；`已登记 / 已启用 / 已停用 → 已下架`，`已下架` 为终态。
同态迁移放行（重复启用/停用不报错），非法迁移抛 `INVALID_STATE_TRANSITION`。

- 可追加版本、可配置调用策略：`已登记 / 已启用 / 已停用`（yaml FUNC-13/FUNC-14 前置）。
- 可下架：同上三态且 R-02 通过；`已下架` 不可重复下架。
- 可删除：仅 `已下架`，逻辑删除技能并级联逻辑删除其全部版本（`cascadeDelete: true`）。
- 技能来源：`启用 ⇄ 停用`，新建默认 `启用`；维护来源不改状态。

`enabledAt` 只在启用动作写入，停用保留原值（不清空，便于对账最近一次启用时间）。

## DSH 技能接入（硬要求 B）

`apply` 内向 `ctx.skills` **注册一次** `registerProvider(create)`，provider 名称固定
`ontology-harness-skills`（不使用上游保留名 `runtime`），返回的 disposer 同时退订目录信号并注销注册。

- **list/get 契约**：`list(options)` 返回 `{ candidates, complete: true }` 观测对象；
  `get(candidate, options)` 按 `locator = { skillCode, versionRecordCode }` 定位当前版本正文，
  返回含 `content` 的定义；locator 畸形、属于其他技能或指向已被替换的旧版本时返回 `undefined`。
  `control.signal` 已 abort 时 `list` 返回 `{ candidates: [], complete: false }`、`get` 返回 `undefined`；
  调用方 `options.signal` 已 abort 时按上游口径 `throwIfAborted()`。
- **可发现口径**：仅「已启用」技能 + 其来源为「启用」+ 存在当前版本（INV-12）才进入目录。
  停用来源等于切断该来源的技能供给；已登记/已停用/已下架/已删除技能不出现在 `ctx.skills`。
- **rank 与合并 precedence**：显式 `rank = 350`。上游 filesystem 六档为
  项目 `.dsh` 100 / 项目 agents 200 / 自定义 300 / 用户 `.dsh` 400 / 用户 agents 500 / 内置 600，
  上游按 `rank` 升序 → provider 注册顺序 → provider 内顺序合并、同名首个胜出。
  因此**项目目录与自定义目录的同名技能压过本体技能库（100/200/300 < 350）**，
  而用户目录、用户 agents 与内置技能让位本体技能库（400/500/600 > 350）。350 是本切片显式裁决的插入位。
- **变更即失效**：每个成功写事务提交后 `SkillCatalogSignal.notify()` → `control.invalidate()`，
  宿主 revision 递增、目录缓存清空并广播 `skills/change`。失败事务不通知，避免回滚后误刷宿主缓存。
- **四种调用策略**映射上游双布尔：`模型与用户均可调用` → `{true,true}`、`仅模型调用` → `{true,false}`、
  `仅用户调用` → `{false,true}`、`均不可调用` → `{false,false}`；策略变更同时重写技能文件的
  `disable-model-invocation` / `user-invocable` 键，使平台库与技能文件正文口径一致。
- **技能格式**：技能标识为 kebab-case（`^[a-z0-9]+(?:-[a-z0-9]+)*$`），描述长度上限取上游
  `DEFAULT_CATALOG_DESCRIPTION_MAX_LENGTH = 500`（按码点计数），指令路径为 `<技能标识>/SKILL.md`
  或 `<技能标识>.md`，缺省前者。导入期校验之外，provider 侧再挡一次非法名称/超长描述的存量条目，
  避免单条脏数据让宿主抛 `SKILL_INVALID_DEFINITION` 导致整个目录读取失败。
- **不填 `path`**：技能正文存于平台库内，没有上游 filesystem 要求的绝对文件路径，
  故候选用 `resourceBase: { kind: 'opaque', description: '本体技能库来源「…」（类型）' }`，
  并在 `metadata` 中给出 `skillCode / sourceCode / currentVersionNo / instructionPath / skillStatus` 等溯源字段。
- **生命周期**：`ctx.effect(function* () { yield dispose }, 'skill-management skill provider')`
  按上游 `skill-filesystem` 口径回收注册；provider 自身也在 `control.signal` 的 `abort` 上退订，
  因此宿主未提供 `effect` 时不会泄漏订阅。
- **不建第二套技能运行时**：本包不实现技能装载/匹配/执行循环，只作为 provider 供料，
  技能目录、合并与调用完全由 DSH `ctx.skills` 负责。

### rc.2 契约取证方式

`ctx.skills` 的注册/失效/校验/合并语义与技能文件 frontmatter 语法，均以只读方式核对已发布的
`@deepseek-ai/dsh-skill@0.4.0-rc.2`、`dsh-skill-filesystem`、`dsh-tool-skill` 包源码后落契约与用例；
`tests/fake-skill-registry.ts` 是按该口径手写的宿主替身（同步 `registerProvider`、保留名拒绝、
存活注册才生效的 `invalidate`、候选校验、rank 合并、revision 缓存与 `skills/change`）。
**这是契约级证据，不等于真实运行时验收**（见「验证状态」）。

## 技能文件解析与规范化（有意偏离上游）

上游 `skill-filesystem` 要求技能文件必须带 YAML frontmatter 且含 `name` / `description`，
缺失则直接忽略该文件。本平台允许用户导入**纯 Markdown 正文**（UI 原型 S12 的指令内容是多行文本框），
故：

- `parseSkillDocument` 容忍无 frontmatter（整段视为正文，调用策略取上游默认双 `true`）；
- 落库前一律经 `renderSkillDocument` 规范化，补齐 `name` / `description` 与策略开关，
  使平台库中的技能文件本身是上游可识别的合法技能文件；
- frontmatter 语法与上游对齐：单行 `---` 分隔、`disable-model-invocation` / `user-invocable` 规范键、
  布尔接受 `true/false`、`1/0`、`yes/no`、`on/off`（大小写不敏感），
  旧版键 `disableModelInvocation` / `modelInvocable` / `userInvocable` 一律拒绝并提示规范键；
- 未识别的 frontmatter 行（如 `metadata:` 及其缩进子键、注释）逐字保留，改策略不丢导入方元数据；
- 导入时若 frontmatter 的 `name` / `description` 与入参不一致则报错，避免库内两套标识。

## 版本语义

`importSkill` 按 `skillKey` 判定：不存在则新建技能（状态 `已登记`，策略取技能文件 frontmatter），
存在则追加版本。两种模式都写入新版本记录并把旧当前版本降级，保证 INV-12「有且仅有一个当前版本」；
版本号在同一技能下唯一（INV-11），重复导入在同一事务内回滚。

- 追加版本**只切换 `currentVersionNo`**，不覆盖 `displayName` / `skillDescription` / `invocationPolicy`
  （yaml FUNC-13 后置条件只声明当前版本变更）。
- 追加版本拒绝跨来源：同一 `skillKey` 已登记在其他来源下时报错，避免技能标识归属漂移。
- `已下架` 技能不允许追加版本；来源为 `停用` 时不允许导入。

## 跨域端口

| 端口 | 方向 | 用途 | 缺省实现 |
| --- | --- | --- | --- |
| `SkillBindingPort` | 写（事件） | FUNC-15 停用触发 B-06 / LJ-08 | `EventOnlySkillBindingPort`：发 `SKILL_DISABLED` 事件并返回零计数 |
| `SkillBindingQueryPort` | 读 | R-02 下架准入、REP-03 绑定统计与绑定应用列 | `EmptySkillBindingQueryPort`：恒空列表 |

两个端口都定义在 `@ontology-harness/contracts`，与 D2 的 `AgentAppBindingQueryPort` 是**并列兄弟接口**，
不改动 D2 既有签名。B-06 在同一事务内调用，联动失败整体回滚且不通知目录信号。

R-02 阻断条件：存在 `bindingType='技能'` 且 `bindingTargetKey=skillCode` 的绑定，
且该绑定 `bindingStatus='有效'`，或其应用 `appStatus='已发布'` 且 `refHealthStatus='需重新发布'`。
提示语为 yaml 原文「请先解除应用能力绑定或重新发布应用后再下架技能」。

## REP-03 查询与导出

`querySkillCatalog` 逐字实现 yaml REP-03 的 C01~C04、10 结果列、
按 `bindingTargetKey` 预聚合（`COUNT_DISTINCT appCode` 分别统计有效/失效应用数）、
`validAppCount DESC, skillCode ASC` 排序与 20/100 分页；
需求 V9 §5.2.3 的增补以 `REP03_SUPPLEMENT_*` 显式登记并标注来源：
C05 是否被有效绑定、C06 绑定应用编码、关键词覆盖 `skillKey` 与 `displayName`、
第 11 列「绑定应用」（去重后按名称排序）、三项顶部汇总、20/50/100 可选每页条数。
汇总基于**过滤后全量结果集**，与分页无关；导出行数同样等于全量行数，格式仅支持 XLSX 与 CSV。
CSV 为 RFC4180 + UTF-8 BOM + CRLF；XLSX 为最小 OOXML（inlineStr）+ 自写 ZIP，零第三方依赖
（写盘器与 D2 同构，逐字复用）。来源名称走左连接，来源被删除时落 `null` 而非空串。

## 持久化

- `createMemorySkillStore()`：内存仓储，事务用快照 / 还原实现回滚。
- `createJsonFileSkillStore(dataFile)`：JSON 文件仓储，事务提交后 `tmp + rename` 原子落盘，
  默认路径 `data/skill-management.json`（相对进程工作目录），与组合包 `cordis.patch.yml` 的
  `config.dataFile` 一致。技能、来源、版本三张表同库同事务，重载后状态一致。

## 使用

```ts
import {
  SkillApi,
  createMemorySkillStore,
  createSkillCatalogSignal,
  createSkillClientGateway,
  createSkillPlugin,
  registerOntologySkillProvider,
  discoverableSkillEntries,
} from '@ontology-harness/skill-management';

const store = createMemorySkillStore();
const catalogSignal = createSkillCatalogSignal();
const api = new SkillApi(store, { catalogSignal });
const gateway = createSkillClientGateway(api, { actorId: 'admin', roles: ['ROLE-03'] });
// 宿主侧：把平台技能库接入 ctx.skills（插件 apply 内已自动完成，此处示意手动装配）
const dispose = registerOntologySkillProvider(ctx.skills, () => discoverableSkillEntries(store), catalogSignal);
```

作为 DSH 插件装载时由 `createSkillPlugin(config)` 构造，`runtimeConfig` 覆盖构造期配置；
事件通道优先级为 `config.events` → `ctx.emit` → 内存收集器。
`SkillPluginConfig`：`dataFile`、`store`、`actor`、`events`、`bindingPort`、`skillBindingQueryPort`。

插件形状按上游真实 seam 对齐（与 D1/D2 同构）：模块导出 `inject = ['tools', 'skills']`
（cordis 据此注入服务，不声明则 `ctx.tools` / `ctx.skills` 不被注入、工具与 provider 注册静默失效）；
包根入口 `dist/index.js` 的 `default` 即插件对象（`export *` 不转发 default，缺该行会被
`registry.plugin` 判 `invalid plugin`、entry 不激活）；工具带 `output { schema, render }` 与异步 `execute`；
注册完成后经 `ctx.logger.info` 输出**两条回执**（全部工具名 + provider 名称）供启动日志核验。
`ctx.tools` / `ctx.skills` 缺失时保持容忍语义（不抛错、不注册、不回执），以支持纯服务装载。

## 工具输出契约（宿主 lossless-JSON）

宿主 `dsh-util-values.walkJsonValue` 对 `undefined` 返回 `void 0`，且要求对象/数组是普通原型、
数字有限且非 `-0`；`dsh-tools.snapshotToolValue` 据此抛 `INVALID_TOOL_OUTPUT`，整棵返回值被拒。
视图映射恒列出可选键（`remark` / `enabledAt` / `instructionPath` / `changeNote`），未设置时值为 `undefined`，
因此 `adaptSkillTool` 在 **`execute` 出口**统一递归规范化：`undefined` 值键省略，数组逐元素递归，
`null` / `false` / `0` / `''` 等已定义值逐字保留，不修改入参与仓储记录。
`render` 走 `JSON.stringify` 会天然丢弃这些键，**渲染正常不代表 execute 合规**。
REP-03 导出的 `content` 是 `Uint8Array`，非普通原型同样被宿主拒绝，故出口转成普通数字数组
（字节值与顺序逐字不变）；同进程 `handler` 与 Client 网关仍返回 `Uint8Array`，公共签名未变。
契约用例一律经 `execute` 断言（`tests/tool-output-contract.test.ts`）。

## 非目标（后续切片）

- B-06（LJ-08）应用能力绑定落库与「应用需重新发布」标记属 D4 / Slice 6：本包只经 `SkillBindingPort`
  发事件并返回零计数，R-02 / REP-03 所需绑定数据经 `SkillBindingQueryPort` 注入，缺省为空实现。
- D1 模型域、D2 知识库域、D4 Agent 应用域、D5 本体建模主实现不在本切片。
- 真实 DSH 运行时全量装载与浏览器验收属 Slice 8；账号体系、多租户、审批流不在本切片。
- 不重建 DSH 技能运行时，不修改 DSH 核心（C-01）。

## 有意偏离与增补登记

| 项 | 口径 | 理由 |
| --- | --- | --- |
| provider `rank = 350` | 插在自定义目录 300 与用户 `.dsh` 400 之间 | 项目内技能文件是更近的工程约定，应压过平台库；平台库应压过用户级与内置兜底 |
| 纯 Markdown 可导入 | 落库前规范化补齐 frontmatter | UI 原型 S12 指令内容为自由文本；规范化后仍满足上游「必须有 frontmatter」的硬约束 |
| provider 不填 `path` | 改用 `resourceBase: { kind: 'opaque' }` | 正文权威副本在平台库内，伪造绝对文件路径会让上游按不存在的文件解析相对资源 |
| 追加版本不改名称/描述/策略 | 只切换 `currentVersionNo` | yaml FUNC-13 后置条件只声明当前版本变更；策略由 FUNC-14 专责 |
| 跨来源追加版本被拒绝 | 同一 `skillKey` 归属单一来源 | `skillKey` 全局唯一，允许跨来源追加会让来源停用无法切断供给 |
| 停用保留 `enabledAt` | 不清空 | 该字段语义是最近一次启用时间，清空会丢失对账依据 |
| 来源停用即从目录消失 | 不改技能自身状态 | 需求 §3.6.1 来源停用是供给侧开关，与技能启停是两个正交维度 |
| provider 侧二次校验名称/描述 | 非法条目跳过而非抛错 | 单条存量脏数据不应让宿主整个技能目录读取失败 |
| R-02 以 `PRECONDITION_FAILED` 出口 | 规则自身保留 `R02_NOT_PASSED` 供判定侧区分 | 与 FUNC-16 其他前置守卫同一错误码，Client 文案一致 |
| `SkillBindingQueryPort` 新增兄弟端口 | 不扩展 D2 的 `AgentAppBindingQueryPort` | 避免改动 D2 既有公共签名（工单边界） |
| REP-03 增补列与过滤 | 以 `REP03_SUPPLEMENT_*` 显式登记 | yaml 主表 10 列不变，V9 §5.2.3 增补可溯源、不混入本体口径 |
| `CordisContextLike.effect` 可选新增 | 只加本地最小契约，不改 DSH | 上游 provider 用 `ctx.effect` 回收注册；无此 seam 无法表达生命周期 |

## 验证状态

本包单测覆盖：规则（REF-10/11、INV-11/12、R-02、DSH 格式）、状态机与仓储事务、
技能文件解析与规范化往返、来源服务、技能服务六个行为、REP-03 查询与双格式导出、
9 个工具的入参校验与主路径、工具输出 lossless-JSON 契约、
唯一 provider 的注册/list/get/rank 合并/失效/生命周期、插件装载与两条回执。

**本切片尚未运行编译与测试**：按 SDLC 分步约束，编码步只做文件编辑与 commit，
`pnpm -r build` / `pnpm -r test` / 增量覆盖率（行 ≥80%、分支 ≥80%、场景 100%）与装载冒烟
在自测步统一执行并以证据为准，**未通过前不宣称已验证**。

**真实 DSH 运行时验收预计 BLOCKED**：rc.2 要求 Node ≥ 24.22.3，本胶囊运行时为 Node v22.23.5、
本机 nvm 最高 v24.20.0，且不允许下载安装运行时。因此硬要求 B 的「真实运行时证据」本轮以
rc.2 契约级用例（按已发布包源码手写的宿主替身）交付，并在自测步如实标注 BLOCKED 与缺口，
不以契约测试冒充真实装载结论。