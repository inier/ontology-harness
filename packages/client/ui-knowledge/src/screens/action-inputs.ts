import type { ActionInputRequirement } from '@ontology-harness/client-kit';

/**
 * S05~S10 全部 19 个行动点的必填入参映射。message 逐字取自控制器的
 * requireSelection/requireText/requireEnum/uiPrecondition 实参，声明顺序等于控制器求值顺序。
 *
 * 不入映射的前置条件（无 binding，属于状态而非入参）：
 * - S05/S06/S07 保存要求「规格弹窗已打开」——由 dialogs.openedByActionId 保证；
 * - S05/S07 作废的二次确认——由 voidConfirmKbCode/voidConfirmDocCode 状态机保证；
 * - S08/S10 分页与导出要求「先执行查询」——由 lastResult 状态保证。
 *
 * 条件必填：S06 的 accessConfig 只在新增模式或改过接入配置时必填（编辑态沿用掩码值），
 * 这里按最严口径声明，保证新增路径一定有输入控件。
 */

const KB_ROW_REQUIRED = '请先在列表中选择一行知识库';
const DS_ROW_REQUIRED = '请先在列表中选择一行知识数据源';
const DOC_ROW_REQUIRED = '请先在列表中选择一行知识文档';
const KB_CODE_REQUIRED = '所属知识库不能为空';

const kbRow: ActionInputRequirement = { binding: 'kbCode', kind: 'selection', message: KB_ROW_REQUIRED };
const dsRow: ActionInputRequirement = { binding: 'dataSourceCode', kind: 'selection', message: DS_ROW_REQUIRED };
const docRow: ActionInputRequirement = { binding: 'docCode', kind: 'selection', message: DOC_ROW_REQUIRED };
const kbCodeField: ActionInputRequirement = { binding: 'kbCode', kind: 'field', message: KB_CODE_REQUIRED };

/** S05 知识库列表：5 个行动点 */
export const KB_LIST_INPUTS: Readonly<Record<string, readonly ActionInputRequirement[]>> = {
  actKbAdd: [],
  actKbEdit: [kbRow],
  actKbSave: [
    { binding: 'kbName', kind: 'field', message: '知识库名称不能为空' },
    { binding: 'ontologyEnabled', kind: 'field', message: '本体启用状态不能为空' },
  ],
  actKbToggle: [kbRow],
  actKbVoid: [kbRow],
};

/** S06 知识数据源列表：5 个行动点 */
export const KB_DATA_SOURCE_INPUTS: Readonly<Record<string, readonly ActionInputRequirement[]>> = {
  actDsAdd: [],
  actDsEdit: [dsRow],
  actDsSave: [
    kbCodeField,
    { binding: 'dataSourceName', kind: 'field', message: '数据源名称不能为空' },
    { binding: 'accessType', kind: 'field', message: '接入类型不能为空' },
    { binding: 'enabledStatus', kind: 'field', message: '启用状态不能为空' },
    { binding: 'accessConfig', kind: 'field', message: '接入配置不能为空' },
  ],
  actDsToggle: [dsRow],
  actDsSync: [dsRow],
};

/** S07 知识文档列表：4 个行动点；fileSizeKb 无规格元素，输入路径由面板层弹窗提供 */
export const KB_DOCUMENT_INPUTS: Readonly<Record<string, readonly ActionInputRequirement[]>> = {
  actDocUpload: [],
  actDocSave: [
    kbCodeField,
    { binding: 'docName', kind: 'field', message: '文档名称不能为空' },
    { binding: 'docType', kind: 'field', message: '文档类型不能为空' },
    { binding: 'fileSource', kind: 'field', message: '文件来源不能为空' },
    { binding: 'fileSizeKb', kind: 'field', message: '文件大小不能为空' },
  ],
  actDocParse: [docRow],
  actDocVoid: [docRow],
};

/** S08 知识文档查询：条件与导出格式均非必填 */
export const KB_DOC_QUERY_INPUTS: Readonly<Record<string, readonly ActionInputRequirement[]>> = {
  actDocQuery: [],
  actDocQueryExport: [],
};

/** S09 知识检索测试：1 个行动点，知识库与关键词都由本屏输入元素提供 */
export const KB_SEARCH_TEST_INPUTS: Readonly<Record<string, readonly ActionInputRequirement[]>> = {
  actKbSearch: [
    { binding: 'kbCode', kind: 'field', message: '请先选择知识库' },
    { binding: 'keyword', kind: 'field', message: '检索关键词不能为空' },
  ],
};

/** S10 本体图谱查询：条件与导出格式均非必填 */
export const ONTOLOGY_GRAPH_QUERY_INPUTS: Readonly<Record<string, readonly ActionInputRequirement[]>> = {
  actGraphQuery: [],
  actGraphQueryExport: [],
};

const INPUTS_BY_SCREEN: Readonly<Record<string, Readonly<Record<string, readonly ActionInputRequirement[]>>>> = {
  frmKbList: KB_LIST_INPUTS,
  frmKbDataSourceList: KB_DATA_SOURCE_INPUTS,
  frmKbDocumentList: KB_DOCUMENT_INPUTS,
  frmKbDocQuery: KB_DOC_QUERY_INPUTS,
  frmKbSearchTest: KB_SEARCH_TEST_INPUTS,
  frmOntologyGraphQuery: ONTOLOGY_GRAPH_QUERY_INPUTS,
};

export function knowledgeActionInputs(screenId: string, actionId: string): readonly ActionInputRequirement[] {
  return INPUTS_BY_SCREEN[screenId]?.[actionId] ?? [];
}