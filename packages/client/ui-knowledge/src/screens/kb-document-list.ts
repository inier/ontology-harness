import type { ClientScreenSpec } from '@ontology-harness/contracts';
import { S07_LAYOUT } from './layouts.js';
import {
  DOC_STATUS_VALUES,
  DOC_TYPE_VALUES,
  KNOWLEDGE_LIST_PAGINATION,
  VOID_CONFIRM_SOURCE_REF,
} from './knowledge-ui-options.js';

/**
 * S07 frmKbDocumentList：10 个元素 + 4 个操作点，逐字取自 yaml/mu-ui-model.yaml L650~L739。
 * 文件大小与正文属文件上传载荷（MU 未建模为界面元素），与 D1 的发布版本号/YAML 文本同一先例，
 * 由 invoke 的 form 参数传入。actDocVoid（FUNC-29）接通 Host 作废与 B-12 清理、B-11 实例失效。
 */
export const KB_DOCUMENT_LIST_SCREEN: ClientScreenSpec = {
  screenId: 'frmKbDocumentList',
  name: '知识文档',
  screenType: 'LIST_MAINTENANCE',
  prototypeRef: 'S07',
  layoutSourceRef: 'yaml/mu-ui-model.yaml L654~L672',
  layout: S07_LAYOUT,
  elements: [
    { id: 'btnUpload', type: 'BUTTON', label: '上传/录入' },
    { id: 'grdList', type: 'GRID', label: '知识文档列表', io: 'O' },
    { id: 'pslKb', type: 'POPUP_SELECT', label: '所属知识库', io: 'I', required: true, dataBinding: 'kbCode' },
    { id: 'pslDataSource', type: 'POPUP_SELECT', label: '来源数据源', io: 'I', required: false, dataBinding: 'dataSourceCode' },
    { id: 'txtDocName', type: 'TEXTBOX', label: '文档名称', io: 'I', required: true, dataBinding: 'docName' },
    { id: 'cboDocType', type: 'COMBO', label: '文档类型', io: 'I', required: true, dataBinding: 'docType', optionValues: DOC_TYPE_VALUES },
    { id: 'txtFileSource', type: 'TEXTBOX', label: '文件来源', io: 'I', required: true, dataBinding: 'fileSource' },
    { id: 'btnSaveDoc', type: 'BUTTON', label: '保存' },
    { id: 'btnCancel', type: 'BUTTON', label: '取消' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
    // 作废确认提示（S-06）：只读输出，承载控制器待确认态文案，二次触发才提交 FUNC-29
    { id: 'txtaDocVoidConfirm', type: 'TEXTAREA', label: '作废确认', io: 'O', required: false, dataBinding: 'voidConfirmMessage', supplementRef: VOID_CONFIRM_SOURCE_REF },
  ],
  grids: [
    {
      elementId: 'grdList',
      columns: [
        { field: 'kbName', label: '所属知识库' },
        { field: 'docName', label: '文档名称' },
        { field: 'docType', label: '文档类型', optionValues: DOC_TYPE_VALUES },
        { field: 'docStatus', label: '文档状态', optionValues: DOC_STATUS_VALUES },
        { field: 'parseTaskId', label: '解析任务标识' },
        { field: 'lastIndexTime', label: '最后索引时间', controlType: 'DATEPICKER' },
      ],
      rowActionIds: ['actDocParse', 'actDocVoid'],
      inlineEditable: false,
    },
  ],
  dialogs: [
    {
      dialogId: 'dlgDocument',
      title: '上传/录入知识文档',
      elementIds: ['pslKb', 'pslDataSource', 'txtDocName', 'cboDocType', 'txtFileSource'],
      controlsPerRow: 2,
      openedByActionId: 'actDocUpload',
      submitActionId: 'actDocSave',
      cancelElementId: 'btnCancel',
    },
  ],
  pagination: KNOWLEDGE_LIST_PAGINATION,
  actions: [
    { actionId: 'actDocUpload', name: '上传/录入', actionType: 'BUTTON', behaviorRef: 'FUNC-07', permissionRef: ['PERM-FUNC-07'] },
    { actionId: 'actDocSave', name: '保存', actionType: 'BUTTON', behaviorRef: 'FUNC-07', permissionRef: ['PERM-FUNC-07'] },
    { actionId: 'actDocParse', name: '解析/重新解析', actionType: 'BUTTON', behaviorRef: 'FUNC-08', permissionRef: ['PERM-FUNC-08'] },
    { actionId: 'actDocVoid', name: '作废', actionType: 'BUTTON', behaviorRef: 'FUNC-29', permissionRef: ['PERM-FUNC-29'] },
  ],
};
