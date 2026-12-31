import {
  EventOnlySkillBindingPort,
  InMemorySkillEventSink,
  ONTOLOGY_SKILL_PROVIDER_NAME,
  type CordisContextLike,
  type HostPluginLike,
  type SkillBindingPort,
  type SkillBindingQueryPort,
  type SkillDomainEvent,
  type SkillDomainEventSink,
} from '@ontology-harness/contracts';
import type { ActorContext } from './dtos/index.js';
import { SkillApi } from './api/skill-api.js';
import { createSkillTools } from './api/tools.js';
import { createSkillCatalogSignal } from './integrations/skill-catalog.js';
import { registerOntologySkillProvider } from './integrations/skill-provider.js';
import { DEFAULT_SKILL_DATA_FILE, createJsonFileSkillStore } from './repository/json-file-store.js';
import type { SkillStore } from './repository/repository.js';
import { discoverableSkillEntries } from './services/support.js';

export const SKILL_PLUGIN_NAME = 'skill-management';
export const SKILL_SERVICE_KEY = 'skillsManagement';

/**
 * 宿主服务依赖声明。上游 cordis 按模块导出的 inject 注入服务
 * （官方口径：dsh `packages/skill/tool-skill` inject ['agents','tools','skills','workingDirectory']、
 * `packages/skill/skill-filesystem` inject ['skills']）；不声明则 ctx.tools / ctx.skills
 * 不会被注入，工具与 provider 注册会静默失效。
 */
export const SKILL_PLUGIN_INJECT: readonly string[] = ['tools', 'skills'];
export const inject = SKILL_PLUGIN_INJECT;

/** 默认操作主体：DSH 宿主未传配置时以技能管理员 + 应用装配器角色执行（yaml/m5 ROLE-03 / ROLE-AUTO-03） */
export const DEFAULT_SKILL_PLUGIN_ACTOR: ActorContext = {
  actorId: 'dsh-host',
  roles: ['ROLE-03', 'ROLE-AUTO-03'],
};

export interface SkillPluginConfig {
  /** JSON 文件仓储路径，缺省 data/skill-management.json */
  dataFile?: string;
  /** 直接注入仓储（测试用内存仓储） */
  store?: SkillStore;
  actor?: ActorContext;
  events?: SkillDomainEventSink;
  /** B-06 技能侧跨域端口（LJ-08）：D4 落地后注入实现，缺省只发事件 */
  bindingPort?: SkillBindingPort;
  /** D4 应用能力绑定只读端口（R-02 / REP-03）：缺省空列表 */
  skillBindingQueryPort?: SkillBindingQueryPort;
}

function eventSinkOf(ctx: CordisContextLike, configured?: SkillDomainEventSink): SkillDomainEventSink {
  if (configured) return configured;
  if (ctx.emit) {
    const emit = ctx.emit.bind(ctx);
    return {
      publish(event: SkillDomainEvent): void {
        emit(event.eventName, event);
      },
    };
  }
  return new InMemorySkillEventSink();
}

/**
 * Host 插件入口：向 ctx 贡献 skillsManagement 应用服务、注册 skill_* 工具，
 * 并向 ctx.skills 注册本项目唯一的自定义 SkillProvider（rank 350，变更即 control.invalidate()）。
 * 只依赖本地最小 DSH 契约，不修改 DSH 核心（C-01）；未在真实 DSH 运行时中装载验证。
 */
export function createSkillPlugin(config: SkillPluginConfig = {}): HostPluginLike {
  return {
    name: SKILL_PLUGIN_NAME,
    inject: SKILL_PLUGIN_INJECT,
    apply(ctx: CordisContextLike, runtimeConfig?: unknown): void {
      const options: SkillPluginConfig = {
        ...config,
        ...((runtimeConfig ?? {}) as SkillPluginConfig),
      };
      const store = options.store ?? createJsonFileSkillStore(options.dataFile ?? DEFAULT_SKILL_DATA_FILE);
      const events = eventSinkOf(ctx, options.events);
      const catalogSignal = createSkillCatalogSignal();
      const api = new SkillApi(store, {
        bindingPort: options.bindingPort ?? new EventOnlySkillBindingPort(events),
        bindingQueryPort: options.skillBindingQueryPort,
        events,
        catalogSignal,
      });
      ctx.provide(SKILL_SERVICE_KEY, api);
      const actor = options.actor ?? DEFAULT_SKILL_PLUGIN_ACTOR;
      const logger = ctx.logger ?? console;
      const registry = ctx.tools;
      if (registry) {
        const registered: string[] = [];
        for (const tool of createSkillTools(api, actor)) {
          registry.register(tool);
          registered.push(tool.name);
        }
        // 工具注册回执经宿主 logger 落 stdout，是装载冒烟核对 skill_* 工具的唯一取证来源
        logger.info(`${SKILL_PLUGIN_NAME}: registered tools: ${registered.join(', ')}`);
      }
      const skills = ctx.skills;
      if (skills) {
        const dispose = registerOntologySkillProvider(skills, () => discoverableSkillEntries(store), catalogSignal);
        // 作用域销毁时注销 provider 注册并退订目录信号（上游 ctx.effect 口径）
        if (ctx.effect) {
          ctx.effect(function* () {
            yield dispose;
          }, `${SKILL_PLUGIN_NAME} skill provider`);
        }
        logger.info(`${SKILL_PLUGIN_NAME}: registered skill provider: ${ONTOLOGY_SKILL_PROVIDER_NAME}`);
      }
    },
  };
}

export const skillPlugin: HostPluginLike = createSkillPlugin();

export default skillPlugin;