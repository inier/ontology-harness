import {
  REP02_COLUMN_LABELS,
  REP02_RESULT_COLUMNS,
  REP02_SUMMARY_METRICS,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import { S08_LAYOUT } from './layouts.js';
import {
  DOC_STATUS_VALUES,
  DOC_TYPE_VALUES,
  KNOWLEDGE_EXPORT_FORMATS,
  KNOWLEDGE_QUERY_PAGINATION,
  KNOWLEDGE_SUPPLEMENT_SOURCE_REF,
} from './knowledge-ui-options.js';

/**
 * S08 frmKbDocQuery：10 个 yaml 元素 + 2 个操作点（yaml/mu-ui-model.yaml L740~L812），
 * 另按需求 §5.2.2 增补关键词（C07）、文件大小从/到（C08/C09）、导出格式与顶部五项汇总，
 * 增补项一律带 supplementRef 溯源，不冒充 yaml 建模内容。
 * 结果 11 列与排序、分页口径逐字取自 REP-02。
 */
export const KB_DOC_QUERY_SCREEN: ClientScreenSpec = {
  screenId: 'frmKbDocQuery',
  name: '知识库查询',
  screenType: 'QUERY_LIST',
  prototypeRef: 'S08',
  layoutSourceRef: 'yaml/mu-ui-model.yaml L744~L755',
  layout: S08_LAYOUT,
  elements: [
    { id: 'pslKb', type: 'POPUP_SELECT', label: '知识库', io: 'I', required: false, dataBinding: 'kbCode' },
    { id: 'pslDataSource', type: 'POPUP_SELECT', label: '来源数据源', io: 'I', required: false, dataBinding: 'dataSourceCode' },
    { id: 'cboDocStatus', type: 'COMBO', label: '文档状态', io: 'I', required: false, dataBinding: 'docStatus', optionValues: DOC_STATUS_VALUES },
    { id: 'cboDocType', type: 'COMBO', label: '文档类型', io: 'I', required: false, dataBinding: 'docType', optionValues: DOC_TYPE_VALUES },
    { id: 'dtpIndexFrom', type: 'DATEPICKER', label: '索引时间从', io: 'I', required: false, dataBinding: 'indexFrom' },
    { id: 'dtpIndexTo', type: 'DATEPICKER', label: '索引时间到', io: 'I', required: false, dataBinding: 'indexTo' },
    { id: 'btnQuery', type: 'BUTTON', label: '查询' },
    { id: 'btnExport', type: 'BUTTON', label: '导出' },
    { id: 'grdResult', type: 'GRID', label: '查询结果', io: 'O' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
    {
      id: 'txtKeyword',
      type: 'TEXTBOX',
      label: '关键词',
      io: 'I',
      required: false,
      dataBinding: 'keyword',
      supplementRef: KNOWLEDGE_SUPPLEMENT_SOURCE_REF,
    },
    {
      id: 'numFileSizeFrom',
      type: 'NUMBER',
      label: '文件大小从(KB)',
      io: 'I',
      required: false,
      dataBinding: 'fileSizeFrom',
      supplementRef: KNOWLEDGE_SUPPLEMENT_SOURCE_REF,
    },
    {
      id: 'numFileSizeTo',
      type: 'NUMBER',
      label: '文件大小到(KB)',
      io: 'I',
      required: false,
      dataBinding: 'fileSizeTo',
      supplementRef: KNOWLEDGE_SUPPLEMENT_SOURCE_REF,
    },
    {
      id: 'cboExportFormat',
      type: 'COMBO',
      label: '导出格式',
      io: 'I',
      required: true,
      dataBinding: 'format',
      optionValues: KNOWLEDGE_EXPORT_FORMATS,
      supplementRef: KNOWLEDGE_SUPPLEMENT_SOURCE_REF,
    },
  ],
  grids: [
    {
      elementId: 'grdResult',
      columns: REP02_RESULT_COLUMNS.map((field) => ({
        field,
        label: REP02_COLUMN_LABELS[field],
        ...(field === 'fileSizeKb' ? { controlType: 'NUMBER' as const } : {}),
        ...(field === 'lastIndexTime' ? { controlType: 'DATEPICKER' as const } : {}),
        ...(field === 'docStatus' ? { optionValues: DOC_STATUS_VALUES } : {}),
        ...(field === 'docType' ? { optionValues: DOC_TYPE_VALUES } : {}),
      })),
      rowActionIds: [],
      inlineEditable: false,
    },
  ],
  dialogs: [],
  pagination: KNOWLEDGE_QUERY_PAGINATION,
  summary: {
    metrics: REP02_SUMMARY_METRICS.map((metric) => ({
      id: metric.id,
      label: metric.label,
      sourceRef: metric.sourceRef,
    })),
    scope: 'FILTERED_ALL',
  },
  actions: [
    { actionId: 'actDocQuery', name: '查询', actionType: 'BUTTON', behaviorRef: 'Q-02', permissionRef: ['PERM-Q-02'] },
    { actionId: 'actDocQueryExport', name: '导出', actionType: 'BUTTON', behaviorRef: 'Q-02', permissionRef: ['PERM-Q-02'] },
  ],
};