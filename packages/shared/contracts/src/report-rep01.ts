/**
 * REP-01 本体模型资产清单查询口径：逐字取自 yaml/m7-report-model.yaml L5~L227。
 * 需求文档 5.2.1 另有「关键词匹配模型编码」「最近发布时间范围」「顶部汇总」
 * 「XLSX/CSV 导出」四项，yaml REP-01 未建模；按「模型是唯一语义来源」本切片
 * 不实现，差异登记为 OPEN-01~04 待裁决。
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