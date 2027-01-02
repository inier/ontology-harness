import type { ClientMenuContribution } from '@ontology-harness/contracts';

/**
 * menu-plugin 及两个叶子菜单：逐字取自 yaml/mu-ui-model.yaml L70~L78。
 * 两个叶子在 Slice 7 全部有屏幕（S18/S19），贡献菜单与 yaml 副本一致。
 */
export const PLUGIN_MENU: ClientMenuContribution = {
  menuId: 'menu-plugin',
  name: '插件扩展',
  children: [
    { menuId: 'menu-plugin-manage', name: '组合包与插件', screenRef: 'frmPluginManager' },
    { menuId: 'menu-plugin-query', name: '插件状态查询', screenRef: 'frmPluginQuery' },
  ],
};

/**
 * 一级导航顺序（与平台台账口径一致：plugins=0 / schedules=10 / forge=20 / ontology=30 /
 * knowledge=40 / 50 预留给 ui-skill / plugin-extension=60）。本切片仅登记常量，
 * 真实导航接线在 Slice 8 与平台统一装配时完成，不占用 DSH 内置插件导航行。
 */
export const PLUGIN_PANEL_ORDER = 60;
export const PLUGIN_PANEL_ID = 'plugin-extension';
