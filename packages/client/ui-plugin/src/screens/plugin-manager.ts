import type { ClientScreenSpec } from '@ontology-harness/contracts';
import { S18_LAYOUT } from './layouts.js';
import {
  PLUGIN_COMPAT_DETAIL_SOURCE_REF,
  PLUGIN_LIST_PAGINATION,
} from './plugin-ui-options.js';

/**
 * S18 frmPluginManager：8 个 yaml 元素 + 6 个操作点（yaml/mu-ui-model.yaml L1539~L1632），
 * 另按 S18 只读详情弹窗布局增补一个只读输出元素承载兼容性与配置摘要。
 * MU 建模了两个弹窗（安装组合包 / 插件兼容性与配置），共用 btnCancel；
 * 行操作三点为卸载、启用/停用、兼容与配置。
 */
export const PLUGIN_MANAGER_SCREEN: ClientScreenSpec = {
  screenId: 'frmPluginManager',
  name: '组合包与插件',
  screenType: 'LIST_MAINTENANCE',
  prototypeRef: 'S18',
  layoutSourceRef: 'yaml/mu-ui-model.yaml L1543~L1566',
  layout: S18_LAYOUT,
  elements: [
    { id: 'btnRefresh', type: 'BUTTON', label: '浏览/刷新清单' },
    { id: 'btnInstall', type: 'BUTTON', label: '安装组合包' },
    { id: 'grdList', type: 'GRID', label: '组合包与插件列表', io: 'O' },
    { id: 'txtBundleName', type: 'TEXTBOX', label: '组合包名称', io: 'I', required: true, dataBinding: 'bundleName' },
    { id: 'txtBundleVersion', type: 'TEXTBOX', label: '组合包版本', io: 'I', required: false, dataBinding: 'bundleVersion' },
    { id: 'btnConfirmInstall', type: 'BUTTON', label: '确认安装' },
    { id: 'btnCancel', type: 'BUTTON', label: '取消/关闭' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
    {
      id: 'txtCompatDetail',
      type: 'TEXTAREA',
      label: '插件兼容性与配置',
      io: 'O',
      required: false,
      dataBinding: 'configSummary',
      supplementRef: PLUGIN_COMPAT_DETAIL_SOURCE_REF,
    },
  ],
  grids: [
    {
      elementId: 'grdList',
      columns: [
        { field: 'bundleName', label: '组合包名称' },
        { field: 'bundleVersion', label: '版本' },
        { field: 'installStatus', label: '安装状态' },
        { field: 'enableStatus', label: '启用状态' },
        { field: 'pluginName', label: '插件名称' },
        { field: 'pluginVersion', label: '插件版本' },
        { field: 'compatStatus', label: '兼容状态' },
        { field: 'pluginEnabledStatus', label: '插件项启用状态' },
      ],
      rowActionIds: ['actPluginUninstall', 'actPluginToggle', 'actPluginViewCompat'],
      inlineEditable: false,
    },
  ],
  dialogs: [
    {
      dialogId: 'dlgPluginInstall',
      title: '安装组合包',
      elementIds: ['txtBundleName', 'txtBundleVersion'],
      controlsPerRow: 2,
      openedByActionId: 'actPluginInstall',
      submitActionId: 'actPluginInstallConfirm',
      cancelElementId: 'btnCancel',
    },
    {
      dialogId: 'dlgPluginCompat',
      title: '插件兼容性与配置',
      elementIds: ['txtCompatDetail'],
      controlsPerRow: 1,
      openedByActionId: 'actPluginViewCompat',
      submitActionId: 'actPluginViewCompat',
      cancelElementId: 'btnCancel',
    },
  ],
  pagination: PLUGIN_LIST_PAGINATION,
  actions: [
    { actionId: 'actPluginRefresh', name: '浏览/刷新清单', actionType: 'BUTTON', behaviorRef: 'FUNC-23', permissionRef: ['PERM-FUNC-23'] },
    { actionId: 'actPluginInstall', name: '安装组合包', actionType: 'BUTTON', behaviorRef: 'FUNC-24', permissionRef: ['PERM-FUNC-24'] },
    { actionId: 'actPluginInstallConfirm', name: '确认安装', actionType: 'SUBMIT', behaviorRef: 'FUNC-24', permissionRef: ['PERM-FUNC-24'] },
    { actionId: 'actPluginUninstall', name: '卸载组合包', actionType: 'BUTTON', behaviorRef: 'FUNC-24', permissionRef: ['PERM-FUNC-24'] },
    { actionId: 'actPluginToggle', name: '启用/停用插件项', actionType: 'BUTTON', behaviorRef: 'FUNC-25', permissionRef: ['PERM-FUNC-25'] },
    { actionId: 'actPluginViewCompat', name: '查看兼容性与配置', actionType: 'BUTTON', behaviorRef: 'FUNC-26', permissionRef: ['PERM-FUNC-26'] },
  ],
};
