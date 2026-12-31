import {
  REP03_FULL_COLUMN_LABELS,
  REP03_FULL_RESULT_COLUMNS,
  REP03_SUMMARY_METRICS,
  type ClientScreenSpec,
} from '@ontology-harness/contracts';
import { S13_LAYOUT } from './layouts.js';
import {
  HAS_VALID_BINDING_VALUES,
  INVOCATION_POLICY_VALUES,
  SKILL_EXPORT_FORMATS,
  SKILL_QUERY_PAGINATION,
  SKILL_STATUS_VALUES,
  SKILL_SUPPLEMENT_SOURCE_REF,
} from './skill-ui-options.js';

/**
 * S13 frmSkillQuery：10 个 yaml 元素 + 2 个操作点（yaml/mu-ui-model.yaml L1152~L1225），
 * 另按需求 §5.2.3 增补导出格式与顶部三项汇总，增补项一律带 supplementRef 溯源。
 * 结果 11 列与列名逐字取自 REP-03（yaml 10 列 + 绑定应用增补列）；MU 布局框内
 * 「所属来源」是简写，列名以 yaml/m7 resultColumns.label「所属技能来源」为准。
 */
export const SKILL_QUERY_SCREEN: ClientScreenSpec = {
  screenId: 'frmSkillQuery',
  name: '技能绑定查询',
  screenType: 'QUERY_LIST',
  prototypeRef: 'S13',
  layoutSourceRef: 'yaml/mu-ui-model.yaml L1156~L1167',
  layout: S13_LAYOUT,
  elements: [
    { id: 'pslSource', type: 'POPUP_SELECT', label: '技能来源', io: 'I', required: false, dataBinding: 'sourceCode' },
    { id: 'cboSkillStatus', type: 'COMBO', label: '技能状态', io: 'I', required: false, dataBinding: 'skillStatus', optionValues: SKILL_STATUS_VALUES },
    { id: 'cboInvocationPolicy', type: 'COMBO', label: '调用策略', io: 'I', required: false, dataBinding: 'invocationPolicy', optionValues: INVOCATION_POLICY_VALUES },
    { id: 'cboHasValidBinding', type: 'COMBO', label: '是否被有效绑定', io: 'I', required: false, dataBinding: 'hasValidBinding', optionValues: HAS_VALID_BINDING_VALUES },
    { id: 'pslBoundApp', type: 'POPUP_SELECT', label: '绑定应用', io: 'I', required: false, dataBinding: 'boundAppCode' },
    { id: 'txtKeyword', type: 'TEXTBOX', label: '技能关键词', io: 'I', required: false, dataBinding: 'keyword' },
    { id: 'btnQuery', type: 'BUTTON', label: '查询' },
    { id: 'btnExport', type: 'BUTTON', label: '导出' },
    { id: 'grdResult', type: 'GRID', label: '查询结果', io: 'O' },
    { id: 'btnExit', type: 'BUTTON', label: '界面操作' },
    {
      id: 'cboExportFormat',
      type: 'COMBO',
      label: '导出格式',
      io: 'I',
      required: true,
      dataBinding: 'format',
      optionValues: SKILL_EXPORT_FORMATS,
      supplementRef: SKILL_SUPPLEMENT_SOURCE_REF,
    },
  ],
  grids: [
    {
      elementId: 'grdResult',
      columns: REP03_FULL_RESULT_COLUMNS.map((field) => ({
        field,
        label: REP03_FULL_COLUMN_LABELS[field],
        ...(field === 'validAppCount' || field === 'invalidAppCount' ? { controlType: 'NUMBER' as const } : {}),
        ...(field === 'enabledAt' ? { controlType: 'DATEPICKER' as const } : {}),
        ...(field === 'invocationPolicy' ? { optionValues: INVOCATION_POLICY_VALUES } : {}),
        ...(field === 'skillStatus' ? { optionValues: SKILL_STATUS_VALUES } : {}),
        ...(field === 'boundAppNames' ? { supplementRef: SKILL_SUPPLEMENT_SOURCE_REF } : {}),
      })),
      rowActionIds: [],
      inlineEditable: false,
    },
  ],
  dialogs: [],
  pagination: SKILL_QUERY_PAGINATION,
  summary: {
    metrics: REP03_SUMMARY_METRICS.map((metric) => ({
      id: metric.id,
      label: metric.label,
      sourceRef: metric.sourceRef,
    })),
    scope: 'FILTERED_ALL',
  },
  actions: [
    { actionId: 'actSkillQuery', name: '查询', actionType: 'BUTTON', behaviorRef: 'Q-03', permissionRef: ['PERM-Q-03'] },
    { actionId: 'actSkillQueryExport', name: '导出', actionType: 'BUTTON', behaviorRef: 'Q-03', permissionRef: ['PERM-Q-03'] },
  ],
};