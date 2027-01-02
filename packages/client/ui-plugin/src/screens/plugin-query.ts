import {
  REP05_COLUMN_LABELS,
  REP05_RESULT_COLUMNS,
  REP05_SUMMARY_METRICS,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import { S19_LAYOUT } from './layouts.js';
import {
  PLUGIN_BUNDLE_ENABLE_STATUS_VALUES,
  PLUGIN_COMPAT_STATUS_VALUES,
  PLUGIN_ENABLED_STATUS_VALUES,
  PLUGIN_EXPORT_FORMATS,
  PLUGIN_INSTALL_STATUS_VALUES,
  PLUGIN_QUERY_PAGINATION,
  PLUGIN_SUPPLEMENT_SOURCE_REF,
} from './plugin-ui-options.js';

/**
 * S19 frmPluginQuery：10 个 yaml 元素 + 2 个操作点（yaml/mu-ui-model.yaml L1634~L1735），
 * 另按需求 §5.2.5 增补导出格式下拉、顶部三项汇总与第 12 列增补溯源。
 * 结果 14 列与列名逐字取自 REP-05（第 12 列以 yaml resultColumns.label「插件项启用状态」为准，
 * MU 布局框内简写「启用状态」，见 D5-OPEN-03）。
 */
export const PLUGIN_QUERY_SCREEN: ClientScreenSpec = {
  screenId: 'frmPluginQuery',
  name: '插件状态查询',
  screenType: 'QUERY_LIST',
  prototypeRef: 'S19',
  layoutSourceRef: 'yaml/mu-ui-model.yaml L1638~L1649',
  layout: S19_LAYOUT,
  elements: [
    { id: 'cboInstallStatus', type: 'COMBO', label: '安装状态', io: 'I', required: false, dataBinding: 'installStatus', optionValues: PLUGIN_INSTALL_STATUS_VALUES },
    { id: 'cboBundleEnableStatus', type: 'COMBO', label: '组合包启用状态', io: 'I', required: false, dataBinding: 'bundleEnableStatus', optionValues: PLUGIN_BUNDLE_ENABLE_STATUS_VALUES },
    { id: 'cboCompatStatus', type: 'COMBO', label: '插件兼容状态', io: 'I', required: false, dataBinding: 'compatStatus', optionValues: PLUGIN_COMPAT_STATUS_VALUES },
    { id: 'cboPluginEnabledStatus', type: 'COMBO', label: '插件项启用状态', io: 'I', required: false, dataBinding: 'pluginEnabledStatus', optionValues: PLUGIN_ENABLED_STATUS_VALUES },
    { id: 'txtBundleKeyword', type: 'TEXTBOX', label: '组合包关键词', io: 'I', required: false, dataBinding: 'bundleKeyword' },
    { id: 'txtPluginKeyword', type: 'TEXTBOX', label: '插件关键词', io: 'I', required: false, dataBinding: 'pluginKeyword' },
    { id: 'btnQuery', type: 'BUTTON', label: '查询' },
    { id: 'btnExport', type: 'BUTTON', label: '导出' },
    { id: 'grdResult', type: 'GRID', label: '查询结果', io: 'O' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
    {
      id: 'cboExportFormat',
      type: 'COMBO',
      label: '导出格式',
      io: 'I',
      required: true,
      dataBinding: 'format',
      optionValues: PLUGIN_EXPORT_FORMATS,
      supplementRef: PLUGIN_SUPPLEMENT_SOURCE_REF,
    },
  ],
  grids: [
    {
      elementId: 'grdResult',
      columns: REP05_RESULT_COLUMNS.map((field) => ({
        field,
        label: REP05_COLUMN_LABELS[field],
        ...(field === 'pluginCount' || field === 'compatibleCount' || field === 'incompatibleCount'
          ? { controlType: 'NUMBER' as const }
          : {}),
        ...(field === 'lastModifiedTime' ? { controlType: 'DATEPICKER' as const } : {}),
        ...(field === 'installStatus' ? { optionValues: PLUGIN_INSTALL_STATUS_VALUES } : {}),
        ...(field === 'enableStatus' ? { optionValues: PLUGIN_BUNDLE_ENABLE_STATUS_VALUES } : {}),
        ...(field === 'compatStatus' ? { optionValues: PLUGIN_COMPAT_STATUS_VALUES } : {}),
        ...(field === 'pluginEnabledStatus'
          ? { optionValues: PLUGIN_ENABLED_STATUS_VALUES, supplementRef: PLUGIN_SUPPLEMENT_SOURCE_REF }
          : {}),
      })),
      rowActionIds: [],
      inlineEditable: false,
    },
  ],
  dialogs: [],
  pagination: PLUGIN_QUERY_PAGINATION,
  summary: {
    metrics: REP05_SUMMARY_METRICS.map((metric) => ({
      id: metric.id,
      label: metric.label,
      sourceRef: metric.sourceRef,
    })),
    scope: 'FILTERED_ALL',
  },
  actions: [
    { actionId: 'actPluginQuery', name: '查询', actionType: 'BUTTON', behaviorRef: 'Q-05', permissionRef: ['PERM-Q-05'] },
    { actionId: 'actPluginQueryExport', name: '导出', actionType: 'BUTTON', behaviorRef: 'Q-05', permissionRef: ['PERM-Q-05'] },
  ],
};
