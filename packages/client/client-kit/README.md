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
表格内编辑/增加行/删除行必须有对应适配器能力。接线缺口在装载期即报错，不留到真机。

## 已知能力缺口（如实披露）

1. **官方无 UI URL 路由**：面板选择是纯内存态。刷新/直达由本包自有 hash 约定
   `#/<prefix>/<screenId>` 实现（激活时读 hash、切换时 `history.replaceState`、监听 `hashchange`）。
   这是插件层约定，不是 DSH 官方路由能力。
2. **官方无导航分组 API**：一级入口平铺，二级叶子在整页组件内部渲染子导航。
3. **官方无面板级 RBAC**：呈现层用 `whenAccess` 条件注册，行动点层用既有 `assertActionPermission`；
   M5 角色 → principal kind 的映射属我方层。
4. **官方 primitives 无 Table / Select / Textarea**：表格用原生 `table`、枚举用原生 `select`、
   长文本用原生 `textarea`；其余控件一律走官方组件（Button / Input / Checkbox / Modal /
   FailureNotice / StateDot / Pill）。