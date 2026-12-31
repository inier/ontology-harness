import {
  DomainError,
  ERROR_CODES,
  EmptyOntologyModelQueryPort,
  LINK_STATUSES,
  OBJECT_STATUSES,
  REP06_BEHAVIOR_REF,
  REP06_EXPORT_COLUMN_LABELS,
  REP06_EXPORT_COLUMNS,
  REP06_EXPORT_FORMATS,
  REP06_EXPORT_SHEETS,
  REP06_ID,
  REP06_LINK_EXPORT_COLUMN_LABELS,
  REP06_LINK_EXPORT_COLUMNS,
  REP06_LINK_SUMMARY_ARROW,
  REP06_LINK_SUMMARY_SEPARATOR,
  REP06_PAGINATION,
  REP06_RESULT_COLUMNS,
  REP06_SUPPLEMENT_LINK_AGG,
  REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
  type LinkStatus,
  type OntologyModelQueryPort,
  type PagedView,
  type Rep06ExportFormat,
  type Rep06LinkRow,
  type Rep06ProvenanceColumn,
  type Rep06ResultColumn,
  type Rep06Row,
  type Rep06Summary,
} from '@ontology-harness/contracts';
import type { GraphExportInput, GraphQueryInput } from '../dtos/index.js';
import type { DocumentChunkRecord } from '../models/document-chunk.js';
import type { KnowledgeBaseRecord } from '../models/knowledge-base.js';
import type { KnowledgeDocumentRecord } from '../models/knowledge-document.js';
import type { OntologyLinkInstanceRecord } from '../models/ontology-link-instance.js';
import type { OntologyObjectInstanceRecord } from '../models/ontology-object-instance.js';
import type { KnowledgeStore } from '../repository/repository.js';
import { linkProvenanceView, objectProvenanceView, provenanceCells } from './abox-provenance.js';
import { buildCsv, type ExportCell } from './export/csv-writer.js';
import { buildXlsxWorkbook } from './export/xlsx-writer.js';
import { normalizePage, paginate } from './support.js';

export interface GraphQueryResult extends PagedView<Rep06Row> {
  reportRef: string;
  behaviorRef: string;
  columns: readonly Rep06ResultColumn[];
  /** 溯源增补列（追加在 yaml 11 基准列之后，基准列序不改） */
  supplementColumns: readonly Rep06ProvenanceColumn[];
  summary: Rep06Summary;
  links: readonly Rep06LinkRow[];
}

export interface GraphExportResult {
  format: Rep06ExportFormat;
  fileName: string;
  mimeType: string;
  content: Uint8Array;
  rowCount: number;
  linkRowCount: number;
}

/** J01~J05 的取数索引：一次建表，主行与链接明细共用，避免两侧口径漂移 */
interface Lookups {
  readonly knowledgeBases: ReadonlyMap<string, KnowledgeBaseRecord>;
  readonly documents: ReadonlyMap<string, KnowledgeDocumentRecord>;
  readonly chunks: ReadonlyMap<string, DocumentChunkRecord>;
  readonly objects: ReadonlyMap<string, OntologyObjectInstanceRecord>;
  readonly linksBySource: ReadonlyMap<string, readonly OntologyLinkInstanceRecord[]>;
}

/** C07/C08 链接侧过滤条件，EXISTS 判定与链接明细共用同一谓词 */
interface LinkFilters {
  readonly linkTypeKey?: string;
  readonly linkStatus?: readonly LinkStatus[];
}

/** 主行 + 该对象作为源对象的全部链接 + 预聚合出的有效链接数 */
interface ObjectRow {
  readonly row: Rep06Row;
  readonly links: readonly OntologyLinkInstanceRecord[];
  readonly validLinkCount: number;
}

interface JoinedGraph {
  readonly objects: readonly ObjectRow[];
  readonly links: readonly Rep06LinkRow[];
}

function invalidParam(message: string, attribute: string, value: unknown): DomainError {
  return new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, message, {
    reportRef: REP06_ID,
    attribute,
    value,
  });
}

/** yaml conditions.skipWhenParameterEmpty：空串按未传处理 */
function optionalText(value: string | undefined): string | undefined {
  return value === undefined || value.length === 0 ? undefined : value;
}

/** LIKE 参数：去首尾空白 + 小写，空白串按未传处理（沿用 REP-02 口径） */
function likeText(value: string | undefined): string | undefined {
  const normalized = value?.trim().toLowerCase();
  return normalized === undefined || normalized.length === 0 ? undefined : normalized;
}

function byText(left: string, right: string): number {
  return left.localeCompare(right, 'zh-Hans-CN');
}

/**
 * Q-06 / REP-06：本体对象实例与链接实例查询、顶部汇总与导出。
 *
 * 主行 obj，LEFT JOIN kb / model / linkAgg / doc / chunk（yaml J01~J05）；
 * 链接侧先按 srcObjectInstanceCode 预聚合再关联主行（需求 §5.4 第 5 条，防一对多重复）。
 * 有效链接数与链接摘要按 V9 §5.2.6 计算列口径（只统计有效链接、按编码去重、目标规范名称聚合），
 * yaml 原 COUNT/MAX 口径保留在 REP06_YAML_LINK_AGG 不改。
 */
export class OntologyGraphQueryService {
  private readonly modelQueryPort: OntologyModelQueryPort;

  constructor(
    private readonly store: KnowledgeStore,
    modelQueryPort: OntologyModelQueryPort = new EmptyOntologyModelQueryPort(),
  ) {
    this.modelQueryPort = modelQueryPort;
  }

  private joined(input: GraphQueryInput): JoinedGraph {
    if (input.objectStatus !== undefined) {
      for (const value of input.objectStatus) {
        if (!OBJECT_STATUSES.includes(value)) {
          throw invalidParam('对象状态不在允许范围内', 'objectStatus', value);
        }
      }
    }
    if (input.linkStatus !== undefined) {
      for (const value of input.linkStatus) {
        if (!LINK_STATUSES.includes(value)) {
          throw invalidParam('链接状态不在允许范围内', 'linkStatus', value);
        }
      }
    }

    const kbCode = optionalText(input.kbCode);
    const modelCode = optionalText(input.modelCode);
    const objectTypeKey = optionalText(input.objectTypeKey);
    const canonicalName = likeText(input.canonicalName);
    const sourceDocKeyword = likeText(input.sourceDocKeyword);
    const keyword = likeText(input.keyword);
    const linkFilters: LinkFilters = {
      linkTypeKey: optionalText(input.linkTypeKey),
      linkStatus: input.linkStatus,
    };
    const lookups = this.lookups();

    const objects = this.store.objectInstances
      .list()
      .filter((object) => kbCode === undefined || object.kbCode === kbCode)
      .filter((object) => modelCode === undefined || object.modelCode === modelCode)
      .filter((object) => objectTypeKey === undefined || object.objectTypeKey === objectTypeKey)
      .filter(
        (object) =>
          canonicalName === undefined || object.canonicalName.toLowerCase().includes(canonicalName),
      )
      .filter(
        (object) => input.objectStatus === undefined || input.objectStatus.includes(object.objectStatus),
      )
      .filter((object) => {
        if (keyword === undefined) return true;
        // V9 增补：关键词覆盖规范名称 OR 属性值摘要（yaml C06 单字段口径保留在 REP06_PARAMETERS）
        return (
          object.canonicalName.toLowerCase().includes(keyword) ||
          (object.attributeValues ?? '').toLowerCase().includes(keyword)
        );
      })
      .filter((object) => {
        if (sourceDocKeyword === undefined) return true;
        const docName =
          object.sourceDocCode === undefined
            ? undefined
            : lookups.documents.get(object.sourceDocCode)?.docName;
        return docName !== undefined && docName.toLowerCase().includes(sourceDocKeyword);
      })
      .filter((object) => {
        const outgoing = lookups.linksBySource.get(object.objectInstanceCode) ?? [];
        // V9 参考 SQL 的 C07/C08 是两个独立 EXISTS 子查询：不要求同一条链接同时满足类型与状态
        const typeKey = linkFilters.linkTypeKey;
        if (
          typeKey !== undefined &&
          !outgoing.some(
            (link) =>
              link.linkTypeKey === typeKey &&
              link.linkStatus === REP06_SUPPLEMENT_LINK_AGG.statusFilter,
          )
        ) {
          return false;
        }
        const statuses = linkFilters.linkStatus;
        return statuses === undefined || outgoing.some((link) => statuses.includes(link.linkStatus));
      })
      .map((object) => this.toObjectRow(object, lookups));

    objects.sort(compareObjectRows);
    return { objects, links: toLinkRows(objects, lookups, linkFilters) };
  }

  private lookups(): Lookups {
    const linksBySource = new Map<string, OntologyLinkInstanceRecord[]>();
    for (const link of this.store.linkInstances.list()) {
      const bucket = linksBySource.get(link.srcObjectInstanceCode);
      if (bucket) bucket.push(link);
      else linksBySource.set(link.srcObjectInstanceCode, [link]);
    }
    return {
      knowledgeBases: new Map(this.store.knowledgeBases.list().map((kb) => [kb.kbCode, kb])),
      documents: new Map(this.store.documents.list().map((doc) => [doc.docCode, doc])),
      chunks: new Map(this.store.chunks.list().map((chunk) => [chunk.chunkCode, chunk])),
      objects: new Map(
        this.store.objectInstances.list().map((object) => [object.objectInstanceCode, object]),
      ),
      linksBySource,
    };
  }

  private toObjectRow(object: OntologyObjectInstanceRecord, lookups: Lookups): ObjectRow {
    const links = lookups.linksBySource.get(object.objectInstanceCode) ?? [];
    // 参考 SQL 的 linkAgg 子查询 INNER JOIN 目标对象：目标缺失的链接不参与计数与摘要
    const valid: { code: string; text: string }[] = [];
    for (const link of links) {
      const target = lookups.objects.get(link.tgtObjectInstanceCode);
      if (link.linkStatus !== REP06_SUPPLEMENT_LINK_AGG.statusFilter || target === undefined) continue;
      valid.push({
        code: link.linkInstanceCode,
        text: `${link.linkTypeKey}${REP06_LINK_SUMMARY_ARROW}${target.canonicalName}`,
      });
    }
    const summaryParts = [...new Set(valid.map((item) => item.text))].sort(byText);
    const sourceDoc =
      object.sourceDocCode === undefined ? undefined : lookups.documents.get(object.sourceDocCode);
    const sourceChunk =
      object.sourceChunkCode === undefined ? undefined : lookups.chunks.get(object.sourceChunkCode);
    const validLinkCount = new Set(valid.map((item) => item.code)).size;
    return {
      links,
      validLinkCount,
      row: {
        kbName: lookups.knowledgeBases.get(object.kbCode)?.kbName ?? null,
        modelName: this.modelQueryPort.findModelName(object.modelCode) ?? null,
        objectTypeKey: object.objectTypeKey,
        objectInstanceCode: object.objectInstanceCode,
        canonicalName: object.canonicalName,
        objectStatus: object.objectStatus,
        attributeValues: object.attributeValues ?? null,
        sourceDocName: sourceDoc?.docName ?? null,
        sourceChunkSeq: sourceChunk?.chunkSeq ?? null,
        validLinkCount,
        linkSummary: summaryParts.length === 0 ? null : summaryParts.join(REP06_LINK_SUMMARY_SEPARATOR),
        ...provenanceCells(objectProvenanceView(object)),
      },
    };
  }

  query(input: GraphQueryInput = {}): GraphQueryResult {
    const { page, pageSize } = normalizePage(input, { reportRef: REP06_ID }, REP06_PAGINATION);
    const joined = this.joined(input);
    const paged = paginate(
      joined.objects.map((item) => item.row),
      page,
      pageSize,
    );
    return {
      ...paged,
      reportRef: REP06_ID,
      behaviorRef: REP06_BEHAVIOR_REF,
      columns: REP06_RESULT_COLUMNS,
      supplementColumns: REP06_SUPPLEMENT_PROVENANCE_COLUMNS,
      summary: summarize(joined.objects),
      links: joined.links,
    };
  }

  export(input: GraphExportInput): GraphExportResult {
    const definition = REP06_EXPORT_FORMATS.find((item) => item.format === input.format);
    if (!definition) {
      throw invalidParam('导出格式仅支持 XLSX 与 CSV', 'format', input.format);
    }
    const joined = this.joined(input);
    const rows = joined.objects.map((item) => item.row);
    // 导出列序＝yaml 11 基准列 + 溯源增补列（REP06_SUPPLEMENT_PROVENANCE 登记）
    const headers = REP06_EXPORT_COLUMNS.map((column) => REP06_EXPORT_COLUMN_LABELS[column]);
    const cells: ExportCell[][] = rows.map((row) => REP06_EXPORT_COLUMNS.map((column) => row[column]));
    // CSV 仅对象主表（REP06_CSV_SCOPE），链接摘要以文本列呈现；XLSX 追加链接实例工作表
    const content =
      definition.format === 'CSV'
        ? buildCsv(headers, cells)
        : buildXlsxWorkbook([
            { name: REP06_EXPORT_SHEETS[0], headers, rows: cells },
            {
              name: REP06_EXPORT_SHEETS[1],
              headers: REP06_LINK_EXPORT_COLUMNS.map((column) => REP06_LINK_EXPORT_COLUMN_LABELS[column]),
              rows: joined.links.map((row) => REP06_LINK_EXPORT_COLUMNS.map((column) => row[column])),
            },
          ]);
    return {
      format: definition.format,
      fileName: `REP-06-本体对象实例与链接实例.${definition.extension}`,
      mimeType: definition.mimeType,
      content,
      rowCount: rows.length,
      linkRowCount: definition.format === 'CSV' ? 0 : joined.links.length,
    };
  }
}

/** 链接明细工作表的行过滤：C07 取该类型的有效链接，C08 按状态取；与主表的两个独立 EXISTS 口径不同 */
function matchesLinkFilters(link: OntologyLinkInstanceRecord, filters: LinkFilters): boolean {
  if (
    filters.linkTypeKey !== undefined &&
    (link.linkTypeKey !== filters.linkTypeKey ||
      link.linkStatus !== REP06_SUPPLEMENT_LINK_AGG.statusFilter)
  ) {
    return false;
  }
  return filters.linkStatus === undefined || filters.linkStatus.includes(link.linkStatus);
}

/** 链接明细随主行顺序输出（XLSX 第二工作表），并沿用 C07/C08 的链接侧过滤口径 */
function toLinkRows(
  objects: readonly ObjectRow[],
  lookups: Lookups,
  filters: LinkFilters,
): Rep06LinkRow[] {
  const rows: Rep06LinkRow[] = [];
  for (const item of objects) {
    const links = item.links
      .filter((link) => matchesLinkFilters(link, filters))
      .sort(
        (left, right) =>
          byText(left.linkTypeKey, right.linkTypeKey) ||
          left.linkInstanceCode.localeCompare(right.linkInstanceCode),
      );
    for (const link of links) {
      const doc = link.sourceDocCode === undefined ? undefined : lookups.documents.get(link.sourceDocCode);
      const chunk = link.sourceChunkCode === undefined ? undefined : lookups.chunks.get(link.sourceChunkCode);
      rows.push({
        linkInstanceCode: link.linkInstanceCode,
        linkTypeKey: link.linkTypeKey,
        srcObjectInstanceCode: link.srcObjectInstanceCode,
        srcCanonicalName: lookups.objects.get(link.srcObjectInstanceCode)?.canonicalName ?? null,
        tgtObjectInstanceCode: link.tgtObjectInstanceCode,
        tgtCanonicalName: lookups.objects.get(link.tgtObjectInstanceCode)?.canonicalName ?? null,
        linkStatus: link.linkStatus,
        sourceDocName: doc?.docName ?? null,
        sourceChunkSeq: chunk?.chunkSeq ?? null,
        ...provenanceCells(linkProvenanceView(link, lookups.objects)),
      });
    }
  }
  return rows;
}

/** yaml orderBy：kb.kbName ASC、obj.objectTypeKey ASC、obj.canonicalName ASC；编码兜底保证分页稳定 */
function compareObjectRows(left: ObjectRow, right: ObjectRow): number {
  return (
    byText(left.row.kbName ?? '', right.row.kbName ?? '') ||
    byText(left.row.objectTypeKey, right.row.objectTypeKey) ||
    byText(left.row.canonicalName, right.row.canonicalName) ||
    left.row.objectInstanceCode.localeCompare(right.row.objectInstanceCode)
  );
}

/**
 * 顶部汇总基于过滤后全量结果集，与分页无关。
 * 每条链接只有一个源对象，故按主行累加去重后的有效链接数即为全量去重计数。
 */
function summarize(objects: readonly ObjectRow[]): Rep06Summary {
  return {
    objectInstanceCount: objects.length,
    validLinkInstanceCount: objects.reduce((total, item) => total + item.validLinkCount, 0),
  };
}
