import {
  REP01_COLUMN_LABELS,
  REP01_EXPORT_FORMATS,
  REP01_EXPORT_OPEN_ITEM_REF,
  REP01_PAGINATION,
  REP01_PAGE_SIZE_OPTIONS,
  REP01_RESULT_COLUMNS,
  REP01_SUPPLEMENT_KEYWORD,
  REP01_SUPPLEMENT_PARAMETERS,
  REP01_SUMMARY_METRICS,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import { S04_LAYOUT } from './layouts.js';

/**
 * S04 frmOntologyQuery：11 个 yaml 元素 + 2 个操作点（yaml/mu-ui-model.yaml L382~L457），
 * 另按需求 §5.2.1 增补最近发布时间从/到两个 DATEPICKER、导出格式选择与顶部汇总区，
 * 增补项一律带 supplementRef 溯源，不冒充 yaml 建模内容。
 */
export const ONTOLOGY_QUERY_SCREEN: ClientScreenSpec = {
  screenId: 'frmOntologyQuery',
  name: '本体资产查询',
  screenType: 'QUERY_LIST',
  prototypeRef: 'S04',
  layoutSourceRef: 'yaml/mu-ui-model.yaml L386~L397',
  layout: S04_LAYOUT,
  elements: [
    {
      id: 'txtModelKeyword',
      type: 'TEXTBOX',
      label: '模型关键词',
      io: 'I',
      required: false,
      dataBinding: 'modelKeyword',
      supplementRef: REP01_SUPPLEMENT_KEYWORD.openItemRef,
    },
    { id: 'txtBusinessDomain', type: 'TEXTBOX', label: '业务域', io: 'I', required: false, dataBinding: 'businessDomain' },
    { id: 'cboModelStatus', type: 'COMBO', label: '当前状态', io: 'I', required: false, dataBinding: 'currentStatus', optionsRef: 'MODEL_STATUSES' },
    { id: 'cboValidationResult', type: 'COMBO', label: '最近校验结论', io: 'I', required: false, dataBinding: 'latestValidationResult', optionsRef: 'VALIDATION_RESULTS' },
    { id: 'dtpCreatedFrom', type: 'DATEPICKER', label: '创建时间从', io: 'I', required: false, dataBinding: 'createdFrom' },
    { id: 'dtpCreatedTo', type: 'DATEPICKER', label: '创建时间到', io: 'I', required: false, dataBinding: 'createdTo' },
    { id: 'btnQuery', type: 'BUTTON', label: '查询' },
    { id: 'btnReset', type: 'BUTTON', label: '重置' },
    { id: 'btnExport', type: 'BUTTON', label: '导出' },
    { id: 'grdResult', type: 'GRID', label: '查询结果', io: 'O' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
    ...REP01_SUPPLEMENT_PARAMETERS.map((parameter) => ({
      id: parameter.name === 'releasedFrom' ? 'dtpReleasedFrom' : 'dtpReleasedTo',
      type: 'DATEPICKER' as const,
      label: parameter.label,
      io: 'I' as const,
      required: false,
      dataBinding: parameter.name,
      supplementRef: parameter.openItemRef,
    })),
    {
      id: 'cboExportFormat',
      type: 'COMBO',
      label: '导出格式',
      io: 'I',
      required: true,
      dataBinding: 'format',
      supplementRef: REP01_EXPORT_OPEN_ITEM_REF,
    },
  ],
  grids: [
    {
      elementId: 'grdResult',
      columns: REP01_RESULT_COLUMNS.map((field) => ({
        field,
        label: REP01_COLUMN_LABELS[field],
        ...(field === 'elementCount' || field === 'releaseCount'
          ? { controlType: 'NUMBER' as const }
          : {}),
        ...(field === 'currentStatus' ? { optionsRef: 'MODEL_STATUSES' as const } : {}),
        ...(field === 'latestValidationResult' ? { optionsRef: 'VALIDATION_RESULTS' as const } : {}),
        ...(field === 'updatedAt' ? { controlType: 'DATEPICKER' as const } : {}),
      })),
      rowActionIds: [],
      inlineEditable: false,
    },
  ],
  dialogs: [],
  pagination: {
    enabled: REP01_PAGINATION.enabled,
    defaultPageSize: REP01_PAGINATION.defaultPageSize,
    pageSizeOptions: REP01_PAGE_SIZE_OPTIONS,
    maxPageSize: REP01_PAGINATION.maxPageSize,
  },
  summary: {
    metrics: REP01_SUMMARY_METRICS.map((metric) => ({
      id: metric.id,
      label: metric.label,
      sourceRef: `${metric.sourceRef}（${metric.openItemRef}）`,
    })),
    scope: 'FILTERED_ALL',
  },
  actions: [
    { actionId: 'actOntoQuery', name: '查询', actionType: 'BUTTON', behaviorRef: 'Q-01', permissionRef: ['PERM-Q-01'] },
    { actionId: 'actOntoQueryExport', name: '导出', actionType: 'BUTTON', behaviorRef: 'Q-01', permissionRef: ['PERM-Q-01'] },
  ],
};

/** S04 导出格式候选：逐字取自需求 §5.2.1（OPEN-04） */
export const ONTOLOGY_QUERY_EXPORT_FORMATS = REP01_EXPORT_FORMATS.map((item) => item.format);