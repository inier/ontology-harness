import type { ClientActionContribution, ClientScreenContribution } from './dsh-contracts.js';

/**
 * Client 界面契约：屏幕元素、布局、表格列、弹窗、分页、汇总。
 * 元素与操作点逐字取自 yaml/mu-ui-model.yaml；布局与控件映射规则取自
 * 本体驱动Harness-UI原型-V9.md §2（布局规则）与 §2.5（强制控件映射）。
 */

/** MU screenType 取值 */
export const SCREEN_TYPES = ['LIST_MAINTENANCE', 'MASTER_DETAIL_FORM', 'QUERY_LIST'] as const;
export type ScreenType = (typeof SCREEN_TYPES)[number];

/** MU elements[].type 取值 + 强制控件映射补齐的标量控件 */
export const CONTROL_TYPES = [
  'BUTTON',
  'TEXTBOX',
  'TEXTAREA',
  'COMBO',
  'DATEPICKER',
  'POPUP_SELECT',
  'CHECKBOX',
  'NUMBER',
  'GRID',
] as const;
export type ControlType = (typeof CONTROL_TYPES)[number];

/** MU elements[].io 取值：I 输入、O 输出、I_O 输入输出 */
export const ELEMENT_IOS = ['I', 'O', 'I_O'] as const;
export type ElementIo = (typeof ELEMENT_IOS)[number];

/** COMBO 选项来源：只能引用 contracts 中逐字取自 yaml/m1 的枚举 */
export const OPTION_SETS = [
  'MODEL_STATUSES',
  'VALIDATION_RESULTS',
  'ELEMENT_TYPES',
  'ENABLED_STATUSES',
  'RELEASE_STATUSES',
] as const;
export type OptionSetRef = (typeof OPTION_SETS)[number];

/** UI 原型 §2.5 强制控件映射：语义类别 → 控件类型 */
export const CONTROL_MAPPING_RULES = [
  { semantic: '日期/时间', controlType: 'DATEPICKER' },
  { semantic: '枚举/字典', controlType: 'COMBO' },
  { semantic: '对象引用', controlType: 'POPUP_SELECT' },
  { semantic: '长文本', controlType: 'TEXTAREA' },
  { semantic: '布尔', controlType: 'CHECKBOX' },
  { semantic: '其他标量', controlType: 'TEXTBOX' },
  { semantic: '数值', controlType: 'NUMBER' },
] as const;

/** UI 原型 §2 布局规则：每种 screenType 的区域构成与每行控件数 */
export const SCREEN_LAYOUT_RULES: Readonly<
  Record<ScreenType, { regions: readonly string[]; controlsPerRow: number; editViaDialog: boolean }>
> = {
  LIST_MAINTENANCE: { regions: ['toolbar', 'grid', 'pagination'], controlsPerRow: 2, editViaDialog: true },
  MASTER_DETAIL_FORM: { regions: ['master', 'detailGrid', 'actions'], controlsPerRow: 3, editViaDialog: false },
  QUERY_LIST: { regions: ['conditions', 'grid', 'pagination'], controlsPerRow: 3, editViaDialog: false },
};

export interface ClientElementContribution {
  readonly id: string;
  readonly type: ControlType;
  readonly label: string;
  readonly io?: ElementIo;
  readonly required?: boolean;
  /** 绑定的视图字段名；BUTTON/GRID 无绑定 */
  readonly dataBinding?: string;
  readonly optionsRef?: OptionSetRef;
  /**
   * 直接给定候选值：用于 D2 知识库枚举与 DOC_TYPE 字典等未纳入 OPTION_SETS 的取值集合。
   * 与 optionsRef 二选一；渲染优先级 state.options > optionValues > optionsRef。
   */
  readonly optionValues?: readonly string[];
  /** 非 yaml 建模、按需求文档增补的元素溯源编号 */
  readonly supplementRef?: string;
}

export interface ClientGridColumn {
  readonly field: string;
  readonly label: string;
  /** 该列非 yaml 建模内容时的增补来源标识（与 ClientElementContribution.supplementRef 同范式） */
  readonly supplementRef?: string;
  readonly controlType?: ControlType;
  readonly optionsRef?: OptionSetRef;
  readonly optionValues?: readonly string[];
  readonly editable?: boolean;
  readonly required?: boolean;
}

export interface ClientGridContribution {
  readonly elementId: string;
  readonly columns: readonly ClientGridColumn[];
  /** 行内操作列引用的 actionId（顺序即渲染顺序） */
  readonly rowActionIds: readonly string[];
  readonly inlineEditable: boolean;
  readonly addRowActionId?: string;
  readonly deleteRowLabel?: string;
}

export interface ClientDialogContribution {
  readonly dialogId: string;
  readonly title: string;
  readonly elementIds: readonly string[];
  readonly controlsPerRow: number;
  readonly openedByActionId: string;
  readonly submitActionId: string;
  readonly cancelElementId?: string;
}

export interface ClientPaginationContribution {
  readonly enabled: boolean;
  readonly defaultPageSize: number;
  readonly pageSizeOptions: readonly number[];
  readonly maxPageSize: number;
}

export interface ClientSummaryMetric {
  readonly id: string;
  readonly label: string;
  readonly sourceRef: string;
}

export interface ClientSummaryContribution {
  readonly metrics: readonly ClientSummaryMetric[];
  /** 汇总口径：过滤后全量结果集，不受分页影响 */
  readonly scope: 'FILTERED_ALL';
}

/** 完整可渲染屏幕规格：MU 元数据 + 布局 + 元素 + 表格 + 弹窗 */
export interface ClientScreenSpec extends ClientScreenContribution {
  readonly screenType: ScreenType;
  /** MU layout 块标量逐字副本 */
  readonly layout: string;
  readonly layoutSourceRef: string;
  readonly elements: readonly ClientElementContribution[];
  readonly grids: readonly ClientGridContribution[];
  readonly dialogs: readonly ClientDialogContribution[];
  readonly pagination?: ClientPaginationContribution;
  readonly summary?: ClientSummaryContribution;
}

/**
 * 屏幕增补契约（SUPP-D1-EVO 范式）：yaml/mu 未建模的能力以增补区挂在既有宿主屏幕之后，
 * 宿主屏幕的 layout 字节副本、元素清单、表格列与行动点一律不改，
 * 增补区不占用宿主 data-region，渲染为独立的 data-supplement-for 区块。
 */
export interface ClientScreenSupplement {
  readonly supplementId: string;
  /** 宿主屏幕 screenId（必须是既有 yaml 屏幕） */
  readonly hostScreenId: string;
  /** 增补溯源编号（SUPP-*） */
  readonly supplementRef: string;
  readonly title: string;
  readonly elements: readonly ClientElementContribution[];
  readonly grids: readonly ClientGridContribution[];
  readonly dialogs: readonly ClientDialogContribution[];
  readonly actions: readonly ClientActionContribution[];
}
