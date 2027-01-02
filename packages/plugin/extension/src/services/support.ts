import {
  DomainError,
  ERROR_CODES,
  REP05_PAGINATION,
  generateCode,
  type RecordContext,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';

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

/** 本地生成编码并保证唯一（工单架构约束 3） */
export function uniqueCode(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const candidate = generateCode(prefix);
    if (!used.has(candidate)) return candidate;
  }
  throw new DomainError(ERROR_CODES.DUPLICATE_CODE, '业务编码生成失败，请重试', { prefix });
}

/** 分页参数归一化：REP-05 与 UI 读接口共用同一口径与中文提示 */
export function normalizePage(
  input: { page?: number; pageSize?: number },
  detailsBase: Record<string, unknown> = {},
  pagination: { defaultPageSize: number; maxPageSize: number } = REP05_PAGINATION,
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

/** 可空文本排序：null 恒排最后（与 SQL ASC 默认 NULL 位置区分，REP-05 无悬空外键故主路径不触发） */
export function compareNullableText(left: string | null, right: string | null): number {
  if (left === right) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left.localeCompare(right, 'zh-Hans-CN');
}
