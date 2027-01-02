import {
  CORRECTION_MEMORY_STATUSES,
  CORRECTION_MEMORY_TYPES,
  FRESHNESS_ASSET_TYPES,
  FRESHNESS_STATUSES,
  FRESHNESS_UNLABELED,
  REP_SUPP_S9_PAGINATION,
  REP_SUPP_S9_SOURCE_REF,
  type ClientPaginationContribution,
} from '@ontology-harness/contracts';

export const GOVERNANCE_UI_SOURCE_REF = REP_SUPP_S9_SOURCE_REF;

export const GOVERNANCE_PAGINATION: ClientPaginationContribution = {
  enabled: true,
  defaultPageSize: REP_SUPP_S9_PAGINATION.defaultPageSize,
  pageSizeOptions: [10, 20, 50, 100],
  maxPageSize: REP_SUPP_S9_PAGINATION.maxPageSize,
};

export const GOVERNANCE_FRESHNESS_ASSET_OPTIONS: readonly string[] = [...FRESHNESS_ASSET_TYPES];
export const GOVERNANCE_FRESHNESS_STATUS_OPTIONS: readonly string[] = [
  ...FRESHNESS_STATUSES,
  FRESHNESS_UNLABELED,
];
export const GOVERNANCE_CORRECTION_TYPE_OPTIONS: readonly string[] = [...CORRECTION_MEMORY_TYPES];
export const GOVERNANCE_CORRECTION_STATUS_OPTIONS: readonly string[] = [...CORRECTION_MEMORY_STATUSES];
export const GOVERNANCE_EXPORT_FORMAT_OPTIONS: readonly string[] = ['CSV', 'XLSX'];
