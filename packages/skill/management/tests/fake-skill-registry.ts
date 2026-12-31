import {
  DSH_SKILLS_CHANGE_EVENT,
  isDshSkillName,
  type SkillCandidateLike,
  type SkillDefinitionLike,
  type SkillLookupOptionsLike,
  type SkillProviderControlLike,
  type SkillProviderLike,
  type SkillProviderObservationLike,
  type SkillRegistryLike,
  type SkillSummaryLike,
} from '@ontology-harness/contracts';

/**
 * rc.2 口径的 `ctx.skills` 测试替身（只读核对 @deepseek-ai/dsh-skill@0.4.0-rc.2 后手写）。
 *
 * 复刻的关键宿主行为：
 *   - registerProvider 同步调用 create(control)，保留名 `runtime` 抛错并 abort 生命周期
 *   - control.invalidate() 仅在该注册仍存活且 provider 未被替换时失效缓存并广播 skills/change
 *   - disposer 移除注册并 abort control.signal
 *   - list/get 异步；list 结果按 {candidates,complete} 观测归一化，非数组/非观测对象抛 SKILL_INVALID_DEFINITION
 *   - 候选校验（名称语法、描述非空、rank 有限、provider 自洽、path 字符串、invocation 双布尔）
 *   - 同名合并：rank 升序 → 注册顺序 → provider 内顺序，首个胜出
 *   - 目录按 revision 缓存，invalidate 后重新采集
 */

const RUNTIME_PROVIDER = 'runtime';

export class FakeSkillRegistryError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'FakeSkillRegistryError';
  }
}

interface Registration {
  readonly provider: SkillProviderLike;
  readonly order: number;
}

interface IndexedCandidate {
  readonly candidate: SkillCandidateLike;
  readonly registration: Registration;
  readonly localOrder: number;
}

function invalidDefinition(message: string): FakeSkillRegistryError {
  return new FakeSkillRegistryError(message, 'SKILL_INVALID_DEFINITION');
}

function normalizeObservation(
  output: readonly SkillCandidateLike[] | SkillProviderObservationLike,
  providerName: string,
): SkillProviderObservationLike {
  if (Array.isArray(output)) return { candidates: output, complete: true };
  const observation = output as Partial<SkillProviderObservationLike>;
  if (!Array.isArray(observation.candidates) || typeof observation.complete !== 'boolean') {
    throw invalidDefinition(
      `skill provider "${providerName}" list() must return an array or { candidates, complete } observation`,
    );
  }
  return { candidates: observation.candidates, complete: observation.complete };
}

function validateInvocation(invocation: unknown, subject: string): void {
  if (typeof invocation !== 'object' || invocation === null) {
    throw invalidDefinition(`${subject} with a non-object invocation policy`);
  }
  const policy = invocation as Record<string, unknown>;
  if (typeof policy['modelInvocable'] !== 'boolean') {
    throw invalidDefinition(`${subject} with a non-boolean invocation.modelInvocable`);
  }
  if (typeof policy['userInvocable'] !== 'boolean') {
    throw invalidDefinition(`${subject} with a non-boolean invocation.userInvocable`);
  }
}

function validateCandidate(candidate: SkillCandidateLike, providerName: string): void {
  const subject = `skill provider "${providerName}"`;
  if (typeof candidate.name !== 'string') {
    throw invalidDefinition(`${subject} returned a non-string skill name`);
  }
  if (!isDshSkillName(candidate.name)) {
    throw invalidDefinition(`${subject} returned invalid skill name "${candidate.name}"`);
  }
  if (typeof candidate.description !== 'string' || candidate.description.length === 0) {
    throw invalidDefinition(`${subject} returned skill "${candidate.name}" without a description`);
  }
  if (candidate.whenToUse !== undefined && typeof candidate.whenToUse !== 'string') {
    throw invalidDefinition(`${subject} returned skill "${candidate.name}" with a non-string whenToUse`);
  }
  if (typeof candidate.source !== 'string') {
    throw invalidDefinition(`${subject} returned skill "${candidate.name}" with a non-string source`);
  }
  if (typeof candidate.rank !== 'number' || !Number.isFinite(candidate.rank)) {
    throw invalidDefinition(`${subject} returned skill "${candidate.name}" with an invalid rank`);
  }
  if (candidate.provider !== providerName) {
    throw invalidDefinition(`${subject} returned skill "${candidate.name}" for provider "${candidate.provider}"`);
  }
  if (candidate.path !== undefined && typeof candidate.path !== 'string') {
    throw invalidDefinition(`${subject} returned skill "${candidate.name}" with a non-string path`);
  }
  validateInvocation(candidate.invocation, `${subject} returned skill "${candidate.name}"`);
}

function validateDefinition(definition: SkillDefinitionLike, providerName: string): void {
  if (typeof definition.content !== 'string') {
    throw invalidDefinition(`skill provider "${providerName}" loaded skill "${definition.name}" without content`);
  }
  if (typeof definition.description !== 'string' || definition.description.length === 0) {
    throw invalidDefinition(`loaded skill "${definition.name}" requires a description`);
  }
  if (!isDshSkillName(definition.name)) {
    throw invalidDefinition(`loaded skill has invalid name "${definition.name}"`);
  }
  validateInvocation(definition.invocation, `loaded skill "${definition.name}"`);
}

export class FakeSkillRegistry implements SkillRegistryLike {
  readonly changeEvents: string[] = [];
  invalidateCount = 0;
  collectCount = 0;
  revision = 0;

  private readonly providers = new Map<string, Registration>();
  private nextOrder = 0;
  private cache: { revision: number; winners: IndexedCandidate[]; complete: boolean } | undefined;

  registerProvider(create: (control: SkillProviderControlLike) => SkillProviderLike): () => void {
    const lifecycle = new AbortController();
    let registration: Registration | undefined;
    let provider: SkillProviderLike;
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
      provider = create(control);
      const name = provider.name;
      if (name === RUNTIME_PROVIDER) {
        throw new Error(`"${RUNTIME_PROVIDER}" is reserved for runtime skill registrations`);
      }
      const order = this.nextOrder;
      this.nextOrder += 1;
      const inserted: Registration = { provider, order };
      this.providers.set(name, inserted);
      registration = inserted;
      this.revision += 1;
      this.cache = undefined;
      return () => {
        registration = undefined;
        if (this.providers.get(name)?.provider === provider) this.providers.delete(name);
        this.revision += 1;
        this.cache = undefined;
        lifecycle.abort(new Error(`skill provider "${name}" disposed`));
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
      const output = await registration.provider.list(options);
      const observation = normalizeObservation(output, registration.provider.name);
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
    const indexed = await this.collect(options);
    const seen = new Set<string>();
    const winners: IndexedCandidate[] = [];
    for (const entry of indexed) {
      if (seen.has(entry.candidate.name)) continue;
      seen.add(entry.candidate.name);
      winners.push(entry);
    }
    this.cache = { revision: this.revision, winners, complete: true };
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
    const definition = await entry.registration.provider.get(entry.candidate, options);
    if (definition === undefined) return undefined;
    validateDefinition(definition, entry.registration.provider.name);
    return definition;
  }

  /** 测试辅助：直接登记一个外部 provider，用于核对 rank 合并 precedence */
  registerStubProvider(provider: SkillProviderLike): () => void {
    return this.registerProvider(() => provider);
  }

  providerNames(): string[] {
    return [...this.providers.keys()];
  }
}

/** 上游 filesystem provider 的最小替身：固定 rank 与同名技能，用于合并 precedence 断言 */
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
        locator: { path: `/tmp/${skill.name}/SKILL.md` },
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