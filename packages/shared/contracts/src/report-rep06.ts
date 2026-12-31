/**
 * REP-06 本体对象实例与链接实例查询口径：C01~C06、11 结果列、排序、分页、
 * linkAgg 预聚合逐字取自 yaml/m7-report-model.yaml L1122~L1372（下方 REP06_* 常量即 yaml 原口径，不覆盖）。
 *
 * 需求规格说明书 §5.2.6 另有 yaml REP-06 未建模或口径不同的能力（链接类型/链接状态/来源文档过滤、
 * 关键词覆盖规范名称、有效链接去重计数与链接摘要聚合、顶部汇总、可选每页条数、XLSX 双工作表导出），
 * 沿用 REP-01/REP-02 先例以 REP06_SUPPLEMENT_* 显式增补并标注 sourceRef；yaml 与 V9 文档保持只读不改。
 *
 * 冲突裁决（技术方案 D-01）：列名/列序/标签/排序/分页以 yaml 为准；
 * 链接聚合口径以 V9 §5.2.6 计算列与参考 SQL 为准（yaml 的 COUNT/MAX 原样保留为 REP06_YAML_LINK_AGG）。
 */

import {
  REP06_PROVENANCE_COLUMN_LABELS,
  REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
  REP06_SUPPLEMENT_PROVENANCE_SOURCE_REF,
  type Rep06ProvenanceCells,
  type Rep06ProvenanceColumn,
} from './abox-provenance.js';
import type { LinkStatus, ObjectStatus } from './enums.js';

export const REP06_ID = 'REP-06';
export const REP06_ALIAS = 'ontologyObjectLinkQuery';
export const REP06_BEHAVIOR_REF = 'Q-06';

/** sourceObjects：obj 主表 + linkAgg 预聚合 + kb / model / doc / chunk */
export const REP06_SOURCES = [
  { alias: 'obj', objectRef: 'AGG-ONTOLOGY-OBJECT-INSTANCE', primary: true },
  { alias: 'linkAgg', objectRef: 'AGG-ONTOLOGY-LINK-INSTANCE', primary: false },
  { alias: 'kb', objectRef: 'AGG-KNOWLEDGE-BASE', entityPath: 'KnowledgeBase', primary: false },
  { alias: 'model', objectRef: 'AGG-ONTOLOGY-MODEL', primary: false },
  { alias: 'doc', objectRef: 'AGG-KNOWLEDGE-BASE', entityPath: 'KnowledgeDocument', primary: false },
  { alias: 'chunk', objectRef: 'AGG-KNOWLEDGE-BASE', entityPath: 'DocumentChunk', primary: false },
] as const;

/** yaml linkAgg.preAggregation 逐字副本（COUNT(linkInstanceCode) / MAX(linkTypeKey)） */
export const REP06_YAML_LINK_AGG = {
  groupBy: ['srcObjectInstanceCode'],
  columns: [
    { name: 'validLinkCount', sourceExpression: 'linkInstanceCode', aggregateFunction: 'COUNT' },
    { name: 'linkSummary', sourceExpression: 'linkTypeKey', aggregateFunction: 'MAX' },
  ],
} as const;

export const REP06_JOINS = [
  {
    joinId: 'J01',
    joinType: 'LEFT',
    leftSource: 'obj',
    rightSource: 'kb',
    conditionExpression: 'obj.kbCode == kb.kbCode',
  },
  {
    joinId: 'J02',
    joinType: 'LEFT',
    leftSource: 'obj',
    rightSource: 'model',
    conditionExpression: 'obj.modelCode == model.modelCode',
  },
  {
    joinId: 'J03',
    joinType: 'LEFT',
    leftSource: 'obj',
    rightSource: 'linkAgg',
    conditionExpression: 'linkAgg.srcObjectInstanceCode == obj.objectInstanceCode',
  },
  {
    joinId: 'J04',
    joinType: 'LEFT',
    leftSource: 'obj',
    rightSource: 'doc',
    conditionExpression: 'obj.sourceDocCode == doc.docCode',
  },
  {
    joinId: 'J05',
    joinType: 'LEFT',
    leftSource: 'obj',
    rightSource: 'chunk',
    conditionExpression: 'obj.sourceChunkCode == chunk.chunkCode',
  },
] as const;

/** parameters + conditions（C01~C06，全部 AND、BASE 组、skipWhenParameterEmpty） */
export const REP06_PARAMETERS = [
  { name: 'kbCode', label: '知识库', operator: 'EQ', sourceField: 'obj.kbCode', conditionId: 'C01' },
  { name: 'modelCode', label: '本体模型', operator: 'EQ', sourceField: 'obj.modelCode', conditionId: 'C02' },
  { name: 'objectTypeKey', label: '对象类型标识', operator: 'EQ', sourceField: 'obj.objectTypeKey', conditionId: 'C03' },
  { name: 'canonicalName', label: '规范名称', operator: 'LIKE', sourceField: 'obj.canonicalName', conditionId: 'C04' },
  { name: 'objectStatus', label: '对象状态', operator: 'IN', sourceField: 'obj.objectStatus', conditionId: 'C05' },
  { name: 'keyword', label: '关键词', operator: 'LIKE', sourceField: 'obj.attributeValues', conditionId: 'C06' },
] as const;

export type Rep06ParameterName = (typeof REP06_PARAMETERS)[number]['name'];

/** resultColumns：11 列，顺序与 yaml 一致，全部 nullable + visible + sortable，aggregateFunction NONE */
export const REP06_RESULT_COLUMNS = [
  'kbName',
  'modelName',
  'objectTypeKey',
  'objectInstanceCode',
  'canonicalName',
  'objectStatus',
  'attributeValues',
  'sourceDocName',
  'sourceChunkSeq',
  'validLinkCount',
  'linkSummary',
] as const;

export type Rep06ResultColumn = (typeof REP06_RESULT_COLUMNS)[number];

/** resultColumns.label 逐字副本 */
export const REP06_COLUMN_LABELS: Readonly<Record<Rep06ResultColumn, string>> = {
  kbName: '知识库名称',
  modelName: '本体模型名称',
  objectTypeKey: '对象类型标识',
  objectInstanceCode: '对象实例编码',
  canonicalName: '规范名称',
  objectStatus: '对象状态',
  attributeValues: '属性值摘要',
  sourceDocName: '来源文档名称',
  sourceChunkSeq: '来源分块序号',
  validLinkCount: '有效链接数',
  linkSummary: '链接摘要',
};

/** orderBy：kb.kbName ASC, obj.objectTypeKey ASC, obj.canonicalName ASC */
export const REP06_ORDER_BY = [
  { expression: 'kb.kbName', direction: 'ASC' },
  { expression: 'obj.objectTypeKey', direction: 'ASC' },
  { expression: 'obj.canonicalName', direction: 'ASC' },
] as const;

/** pagination：*id001 → enabled=true, defaultPageSize=20, maxPageSize=100 */
export const REP06_PAGINATION = {
  enabled: true,
  defaultPageSize: 20,
  maxPageSize: 100,
} as const;

/** groupBy: [] / having: []：主表不分组，链接侧先按源对象实例预聚合再关联（§5.4 第 5 条防重复） */
export const REP06_GROUP_BY = [] as const;
export const REP06_HAVING = [] as const;

/** 主行：yaml 11 基准列 + 溯源增补列（增补来源见 REP06_SUPPLEMENT_PROVENANCE） */
export interface Rep06Row extends Rep06ProvenanceCells {
  kbName: string | null;
  modelName: string | null;
  objectTypeKey: string;
  objectInstanceCode: string;
  canonicalName: string;
  objectStatus: ObjectStatus;
  attributeValues: string | null;
  sourceDocName: string | null;
  sourceChunkSeq: number | null;
  validLinkCount: number;
  linkSummary: string | null;
}

/** 需求 §5.2.6 增补口径来源标识（yaml REP-06 未建模或口径不同） */
export const REP06_SUPPLEMENT_SOURCE_REF = '需求规格说明书-V9 §5.2.6';

/** 关键词：V9「规范名称/属性值，模糊」——在 yaml C06 单字段基础上扩为 OR 双字段 */
export const REP06_SUPPLEMENT_KEYWORD = {
  conditionId: 'C06',
  name: 'keyword',
  label: '关键词',
  operator: 'LIKE',
  sourceFields: ['obj.canonicalName', 'obj.attributeValues'],
  logicalConnector: 'OR',
  sourceRef: REP06_SUPPLEMENT_SOURCE_REF,
} as const;

/** V9 独有过滤条件：链接类型标识 / 链接状态 / 来源文档名称关键字 */
export const REP06_SUPPLEMENT_PARAMETERS = [
  {
    name: 'linkTypeKey',
    label: '链接类型标识',
    operator: 'EQ',
    sourceField: 'link.linkTypeKey',
    conditionId: 'C07',
    existsOn: 'link',
    sourceRef: REP06_SUPPLEMENT_SOURCE_REF,
  },
  {
    name: 'linkStatus',
    label: '链接状态',
    operator: 'IN',
    sourceField: 'link.linkStatus',
    conditionId: 'C08',
    existsOn: 'link',
    sourceRef: REP06_SUPPLEMENT_SOURCE_REF,
  },
  {
    name: 'sourceDocKeyword',
    label: '来源文档',
    operator: 'LIKE',
    sourceField: 'doc.docName',
    conditionId: 'C09',
    sourceRef: REP06_SUPPLEMENT_SOURCE_REF,
  },
] as const;

export type Rep06SupplementParameterName = (typeof REP06_SUPPLEMENT_PARAMETERS)[number]['name'];

/**
 * 链接聚合口径（V9 计算列 + 参考 SQL）：只统计有效链接、按链接实例编码去重计数，
 * 链接摘要 = STRING_AGG(DISTINCT CONCAT(linkTypeKey,'→',目标规范名称),'；')。
 */
export const REP06_SUPPLEMENT_LINK_AGG = {
  groupBy: ['srcObjectInstanceCode'],
  statusFilter: '有效' as LinkStatus,
  validLinkCountExpression: 'COUNT(DISTINCT link.linkInstanceCode)',
  linkSummaryExpression: "STRING_AGG(DISTINCT CONCAT(link.linkTypeKey, '→', tgt.canonicalName), '；')",
  sourceRef: REP06_SUPPLEMENT_SOURCE_REF,
} as const;

/** 链接摘要拼接分隔符（V9 参考 SQL 逐字） */
export const REP06_LINK_SUMMARY_ARROW = '→';
export const REP06_LINK_SUMMARY_SEPARATOR = '；';

/** 顶部汇总：基于过滤后全量结果集（与分页无关） */
export const REP06_SUMMARY_METRICS = [
  {
    id: 'objectInstanceCount',
    label: '对象实例数',
    expression: 'COUNT(obj.objectInstanceCode)',
    sourceRef: REP06_SUPPLEMENT_SOURCE_REF,
  },
  {
    id: 'validLinkInstanceCount',
    label: '有效链接实例数',
    expression: "COUNT(link.linkInstanceCode WHERE linkStatus='有效')",
    sourceRef: REP06_SUPPLEMENT_SOURCE_REF,
  },
] as const;

export type Rep06SummaryMetricId = (typeof REP06_SUMMARY_METRICS)[number]['id'];

export type Rep06Summary = Readonly<Record<Rep06SummaryMetricId, number>>;

/** 导出格式 XLSX（双工作表）、CSV（仅对象实例主表） */
export const REP06_EXPORT_FORMATS = [
  { format: 'XLSX', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: 'xlsx' },
  { format: 'CSV', mimeType: 'text/csv;charset=utf-8', extension: 'csv' },
] as const;

export type Rep06ExportFormat = (typeof REP06_EXPORT_FORMATS)[number]['format'];

export const REP06_EXPORT_SOURCE_REF = REP06_SUPPLEMENT_SOURCE_REF;

/** XLSX 两个工作表名称（V9「含"对象实例""链接实例"两个工作表」） */
export const REP06_EXPORT_SHEETS = ['对象实例', '链接实例'] as const;

/** CSV 仅导出对象实例主表，链接摘要列为文本 */
export const REP06_CSV_SCOPE = 'OBJECT_ONLY' as const;

/** 链接实例工作表列（V9 导出格式增补，列名取自 m1 链接实例属性 + 端点规范名称） */
export const REP06_LINK_RESULT_COLUMNS = [
  'linkInstanceCode',
  'linkTypeKey',
  'srcObjectInstanceCode',
  'srcCanonicalName',
  'tgtObjectInstanceCode',
  'tgtCanonicalName',
  'linkStatus',
  'sourceDocName',
  'sourceChunkSeq',
] as const;

export type Rep06LinkResultColumn = (typeof REP06_LINK_RESULT_COLUMNS)[number];

export const REP06_LINK_COLUMN_LABELS: Readonly<Record<Rep06LinkResultColumn, string>> = {
  linkInstanceCode: '链接实例编码',
  linkTypeKey: '链接类型标识',
  srcObjectInstanceCode: '源对象实例编码',
  srcCanonicalName: '源对象规范名称',
  tgtObjectInstanceCode: '目标对象实例编码',
  tgtCanonicalName: '目标对象规范名称',
  linkStatus: '链接状态',
  sourceDocName: '来源文档名称',
  sourceChunkSeq: '来源分块序号',
};

/** 链接明细行：9 基准列 + 同一组溯源增补列（双工作表口径一致） */
export interface Rep06LinkRow extends Rep06ProvenanceCells {
  linkInstanceCode: string;
  linkTypeKey: string;
  srcObjectInstanceCode: string;
  srcCanonicalName: string | null;
  tgtObjectInstanceCode: string;
  tgtCanonicalName: string | null;
  linkStatus: LinkStatus;
  sourceDocName: string | null;
  sourceChunkSeq: number | null;
}

/** 分页可选每页条数：V9「默认每页 20 条，可选 20/50/100」 */
export const REP06_PAGE_SIZE_OPTIONS = [20, 50, 100] as const;
/**
 * 溯源/版本增补登记（工单 M7 L19、task-brief L25/L41）：yaml REP-06 的 11 结果列与 9 链接列
 * 未建模溯源字段，按 REP06_SUPPLEMENT_* 范式在基准列**之后**追加，基准列名/列序/标签不改。
 */
export const REP06_SUPPLEMENT_PROVENANCE = {
  sourceRef: REP06_SUPPLEMENT_PROVENANCE_SOURCE_REF,
  appendedAfter: 'resultColumns',
  columns: REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
  labels: REP06_PROVENANCE_COLUMN_LABELS,
  appliesTo: ['对象实例', '链接实例'],
  missingMarker: 'provenanceCompleteness + missingProvenanceFields',
} as const;

/** 导出/展示的实际列序：11 基准列 + 溯源增补列 */
export const REP06_EXPORT_COLUMNS: readonly (Rep06ResultColumn | Rep06ProvenanceColumn)[] = [
  ...REP06_RESULT_COLUMNS,
  ...REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
];

export const REP06_EXPORT_COLUMN_LABELS: Readonly<Record<Rep06ResultColumn | Rep06ProvenanceColumn, string>> = {
  ...REP06_COLUMN_LABELS,
  ...REP06_PROVENANCE_COLUMN_LABELS,
};

/** 链接明细工作表列序：9 基准列 + 溯源增补列 */
export const REP06_LINK_EXPORT_COLUMNS: readonly (Rep06LinkResultColumn | Rep06ProvenanceColumn)[] = [
  ...REP06_LINK_RESULT_COLUMNS,
  ...REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
];

export const REP06_LINK_EXPORT_COLUMN_LABELS: Readonly<
  Record<Rep06LinkResultColumn | Rep06ProvenanceColumn, string>
> = {
  ...REP06_LINK_COLUMN_LABELS,
  ...REP06_PROVENANCE_COLUMN_LABELS,
};
