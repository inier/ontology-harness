import {
  DomainError,
  ERROR_CODES,
  REP_SUPP_S9_EXPORT_FORMATS,
  findRepSuppS9Report,
  type FreshnessAssetView,
  type GovernanceReportExportCommand,
  type GovernanceReportExportView,
  type KnowledgeFreshnessReadPort,
} from '@ontology-harness/contracts';
import type { GovernanceStore } from '../repository/repository.js';
import { buildCsv, buildXlsx, type ExportCell } from './export/index.js';
import type { GovernanceMetricsService } from './metrics-service.js';

const MAX_REPORT_PAGES = 1000;

export interface GovernanceReportDeps {
  readonly store: GovernanceStore;
  readonly metrics: GovernanceMetricsService;
  readonly freshnessPort?: KnowledgeFreshnessReadPort;
}

function valueToCell(value: unknown): ExportCell {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? '是' : '否';
  return String(value);
}

function rowFromObject(columns: readonly string[], source: object): ExportCell[] {
  const record = source as Record<string, unknown>;
  return columns.map((column) => valueToCell(record[column]));
}

/**
 * 治理观测报表导出（GOV-04）：REP-SUPP-S9-01/02/03，CSV（UTF-8 BOM + CRLF）与最小 OOXML XLSX。
 * 所有内容实时重算/实时读取，不落库缓存。
 */
export class GovernanceReportService {
  constructor(private readonly deps: GovernanceReportDeps) {}

  private allFreshnessAssets(): FreshnessAssetView[] {
    const port = this.deps.freshnessPort;
    if (!port) {
      throw new DomainError(
        ERROR_CODES.PRECONDITION_FAILED,
        'D2 知识保鲜端口未装配，无法导出知识保鲜清单',
        { behaviorRef: 'GOV-04' },
      );
    }
    const assets: FreshnessAssetView[] = [];
    let page = 1;
    let totalPages = 1;
    while (page <= totalPages && page <= MAX_REPORT_PAGES) {
      const paged = port.listAssets({ page, pageSize: 100 });
      totalPages = paged.totalPages;
      assets.push(...paged.rows);
      if (paged.rows.length === 0) break;
      page += 1;
    }
    return assets;
  }

  private rowsOf(
    reportId: string,
    columns: readonly string[],
    now: string,
  ): ExportCell[][] {
    if (reportId === 'REP-SUPP-S9-01') {
      const dashboard = this.deps.metrics.dashboard({ now });
      const metrics = dashboard.metrics;
      const entries = [
        metrics.ontologyScale,
        metrics.confidenceDistribution,
        metrics.freshness,
        metrics.interception,
        metrics.pendingGaps,
        metrics.versionDrift,
      ];
      return entries.map((metric) =>
        rowFromObject(columns, {
          metricId: metric.metricId,
          label: metric.label,
          value: metric.value,
          formula: metric.formula,
          dataPath: metric.dataPath,
          implementedInSlice: metric.implementedInSlice,
          degradationReason: metric.degradationReason,
        }),
      );
    }
    if (reportId === 'REP-SUPP-S9-02') {
      return this.allFreshnessAssets().map((asset) => rowFromObject(columns, asset));
    }
    const memories = this.deps.store.correctionMemories
      .list()
      .sort((left, right) => left.memoryId.localeCompare(right.memoryId));
    return memories.map((memory) => rowFromObject(columns, memory));
  }

  exportReport(input: GovernanceReportExportCommand): GovernanceReportExportView {
    const report = findRepSuppS9Report(input.reportId);
    if (!report) {
      throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '未知的治理观测报表标识', {
        attribute: 'reportId',
        value: input.reportId,
      });
    }
    const formatDef = REP_SUPP_S9_EXPORT_FORMATS.find((item) => item.format === input.format);
    if (!formatDef) {
      throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '不支持的治理报表导出格式', {
        attribute: 'format',
        value: input.format,
      });
    }
    const now = input.now ?? new Date().toISOString();
    const rows = this.rowsOf(report.reportId, report.columns, now);
    const bytes: Uint8Array =
      formatDef.format === 'CSV'
        ? buildCsv(report.columnLabels, rows)
        : buildXlsx({ name: report.reportName, headers: report.columnLabels, rows });
    return {
      reportId: report.reportId,
      reportName: report.reportName,
      format: formatDef.format as GovernanceReportExportView['format'],
      fileName: `${report.reportId}.${formatDef.extension}`,
      mimeType: formatDef.mimeType,
      rowCount: rows.length,
      contentBase64: Buffer.from(bytes).toString('base64'),
      byteLength: bytes.length,
      sourceRef: report.sourceRef,
      generatedAt: now,
    };
  }
}
