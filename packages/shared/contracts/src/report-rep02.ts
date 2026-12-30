/**
 * REP-02 知识库文档与索引状态查询口径：C01~C06、11 结果列、排序、分页逐字取自
 * yaml/m7-report-model.yaml L228~L440（下方 REP02_* 常量即 yaml 原口径，不覆盖）。
 *
 * 需求规格说明书 §5.2.2 另有 yaml REP-02 未建模的能力（关键词、文件大小范围、
 * 按知识库分组汇总、导出格式、可选每页条数、NULLS LAST），沿用 Slice 1 REP-01 先例
 * 以 REP02_SUPPLEMENT_* 显式增补并标注 sourceRef；yaml 与 V9 文档保持只读不改。
 */

import type { DocStatus, DocType } from './enums.js';

export const REP02_ID = 'REP-02';
export const REP02_ALIAS = 'kbDocumentIndexStatus';
export const REP02_BEHAVIOR_REF = 'Q-02';

/** sourceObjects + joins：doc 主表 LEFT JOIN kb / ds */
export const REP02_SOURCES = [
  { alias: 'doc', objectRef: 'AGG-KNOWLEDGE-BASE', entityPath: 'KnowledgeDocument', primary: true },
  { alias: 'kb', objectRef: 'AGG-KNOWLEDGE-BASE', entityPath: 'KnowledgeBase', primary: false },
  { alias: 'ds', objectRef: 'AGG-KNOWLEDGE-BASE', entityPath: 'KnowledgeDataSource', primary: false },
] as const;

export const REP02_JOINS = [
  {
    joinId: 'J01',
    joinType: 'LEFT',
    leftSource: 'doc',
    rightSource: 'kb',
    conditionExpression: 'doc.kbCode == kb.kbCode',
  },
  {
    joinId: 'J02',
    joinType: 'LEFT',
    leftSource: 'doc',
    rightSource: 'ds',
    conditionExpression: 'doc.dataSourceCode == ds.dataSourceCode',
  },
] as const;

/** parameters + conditions（C01~C06，全部 AND、skipWhenParameterEmpty） */
export const REP02_PARAMETERS = [
  { name: 'kbCode', label: '知识库', operator: 'EQ', sourceField: 'doc.kbCode', conditionId: 'C01' },
  { name: 'dataSourceCode', label: '来源数据源', operator: 'EQ', sourceField: 'doc.dataSourceCode', conditionId: 'C02' },
  { name: 'docStatus', label: '文档状态', operator: 'IN', sourceField: 'doc.docStatus', conditionId: 'C03' },
  { name: 'docType', label: '文档类型', operator: 'IN', sourceField: 'doc.docType', conditionId: 'C04' },
  { name: 'indexFrom', label: '索引时间从', operator: 'GE', sourceField: 'doc.lastIndexTime', conditionId: 'C05' },
  { name: 'indexTo', label: '索引时间到', operator: 'LE', sourceField: 'doc.lastIndexTime', conditionId: 'C06' },
] as const;

export type Rep02ParameterName = (typeof REP02_PARAMETERS)[number]['name'];

/** resultColumns：11 列，顺序与 yaml 一致，全部 visible + sortable */
export const REP02_RESULT_COLUMNS = [
  'kbName',
  'dataSourceName',
  'docCode',
  'docName',
  'docType',
  'docStatus',
  'parseTaskId',
  'indexDocId',
  'fileSizeKb',
  'lastIndexTime',
  'parseFailureReason',
] as const;

export type Rep02ResultColumn = (typeof REP02_RESULT_COLUMNS)[number];

/** resultColumns.label 逐字副本 */
export const REP02_COLUMN_LABELS: Readonly<Record<Rep02ResultColumn, string>> = {
  kbName: '知识库名称',
  dataSourceName: '数据源名称',
  docCode: '文档编码',
  docName: '文档名称',
  docType: '文档类型',
  docStatus: '文档状态',
  parseTaskId: '解析任务标识',
  indexDocId: '索引文档标识',
  fileSizeKb: '文件大小(KB)',
  lastIndexTime: '最后索引时间',
  parseFailureReason: '解析失败原因',
};

/** orderBy：kb.kbName ASC, doc.lastIndexTime DESC, doc.docCode ASC */
export const REP02_ORDER_BY = [
  { expression: 'kb.kbName', direction: 'ASC' },
  { expression: 'doc.lastIndexTime', direction: 'DESC' },
  { expression: 'doc.docCode', direction: 'ASC' },
] as const;

/** pagination：*id001 → enabled=true, defaultPageSize=20, maxPageSize=100 */
export const REP02_PAGINATION = {
  enabled: true,
  defaultPageSize: 20,
  maxPageSize: 100,
} as const;

export interface Rep02Row {
  kbName: string | null;
  dataSourceName: string | null;
  docCode: string;
  docName: string;
  docType: DocType;
  docStatus: DocStatus;
  parseTaskId: string | null;
  indexDocId: string | null;
  fileSizeKb: number;
  lastIndexTime: string | null;
  parseFailureReason: string | null;
}

/** 需求 §5.2.2 增补口径来源标识（yaml REP-02 未建模） */
export const REP02_SUPPLEMENT_SOURCE_REF = '需求规格说明书-V9 §5.2.2';

/** 关键词：文档名称模糊匹配 */
export const REP02_SUPPLEMENT_KEYWORD = {
  conditionId: 'C07',
  name: 'keyword',
  label: '关键词',
  operator: 'LIKE',
  sourceField: 'doc.docName',
  sourceRef: REP02_SUPPLEMENT_SOURCE_REF,
} as const;

/** 文件大小范围（KB） */
export const REP02_SUPPLEMENT_PARAMETERS = [
  {
    name: 'fileSizeFrom',
    label: '文件大小从(KB)',
    operator: 'GE',
    sourceField: 'doc.fileSizeKb',
    conditionId: 'C08',
    sourceRef: REP02_SUPPLEMENT_SOURCE_REF,
  },
  {
    name: 'fileSizeTo',
    label: '文件大小到(KB)',
    operator: 'LE',
    sourceField: 'doc.fileSizeKb',
    conditionId: 'C09',
    sourceRef: REP02_SUPPLEMENT_SOURCE_REF,
  },
] as const;

export type Rep02SupplementParameterName = (typeof REP02_SUPPLEMENT_PARAMETERS)[number]['name'];

/** 按知识库分组汇总五指标：基于过滤后全量结果集（与分页无关） */
export const REP02_SUMMARY_METRICS = [
  {
    id: 'totalDocs',
    label: '文档总数',
    expression: 'COUNT(doc.docCode)',
    sourceRef: REP02_SUPPLEMENT_SOURCE_REF,
  },
  {
    id: 'indexedDocs',
    label: '已索引文档数',
    expression: "COUNT(doc.docCode WHERE docStatus='已索引')",
    sourceRef: REP02_SUPPLEMENT_SOURCE_REF,
  },
  {
    id: 'parsingDocs',
    label: '解析中数',
    expression: "COUNT(doc.docCode WHERE docStatus='解析中')",
    sourceRef: REP02_SUPPLEMENT_SOURCE_REF,
  },
  {
    id: 'failedDocs',
    label: '解析失败数',
    expression: "COUNT(doc.docCode WHERE docStatus='解析失败')",
    sourceRef: REP02_SUPPLEMENT_SOURCE_REF,
  },
  {
    id: 'deletingDocs',
    label: '作废中数',
    expression: "COUNT(doc.docCode WHERE docStatus='作废中')",
    sourceRef: REP02_SUPPLEMENT_SOURCE_REF,
  },
] as const;

export type Rep02SummaryMetricId = (typeof REP02_SUMMARY_METRICS)[number]['id'];

export type Rep02Summary = Readonly<Record<Rep02SummaryMetricId, number>>;

/** 按知识库分组的一行汇总 */
export interface Rep02KbGroupSummary extends Rep02Summary {
  readonly kbCode: string;
  readonly kbName: string | null;
}

/** 导出格式 XLSX、CSV */
export const REP02_EXPORT_FORMATS = [
  { format: 'XLSX', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: 'xlsx' },
  { format: 'CSV', mimeType: 'text/csv;charset=utf-8', extension: 'csv' },
] as const;

export type Rep02ExportFormat = (typeof REP02_EXPORT_FORMATS)[number]['format'];

export const REP02_EXPORT_SOURCE_REF = REP02_SUPPLEMENT_SOURCE_REF;

/** 分页可选每页条数：需求 §5.2.2「默认每页 20 条，可选 20/50/100」 */
export const REP02_PAGE_SIZE_OPTIONS = [20, 50, 100] as const;

/** 默认排序空值位置：需求 §5.2.2「最后索引时间 DESC NULLS LAST」 */
export const REP02_NULLS_POSITION = {
  expression: 'doc.lastIndexTime',
  nulls: 'LAST',
  sourceRef: REP02_SUPPLEMENT_SOURCE_REF,
} as const;