import type { ClientContextLike, EffectCleanup, PanelContext, PanelSpec } from './types.js';

/**
 * 插件自有 hash 深链约定。官方 DSH 0.4.0-rc.2 无 UI URL 路由（面板选择是纯内存态），
 * 壳层也不写 location/history，故此前缀由本插件独占，不与平台争用。
 * 形如 `#<prefix>/<screenId>?<key>=<value>`，query 只接受 contextKeys 白名单键。
 */
export interface HashMatch {
  readonly matched: boolean;
  readonly screenId: string | undefined;
  readonly context: PanelContext;
}

/** 上下文稳定序列化：同时用作 hash query、store 变更判定与取数 effect 的依赖键。 */
export function serializePanelContext(context: PanelContext): string {
  return Object.keys(context)
    .sort()
    .filter((key) => context[key] !== '')
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(context[key] ?? '')}`)
    .join('&');
}

function contextOfQuery(query: string, contextKeys: readonly string[]): PanelContext {
  if (query === '' || contextKeys.length === 0) return {};
  const params = new URLSearchParams(query);
  const context: Record<string, string> = {};
  for (const key of contextKeys) {
    const value = params.get(key);
    if (value !== null && value !== '') context[key] = value;
  }
  return context;
}

export function parsePanelHash(
  hash: string,
  hashPrefix: string,
  contextKeys: readonly string[] = [],
): HashMatch {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const queryAt = raw.indexOf('?');
  const path = queryAt < 0 ? raw : raw.slice(0, queryAt);
  const query = queryAt < 0 ? '' : raw.slice(queryAt + 1);
  if (path === hashPrefix) {
    return { matched: true, screenId: undefined, context: contextOfQuery(query, contextKeys) };
  }
  if (!path.startsWith(`${hashPrefix}/`)) return { matched: false, screenId: undefined, context: {} };
  const screenId = path.slice(hashPrefix.length + 1).split('/')[0];
  return {
    matched: true,
    screenId: screenId === '' ? undefined : screenId,
    context: contextOfQuery(query, contextKeys),
  };
}

export function formatPanelHash(hashPrefix: string, screenId: string, context: PanelContext = {}): string {
  const query = serializePanelContext(context);
  return `#${hashPrefix}/${screenId}${query === '' ? '' : `?${query}`}`;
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
  onRoute: (screenId: string | undefined, context: PanelContext) => void,
  host: HashHost | undefined = browserHashHost(),
): EffectCleanup {
  if (host === undefined) return () => {};
  const apply = (): void => {
    const match = parsePanelHash(host.location.hash, spec.hashPrefix, spec.contextKeys ?? []);
    if (!match.matched) return;
    ctx.layout.selectPanel(spec.panelId);
    onRoute(match.screenId, match.context);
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
  context: PanelContext = {},
): void {
  if (host === undefined) return;
  const next = formatPanelHash(hashPrefix, screenId, context);
  if (host.location.hash === next) return;
  host.history.replaceState(null, '', next);
}