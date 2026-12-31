# @ontology-harness/skill-management-bundle

技能管理域（D3 / Slice 5）的 **DSH 组合包**：把技能管理 Host 插件与技能管理 Client 界面插件
组合挂载，**不修改 DSH 核心配置**（C-01），也不新建第二套技能运行时（硬性要求 B）。

## 挂载清单

| 半区 | 被挂载包 | id | 贡献 |
| --- | --- | --- | --- |
| host | `@ontology-harness/skill-management` | `skill-management` | 服务键 `skillsManagement` + 9 个 `skill_*` 工具 + 唯一自定义 SkillProvider `ontology-harness-skills` |
| client | `@ontology-harness/ui-skill` | `ui-skill` | 菜单 `menu-skill`（三个叶子全部有屏幕）+ 3 个界面（S11~S13）+ 13 个行动点 |

组合包只依赖上述两个包与 `@ontology-harness/contracts`，不依赖其他域的 Host 包（C-03）。
D4 应用能力绑定属 Slice 6，本包只在演示与集成测试里注入**显式标注的演示桩端口**。

## 声明与补丁

- `package.json` 的 `dsh.bundle`：`id=skill-management`，`patch="./cordis.patch.yml"`；
  `plugins` 是本仓库的挂载台账，DSH 实际消费的是 `patch`。
- `cordis.patch.yml`：语法对齐 `dsh-harness/packages/bundle/*/cordis.patch.yml` —— 顶层是操作数组，
  一次 `- insert:` 新增两行，行形如 `{id, name, config?}`，`name` 为被挂载包名；
  Host 行 `config.dataFile` 缺省 `data/skill-management.json`。
  行内不写 `runtime/entry`：Host/Client 半区由被挂载包自身的 `dsh.plugin` / `dsh.client` 声明。
- `exports["./cordis.patch.yml"]` 与 `files` 均包含补丁文件，保证随包发布后可被 plugin-manager 解析。
- `src/bundle.ts` 导出 `skillManagementBundle`（含 `patch`），与上述声明保持一致；
  `src/index.ts` 另导出 `src/demo-host.ts` 的宿主替身与 `src/e2e-demo.ts` 的 `runSkillDemo` 及报告类型。

`tests/bundle.test.ts` 读取 `cordis.patch.yml`，断言补丁为操作数组、两行 `id/name` 与清单一致、
行内不含非 DSH 字段，并核对三处声明（代码清单 / `dsh.bundle` / 补丁）以及被挂载包的 `dsh.plugin`、
`dsh.client`（含 `platform="web"` 与 `exports["./client"].default`）逐项一致；
另在本地 ctx 桩上同时装载两个插件，验证两个服务贡献、9 个工具注册、唯一 provider 注册回执、
补丁 `config` 作为运行期配置注入、运行期覆盖组合期配置、`ctx.emit` 事件通道与 `ctx.effect` 销毁。
补丁解析只实现本包用到的 `- insert:` 子集，不复用 D1 的受限 YAML 编解码器，保持技能管理域包独立性（C-03）。

## 宿主替身与真实运行时的边界

`src/demo-host.ts` 提供本项目用到的六个 cordis 面（`ctx.provide` / `ctx.tools` / `ctx.skills` /
`ctx.logger` / `ctx.emit` / `ctx.effect`）的最小替身：

- `DemoSkillRegistry` 按 rc.2 口径实现 `registerProvider(create)` **同步**返回 disposer、
  保留名 `runtime` 拒绝、候选校验（kebab 名称 / 非空描述 / 有限 rank / provider 自洽 / 双布尔）、
  同名合并（rank 升序 → 注册顺序 → provider 内顺序）、按 revision 缓存目录、
  `control.invalidate()` 失效缓存并广播 `skills/change`、disposer 注销并 abort `control.signal`。
- `DemoSkillBindingQueryPort` / `DemoSkillBindingPort` 是 **D4 演示桩**：绑定数据由演示显式设置，
  用于核对 R-02 两条阻断分支、REP-03 绑定统计与 B-06 计数回传。
  它们**不落库应用能力绑定、不改应用状态、不实现 R-04**——真实绑定失效属 Slice 6。

**验证状态（如实登记）**：真实 DSH 运行时未引入。`@deepseek-ai/dsh@0.4.0-rc.2` 要求
Node ≥ 24.22.3，本胶囊运行时不满足，因此装载证据全部来自上述契约级替身，
**未在真实 DSH 运行时中装载验证**，浏览器渲染验收属 Slice 8。替身按上游源码形状对齐，
不替代真机结论；`tests/skill-integration.test.ts` 中「ctx.skills 供料契约」一组即是对替身本身的核对。

## Host↔Client 真实链路集成

组合包同时依赖 Host 与 Client，因此在此承载两者的**真实装配**（Client 包本身只依赖契约）：
`mountSkillHost()` → `createSkillClientGateway(api, actor)` → `createSkillUiController(gateway)`，
界面行动点直接驱动真实 Host 服务与仓储。

`tests/skill-integration.test.ts` 覆盖：

- 界面导入并启用后，界面列表、`skill_*` 工具与 `ctx.skills` 目录三处同口径；工具入库的技能在界面同样可见。
- **Host-only 字段** `instructionPath` / `changeNote` 经网关生效（Client 导入表单不透传这两个字段），
  含 `<技能标识>.md` 单文件形式与非法路径的中文原文拒绝。
- 界面自身前置（未选行/必填项）与 Host 业务守卫分层给出提示；INV-11 重复版本整批回滚后
  界面统计与 provider 目录都不变；`DomainError.details` 携带 `ruleRef`/`behaviorRef`。
- D4 端口经组合根注入后 REP-03 统计、R-02 阻断与 B-06 计数同时生效；缺省组合下绑定统计恒 0、
  R-02 恒通过、B-06 只发事件（Slice 6 前的如实口径）。
- 目录按 revision 缓存、写变更即 `invalidate`；作用域销毁后既注销 provider 也退订目录信号。
- 补丁 `dataFile` 落盘后重新装载，界面与 provider 仍读到同一批数据；三屏 HTML 含逐字 MU 布局、
  全部元素与行动点、REP-03 中文列名；工具导出与界面导出字节一致且工具出口是 lossless JSON。

## 端到端演示

`src/e2e-demo.ts` + `scripts/e2e.mjs`：逐个执行 **MU 13 个行动点**并覆盖关键异常与边界，
任一步失败返回非零退出码。与 D2 演示的一处必要差异：`ctx.skills` 的 `list`/`get` 是**异步**契约，
故 `runSkillDemo` 返回 `Promise`，入口脚本与测试都 `await`。

同一份步骤台账与行动点覆盖集下跑两条链路，各自独立仓储与组合根（互不污染统计口径）：

| 组合 | 配置 | 覆盖 |
| --- | --- | --- |
| A 默认端口 | 不装配 D4 端口 | 来源登记/维护/启停（维护不改状态、停用不级联技能）、导入与版本切换（REF-10 / kebab / 描述 500 上限 / frontmatter 不一致 / INV-11 / INV-12 / 跨来源）、调用策略与正文规范化、启停、下架二次确认、删除已下架技能、REP-03 查询筛选与双格式导出、权限拒绝与只读角色、provider rank 350 / opaque 资源基址 / 双布尔映射 / `get` 正文、B-06 零计数事件 |
| B D4 端口注入 | 注入演示桩只读端口 + B-06 写侧端口（共用事件通道） | REP-03 有效/失效应用数去重、排序与三项汇总、C05/C06 增补条件、带绑定应用名称的导出、B-06 失效计数与需重新发布应用清单、R-02 两条阻断分支与解绑后放行、FUNC-30 版本数回传、**rank 300 < 350 < 400 合并 precedence**、作用域销毁注销 provider |

下架/删除行动点一律经 `makeConfirmAct` 执行（S-06 先例）：先重选当前行撤销残留确认态，
再触发一次「只登记确认态、不进 Host」的调用并以界面元素 `txtaSkillConfirm` 入台账
（步骤名后缀 ` · 未确认不提交`），最后才真实提交。因此行动点覆盖集仍只统计真实提交，
确认步不污染 13 个行动点口径。权限拒绝步在屏幕提示快照之后记录，不覆盖演示链路的界面提示。

产物：`skill-demo.html`（组合 A 三屏）、`skill-demo-binding.html`（组合 B 三屏）、`skill-demo.log`、
`skill-demo-report.json`（含 `bindingHtmlPath`）、REP-03 XLSX/CSV 与组合 B 的 `binding-` 前缀 CSV。
两份 HTML 的渲染状态一律取自 Client 控制器当前态，不写死样例数据。

```bash
pnpm --filter @ontology-harness/skill-management-bundle test
pnpm --filter @ontology-harness/skill-management-bundle build
pnpm --filter @ontology-harness/skill-management-bundle demo:skill           # 需先 build，产物落到临时目录
pnpm --filter @ontology-harness/skill-management-bundle demo:skill <目录>   # 指定产物目录（用于留存证据）
```

根目录 `pnpm demo:skill` 会先 `pnpm -r build` 再运行本包演示。
演示验证的是「Client 控制器 → 进程内真实 Host 服务 → 仓储 / ctx.skills 供料」的业务链路，
**不等同于真实 DSH 装载与前端渲染验收**（属 Slice 8）。