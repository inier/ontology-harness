import {
  PLUGIN_BUNDLE_ENABLE_STATUSES,
  PLUGIN_COMPAT_STATUSES,
  PLUGIN_ENABLED_STATUSES,
  PLUGIN_INSTALL_STATUSES,
  REP05_EXPORT_FORMATS,
  REP05_EXPORT_SOURCE_REF,
  REP05_PAGE_SIZE_OPTIONS,
  REP05_PAGINATION,
  REP05_SUPPLEMENT_SOURCE_REF,
  type ClientPaginationContribution,
} from '@ontology-harness/contracts';

/** 插件扩展域界面候选值：枚举一律引用 contracts 中逐字取自 yaml/m1 的常量 */
export const PLUGIN_INSTALL_STATUS_VALUES: readonly string[] = PLUGIN_INSTALL_STATUSES;
export const PLUGIN_BUNDLE_ENABLE_STATUS_VALUES: readonly string[] = PLUGIN_BUNDLE_ENABLE_STATUSES;
export const PLUGIN_COMPAT_STATUS_VALUES: readonly string[] = PLUGIN_COMPAT_STATUSES;
export const PLUGIN_ENABLED_STATUS_VALUES: readonly string[] = PLUGIN_ENABLED_STATUSES;

/** S19 导出格式候选：逐字取自 REP-05 口径（XLSX / CSV） */
export const PLUGIN_EXPORT_FORMATS: readonly string[] = REP05_EXPORT_FORMATS.map((item) => item.format);

/** S19 分页：逐字取自 yaml REP-05 pagination + 需求 §5.2.5 可选每页 20/50/100 */
export const PLUGIN_QUERY_PAGINATION: ClientPaginationContribution = {
  enabled: REP05_PAGINATION.enabled,
  defaultPageSize: REP05_PAGINATION.defaultPageSize,
  pageSizeOptions: REP05_PAGE_SIZE_OPTIONS,
  maxPageSize: REP05_PAGINATION.maxPageSize,
};

/** S18 列表分页：MU 布局只画「共N条 | 上一页 | 下一页」，默认 20 / 上限 100 与 Host 口径一致 */
export const PLUGIN_LIST_PAGINATION: ClientPaginationContribution = {
  enabled: true,
  defaultPageSize: REP05_PAGINATION.defaultPageSize,
  pageSizeOptions: REP05_PAGE_SIZE_OPTIONS,
  maxPageSize: REP05_PAGINATION.maxPageSize,
};

/** S19 增补条件/汇总/列/导出溯源（yaml REP-05 未建模部分） */
export const PLUGIN_SUPPLEMENT_SOURCE_REF = REP05_SUPPLEMENT_SOURCE_REF;
export const PLUGIN_EXPORT_SOURCE_REF = REP05_EXPORT_SOURCE_REF;

/** S18 只读兼容与配置弹窗布局溯源（yaml/mu-ui-model.yaml 布局块，元素表未建模详情展示元素） */
export const PLUGIN_COMPAT_DETAIL_SOURCE_REF = 'yaml/mu-ui-model.yaml S18 布局 L1562~L1566';
