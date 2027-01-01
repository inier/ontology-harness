# @ontology-harness/client-kit

可复用的 **DSH 0.4.0-rc.2 Client 一级导航贡献器**。D1「本体建模」、D2「知识库」各提供一份
`PanelSpec`，后续 D3/D4/D5 追加一级入口时复用同一套注册、路由、渲染与四态逻辑，不重复造壳。

## 边界

- **不改 DSH 核心、不碰 DSH DOM**：导航行按钮、选中态（`aria-current`）、禁用/卸载后的自动回落
  全部由壳层拥有。本包只通过官方卡位注册贡献内容。
- **不硬依赖 React 与 DSH 运行时**：React 与官方 primitives 由浏览器入口注入（`./browser`），
  业务网关由适配器注入，故 Node 单测可用假 `h` / 假组件表 / 假 ctx 驱动同一套逻辑。
- **不复制业务语义**：屏幕规格、元素、行动点、权限与中文提示全部来自 `contracts` 与各域既有
  控制器；本包只做规格驱动渲染。

## 官方机制对位

| 本包动作 | 官方 seam |
|---|---|
| `ctx.remote.$mount(contribution)` | Typert Remote 挂载，返回 unmount |
| `ctx.inject(['slots','locale','layout','remoteAccess','remote:<ns>'], cb)` | 依赖就绪后再注册 UI |
| `ctx.slots.inject('main', () => ctx.slots.register({name:'main', key: panelId}, Page))` | 整页卡位（keyed） |
| `ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({name:'sidebar.panellist', id: panelId, order, label}, Icon))` | 左侧主导航行（list，按 order 升序） |
| `ctx.layout.selectPanel(panelId)` / `selectPanel(null)` | 切换面板 / 回到会话页 |
| `ctx.remoteAccess.whenAccess('<ns>/<method>', function*(){...})` | 呈现层门禁；Host 仍逐调用鉴权 |
| `ctx.effect(...)` | 作用域撤收，禁用/卸载时逆序 dispose |

撤收顺序与上游官方 `experimental/client-ui-forge` 一致：**先撤 UI，再撤 Remote**。

## 入口

- `.`（Node/Host 侧）：类型、词典、store、hash 路由、渲染器、整页组件、`mountPanel`。
- `./browser`（浏览器侧）：`browserReact`、`browserComponentKit`、`createGlyphIcon`。
  Node 入口不导出它，进程内加载不会拉入浏览器依赖。
- `./testing`：记录式 `createElement`、假组件表、最小 hook 运行时、假 DSH Client 运行时。

## 追加一个一级入口（D3/D4/D5 用法）

```ts
import { mountPanel, panelDictionaries, type PanelSpec } from '@ontology-harness/client-kit';
import { browserComponentKit, browserReact, createGlyphIcon } from '@ontology-harness/client-kit/browser';

const spec: PanelSpec = {
  panelId: 'skill',            // 同时是 panellist 的 id 与 main 的 key
  order: 50,                   // 避开现网 plugins=0 / schedules=10 / forge=20 / ontology=30 / knowledge=40
  namespace: 'skill',
  localeNamespace: 'skill.ui',
  dictionaries: panelDictionaries('技能管理', 'Skills'),
  labelKey: 'panel.label',
  accessEndpoint: 'skill/listSkills',
  hashPrefix: '/skill',
  menu, screens, adapters,     // 逐字取自 yaml/mu-ui-model.yaml 与既有控制器
  actionIdOfElement, isLocalElement,
  contextKeys: ['skillCode'],  // 允许经 hash 携带/恢复的上下文键白名单
  contextOf,                   // 本屏选中态 → 面板上下文；不贡献时返回 undefined
  actionDialogs,               // 可选：为既有行动点补必填入参的面板层弹窗
  actionInputs,                // 必填：全部行动点的必填入参 → 输入路径映射
  icon: createGlyphIcon('M2 3h12v10H2z'),
};

export async function apply(ctx) {
  const dispose = await mountPanel(ctx, spec, {
    react: browserReact,
    kit: browserComponentKit,
    contribution: await import('@ontology-harness/ui-skill/remote'),
  });
  ctx.effect(() => dispose, 'skill: panel');
}
```

`mountPanel` 装载前会跑 `validatePanelSpec`：屏幕与适配器一一对应、菜单叶子指向存在的屏幕、
每个 BUTTON 元素要么绑定行动点要么声明为本地操作、**每个行动点必须有界面触达路径**、
表格内编辑/增加行/删除行必须有对应适配器能力、**每个必填入参必须有真实输入路径**、
面板层弹窗必须指向既有屏幕与行动点且必填项与映射一致。接线缺口在装载期即报错，不留到真机。

面板层弹窗的提交带**在途守卫**：一次提交未收敛前，重复点击提交按钮不再发起第二次 `adapter.invoke`，
提交按钮同时置 `disabled` / `aria-disabled`（取消按钮始终可点）。守卫是组件内可变引用而非 React 状态，
故同一 tick 内连点也拦得住；成功、失败、抛异常三条收敛路径都复位，失败与异常仍保留弹窗与已填值。
守卫**按 `actionId` 分键**：某个行动点的调用永不收敛时只锁住它自己，切屏后提交别的行动点照常放行。
取消或切屏**不**复位守卫——「取消→重开同一行动点→再提交」同样要等上一次调用收敛，避免绕过幂等。
成功收敛只关掉**发起该次提交的那个弹窗**（按打开序号比对）：期间取消后另开的弹窗不被陈旧收敛波及，
而在同一弹窗里改值不算另开，仍正常关闭。**结果通道写入与关窗共用同一次身份比对**：
陈旧收敛既不关别人的弹窗，也不把消息并置到别人的弹窗或别的屏上。
代价如实披露——取消或切屏后迟到的结果不再写结果通道（该次交互已被放弃、没有归属上下文，
与「撤收后不写 store」同口径）；**写入本身已经发生**这一事实不变，若要求迟到结果仍可见，须由规格给出呈现口径。
守卫**不设超时兜底**：规格与原型均未定义超时阈值，
提前放行会把一次业务事务变成可能的重复写入，故宁可只锁单个行动点。
守卫键**暂不含 `screenId`**：现两域五个弹窗行动点标识全局唯一，复合键与现键行为等价；
且方向不唯一——若将来不同屏复用同一标识表示**同一语义操作**，复合键会让两屏各自放行，反而放松幂等；
只有表示**不同操作**时复合键才正确。故待真实复用场景出现、由规格裁定该标识语义后再改键。
D3~D5 追加一级入口时只要沿用 `actionDialogs` 声明，即自动获得同一守卫，无需各自实现。

## 跨屏上下文通道（主从表必需）

主从表屏（`MASTER_DETAIL_FORM`）的主表字段在 yaml 里是只读输出，屏内没有选择器，
因此「先选哪一行」必须由面板层携带，而不是往屏幕规格里增补元素：

- `PanelSpec.contextKeys`：白名单。hash query 只解析白名单内的键，其余一律丢弃。
- `PanelSpec.contextOf(screenId, view)`：本屏选中态 → 上下文；返回 `undefined` 表示本屏不贡献（保留既有值）。
- `ScreenAdapter.activate?(context)`：本屏成为当前屏时登记上下文，取数统一由随后的 `refresh()` 发起
  （`activate` 内再取数会与 `refresh` 双取数）。
- `PanelStore.context()/setContext()`：**切屏不清上下文**（与「切屏清 error/message」是两种语义）；
  同值不通知，异值整体替换并通知。
- 取数 effect 的依赖键是 `[screenId, serializePanelContext(context)]`，上下文变化即重新取数。
- 深链 `#/<prefix>/<screenId>?<key>=<value>` 与面板内切屏走**同一条**恢复路径
  （`bindHashRoute` → `store.select` + `store.setContext`）。无 query 的旧 hash 语义不变。

未选定上下文时适配器在 `ScreenView.guidance` 给出 `{code, message}`（message 用控制器原文），
渲染层在 `empty` 态上附加 `data-guidance="<code>"` 与路径提示键 `panel.guidanceHint`。
**四态枚举不新增第五态**：「未选定上下文」与「取数成功但零行」同归 `empty`，靠 `data-guidance` 区分。

## 面板层参数弹窗（不改规格补入参）

发布/导入类行动点的必填入参（如 `releaseVersionNo`、`yamlText`）在 yaml 里没有对应输入元素时，
用 `PanelSpec.actionDialogs` 在**面板层**补输入路径：

- 声明不进 `ClientScreenSpec.dialogs`、不新增 MU 元素、不改 yaml/原型/屏幕规格逐字副本。
- 只覆盖**既有**行动点；`handlers.invoke` 命中声明先收集入参，提交时显式 `adapter.invoke(actionId, values)`。
- 弹窗值是面板层本地态（`useState`），不写控制器；取消与切屏都关闭弹窗且不触发行动点。
- 控件映射：`text` → 官方 `Input`；`textarea` → 原生 `textarea`；`upload` → 原生
  `<input type="file" accept=…>`，经 `file.text()` 读文本后写入弹窗值（只取文本，不落盘、不传二进制），
  读取失败走错误态并呈现 `panel.uploadFailed`。
- DOM 标记：`data-action-dialog-for="<actionId>"`、`data-panel-layer="true"`、
  `data-source-ref="<FUNC 编号>"`、`data-upload-for="<actionId>:<binding>"`，与规格弹窗的 `data-dialog-id` 区分；
  提交前校验的提示另带 `data-action-dialog-error="true"`。
- 提交前按 `actionInputs` 的必填声明就地校验（trim 后为空即缺项，与控制器 `requireText` 同口径）：
  缺项不提交、不关弹窗，提示逐字复用映射里的中文原文，改值即清旧提示。控制器仍是最终校验方，文案不改写。
- 提交返回 `ok=false` 或抛异常时保留弹窗与已填值，消息/错误走既有 `notify`/`fail` 通道，只有成功才关闭；
  取消或切屏后迟到的提交点击读最新本地态，不按旧渲染的弹窗快照提交。

## 必填入参映射（`actionInputs`，必填声明）

`actionInputs(screenId, actionId)` 返回该行动点的必填入参清单，逐字来源于控制器
`requireText`/`requireSelection` 的键与中文 message。`kind` 决定校验口径：

| kind | 装载期要求 |
|---|---|
| `field` | 本屏可写元素 binding ∪ 本屏规格弹窗元素 binding ∪ 面板层弹窗字段 binding 中存在 |
| `upload` | 面板层 upload 字段或本屏可写输入元素中存在 |
| `selection` | 本屏有表格（可选行）或有绑定该键的可写输入元素 |
| `context` | `contextKeys` 含该键，且本屏适配器提供 `activate` |

无必填入参的行动点返回空数组。**该声明是必填项**，D3~D5 不能跳过；漏声明或路径缺失在装载期即抛中文错误。

## 已知能力缺口（如实披露）

1. **官方无 UI URL 路由**：面板选择是纯内存态。刷新/直达由本包自有 hash 约定
   `#/<prefix>/<screenId>?<白名单键>=<值>` 实现（激活时读 hash、切换时 `history.replaceState`、
   监听 `hashchange`）。这是插件层约定，不是 DSH 官方路由能力。
2. **官方无导航分组 API**：一级入口平铺，二级叶子在整页组件内部渲染子导航。
3. **官方无面板级 RBAC**：呈现层用 `whenAccess` 条件注册，行动点层用既有 `assertActionPermission`；
   M5 角色 → principal kind 的映射属我方层。
4. **官方 primitives 无 Table / Select / Textarea**：表格用原生 `table`、枚举用原生 `select`、
   长文本用原生 `textarea`；其余控件一律走官方组件（Button / Input / Checkbox / Modal /
   FailureNotice / StateDot / Pill）。

## 测试替身的边界（`./testing`）

`createFakeClientRuntime(access, options?)` 是**替身**，不能替代真机证据。已知差异：

| 替身行为 | 官方行为 | 真机需覆盖 |
|---|---|---|
| `slots.inject` 立即执行注册回调 | 惰性 generator，依赖就绪后才注册 | 注册时序 |
| `remoteAccess.whenAccess` 立即跑门禁体 | 按 `decide()` 异步放行/撤收 | 门禁延迟与撤收时序 |
| `ctx.inject` 同步回调 + 已 resolve 句柄 | 按依赖注入时序异步就绪 | 依赖未就绪/失败回收 |
| `locale.register` 只合并一种语言（`options.language`，缺省 `zh`） | 按当前会话语种取词典 | en 及其他语种 |
| `remote.$mount` 只计数挂载/撤收 | 建立真实 RPC 通道并校验生成物 | 浏览器 → Host 真实调用 |

`options.language` 指定的语言缺席时词典为空（不静默回落中文），用例据此暴露漏译。

组合包里面板页 ↔ 真实 Host 的端到端用例同样只到**源码级**：vitest 别名指向 `src` 而非 `dist`，
react / 组件表 / Client 运行时均为替身。它证明接线与业务语义，**不构成 dist 产物或真机平台验收证据**。
