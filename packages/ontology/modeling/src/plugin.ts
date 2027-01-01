import {
  InMemoryEventSink,
  type AgentAppBindingPort,
  type CordisContextLike,
  type DomainEventSink,
  type HostPluginLike,
  type OntologyReleaseInvalidatedEvent,
} from '@ontology-harness/contracts';
import type { ActorContext } from './dtos/index.js';
import { OntologyApi } from './api/ontology-api.js';
import { OntologyRemoteController } from './api/remote.js';
import { createOntologyTools } from './api/tools.js';
import { DEFAULT_DATA_FILE, createJsonFileStore } from './repository/json-file-store.js';
import type { OntologyStore } from './repository/repository.js';

export const ONTOLOGY_PLUGIN_NAME = 'ontology-modeling';
export const ONTOLOGY_SERVICE_KEY = 'ontology';

/**
 * 宿主服务依赖声明。上游 cordis 按模块导出的 inject 注入服务
 * （官方示例：dsh `packages/skill/tool-skill/src/index.ts` 的 `inject`），
 * 不声明则 ctx.tools 不会被注入，工具注册会静默失效。
 */
export const ONTOLOGY_PLUGIN_INJECT: readonly string[] = ['tools'];
export const inject = ONTOLOGY_PLUGIN_INJECT;
export const name = ONTOLOGY_PLUGIN_NAME;

/** 默认操作主体：DSH 宿主未传配置时以本体建模师角色执行（ROLE-01，yaml/m5） */
export const DEFAULT_PLUGIN_ACTOR: ActorContext = { actorId: 'dsh-host', roles: ['ROLE-01'] };

export interface OntologyPluginConfig {
  /** JSON 文件仓储路径，缺省 data/ontology-harness.json */
  dataFile?: string;
  /** 直接注入仓储（测试用内存仓储） */
  store?: OntologyStore;
  actor?: ActorContext;
  events?: DomainEventSink;
  /** B-06 跨域端口：D4 落地后注入实现，缺省只发既有事件 */
  agentAppPort?: AgentAppBindingPort;
}

function eventSinkOf(ctx: CordisContextLike, configured?: DomainEventSink): DomainEventSink {
  if (configured) return configured;
  if (ctx.emit) {
    const emit = ctx.emit.bind(ctx);
    return {
      publish(event: OntologyReleaseInvalidatedEvent): void {
        emit(event.eventName, event);
      },
    };
  }
  return new InMemoryEventSink();
}

/**
 * Host 插件入口：向 ctx 贡献 ontology 应用服务并注册 ontology_* 工具。
 * 只依赖本地最小 DSH 契约，不修改 DSH 核心（C-01）。
 */
export function createOntologyPlugin(config: OntologyPluginConfig = {}): HostPluginLike {
  return {
    name: ONTOLOGY_PLUGIN_NAME,
    inject: ONTOLOGY_PLUGIN_INJECT,
    apply(ctx: CordisContextLike, runtimeConfig?: unknown): void {
      const options: OntologyPluginConfig = {
        ...config,
        ...((runtimeConfig ?? {}) as OntologyPluginConfig),
      };
      const store = options.store ?? createJsonFileStore(options.dataFile ?? DEFAULT_DATA_FILE);
      const api = new OntologyApi(store, eventSinkOf(ctx, options.events), options.agentAppPort);
      ctx.provide(ONTOLOGY_SERVICE_KEY, api);
      const pluginHost = ctx as unknown as { plugin?: (plugin: unknown, config?: unknown) => unknown };
      pluginHost.plugin?.(OntologyRemoteController, { api });
      const registry = ctx.tools;
      if (!registry) {
        throw new Error(
          `${ONTOLOGY_PLUGIN_NAME}: 宿主未注入 tools 服务（inject: ${JSON.stringify(ONTOLOGY_PLUGIN_INJECT)}），ontology_* 工具无法注册`,
        );
      }
      const actor = options.actor ?? DEFAULT_PLUGIN_ACTOR;
      const registered: string[] = [];
      for (const tool of createOntologyTools(api, actor)) {
        registry.register(tool);
        registered.push(tool.name);
      }
      const logger = ctx.logger ?? console;
      logger.info(`${ONTOLOGY_PLUGIN_NAME}: registered tools: ${registered.join(', ')}`);
    },
  };
}

export const ontologyPlugin: HostPluginLike = createOntologyPlugin();

export const apply = ontologyPlugin.apply;

export default ontologyPlugin;