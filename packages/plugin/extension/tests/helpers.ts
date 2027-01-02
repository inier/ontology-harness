import {
  InMemoryPluginEventSink,
  type CordisContextLike,
  type PluginActivationView,
  type PluginBundleView,
  type PluginListRowView,
  type PluginPackageView,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import { PluginApi, createPluginClientGateway, type PluginApiDependencies } from '../src/api/plugin-api.js';
import type { ActorContext } from '../src/dtos/index.js';
import {
  LocalPluginManagerMock,
  type PluginManagerMockSeed,
} from '../src/integrations/plugin-manager-mock.js';
import { createMemoryPluginStore, type MemoryPluginStore } from '../src/repository/repository.js';

export const ACTOR: ActorContext = {
  actorId: 'plugin-admin',
  roles: ['ROLE-05'],
  now: '2026-12-31T10:00:00.000Z',
};
export const AUTO_ACTOR: ActorContext = { actorId: 'cordis-runtime', roles: ['ROLE-AUTO-04'] };
export const NO_ROLE: ActorContext = { actorId: 'guest', roles: [], now: '2026-12-31T10:00:00.000Z' };

export const DEFAULT_SEED: PluginManagerMockSeed = {
  bundles: [
    {
      bundleName: 'harness-core',
      bundleVersion: '1.0.0',
      bundleDescription: '核心编排组合包',
      installStatus: '已安装',
      enableStatus: '已启用',
    },
    {
      bundleName: 'skill-suite',
      bundleVersion: '1.2.0',
      installStatus: '未安装',
      enableStatus: '未启用',
    },
    {
      bundleName: 'knowledge-suite',
      bundleVersion: '0.9.0',
      bundleDescription: '知识库组合包',
      installStatus: '已安装',
      enableStatus: '已启用',
    },
    {
      bundleName: 'legacy-bridge',
      bundleVersion: '0.5.0',
      installStatus: '已安装',
      enableStatus: '已启用',
    },
  ],
  plugins: [
    {
      pluginName: 'core-graph',
      pluginVersion: '1.0.0',
      pluginDescription: '图谱投影',
      bundleName: 'harness-core',
      compatStatus: '兼容',
    },
    {
      pluginName: 'core-audit',
      pluginVersion: '1.0.0',
      bundleName: 'harness-core',
      compatStatus: '兼容',
    },
    {
      pluginName: 'skill-runner',
      pluginVersion: '1.2.0',
      pluginDescription: '技能执行器',
      bundleName: 'skill-suite',
      compatStatus: '兼容',
    },
    {
      pluginName: 'skill-lint',
      pluginVersion: '1.2.0',
      bundleName: 'skill-suite',
      compatStatus: '不兼容',
    },
    {
      pluginName: 'kb-indexer',
      pluginVersion: '0.9.0',
      pluginDescription: '知识索引',
      bundleName: 'knowledge-suite',
      compatStatus: '兼容',
    },
    {
      pluginName: 'kb-legacy',
      pluginVersion: '0.9.0',
      pluginDescription: '旧版知识适配',
      bundleName: 'knowledge-suite',
      compatStatus: '未知',
    },
    {
      pluginName: 'legacy-bridge-plugin',
      pluginVersion: '0.5.0',
      pluginDescription: '旧版桥接项',
      bundleName: 'legacy-bridge',
      compatStatus: '不兼容',
    },
  ],
};

export interface Harness {
  store: MemoryPluginStore;
  port: LocalPluginManagerMock;
  events: InMemoryPluginEventSink;
  api: PluginApi;
}

export interface HarnessOptions extends Partial<PluginApiDependencies> {
  readonly seed?: PluginManagerMockSeed;
  /** 默认先执行一次投影刷新，得到 4 组合包 / 7 插件 / 7 激活记录 */
  readonly refresh?: boolean;
  readonly actor?: ActorContext;
}

export function createHarness(options: HarnessOptions = {}): Harness {
  const store = createMemoryPluginStore();
  const port = (options.port as LocalPluginManagerMock | undefined) ?? new LocalPluginManagerMock(options.seed ?? DEFAULT_SEED);
  const events = new InMemoryPluginEventSink();
  const api = new PluginApi(store, {
    port,
    events,
    ...(options.events === undefined ? {} : { events: options.events }),
  });
  const harness = { store, port, events, api };
  if (options.refresh !== false) {
    api.refreshPluginList(options.actor ?? ACTOR);
  }
  return harness;
}

export function installSkillSuite(harness: Harness, actor: ActorContext = ACTOR): PluginBundleView {
  return harness.api.installBundle(actor, { bundleName: 'skill-suite' }).bundle;
}

export function seedActivation(harness: Harness, pluginName: string, overrides: Partial<PluginActivationView> = {}): void {
  const now = ACTOR.now ?? '2026-12-31T10:00:00.000Z';
  harness.store.activations.insert({
    id: `act_seed_${pluginName}`,
    createdAt: now,
    updatedAt: now,
    createdBy: ACTOR.actorId,
    updatedBy: ACTOR.actorId,
    flag: 0,
    activationCode: `AC-SEED-${pluginName}`,
    pluginName,
    enabledStatus: '禁用',
    configSource: '默认组合包',
    lastModifiedTime: now,
    ...overrides,
  });
}

export interface FakeCtx {
  ctx: CordisContextLike;
  provided: Map<string, unknown>;
  tools: ToolDefinitionLike[];
  emitted: { eventName: string; payload: unknown }[];
  logs: string[];
  /** ctx.effect 收集到的 disposer */
  disposers: (() => unknown)[];
  /** 模拟宿主作用域销毁（可重复调用，disposer 只执行一次） */
  dispose(): void;
}

export function fakeCtx(
  options: { emit?: boolean; tools?: boolean; logger?: boolean } = {},
): FakeCtx {
  const provided = new Map<string, unknown>();
  const tools: ToolDefinitionLike[] = [];
  const emitted: { eventName: string; payload: unknown }[] = [];
  const logs: string[] = [];
  const disposers: (() => unknown)[] = [];
  const ctx: CordisContextLike = {
    provide: (name, service) => {
      provided.set(name, service);
    },
    removeService: (name) => {
      provided.delete(name);
    },
    effect(callback) {
      const body = callback();
      if (body === undefined) return;
      if (typeof body === 'function') {
        disposers.push(body);
        return;
      }
      let next = body.next();
      while (!next.done) {
        const cleanup = next.value;
        if (typeof cleanup !== 'function') {
          throw new TypeError('fakeCtx 只回收同步 disposer');
        }
        disposers.push(cleanup);
        next = body.next();
      }
    },
  };
  if (options.tools !== false) {
    (ctx as {
      tools?: { register(tool: ToolDefinitionLike): void; unregister(tool: ToolDefinitionLike): void };
    }).tools = {
      register: (tool) => {
        tools.push(tool);
      },
      unregister: (tool) => {
        const index = tools.indexOf(tool);
        if (index >= 0) tools.splice(index, 1);
      },
    };
  }
  if (options.logger !== false) {
    (ctx as { logger?: { info(message: string): void } }).logger = {
      info: (message) => {
        logs.push(message);
      },
    };
  }
  if (options.emit !== false) {
    (ctx as { emit?: (eventName: string, payload: unknown) => void }).emit = (eventName, payload) => {
      emitted.push({ eventName, payload });
    };
  }
  const dispose = (): void => {
    const pending = disposers.splice(0);
    for (const cleanup of pending) cleanup();
  };
  return { ctx, provided, tools, emitted, logs, disposers, dispose };
}

export function rowOf(rows: readonly PluginListRowView[], pluginName: string): PluginListRowView {
  const row = rows.find((item) => item.pluginName === pluginName);
  if (!row) throw new Error(`清单中未找到插件行：${pluginName}`);
  return row;
}

export function packageViewOf(views: readonly PluginPackageView[], pluginName: string): PluginPackageView {
  const view = views.find((item) => item.pluginName === pluginName);
  if (!view) throw new Error(`组合包视图未找到插件：${pluginName}`);
  return view;
}

export { createPluginClientGateway };
