import type { ClientScreenSpec } from '@ontology-harness/contracts';
import { S09_LAYOUT } from './layouts.js';
import {
  DOC_TYPE_VALUES,
  KNOWLEDGE_LIST_PAGINATION,
  SEARCH_EVIDENCE_SOURCE_REF,
  SEARCH_GRAPH_ENHANCED_SOURCE_REF,
} from './knowledge-ui-options.js';

/**
 * S09 frmKbSearchTest：6 个 yaml 元素 + 1 个操作点（yaml/mu-ui-model.yaml L813~L859），
 * 另按 FUNC-11 操作步骤 3 增补「本体图谱增强」开关（本切片只留扩展点，图不可用时降级普通 RAG）。
 * MU 布局画了分页，而 Host 检索一次返回 topK 条命中、不分页，故分页由界面本地切片承担。
 * 结果三列逐字取自原型；另按工单 L26/L41 追加上下文证据列（溯源完整性/缺失字段/溯源路径），
 * 增补列带 supplementRef，不冒充 yaml 建模内容。
 */
export const KB_SEARCH_TEST_SCREEN: ClientScreenSpec = {
  screenId: 'frmKbSearchTest',
  name: '知识检索测试',
  screenType: 'QUERY_LIST',
  prototypeRef: 'S09',
  layoutSourceRef: 'yaml/mu-ui-model.yaml L817~L826',
  layout: S09_LAYOUT,
  elements: [
    { id: 'pslKb', type: 'POPUP_SELECT', label: '知识库', io: 'I', required: true, dataBinding: 'kbCode' },
    { id: 'txtKeyword', type: 'TEXTBOX', label: '检索关键词/问题', io: 'I', required: true, dataBinding: 'keyword' },
    { id: 'cboDocType', type: 'COMBO', label: '文档类型', io: 'I', required: false, dataBinding: 'docType', optionValues: DOC_TYPE_VALUES },
    { id: 'btnSearch', type: 'BUTTON', label: '检索' },
    { id: 'grdResult', type: 'GRID', label: '检索结果', io: 'O' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
    {
      id: 'chkGraphEnhanced',
      type: 'CHECKBOX',
      label: '本体图谱增强',
      io: 'I',
      required: false,
      dataBinding: 'graphEnhanced',
      supplementRef: SEARCH_GRAPH_ENHANCED_SOURCE_REF,
    },
  ],
  grids: [
    {
      elementId: 'grdResult',
      columns: [
        { field: 'chunkSeq', label: '分块序号', controlType: 'NUMBER' },
        { field: 'docName', label: '来源文档' },
        { field: 'chunkSummary', label: '命中分块摘要' },
        {
          field: 'provenanceCompleteness',
          label: '溯源完整性',
          supplementRef: SEARCH_EVIDENCE_SOURCE_REF,
        },
        {
          field: 'missingProvenanceFields',
          label: '缺失溯源字段',
          supplementRef: SEARCH_EVIDENCE_SOURCE_REF,
        },
        { field: 'evidenceTrace', label: '对象/链接溯源路径', supplementRef: SEARCH_EVIDENCE_SOURCE_REF },
      ],
      rowActionIds: [],
      inlineEditable: false,
    },
  ],
  dialogs: [],
  pagination: KNOWLEDGE_LIST_PAGINATION,
  actions: [
    { actionId: 'actKbSearch', name: '检索', actionType: 'BUTTON', behaviorRef: 'FUNC-11', permissionRef: ['PERM-FUNC-11'] },
  ],
};
