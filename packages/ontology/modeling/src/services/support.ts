import {
  DomainError,
  ERROR_CODES,
  REP01_PAGINATION,
  createBaseRecord,
  generateCode,
  normalizeEvolution,
  type BaseRecord,
  type RecordContext,
} from '@ontology-harness/contracts';
import type { ActorContext, ElementInput } from '../dtos/index.js';
import type { OntologyElementDefinition, OntologyModelRecord } from '../models/ontology-model.js';
import type { OntologyReleaseRecord } from '../models/ontology-release.js';
import type { OntologyStore } from '../repository/repository.js';

export function contextOf(actor: ActorContext): RecordContext {
  return actor.now === undefined ? { actorId: actor.actorId } : { actorId: actor.actorId, now: actor.now };
}

export function nowOf(actor: ActorContext): string {
  return actor.now ?? new Date().toISOString();
}

export function requireNonEmpty(value: string | undefined, message: string, attribute: string): string {
  if (value === undefined || value.trim().length === 0) {
    throw new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, message, { attribute });
  }
  return value;
}

export function requireModel(store: OntologyStore, modelCode: string): OntologyModelRecord {
  const model = store.models.list().find((item) => item.modelCode === modelCode);
  if (!model) {
    throw new DomainError(ERROR_CODES.NOT_FOUND, '本体模型不存在或已删除', { modelCode });
  }
  return model;
}

export function requireRelease(store: OntologyStore, releaseCode: string): OntologyReleaseRecord {
  const release = store.releases.list().find((item) => item.releaseCode === releaseCode);
  if (!release) {
    throw new DomainError(ERROR_CODES.NOT_FOUND, '本体发布版本不存在', { releaseCode });
  }
  return release;
}

export function releasesOfModel(store: OntologyStore, modelCode: string): OntologyReleaseRecord[] {
  return store.releases.list().filter((release) => release.modelCode === modelCode);
}

/** 本地生成编码并保证唯一（工单架构约束 3） */
export function uniqueCode(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const candidate = generateCode(prefix);
    if (!used.has(candidate)) return candidate;
  }
  throw new DomainError(ERROR_CODES.DUPLICATE_CODE, '业务编码生成失败，请重试', { prefix });
}

export function modelCodes(store: OntologyStore): string[] {
  return store.models.listAll().map((model) => model.modelCode);
}

export function buildElement(
  ctx: RecordContext,
  modelCode: string,
  input: ElementInput,
  takenCodes: Iterable<string>,
): OntologyElementDefinition {
  const base = createBaseRecord(ctx, 'elem');
  const evolution = normalizeEvolution(input.evolution);
  return {
    ...base,
    definitionCode: input.definitionCode ?? uniqueCode('DEF', takenCodes),
    modelCode,
    elementType: input.elementType,
    elementKey: requireNonEmpty(input.elementKey, '元素标识不能为空', 'elementKey'),
    elementName: requireNonEmpty(input.elementName, '元素名称不能为空', 'elementName'),
    parentDefKey: input.parentDefKey,
    relatedDefKey: input.relatedDefKey,
    definitionContent: requireNonEmpty(input.definitionContent, '定义内容不能为空', 'definitionContent'),
    enabledStatus: input.enabledStatus ?? '启用',
    sortOrder: input.sortOrder,
    ...(evolution === undefined ? {} : { evolution }),
  };
}

export function withBase(ctx: RecordContext, prefix: string): BaseRecord {
  return createBaseRecord(ctx, prefix);
}
/** 分页参数归一化：REP-01 与 UI 读接口共用同一口径与中文提示 */
export function normalizePage(
  input: { page?: number; pageSize?: number },
  detailsBase: Record<string, unknown> = {},
): { page: number; pageSize: number } {
  const invalid = (message: string, attribute: string, value: unknown): DomainError =>
    new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, message, { ...detailsBase, attribute, value });
  const page = input.page ?? 1;
  if (!Number.isInteger(page) || page < 1) {
    throw invalid('页码必须是大于等于 1 的整数', 'page', page);
  }
  const pageSize = input.pageSize ?? REP01_PAGINATION.defaultPageSize;
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw invalid('每页条数必须是大于等于 1 的整数', 'pageSize', pageSize);
  }
  if (pageSize > REP01_PAGINATION.maxPageSize) {
    throw invalid(`每页条数不得超过 ${REP01_PAGINATION.maxPageSize}`, 'pageSize', pageSize);
  }
  return { page, pageSize };
}
