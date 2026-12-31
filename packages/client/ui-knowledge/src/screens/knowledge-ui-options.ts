import {
  ACCESS_TYPES,
  DOC_STATUSES,
  DOC_TYPES,
  ENABLED_STATUSES,
  KB_STATUSES,
  LINK_STATUSES,
  OBJECT_STATUSES,
  REP02_EXPORT_FORMATS,
  REP02_PAGE_SIZE_OPTIONS,
  REP02_PAGINATION,
  REP02_SUPPLEMENT_SOURCE_REF,
  REP06_EXPORT_FORMATS,
  REP06_PAGE_SIZE_OPTIONS,
  REP06_PAGINATION,
  REP06_SUPPLEMENT_SOURCE_REF,
  type ClientPaginationContribution,
} from '@ontology-harness/contracts';

/**
 * 知识库域界面候选值与分页口径。
 * 枚举一律引用 contracts 中逐字取自 yaml/m1 的常量，不在界面另造别名；
 * KB_STATUSES / DOC_STATUSES / DOC_TYPES / ACCESS_TYPES / OBJECT_STATUSES / LINK_STATUSES
 * 未纳入 OPTION_SETS，故以 ClientElementContribution.optionValues 直接给定候选值（additive 扩展，不改 D1 契约）。
 */
export const KB_STATUS_VALUES: readonly string[] = KB_STATUSES;
export const DOC_STATUS_VALUES: readonly string[] = DOC_STATUSES;
export const DOC_TYPE_VALUES: readonly string[] = DOC_TYPES;
export const ACCESS_TYPE_VALUES: readonly string[] = ACCESS_TYPES;
export const ENABLED_STATUS_VALUES: readonly string[] = ENABLED_STATUSES;
export const OBJECT_STATUS_VALUES: readonly string[] = OBJECT_STATUSES;
export const LINK_STATUS_VALUES: readonly string[] = LINK_STATUSES;

/** S08 导出格式候选：逐字取自 REP-02 增补口径（需求 §5.2.2） */
export const KNOWLEDGE_EXPORT_FORMATS: readonly string[] = REP02_EXPORT_FORMATS.map((item) => item.format);

/** S08 分页：逐字取自 yaml REP-02 pagination + 需求 §5.2.2 可选每页条数 */
export const KNOWLEDGE_QUERY_PAGINATION: ClientPaginationContribution = {
  enabled: REP02_PAGINATION.enabled,
  defaultPageSize: REP02_PAGINATION.defaultPageSize,
  pageSizeOptions: REP02_PAGE_SIZE_OPTIONS,
  maxPageSize: REP02_PAGINATION.maxPageSize,
};

/**
 * S05/S06/S07 列表分页：MU 布局只画「共N条 | 上一页 | 下一页」，未建模每页条数。
 * 默认 20 / 上限 100 与 Host 读接口 normalizePage 口径一致；可选每页条数沿用需求 §5.2.2
 * 的 20/50/100（与 D1 列表屏同一先例），不冒充 yaml 建模内容。
 */
export const KNOWLEDGE_LIST_PAGINATION: ClientPaginationContribution = {
  enabled: true,
  defaultPageSize: REP02_PAGINATION.defaultPageSize,
  pageSizeOptions: REP02_PAGE_SIZE_OPTIONS,
  maxPageSize: REP02_PAGINATION.maxPageSize,
};

/** S08 增补条件/汇总/导出的溯源编号（yaml REP-02 未建模部分） */
export const KNOWLEDGE_SUPPLEMENT_SOURCE_REF = REP02_SUPPLEMENT_SOURCE_REF;

/** S09 图谱增强开关溯源：FUNC-11 操作步骤 3「启用本体时可结合本体图谱增强检索」+ UI 原型 S09 降级说明 */
export const SEARCH_GRAPH_ENHANCED_SOURCE_REF = '需求规格说明书-V9 FUNC-11 操作步骤 3';

/** S10 导出格式候选：逐字取自 REP-06 增补口径（需求 §5.2.6，XLSX 双工作表 / CSV 仅主表） */
export const GRAPH_EXPORT_FORMATS: readonly string[] = REP06_EXPORT_FORMATS.map((item) => item.format);

/** S10 分页：逐字取自 yaml REP-06 pagination + 需求 §5.2.6 可选每页条数 20/50/100 */
export const GRAPH_QUERY_PAGINATION: ClientPaginationContribution = {
  enabled: REP06_PAGINATION.enabled,
  defaultPageSize: REP06_PAGINATION.defaultPageSize,
  pageSizeOptions: REP06_PAGE_SIZE_OPTIONS,
  maxPageSize: REP06_PAGINATION.maxPageSize,
};

/** S10 增补条件/汇总/导出的溯源编号（yaml REP-06 未建模部分） */
export const GRAPH_SUPPLEMENT_SOURCE_REF = REP06_SUPPLEMENT_SOURCE_REF;