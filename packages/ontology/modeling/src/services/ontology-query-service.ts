import {
  DomainError,
  ERROR_CODES,
  MODEL_STATUSES,
  REP01_BEHAVIOR_REF,
  REP01_ID,
  REP01_RESULT_COLUMNS,
  VALIDATION_RESULTS,
  type ModelStatus,
  type Rep01Row,
  type Rep01Summary,
  type ValidationResult,
} from '@ontology-harness/contracts';
import type { AssetQueryInput } from '../dtos/index.js';
import { activeElements, type OntologyModelRecord } from '../models/ontology-model.js';
import type { OntologyStore } from '../repository/repository.js';
import { normalizePage } from './support.js';

export interface AssetQueryResult {
  reportRef: typeof REP01_ID;
  behaviorRef: typeof REP01_BEHAVIOR_REF;
  columns: typeof REP01_RESULT_COLUMNS;
  rows: Rep01Row[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** OPEN-03 顶部汇总：基于过滤后全量结果集，与分页无关（需求 §5.2.1） */
  summary: Rep01Summary;
}

/** 导出用全量结果（OPEN-04）：同过滤同排序，但不分页 */
export interface AssetExportRows {
  rows: Rep01Row[];
  summary: Rep01Summary;
}

function invalidParam(message: string, attribute: string, value?: unknown): DomainError {
  return new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, message, {
    reportRef: REP01_ID,
    attribute,
    ...(value === undefined ? {} : { value }),
  });
}

function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

function timestampOf(value: string, attribute: string): number {
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) {
    throw invalidParam('时间参数必须是可解析的日期时间字符串', attribute, value);
  }
  return parsed;
}

function normalizeStatuses(values: readonly ModelStatus[] | undefined): ModelStatus[] | undefined {
  if (isEmpty(values)) return undefined;
  for (const value of values ?? []) {
    if (!MODEL_STATUSES.includes(value)) {
      throw invalidParam('当前状态取值不在模型枚举范围内', 'currentStatus', value);
    }
  }
  return [...(values ?? [])];
}

function normalizeResults(
  values: readonly ValidationResult[] | undefined,
): ValidationResult[] | undefined {
  if (isEmpty(values)) return undefined;
  for (const value of values ?? []) {
    if (!VALIDATION_RESULTS.includes(value)) {
      throw invalidParam('最近校验结论取值不在模型枚举范围内', 'latestValidationResult', value);
    }
  }
  return [...(values ?? [])];
}

function normalizePaging(input: AssetQueryInput): { page: number; pageSize: number } {
  return normalizePage(input, { reportRef: REP01_ID });
}

/** OPEN-03 顶部汇总：模型总数 / 已发布模型数 / 最近校验不通过模型数（过滤后全量） */
function summarize(models: readonly OntologyModelRecord[]): Rep01Summary {
  return {
    totalModels: models.length,
    publishedModels: models.filter((model) => model.currentStatus === '已发布').length,
    validationFailedModels: models.filter((model) => model.latestValidationResult === '不通过').length,
  };
}

/** Q-01 / REP-01：先分别预聚合元素数与发布数，再左连接，避免连接放大重复计数（需求 5.4） */
export class OntologyQueryService {
  constructor(private readonly store: OntologyStore) {}

  queryAssetList(input: AssetQueryInput): AssetQueryResult {
    const { page, pageSize } = normalizePaging(input);
    const { sorted, elementCounts, releaseCounts } = this.resolve(input);

    const total = sorted.length;
    const offset = (page - 1) * pageSize;
    const rows = sorted.slice(offset, offset + pageSize).map((model) => this.toRow(model, elementCounts, releaseCounts));

    return {
      reportRef: REP01_ID,
      behaviorRef: REP01_BEHAVIOR_REF,
      columns: REP01_RESULT_COLUMNS,
      rows,
      total,
      page,
      pageSize,
      totalPages: Math.ceil(total / pageSize),
      summary: summarize(sorted),
    };
  }

  /** OPEN-04 导出取过滤后全量结果集，与顶部汇总同口径，不受分页限制 */
  queryExportRows(input: AssetQueryInput): AssetExportRows {
    const { sorted, elementCounts, releaseCounts } = this.resolve(input);
    return {
      rows: sorted.map((model) => this.toRow(model, elementCounts, releaseCounts)),
      summary: summarize(sorted),
    };
  }

  private resolve(input: AssetQueryInput): {
    sorted: OntologyModelRecord[];
    elementCounts: Map<string, number>;
    releaseCounts: Map<string, number>;
  } {
    const statuses = normalizeStatuses(input.currentStatus);
    const results = normalizeResults(input.latestValidationResult);
    const createdFrom = isEmpty(input.createdFrom)
      ? undefined
      : timestampOf(input.createdFrom as string, 'createdFrom');
    const createdTo = isEmpty(input.createdTo)
      ? undefined
      : timestampOf(input.createdTo as string, 'createdTo');
    const releasedFrom = isEmpty(input.releasedFrom)
      ? undefined
      : timestampOf(input.releasedFrom as string, 'releasedFrom');
    const releasedTo = isEmpty(input.releasedTo)
      ? undefined
      : timestampOf(input.releasedTo as string, 'releasedTo');
    const keyword = isEmpty(input.modelKeyword) ? undefined : (input.modelKeyword as string).trim();
    const businessDomain = isEmpty(input.businessDomain)
      ? undefined
      : (input.businessDomain as string).trim();

    const elementCounts = new Map<string, number>();
    const releaseCounts = new Map<string, number>();
    const latestReleaseTimes = new Map<string, number>();
    for (const model of this.store.models.list()) {
      elementCounts.set(model.modelCode, activeElements(model).length);
    }
    for (const release of this.store.releases.list()) {
      releaseCounts.set(release.modelCode, (releaseCounts.get(release.modelCode) ?? 0) + 1);
      const releasedAt = Date.parse(release.releaseTime);
      const known = latestReleaseTimes.get(release.modelCode);
      if (known === undefined || releasedAt > known) {
        latestReleaseTimes.set(release.modelCode, releasedAt);
      }
    }

    const matched = this.store.models.list().filter((model) => this.matches(model, {
      keyword,
      businessDomain,
      statuses,
      results,
      createdFrom,
      createdTo,
      releasedFrom,
      releasedTo,
    }, latestReleaseTimes));

    const sorted = [...matched].sort((left, right) => {
      const byUpdated = right.updatedAt.localeCompare(left.updatedAt);
      return byUpdated !== 0 ? byUpdated : left.modelCode.localeCompare(right.modelCode);
    });

    return { sorted, elementCounts, releaseCounts };
  }

  private matches(
    model: OntologyModelRecord,
    filters: {
      keyword?: string;
      businessDomain?: string;
      statuses?: ModelStatus[];
      results?: ValidationResult[];
      createdFrom?: number;
      createdTo?: number;
      releasedFrom?: number;
      releasedTo?: number;
    },
    latestReleaseTimes: Map<string, number>,
  ): boolean {
    // OPEN-01：关键词同时模糊匹配名称与编码（需求 §5.2.1 SQL 的 OR 口径）
    if (
      filters.keyword !== undefined &&
      !model.modelName.includes(filters.keyword) &&
      !model.modelCode.includes(filters.keyword)
    ) {
      return false;
    }
    if (filters.businessDomain !== undefined && model.businessDomain !== filters.businessDomain) return false;
    if (filters.statuses !== undefined && !filters.statuses.includes(model.currentStatus)) return false;
    if (filters.results !== undefined && !filters.results.includes(model.latestValidationResult)) return false;
    const createdAt = Date.parse(model.createdAt);
    if (filters.createdFrom !== undefined && createdAt < filters.createdFrom) return false;
    if (filters.createdTo !== undefined && createdAt > filters.createdTo) return false;
    // OPEN-02：无发布版本的模型在发布时间条件非空时不命中
    if (filters.releasedFrom !== undefined || filters.releasedTo !== undefined) {
      const releasedAt = latestReleaseTimes.get(model.modelCode);
      if (releasedAt === undefined) return false;
      if (filters.releasedFrom !== undefined && releasedAt < filters.releasedFrom) return false;
      if (filters.releasedTo !== undefined && releasedAt > filters.releasedTo) return false;
    }
    return true;
  }

  private toRow(
    model: OntologyModelRecord,
    elementCounts: Map<string, number>,
    releaseCounts: Map<string, number>,
  ): Rep01Row {
    return {
      modelCode: model.modelCode,
      modelName: model.modelName,
      businessDomain: model.businessDomain,
      currentStatus: model.currentStatus,
      currentVersionNo: model.currentVersionNo ?? null,
      latestValidationResult: model.latestValidationResult,
      elementCount: elementCounts.get(model.modelCode) ?? 0,
      releaseCount: releaseCounts.get(model.modelCode) ?? 0,
      businessOwner: model.businessOwner ?? null,
      updatedAt: model.updatedAt,
    };
  }
}