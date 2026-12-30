import {
  DOC_STATUSES,
  DOC_TYPES,
  DomainError,
  ERROR_CODES,
  REP02_BEHAVIOR_REF,
  REP02_COLUMN_LABELS,
  REP02_EXPORT_FORMATS,
  REP02_ID,
  REP02_RESULT_COLUMNS,
  type DocStatus,
  type PagedView,
  type Rep02ExportFormat,
  type Rep02KbGroupSummary,
  type Rep02ResultColumn,
  type Rep02Row,
  type Rep02Summary,
} from '@ontology-harness/contracts';
import type { DocExportInput, DocQueryInput } from '../dtos/index.js';
import type { KnowledgeDocumentRecord } from '../models/knowledge-document.js';
import type { KnowledgeStore } from '../repository/repository.js';
import { buildCsv, type ExportCell } from './export/csv-writer.js';
import { buildXlsx } from './export/xlsx-writer.js';
import { normalizePage, paginate } from './support.js';

export interface DocQueryResult extends PagedView<Rep02Row> {
  reportRef: string;
  behaviorRef: string;
  columns: readonly Rep02ResultColumn[];
  summary: Rep02Summary;
  groups: readonly Rep02KbGroupSummary[];
}

export interface DocExportResult {
  format: Rep02ExportFormat;
  fileName: string;
  mimeType: string;
  content: Uint8Array;
  rowCount: number;
}

interface JoinedRow {
  readonly kbCode: string;
  readonly row: Rep02Row;
}

function invalidParam(message: string, attribute: string, value: unknown): DomainError {
  return new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, message, {
    reportRef: REP02_ID,
    attribute,
    value,
  });
}

/** Q-02 / REP-02：知识库文档与索引状态查询、分组汇总与导出 */
export class KnowledgeQueryService {
  constructor(private readonly store: KnowledgeStore) {}

  private joinedRows(input: DocQueryInput): JoinedRow[] {
    if (input.docStatus !== undefined) {
      for (const value of input.docStatus) {
        if (!DOC_STATUSES.includes(value)) {
          throw invalidParam('文档状态不在允许范围内', 'docStatus', value);
        }
      }
    }
    if (input.docType !== undefined) {
      for (const value of input.docType) {
        if (!DOC_TYPES.includes(value)) {
          throw invalidParam('文档类型不在 DOC_TYPE 字典范围内', 'docType', value);
        }
      }
    }
    for (const [attribute, value] of [
      ['indexFrom', input.indexFrom],
      ['indexTo', input.indexTo],
    ] as const) {
      if (value !== undefined && Number.isNaN(Date.parse(value))) {
        throw invalidParam('索引时间必须是合法时间字符串', attribute, value);
      }
    }
    for (const [attribute, value] of [
      ['fileSizeFrom', input.fileSizeFrom],
      ['fileSizeTo', input.fileSizeTo],
    ] as const) {
      if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
        throw invalidParam('文件大小范围必须是非负数值', attribute, value);
      }
    }

    const knowledgeBases = new Map(this.store.knowledgeBases.list().map((kb) => [kb.kbCode, kb]));
    const dataSources = new Map(this.store.dataSources.list().map((ds) => [ds.dataSourceCode, ds]));
    const keyword = input.keyword?.trim().toLowerCase();

    return this.store.documents
      .list()
      .filter((doc) => input.kbCode === undefined || doc.kbCode === input.kbCode)
      .filter((doc) => input.dataSourceCode === undefined || doc.dataSourceCode === input.dataSourceCode)
      .filter((doc) => input.docStatus === undefined || input.docStatus.includes(doc.docStatus))
      .filter((doc) => input.docType === undefined || input.docType.includes(doc.docType))
      .filter((doc) => keyword === undefined || keyword.length === 0 || doc.docName.toLowerCase().includes(keyword))
      .filter((doc) => input.fileSizeFrom === undefined || doc.fileSizeKb >= input.fileSizeFrom)
      .filter((doc) => input.fileSizeTo === undefined || doc.fileSizeKb <= input.fileSizeTo)
      .filter((doc) => matchesIndexRange(doc, input.indexFrom, input.indexTo))
      .map((doc) => ({
        kbCode: doc.kbCode,
        row: {
          kbName: knowledgeBases.get(doc.kbCode)?.kbName ?? null,
          dataSourceName:
            doc.dataSourceCode === undefined ? null : dataSources.get(doc.dataSourceCode)?.dataSourceName ?? null,
          docCode: doc.docCode,
          docName: doc.docName,
          docType: doc.docType,
          docStatus: doc.docStatus,
          parseTaskId: doc.parseTaskId ?? null,
          indexDocId: doc.indexDocId ?? null,
          fileSizeKb: doc.fileSizeKb,
          lastIndexTime: doc.lastIndexTime ?? null,
          parseFailureReason: doc.parseFailureReason ?? null,
        },
      }))
      .sort(compareJoinedRows);
  }

  query(input: DocQueryInput = {}): DocQueryResult {
    const { page, pageSize } = normalizePage(input, { reportRef: REP02_ID });
    const joined = this.joinedRows(input);
    const paged = paginate(joined.map((item) => item.row), page, pageSize);
    return {
      ...paged,
      reportRef: REP02_ID,
      behaviorRef: REP02_BEHAVIOR_REF,
      columns: REP02_RESULT_COLUMNS,
      summary: summarize(joined.map((item) => item.row)),
      groups: groupByKb(joined),
    };
  }

  export(input: DocExportInput): DocExportResult {
    const definition = REP02_EXPORT_FORMATS.find((item) => item.format === input.format);
    if (!definition) {
      throw invalidParam('导出格式仅支持 XLSX 与 CSV', 'format', input.format);
    }
    const rows = this.joinedRows(input).map((item) => item.row);
    const headers = REP02_RESULT_COLUMNS.map((column) => REP02_COLUMN_LABELS[column]);
    const cells: ExportCell[][] = rows.map((row) => REP02_RESULT_COLUMNS.map((column) => row[column]));
    const content =
      definition.format === 'CSV' ? buildCsv(headers, cells) : buildXlsx({ name: '知识库文档与索引状态', headers, rows: cells });
    return {
      format: definition.format,
      fileName: `REP-02-知识库文档与索引状态.${definition.extension}`,
      mimeType: definition.mimeType,
      content,
      rowCount: rows.length,
    };
  }
}

function matchesIndexRange(doc: KnowledgeDocumentRecord, from?: string, to?: string): boolean {
  if (from === undefined && to === undefined) return true;
  if (doc.lastIndexTime === undefined) return false;
  const time = Date.parse(doc.lastIndexTime);
  if (from !== undefined && time < Date.parse(from)) return false;
  if (to !== undefined && time > Date.parse(to)) return false;
  return true;
}

/** orderBy：kb.kbName ASC、doc.lastIndexTime DESC（NULLS LAST）、doc.docCode ASC */
function compareJoinedRows(left: JoinedRow, right: JoinedRow): number {
  const byKbName = (left.row.kbName ?? '').localeCompare(right.row.kbName ?? '', 'zh-Hans-CN');
  if (byKbName !== 0) return byKbName;
  const leftTime = left.row.lastIndexTime;
  const rightTime = right.row.lastIndexTime;
  if (leftTime !== rightTime) {
    if (leftTime === null) return 1;
    if (rightTime === null) return -1;
    return Date.parse(rightTime) - Date.parse(leftTime);
  }
  return left.row.docCode.localeCompare(right.row.docCode);
}

function countByStatus(rows: readonly Rep02Row[], status: DocStatus): number {
  return rows.filter((row) => row.docStatus === status).length;
}

function summarize(rows: readonly Rep02Row[]): Rep02Summary {
  return {
    totalDocs: rows.length,
    indexedDocs: countByStatus(rows, '已索引'),
    parsingDocs: countByStatus(rows, '解析中'),
    failedDocs: countByStatus(rows, '解析失败'),
    deletingDocs: countByStatus(rows, '作废中'),
  };
}

function groupByKb(joined: readonly JoinedRow[]): Rep02KbGroupSummary[] {
  const groups = new Map<string, JoinedRow[]>();
  for (const item of joined) {
    const bucket = groups.get(item.kbCode);
    if (bucket) bucket.push(item);
    else groups.set(item.kbCode, [item]);
  }
  return [...groups.entries()].map(([kbCode, items]) => ({
    kbCode,
    kbName: items[0]?.row.kbName ?? null,
    ...summarize(items.map((item) => item.row)),
  }));
}
