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
import { createOntologyTools } from './api/tools.js';
import { DEFAULT_DATA_FILE, createJsonFileStore } from './repository/json-file-store.js';
import type { OntologyStore } from './repository/repository.js';

export const ONTOLOGY_PLUGIN_NAME = 'ontology-modeling';
export const ONTOLOGY_SERVICE_KEY = 'ontology';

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
 * 只依赖本地最小 DSH 契约，不修改 DSH 核心（C-01）；未在真实 DSH 运行时中装载验证。
 */
export function createOntologyPlugin(config: OntologyPluginConfig = {}): HostPluginLike {
  return {
    name: ONTOLOGY_PLUGIN_NAME,
    apply(ctx: CordisContextLike, runtimeConfig?: unknown): void {
      const options: OntologyPluginConfig = {
        ...config,
        ...((runtimeConfig ?? {}) as OntologyPluginConfig),
      };
      const store = options.store ?? createJsonFileStore(options.dataFile ?? DEFAULT_DATA_FILE);
      const api = new OntologyApi(store, eventSinkOf(ctx, options.events), options.agentAppPort);
      ctx.provide(ONTOLOGY_SERVICE_KEY, api);
      const actor = options.actor ?? DEFAULT_PLUGIN_ACTOR;
      for (const tool of createOntologyTools(api, actor)) {
        ctx.tools?.register(tool);
      }
    },
  };
}

export const ontologyPlugin: HostPluginLike = createOntologyPlugin();

export default ontologyPlugin;