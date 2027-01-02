import type {
  CordisContextLike,
  GovernanceAppBindingReadPort,
  GovernanceOntologyReadPort,
  GovernanceRefusalReadPort,
  HostPluginLike,
  KnowledgeFreshnessReadPort,
} from '@ontology-harness/contracts';
import type { ActorContext } from './dtos/index.js';
import { GovernanceApi, type GovernanceApiDeps } from './api/governance-api.js';
import { GovernanceRemoteController } from './api/remote.js';
import { createGovernanceTools } from './api/tools.js';
import { DEFAULT_GOVERNANCE_DATA_FILE, createJsonFileGovernanceStore } from './repository/json-file-store.js';
import type { GovernanceStore } from './repository/repository.js';

export const GOVERNANCE_PLUGIN_NAME = 'governance-observability';
export const GOVERNANCE_SERVICE_KEY = 'governanceObservability';

/** 宿主服务依赖声明：上游 cordis 按模块导出 inject 注入 tools 注册表 */
export const GOVERNANCE_PLUGIN_INJECT: readonly string[] = ['tools'];
export const inject = GOVERNANCE_PLUGIN_INJECT;

/** 默认操作主体：知识库管理员经增补台账拥有 PERM-GOV-01..04 */
export const DEFAULT_GOVERNANCE_PLUGIN_ACTOR: ActorContext = {
  actorId: 'dsh-host',
  roles: ['ROLE-02'],
};

export interface GovernancePluginConfig {
  /** JSON 文件仓储路径，缺省 data/governance-observability.json */
  dataFile?: string;
  /** 直接注入仓储（测试用内存仓储） */
  store?: GovernanceStore;
  actor?: ActorContext;
  /** D1 本体只读端口（由组合根注入 ontology-modeling 的 GovernanceOntologyReadAdapter） */
  ontologyPort?: GovernanceOntologyReadPort;
  /** D2 知识保鲜只读端口（由组合根注入 knowledge-base 的 KnowledgeFreshnessAdapter） */
  freshnessPort?: KnowledgeFreshnessReadPort;
  /** D4 应用绑定只读端口：缺省不可用适配器，受影响应用数诚实记 0 */
  appBindingPort?: GovernanceAppBindingReadPort;
  /** D4/D5 拒答策略只读端口：缺省不可用适配器，拒答次数诚实记 0 */
  refusalPort?: GovernanceRefusalReadPort;
}

/**
 * Host 插件入口：向 ctx 贡献 governanceObservability 应用服务并注册 gov_* 工具。
 * 只通过 contracts 端口消费 D1/D2 数据，不直接 import 其它域内部实现（C-03）。
 */
export function createGovernancePlugin(config: GovernancePluginConfig = {}): HostPluginLike {
  return {
    name: GOVERNANCE_PLUGIN_NAME,
    inject: GOVERNANCE_PLUGIN_INJECT,
    apply(ctx: CordisContextLike, runtimeConfig?: unknown): void {
      const options: GovernancePluginConfig = {
        ...config,
        ...((runtimeConfig ?? {}) as GovernancePluginConfig),
      };
      const store =
        options.store ?? createJsonFileGovernanceStore(options.dataFile ?? DEFAULT_GOVERNANCE_DATA_FILE);
      const deps: GovernanceApiDeps = {
        ...(options.ontologyPort === undefined ? {} : { ontologyPort: options.ontologyPort }),
        ...(options.freshnessPort === undefined ? {} : { freshnessPort: options.freshnessPort }),
        ...(options.appBindingPort === undefined ? {} : { appBindingPort: options.appBindingPort }),
        ...(options.refusalPort === undefined ? {} : { refusalPort: options.refusalPort }),
      };
      const api = new GovernanceApi(store, deps);
      ctx.provide(GOVERNANCE_SERVICE_KEY, api);
      const pluginHost = ctx as unknown as { plugin?: (plugin: unknown, config?: unknown) => unknown };
      pluginHost.plugin?.(GovernanceRemoteController, { api });
      const actor = options.actor ?? DEFAULT_GOVERNANCE_PLUGIN_ACTOR;
      const registry = ctx.tools;
      if (registry) {
        const registered: string[] = [];
        for (const tool of createGovernanceTools(api, actor)) {
          registry.register(tool);
          registered.push(tool.name);
        }
        const logger = ctx.logger ?? console;
        logger.info(`${GOVERNANCE_PLUGIN_NAME}: registered tools: ${registered.join(', ')}`);
      }
    },
  };
}

export const governancePlugin: HostPluginLike = createGovernancePlugin();

export default governancePlugin;
