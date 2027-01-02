import type { ClientScreenSpec } from '@ontology-harness/contracts';
import { GOVERNANCE_DASHBOARD_LAYOUT } from './layouts.js';
import { GOVERNANCE_PAGINATION, GOVERNANCE_UI_SOURCE_REF } from './governance-ui-options.js';

export const GOVERNANCE_DASHBOARD_SCREEN: ClientScreenSpec = {
  screenId: 'frmGovernanceDashboard',
  name: '治理观测总览',
  screenType: 'LIST_MAINTENANCE',
  prototypeRef: 'SUPP-S9-DASHBOARD',
  layoutSourceRef: GOVERNANCE_UI_SOURCE_REF,
  layout: GOVERNANCE_DASHBOARD_LAYOUT,
  elements: [
    { id: 'btnQuery', type: 'BUTTON', label: '查询' },
    { id: 'btnScan', type: 'BUTTON', label: '保鲜扫描' },
    { id: 'btnExportDashboard', type: 'BUTTON', label: '导出总览' },
    { id: 'grdMetrics', type: 'GRID', label: '治理指标', io: 'O' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
  ],
  grids: [
    {
      elementId: 'grdMetrics',
      columns: [
        { field: 'metricId', label: '指标标识' },
        { field: 'label', label: '指标名称' },
        { field: 'value', label: '指标值', controlType: 'NUMBER' },
        { field: 'formula', label: '计算公式' },
        { field: 'dataPath', label: '数据路径' },
        { field: 'implementedInSlice', label: '本切片已实现' },
        { field: 'degradationReason', label: '降级说明' },
      ],
      rowActionIds: [],
      inlineEditable: false,
    },
  ],
  dialogs: [],
  pagination: GOVERNANCE_PAGINATION,
  actions: [
    { actionId: 'actGovDashboardQuery', name: '查询', actionType: 'BUTTON', behaviorRef: 'GOV-01', permissionRef: ['PERM-GOV-01'] },
    { actionId: 'actGovFreshnessScan', name: '保鲜扫描', actionType: 'BUTTON', behaviorRef: 'GOV-02', permissionRef: ['PERM-GOV-02'] },
    { actionId: 'actGovDashboardExport', name: '导出总览', actionType: 'BUTTON', behaviorRef: 'GOV-04', permissionRef: ['PERM-GOV-04'] },
  ],
};
