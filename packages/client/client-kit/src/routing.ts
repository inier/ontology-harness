import type { ClientContextLike, EffectCleanup, PanelSpec } from './types.js';

/**
 * 插件自有 hash 深链约定。官方 DSH 0.4.0-rc.2 无 UI URL 路由（面板选择是纯内存态），
 * 壳层也不写 location/history，故此前缀由本插件独占，不与平台争用。
 */
export interface HashMatch {
  readonly matched: boolean;
  readonly screenId: string | undefined;
}

export function parsePanelHash(hash: string, hashPrefix: string): HashMatch {
  const path = hash.startsWith('#') ? hash.slice(1) : hash;
  if (path === hashPrefix) return { matched: true, screenId: undefined };
  if (!path.startsWith(`${hashPrefix}/`)) return { matched: false, screenId: undefined };
  const rest = path.slice(hashPrefix.length + 1);
  const screenId = rest.split('/')[0];
  return { matched: true, screenId: screenId === '' ? undefined : screenId };
}

export function formatPanelHash(hashPrefix: string, screenId: string): string {
  return `#${hashPrefix}/${screenId}`;
}

/** 可注入的浏览器宿主面，便于 Node 单测不依赖真实 window。 */
export interface HashHost {
  readonly location: { readonly hash: string };
  readonly history: { replaceState(data: unknown, unused: string, url?: string | null): void };
  /** 只提供 location/history 的宿主（Node 台账、SSR 替身）不监听 hashchange */
  addEventListener?(type: 'hashchange', listener: () => void): void;
  removeEventListener?(type: 'hashchange', listener: () => void): void;
}

/** 非浏览器环境（Node 单测、SSR）没有 location/history，返回 undefined 表示无 hash 宿主。 */
export function browserHashHost(): HashHost | undefined {
  const candidate = globalThis as unknown as Partial<HashHost>;
  if (candidate.location === undefined || candidate.history === undefined) return undefined;
  return candidate as HashHost;
}

/**
 * 激活时读 hash 直达面板与二级屏，之后监听 hashchange；返回 disposer 供 ctx.effect 撤收。
 * 未命中前缀时不动壳层选中态，避免抢走会话页。
 */
export function bindHashRoute(
  ctx: ClientContextLike,
  spec: PanelSpec,
  onRoute: (screenId: string | undefined) => void,
  host: HashHost | undefined = browserHashHost(),
): EffectCleanup {
  if (host === undefined) return () => {};
  const apply = (): void => {
    const match = parsePanelHash(host.location.hash, spec.hashPrefix);
    if (!match.matched) return;
    ctx.layout.selectPanel(spec.panelId);
    onRoute(match.screenId);
  };
  apply();
  if (typeof host.addEventListener !== 'function') return () => {};
  host.addEventListener('hashchange', apply);
  return () => {
    host.removeEventListener?.('hashchange', apply);
  };
}

export function writePanelHash(
  hashPrefix: string,
  screenId: string,
  host: HashHost | undefined = browserHashHost(),
): void {
  if (host === undefined) return;
  const next = formatPanelHash(hashPrefix, screenId);
  if (host.location.hash === next) return;
  host.history.replaceState(null, '', next);
}