import type { ActionInputRequirement } from '@ontology-harness/client-kit';

/**
 * S01~S04 全部 21 个行动点的必填入参映射。message 逐字取自控制器的
 * requireSelection/requireText 实参，控制器改文案时本映射的漂移由单测拦住。
 *
 * 不入映射的前置条件（无 binding，属于状态而非入参）：
 * - S01 保存 / S03 确认发布要求「规格弹窗已打开」——由 dialogs.openedByActionId 保证；
 * - S02 保存要求从表至少一行——由 grdElements 的增加行/表格内编辑保证。
 */

const MODEL_ROW_REQUIRED = '请先在列表中选择一行本体模型';
const MODEL_CONTEXT_REQUIRED = '请先选择要维护的本体模型';
const RELEASE_ROW_REQUIRED = '请先在列表中选择一行发布版本';
const VERSION_REQUIRED = '发布版本号不能为空';
const YAML_REQUIRED = '导入内容不能为空';

const modelRow: ActionInputRequirement = { binding: 'modelCode', kind: 'selection', message: MODEL_ROW_REQUIRED };
const modelContext: ActionInputRequirement = { binding: 'modelCode', kind: 'context', message: MODEL_CONTEXT_REQUIRED };
const releaseRow: ActionInputRequirement = { binding: 'releaseCode', kind: 'selection', message: RELEASE_ROW_REQUIRED };
const versionField: ActionInputRequirement = { binding: 'releaseVersionNo', kind: 'field', message: VERSION_REQUIRED };
const yamlUpload: ActionInputRequirement = { binding: 'yamlText', kind: 'upload', message: YAML_REQUIRED };

/** S01 本体模型列表：9 个行动点 */
export const ONTOLOGY_MODEL_LIST_INPUTS: Readonly<Record<string, readonly ActionInputRequirement[]>> = {
  actOntoModelAdd: [],
  actOntoModelEdit: [modelRow],
  actOntoModelSave: [
    { binding: 'modelName', kind: 'field', message: '模型名称不能为空' },
    { binding: 'businessDomain', kind: 'field', message: '业务域不能为空' },
  ],
  actOntoModelDelete: [modelRow],
  actOntoModelValidate: [modelRow],
  actOntoModelPublish: [modelRow, versionField],
  actOntoModelArchive: [modelRow],
  actOntoModelImport: [yamlUpload],
  actOntoModelExport: [modelRow],
};

/** S02 本体元素维护：6 个行动点，模型编码全部来自 S01 选中行经面板上下文传入 */
export const ONTOLOGY_ELEMENT_EDIT_INPUTS: Readonly<Record<string, readonly ActionInputRequirement[]>> = {
  actElementSave: [modelContext],
  actElementValidate: [modelContext],
  actElementPublish: [modelContext, versionField],
  actElementArchive: [modelContext],
  actElementImport: [modelContext, yamlUpload],
  actElementExport: [modelContext],
};

/** S03 发布版本列表：4 个行动点 */
export const ONTOLOGY_RELEASE_LIST_INPUTS: Readonly<Record<string, readonly ActionInputRequirement[]>> = {
  actReleaseNew: [],
  actReleaseConfirm: [
    { binding: 'modelCode', kind: 'field', message: '请选择要发布的本体模型' },
    versionField,
  ],
  actReleaseOffline: [releaseRow],
  actReleaseArchive: [releaseRow],
};

/** S04 资产查询：查询条件与导出格式均非必填（格式有默认值），故无必填入参 */
export const ONTOLOGY_QUERY_INPUTS: Readonly<Record<string, readonly ActionInputRequirement[]>> = {
  actOntoQuery: [],
  actOntoQueryExport: [],
};

const INPUTS_BY_SCREEN: Readonly<Record<string, Readonly<Record<string, readonly ActionInputRequirement[]>>>> = {
  frmOntologyModelList: ONTOLOGY_MODEL_LIST_INPUTS,
  frmOntologyElementEdit: ONTOLOGY_ELEMENT_EDIT_INPUTS,
  frmOntologyReleaseList: ONTOLOGY_RELEASE_LIST_INPUTS,
  frmOntologyQuery: ONTOLOGY_QUERY_INPUTS,
};

export function ontologyActionInputs(screenId: string, actionId: string): readonly ActionInputRequirement[] {
  return INPUTS_BY_SCREEN[screenId]?.[actionId] ?? [];
}