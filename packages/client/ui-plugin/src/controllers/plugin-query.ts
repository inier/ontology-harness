import {
  PLUGIN_BUNDLE_ENABLE_STATUSES,
  PLUGIN_COMPAT_STATUSES,
  PLUGIN_ENABLED_STATUSES,
  PLUGIN_INSTALL_STATUSES,
  REP05_EXPORT_FORMATS,
  REP05_RESULT_COLUMNS,
  type PluginBundleEnableStatus,
  type PluginClientGateway,
  type PluginCompatStatus,
  type PluginEnabledStatus,
  type PluginInstallStatus,
  type PluginStatusExportView,
  type PluginStatusQueryCommand,
  type PluginStatusQueryView,
  type Rep05ExportFormat,
  type Rep05ResultColumn,
  type Rep05Row,
  type Rep05Summary,
} from '@ontology-harness/contracts';
import { PLUGIN_QUERY_SCREEN } from '../screens/plugin-query.js';
import {
  enumArray,
  optionalText,
  runAction,
  uiPrecondition,
  type UiActionResult,
} from './support.js';

export interface PluginQueryConditions {
  installStatus?: readonly PluginInstallStatus[];
  bundleEnableStatus?: readonly PluginBundleEnableStatus[];
  compatStatus?: readonly PluginCompatStatus[];
  pluginEnabledStatus?: readonly PluginEnabledStatus[];
  bundleKeyword?: string;
  pluginKeyword?: string;
}

export interface PluginQueryState {
  readonly conditions: PluginQueryConditions;
  readonly columns: readonly Rep05ResultColumn[];
  readonly rows: readonly Rep05Row[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
  readonly summary: Rep05Summary;
  readonly exportFormat: Rep05ExportFormat;
  readonly lastExport?: PluginStatusExportView;
}

const EMPTY_SUMMARY: Rep05Summary = { totalBundles: 0, installedBundles: 0, incompatiblePlugins: 0 };

function assertExportFormat(format: string): Rep05ExportFormat {
  if (!REP05_EXPORT_FORMATS.some((item) => item.format === format)) {
    throw uiPrecondition('导出格式仅支持 XLSX 与 CSV', { format });
  }
  return format as Rep05ExportFormat;
}

/** S19 插件状态查询：2 个行动点（Q-05 查询/导出），条件与分页为本地界面操作 */
export function createPluginQueryController(gateway: PluginClientGateway) {
  const screen = PLUGIN_QUERY_SCREEN;
  let state: PluginQueryState = {
    conditions: {},
    columns: REP05_RESULT_COLUMNS,
    rows: [],
    total: 0,
    page: 1,
    pageSize: screen.pagination?.defaultPageSize ?? 20,
    totalPages: 0,
    summary: EMPTY_SUMMARY,
    exportFormat: 'XLSX',
  };

  function command(page = state.page, pageSize = state.pageSize): PluginStatusQueryCommand {
    return { ...state.conditions, page, pageSize };
  }

  function applyView(view: PluginStatusQueryView): void {
    state = {
      ...state,
      columns: view.columns,
      rows: view.rows,
      total: view.total,
      page: view.page,
      pageSize: view.pageSize,
      totalPages: view.totalPages,
      summary: view.summary,
    };
  }

  return {
    screen,
    state: (): PluginQueryState => state,
    setCondition(field: keyof PluginQueryConditions, value: unknown): void {
      const conditions: PluginQueryConditions = { ...state.conditions };
      switch (field) {
        case 'installStatus':
          conditions.installStatus = enumArray(value, PLUGIN_INSTALL_STATUSES, '安装状态');
          break;
        case 'bundleEnableStatus':
          conditions.bundleEnableStatus = enumArray(value, PLUGIN_BUNDLE_ENABLE_STATUSES, '组合包启用状态');
          break;
        case 'compatStatus':
          conditions.compatStatus = enumArray(value, PLUGIN_COMPAT_STATUSES, '插件兼容状态');
          break;
        case 'pluginEnabledStatus':
          conditions.pluginEnabledStatus = enumArray(value, PLUGIN_ENABLED_STATUSES, '插件项启用状态');
          break;
        case 'bundleKeyword':
        case 'pluginKeyword':
          conditions[field] = optionalText({ [field]: value }, field)?.trim();
          break;
        default:
          throw uiPrecondition('不支持的查询条件', { field });
      }
      state = { ...state, conditions };
    },
    setExportFormat(format: string): void {
      state = { ...state, exportFormat: assertExportFormat(format) };
    },
    gotoPage(page: number): void {
      applyView(gateway.queryPluginStatus(command(page)));
    },
    setPageSize(pageSize: number): void {
      applyView(gateway.queryPluginStatus(command(1, pageSize)));
    },
    invoke(actionId: string, form: Readonly<Record<string, unknown>> = {}): UiActionResult {
      return runAction(gateway, screen.actions, actionId, () => {
        switch (actionId) {
          case 'actPluginQuery': {
            const view = gateway.queryPluginStatus(command());
            applyView(view);
            return {
              message: `查询完成：共 ${view.total} 条，第 ${view.page}/${Math.max(view.totalPages, 1)} 页；组合包总数 ${view.summary.totalBundles}、已安装 ${view.summary.installedBundles}、不兼容插件 ${view.summary.incompatiblePlugins}`,
              data: view,
            };
          }
          case 'actPluginQueryExport': {
            const format = assertExportFormat(optionalText(form, 'format') ?? state.exportFormat);
            const exported = gateway.exportPluginStatus({ ...command(), format });
            state = { ...state, lastExport: exported };
            return {
              message: `已导出 ${exported.rowCount} 行（${exported.format}）：${exported.fileName}`,
              data: exported,
            };
          }
          default:
            throw uiPrecondition('操作点未在本界面实现', { actionId });
        }
      });
    },
  };
}

export type PluginQueryController = ReturnType<typeof createPluginQueryController>;
