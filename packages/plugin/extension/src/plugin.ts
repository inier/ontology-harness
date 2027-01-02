import {
  InMemoryPluginEventSink,
  type CordisContextLike,
  type HostPluginLike,
  type PluginDomainEvent,
  type PluginDomainEventSink,
  type PluginManagerPort,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import type { ActorContext } from './dtos/index.js';
import { PluginApi } from './api/plugin-api.js';
import { createPluginTools } from './api/tools.js';
import { LocalPluginManagerMock } from './integrations/plugin-manager-mock.js';
import { DEFAULT_PLUGIN_DATA_FILE, createJsonFilePluginStore } from './repository/json-file-store.js';
import type { PluginStore } from './repository/repository.js';

export const PLUGIN_EXTENSION_PLUGIN_NAME = 'plugin-extension';
export const PLUGIN_EXTENSION_SERVICE_KEY = 'pluginExtension';

/**
 * 宿主服务依赖声明。上游 cordis 按模块导出的 inject 注入服务
 * （官方口径：dsh `packages/skill/tool-skill` inject ['agents','tools','skills','workingDirectory']）；
 * 本插件只注册 plugin_* 工具，不修改 DSH 核心（C-01）。
 */
export const PLUGIN_EXTENSION_PLUGIN_INJECT: readonly string[] = ['tools'];
export const inject = PLUGIN_EXTENSION_PLUGIN_INJECT;

/** 默认操作主体：DSH 宿主未传配置时以平台管理员 + 插件装载器角色执行（yaml/m5 ROLE-05 / ROLE-AUTO-04） */
export const DEFAULT_PLUGIN_PLUGIN_ACTOR: ActorContext = {
  actorId: 'dsh-host',
  roles: ['ROLE-05', 'ROLE-AUTO-04'],
};

export interface PluginExtensionPluginConfig {
  /** JSON 文件仓储路径，缺省 data/plugin-extension.json */
  dataFile?: string;
  /** 直接注入仓储（测试用内存仓储） */
  store?: PluginStore;
  actor?: ActorContext;
  events?: PluginDomainEventSink;
  /** DSH plugin-manager 桥接端口；缺省本地 mock 适配器（真实桥接见 Slice 8） */
  port?: PluginManagerPort;
}

function eventSinkOf(ctx: CordisContextLike, configured?: PluginDomainEventSink): PluginDomainEventSink {
  if (configured) return configured;
  if (ctx.emit) {
    const emit = ctx.emit.bind(ctx);
    return {
      publish(event: PluginDomainEvent): void {
        emit(event.eventName, event);
      },
    };
  }
  return new InMemoryPluginEventSink();
}

/**
 * Host 插件入口：向 ctx 提供 pluginExtension 应用服务并注册 plugin_* 工具。
 * 只依赖本地最小 DSH 契约，不修改 DSH 核心（C-01）；未在真实 DSH 运行时中装载验证。
 */
export function createPluginExtensionPlugin(config: PluginExtensionPluginConfig = {}): HostPluginLike {
  return {
    name: PLUGIN_EXTENSION_PLUGIN_NAME,
    inject: PLUGIN_EXTENSION_PLUGIN_INJECT,
    apply(ctx: CordisContextLike, runtimeConfig?: unknown): void {
      const options: PluginExtensionPluginConfig = {
        ...config,
        ...((runtimeConfig ?? {}) as PluginExtensionPluginConfig),
      };
      const store = options.store ?? createJsonFilePluginStore(options.dataFile ?? DEFAULT_PLUGIN_DATA_FILE);
      const events = eventSinkOf(ctx, options.events);
      const api = new PluginApi(store, {
        events,
        port: options.port ?? new LocalPluginManagerMock(),
      });
      ctx.provide(PLUGIN_EXTENSION_SERVICE_KEY, api);
      const actor = options.actor ?? DEFAULT_PLUGIN_PLUGIN_ACTOR;
      const logger = ctx.logger ?? console;
      const registry = ctx.tools;
      const registeredTools: ToolDefinitionLike[] = [];
      if (registry) {
        for (const tool of createPluginTools(api, actor)) {
          registry.register(tool);
          registeredTools.push(tool);
        }
        // 工具注册回执经宿主 logger 落 stdout，是装载冒烟核对 plugin_* 工具的唯一取证来源
        logger.info(
          `${PLUGIN_EXTENSION_PLUGIN_NAME}: registered tools: ${registeredTools.map((tool) => tool.name).join(', ')}`,
        );
      }
      let disposed = false;
      const cleanup = (): void => {
        if (disposed) return;
        disposed = true;
        if (registry?.unregister) {
          for (const tool of registeredTools) registry.unregister(tool);
        }
        ctx.removeService?.(PLUGIN_EXTENSION_SERVICE_KEY);
      };
      if (ctx.effect) {
        ctx.effect(function* () {
          yield cleanup;
        }, `${PLUGIN_EXTENSION_PLUGIN_NAME}: unregister tools and remove service`);
      }
    },
  };
}

export const pluginExtensionPlugin: HostPluginLike = createPluginExtensionPlugin();

export default pluginExtensionPlugin;
