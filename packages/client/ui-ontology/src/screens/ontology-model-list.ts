import {
  REP01_PAGINATION,
  REP01_PAGE_SIZE_OPTIONS,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import { S01_LAYOUT } from './layouts.js';

/**
 * S01 frmOntologyModelList：12 个元素 + 9 个操作点，逐字取自 yaml/mu-ui-model.yaml L80~L206。
 * layout 为 MU block scalar 的逐字副本（受限 YAML 编解码器不支持块标量，故在 TS 中保真保存）。
 */
export const ONTOLOGY_MODEL_LIST_SCREEN: ClientScreenSpec = {
  screenId: 'frmOntologyModelList',
  name: '本体模型维护',
  screenType: 'LIST_MAINTENANCE',
  prototypeRef: 'S01',
  layoutSourceRef: 'yaml/mu-ui-model.yaml L84~L103',
  layout: S01_LAYOUT,
  elements: [
    { id: 'btnAdd', type: 'BUTTON', label: '新增' },
    { id: 'btnImport', type: 'BUTTON', label: '导入' },
    { id: 'btnExport', type: 'BUTTON', label: '导出' },
    { id: 'grdList', type: 'GRID', label: '本体模型列表', io: 'O' },
    { id: 'txtModelCode', type: 'TEXTBOX', label: '模型编码', io: 'O', required: false, dataBinding: 'modelCode' },
    { id: 'txtModelName', type: 'TEXTBOX', label: '模型名称', io: 'I_O', required: true, dataBinding: 'modelName' },
    { id: 'txtBusinessDomain', type: 'TEXTBOX', label: '业务域', io: 'I_O', required: true, dataBinding: 'businessDomain' },
    { id: 'txtOwner', type: 'TEXTBOX', label: '业务负责人', io: 'I_O', required: false, dataBinding: 'businessOwner' },
    { id: 'txtaModelDesc', type: 'TEXTAREA', label: '模型说明', io: 'I_O', required: false, dataBinding: 'modelDescription' },
    { id: 'btnSaveModel', type: 'BUTTON', label: '保存' },
    { id: 'btnCancel', type: 'BUTTON', label: '取消' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
  ],
  grids: [
    {
      elementId: 'grdList',
      columns: [
        { field: 'modelCode', label: '模型编码' },
        { field: 'modelName', label: '模型名称' },
        { field: 'businessDomain', label: '业务域' },
        { field: 'currentStatus', label: '当前状态', optionsRef: 'MODEL_STATUSES' },
        { field: 'currentVersionNo', label: '当前版本号' },
        { field: 'latestValidationResult', label: '最近校验结论', optionsRef: 'VALIDATION_RESULTS' },
      ],
      rowActionIds: [
        'actOntoModelEdit',
        'actOntoModelDelete',
        'actOntoModelValidate',
        'actOntoModelPublish',
        'actOntoModelArchive',
      ],
      inlineEditable: false,
    },
  ],
  dialogs: [
    {
      dialogId: 'dlgOntologyModel',
      title: '新增/编辑本体模型',
      elementIds: ['txtModelCode', 'txtModelName', 'txtBusinessDomain', 'txtOwner', 'txtaModelDesc'],
      controlsPerRow: 2,
      openedByActionId: 'actOntoModelAdd',
      submitActionId: 'actOntoModelSave',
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
    { actionId: 'actOntoModelAdd', name: '新增', actionType: 'BUTTON', behaviorRef: 'FUNC-01', permissionRef: ['PERM-FUNC-01'] },
    { actionId: 'actOntoModelEdit', name: '编辑', actionType: 'BUTTON', behaviorRef: 'FUNC-01', permissionRef: ['PERM-FUNC-01'] },
    { actionId: 'actOntoModelSave', name: '保存', actionType: 'BUTTON', behaviorRef: 'FUNC-01', permissionRef: ['PERM-FUNC-01'] },
    { actionId: 'actOntoModelDelete', name: '删除', actionType: 'BUTTON', behaviorRef: 'FUNC-28', permissionRef: ['PERM-FUNC-28'] },
    { actionId: 'actOntoModelValidate', name: '校验', actionType: 'BUTTON', behaviorRef: 'FUNC-02', permissionRef: ['PERM-FUNC-02'] },
    { actionId: 'actOntoModelPublish', name: '发布', actionType: 'BUTTON', behaviorRef: 'FUNC-03', permissionRef: ['PERM-FUNC-03'] },
    { actionId: 'actOntoModelArchive', name: '归档', actionType: 'BUTTON', behaviorRef: 'FUNC-04', permissionRef: ['PERM-FUNC-04'] },
    { actionId: 'actOntoModelImport', name: '导入', actionType: 'BUTTON', behaviorRef: 'FUNC-05', permissionRef: ['PERM-FUNC-05'] },
    { actionId: 'actOntoModelExport', name: '导出', actionType: 'BUTTON', behaviorRef: 'FUNC-05', permissionRef: ['PERM-FUNC-05'] },
  ],
};