/**
 * DSH / Cordis 最小本地类型契约（工单架构约束 1 的兜底方案）。
 *
 * 不引入 DSH 运行时硬依赖，也不修改 DSH 核心（C-01）。形状按上游真实 seam 对齐：
 *   - ctx 服务贡献 → Cordis `ctx.provide(name, service)`
 *   - 工具注册     → `ctx.tools.register(definition)`，上游要求 definition 带
 *                    `output { schema, render }` 与异步 `execute`
 *                    （dsh-tools `ToolRuntime.register` / `defineTool`）
 *   - 领域事件     → Cordis 事件总线 `ctx.emit(event, payload)`
 *   - 运行日志     → Cordis `ctx.logger.info(...)`
 *   - 生命周期     → Cordis `ctx.effect(...)` 回收插件注册的副作用（provider 注册等）
 * `handler` 是本项目 Node 侧同步调用口径，保留供既有测试与 smoke 使用；
 * `execute` 是宿主实际调用入口，二者共用同一业务实现。
 */

import type { SkillRegistryLike } from './dsh-skill-contracts.js';
import type {
  ClientContextLike,
  EffectBody,
  InjectHandle,
  LayoutLike,
  LocaleLike,
  RemoteAccessLike,
  SlotsLike,
} from './client-runtime.js';
import type { ClientRemoteLike } from './client-remote.js';

/** 上游 ContentBlock 的 text 分支（dsh-llm `TextBlock`） */
export interface ToolTextBlock {
  readonly type: 'text';
  readonly text: string;
}

/** 上游 `ToolOutputDefinition`：schema 必须落在 dsh-tools 支持的 JSON Schema 子集内 */
export interface ToolOutputDefinitionLike {
  readonly schema: Readonly<Record<string, unknown>>;
  render(args: unknown, value: unknown): ToolTextBlock[];
}

/** 上游 `ToolRunContext` 中本插件实际用到的部分 */
export interface ToolRunContextLike {
  readonly signal?: AbortSignal;
}

export interface ToolDefinitionLike {
  readonly name: string;
  readonly description: string;
  /** 对应 yaml/m2 行为编号，便于权限与溯源核对 */
  readonly behaviorRef: string;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly handler: (input: Record<string, unknown>) => unknown;
  readonly output: ToolOutputDefinitionLike;
  execute(args: unknown, exec?: ToolRunContextLike): Promise<unknown>;
}

export interface ToolRegistryLike {
  register(tool: ToolDefinitionLike): void;
  /**
   * 可选注销钩子：宿主支持时由插件作用域销毁回收已注册工具。
   * 上游 ToolRuntime 未承诺同名方法，故保持可选，不破坏既有最小契约。
   */
  unregister?(tool: ToolDefinitionLike): void;
}

/** Cordis 日志服务中本插件用到的部分 */
export interface LoggerLike {
  info(message: string): void;
}

export interface CordisContextLike {
  provide(name: string, service: unknown): void;
  /** 可选服务移除钩子：宿主支持时由插件作用域销毁撤回 provide 的服务 */
  removeService?(name: string): void;
  readonly tools?: ToolRegistryLike;
  readonly skills?: SkillRegistryLike;
  readonly logger?: LoggerLike;
  emit?(eventName: string, payload: unknown): void;
  /**
   * Cordis 作用域副作用回收：生成器 yield 出的 disposer 在作用域销毁时执行。
   * 上游用法见 dsh-skill-filesystem `apply`：`ctx.effect(function* () { yield async () => ... }, label)`。
   * 上游同样接受直接返回 disposer 的写法，故这里取两者的并集。
   */
  effect?(callback: () => EffectBody, label?: string): void;
  /** 以下官方 Client seam 只在浏览器装载时齐备，Node 台账口径下缺席 */
  readonly slots?: SlotsLike;
  readonly locale?: LocaleLike;
  readonly layout?: LayoutLike;
  readonly remote?: ClientRemoteLike;
  readonly remoteAccess?: RemoteAccessLike;
  inject?(deps: readonly string[], callback: (ctx: ClientContextLike) => void): InjectHandle;
}

export interface HostPluginLike {
  readonly name: string;
  readonly inject?: readonly string[];
  apply(ctx: CordisContextLike, config?: unknown): void | Promise<void>;
}

/**
 * Client 界面插件包声明（package.json 的 dsh.client 字段口径）。
 *
 * 上游 `parseDshClient` 只读 `platform`（必填，缺失即 throw），其余字段是本项目
 * 自有清单元数据，供菜单/屏幕规格核对与测试使用，不参与宿主装载。
 * 宿主真正解析的浏览器入口是 `exports["./client"].default`（`clientExportOf`）。
 */
export interface ClientPluginManifest {
  readonly id: string;
  /** 上游必填字段：本项目 Client 只面向 web 平台 */
  readonly platform: 'web';
  readonly entry: string;
  /** 浏览器 closure-factory 产物路径，等于 exports["./client"].default */
  readonly browserEntry: string;
  readonly menus: readonly ClientMenuContribution[];
  readonly screens: readonly ClientScreenContribution[];
  /**
   * 屏幕增补清单（SUPP-* 口径）：本项目自有元数据，宿主不解析；
   * 增补不新增屏幕、不改既有 screens 与 menus，故上游装载行为不变。
   */
  readonly supplements?: readonly ClientScreenSupplementRef[];
}

/** 增补清单条目：只登记标识与宿主屏幕，完整规格由 Client 包导出 */
export interface ClientScreenSupplementRef {
  readonly supplementId: string;
  readonly hostScreenId: string;
  readonly supplementRef: string;
  readonly actionIds: readonly string[];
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

/**
 * DSH 组合包声明（package.json 的 dsh.bundle 字段口径）。
 *
 * 上游 `parseDshBundle` **只读 `patch`**；`id` 与 `plugins` 是本项目自有元数据，
 * 供清单核对与文档使用，**不是装载依据**。真实挂载来自 `cordis.patch.yml` 的
 * insert 行，profile 的 `dsh.profile.bundles` 只登记组合包名。
 */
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
