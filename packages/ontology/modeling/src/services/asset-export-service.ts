import {
  DomainError,
  ERROR_CODES,
  REP01_COLUMN_LABELS,
  REP01_EXPORT_FORMATS,
  REP01_RESULT_COLUMNS,
  type AssetExportView,
} from '@ontology-harness/contracts';
import type { AssetExportInput } from '../dtos/index.js';
import type { OntologyStore } from '../repository/repository.js';
import { buildCsv, type ExportCell } from './export/csv-writer.js';
import { buildXlsx } from './export/xlsx-writer.js';
import { OntologyQueryService } from './ontology-query-service.js';

export const ASSET_EXPORT_SHEET_NAME = '本体模型资产清单';
export const ASSET_EXPORT_FILE_STEM = 'ontology-asset-list';

/**
 * OPEN-04 资产清单导出（需求 §5.2.1 XLSX/CSV）：
 * 与 Q-01 同过滤同排序，导出过滤后全量结果集（不受分页限制，与顶部汇总同口径）。
 */
export class AssetExportService {
  constructor(private readonly store: OntologyStore) {}

  exportAssetList(input: AssetExportInput): AssetExportView {
    const meta = REP01_EXPORT_FORMATS.find((item) => item.format === input.format);
    if (!meta) {
      throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, '导出格式只支持 XLSX 或 CSV', {
        attribute: 'format',
        value: input.format,
      });
    }

    const { rows } = new OntologyQueryService(this.store).queryExportRows(input);
    const headers = REP01_RESULT_COLUMNS.map((column) => REP01_COLUMN_LABELS[column]);
    const table = rows.map((row) => REP01_RESULT_COLUMNS.map((column) => row[column] as ExportCell));
    const content =
      input.format === 'CSV'
        ? buildCsv(headers, table)
        : buildXlsx({ name: ASSET_EXPORT_SHEET_NAME, headers, rows: table });

    return {
      format: input.format,
      fileName: `${ASSET_EXPORT_FILE_STEM}.${meta.extension}`,
      mimeType: meta.mimeType,
      content,
      rowCount: rows.length,
    };
  }
}