import type { HashHost } from './routing.js';
import type {
  ClientMenuContribution,
  ClientRemoteLike,
  ClientScreenSpec,
} from '@ontology-harness/contracts';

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
  readonly message?: string;
  readonly summary?: readonly PanelSummaryMetric[];
  /** 元素 id → 候选项，优先于规格里的 optionValues / optionsRef */
  readonly options?: Readonly<Record<string, readonly string[]>>;
}

/** 一个二级屏幕的适配器：把既有控制器包成渲染层认识的形状。 */
export interface ScreenAdapter {
  readonly screenId: string;
  view(): ScreenView;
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
  /** 导航行图标组件，收 {size, wide} */
  readonly icon: unknown;
}

export type EffectCleanup = () => unknown;
export type EffectBody = EffectCleanup | Iterator<EffectCleanup | Promise<EffectCleanup>> | void;

export interface SlotsLike {
  inject(key: string, register: () => EffectCleanup | Promise<EffectCleanup>): EffectCleanup;
  register(options: Readonly<Record<string, unknown>>, component: unknown): EffectCleanup;
}

export interface LocaleLike {
  register(
    namespace: string,
    dictionaries: Readonly<Record<string, Readonly<Record<string, string>>>>,
  ): EffectCleanup;
  bind(namespace: string): (key: string, params?: Readonly<Record<string, unknown>>) => string;
}

export interface LayoutLike {
  /** null 表示回到会话页（上游 ui-layout service.selectPanel 口径） */
  selectPanel(panelId: string | null): void;
}

export interface RemoteAccessLike {
  whenAccess(endpoint: string, body: () => Iterator<EffectCleanup | Promise<EffectCleanup>>): EffectCleanup;
}

export interface InjectHandle extends Promise<void> {
  dispose(): Promise<void>;
}

/** 浏览器 Client 插件 ctx 的本地最小契约，形状对齐上游官方 seam。 */
export interface ClientContextLike {
  readonly slots: SlotsLike;
  readonly locale: LocaleLike;
  readonly layout: LayoutLike;
  readonly remote: ClientRemoteLike;
  readonly remoteAccess: RemoteAccessLike;
  effect(body: () => EffectBody, label?: string): void;
  inject(deps: readonly string[], callback: (ctx: ClientContextLike) => void): InjectHandle;
}

/** 渲染层注入项：React、官方组件表与生成物 Remote contribution。 */
export interface PanelDeps {
  readonly react: ReactLike;
  readonly kit: ComponentKit;
  readonly contribution: unknown;
  /** 可注入的 hash 宿主；缺省用真实浏览器 window */
  readonly hashHost?: HashHost;
}