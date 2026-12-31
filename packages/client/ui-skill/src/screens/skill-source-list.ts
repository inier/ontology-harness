import type { ClientScreenSpec } from '@ontology-harness/contracts';
import { S11_LAYOUT } from './layouts.js';
import {
  SKILL_LIST_PAGINATION,
  SKILL_SOURCE_TYPE_VALUES,
} from './skill-ui-options.js';

/**
 * S11 frmSkillSourceList：10 个元素 + 4 个操作点，逐字取自 yaml/mu-ui-model.yaml L933~L1022。
 * 四个操作点全部落在 FUNC-12（登记/维护技能来源），行内启用/停用亦调 FUNC-12，
 * 与 Host skill_source_save / skill_source_toggle 两个工具一一对应。
 */
export const SKILL_SOURCE_LIST_SCREEN: ClientScreenSpec = {
  screenId: 'frmSkillSourceList',
  name: '技能来源',
  screenType: 'LIST_MAINTENANCE',
  prototypeRef: 'S11',
  layoutSourceRef: 'yaml/mu-ui-model.yaml L937~L955',
  layout: S11_LAYOUT,
  elements: [
    { id: 'btnAdd', type: 'BUTTON', label: '新增' },
    { id: 'grdList', type: 'GRID', label: '技能来源列表', io: 'O' },
    { id: 'txtSourceName', type: 'TEXTBOX', label: '来源名称', io: 'I_O', required: true, dataBinding: 'sourceName' },
    { id: 'cboSourceType', type: 'COMBO', label: '来源类型', io: 'I_O', required: true, dataBinding: 'sourceType', optionValues: SKILL_SOURCE_TYPE_VALUES },
    { id: 'txtSourcePath', type: 'TEXTBOX', label: '来源路径', io: 'I_O', required: true, dataBinding: 'sourcePath' },
    { id: 'cboSourceStatus', type: 'COMBO', label: '来源状态', io: 'I_O', required: true, dataBinding: 'sourceStatus', optionsRef: 'ENABLED_STATUSES' },
    { id: 'txtaRemark', type: 'TEXTAREA', label: '备注', io: 'I_O', required: false, dataBinding: 'remark' },
    { id: 'btnSaveSource', type: 'BUTTON', label: '保存' },
    { id: 'btnCancel', type: 'BUTTON', label: '取消' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
  ],
  grids: [
    {
      elementId: 'grdList',
      columns: [
        { field: 'sourceCode', label: '来源编码' },
        { field: 'sourceName', label: '来源名称' },
        { field: 'sourceType', label: '来源类型', optionValues: SKILL_SOURCE_TYPE_VALUES },
        { field: 'sourcePath', label: '来源路径' },
        { field: 'sourceStatus', label: '来源状态', optionsRef: 'ENABLED_STATUSES' },
      ],
      rowActionIds: ['actSourceEdit', 'actSourceToggle'],
      inlineEditable: false,
    },
  ],
  dialogs: [
    {
      dialogId: 'dlgSkillSource',
      title: '新增/编辑技能来源',
      elementIds: ['txtSourceName', 'cboSourceType', 'txtSourcePath', 'cboSourceStatus', 'txtaRemark'],
      controlsPerRow: 2,
      openedByActionId: 'actSourceAdd',
      submitActionId: 'actSourceSave',
      cancelElementId: 'btnCancel',
    },
  ],
  pagination: SKILL_LIST_PAGINATION,
  actions: [
    { actionId: 'actSourceAdd', name: '新增', actionType: 'BUTTON', behaviorRef: 'FUNC-12', permissionRef: ['PERM-FUNC-12'] },
    { actionId: 'actSourceEdit', name: '编辑', actionType: 'BUTTON', behaviorRef: 'FUNC-12', permissionRef: ['PERM-FUNC-12'] },
    { actionId: 'actSourceSave', name: '保存', actionType: 'BUTTON', behaviorRef: 'FUNC-12', permissionRef: ['PERM-FUNC-12'] },
    { actionId: 'actSourceToggle', name: '启用/停用', actionType: 'BUTTON', behaviorRef: 'FUNC-12', permissionRef: ['PERM-FUNC-12'] },
  ],
};