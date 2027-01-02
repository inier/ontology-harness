import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DomainError,
  ERROR_CODES,
  type ClientActorView,
  type CordisContextLike,
  type RemoteResultLike,
} from '@ontology-harness/contracts';
import { createFakeClientRuntime, type FakeClientRuntime } from '@ontology-harness/client-kit/testing';
import {
  GOVERNANCE_PANEL_ORDER,
  GOVERNANCE_UI_PLUGIN_ID,
  GOVERNANCE_UI_SERVICE_KEY,
  governanceClientManifest,
  uiGovernancePlugin,
} from '../src/client.js';
import { uiGovernanceHostPlugin } from '../src/index.js';
import { ADMIN_ACTOR, dashboardView } from './fake-gateway.js';

/**
 * 插件入口单测：Node 台账口径只 provide 不注册卡位；seam 齐备时经 mountPanel 贡献
 * 一级导航（panelId/order/namespace/hashPrefix/accessEndpoint），dispose 经 ctx.effect 归属。
 * 浏览器依赖与 Remote 生成物以 vi.mock 替换（生成物由自测步产出，本步不手写）。
 */

vi.mock('@ontology-harness/client-kit/browser', async () => {
  const { createTestReact, fakeComponentKit } = await import('@ontology-harness/client-kit/testing');
  return {
    browserReact: createTestReact().react,
    browserComponentKit: fakeComponentKit,
    createGlyphIcon: (pathData: string) => ({ glyph: pathData }),
  };
});

vi.mock('../src/remote/contribution.js', () => ({
  loadGovernanceRemoteContribution: async () => ({ mockedContribution: true }),
}));

const ACCESS_ENDPOINT = 'governanceObservability/getGovernanceDashboard';

function ok<T>(value: T): RemoteResultLike<T> {
  return { ok: true as const, value };
}

function fail(code: string, message: string, details?: Readonly<Record<string, unknown>>): RemoteResultLike<never> {
  return { ok: false as const, error: { code, message, details } };
}

const EMPTY_PAGE = { rows: [], total: 0, page: 1, pageSize: 20, totalPages: 0 };

function governanceNamespace(actor: ClientActorView = ADMIN_ACTOR): Record<string, unknown> {
  return {
    actor: async () => ok(actor),
    getGovernanceDashboard: async () => ok(dashboardView()),
    listFreshnessAssets: async () => ok(EMPTY_PAGE),
    scanFreshness: async () => ok({}),
    refreshFreshness: async () => ok({}),
    runRefreshTasks: async () => ok({}),
    listCorrectionMemories: async () => ok(EMPTY_PAGE),
    saveCorrectionMemory: async () => ok({}),
    voidCorrectionMemory: async () => ok({}),
    reuseCorrectionMemory: async () => ok({}),
    exportGovernanceReport: async () => ok({}),
  };
}

/** 给假运行时的 remote 补充治理观测命名空间。 */
function populateGovernanceNamespace(
  runtime: FakeClientRuntime,
  actor: ClientActorView = ADMIN_ACTOR,
): Record<string, unknown> {
  const ns = governanceNamespace(actor);
  (runtime.ctx.remote as unknown as Record<string, unknown>).governanceObservability = ns;
  return ns;
}

interface Ledger {
  readonly ctx: CordisContextLike;
  readonly provided: Map<string, unknown>;
}

/** 假官方运行时 + provide 台账：不另造第二套假 ctx，seam 全部来自 createFakeClientRuntime。 */
function withLedger(runtime: FakeClientRuntime): Ledger {
  const provided = new Map<string, unknown>();
  const ctx: CordisContextLike = {
    ...runtime.ctx,
    provide(name, service) {
      provided.set(name, service);
    },
  };
  return { ctx, provided };
}

type GlobalWithBrowser = typeof globalThis & { location?: unknown; history?: unknown };

let originalLocation: unknown;
let originalHistory: unknown;

beforeEach(() => {
  const host = globalThis as GlobalWithBrowser;
  originalLocation = host.location;
  originalHistory = host.history;
  host.location = { hash: '#/governance' };
  host.history = { replaceState: () => {} };
});

afterEach(() => {
  const host = globalThis as GlobalWithBrowser;
  if (originalLocation === undefined) delete host.location;
  else host.location = originalLocation;
  if (originalHistory === undefined) delete host.history;
  else host.history = originalHistory;
});

describe('Node 台账口径（官方 seam 不齐备）', () => {
  it('Host 行入口只 provide governance-ui 清单，不做半套界面注册', async () => {
    const provided = new Map<string, unknown>();
    const ctx: CordisContextLike = {
      provide(name, service) {
        provided.set(name, service);
      },
    };
    uiGovernanceHostPlugin.apply(ctx);
    expect(provided.get(GOVERNANCE_UI_SERVICE_KEY)).toBe(governanceClientManifest);
    expect(provided.size).toBe(1);
    expect(uiGovernanceHostPlugin.name).toBe(GOVERNANCE_UI_PLUGIN_ID);
    expect(uiGovernanceHostPlugin.inject).toBeUndefined();
  });

  it('客户端插件在 Node 口径下同样只 provide 清单后提前返回', async () => {
    const provided = new Map<string, unknown>();
    const ctx: CordisContextLike = {
      provide(name, service) {
        provided.set(name, service);
      },
    };
    await uiGovernancePlugin.apply(ctx);
    expect(provided.get(GOVERNANCE_UI_SERVICE_KEY)).toBe(governanceClientManifest);
    expect(provided.size).toBe(1);
  });

  it('inject 声明 remote、remoteAccess 与三个官方 UI seam', () => {
    expect(uiGovernancePlugin.inject).toEqual([
      'remote',
      'slots',
      'locale',
      'layout',
      'remoteAccess',
    ]);
  });
});

describe('浏览器口径（seam 齐备，createFakeClientRuntime 驱动）', () => {
  it('mountPanel 贡献一级导航：panelId/order/namespace/hashPrefix/accessEndpoint 正确', async () => {
    const runtime = createFakeClientRuntime({ [ACCESS_ENDPOINT]: true });
    populateGovernanceNamespace(runtime);
    const { ctx, provided } = withLedger(runtime);
    await uiGovernancePlugin.apply(ctx);

    expect(provided.get(GOVERNANCE_UI_SERVICE_KEY)).toBe(governanceClientManifest);
    expect(runtime.mountedContributions).toEqual([{ mockedContribution: true }]);
    const nav = runtime.registrations.find((entry) => entry.name === 'sidebar.panellist');
    expect(nav?.options.id).toBe('governance');
    expect(nav?.options.order).toBe(GOVERNANCE_PANEL_ORDER);
    expect(GOVERNANCE_PANEL_ORDER).toBe(60);
    expect(nav?.options.locale).toBe('governance.ui');
    const main = runtime.registrations.find((entry) => entry.name === 'main');
    expect(main?.options.key).toBe('governance');
    expect(runtime.dictionaries['governance.ui']?.['panel.label']).toBe('治理观测');
    expect(runtime.selected).toContain('governance');
  });

  it('呈现门禁关闭时不注册卡位，授权后注册、撤权后撤除', async () => {
    const runtime = createFakeClientRuntime();
    populateGovernanceNamespace(runtime);
    const { ctx } = withLedger(runtime);
    await uiGovernancePlugin.apply(ctx);
    expect(runtime.mountedContributions).toHaveLength(1);
    expect(runtime.registrations).toHaveLength(0);

    runtime.setAccess(ACCESS_ENDPOINT, true);
    expect(runtime.registrations.some((entry) => entry.name === 'sidebar.panellist')).toBe(true);
    expect(runtime.registrations.some((entry) => entry.name === 'main')).toBe(true);

    runtime.setAccess(ACCESS_ENDPOINT, false);
    expect(runtime.registrations).toHaveLength(0);
  });

  it('dispose 经 ctx.effect 归属：先撤 UI 再撤 Remote，导航行与词典随之撤除', async () => {
    const runtime = createFakeClientRuntime({ [ACCESS_ENDPOINT]: true });
    populateGovernanceNamespace(runtime);
    const { ctx } = withLedger(runtime);
    await uiGovernancePlugin.apply(ctx);
    expect(runtime.registrations.length).toBeGreaterThan(0);
    expect(runtime.unmountCount).toBe(0);

    await runtime.dispose();
    expect(runtime.registrations).toHaveLength(0);
    expect(runtime.dictionaries['governance.ui']).toBeUndefined();
    expect(runtime.unmountCount).toBe(1);
  });

  it('hash 未命中前缀时不抢壳层选中态', async () => {
    (globalThis as GlobalWithBrowser).location = { hash: '#/other' };
    const runtime = createFakeClientRuntime({ [ACCESS_ENDPOINT]: true });
    populateGovernanceNamespace(runtime);
    const { ctx } = withLedger(runtime);
    await uiGovernancePlugin.apply(ctx);
    expect(runtime.selected).not.toContain('governance');
    expect(runtime.registrations.some((entry) => entry.name === 'sidebar.panellist')).toBe(true);
  });

  it('优先经 ctx.get 取 remote:governanceObservability 命名空间，不依赖 remote 上的直接属性', async () => {
    const runtime = createFakeClientRuntime({ [ACCESS_ENDPOINT]: true });
    const ns = governanceNamespace();
    const provided = new Map<string, unknown>();
    const ctx = {
      ...runtime.ctx,
      provide(name: string, service: unknown) {
        provided.set(name, service);
      },
      get(name: string) {
        return name === 'remote:governanceObservability' ? ns : undefined;
      },
    } as unknown as CordisContextLike;
    await uiGovernancePlugin.apply(ctx);
    expect(provided.get(GOVERNANCE_UI_SERVICE_KEY)).toBe(governanceClientManifest);
    expect(runtime.registrations.some((entry) => entry.name === 'sidebar.panellist')).toBe(true);
    expect(runtime.selected).toContain('governance');
  });

  it('命名空间缺失时抛错并回收已挂载 Remote，不残留卡位', async () => {
    const runtime = createFakeClientRuntime({ [ACCESS_ENDPOINT]: true });
    const { ctx } = withLedger(runtime);
    await expect(uiGovernancePlugin.apply(ctx)).rejects.toThrow(
      'Remote 命名空间服务尚未就绪：remote:governanceObservability',
    );
    expect(runtime.mountedContributions).toEqual([{ mockedContribution: true }]);
    expect(runtime.unmountCount).toBe(1);
    expect(runtime.registrations).toHaveLength(0);
    expect(runtime.dictionaries['governance.ui']).toBeUndefined();
  });

  it('remote 命名空间 getter 抛错时被捕获并走缺失分支回收', async () => {
    const runtime = createFakeClientRuntime({ [ACCESS_ENDPOINT]: true });
    Object.defineProperty(runtime.ctx.remote, 'governanceObservability', {
      configurable: true,
      get() {
        throw new Error('remote 命名空间读取异常');
      },
    });
    const { ctx } = withLedger(runtime);
    await expect(uiGovernancePlugin.apply(ctx)).rejects.toThrow(
      'Remote 命名空间服务尚未就绪：remote:governanceObservability',
    );
    expect(runtime.unmountCount).toBe(1);
    expect(runtime.registrations).toHaveLength(0);
  });

  it('actor 获取失败时装载失败并回收 Remote，保留 Host 中文 DomainError', async () => {
    const runtime = createFakeClientRuntime({ [ACCESS_ENDPOINT]: true });
    const ns = populateGovernanceNamespace(runtime);
    ns.actor = async () =>
      fail(ERROR_CODES.PERMISSION_DENIED, '当前调用主体未映射到治理观测角色，拒绝执行治理观测操作');
    const { ctx } = withLedger(runtime);
    const caught = await Promise.resolve(uiGovernancePlugin.apply(ctx)).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(caught).toBeInstanceOf(DomainError);
    expect((caught as DomainError).name).toBe('DomainError');
    expect((caught as DomainError).code).toBe(ERROR_CODES.PERMISSION_DENIED);
    expect((caught as DomainError).message).toBe(
      '当前调用主体未映射到治理观测角色，拒绝执行治理观测操作',
    );
    expect(runtime.unmountCount).toBe(1);
    expect(runtime.registrations).toHaveLength(0);
  });

  it('权限为空的主体仍可装载面板，适配器权限集合为空', async () => {
    const runtime = createFakeClientRuntime({ [ACCESS_ENDPOINT]: true });
    populateGovernanceNamespace(runtime, { actorId: 'guest', roles: [], permissions: [] });
    const { ctx } = withLedger(runtime);
    await uiGovernancePlugin.apply(ctx);
    const nav = runtime.registrations.find((entry) => entry.name === 'sidebar.panellist');
    expect(nav?.options.id).toBe('governance');
    expect(runtime.selected).toContain('governance');
  });
});
