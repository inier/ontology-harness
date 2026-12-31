/**
 * REP-03 技能目录与绑定情况查询口径：C01~C04、10 结果列、排序、分页逐字取自
 * yaml/m7-report-model.yaml REP-03（下方 REP03_* 常量即 yaml 原口径，不覆盖）。
 *
 * 需求规格说明书 §5.2.3 另有 yaml REP-03 未建模的能力（是否被有效绑定、绑定应用、
 * 关键词覆盖技能标识、绑定应用名称列、顶部汇总、导出格式、可选每页条数），沿用
 * Slice 1 REP-01 / Slice 3 REP-02 先例以 REP03_SUPPLEMENT_* 显式增补并标注 sourceRef；
 * yaml 与 V9 文档保持只读不改。
 */

import type { InvocationPolicy, SkillStatus } from './enums.js';

export const REP03_ID = 'REP-03';
export const REP03_ALIAS = 'skillCatalogBinding';
export const REP03_BEHAVIOR_REF = 'Q-03';

/** sourceObjects + joins：skill 主表 LEFT JOIN src / bindingAgg（绑定先按目标预聚合） */
export const REP03_SOURCES = [
  { alias: 'skill', objectRef: 'AGG-SKILL', primary: true },
  { alias: 'src', objectRef: 'AGG-SKILL-SOURCE', primary: false },
  {
    alias: 'bindingAgg',
    objectRef: 'AGG-AGENT-APP',
    entityPath: 'AppCapabilityBinding',
    primary: false,
  },
] as const;

export const REP03_JOINS = [
  {
    joinId: 'J01',
    joinType: 'LEFT',
    leftSource: 'skill',
    rightSource: 'src',
    conditionExpression: 'skill.sourceCode == src.sourceCode',
  },
  {
    joinId: 'J02',
    joinType: 'LEFT',
    leftSource: 'skill',
    rightSource: 'bindingAgg',
    conditionExpression: 'bindingAgg.bindingTargetKey == skill.skillCode',
  },
] as const;

/** preAggregation：按 bindingTargetKey 分组、按 appCode 去重计数（Q-5-03 已确认口径） */
export const REP03_PRE_AGGREGATION = {
  groupBy: ['bindingTargetKey'],
  columns: [
    {
      name: 'validAppCount',
      sourceExpression: "CASE WHEN bindingStatus=='有效' THEN appCode END",
      aggregateFunction: 'COUNT_DISTINCT',
    },
    {
      name: 'invalidAppCount',
      sourceExpression: "CASE WHEN bindingStatus=='失效' THEN appCode END",
      aggregateFunction: 'COUNT_DISTINCT',
    },
  ],
} as const;

/** parameters + conditions（C01~C04，全部 AND、skipWhenParameterEmpty） */
export const REP03_PARAMETERS = [
  { name: 'sourceCode', label: '技能来源', operator: 'EQ', sourceField: 'skill.sourceCode', conditionId: 'C01' },
  { name: 'skillStatus', label: '技能状态', operator: 'IN', sourceField: 'skill.skillStatus', conditionId: 'C02' },
  {
    name: 'invocationPolicy',
    label: '调用策略',
    operator: 'IN',
    sourceField: 'skill.invocationPolicy',
    conditionId: 'C03',
  },
  { name: 'keyword', label: '技能关键词', operator: 'LIKE', sourceField: 'skill.displayName', conditionId: 'C04' },
] as const;

export type Rep03ParameterName = (typeof REP03_PARAMETERS)[number]['name'];

/** resultColumns：10 列，顺序与 yaml 一致，全部 visible + sortable */
export const REP03_RESULT_COLUMNS = [
  'skillCode',
  'skillKey',
  'displayName',
  'sourceName',
  'currentVersionNo',
  'invocationPolicy',
  'skillStatus',
  'enabledAt',
  'validAppCount',
  'invalidAppCount',
] as const;

export type Rep03ResultColumn = (typeof REP03_RESULT_COLUMNS)[number];

/** resultColumns.label 逐字副本 */
export const REP03_COLUMN_LABELS: Readonly<Record<Rep03ResultColumn, string>> = {
  skillCode: '技能编码',
  skillKey: '技能标识',
  displayName: '显示名称',
  sourceName: '所属技能来源',
  currentVersionNo: '当前版本号',
  invocationPolicy: '调用策略',
  skillStatus: '技能状态',
  enabledAt: '启用时间',
  validAppCount: '有效绑定应用数',
  invalidAppCount: '失效绑定应用数',
};

/** orderBy：bindingAgg.validAppCount DESC, skill.skillCode ASC */
export const REP03_ORDER_BY = [
  { expression: 'bindingAgg.validAppCount', direction: 'DESC' },
  { expression: 'skill.skillCode', direction: 'ASC' },
] as const;

/** pagination：*id001 → enabled=true, defaultPageSize=20, maxPageSize=100 */
export const REP03_PAGINATION = {
  enabled: true,
  defaultPageSize: 20,
  maxPageSize: 100,
} as const;

export interface Rep03Row {
  skillCode: string;
  skillKey: string;
  displayName: string;
  sourceName: string | null;
  currentVersionNo: string;
  invocationPolicy: InvocationPolicy;
  skillStatus: SkillStatus;
  enabledAt: string | null;
  validAppCount: number;
  invalidAppCount: number;
}

/** 需求 §5.2.3 增补口径来源标识（yaml REP-03 未建模） */
export const REP03_SUPPLEMENT_SOURCE_REF = '需求规格说明书-V9 §5.2.3';

/** 是否被有效绑定（是/否）：validAppCount > 0 / = 0 */
export const REP03_SUPPLEMENT_HAS_VALID_BINDING = {
  conditionId: 'C05',
  name: 'hasValidBinding',
  label: '是否被有效绑定',
  operator: 'EQ',
  sourceField: 'bindingAgg.validAppCount',
  sourceRef: REP03_SUPPLEMENT_SOURCE_REF,
} as const;

/** 绑定应用：存在该应用对该技能的有效绑定 */
export const REP03_SUPPLEMENT_BOUND_APP = {
  conditionId: 'C06',
  name: 'boundAppCode',
  label: '绑定应用',
  operator: 'EQ',
  sourceField: 'appCapabilityBinding.appCode',
  sourceRef: REP03_SUPPLEMENT_SOURCE_REF,
} as const;

/** 关键词覆盖范围扩展：yaml 仅 displayName，§5.2.3 为技能标识/显示名称 */
export const REP03_SUPPLEMENT_KEYWORD_FIELDS = ['skill.skillKey', 'skill.displayName'] as const;

/** 第 11 结果列：有效绑定的 Agent 应用名称去重聚合列表 */
export const REP03_SUPPLEMENT_COLUMN = {
  name: 'boundAppNames',
  label: '绑定应用',
  sourceExpression: "STRING_AGG(DISTINCT CASE WHEN bindingStatus='有效' THEN appName END, ',')",
  sourceRef: REP03_SUPPLEMENT_SOURCE_REF,
} as const;

/** §5.2.3 全量结果列（yaml 10 列 + 绑定应用），导出与界面列顺序以此为准 */
export const REP03_FULL_RESULT_COLUMNS = [...REP03_RESULT_COLUMNS, REP03_SUPPLEMENT_COLUMN.name] as const;

export type Rep03FullResultColumn = (typeof REP03_FULL_RESULT_COLUMNS)[number];

export const REP03_FULL_COLUMN_LABELS: Readonly<Record<Rep03FullResultColumn, string>> = {
  ...REP03_COLUMN_LABELS,
  boundAppNames: REP03_SUPPLEMENT_COLUMN.label,
};

export interface Rep03FullRow extends Rep03Row {
  /** 有效绑定的应用名称去重列表，界面/导出以「,」连接 */
  boundAppNames: readonly string[];
}

/** 顶部汇总三指标：基于过滤后全量结果集（与分页无关，Q-5-02 已确认口径） */
export const REP03_SUMMARY_METRICS = [
  {
    id: 'totalSkills',
    label: '技能总数',
    expression: 'COUNT(skill.skillCode)',
    sourceRef: REP03_SUPPLEMENT_SOURCE_REF,
  },
  {
    id: 'enabledSkills',
    label: '已启用技能数',
    expression: "COUNT(skill.skillCode WHERE skillStatus='已启用')",
    sourceRef: REP03_SUPPLEMENT_SOURCE_REF,
  },
  {
    id: 'boundSkills',
    label: '被有效绑定技能数',
    expression: 'COUNT(skill.skillCode WHERE validAppCount > 0)',
    sourceRef: REP03_SUPPLEMENT_SOURCE_REF,
  },
] as const;

export type Rep03SummaryMetricId = (typeof REP03_SUMMARY_METRICS)[number]['id'];

export type Rep03Summary = Readonly<Record<Rep03SummaryMetricId, number>>;

/** 导出格式 XLSX、CSV */
export const REP03_EXPORT_FORMATS = [
  {
    format: 'XLSX',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    extension: 'xlsx',
  },
  { format: 'CSV', mimeType: 'text/csv;charset=utf-8', extension: 'csv' },
] as const;

export type Rep03ExportFormat = (typeof REP03_EXPORT_FORMATS)[number]['format'];

export const REP03_EXPORT_SOURCE_REF = REP03_SUPPLEMENT_SOURCE_REF;

/** 分页可选每页条数：需求 §5.2.3「默认每页 20 条，可选 20/50/100」 */
export const REP03_PAGE_SIZE_OPTIONS = [20, 50, 100] as const;