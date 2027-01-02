/**
 * REP-SUPP-S9 增补报表口径（治理观测），与 yaml REP-01~REP-06 编号互不覆盖。
 * 来源标识统一为「工单 10012」，不冒充需求规格说明书既有编号。
 */

export const REP_SUPP_S9_SOURCE_REF = '工单 10012';

export const REP_SUPP_S9_PAGINATION = {
  enabled: true,
  defaultPageSize: 20,
  maxPageSize: 100,
} as const;

export const REP_SUPP_S9_EXPORT_FORMATS = [
  { format: 'XLSX', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: 'xlsx' },
  { format: 'CSV', mimeType: 'text/csv;charset=utf-8', extension: 'csv' },
] as const;

export type RepSuppS9ExportFormat = (typeof REP_SUPP_S9_EXPORT_FORMATS)[number]['format'];

export interface GovernanceReportDefinition {
  readonly reportId: 'REP-SUPP-S9-01' | 'REP-SUPP-S9-02' | 'REP-SUPP-S9-03';
  readonly reportName: string;
  readonly columns: readonly string[];
  readonly columnLabels: readonly string[];
  readonly sourceRef: string;
}

const SOURCE_REF = REP_SUPP_S9_SOURCE_REF;

export const REP_SUPP_S9_01_GOVERNANCE_DASHBOARD: GovernanceReportDefinition = {
  reportId: 'REP-SUPP-S9-01',
  reportName: '治理总览',
  columns: ['metricId', 'label', 'value', 'formula', 'dataPath', 'implementedInSlice', 'degradationReason'],
  columnLabels: ['指标标识', '指标名称', '指标值', '计算公式', '数据路径', '本切片已实现', '降级说明'],
  sourceRef: SOURCE_REF,
};

export const REP_SUPP_S9_02_FRESHNESS_LIST: GovernanceReportDefinition = {
  reportId: 'REP-SUPP-S9-02',
  reportName: '知识保鲜清单',
  columns: [
    'assetType',
    'assetId',
    'assetName',
    'kbCode',
    'docCode',
    'status',
    'lastVerifiedAt',
    'effectiveVerifiedAt',
    'verifiedAtCaliber',
    'freshnessTtlDays',
    'staleReason',
    'refreshTaskId',
    'ontologyReleaseId',
    'schemaDigest',
  ],
  columnLabels: [
    '资产类型',
    '资产标识',
    '资产名称',
    '知识库编码',
    '文档编码',
    '保鲜状态',
    '最近校验时间',
    '生效校验时间',
    '校验时间口径',
    '保鲜有效期(天)',
    '失鲜原因',
    '刷新任务号',
    '本体发布编码',
    'Schema 摘要',
  ],
  sourceRef: SOURCE_REF,
};

export const REP_SUPP_S9_03_CORRECTION_MEMORY: GovernanceReportDefinition = {
  reportId: 'REP-SUPP-S9-03',
  reportName: '纠错记忆台账',
  columns: [
    'memoryId',
    'question',
    'wrongAnswer',
    'correction',
    'memoryType',
    'memoryStatus',
    'ontologyReleaseId',
    'schemaDigest',
    'sourceDocCode',
    'sourceChunkCode',
    'submitterId',
    'submitterRole',
    'reuseCount',
    'lastReusedAt',
    'createdAt',
    'updatedAt',
  ],
  columnLabels: [
    '记忆标识',
    '问题',
    '错误答案',
    '纠正结果',
    '记忆类型',
    '记忆状态',
    '本体发布编码',
    'Schema 摘要',
    '来源文档',
    '来源分块',
    '提交人',
    '提交角色',
    '复用次数',
    '最近复用时间',
    '创建时间',
    '更新时间',
  ],
  sourceRef: SOURCE_REF,
};

export const REP_SUPP_S9_REPORTS: readonly GovernanceReportDefinition[] = [
  REP_SUPP_S9_01_GOVERNANCE_DASHBOARD,
  REP_SUPP_S9_02_FRESHNESS_LIST,
  REP_SUPP_S9_03_CORRECTION_MEMORY,
];

export function findRepSuppS9Report(reportId: string): GovernanceReportDefinition | undefined {
  return REP_SUPP_S9_REPORTS.find((report) => report.reportId === reportId);
}
