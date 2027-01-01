import { createPanelPage } from './panel-page.js';
import { bindHashRoute } from './routing.js';
import { createPanelStore } from './store.js';
import type { ClientContextLike, PanelDeps, PanelSpec } from './types.js';

/**
 * 贡献规格自检：把「每个行动点必须可从工具栏按钮、弹窗提交或表格行操作触达」
 * 这条既有界面契约前移到装载期，避免真机装载后才发现接线缺口。
 */
export function validatePanelSpec(spec: PanelSpec): void {
  const fail = (message: string): never => {
    throw new Error(`面板 ${spec.panelId} 规格不合法：${message}`);
  };
  if (!spec.hashPrefix.startsWith('/')) fail('hashPrefix 必须以 / 开头');
  const screenIds = new Set(spec.screens.map((screen) => screen.screenId));
  const adapterIds = new Set(spec.adapters.map((adapter) => adapter.screenId));
  for (const screen of spec.screens) {
    if (!adapterIds.has(screen.screenId)) fail(`屏幕 ${screen.screenId} 缺少适配器`);
  }
  for (const adapter of spec.adapters) {
    if (!screenIds.has(adapter.screenId)) fail(`适配器 ${adapter.screenId} 无对应屏幕规格`);
  }
  for (const leaf of spec.menu.children ?? []) {
    if (!screenIds.has(leaf.screenRef)) fail(`菜单 ${leaf.menuId} 指向不存在的屏幕 ${leaf.screenRef}`);
  }
  for (const screen of spec.screens) {
    const adapter = spec.adapters.find((item) => item.screenId === screen.screenId);
    const buttons = screen.elements.filter((element) => element.type === 'BUTTON');
    const reachable = new Set<string>();
    for (const element of buttons) {
      const actionId = spec.actionIdOfElement(screen.screenId, element.id);
      if (actionId !== undefined) reachable.add(actionId);
    }
    for (const grid of screen.grids) {
      for (const actionId of grid.rowActionIds) reachable.add(actionId);
      if (grid.addRowActionId !== undefined) reachable.add(grid.addRowActionId);
    }
    for (const dialog of screen.dialogs) reachable.add(dialog.submitActionId);
    // 先判行动点是否可达：接线整体缺失时先报缺口，而不是先报某个按钮未绑定。
    for (const action of screen.actions) {
      if (!reachable.has(action.actionId)) fail(`行动点 ${action.actionId} 无任何界面触达路径`);
    }
    for (const element of buttons) {
      if (spec.actionIdOfElement(screen.screenId, element.id) === undefined && !spec.isLocalElement(screen.screenId, element.id)) {
        fail(`按钮 ${element.id} 既未绑定行动点也不是本地操作`);
      }
    }
    for (const grid of screen.grids) {
      if (grid.inlineEditable && adapter?.setCell === undefined) fail(`表格 ${grid.elementId} 声明表格内编辑但适配器未提供 setCell`);
      if (grid.addRowActionId !== undefined && adapter?.addRow === undefined) fail(`表格 ${grid.elementId} 声明增加行但适配器未提供 addRow`);
      if (grid.deleteRowLabel !== undefined && adapter?.deleteRow === undefined) fail(`表格 ${grid.elementId} 声明删除行但适配器未提供 deleteRow`);
    }
  }
}

function registerPanelUi(ctx: ClientContextLike, spec: PanelSpec, deps: PanelDeps): void {
  ctx.effect(() => ctx.locale.register(spec.localeNamespace, spec.dictionaries), `${spec.panelId}: dictionaries`);
  const t = ctx.locale.bind(spec.localeNamespace);
  const store = createPanelStore(spec);
  const page = createPanelPage({ ...deps, panel: spec, ctx, store });
  ctx.effect(
    () =>
      ctx.remoteAccess.whenAccess(spec.accessEndpoint, function* () {
        yield ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: spec.panelId, locale: spec.localeNamespace }, page),
        );
        yield ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: spec.panelId,
              order: spec.order,
              locale: spec.localeNamespace,
              label: () => t(spec.labelKey),
            },
            spec.icon,
          ),
        );
        yield bindHashRoute(ctx, spec, (screenId) => {
          store.select(screenId);
        }, deps.hashHost);
      }),
    `${spec.panelId}: panel`,
  );
}

/**
 * 可复用的一级导航贡献器：先挂 Remote，再在依赖就绪后注册页面与导航行。
 * 撤收顺序与上游官方 forge 组合包一致——先撤 UI 再撤 Remote。
 * 导航行 DOM、选中态与禁用/卸载后的自动回落全部由壳层拥有，本函数不碰 DSH DOM。
 */
export async function mountPanel(
  ctx: ClientContextLike,
  spec: PanelSpec,
  deps: PanelDeps,
): Promise<() => Promise<void>> {
  validatePanelSpec(spec);
  const unmountRemote = await ctx.remote.$mount(deps.contribution);
  const ui = ctx.inject(
    ['remote', 'slots', 'locale', 'layout', 'remoteAccess', `remote:${spec.namespace}`],
    (inner) => {
      registerPanelUi(inner, spec, deps);
    },
  );
  try {
    await ui;
  } catch (error) {
    await ui.dispose();
    await unmountRemote();
    throw error;
  }
  return async () => {
    await ui.dispose();
    await unmountRemote();
  };
}