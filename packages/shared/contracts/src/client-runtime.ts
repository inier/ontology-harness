import type { ClientRemoteLike } from './client-remote.js';

/**
 * 浏览器 Client 侧官方 seam 的本地最小契约。形状按 DSH 0.4.0-rc.2 上游对齐：
 * `ctx.slots.inject/register`、`ctx.locale.register/bind`、`ctx.layout.selectPanel`、
 * `ctx.remoteAccess.whenAccess`、`ctx.effect`、`ctx.inject`。
 * 放在 contracts 而非 client-kit，是为了让 Host/Client 包与 client-kit 共用同一份形状，
 * 不产生反向依赖。
 */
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

export interface ClientContextLike {
  readonly slots: SlotsLike;
  readonly locale: LocaleLike;
  readonly layout: LayoutLike;
  readonly remote: ClientRemoteLike;
  readonly remoteAccess: RemoteAccessLike;
  effect(body: () => EffectBody, label?: string): void;
  inject(deps: readonly string[], callback: (ctx: ClientContextLike) => void): InjectHandle;
}

/**
 * 同一个插件对象既被 Node 侧台账/测试调用，也被浏览器 Client 装载。
 * 只有官方 seam 齐备时才走界面贡献，缺任一项即回落台账口径，不做半套注册。
 */
export function isClientRuntimeContext(ctx: unknown): ctx is ClientContextLike {
  if (typeof ctx !== 'object' || ctx === null) return false;
  const candidate = ctx as Partial<ClientContextLike>;
  return (
    candidate.slots !== undefined &&
    candidate.locale !== undefined &&
    candidate.layout !== undefined &&
    candidate.remote !== undefined &&
    candidate.remoteAccess !== undefined &&
    typeof candidate.effect === 'function' &&
    typeof candidate.inject === 'function'
  );
}