import {
  DomainError,
  ERROR_CODES,
  MODEL_STATUSES,
  REP01_BEHAVIOR_REF,
  REP01_ID,
  REP01_PAGINATION,
  REP01_RESULT_COLUMNS,
  VALIDATION_RESULTS,
  type ModelStatus,
  type Rep01Row,
  type ValidationResult,
} from '@ontology-harness/contracts';
import type { AssetQueryInput } from '../dtos/index.js';
import { activeElements, type OntologyModelRecord } from '../models/ontology-model.js';
import type { OntologyStore } from '../repository/repository.js';

export interface AssetQueryResult {
  reportRef: typeof REP01_ID;
  behaviorRef: typeof REP01_BEHAVIOR_REF;
  columns: typeof REP01_RESULT_COLUMNS;
  rows: Rep01Row[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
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
  const page = input.page ?? 1;
  if (!Number.isInteger(page) || page < 1) {
    throw invalidParam('页码必须是大于等于 1 的整数', 'page', page);
  }
  const pageSize = input.pageSize ?? REP01_PAGINATION.defaultPageSize;
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw invalidParam('每页条数必须是大于等于 1 的整数', 'pageSize', pageSize);
  }
  if (pageSize > REP01_PAGINATION.maxPageSize) {
    throw invalidParam(
      `每页条数不得超过 ${REP01_PAGINATION.maxPageSize}`,
      'pageSize',
      pageSize,
    );
  }
  return { page, pageSize };
}

/** Q-01 / REP-01：先分别预聚合元素数与发布数，再左连接，避免连接放大重复计数（需求 5.4） */
export class OntologyQueryService {
  constructor(private readonly store: OntologyStore) {}

  queryAssetList(input: AssetQueryInput): AssetQueryResult {
    const statuses = normalizeStatuses(input.currentStatus);
    const results = normalizeResults(input.latestValidationResult);
    const { page, pageSize } = normalizePaging(input);
    const createdFrom = isEmpty(input.createdFrom)
      ? undefined
      : timestampOf(input.createdFrom as string, 'createdFrom');
    const createdTo = isEmpty(input.createdTo)
      ? undefined
      : timestampOf(input.createdTo as string, 'createdTo');
    const keyword = isEmpty(input.modelKeyword) ? undefined : (input.modelKeyword as string).trim();
    const businessDomain = isEmpty(input.businessDomain)
      ? undefined
      : (input.businessDomain as string).trim();

    const elementCounts = new Map<string, number>();
    const releaseCounts = new Map<string, number>();
    for (const model of this.store.models.list()) {
      elementCounts.set(model.modelCode, activeElements(model).length);
    }
    for (const release of this.store.releases.list()) {
      releaseCounts.set(release.modelCode, (releaseCounts.get(release.modelCode) ?? 0) + 1);
    }

    const matched = this.store.models.list().filter((model) => this.matches(model, {
      keyword,
      businessDomain,
      statuses,
      results,
      createdFrom,
      createdTo,
    }));

    const sorted = [...matched].sort((left, right) => {
      const byUpdated = right.updatedAt.localeCompare(left.updatedAt);
      return byUpdated !== 0 ? byUpdated : left.modelCode.localeCompare(right.modelCode);
    });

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
    };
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
    },
  ): boolean {
    if (filters.keyword !== undefined && !model.modelName.includes(filters.keyword)) return false;
    if (filters.businessDomain !== undefined && model.businessDomain !== filters.businessDomain) return false;
    if (filters.statuses !== undefined && !filters.statuses.includes(model.currentStatus)) return false;
    if (filters.results !== undefined && !filters.results.includes(model.latestValidationResult)) return false;
    const createdAt = Date.parse(model.createdAt);
    if (filters.createdFrom !== undefined && createdAt < filters.createdFrom) return false;
    if (filters.createdTo !== undefined && createdAt > filters.createdTo) return false;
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