import {
  REP01_PAGINATION,
  REP01_PAGE_SIZE_OPTIONS,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import { S03_LAYOUT } from './layouts.js';

/** S03 frmOntologyReleaseList：8 个元素 + 4 个操作点，逐字取自 yaml/mu-ui-model.yaml L302~L381 */
export const ONTOLOGY_RELEASE_LIST_SCREEN: ClientScreenSpec = {
  screenId: 'frmOntologyReleaseList',
  name: '本体发布版本',
  screenType: 'LIST_MAINTENANCE',
  prototypeRef: 'S03',
  layoutSourceRef: 'yaml/mu-ui-model.yaml L306~L324',
  layout: S03_LAYOUT,
  elements: [
    { id: 'btnPublishNew', type: 'BUTTON', label: '发布新版本' },
    { id: 'grdList', type: 'GRID', label: '发布版本列表', io: 'O' },
    { id: 'pslModel', type: 'POPUP_SELECT', label: '本体模型', io: 'I', required: true, dataBinding: 'modelCode' },
    { id: 'txtVersionNo', type: 'TEXTBOX', label: '发布版本号', io: 'I', required: true, dataBinding: 'releaseVersionNo' },
    { id: 'txtaReleaseNote', type: 'TEXTAREA', label: '发布说明', io: 'I', required: false, dataBinding: 'releaseNote' },
    { id: 'btnConfirmPublish', type: 'BUTTON', label: '确认发布' },
    { id: 'btnCancel', type: 'BUTTON', label: '取消' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
  ],
  grids: [
    {
      elementId: 'grdList',
      columns: [
        { field: 'releaseVersionNo', label: '发布版本号' },
        { field: 'modelName', label: '所属本体模型' },
        { field: 'releaseTime', label: '发布时间', controlType: 'DATEPICKER' },
        { field: 'releaseStatus', label: '版本状态', optionsRef: 'RELEASE_STATUSES' },
        { field: 'releaseNote', label: '发布说明' },
      ],
      rowActionIds: ['actReleaseOffline', 'actReleaseArchive'],
      inlineEditable: false,
    },
  ],
  dialogs: [
    {
      dialogId: 'dlgOntologyRelease',
      title: '发布本体模型版本',
      elementIds: ['pslModel', 'txtVersionNo', 'txtaReleaseNote'],
      controlsPerRow: 2,
      openedByActionId: 'actReleaseNew',
      submitActionId: 'actReleaseConfirm',
      cancelElementId: 'btnCancel',
    },
  ],
  pagination: {
    enabled: REP01_PAGINATION.enabled,
    defaultPageSize: REP01_PAGINATION.defaultPageSize,
    pageSizeOptions: REP01_PAGE_SIZE_OPTIONS,
    maxPageSize: REP01_PAGINATION.maxPageSize,
  },
  actions: [
    { actionId: 'actReleaseNew', name: '发布新版本', actionType: 'SUBMIT', behaviorRef: 'FUNC-03', permissionRef: ['PERM-FUNC-03'] },
    { actionId: 'actReleaseConfirm', name: '确认发布', actionType: 'SUBMIT', behaviorRef: 'FUNC-03', permissionRef: ['PERM-FUNC-03'] },
    { actionId: 'actReleaseOffline', name: '下线', actionType: 'BUTTON', behaviorRef: 'FUNC-27', permissionRef: ['PERM-FUNC-27'] },
    { actionId: 'actReleaseArchive', name: '归档', actionType: 'BUTTON', behaviorRef: 'FUNC-27', permissionRef: ['PERM-FUNC-27'] },
  ],
};