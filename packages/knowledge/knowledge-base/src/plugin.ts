import {
  EventOnlyKnowledgeBaseBindingPort,
  InMemoryKnowledgeEventSink,
  type CordisContextLike,
  type HostPluginLike,
  type KnowledgeBaseBindingPort,
  type KnowledgeBaseDisabledEvent,
  type KnowledgeDomainEventSink,
} from '@ontology-harness/contracts';
import type { ActorContext } from './dtos/index.js';
import { KnowledgeApi } from './api/knowledge-api.js';
import { createKnowledgeTools } from './api/tools.js';
import type { CredentialCipher } from './contracts/credential-cipher.js';
import type { DataSourceProvider } from './contracts/data-source-provider.js';
import type { IndexProvider } from './contracts/index-provider.js';
import type { ParseProvider } from './contracts/parse-provider.js';
import type { GraphRetrievalProvider, RetrievalProvider } from './contracts/retrieval-provider.js';
import { LocalCredentialCipher } from './integrations/credential-cipher.js';
import { LocalDataSourceProvider } from './integrations/local-data-source-provider.js';
import { LocalVectorIndexProvider } from './integrations/local-index-provider.js';
import { LocalIndexStore } from './integrations/local-index-store.js';
import { LocalParseProvider } from './integrations/local-parse-provider.js';
import { LocalRetrievalProvider } from './integrations/local-retrieval-provider.js';
import { UnavailableGraphRetrievalProvider } from './integrations/unavailable-graph-provider.js';
import { DEFAULT_KNOWLEDGE_DATA_FILE, createJsonFileKnowledgeStore } from './repository/json-file-store.js';
import type { KnowledgeStore } from './repository/repository.js';
import type { ChunkOptions } from './services/chunk-service.js';

export const KNOWLEDGE_PLUGIN_NAME = 'knowledge-base';
export const KNOWLEDGE_SERVICE_KEY = 'knowledgeBase';

/**
 * 宿主服务依赖声明。上游 cordis 按模块导出的 inject 注入服务
 * （官方示例：dsh `packages/skill/tool-skill/src/index.ts` 的 `inject`），
 * 不声明则 ctx.tools 不会被注入，工具注册会静默失效。
 */
export const KNOWLEDGE_PLUGIN_INJECT: readonly string[] = ['tools'];
export const inject = KNOWLEDGE_PLUGIN_INJECT;

/** 默认操作主体：DSH 宿主未传配置时以知识库管理员 + 文档索引器角色执行（yaml/m5） */
export const DEFAULT_KNOWLEDGE_PLUGIN_ACTOR: ActorContext = {
  actorId: 'dsh-host',
  roles: ['ROLE-02', 'ROLE-AUTO-02'],
};

export interface KnowledgePluginConfig {
  /** JSON 文件仓储路径，缺省 data/knowledge-base.json */
  dataFile?: string;
  /** 直接注入仓储（测试用内存仓储） */
  store?: KnowledgeStore;
  actor?: ActorContext;
  events?: KnowledgeDomainEventSink;
  /** 凭据加密口令：缺省读环境变量，仍缺省时生成进程内临时密钥（ephemeral） */
  credentialSecret?: string;
  cipher?: CredentialCipher;
  parseProvider?: ParseProvider;
  indexProvider?: IndexProvider;
  dataSourceProvider?: DataSourceProvider;
  retrievalProvider?: RetrievalProvider;
  /** 图谱增强检索扩展点：缺省不可用实现，检索请求降级普通 RAG */
  graphProvider?: GraphRetrievalProvider;
  /** B-06 知识库侧跨域端口：D4 落地后注入实现，缺省只发事件 */
  bindingPort?: KnowledgeBaseBindingPort;
  chunkOptions?: ChunkOptions;
}

function eventSinkOf(ctx: CordisContextLike, configured?: KnowledgeDomainEventSink): KnowledgeDomainEventSink {
  if (configured) return configured;
  if (ctx.emit) {
    const emit = ctx.emit.bind(ctx);
    return {
      publish(event: KnowledgeBaseDisabledEvent): void {
        emit(event.eventName, event);
      },
    };
  }
  return new InMemoryKnowledgeEventSink();
}

/**
 * Host 插件入口：向 ctx 贡献 knowledgeBase 应用服务并注册 kb_* 工具。
 * 只依赖本地最小 DSH 契约，不修改 DSH 核心（C-01）；未在真实 DSH 运行时中装载验证。
 * 解析/索引/检索/出站拉取/凭据加密均为可替换 provider，缺省本地零外网适配器。
 */
export function createKnowledgePlugin(config: KnowledgePluginConfig = {}): HostPluginLike {
  return {
    name: KNOWLEDGE_PLUGIN_NAME,
    inject: KNOWLEDGE_PLUGIN_INJECT,
    apply(ctx: CordisContextLike, runtimeConfig?: unknown): void {
      const options: KnowledgePluginConfig = {
        ...config,
        ...((runtimeConfig ?? {}) as KnowledgePluginConfig),
      };
      const store = options.store ?? createJsonFileKnowledgeStore(options.dataFile ?? DEFAULT_KNOWLEDGE_DATA_FILE);
      const cipher = options.cipher ?? new LocalCredentialCipher(options.credentialSecret);
      const indexStore = new LocalIndexStore();
      const indexProvider = options.indexProvider ?? new LocalVectorIndexProvider(indexStore);
      const retrievalProvider =
        options.retrievalProvider ??
        new LocalRetrievalProvider(indexStore, (docCode) =>
          store.documents.list().find((doc) => doc.docCode === docCode)?.docType,
        );
      const api = new KnowledgeApi(store, {
        cipher,
        parseProvider: options.parseProvider ?? new LocalParseProvider(),
        indexProvider,
        dataSourceProvider: options.dataSourceProvider ?? new LocalDataSourceProvider(),
        retrievalProvider,
        graphProvider: options.graphProvider ?? new UnavailableGraphRetrievalProvider(),
        bindingPort:
          options.bindingPort ?? new EventOnlyKnowledgeBaseBindingPort(eventSinkOf(ctx, options.events)),
        chunkOptions: options.chunkOptions,
      });
      ctx.provide(KNOWLEDGE_SERVICE_KEY, api);
      const actor = options.actor ?? DEFAULT_KNOWLEDGE_PLUGIN_ACTOR;
      const registry = ctx.tools;
      if (registry) {
        const registered: string[] = [];
        for (const tool of createKnowledgeTools(api, actor)) {
          registry.register(tool);
          registered.push(tool.name);
        }
        // 工具注册回执经宿主 logger 落 stdout，是装载冒烟核对 kb_* 工具的唯一取证来源
        const logger = ctx.logger ?? console;
        logger.info(`${KNOWLEDGE_PLUGIN_NAME}: registered tools: ${registered.join(', ')}`);
      }
    },
  };
}

export const knowledgePlugin: HostPluginLike = createKnowledgePlugin();

export default knowledgePlugin;
