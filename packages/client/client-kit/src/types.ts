import type { HashHost } from './routing.js';
import type { ClientMenuContribution, ClientScreenSpec } from '@ontology-harness/contracts';

/**
 * 本包不硬依赖 React 与 DSH 运行时：React 由浏览器入口以 `require('react')` 注入，
 * 官方 primitives 由 `require('@deepseek-ai/dsh-client-ui-primitives')` 注入，
 * 因此 Node 单测可用假 h / 假组件表驱动同一套渲染逻辑。
 */
export type VNode = unknown;

export type CreateElement = (
  type: unknown,
  props: Record<string, unknown> | null,
  ...children: readonly unknown[]
) => VNode;

/** React 命名空间中本包实际用到的部分（浏览器入口把真实 React 断言成此形状）。 */
export interface ReactLike {
  createElement: CreateElement;
  useState<S>(initial: S | (() => S)): [S, (next: S | ((prev: S) => S)) => void];
  useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  useSyncExternalStore<T>(
    subscribe: (onStoreChange: () => void) => () => void,
    getSnapshot: () => T,
    getServerSnapshot: () => T,
  ): T;
}

/** 官方 primitives 中本包实际使用的组件表；键名与上游导出名逐字一致。 */
export interface ComponentKit {
  readonly Button: unknown;
  readonly Input: unknown;
  readonly Checkbox: unknown;
  readonly Modal: unknown;
  readonly FailureNotice: unknown;
  readonly StateDot: unknown;
  readonly Pill: unknown;
  /** 官方页面级页签；缺省时渲染器回落为自有次级导航 */
  readonly SegmentedTabs?: unknown;
  /** 官方只读状态徽章；缺省时渲染纯文本 */
  readonly Tag?: unknown;
}

/** 行动点结果：与既有控制器 UiActionResult 结构一致，避免跨包反向依赖。 */
export interface PanelActionResult<T = unknown> {
  readonly actionId: string;
  readonly ok: boolean;
  readonly message: string;
  readonly code?: string;
  readonly data?: T;
}

export interface PanelDialogView {
  readonly title: string;
  readonly elementIds: readonly string[];
  readonly values: Readonly<Record<string, string>>;
  readonly submitActionId: string;
  readonly cancelElementId?: string;
}

export interface PanelSummaryMetric {
  readonly label: string;
  readonly value: string;
}

/** 面板级跨屏上下文：只承载 contextKeys 白名单内的键，值一律字符串（可经 hash 往返）。 */
export type PanelContext = Readonly<Record<string, string>>;

/** 未选定上下文的引导态：与「取数成功但零行」的纯空态区分，四态枚举不变。 */
export interface ScreenGuidance {
  readonly code: string;
  readonly message: string;
}

/**
 * 面板层行动点参数弹窗的输入项。binding 逐字等于控制器 requireText 的键；
 * label 取自 yaml 既有元素标签原文，sourceRef 指向规格说明书 FUNC 编号。
 */
export interface PanelActionDialogField {
  readonly binding: string;
  readonly label: string;
  readonly kind: 'text' | 'textarea' | 'upload';
  readonly required: boolean;
  readonly accept?: string;
  readonly sourceRef: string;
}

/**
 * 面板层参数弹窗：为既有行动点补必填入参的输入路径，声明在面板层而非屏幕规格，
 * 因此不新增 MU 元素、不进 ClientScreenSpec.dialogs、不改 yaml/原型逐字副本。
 */
export interface PanelActionDialog {
  readonly screenId: string;
  readonly actionId: string;
  readonly title: string;
  readonly fields: readonly PanelActionDialogField[];
  readonly submitLabel: string;
  readonly cancelLabel: string;
}

/** 行动点必填入参的输入路径声明，逐字来源于控制器 requireText/requireSelection。 */
export interface ActionInputRequirement {
  readonly binding: string;
  readonly kind: 'field' | 'selection' | 'context' | 'upload';
  readonly message: string;
}

/** 规格驱动渲染所需的归一化视图：控制器状态 → 渲染层，不含任何传输细节。 */
export interface ScreenView {
  readonly rows: readonly Readonly<Record<string, unknown>>[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages?: number;
  /** 当前主体已授予权限，供按钮按 permissionRef 计算可用性 */
  readonly permissions: readonly string[];
  readonly selectedKey?: string;
  readonly form: Readonly<Record<string, string>>;
  readonly dialog?: PanelDialogView;
  readonly guidance?: ScreenGuidance;
  readonly message?: string;
  readonly summary?: readonly PanelSummaryMetric[];
  /** 元素 id → 候选项，优先于规格里的 optionValues / optionsRef */
  readonly options?: Readonly<Record<string, readonly string[]>>;
}

/** 一个二级屏幕的适配器：把既有控制器包成渲染层认识的形状。 */
export interface ScreenAdapter {
  readonly screenId: string;
  view(): ScreenView;
  /** 本屏成为当前屏时按面板上下文取数；未声明的屏沿用 refresh() 语义 */
  activate?(context: PanelContext): Promise<void> | void;
  refresh(): Promise<void>;
  setPage(page: number, pageSize: number): Promise<void>;
  select(key: string): void;
  setField(field: string, value: string): void;
  setDialogValue(field: string, value: string): void;
  closeDialog(): void;
  invoke(actionId: string, form?: Readonly<Record<string, string>>): Promise<PanelActionResult>;
  /** 仅表格内编辑的从表需要；规格声明 inlineEditable 时由 validatePanelSpec 强制要求 */
  setCell?(rowIndex: number, field: string, value: string): void;
  addRow?(): void;
  deleteRow?(rowIndex: number): void;
}

/** 一个一级导航入口的完整贡献规格。D3~D5 追加入口只需再提供一份 spec。 */
export interface PanelSpec {
  /** 同时作为 sidebar.panellist 的 id 与 main 卡位的 key */
  readonly panelId: string;
  readonly order: number;
  readonly namespace: string;
  readonly localeNamespace: string;
  readonly dictionaries: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly labelKey: string;
  /** 呈现层门禁端点 `<ns>/<method>`；Host 仍逐调用鉴权 */
  readonly accessEndpoint: string;
  /** 插件自有 hash 约定前缀，如 `/ontology`（官方无 UI URL 路由） */
  readonly hashPrefix: string;
  readonly menu: ClientMenuContribution;
  readonly screens: readonly ClientScreenSpec[];
  readonly adapters: readonly ScreenAdapter[];
  /** 元素 → 操作点接线，由各域既有 action-bindings 提供，渲染层不复制业务映射 */
  readonly actionIdOfElement: (screenId: string, elementId: string) => string | undefined;
  readonly isLocalElement: (screenId: string, elementId: string) => boolean;
  /** 允许经 hash 携带/恢复的上下文键白名单，拒绝任意 query 注入 */
  readonly contextKeys?: readonly string[];
  /** 本屏选中态 → 面板上下文；返回 undefined 表示本屏不贡献上下文（保留既有值） */
  readonly contextOf?: (screenId: string, view: ScreenView) => PanelContext | undefined;
  /** 面板层参数弹窗：只覆盖既有行动点，不新增行动点 */
  readonly actionDialogs?: readonly PanelActionDialog[];
  /** 全部行动点的必填入参映射，装载期校验每条都有真实输入路径 */
  readonly actionInputs: (screenId: string, actionId: string) => readonly ActionInputRequirement[];
  /** 导航行图标组件，收 {size, wide} */
  readonly icon: unknown;
}

/** 官方 seam 形状统一由 contracts 拥有，本包只转发，避免两份定义漂移。 */
export type {
  ClientContextLike,
  EffectBody,
  EffectCleanup,
  InjectHandle,
  LayoutLike,
  LocaleLike,
  RemoteAccessLike,
  SlotsLike,
} from '@ontology-harness/contracts';

/** 渲染层注入项：React、官方组件表与生成物 Remote contribution。 */
export interface PanelDeps {
  readonly react: ReactLike;
  readonly kit: ComponentKit;
  /** 已由调用方预先挂载时省略；缺省由 mountPanel 负责挂载与撤收 */
  readonly contribution?: unknown;
  /** 可注入的 hash 宿主；缺省用真实浏览器 window */
  readonly hashHost?: HashHost;
}