import type { ClientScreenSpec } from '@ontology-harness/contracts';
import { S02_LAYOUT } from './layouts.js';

/**
 * S02 frmOntologyElementEdit：12 个元素 + 6 个操作点，逐字取自 yaml/mu-ui-model.yaml L207~L301。
 * 从表表格内动态维护：增加行/删除行只改待保存草稿，持久化统一走 actElementSave（FUNC-01）。
 */
export const ONTOLOGY_ELEMENT_EDIT_SCREEN: ClientScreenSpec = {
  screenId: 'frmOntologyElementEdit',
  name: '本体元素定义',
  screenType: 'MASTER_DETAIL_FORM',
  prototypeRef: 'S02',
  layoutSourceRef: 'yaml/mu-ui-model.yaml L211~L223',
  layout: S02_LAYOUT,
  elements: [
    { id: 'txtModelName', type: 'TEXTBOX', label: '模型名称', io: 'O', dataBinding: 'modelName' },
    { id: 'txtBusinessDomain', type: 'TEXTBOX', label: '业务域', io: 'O', dataBinding: 'businessDomain' },
    { id: 'txtOwner', type: 'TEXTBOX', label: '业务负责人', io: 'O', dataBinding: 'businessOwner' },
    { id: 'grdElements', type: 'GRID', label: '本体元素定义（从表）', io: 'I_O' },
    { id: 'btnAddRow', type: 'BUTTON', label: '增加行' },
    { id: 'btnSaveElements', type: 'BUTTON', label: '保存' },
    { id: 'btnValidate', type: 'BUTTON', label: '校验' },
    { id: 'btnPublish', type: 'BUTTON', label: '发布' },
    { id: 'btnArchive', type: 'BUTTON', label: '归档' },
    { id: 'btnImport', type: 'BUTTON', label: '导入' },
    { id: 'btnExport', type: 'BUTTON', label: '导出' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
  ],
  grids: [
    {
      elementId: 'grdElements',
      columns: [
        { field: 'elementType', label: '元素类型', controlType: 'COMBO', optionsRef: 'ELEMENT_TYPES', editable: true, required: true },
        { field: 'elementKey', label: '元素标识', controlType: 'TEXTBOX', editable: true, required: true },
        { field: 'elementName', label: '元素名称', controlType: 'TEXTBOX', editable: true, required: true },
        { field: 'parentDefKey', label: '上级定义', controlType: 'TEXTBOX', editable: true },
        { field: 'relatedDefKey', label: '关联定义', controlType: 'TEXTBOX', editable: true },
        { field: 'definitionContent', label: '定义内容', controlType: 'TEXTAREA', editable: true, required: true },
        { field: 'enabledStatus', label: '启停', controlType: 'COMBO', optionsRef: 'ENABLED_STATUSES', editable: true },
      ],
      rowActionIds: [],
      inlineEditable: true,
      deleteRowLabel: '删除',
    },
  ],
  dialogs: [],
  actions: [
    { actionId: 'actElementSave', name: '保存', actionType: 'BUTTON', behaviorRef: 'FUNC-01', permissionRef: ['PERM-FUNC-01'] },
    { actionId: 'actElementValidate', name: '校验', actionType: 'BUTTON', behaviorRef: 'FUNC-02', permissionRef: ['PERM-FUNC-02'] },
    { actionId: 'actElementPublish', name: '发布', actionType: 'BUTTON', behaviorRef: 'FUNC-03', permissionRef: ['PERM-FUNC-03'] },
    { actionId: 'actElementArchive', name: '归档', actionType: 'BUTTON', behaviorRef: 'FUNC-04', permissionRef: ['PERM-FUNC-04'] },
    { actionId: 'actElementImport', name: '导入', actionType: 'BUTTON', behaviorRef: 'FUNC-05', permissionRef: ['PERM-FUNC-05'] },
    { actionId: 'actElementExport', name: '导出', actionType: 'BUTTON', behaviorRef: 'FUNC-05', permissionRef: ['PERM-FUNC-05'] },
  ],
};