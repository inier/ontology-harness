import type { ClientScreenSpec } from '@ontology-harness/contracts';
import { S05_LAYOUT } from './layouts.js';
import {
  KB_STATUS_VALUES,
  KNOWLEDGE_LIST_PAGINATION,
  VOID_CONFIRM_SOURCE_REF,
} from './knowledge-ui-options.js';

/**
 * S05 frmKbList：10 个元素 + 5 个操作点，逐字取自 yaml/mu-ui-model.yaml L458~L553。
 * actKbVoid（FUNC-10 作废知识库）由控制器接通 Host：R-01 不通过时原样透出
 * 「请先解除应用能力绑定或重新发布应用后再作废知识库」的中文提示。
 */
export const KB_LIST_SCREEN: ClientScreenSpec = {
  screenId: 'frmKbList',
  name: '知识库维护',
  screenType: 'LIST_MAINTENANCE',
  prototypeRef: 'S05',
  layoutSourceRef: 'yaml/mu-ui-model.yaml L462~L480',
  layout: S05_LAYOUT,
  elements: [
    { id: 'btnAdd', type: 'BUTTON', label: '新增' },
    { id: 'grdList', type: 'GRID', label: '知识库列表', io: 'O' },
    { id: 'txtKbCode', type: 'TEXTBOX', label: '知识库编码', io: 'O', required: false, dataBinding: 'kbCode' },
    { id: 'txtKbName', type: 'TEXTBOX', label: '知识库名称', io: 'I_O', required: true, dataBinding: 'kbName' },
    { id: 'txtaKbDesc', type: 'TEXTAREA', label: '知识库说明', io: 'I_O', required: false, dataBinding: 'kbDescription' },
    { id: 'pslOntologyModel', type: 'POPUP_SELECT', label: '关联本体模型', io: 'I_O', required: false, dataBinding: 'ontologyModelCode' },
    { id: 'cboOntologyEnabled', type: 'COMBO', label: '本体启用状态', io: 'I_O', required: true, dataBinding: 'ontologyEnabled', optionsRef: 'ENABLED_STATUSES' },
    { id: 'btnSaveKb', type: 'BUTTON', label: '保存' },
    { id: 'btnCancel', type: 'BUTTON', label: '取消' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
    // 作废确认提示（S-06）：只读输出，承载控制器待确认态文案，二次触发才提交 FUNC-10
    { id: 'txtaKbVoidConfirm', type: 'TEXTAREA', label: '作废确认', io: 'O', required: false, dataBinding: 'voidConfirmMessage', supplementRef: VOID_CONFIRM_SOURCE_REF },
  ],
  grids: [
    {
      elementId: 'grdList',
      columns: [
        { field: 'kbCode', label: '知识库编码' },
        { field: 'kbName', label: '名称' },
        { field: 'ontologyModelCode', label: '关联本体模型' },
        { field: 'ontologyEnabled', label: '本体启用', optionsRef: 'ENABLED_STATUSES' },
        { field: 'documentCount', label: '文档数', controlType: 'NUMBER' },
        { field: 'indexedDocumentCount', label: '已索引数', controlType: 'NUMBER' },
        { field: 'kbStatus', label: '状态', optionValues: KB_STATUS_VALUES },
      ],
      rowActionIds: ['actKbEdit', 'actKbToggle', 'actKbVoid'],
      inlineEditable: false,
    },
  ],
  dialogs: [
    {
      dialogId: 'dlgKnowledgeBase',
      title: '新增/编辑知识库',
      elementIds: ['txtKbCode', 'txtKbName', 'pslOntologyModel', 'cboOntologyEnabled', 'txtaKbDesc'],
      controlsPerRow: 2,
      openedByActionId: 'actKbAdd',
      submitActionId: 'actKbSave',
      cancelElementId: 'btnCancel',
    },
  ],
  pagination: KNOWLEDGE_LIST_PAGINATION,
  actions: [
    { actionId: 'actKbAdd', name: '新增', actionType: 'BUTTON', behaviorRef: 'FUNC-06', permissionRef: ['PERM-FUNC-06'] },
    { actionId: 'actKbEdit', name: '编辑', actionType: 'BUTTON', behaviorRef: 'FUNC-06', permissionRef: ['PERM-FUNC-06'] },
    { actionId: 'actKbSave', name: '保存', actionType: 'BUTTON', behaviorRef: 'FUNC-06', permissionRef: ['PERM-FUNC-06'] },
    { actionId: 'actKbToggle', name: '启用/停用', actionType: 'BUTTON', behaviorRef: 'FUNC-09', permissionRef: ['PERM-FUNC-09'] },
    { actionId: 'actKbVoid', name: '作废', actionType: 'BUTTON', behaviorRef: 'FUNC-10', permissionRef: ['PERM-FUNC-10'] },
  ],
};
