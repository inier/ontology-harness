import type {
  CordisContextLike,
  PluginDomainEvent,
  PluginDomainEventSink,
  ToolDefinitionLike,
} from '@ontology-harness/contracts';
import {
  LocalPluginManagerMock,
  PLUGIN_EXTENSION_SERVICE_KEY,
  PluginApi,
  createMemoryPluginStore,
  createPluginExtensionPlugin,
  type ActorContext,
  type PluginExtensionPluginConfig,
  type PluginManagerMockSeed,
  type PluginManagerPort,
  type PluginStore,
} from '@ontology-harness/plugin-extension';

/**
 * 组合包演示用的最小宿主替身：`ctx.provide` / `ctx.tools` / `ctx.logger` / `ctx.emit` / `ctx.effect`。
 *
 * 真实 DSH 运行时未引入（@deepseek-ai/dsh@0.4.0-rc.2 要求 Node ≥ 24.22.3，本胶囊不满足），
 * 因此这里只提供契约级装载证据，不冒充真机装载结论。
 */

export const PLUGIN_DEMO_ACTOR: ActorContext = {
  actorId: 'plugin-demo',
  roles: ['ROLE-05', 'ROLE-AUTO-04'],
  now: '2027-01-02T10:00:00.000Z',
};

/** 与 Host 包测试同一份种子数据，便于端到端演示核对主路径/失败路径/边界 */
export const PLUGIN_DEMO_SEED: PluginManagerMockSeed = {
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

export interface PluginHostMountOptions {
  readonly store?: PluginStore;
  readonly seed?: PluginManagerMockSeed;
  readonly port?: PluginManagerPort;
  /** 组合期配置（createPluginExtensionPlugin 入参） */
  readonly config?: PluginExtensionPluginConfig;
  /** 运行期配置（cordis.patch.yml 行内 config，apply 第二参） */
  readonly runtimeConfig?: PluginExtensionPluginConfig;
  /** true 时不注入 events，改走 ctx.emit 适配，核对宿主事件通道 */
  readonly useContextEmit?: boolean;
}

export interface MountedPluginHost {
  readonly api: PluginApi;
  readonly store: PluginStore;
  readonly port: LocalPluginManagerMock;
  readonly tools: readonly ToolDefinitionLike[];
  readonly logs: readonly string[];
  readonly events: readonly PluginDomainEvent[];
  readonly services: ReadonlyMap<string, unknown>;
  /** 注销历程：每次 destroy 清理期间成功注销的工具名 */
  readonly unregisteredTools: readonly string[];
  /** 移除历程：每次 destroy 清理期间移除的服务键 */
  readonly removedServices: readonly string[];
  /** dispose 调用次数（用于核对重复销毁幂等） */
  readonly disposeCount: number;
  /** disposer 实际执行次数（第二次 dispose 不应再执行清理） */
  readonly cleanupRunCount: number;
  /** 作用域销毁：执行 ctx.effect 收集到的 disposer，重复调用幂等 */
  dispose(): void;
}

/** 按 cordis 口径装载插件扩展 Host 插件，返回可核对的装载回执 */
export function mountPluginHost(options: PluginHostMountOptions = {}): MountedPluginHost {
  const store = options.store ?? createMemoryPluginStore();
  const configuredPort = options.port ?? options.config?.port;
  if (configuredPort !== undefined && !(configuredPort instanceof LocalPluginManagerMock)) {
    throw new TypeError(
      'demo-host 仅支持 LocalPluginManagerMock 端口替身，不支持注入其他 PluginManagerPort 实现',
    );
  }
  const resolvedPort =
    configuredPort instanceof LocalPluginManagerMock
      ? configuredPort
      : new LocalPluginManagerMock(options.seed ?? PLUGIN_DEMO_SEED);
  const tools: ToolDefinitionLike[] = [];
  const logs: string[] = [];
  const events: PluginDomainEvent[] = [];
  const services = new Map<string, unknown>();
  const unregisteredTools: string[] = [];
  const removedServices: string[] = [];
  const disposers: (() => unknown)[] = [];
  let disposeCount = 0;
  let cleanupRunCount = 0;
  const sink: PluginDomainEventSink = { publish: (event) => void events.push(event) };

  const ctx: CordisContextLike = {
    provide(name, service) {
      services.set(name, service);
    },
    removeService(name) {
      if (services.delete(name)) removedServices.push(name);
    },
    tools: {
      register: (tool) => void tools.push(tool),
      unregister: (tool) => {
        const index = tools.indexOf(tool);
        if (index < 0) return;
        tools.splice(index, 1);
        unregisteredTools.push(tool.name);
      },
    },
    logger: { info: (message) => void logs.push(message) },
    emit(_eventName, payload) {
      events.push(payload as PluginDomainEvent);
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
          throw new TypeError('demo-host 只回收同步 disposer：插件扩展插件不产出异步清理');
        }
        disposers.push(cleanup);
        next = body.next();
      }
    },
  };

  const config: PluginExtensionPluginConfig = {
    ...options.config,
    store,
    port: resolvedPort,
  };
  if (options.useContextEmit !== true && config.events === undefined) config.events = sink;
  createPluginExtensionPlugin(config).apply(ctx, options.runtimeConfig);

  return {
    api: services.get(PLUGIN_EXTENSION_SERVICE_KEY) as PluginApi,
    store,
    port: resolvedPort,
    tools,
    logs,
    events,
    services,
    get unregisteredTools() {
      return unregisteredTools;
    },
    get removedServices() {
      return removedServices;
    },
    get disposeCount() {
      return disposeCount;
    },
    get cleanupRunCount() {
      return cleanupRunCount;
    },
    dispose(): void {
      disposeCount += 1;
      const pending = disposers.splice(0);
      for (const dispose of pending) {
        cleanupRunCount += 1;
        dispose();
      }
    },
  };
}
