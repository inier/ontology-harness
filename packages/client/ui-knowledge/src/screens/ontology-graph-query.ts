import {
  REP06_COLUMN_LABELS,
  REP06_PROVENANCE_COLUMN_LABELS,
  REP06_RESULT_COLUMNS,
  REP06_SUMMARY_METRICS,
  REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import { S10_LAYOUT } from './layouts.js';
import {
  GRAPH_EXPORT_FORMATS,
  GRAPH_MODEL_FILTER_SOURCE_REF,
  GRAPH_PROVENANCE_SOURCE_REF,
  GRAPH_QUERY_PAGINATION,
  GRAPH_SUPPLEMENT_SOURCE_REF,
  LINK_STATUS_VALUES,
  OBJECT_STATUS_VALUES,
} from './knowledge-ui-options.js';

/**
 * S10 frmOntologyGraphQuery：10 个 yaml 元素 + 2 个操作点（yaml/mu-ui-model.yaml L860~L932），
 * 另按需求 §5.2.6 增补关键词（C06 双字段 OR）、来源文档（C09）与导出格式，
 * 增补项一律带 supplementRef 溯源，不冒充 yaml 建模内容。
 * 结果 yaml 基准 11 列、顶部两项汇总与分页口径逐字取自 REP-06；链接实例明细不进主表列，
 * 由控制器 state().links 承载（XLSX 第二工作表数据源）。
 * 另按工单 M7 L19 在基准列之后追加溯源增补列，并补 C02「本体模型」筛选元素（S-05）。
 */
export const ONTOLOGY_GRAPH_QUERY_SCREEN: ClientScreenSpec = {
  screenId: 'frmOntologyGraphQuery',
  name: '本体图谱查询',
  screenType: 'QUERY_LIST',
  prototypeRef: 'S10',
  layoutSourceRef: 'yaml/mu-ui-model.yaml L864~L875',
  layout: S10_LAYOUT,
  elements: [
    { id: 'pslKb', type: 'POPUP_SELECT', label: '知识库', io: 'I', required: false, dataBinding: 'kbCode' },
    { id: 'txtObjectTypeKey', type: 'TEXTBOX', label: '对象类型标识', io: 'I', required: false, dataBinding: 'objectTypeKey' },
    { id: 'txtCanonicalName', type: 'TEXTBOX', label: '规范名称', io: 'I', required: false, dataBinding: 'canonicalName' },
    { id: 'txtLinkTypeKey', type: 'TEXTBOX', label: '链接类型标识', io: 'I', required: false, dataBinding: 'linkTypeKey' },
    { id: 'cboObjectStatus', type: 'COMBO', label: '对象状态', io: 'I', required: false, dataBinding: 'objectStatus', optionValues: OBJECT_STATUS_VALUES },
    { id: 'cboLinkStatus', type: 'COMBO', label: '链接状态', io: 'I', required: false, dataBinding: 'linkStatus', optionValues: LINK_STATUS_VALUES },
    { id: 'btnQuery', type: 'BUTTON', label: '查询' },
    { id: 'btnExport', type: 'BUTTON', label: '导出' },
    { id: 'grdResult', type: 'GRID', label: '对象实例与链接结果', io: 'O' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
    {
      id: 'txtKeyword',
      type: 'TEXTBOX',
      label: '关键词',
      io: 'I',
      required: false,
      dataBinding: 'keyword',
      supplementRef: GRAPH_SUPPLEMENT_SOURCE_REF,
    },
    {
      id: 'txtSourceDocKeyword',
      type: 'TEXTBOX',
      label: '来源文档',
      io: 'I',
      required: false,
      dataBinding: 'sourceDocKeyword',
      supplementRef: GRAPH_SUPPLEMENT_SOURCE_REF,
    },
    {
      id: 'pslModel',
      type: 'POPUP_SELECT',
      label: '本体模型',
      io: 'I',
      required: false,
      dataBinding: 'modelCode',
      supplementRef: GRAPH_MODEL_FILTER_SOURCE_REF,
    },
    {
      id: 'cboExportFormat',
      type: 'COMBO',
      label: '导出格式',
      io: 'I',
      required: true,
      dataBinding: 'format',
      optionValues: GRAPH_EXPORT_FORMATS,
      supplementRef: GRAPH_SUPPLEMENT_SOURCE_REF,
    },
  ],
  grids: [
    {
      elementId: 'grdResult',
      columns: [
        ...REP06_RESULT_COLUMNS.map((field) => ({
          field,
          label: REP06_COLUMN_LABELS[field],
          ...(field === 'sourceChunkSeq' || field === 'validLinkCount' ? { controlType: 'NUMBER' as const } : {}),
          ...(field === 'objectStatus' ? { optionValues: OBJECT_STATUS_VALUES } : {}),
        })),
        ...REP06_SUPPLEMENT_PROVENANCE_COLUMNS.map((field) => ({
          field,
          label: REP06_PROVENANCE_COLUMN_LABELS[field],
          ...(field === 'confidence' ? { controlType: 'NUMBER' as const } : {}),
          supplementRef: GRAPH_PROVENANCE_SOURCE_REF,
        })),
      ],
      rowActionIds: [],
      inlineEditable: false,
    },
  ],
  dialogs: [],
  pagination: GRAPH_QUERY_PAGINATION,
  summary: {
    metrics: REP06_SUMMARY_METRICS.map((metric) => ({
      id: metric.id,
      label: metric.label,
      sourceRef: metric.sourceRef,
    })),
    scope: 'FILTERED_ALL',
  },
  actions: [
    { actionId: 'actGraphQuery', name: '查询', actionType: 'BUTTON', behaviorRef: 'Q-06', permissionRef: ['PERM-Q-06'] },
    { actionId: 'actGraphQueryExport', name: '导出', actionType: 'BUTTON', behaviorRef: 'Q-06', permissionRef: ['PERM-Q-06'] },
  ],
};
