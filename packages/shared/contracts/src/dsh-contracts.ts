/**
 * DSH / Cordis 最小本地类型契约（工单架构约束 1 的兜底方案）。
 *
 * 本切片不引入 DSH 运行时依赖，也不修改 DSH 核心（C-01）。插件入口只依赖下列
 * 结构化接口，真实 DSH 接入时由宿主适配到既有 seam：
 *   - ctx 服务贡献 → Cordis `ctx.provide(name, service)`
 *   - 工具注册     → DSH 工具注册表 `ctx.tools.register(tool)`
 *   - 领域事件     → Cordis 事件总线 `ctx.emit(event, payload)`
 * 因此本包未在真实 DSH 运行时中装载验证，README 与交付证据均如实标注。
 */

export interface ToolDefinitionLike {
  readonly name: string;
  readonly description: string;
  /** 对应 yaml/m2 行为编号，便于权限与溯源核对 */
  readonly behaviorRef: string;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly handler: (input: Record<string, unknown>) => unknown;
}

export interface ToolRegistryLike {
  register(tool: ToolDefinitionLike): void;
}

export interface CordisContextLike {
  provide(name: string, service: unknown): void;
  readonly tools?: ToolRegistryLike;
  emit?(eventName: string, payload: unknown): void;
}

export interface HostPluginLike {
  readonly name: string;
  readonly inject?: readonly string[];
  apply(ctx: CordisContextLike, config?: unknown): void;
}

/** Client 界面插件包声明（package.json 的 dsh.client 字段口径） */
export interface ClientPluginManifest {
  readonly id: string;
  readonly entry: string;
  readonly menus: readonly ClientMenuContribution[];
  readonly screens: readonly ClientScreenContribution[];
}

export interface ClientMenuContribution {
  readonly menuId: string;
  readonly name: string;
  readonly children?: readonly ClientMenuLeaf[];
}

export interface ClientMenuLeaf {
  readonly menuId: string;
  readonly name: string;
  readonly screenRef: string;
}

export interface ClientScreenContribution {
  readonly screenId: string;
  readonly name: string;
  readonly screenType: string;
  /** UI 原型屏幕编号（S01~S04） */
  readonly prototypeRef: string;
  readonly actions: readonly ClientActionContribution[];
}

export interface ClientActionContribution {
  readonly actionId: string;
  readonly name: string;
  readonly actionType: string;
  readonly behaviorRef: string;
  readonly permissionRef: readonly string[];
}

/** DSH 组合包声明（package.json 的 dsh.bundle 字段口径） */
export interface BundleManifest {
  readonly id: string;
  readonly plugins: readonly BundlePluginRef[];
  /**
   * 补丁文件路径或路径数组。真实 DSH plugin-manager 要求
   * 「dsh.bundle.patch must be a file path or a list of file paths」，
   * 补丁文档本身是顶层操作数组（`- insert:` 行列表，行形如 {id,name,inject?,config?}）。
   */
  readonly patch: string | readonly string[];
}

export interface BundlePluginRef {
  readonly package: string;
  readonly runtime: 'host' | 'client';
  readonly version: string;
}