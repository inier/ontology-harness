import {
  DomainError,
  ERROR_CODES,
  REP02_PAGINATION,
  generateCode,
  type RecordContext,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { KnowledgeBaseRecord } from '../models/knowledge-base.js';
import type { KnowledgeDataSourceRecord } from '../models/knowledge-data-source.js';
import type { KnowledgeDocumentRecord } from '../models/knowledge-document.js';
import type { DocumentChunkRecord } from '../models/document-chunk.js';
import type { ParseTaskRecord } from '../models/parse-task.js';
import type { OntologyObjectInstanceRecord } from '../models/ontology-object-instance.js';
import type { OntologyLinkInstanceRecord } from '../models/ontology-link-instance.js';
import type { ExtractionTaskRecord } from '../models/extraction-task.js';
import type { VoidTaskRecord } from '../models/void-task.js';
import type { KnowledgeStore } from '../repository/repository.js';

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

export function requireKb(store: KnowledgeStore, kbCode: string): KnowledgeBaseRecord {
  const kb = store.knowledgeBases.list().find((item) => item.kbCode === kbCode);
  if (!kb) {
    throw new DomainError(ERROR_CODES.NOT_FOUND, '知识库不存在或已删除', { kbCode });
  }
  return kb;
}

export function requireDataSource(
  store: KnowledgeStore,
  dataSourceCode: string,
): KnowledgeDataSourceRecord {
  const dataSource = store.dataSources.list().find((item) => item.dataSourceCode === dataSourceCode);
  if (!dataSource) {
    throw new DomainError(ERROR_CODES.NOT_FOUND, '知识数据源不存在或已删除', { dataSourceCode });
  }
  return dataSource;
}

export function requireDocument(store: KnowledgeStore, docCode: string): KnowledgeDocumentRecord {
  const document = store.documents.list().find((item) => item.docCode === docCode);
  if (!document) {
    throw new DomainError(ERROR_CODES.NOT_FOUND, '知识文档不存在或已删除', { docCode });
  }
  return document;
}

export function requireParseTask(store: KnowledgeStore, parseTaskId: string): ParseTaskRecord {
  const task = store.parseTasks.list().find((item) => item.parseTaskId === parseTaskId);
  if (!task) {
    throw new DomainError(ERROR_CODES.NOT_FOUND, '解析任务不存在或已删除', { parseTaskId });
  }
  return task;
}

export function requireExtractionTask(
  store: KnowledgeStore,
  extractionTaskId: string,
): ExtractionTaskRecord {
  const task = store.extractionTasks.list().find((item) => item.extractionTaskId === extractionTaskId);
  if (!task) {
    throw new DomainError(ERROR_CODES.NOT_FOUND, '本体抽取任务不存在或已删除', { extractionTaskId });
  }
  return task;
}

export function requireVoidTask(store: KnowledgeStore, voidTaskId: string): VoidTaskRecord {
  const task = store.voidTasks.list().find((item) => item.voidTaskId === voidTaskId);
  if (!task) {
    throw new DomainError(ERROR_CODES.NOT_FOUND, '作废清理任务不存在或已删除', { voidTaskId });
  }
  return task;
}

export function requireObjectInstance(
  store: KnowledgeStore,
  objectInstanceCode: string,
): OntologyObjectInstanceRecord {
  const instance = store.objectInstances
    .list()
    .find((item) => item.objectInstanceCode === objectInstanceCode);
  if (!instance) {
    throw new DomainError(ERROR_CODES.NOT_FOUND, '本体对象实例不存在或已删除', { objectInstanceCode });
  }
  return instance;
}

export function objectInstancesOfKb(
  store: KnowledgeStore,
  kbCode: string,
): OntologyObjectInstanceRecord[] {
  return store.objectInstances.list().filter((item) => item.kbCode === kbCode);
}

export function linkInstancesOfKb(
  store: KnowledgeStore,
  kbCode: string,
): OntologyLinkInstanceRecord[] {
  return store.linkInstances.list().filter((item) => item.kbCode === kbCode);
}

export function objectInstancesOfDoc(
  store: KnowledgeStore,
  docCode: string,
): OntologyObjectInstanceRecord[] {
  return store.objectInstances.list().filter((item) => item.sourceDocCode === docCode);
}

export function linkInstancesOfDoc(
  store: KnowledgeStore,
  docCode: string,
): OntologyLinkInstanceRecord[] {
  return store.linkInstances.list().filter((item) => item.sourceDocCode === docCode);
}

export function documentsOfKb(store: KnowledgeStore, kbCode: string): KnowledgeDocumentRecord[] {
  return store.documents.list().filter((item) => item.kbCode === kbCode);
}

export function dataSourcesOfKb(store: KnowledgeStore, kbCode: string): KnowledgeDataSourceRecord[] {
  return store.dataSources.list().filter((item) => item.kbCode === kbCode);
}

export function chunksOfDoc(store: KnowledgeStore, docCode: string): DocumentChunkRecord[] {
  return store.chunks
    .list()
    .filter((item) => item.docCode === docCode)
    .sort((left, right) => left.chunkSeq - right.chunkSeq);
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

/** 分页参数归一化：REP-02 / REP-06 与 UI 读接口共用同一口径与中文提示 */
export function normalizePage(
  input: { page?: number; pageSize?: number },
  detailsBase: Record<string, unknown> = {},
  pagination: { defaultPageSize: number; maxPageSize: number } = REP02_PAGINATION,
): { page: number; pageSize: number } {
  const invalid = (message: string, attribute: string, value: unknown): DomainError =>
    new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, message, { ...detailsBase, attribute, value });
  const page = input.page ?? 1;
  if (!Number.isInteger(page) || page < 1) {
    throw invalid('页码必须是大于等于 1 的整数', 'page', page);
  }
  const pageSize = input.pageSize ?? pagination.defaultPageSize;
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw invalid('每页条数必须是大于等于 1 的整数', 'pageSize', pageSize);
  }
  if (pageSize > pagination.maxPageSize) {
    throw invalid(`每页条数不得超过 ${pagination.maxPageSize}`, 'pageSize', pageSize);
  }
  return { page, pageSize };
}

export function paginate<T>(rows: readonly T[], page: number, pageSize: number) {
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = (page - 1) * pageSize;
  return { rows: rows.slice(start, start + pageSize), total, page, pageSize, totalPages };
}
