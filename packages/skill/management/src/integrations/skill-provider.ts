import {
  DSH_CATALOG_DESCRIPTION_MAX_LENGTH,
  ONTOLOGY_SKILL_PROVIDER_NAME,
  ONTOLOGY_SKILL_PROVIDER_RANK,
  ONTOLOGY_SKILL_SOURCE,
  isDshSkillName,
  toDshInvocationPolicy,
  type InvocationPolicy,
  type SkillCandidateLike,
  type SkillDefinitionLike,
  type SkillLookupOptionsLike,
  type SkillProviderControlLike,
  type SkillProviderLike,
  type SkillProviderObservationLike,
  type SkillRegistryLike,
  type SkillSourceType,
} from '@ontology-harness/contracts';
import { parseSkillDocument } from './skill-document.js';
import type { SkillCatalogSignal } from './skill-catalog.js';

/** provider 读取的一条可发现技能（仅「已启用」技能 + 「启用」来源，见 SKILL_DISCOVERABLE_STATUSES） */
export interface DiscoverableSkillEntry {
  readonly skillCode: string;
  readonly skillKey: string;
  readonly displayName: string;
  readonly skillDescription: string;
  readonly sourceCode: string;
  readonly sourceName: string;
  readonly sourceType: SkillSourceType;
  readonly currentVersionNo: string;
  readonly versionRecordCode: string;
  readonly invocationPolicy: InvocationPolicy;
  readonly instructionPath: string;
  readonly instructionContent: string;
}

export type SkillCatalogReader = () => readonly DiscoverableSkillEntry[];

/** provider 候选的 locator：技能业务编码 + 版本记录编码，get 时据此定位当前版本正文 */
export interface OntologySkillLocator {
  readonly skillCode: string;
  readonly versionRecordCode: string;
}

function locatorOf(candidate: SkillCandidateLike): OntologySkillLocator | undefined {
  const locator = candidate.locator;
  if (typeof locator !== 'object' || locator === null) return undefined;
  const { skillCode, versionRecordCode } = locator as Partial<OntologySkillLocator>;
  if (typeof skillCode !== 'string' || typeof versionRecordCode !== 'string') return undefined;
  return { skillCode, versionRecordCode };
}

/**
 * 导入期已校验名称语法与描述长度；此处再挡一次，避免非法定义让宿主整个目录读取失败
 * （上游会抛 SKILL_INVALID_DEFINITION）。被挡下的条目不进入候选。
 */
function isRepresentable(entry: DiscoverableSkillEntry): boolean {
  return (
    isDshSkillName(entry.skillKey) &&
    [...entry.skillDescription].length <= DSH_CATALOG_DESCRIPTION_MAX_LENGTH
  );
}

function toCandidate(entry: DiscoverableSkillEntry): SkillCandidateLike {
  const parsed = parseSkillDocument(entry.instructionContent);
  return {
    name: entry.skillKey,
    description: entry.skillDescription,
    ...(parsed.whenToUse === undefined ? {} : { whenToUse: parsed.whenToUse }),
    invocation: toDshInvocationPolicy(entry.invocationPolicy),
    source: ONTOLOGY_SKILL_SOURCE,
    provider: ONTOLOGY_SKILL_PROVIDER_NAME,
    rank: ONTOLOGY_SKILL_PROVIDER_RANK,
    // 技能正文存于平台库内，没有上游要求的绝对文件路径，故不填 path，改用 opaque 资源基址
    resourceBase: {
      kind: 'opaque',
      description: `本体技能库来源「${entry.sourceName}」（${entry.sourceType}）`,
    },
    locator: { skillCode: entry.skillCode, versionRecordCode: entry.versionRecordCode },
    metadata: {
      skillCode: entry.skillCode,
      displayName: entry.displayName,
      sourceCode: entry.sourceCode,
      sourceName: entry.sourceName,
      sourceType: entry.sourceType,
      currentVersionNo: entry.currentVersionNo,
      versionRecordCode: entry.versionRecordCode,
      invocationPolicy: entry.invocationPolicy,
      instructionPath: entry.instructionPath,
      skillStatus: '已启用',
    },
  };
}

export function createOntologySkillProvider(
  control: SkillProviderControlLike,
  read: SkillCatalogReader,
): SkillProviderLike {
  return {
    name: ONTOLOGY_SKILL_PROVIDER_NAME,
    async list(options: SkillLookupOptionsLike): Promise<SkillProviderObservationLike> {
      options.signal?.throwIfAborted();
      if (control.signal.aborted) return { candidates: [], complete: false };
      const candidates = read().filter(isRepresentable).map(toCandidate);
      return { candidates, complete: true };
    },
    async get(
      candidate: SkillCandidateLike,
      options: SkillLookupOptionsLike,
    ): Promise<SkillDefinitionLike | undefined> {
      options.signal?.throwIfAborted();
      if (control.signal.aborted) return undefined;
      const locator = locatorOf(candidate);
      if (locator === undefined) return undefined;
      const entry = read().find(
        (item) =>
          item.skillCode === locator.skillCode && item.versionRecordCode === locator.versionRecordCode,
      );
      if (entry === undefined || !isRepresentable(entry)) return undefined;
      const summary = toCandidate(entry);
      return {
        name: summary.name,
        description: summary.description,
        ...(summary.whenToUse === undefined ? {} : { whenToUse: summary.whenToUse }),
        invocation: summary.invocation,
        source: summary.source,
        provider: summary.provider,
        ...(summary.resourceBase === undefined ? {} : { resourceBase: summary.resourceBase }),
        content: entry.instructionContent,
        ...(summary.metadata === undefined ? {} : { metadata: summary.metadata }),
      };
    },
  };
}

/**
 * 向 `ctx.skills` 注册本项目唯一的自定义 provider（硬要求 B）。
 * 注册一次；订阅目录变更信号 → `control.invalidate()`；返回 disposer 同时退订与注销注册。
 */
export function registerOntologySkillProvider(
  registry: SkillRegistryLike,
  read: SkillCatalogReader,
  signal: SkillCatalogSignal,
): () => void {
  let unsubscribe: (() => void) | undefined;
  const disposeRegistration = registry.registerProvider((control) => {
    unsubscribe = signal.subscribe(() => {
      control.invalidate();
    });
    control.signal.addEventListener(
      'abort',
      () => {
        unsubscribe?.();
        unsubscribe = undefined;
      },
      { once: true },
    );
    return createOntologySkillProvider(control, read);
  });
  return () => {
    unsubscribe?.();
    unsubscribe = undefined;
    disposeRegistration();
  };
}