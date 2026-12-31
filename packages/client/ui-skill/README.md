# @ontology-harness/ui-skill

技能管理域 **Client 界面插件包**（阶段三 Slice 5 / D3）。交付 S11~S13 的**完整屏幕规格**
（元素、表格列、对话框、分页、汇总）、**13 个行动点控制器**与**纯 TS 离线 HTML 渲染器**；
界面只依赖 `@ontology-harness/contracts`，通过 `SkillClientGateway` 接口访问 Host，
不反向依赖 `@ontology-harness/skill-management`，也不引用 `ui-ontology` / `ui-knowledge` 内部实现（C-03 包独立性）。

## 贡献内容

- 菜单 `menu-skill`「技能管理」：yaml/mu L43~L54 建模 3 个叶子，**三个叶子全部有屏幕**，
  `SKILL_MENU` 即 yaml 原样副本，无延迟菜单项。
- 3 个屏幕与 13 个操作点，`prototypeRef` 对应 UI 原型 S11~S13：

| 屏幕 | 名称 | 类型 | 原型 | 元素数 | 操作点数 |
| --- | --- | --- | --- | --- | --- |
| `frmSkillSourceList` | 技能来源 | LIST_MAINTENANCE | S11 | 10 | 4 |
| `frmSkillList` | 技能目录 | LIST_MAINTENANCE | S12 | 13 + 1 增补 | 7 |
| `frmSkillQuery` | 技能绑定查询 | QUERY_LIST | S13 | 10 + 1 增补 | 2 |

每个操作点的 `behaviorRef` 必须存在于 `@ontology-harness/contracts` 行为台账，
`permissionRef` 必须与该行为的 `requiredPermissions` 完全一致；`tests/ui-skill.test.ts` 对此逐项断言。

`layout` 是 MU block scalar 的**逐字副本**（`src/screens/layouts.ts` 由抽取脚本生成，
受限 YAML 编解码器不支持块标量，故在 TS 中按原缩进保真保存）；
`tests/ui-yaml-fidelity.test.ts` 重新读取 `yaml/mu-ui-model.yaml` 逐字比对（含行号区间
L937~L955 / L1027~L1053 / L1156~L1167），`tests/ui-layout-contract.test.ts` 校验元素/控件/表格列/
对话框/分页/接线与 yaml 一致。

增补元素一律带 `supplementRef`，不冒充 yaml 建模内容：

| 屏幕 | 增补元素 | supplementRef |
| --- | --- | --- |
| S12 | `txtaSkillConfirm` | 需求规格说明书-V9 FUNC-16 操作步骤3 / FUNC-30 操作步骤2（确认下架/确认删除，L1030/L1042） |
| S13 | `cboExportFormat` | 需求规格说明书-V9 §5.2.3（REP-03 导出格式） |

S13 表格列逐字取自 `REP03_FULL_RESULT_COLUMNS`（yaml 主表 10 列 + `boundAppNames` 增补列），
顶部汇总取 `REP03_SUMMARY_METRICS`（技能总数、已启用技能数、被有效绑定技能数），
分页取 `REP03_PAGINATION` + `REP03_PAGE_SIZE_OPTIONS`（默认 20，可选 20/50/100，上限 100）。

**列名口径**：MU 布局框内写「所属来源」是简写，结果列名以 `yaml/m7` REP-03 `resultColumns.label`
「所属技能来源」为准；`tests/ui-yaml-fidelity.test.ts` 同时断言布局原文保留简写、列名取报表口径。

## 行动点

| 操作点 | 行为 | 说明 |
| --- | --- | --- |
| `actSourceAdd` / `actSourceEdit` / `actSourceSave` / `actSourceToggle` | FUNC-12 | 技能来源登记/维护/保存/启停；来源停用不级联变更已登记技能 |
| `actSkillImport` / `actSkillImportConfirm` | FUNC-13 | 导入对话框与确认导入（新建技能 / 追加版本） |
| `actSkillPolicy` / `actSkillPolicySave` | FUNC-14 | 打开策略对话框（回填当前策略与版本数）与保存策略 |
| `actSkillToggle` | FUNC-15 | 启用/停用；停用回显 B-06 联动失效绑定数与需重新发布应用数 |
| `actSkillRemove` | FUNC-16 | 下架，二次确认；R-02 不通过时原样透出 Host 中文提示 |
| `actSkillDelete` | FUNC-30 | 删除已下架技能，二次确认，回显删除的技能版本数 |
| `actSkillQuery` / `actSkillQueryExport` | Q-03 | REP-03 查询与 XLSX/CSV 导出 |

## 目录

| 目录 | 职责 |
| --- | --- |
| `src/menus.ts`、`src/client.ts` | MU 菜单副本、Client 清单与 `apply(ctx)` 入口 |
| `src/screens/` | 三屏规格、行动点绑定、layout 逐字副本、候选值与分页常量 |
| `src/controllers/` | `createSkillUiController` 与三个屏幕控制器，行动点权限门禁与结果封装 |
| `src/render/html.ts` | `renderScreenHtml` / `renderWorkspaceHtml` / `escapeHtml`，纯 TS 字符串渲染离线 HTML |

## 交互与提示

- `ui.invoke(screenId, actionId, form?)` 依次执行 `actionOf` → 权限校验 → 处理器，返回
  `{ ok, message, code?, data? }`；Host 抛出的 `DomainError` 的 `code` 与中文 `message` **原样透传**。
- 本地编辑态（对话框开合与取值、S13 查询条件与分页、导出格式）不触发 Host 调用。
- 权限不足时提示与 Host 守卫同文案：`缺少执行「<行为名>」所需的权限`。
- **S11 来源状态是必填可编辑字段**：Host `saveSkillSource` 的维护入口刻意不改状态
  （状态机唯一入口是 `toggleSkillSource`），故控制器在保存后检测到状态确有变化时**补一次启停**，
  避免静默丢弃用户输入；状态未变化时不额外调用启停。
- **S12 两个对话框**：MU 为 S12 建模导入与策略两个弹窗，共用 `btnCancel`；
  打开其中一个即关闭另一个，避免两套编辑态并存。
- **下架/删除二次确认（S-06 同一先例）**：V9 FUNC-16 操作步骤3 / FUNC-30 操作步骤2 要求确认。
  `actSkillRemove` / `actSkillDelete` 首次触发只登记待确认态并回显 `txtaSkillConfirm` 文案，
  **不调用 Host**；同一选中行再次触发同一操作才提交。切换选中行即撤销待确认态，
  下架与删除的待确认态互不串用。确认步不新增行动点，MU 13 个行动点覆盖集不变。
- **S13「是否被有效绑定」**：界面候选是需求 §5.2.3 的「是/否」，REP-03 增补 C05 参数是布尔，
  由 `optionalYesNo` 在界面层转换，不把中文取值透给 Host；非法取值在界面层即拒绝。
- **S13 汇总口径**：`FILTERED_ALL`（过滤后全量，而非当前页），翻页与改每页条数都按当前条件重新取数。
- **候选值优先级**：`state.options` > `element.optionValues` > `optionsRef` 枚举集。技能管理域枚举
  （`SKILL_STATUSES` / `INVOCATION_POLICIES` / `SKILL_SOURCE_TYPES`）未纳入 `OPTION_SETS`，
  走 `optionValues` 这条可选加性字段，不改写既有 `OptionSetRef` 联合类型；
  来源启用状态复用 `ENABLED_STATUSES` 选项集。
- 行操作取当前列表页选中行；选中行不在当前页时提示先翻页或刷新。
- **B-06 联动为端口回传**：停用提示中的失效绑定数与需重新发布应用清单来自 Host 返回值，
  界面不自算、不伪造；Slice 5 的 Host 端口为空实现时回传零计数，真实落库属 Slice 6。

## DSH 声明

`package.json` 的 `dsh.client`：`id=ui-skill`、`platform=web`、`runtime=client`、`entry=./dist/client.js`，
并列出 `menu-skill` 与 3 个屏幕；`exports["./client"]` 的 `import` 指向同一入口，
`default` 指向 `./lib/client.js`（`scripts/build-client.mjs` 产出的浏览器 IIFE，含
`__ModuleLoader__.load({ id, factory })` 注册与直接调用守卫）。
`apply(ctx)` 通过 `ctx.provide('skill-ui', skillClientManifest)` 贡献清单。
包根入口 `dist/index.js` 的 `default` 即插件对象（`export *` 不转发 default，缺该行 cordis 会判
`invalid plugin` 且 entry 不激活，启动图与 combo 产物随之缺失）。

DSH 运行时未引入（仅 optional peerDependency 声明）。渲染器输出离线 HTML
（含 `data-screen-id` / `data-element-id` / `data-action-id` / `data-supplement-ref` 等溯源属性），
不含浏览器事件绑定与真实前端框架。

真实 Host↔Client 链路集成与 13 行动点端到端演示位于组合包
`@ontology-harness/skill-management-bundle`（`pnpm demo:skill`）；本包单测使用
`tests/fake-gateway.ts` 桩，以保持只依赖契约的分层约束。

## 验证状态

本包单测覆盖：MU 菜单/屏幕/行动点元数据与行为台账一致性、yaml 逐字保真与增补溯源、
布局与控件映射契约（含 13 行动点可达性）、渲染器（区域顺序、权限禁用、双弹窗、
确认输出区、REP-03 列与汇总、分页、候选值优先级、转义）、
三个屏幕控制器的主路径与关键异常（必填/枚举/REF-10/kebab-case/INV-11/R-02/状态机/二次确认）、
统一入口分派与两条跨屏链路。

**本切片尚未运行编译与测试**：按 SDLC 分步约束，编码步只做文件编辑与 commit，
`pnpm -r build` / `pnpm -r test` / 增量覆盖率（行 ≥80%、分支 ≥80%、场景 100%）与装载冒烟
在自测步统一执行并以证据为准，**未通过前不宣称已验证**。

**真实 DSH 前端装载验收预计 BLOCKED**：rc.2 要求 Node ≥ 24.22.3，本胶囊运行时为 Node v22.23.5、
本机 nvm 最高 v24.20.0，且不允许下载安装运行时；真实 DSH 全量装载与浏览器渲染验收属 Slice 8。
本轮以契约级用例与离线 HTML 产物交付，不以契约测试冒充真实装载结论。

```bash
pnpm --filter @ontology-harness/ui-skill test
pnpm --filter @ontology-harness/ui-skill build
```