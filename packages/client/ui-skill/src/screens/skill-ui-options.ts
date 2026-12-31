import {
  ENABLED_STATUSES,
  INVOCATION_POLICIES,
  REP03_EXPORT_FORMATS,
  REP03_PAGE_SIZE_OPTIONS,
  REP03_PAGINATION,
  REP03_SUPPLEMENT_SOURCE_REF,
  SKILL_SOURCE_TYPES,
  SKILL_STATUSES,
  type ClientPaginationContribution,
} from '@ontology-harness/contracts';

/**
 * 技能管理域界面候选值与分页口径。
 * 枚举一律引用 contracts 中逐字取自 yaml/m1 的常量，不在界面另造别名；
 * SKILL_STATUSES / INVOCATION_POLICIES / SKILL_SOURCE_TYPES 未纳入 OPTION_SETS，
 * 故以 ClientElementContribution.optionValues 直接给定候选值（additive 扩展，不改 D3 契约）。
 */
export const SKILL_STATUS_VALUES: readonly string[] = SKILL_STATUSES;
export const INVOCATION_POLICY_VALUES: readonly string[] = INVOCATION_POLICIES;
export const SKILL_SOURCE_TYPE_VALUES: readonly string[] = SKILL_SOURCE_TYPES;
export const ENABLED_STATUS_VALUES: readonly string[] = ENABLED_STATUSES;

/** S13「是否被有效绑定」候选：需求 §5.2.3 输入条件为「是/否」，映射 REP-03 增补 C05 布尔参数 */
export const HAS_VALID_BINDING_VALUES: readonly string[] = ['是', '否'];

/** S13 导出格式候选：逐字取自 REP-03 增补口径（需求 §5.2.3） */
export const SKILL_EXPORT_FORMATS: readonly string[] = REP03_EXPORT_FORMATS.map((item) => item.format);

/** S13 分页：逐字取自 yaml REP-03 pagination + 需求 §5.2.3 可选每页条数 */
export const SKILL_QUERY_PAGINATION: ClientPaginationContribution = {
  enabled: REP03_PAGINATION.enabled,
  defaultPageSize: REP03_PAGINATION.defaultPageSize,
  pageSizeOptions: REP03_PAGE_SIZE_OPTIONS,
  maxPageSize: REP03_PAGINATION.maxPageSize,
};

/**
 * S11/S12 列表分页：MU 布局只画「共N条 | 上一页 | 下一页」，未建模每页条数。
 * 默认 20 / 上限 100 与 Host 读接口 normalizePage 口径一致；可选每页条数沿用需求 §5.2.3
 * 的 20/50/100（与 D1/D2 列表屏同一先例），不冒充 yaml 建模内容。
 */
export const SKILL_LIST_PAGINATION: ClientPaginationContribution = {
  enabled: true,
  defaultPageSize: REP03_PAGINATION.defaultPageSize,
  pageSizeOptions: REP03_PAGE_SIZE_OPTIONS,
  maxPageSize: REP03_PAGINATION.maxPageSize,
};

/** S13 增补条件/汇总/列/导出的溯源编号（yaml REP-03 未建模部分） */
export const SKILL_SUPPLEMENT_SOURCE_REF = REP03_SUPPLEMENT_SOURCE_REF;

/**
 * 下架/删除确认增补来源（S-06 同一先例）：V9 FUNC-16 操作步骤 3「确认下架」、
 * FUNC-30 操作步骤 2「确认删除」要求二次确认，yaml/mu 与 UI 原型未建模确认交互，
 * 按需求-MU 口径差登记增补，只加只读输出元素，不新增行动点。
 */
export const SKILL_CONFIRM_SOURCE_REF =
  '需求规格说明书-V9 FUNC-16 操作步骤3 / FUNC-30 操作步骤2（确认下架/确认删除，L1030/L1042）';