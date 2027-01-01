import {
  DSH_SKILLS_CHANGE_EVENT,
  EventOnlySkillBindingPort,
  isDshSkillName,
  type CordisContextLike,
  type InvalidateSkillBindingsCommand,
  type InvalidateSkillBindingsOutcome,
  type SkillBindingQueryPort,
  type SkillBindingView,
  type SkillCandidateLike,
  type SkillDefinitionLike,
  type SkillDomainEvent,
  type SkillDomainEventSink,
  type SkillLookupOptionsLike,
  type SkillProviderControlLike,
  type SkillProviderLike,
  type SkillProviderObservationLike,
  type SkillRegistryLike,
  type SkillSummaryLike,
  type ToolDefinitionLike,
} from '@ontology-harness/contracts';
import {
  SKILL_SERVICE_KEY,
  SkillApi,
  createMemorySkillStore,
  createSkillPlugin,
  type SkillPluginConfig,
  type SkillStore,
} from '@ontology-harness/skill-management';

/**
 * 组合包演示用的最小宿主替身：`ctx.provide` / `ctx.tools` / `ctx.skills` / `ctx.logger` /
 * `ctx.emit` / `ctx.effect` 六个本项目用到的 cordis 面。
 *
 * 真实 DSH 运行时未引入（rc.2 要求 Node ≥ 24.22.3，本胶囊运行时不满足），
 * 因此这里只提供契约级装载证据，不冒充真机装载结论。
 */

interface Registration {
  readonly provider: SkillProviderLike;
  readonly order: number;
}

interface IndexedCandidate {
  readonly candidate: SkillCandidateLike;
  readonly registration: Registration;
  readonly localOrder: number;
}

class DemoRegistryError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'DemoRegistryError';
  }
}

function invalidDefinition(message: string): DemoRegistryError {
  return new DemoRegistryError(message, 'SKILL_INVALID_DEFINITION');
}

function validateCandidate(candidate: SkillCandidateLike, providerName: string): void {
  const subject = `skill provider "${providerName}" skill "${String(candidate.name)}"`;
  if (typeof candidate.name !== 'string' || !isDshSkillName(candidate.name)) {
    throw invalidDefinition(`${subject} has an invalid name`);
  }
  if (typeof candidate.description !== 'string' || candidate.description.length === 0) {
    throw invalidDefinition(`${subject} has no description`);
  }
  if (typeof candidate.rank !== 'number' || !Number.isFinite(candidate.rank)) {
    throw invalidDefinition(`${subject} has an invalid rank`);
  }
  if (candidate.provider !== providerName) {
    throw invalidDefinition(`${subject} belongs to another provider`);
  }
  const invocation = candidate.invocation as unknown as Record<string, unknown> | undefined;
  if (
    typeof invocation?.['modelInvocable'] !== 'boolean' ||
    typeof invocation?.['userInvocable'] !== 'boolean'
  ) {
    throw invalidDefinition(`${subject} has a non-boolean invocation policy`);
  }
}

function normalizeObservation(
  output: readonly SkillCandidateLike[] | SkillProviderObservationLike,
): SkillProviderObservationLike {
  if (Array.isArray(output)) return { candidates: output, complete: true };
  const observation = output as Partial<SkillProviderObservationLike>;
  if (!Array.isArray(observation.candidates) || typeof observation.complete !== 'boolean') {
    throw invalidDefinition('skill provider list() must return candidates or an observation');
  }
  return { candidates: observation.candidates, complete: observation.complete };
}

/**
 * rc.2 `ctx.skills` 关键宿主行为的演示替身：同步 create(control)、保留名 runtime 拒绝、
 * invalidate 失效缓存并广播 skills/change、disposer 注销并 abort、
 * 候选校验、同名合并（rank 升序 → 注册顺序 → provider 内顺序）、按 revision 缓存目录。
 */
export class DemoSkillRegistry implements SkillRegistryLike {
  readonly changeEvents: string[] = [];
  invalidateCount = 0;
  collectCount = 0;
  revision = 0;

  private readonly providers = new Map<string, Registration>();
  private nextOrder = 0;
  private cache: { revision: number; winners: IndexedCandidate[] } | undefined;

  registerProvider(create: (control: SkillProviderControlLike) => SkillProviderLike): () => void {
    const lifecycle = new AbortController();
    let registration: Registration | undefined;
    const control: SkillProviderControlLike = {
      signal: lifecycle.signal,
      invalidate: () => {
        const active = registration;
        if (active !== undefined && this.providers.get(active.provider.name)?.provider === active.provider) {
          this.invalidateCount += 1;
          this.revision += 1;
          this.cache = undefined;
          this.changeEvents.push(DSH_SKILLS_CHANGE_EVENT);
        }
      },
    };
    try {
      const provider = create(control);
      if (provider.name === 'runtime') {
        throw new Error('"runtime" is reserved for runtime skill registrations');
      }
      const inserted: Registration = { provider, order: this.nextOrder };
      this.nextOrder += 1;
      this.providers.set(provider.name, inserted);
      registration = inserted;
      this.revision += 1;
      this.cache = undefined;
      return () => {
        registration = undefined;
        if (this.providers.get(provider.name)?.provider === provider) this.providers.delete(provider.name);
        this.revision += 1;
        this.cache = undefined;
        lifecycle.abort(new Error(`skill provider "${provider.name}" disposed`));
      };
    } catch (error) {
      lifecycle.abort(error);
      throw error;
    }
  }

  private async collect(options: SkillLookupOptionsLike): Promise<IndexedCandidate[]> {
    this.collectCount += 1;
    const indexed: IndexedCandidate[] = [];
    for (const registration of [...this.providers.values()].sort((left, right) => left.order - right.order)) {
      const observation = normalizeObservation(await registration.provider.list(options));
      let localOrder = 0;
      for (const candidate of observation.candidates) {
        validateCandidate(candidate, registration.provider.name);
        indexed.push({ candidate, registration, localOrder });
        localOrder += 1;
      }
    }
    return indexed.sort(
      (left, right) =>
        left.candidate.rank - right.candidate.rank ||
        left.registration.order - right.registration.order ||
        left.localOrder - right.localOrder,
    );
  }

  private async winners(options: SkillLookupOptionsLike): Promise<IndexedCandidate[]> {
    if (this.cache?.revision === this.revision) return this.cache.winners;
    const seen = new Set<string>();
    const winners: IndexedCandidate[] = [];
    for (const entry of await this.collect(options)) {
      if (seen.has(entry.candidate.name)) continue;
      seen.add(entry.candidate.name);
      winners.push(entry);
    }
    this.cache = { revision: this.revision, winners };
    return winners;
  }

  async list(options: SkillLookupOptionsLike = {}): Promise<readonly SkillSummaryLike[]> {
    const winners = await this.winners(options);
    return winners
      .map((entry) => {
        const { rank: _rank, locator: _locator, metadata: _metadata, ...summary } = entry.candidate;
        return summary;
      })
      .sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  }

  async get(name: string, options: SkillLookupOptionsLike = {}): Promise<SkillDefinitionLike | undefined> {
    const entry = (await this.winners(options)).find((item) => item.candidate.name === name);
    if (entry === undefined) return undefined;
    return entry.registration.provider.get(entry.candidate, options);
  }

  /** 演示辅助：胜出候选（含 rank/locator/metadata），list() 的摘要视图会剥掉这些字段 */
  async candidates(options: SkillLookupOptionsLike = {}): Promise<readonly SkillCandidateLike[]> {
    return (await this.winners(options)).map((entry) => entry.candidate);
  }

  /** 演示辅助：登记外部 provider（如上游 filesystem 半区），用于核对 rank 合并 precedence */
  registerStubProvider(provider: SkillProviderLike): () => void {
    return this.registerProvider(() => provider);
  }

  providerNames(): string[] {
    return [...this.providers.keys()];
  }
}

/**
 * D4 应用能力绑定只读端口的**演示桩**：绑定数据由演示显式设置，可切换有效/失效/需重新发布，
 * 用于核对 R-02 两条阻断分支与 REP-03 绑定统计。真实绑定落库属 Slice 6，本桩不写任何应用状态。
 */
export class DemoSkillBindingQueryPort implements SkillBindingQueryPort {
  private bindings: readonly SkillBindingView[] = [];

  set(bindings: readonly SkillBindingView[]): void {
    this.bindings = [...bindings];
  }

  listSkillBindings(skillCode: string): readonly SkillBindingView[] {
    return this.bindings.filter(
      (binding) => binding.bindingType === '技能' && binding.bindingTargetKey === skillCode,
    );
  }

  listAllSkillBindings(): readonly SkillBindingView[] {
    return this.bindings;
  }
}

/**
 * B-06 写侧端口的**演示桩**：沿用默认端口发 SKILL_DISABLED 事件，
 * 再按桩内有效绑定条数回传计数，证明组合根注入的端口确实被 FUNC-15 调用。
 * 不实现 R-04、不落库应用能力绑定、不改应用状态（D4 属 Slice 6）。
 */
export class DemoSkillBindingPort extends EventOnlySkillBindingPort {
  constructor(
    private readonly query: DemoSkillBindingQueryPort,
    events?: SkillDomainEventSink,
  ) {
    super(events);
  }

  override invalidateSkillBindings(command: InvalidateSkillBindingsCommand): InvalidateSkillBindingsOutcome {
    super.invalidateSkillBindings(command);
    const valid = this.query
      .listSkillBindings(command.skillCode)
      .filter((binding) => binding.bindingStatus === '有效');
    return {
      skillCode: command.skillCode,
      invalidatedBindingCount: valid.length,
      markedAppCodes: [...new Set(valid.map((binding) => binding.appCode))].sort(),
    };
  }
}

export interface SkillHostMountOptions {
  readonly store?: SkillStore;
  /** 组合期配置（createSkillPlugin 入参） */
  readonly config?: SkillPluginConfig;
  /** 运行期配置（cordis.patch.yml 行内 config，apply 第二参） */
  readonly runtimeConfig?: SkillPluginConfig;
  /** true 时不注入 events，改走 ctx.emit 适配，核对宿主事件通道 */
  readonly useContextEmit?: boolean;
}

export interface MountedSkillHost {
  readonly api: SkillApi;
  readonly store: SkillStore;
  readonly registry: DemoSkillRegistry;
  readonly tools: readonly ToolDefinitionLike[];
  readonly logs: readonly string[];
  readonly events: readonly SkillDomainEvent[];
  readonly services: ReadonlyMap<string, unknown>;
  /** 作用域销毁：执行 ctx.effect 收集到的 disposer */
  dispose(): void;
}

/** 按 cordis 口径装载技能管理 Host 插件，返回可核对的装载回执 */
export function mountSkillHost(options: SkillHostMountOptions = {}): MountedSkillHost {
  const store = options.store ?? createMemorySkillStore();
  const registry = new DemoSkillRegistry();
  const tools: ToolDefinitionLike[] = [];
  const logs: string[] = [];
  const events: SkillDomainEvent[] = [];
  const services = new Map<string, unknown>();
  const disposers: (() => unknown)[] = [];
  const sink: SkillDomainEventSink = { publish: (event) => void events.push(event) };

  const ctx: CordisContextLike = {
    provide(name, service) {
      services.set(name, service);
    },
    tools: { register: (tool) => void tools.push(tool) },
    skills: registry,
    logger: { info: (message) => void logs.push(message) },
    emit(_eventName, payload) {
      events.push(payload as SkillDomainEvent);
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
          throw new TypeError('demo-host 只回收同步 disposer：技能管理插件不产出异步清理');
        }
        disposers.push(cleanup);
        next = body.next();
      }
    },
  };

  const config: SkillPluginConfig = { ...options.config, store };
  if (options.useContextEmit !== true && config.events === undefined) config.events = sink;
  createSkillPlugin(config).apply(ctx, options.runtimeConfig);

  return {
    api: services.get(SKILL_SERVICE_KEY) as SkillApi,
    store,
    registry,
    tools,
    logs,
    events,
    services,
    dispose(): void {
      for (const dispose of disposers) dispose();
    },
  };
}

/** 上游 filesystem provider 的最小替身：固定 rank 与同名技能，用于合并 precedence 核对 */
export function stubFilesystemProvider(
  rank: number,
  skills: readonly { name: string; description: string }[],
): SkillProviderLike {
  const providerName = `filesystem-${rank}`;
  return {
    name: providerName,
    async list() {
      return skills.map((skill) => ({
        ...skill,
        invocation: { modelInvocable: true, userInvocable: true },
        source: 'project-dsh',
        provider: providerName,
        rank,
        locator: { path: `/demo/${skill.name}/SKILL.md` },
      }));
    },
    async get(candidate: SkillCandidateLike) {
      return {
        name: candidate.name,
        description: candidate.description,
        invocation: candidate.invocation,
        source: candidate.source,
        provider: candidate.provider,
        content: `# ${candidate.name}\n\nfilesystem body`,
      };
    },
  };
}