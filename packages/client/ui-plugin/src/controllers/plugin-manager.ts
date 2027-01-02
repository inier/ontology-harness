import type {
  InstallPluginBundleView,
  PluginClientGateway,
  PluginCompatConfigView,
  PluginListRowView,
  TogglePluginView,
  UninstallPluginBundleView,
} from '@ontology-harness/contracts';
import { PLUGIN_MANAGER_SCREEN } from '../screens/plugin-manager.js';
import {
  optionalText,
  requireSelection,
  requireText,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

export interface PluginInstallDialogState {
  readonly values: Record<string, string>;
}

export interface PluginManagerState {
  readonly rows: readonly PluginListRowView[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly selectedPluginName?: string;
  readonly installDialog?: PluginInstallDialogState;
  readonly compatDetail?: PluginCompatConfigView;
  readonly lastRefresh?: number;
  readonly lastInstall?: InstallPluginBundleView;
  readonly lastUninstall?: UninstallPluginBundleView;
  readonly lastToggle?: TogglePluginView;
}

/**
 * S18 组合包与插件：6 个行动点（FUNC-23 刷新、FUNC-24 安装/确认安装/卸载、
 * FUNC-25 启停插件项、FUNC-26 查看兼容性与配置）。行操作作用于当前选中行；
 * 安装弹窗由控制器本地打开/关闭，提交仍走 actPluginInstallConfirm。
 */
export function createPluginManagerController(gateway: PluginClientGateway) {
  const screen = PLUGIN_MANAGER_SCREEN;
  let state: PluginManagerState = {
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
  };

  function load(page = state.page, pageSize = state.pageSize): void {
    const view = gateway.listPlugins({ page, pageSize });
    state = { ...state, ...view };
  }

  function selectedRow(): PluginListRowView {
    const pluginName = requireSelection(state.selectedPluginName, '请先在列表中选择一行插件');
    const row = state.rows.find((item) => item.pluginName === pluginName);
    if (!row) {
      throw uiPrecondition('所选插件不在当前列表页，请先翻页或刷新', { pluginName });
    }
    return row;
  }

  function installValues(): PluginInstallDialogState {
    if (!state.installDialog) {
      throw uiPrecondition('请先打开安装组合包对话框');
    }
    return state.installDialog;
  }

  load();

  return {
    screen,
    state: (): PluginManagerState => state,
    load,
    refresh(page = state.page, pageSize = state.pageSize): void {
      const view = gateway.refreshPluginList({ page, pageSize });
      state = { ...state, ...view };
    },
    gotoPage(page: number): void {
      load(page);
    },
    setPageSize(pageSize: number): void {
      load(1, pageSize);
    },
    select(pluginName: string | undefined): void {
      state = { ...state, selectedPluginName: pluginName };
    },
    setInstallValue(field: string, value: string): void {
      const dialog = installValues();
      state = { ...state, installDialog: { values: { ...dialog.values, [field]: value } } };
    },
    closeDialog(): void {
      state = { ...state, installDialog: undefined, compatDetail: undefined };
    },
    invoke(actionId: string, form: Readonly<Record<string, unknown>> = {}): UiActionResult {
      return runAction(gateway, screen.actions, actionId, () => {
        switch (actionId) {
          case 'actPluginRefresh': {
            const view = gateway.refreshPluginList({ page: state.page, pageSize: state.pageSize });
            state = { ...state, ...view, lastRefresh: view.total };
            return { message: `清单已刷新：共 ${view.total} 条`, data: view };
          }
          case 'actPluginInstall': {
            state = { ...state, installDialog: { values: {} }, compatDetail: undefined };
            return { message: '已打开安装组合包对话框' };
          }
          case 'actPluginInstallConfirm': {
            const dialog = installValues();
            const bundleName = requireText(dialog.values, 'bundleName', '组合包名称不能为空');
            const bundleVersion = optionalText(dialog.values, 'bundleVersion');
            const installed = gateway.installBundle({
              bundleName,
              ...(bundleVersion === undefined ? {} : { bundleVersion }),
            });
            state = { ...state, installDialog: undefined, lastInstall: installed };
            load();
            return {
              message: `组合包已安装：${installed.bundle.bundleName}（${installed.bundle.bundleVersion}，插件 ${installed.plugins.length} 个，${installed.bundle.installStatus}/${installed.bundle.enableStatus}）`,
              data: installed,
            };
          }
          case 'actPluginUninstall': {
            const row = selectedRow();
            const removed = gateway.uninstallBundle({ bundleName: row.bundleName });
            state = { ...state, lastUninstall: removed };
            load();
            return {
              message: `组合包已卸载：${removed.bundleName}（移除插件 ${removed.removedPluginCount} 个：${removed.removedPluginNames.join('、') || '无'}）`,
              data: removed,
            };
          }
          case 'actPluginToggle': {
            const row = selectedRow();
            const action = row.pluginEnabledStatus === '启用' ? '停用' : '启用';
            const toggled = gateway.togglePlugin({ pluginName: row.pluginName, action });
            state = { ...state, lastToggle: toggled };
            load();
            return {
              message: `插件项已${action}：${row.pluginName}（${toggled.enabledStatus}，${toggled.capabilityStatus}）`,
              data: toggled,
            };
          }
          case 'actPluginViewCompat': {
            const row = selectedRow();
            const detail = gateway.getPluginCompatConfig({ pluginName: row.pluginName });
            state = { ...state, compatDetail: detail, installDialog: undefined };
            return {
              message: `插件 ${detail.pluginName}（${detail.pluginVersion}）：${detail.compatStatus}，${detail.configSummary}`,
              data: detail,
            };
          }
          default:
            throw uiPrecondition('操作点未在本界面实现', { actionId });
        }
      });
    },
  };
}

export type PluginManagerController = ReturnType<typeof createPluginManagerController>;
