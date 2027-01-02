import {
  DomainError,
  ERROR_CODES,
  REP_SUPP_S9_PAGINATION,
  type PageCommand,
  type PagedView,
} from '@ontology-harness/contracts';

export function normalizePage(
  input: PageCommand,
  detailsBase: Record<string, unknown>,
): { page: number; pageSize: number } {
  const invalid = (message: string, attribute: string, value: unknown): DomainError =>
    new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, message, {
      ...detailsBase,
      attribute,
      value,
    });
  const page = input.page ?? 1;
  if (!Number.isInteger(page) || page < 1) {
    throw invalid('页码必须是大于等于 1 的整数', 'page', page);
  }
  const pageSize = input.pageSize ?? REP_SUPP_S9_PAGINATION.defaultPageSize;
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw invalid('每页条数必须是大于等于 1 的整数', 'pageSize', pageSize);
  }
  if (pageSize > REP_SUPP_S9_PAGINATION.maxPageSize) {
    throw invalid(`每页条数不得超过 ${REP_SUPP_S9_PAGINATION.maxPageSize}`, 'pageSize', pageSize);
  }
  return { page, pageSize };
}

export function paginate<T>(
  rows: readonly T[],
  page: number,
  pageSize: number,
): PagedView<T> {
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = (page - 1) * pageSize;
  return {
    rows: rows.slice(start, start + pageSize),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}
