/**
 * REP-01 本体模型资产清单查询口径：C01~C06、10 结果列、排序、分页逐字取自
 * yaml/m7-report-model.yaml L5~L227（下方 REP01_* 常量即 yaml 原口径，不覆盖）。
 *
 * 需求规格说明书 §5.2.1 另有四项 yaml REP-01 未建模的能力（Slice 1 登记为 OPEN-01~04）。
 * 工单 10002 要求按需求 §5.2.1 完整口径实现，故以 REP01_SUPPLEMENT_* 显式增补，
 * 每项标注 sourceRef 指向需求编号；yaml 与 V9 文档保持只读不改。
 */

export const REP01_ID = 'REP-01';
export const REP01_ALIAS = 'ontologyModelAssetList';
export const REP01_BEHAVIOR_REF = 'Q-01';

/** parameters + conditions（C01~C06，全部 AND、skipWhenParameterEmpty） */
export const REP01_PARAMETERS = [
  { name: 'modelKeyword', label: '模型关键词', operator: 'LIKE', sourceField: 'model.modelName', conditionId: 'C01' },
  { name: 'businessDomain', label: '业务域', operator: 'EQ', sourceField: 'model.businessDomain', conditionId: 'C02' },
  { name: 'currentStatus', label: '当前状态', operator: 'IN', sourceField: 'model.currentStatus', conditionId: 'C03' },
  { name: 'latestValidationResult', label: '最近校验结论', operator: 'IN', sourceField: 'model.latestValidationResult', conditionId: 'C04' },
  { name: 'createdFrom', label: '创建时间从', operator: 'GE', sourceField: 'model.createdAt', conditionId: 'C05' },
  { name: 'createdTo', label: '创建时间到', operator: 'LE', sourceField: 'model.createdAt', conditionId: 'C06' },
] as const;

export type Rep01ParameterName = (typeof REP01_PARAMETERS)[number]['name'];

/** resultColumns：10 列，顺序与 yaml 一致 */
export const REP01_RESULT_COLUMNS = [
  'modelCode',
  'modelName',
  'businessDomain',
  'currentStatus',
  'currentVersionNo',
  'latestValidationResult',
  'elementCount',
  'releaseCount',
  'businessOwner',
  'updatedAt',
] as const;

export type Rep01ResultColumn = (typeof REP01_RESULT_COLUMNS)[number];

/** orderBy：model.updatedAt DESC, model.modelCode ASC */
export const REP01_ORDER_BY = [
  { expression: 'model.updatedAt', direction: 'DESC' },
  { expression: 'model.modelCode', direction: 'ASC' },
] as const;

/** pagination：enabled=true, defaultPageSize=20, maxPageSize=100 */
export const REP01_PAGINATION = {
  enabled: true,
  defaultPageSize: 20,
  maxPageSize: 100,
} as const;

export interface Rep01Row {
  modelCode: string;
  modelName: string;
  businessDomain: string;
  currentStatus: string;
  currentVersionNo: string | null;
  latestValidationResult: string;
  elementCount: number;
  releaseCount: number;
  businessOwner: string | null;
  updatedAt: string;
}
/** 需求 §5.2.1 增补口径来源标识（yaml REP-01 未建模） */
export const REP01_SUPPLEMENT_SOURCE_REF = '需求规格说明书-V9 §5.2.1';

/**
 * OPEN-01：关键词同时模糊匹配模型名称与模型编码。
 * 需求 §5.2.1 参考 SQL 逐字：`m.model_name LIKE :keyword OR m.model_code LIKE :keyword`。
 * yaml C01 的 sourceField=model.modelName 保留在 REP01_PARAMETERS 中不变。
 */
export const REP01_SUPPLEMENT_KEYWORD = {
  conditionId: 'C01-S',
  openItemRef: 'OPEN-01',
  name: 'modelKeyword',
  label: '模型关键词',
  operator: 'LIKE',
  sourceFields: ['model.modelName', 'model.modelCode'],
  matchMode: 'ANY',
  sourceRef: REP01_SUPPLEMENT_SOURCE_REF,
} as const;

/** OPEN-02：最近发布时间范围（模型下发布版本 releaseTime 的最大值） */
export const REP01_SUPPLEMENT_PARAMETERS = [
  {
    name: 'releasedFrom',
    label: '最近发布时间从',
    operator: 'GE',
    sourceField: 'MAX(release.releaseTime)',
    conditionId: 'C07',
    openItemRef: 'OPEN-02',
    sourceRef: REP01_SUPPLEMENT_SOURCE_REF,
  },
  {
    name: 'releasedTo',
    label: '最近发布时间到',
    operator: 'LE',
    sourceField: 'MAX(release.releaseTime)',
    conditionId: 'C08',
    openItemRef: 'OPEN-02',
    sourceRef: REP01_SUPPLEMENT_SOURCE_REF,
  },
] as const;

export type Rep01SupplementParameterName = (typeof REP01_SUPPLEMENT_PARAMETERS)[number]['name'];

/** OPEN-03：顶部汇总三指标，基于过滤后全量结果集（与分页无关） */
export const REP01_SUMMARY_METRICS = [
  {
    id: 'totalModels',
    label: '模型总数',
    expression: 'COUNT(model.modelCode)',
    openItemRef: 'OPEN-03',
    sourceRef: REP01_SUPPLEMENT_SOURCE_REF,
  },
  {
    id: 'publishedModels',
    label: '已发布模型数',
    expression: "COUNT(model.modelCode WHERE currentStatus='已发布')",
    openItemRef: 'OPEN-03',
    sourceRef: REP01_SUPPLEMENT_SOURCE_REF,
  },
  {
    id: 'validationFailedModels',
    label: '最近校验不通过模型数',
    expression: "COUNT(model.modelCode WHERE latestValidationResult='不通过')",
    openItemRef: 'OPEN-03',
    sourceRef: REP01_SUPPLEMENT_SOURCE_REF,
  },
] as const;

export type Rep01SummaryMetricId = (typeof REP01_SUMMARY_METRICS)[number]['id'];

export type Rep01Summary = Readonly<Record<Rep01SummaryMetricId, number>>;

/** OPEN-04：导出格式 XLSX、CSV */
export const REP01_EXPORT_FORMATS = [
  { format: 'XLSX', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: 'xlsx' },
  { format: 'CSV', mimeType: 'text/csv;charset=utf-8', extension: 'csv' },
] as const;

export type Rep01ExportFormat = (typeof REP01_EXPORT_FORMATS)[number]['format'];

export const REP01_EXPORT_SOURCE_REF = REP01_SUPPLEMENT_SOURCE_REF;
export const REP01_EXPORT_OPEN_ITEM_REF = 'OPEN-04';

/** 分页可选每页条数：需求 §5.2.1「默认 20，可选 20/50/100」 */
export const REP01_PAGE_SIZE_OPTIONS = [20, 50, 100] as const;

/** 结果列表头中文名：逐字取自需求 §5.2.1 结果列与 UI 原型 §4 S04 表格列 */
export const REP01_COLUMN_LABELS: Readonly<Record<Rep01ResultColumn, string>> = {
  modelCode: '模型编码',
  modelName: '模型名称',
  businessDomain: '业务域',
  currentStatus: '当前状态',
  currentVersionNo: '当前版本号',
  latestValidationResult: '最近校验结论',
  elementCount: '元素数',
  releaseCount: '发布版本数',
  businessOwner: '业务负责人',
  updatedAt: '最近更新时间',
};
