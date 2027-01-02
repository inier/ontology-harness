/**
 * REP-05 插件与组合包启用状态查询口径：C01~C06、14 结果列、排序、分页逐字取自
 * yaml/m7-report-model.yaml REP-05（下方 REP05_* 常量即 yaml 原口径，不覆盖）。
 *
 * 需求规格说明书 §5.2.5 另有 yaml REP-05 未建模的顶部汇总（组合包总数、已安装数、
 * 不兼容插件数）、导出格式（XLSX/CSV）与可选每页条数（20/50/100），沿用
 * Slice 1 REP-01 / Slice 3 REP-02 / Slice 5 REP-03 先例以 REP05_SUPPLEMENT_* 显式增补
 * 并标注 sourceRef；yaml 与 V9 文档保持只读不改。
 */

import type {
  PluginBundleEnableStatus,
  PluginCompatStatus,
  PluginConfigSource,
  PluginEnabledStatus,
  PluginInstallStatus,
} from './enums.js';

export const REP05_ID = 'REP-05';
export const REP05_ALIAS = 'pluginBundleEnableStatus';
export const REP05_BEHAVIOR_REF = 'Q-05';

/** sourceObjects + joins：plugin 主表 LEFT JOIN bundle / bundleAgg / activation（bundleAgg 先按 bundleName 预聚合） */
export const REP05_SOURCES = [
  { alias: 'plugin', objectRef: 'AGG-PLUGIN-PACKAGE', primary: true },
  { alias: 'bundle', objectRef: 'AGG-PLUGIN-BUNDLE', primary: false },
  { alias: 'bundleAgg', objectRef: 'AGG-PLUGIN-PACKAGE', primary: false },
  { alias: 'activation', objectRef: 'AGG-PLUGIN-ACTIVATION', primary: false },
] as const;

export const REP05_PRE_AGGREGATION = {
  groupBy: ['bundleName'],
  columns: [
    { name: 'pluginCount', sourceExpression: 'pluginName', aggregateFunction: 'COUNT' },
    {
      name: 'compatibleCount',
      sourceExpression: "CASE WHEN compatStatus=='兼容' THEN 1 ELSE 0 END",
      aggregateFunction: 'SUM',
    },
    {
      name: 'incompatibleCount',
      sourceExpression: "CASE WHEN compatStatus=='不兼容' THEN 1 ELSE 0 END",
      aggregateFunction: 'SUM',
    },
  ],
} as const;

export const REP05_JOINS = [
  {
    joinId: 'J01',
    joinType: 'LEFT',
    leftSource: 'plugin',
    rightSource: 'bundle',
    conditionExpression: 'plugin.bundleName == bundle.bundleName',
  },
  {
    joinId: 'J02',
    joinType: 'LEFT',
    leftSource: 'bundle',
    rightSource: 'bundleAgg',
    conditionExpression: 'bundleAgg.bundleName == bundle.bundleName',
  },
  {
    joinId: 'J03',
    joinType: 'LEFT',
    leftSource: 'plugin',
    rightSource: 'activation',
    conditionExpression: 'activation.pluginName == plugin.pluginName',
  },
] as const;

/** parameters + conditions（C01~C06，全部 AND、skipWhenParameterEmpty） */
export const REP05_PARAMETERS = [
  {
    name: 'installStatus',
    label: '安装状态',
    dataType: 'Enum',
    operator: 'IN',
    sourceField: 'bundle.installStatus',
    conditionId: 'C01',
  },
  {
    name: 'bundleEnableStatus',
    label: '组合包启用状态',
    dataType: 'Enum',
    operator: 'IN',
    sourceField: 'bundle.enableStatus',
    conditionId: 'C02',
  },
  {
    name: 'compatStatus',
    label: '插件兼容状态',
    dataType: 'Enum',
    operator: 'IN',
    sourceField: 'plugin.compatStatus',
    conditionId: 'C03',
  },
  {
    name: 'pluginEnabledStatus',
    label: '插件项启用状态',
    dataType: 'Enum',
    operator: 'IN',
    sourceField: 'activation.enabledStatus',
    conditionId: 'C04',
  },
  {
    name: 'bundleKeyword',
    label: '组合包关键词',
    dataType: 'String',
    operator: 'LIKE',
    sourceField: 'bundle.bundleName',
    conditionId: 'C05',
  },
  {
    name: 'pluginKeyword',
    label: '插件关键词',
    dataType: 'String',
    operator: 'LIKE',
    sourceField: 'plugin.pluginName',
    conditionId: 'C06',
  },
] as const;

export type Rep05ParameterName = (typeof REP05_PARAMETERS)[number]['name'];

/** resultColumns：14 列，顺序与 yaml 一致，全部 nullable + visible + sortable */
export const REP05_RESULT_COLUMNS = [
  'bundleName',
  'bundleVersion',
  'installStatus',
  'enableStatus',
  'pluginCount',
  'compatibleCount',
  'incompatibleCount',
  'pluginName',
  'pluginVersion',
  'pluginDescription',
  'compatStatus',
  'pluginEnabledStatus',
  'configSource',
  'lastModifiedTime',
] as const;

export type Rep05ResultColumn = (typeof REP05_RESULT_COLUMNS)[number];

/** resultColumns.label 逐字副本（12 列以 yaml `插件项启用状态` 为准，见 D5-OPEN-03） */
export const REP05_COLUMN_LABELS: Readonly<Record<Rep05ResultColumn, string>> = {
  bundleName: '组合包名称',
  bundleVersion: '组合包版本',
  installStatus: '安装状态',
  enableStatus: '启用状态',
  pluginCount: '插件总数',
  compatibleCount: '兼容插件数',
  incompatibleCount: '不兼容插件数',
  pluginName: '插件名称',
  pluginVersion: '插件版本',
  pluginDescription: '插件说明',
  compatStatus: '兼容状态',
  pluginEnabledStatus: '插件项启用状态',
  configSource: '配置来源',
  lastModifiedTime: '最后修改时间',
};

/** orderBy：bundle.bundleName ASC, plugin.pluginName ASC */
export const REP05_ORDER_BY = [
  { expression: 'bundle.bundleName', direction: 'ASC' },
  { expression: 'plugin.pluginName', direction: 'ASC' },
] as const;

/** pagination：enabled=true, defaultPageSize=20, maxPageSize=100 */
export const REP05_PAGINATION = {
  enabled: true,
  defaultPageSize: 20,
  maxPageSize: 100,
} as const;

export interface Rep05Row {
  bundleName: string | null;
  bundleVersion: string | null;
  installStatus: PluginInstallStatus | null;
  enableStatus: PluginBundleEnableStatus | null;
  pluginCount: number;
  compatibleCount: number;
  incompatibleCount: number;
  pluginName: string;
  pluginVersion: string;
  pluginDescription: string | null;
  compatStatus: PluginCompatStatus;
  pluginEnabledStatus: PluginEnabledStatus | null;
  configSource: PluginConfigSource | null;
  lastModifiedTime: string | null;
}

/** 需求 §5.2.5 增补口径来源标识（yaml REP-05 未建模） */
export const REP05_SUPPLEMENT_SOURCE_REF = '需求规格说明书-V9 §5.2.5';

/** 顶部汇总三指标：基于过滤后全量结果集（与分页无关，Q-5-02 已确认口径） */
export const REP05_SUMMARY_METRICS = [
  {
    id: 'totalBundles',
    label: '组合包总数',
    expression: 'COUNT_DISTINCT(bundle.bundleName)',
    sourceRef: REP05_SUPPLEMENT_SOURCE_REF,
  },
  {
    id: 'installedBundles',
    label: '已安装数',
    expression: "COUNT_DISTINCT(bundle.bundleName WHERE installStatus='已安装')",
    sourceRef: REP05_SUPPLEMENT_SOURCE_REF,
  },
  {
    id: 'incompatiblePlugins',
    label: '不兼容插件数',
    expression: "COUNT(plugin.pluginName WHERE compatStatus='不兼容')",
    sourceRef: REP05_SUPPLEMENT_SOURCE_REF,
  },
] as const;

export type Rep05SummaryMetricId = (typeof REP05_SUMMARY_METRICS)[number]['id'];

export type Rep05Summary = Readonly<Record<Rep05SummaryMetricId, number>>;

/** 导出格式 XLSX、CSV */
export const REP05_EXPORT_FORMATS = [
  {
    format: 'XLSX',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    extension: 'xlsx',
  },
  { format: 'CSV', mimeType: 'text/csv;charset=utf-8', extension: 'csv' },
] as const;

export type Rep05ExportFormat = (typeof REP05_EXPORT_FORMATS)[number]['format'];

export const REP05_EXPORT_SOURCE_REF = REP05_SUPPLEMENT_SOURCE_REF;

/** 分页可选每页条数：需求 §5.2.5「默认每页 20 条，可选 20/50/100」，不放松 yaml maxPageSize=100 */
export const REP05_PAGE_SIZE_OPTIONS = [20, 50, 100] as const;
