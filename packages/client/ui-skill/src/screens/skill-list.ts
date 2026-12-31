import type { ClientScreenSpec } from '@ontology-harness/contracts';
import { S12_LAYOUT } from './layouts.js';
import {
  INVOCATION_POLICY_VALUES,
  SKILL_CONFIRM_SOURCE_REF,
  SKILL_LIST_PAGINATION,
  SKILL_STATUS_VALUES,
} from './skill-ui-options.js';

/**
 * S12 frmSkillList：13 个 yaml 元素 + 7 个操作点（yaml/mu-ui-model.yaml L1023~L1151），
 * 另按 V9 FUNC-16 操作步骤3 / FUNC-30 操作步骤2 增补一个只读确认输出元素（S-06 先例）。
 * MU 建模了两个弹窗（导入 / 策略），共用 btnCancel；行操作四点为策略/启停/下架/删除。
 */
export const SKILL_LIST_SCREEN: ClientScreenSpec = {
  screenId: 'frmSkillList',
  name: '技能目录',
  screenType: 'LIST_MAINTENANCE',
  prototypeRef: 'S12',
  layoutSourceRef: 'yaml/mu-ui-model.yaml L1027~L1053',
  layout: S12_LAYOUT,
  elements: [
    { id: 'btnImport', type: 'BUTTON', label: '导入技能' },
    { id: 'grdList', type: 'GRID', label: '技能列表', io: 'O' },
    { id: 'pslSource', type: 'POPUP_SELECT', label: '技能来源', io: 'I', required: true, dataBinding: 'sourceCode' },
    { id: 'txtSkillKey', type: 'TEXTBOX', label: '技能标识', io: 'I', required: true, dataBinding: 'skillKey' },
    { id: 'txtSkillName', type: 'TEXTBOX', label: '显示名称', io: 'I', required: true, dataBinding: 'displayName' },
    { id: 'txtVersionNo', type: 'TEXTBOX', label: '版本号', io: 'I', required: true, dataBinding: 'versionNo' },
    { id: 'txtaSkillDesc', type: 'TEXTAREA', label: '技能描述', io: 'I', required: true, dataBinding: 'skillDescription' },
    { id: 'txtaInstruction', type: 'TEXTAREA', label: '指令内容', io: 'I', required: true, dataBinding: 'instructionContent' },
    { id: 'btnImportConfirm', type: 'BUTTON', label: '确认导入' },
    { id: 'cboInvocationPolicy', type: 'COMBO', label: '调用策略', io: 'I', required: true, dataBinding: 'invocationPolicy', optionValues: INVOCATION_POLICY_VALUES },
    { id: 'btnSavePolicy', type: 'BUTTON', label: '保存策略' },
    { id: 'btnCancel', type: 'BUTTON', label: '取消' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
    // 下架/删除确认提示（S-06）：只读输出，承载控制器待确认态文案，二次触发同一行同一操作才提交
    { id: 'txtaSkillConfirm', type: 'TEXTAREA', label: '下架/删除确认', io: 'O', required: false, dataBinding: 'skillConfirmMessage', supplementRef: SKILL_CONFIRM_SOURCE_REF },
  ],
  grids: [
    {
      elementId: 'grdList',
      columns: [
        { field: 'skillKey', label: '技能标识' },
        { field: 'displayName', label: '显示名称' },
        { field: 'sourceName', label: '来源' },
        { field: 'currentVersionNo', label: '当前版本号' },
        { field: 'invocationPolicy', label: '调用策略', optionValues: INVOCATION_POLICY_VALUES },
        { field: 'skillStatus', label: '技能状态', optionValues: SKILL_STATUS_VALUES },
      ],
      rowActionIds: ['actSkillPolicy', 'actSkillToggle', 'actSkillRemove', 'actSkillDelete'],
      inlineEditable: false,
    },
  ],
  dialogs: [
    {
      dialogId: 'dlgSkillImport',
      title: '导入技能',
      elementIds: ['pslSource', 'txtVersionNo', 'txtSkillKey', 'txtSkillName', 'txtaSkillDesc', 'txtaInstruction'],
      controlsPerRow: 2,
      openedByActionId: 'actSkillImport',
      submitActionId: 'actSkillImportConfirm',
      cancelElementId: 'btnCancel',
    },
    {
      dialogId: 'dlgSkillPolicy',
      title: '调用策略',
      elementIds: ['cboInvocationPolicy'],
      controlsPerRow: 2,
      openedByActionId: 'actSkillPolicy',
      submitActionId: 'actSkillPolicySave',
      cancelElementId: 'btnCancel',
    },
  ],
  pagination: SKILL_LIST_PAGINATION,
  actions: [
    { actionId: 'actSkillImport', name: '导入技能', actionType: 'BUTTON', behaviorRef: 'FUNC-13', permissionRef: ['PERM-FUNC-13'] },
    { actionId: 'actSkillImportConfirm', name: '确认导入', actionType: 'BUTTON', behaviorRef: 'FUNC-13', permissionRef: ['PERM-FUNC-13'] },
    { actionId: 'actSkillPolicy', name: '调用策略', actionType: 'BUTTON', behaviorRef: 'FUNC-14', permissionRef: ['PERM-FUNC-14'] },
    { actionId: 'actSkillPolicySave', name: '保存策略', actionType: 'BUTTON', behaviorRef: 'FUNC-14', permissionRef: ['PERM-FUNC-14'] },
    { actionId: 'actSkillToggle', name: '启用/停用', actionType: 'BUTTON', behaviorRef: 'FUNC-15', permissionRef: ['PERM-FUNC-15'] },
    { actionId: 'actSkillRemove', name: '下架', actionType: 'BUTTON', behaviorRef: 'FUNC-16', permissionRef: ['PERM-FUNC-16'] },
    { actionId: 'actSkillDelete', name: '删除', actionType: 'BUTTON', behaviorRef: 'FUNC-30', permissionRef: ['PERM-FUNC-30'] },
  ],
};