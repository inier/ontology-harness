import {
  ONTOLOGY_EVOLUTION_ACTIONS,
  type ClientActionContribution,
  type ClientScreenSupplement,
  type OntologyEvolutionActionId,
} from '@ontology-harness/contracts';
import type { ScreenActionBinding } from './action-bindings.js';

/**
 * SUPP-D1-EVO 界面增补：yaml/mu 未建模的演化治理能力以增补区挂在既有宿主屏幕之后。
 * 宿主 S01~S03 的 layout 字节副本、元素清单、表格列与 21 个行动点一律不改；
 * 增补元素与表格列逐项带 supplementRef，行动点元数据逐字取自 contracts 台账。
 */

function actionOf(actionId: OntologyEvolutionActionId): ClientActionContribution {
  const found = ONTOLOGY_EVOLUTION_ACTIONS.find((action) => action.actionId === actionId);
  if (!found) throw new Error(`增补行动点未登记：${actionId}`);
  return {
    actionId: found.actionId,
    name: found.name,
    actionType: found.actionType,
    behaviorRef: found.behaviorRef,
    permissionRef: [...found.permissionRef],
  };
}

const EVO_01 = 'SUPP-D1-EVO-01';
const EVO_02 = 'SUPP-D1-EVO-02';
const EVO_03 = 'SUPP-D1-EVO-03';
const EVO_04 = 'SUPP-D1-EVO-04';

/** S02 增补：元素演化标记维护（废弃/替代/别名/变更说明/生效版本） */
export const ONTOLOGY_EVOLUTION_SUPPLEMENT: ClientScreenSupplement = {
  supplementId: 'supOntoEvolution',
  hostScreenId: 'frmOntologyElementEdit',
  supplementRef: EVO_02,
  title: '元素演化标记',
  elements: [
    { id: 'btnEvolutionSave', type: 'BUTTON', label: '维护演化标记', supplementRef: EVO_02 },
    { id: 'pslEvolutionElement', type: 'POPUP_SELECT', label: '目标元素标识', io: 'I', required: true, dataBinding: 'elementKey', supplementRef: EVO_02 },
    { id: 'chkDeprecated', type: 'CHECKBOX', label: '已废弃', io: 'I', required: false, dataBinding: 'deprecated', supplementRef: EVO_02 },
    { id: 'txtSupersededBy', type: 'TEXTBOX', label: '替代元素标识', io: 'I', required: false, dataBinding: 'supersededBy', supplementRef: EVO_02 },
    { id: 'txtAliases', type: 'TEXTBOX', label: '别名（分号分隔）', io: 'I', required: false, dataBinding: 'aliases', supplementRef: EVO_02 },
    { id: 'txtaChangeSummary', type: 'TEXTAREA', label: '变更说明', io: 'I', required: false, dataBinding: 'changeSummary', supplementRef: EVO_02 },
    { id: 'txtEffectiveRelease', type: 'TEXTBOX', label: '生效发布版本', io: 'I', required: false, dataBinding: 'effectiveRelease', supplementRef: EVO_02 },
    { id: 'grdEvolutionMarks', type: 'GRID', label: '元素演化标记一览', io: 'O', supplementRef: EVO_02 },
  ],
  grids: [
    {
      elementId: 'grdEvolutionMarks',
      columns: [
        { field: 'elementType', label: '元素类型', optionsRef: 'ELEMENT_TYPES', supplementRef: EVO_02 },
        { field: 'elementKey', label: '元素标识', supplementRef: EVO_02 },
        { field: 'elementName', label: '元素名称', supplementRef: EVO_02 },
        { field: 'deprecated', label: '已废弃', supplementRef: EVO_02 },
        { field: 'supersededBy', label: '替代元素标识', supplementRef: EVO_02 },
        { field: 'aliases', label: '别名', supplementRef: EVO_02 },
        { field: 'changeSummary', label: '变更说明', supplementRef: EVO_02 },
        { field: 'effectiveRelease', label: '生效发布版本', supplementRef: EVO_02 },
      ],
      rowActionIds: [],
      inlineEditable: false,
    },
  ],
  dialogs: [],
  actions: [actionOf('actOntoEvolutionSave')],
};

/** S03 增补：运行时制品查看（O-R-R-A 全要素 + 血缘 + 内容摘要） */
export const ONTOLOGY_ARTIFACT_SUPPLEMENT: ClientScreenSupplement = {
  supplementId: 'supOntoArtifact',
  hostScreenId: 'frmOntologyReleaseList',
  supplementRef: EVO_01,
  title: '运行时编译制品',
  elements: [
    { id: 'btnArtifactView', type: 'BUTTON', label: '查看运行时制品', supplementRef: EVO_01 },
    { id: 'txtArtifactDigest', type: 'TEXTBOX', label: '内容摘要', io: 'O', dataBinding: 'artifactDigest', supplementRef: EVO_01 },
    { id: 'txtArtifactSchemaVersion', type: 'TEXTBOX', label: '制品结构版本', io: 'O', dataBinding: 'schemaVersion', supplementRef: EVO_01 },
    { id: 'txtArtifactRelease', type: 'TEXTBOX', label: '来源发布版本', io: 'O', dataBinding: 'releaseVersionNo', supplementRef: EVO_01 },
    { id: 'txtArtifactCompiledFrom', type: 'TEXTBOX', label: '编译来源', io: 'O', dataBinding: 'compiledFrom', supplementRef: EVO_01 },
    { id: 'grdArtifactElements', type: 'GRID', label: '制品元素计数与废弃标记', io: 'O', supplementRef: EVO_01 },
  ],
  grids: [
    {
      elementId: 'grdArtifactElements',
      columns: [
        { field: 'elementKind', label: '要素类别', supplementRef: EVO_01 },
        { field: 'elementCount', label: '数量', supplementRef: EVO_01 },
        { field: 'deprecatedKeys', label: '已废弃元素标识', supplementRef: EVO_01 },
      ],
      rowActionIds: [],
      inlineEditable: false,
    },
  ],
  dialogs: [],
  actions: [actionOf('actOntoArtifactView')],
};

/** S03 增补：制品导出（规范化 JSON 文本，重复导出字节一致） */
export const ONTOLOGY_ARTIFACT_EXPORT_SUPPLEMENT: ClientScreenSupplement = {
  supplementId: 'supOntoArtifactExport',
  hostScreenId: 'frmOntologyReleaseList',
  supplementRef: EVO_04,
  title: '运行时制品导出',
  elements: [
    { id: 'btnArtifactExport', type: 'BUTTON', label: '导出运行时制品', supplementRef: EVO_04 },
    { id: 'txtExportFileName', type: 'TEXTBOX', label: '导出文件名', io: 'O', dataBinding: 'fileName', supplementRef: EVO_04 },
    { id: 'txtExportMimeType', type: 'TEXTBOX', label: '导出类型', io: 'O', dataBinding: 'mimeType', supplementRef: EVO_04 },
    { id: 'txtaExportContent', type: 'TEXTAREA', label: '规范化 JSON 文本', io: 'O', dataBinding: 'content', supplementRef: EVO_04 },
  ],
  grids: [],
  dialogs: [],
  actions: [actionOf('actOntoArtifactExport')],
};

/** S03 增补：两个发布版本差异比对（新增/修改/废弃/重命名） */
export const ONTOLOGY_RELEASE_DIFF_SUPPLEMENT: ClientScreenSupplement = {
  supplementId: 'supOntoReleaseDiff',
  hostScreenId: 'frmOntologyReleaseList',
  supplementRef: EVO_03,
  title: '发布版本差异比对',
  elements: [
    { id: 'btnReleaseDiff', type: 'BUTTON', label: '版本差异比对', supplementRef: EVO_03 },
    { id: 'pslFromRelease', type: 'POPUP_SELECT', label: '起始发布版本', io: 'I', required: true, dataBinding: 'fromReleaseCode', supplementRef: EVO_03 },
    { id: 'pslToRelease', type: 'POPUP_SELECT', label: '目标发布版本', io: 'I', required: true, dataBinding: 'toReleaseCode', supplementRef: EVO_03 },
    { id: 'txtDiffSummary', type: 'TEXTBOX', label: '变更摘要', io: 'O', dataBinding: 'diffSummary', supplementRef: EVO_03 },
    { id: 'grdChanges', type: 'GRID', label: '变更明细', io: 'O', supplementRef: EVO_03 },
  ],
  grids: [
    {
      elementId: 'grdChanges',
      columns: [
        { field: 'changeType', label: '变更类型', optionValues: ['新增', '修改', '废弃', '重命名'], supplementRef: EVO_03 },
        { field: 'elementType', label: '元素类型', optionsRef: 'ELEMENT_TYPES', supplementRef: EVO_03 },
        { field: 'elementKey', label: '元素标识', supplementRef: EVO_03 },
        { field: 'previousElementKey', label: '原元素标识', supplementRef: EVO_03 },
        { field: 'changedFields', label: '变更字段', supplementRef: EVO_03 },
        { field: 'summary', label: '变更说明', supplementRef: EVO_03 },
      ],
      rowActionIds: [],
      inlineEditable: false,
    },
  ],
  dialogs: [],
  actions: [actionOf('actOntoReleaseDiff')],
};

/** S01 增补：变更影响分析（知识库 / ABox 实例 / Agent 应用绑定三段 + 建议） */
export const ONTOLOGY_IMPACT_SUPPLEMENT: ClientScreenSupplement = {
  supplementId: 'supOntoImpact',
  hostScreenId: 'frmOntologyModelList',
  supplementRef: EVO_03,
  title: '变更影响分析',
  elements: [
    { id: 'btnImpactAnalyze', type: 'BUTTON', label: '变更影响分析', supplementRef: EVO_03 },
    { id: 'pslImpactFromRelease', type: 'POPUP_SELECT', label: '起始发布版本', io: 'I', required: true, dataBinding: 'fromReleaseCode', supplementRef: EVO_03 },
    { id: 'pslImpactToRelease', type: 'POPUP_SELECT', label: '目标发布版本', io: 'I', required: true, dataBinding: 'toReleaseCode', supplementRef: EVO_03 },
    { id: 'txtImpactSummary', type: 'TEXTBOX', label: '影响摘要', io: 'O', dataBinding: 'impactSummary', supplementRef: EVO_03 },
    { id: 'txtaImpactUnavailable', type: 'TEXTAREA', label: '不可用段说明', io: 'O', dataBinding: 'unavailableReasons', supplementRef: EVO_03 },
    { id: 'grdImpactKnowledge', type: 'GRID', label: '受影响知识库', io: 'O', supplementRef: EVO_03 },
    { id: 'grdImpactInstances', type: 'GRID', label: 'ABox 实例按发布版本占用', io: 'O', supplementRef: EVO_03 },
    { id: 'grdImpactApps', type: 'GRID', label: '受影响 Agent 应用绑定', io: 'O', supplementRef: EVO_03 },
    { id: 'grdImpactSuggestions', type: 'GRID', label: '重建与重新发布建议', io: 'O', supplementRef: EVO_03 },
  ],
  grids: [
    {
      elementId: 'grdImpactKnowledge',
      columns: [
        { field: 'kbCode', label: '知识库编码', supplementRef: EVO_03 },
        { field: 'kbName', label: '知识库名称', supplementRef: EVO_03 },
        { field: 'kbStatus', label: '知识库状态', supplementRef: EVO_03 },
        { field: 'ontologyEnabled', label: '本体抽取启用', supplementRef: EVO_03 },
        { field: 'objectInstanceCount', label: '对象实例数', supplementRef: EVO_03 },
        { field: 'linkInstanceCount', label: '链接实例数', supplementRef: EVO_03 },
      ],
      rowActionIds: [],
      inlineEditable: false,
    },
    {
      elementId: 'grdImpactInstances',
      columns: [
        { field: 'ontologyReleaseId', label: '实例标注发布版本', supplementRef: EVO_03 },
        { field: 'schemaDigest', label: 'Schema 摘要', supplementRef: EVO_03 },
        { field: 'objectInstanceCount', label: '对象实例数', supplementRef: EVO_03 },
        { field: 'linkInstanceCount', label: '链接实例数', supplementRef: EVO_03 },
      ],
      rowActionIds: [],
      inlineEditable: false,
    },
    {
      elementId: 'grdImpactApps',
      columns: [
        { field: 'appCode', label: '应用编码', supplementRef: EVO_03 },
        { field: 'bindingType', label: '绑定类型', supplementRef: EVO_03 },
        { field: 'bindingTargetKey', label: '绑定目标标识', supplementRef: EVO_03 },
        { field: 'bindingStatus', label: '绑定状态', supplementRef: EVO_03 },
        { field: 'refHealthStatus', label: '引用健康度', supplementRef: EVO_03 },
      ],
      rowActionIds: [],
      inlineEditable: false,
    },
    {
      elementId: 'grdImpactSuggestions',
      columns: [
        { field: 'kind', label: '建议类型', optionValues: ['重建知识库抽取', '重新发布Agent应用', '无需处理'], supplementRef: EVO_03 },
        { field: 'targetRef', label: '建议对象', supplementRef: EVO_03 },
        { field: 'reason', label: '建议理由', supplementRef: EVO_03 },
      ],
      rowActionIds: [],
      inlineEditable: false,
    },
  ],
  dialogs: [],
  actions: [actionOf('actOntoImpactAnalyze')],
};

/** 增补区清单：渲染顺序即声明顺序，同一宿主屏幕的多个增补区按此顺序追加 */
export const ONTOLOGY_EVOLUTION_SUPPLEMENTS: readonly ClientScreenSupplement[] = [
  ONTOLOGY_IMPACT_SUPPLEMENT,
  ONTOLOGY_EVOLUTION_SUPPLEMENT,
  ONTOLOGY_ARTIFACT_SUPPLEMENT,
  ONTOLOGY_ARTIFACT_EXPORT_SUPPLEMENT,
  ONTOLOGY_RELEASE_DIFF_SUPPLEMENT,
];

/** 增补元素 → 增补行动点接线：与宿主 SCREEN_ACTION_BINDINGS 分开登记，互不影响 */
export const SUPPLEMENT_ACTION_BINDINGS: Readonly<Record<string, ScreenActionBinding>> = {
  supOntoEvolution: {
    elementActionIds: { btnEvolutionSave: 'actOntoEvolutionSave' },
    localElementIds: [],
  },
  supOntoArtifact: {
    elementActionIds: { btnArtifactView: 'actOntoArtifactView' },
    localElementIds: [],
  },
  supOntoArtifactExport: {
    elementActionIds: { btnArtifactExport: 'actOntoArtifactExport' },
    localElementIds: [],
  },
  supOntoReleaseDiff: {
    elementActionIds: { btnReleaseDiff: 'actOntoReleaseDiff' },
    localElementIds: [],
  },
  supOntoImpact: {
    elementActionIds: { btnImpactAnalyze: 'actOntoImpactAnalyze' },
    localElementIds: [],
  },
};

export function supplementActionIdOfElement(
  supplementId: string,
  elementId: string,
): string | undefined {
  return SUPPLEMENT_ACTION_BINDINGS[supplementId]?.elementActionIds[elementId];
}

export function supplementsOfScreen(screenId: string): readonly ClientScreenSupplement[] {
  return ONTOLOGY_EVOLUTION_SUPPLEMENTS.filter((item) => item.hostScreenId === screenId);
}
