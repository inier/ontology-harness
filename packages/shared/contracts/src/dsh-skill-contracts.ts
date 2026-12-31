/**
 * DSH 技能子系统（`ctx.skills`）最小本地类型契约。
 *
 * 形状按上游 `@deepseek-ai/dsh-skill@0.4.0-rc.2` 的 `src/index.ts` 对齐（只读核对，不引入
 * 运行时硬依赖、不修改 DSH 核心）：
 *   - 注册     → `ctx.skills.registerProvider(create)`，create 同步返回 provider，返回 disposer
 *   - provider → `list(options)` / `get(candidate, options)` 均为 **异步**，list 可返回候选数组
 *                或 `{ candidates, complete }` 观测对象
 *   - 读取     → `ctx.skills.list(options)` / `snapshot(options)` / `get(name, options)` 异步
 *   - 生命周期 → `control.signal` 在注册失败或该注册被 dispose 时 abort；`control.invalidate()`
 *                仅在该注册仍存活时失效目录缓存并触发 `skills/change`
 * 名称语法、rank 阶梯与目录描述长度上限同样取自 rc.2（filesystem provider 与 tool-skill）。
 */

import type { InvocationPolicy } from './enums.js';

/** 上游 `isSkillName` 的 kebab-case 语法（`SKILL_NAME` 常量逐字副本） */
export const DSH_SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isDshSkillName(name: string): boolean {
  return DSH_SKILL_NAME_PATTERN.test(name);
}

/** 上游 `BUNDLED_SKILL_RANK` */
export const DSH_BUNDLED_SKILL_RANK = 600;

/** 上游 skill-filesystem 的来源 rank 阶梯（rc.2 `SOURCE_RANKS`），数值越小优先级越高 */
export const DSH_FILESYSTEM_SKILL_RANKS = {
  'project-dsh': 100,
  'project-agents': 200,
  custom: 300,
  'user-dsh': 400,
  'user-agents': 500,
  bundled: DSH_BUNDLED_SKILL_RANK,
} as const;

export type DshFilesystemSkillSource = keyof typeof DSH_FILESYSTEM_SKILL_RANKS;

/** 上游 tool-skill `DEFAULT_CATALOG_DESCRIPTION_MAX_LENGTH`（Config.catalogDescriptionMaxLength 默认值） */
export const DSH_CATALOG_DESCRIPTION_MAX_LENGTH = 500;

/** 上游 `SkillSource`：来源桶是可见元数据，本身不决定优先级 */
export type DshSkillSource = DshFilesystemSkillSource | 'runtime' | (string & {});

export type DshSkillResourceBase =
  | { readonly kind: 'directory'; readonly path: string; readonly host?: string }
  | { readonly kind: 'url'; readonly url: string }
  | { readonly kind: 'opaque'; readonly description: string };

export interface SkillInvocationPolicyLike {
  readonly modelInvocable: boolean;
  readonly userInvocable: boolean;
}

export interface SkillSummaryLike {
  readonly path?: string;
  readonly name: string;
  readonly description: string;
  readonly whenToUse?: string;
  readonly invocation: SkillInvocationPolicyLike;
  readonly source: DshSkillSource;
  readonly provider: string;
  readonly resourceBase?: DshSkillResourceBase;
}

export interface SkillCandidateLike extends SkillSummaryLike {
  readonly rank: number;
  readonly locator: unknown;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface SkillDefinitionLike extends SkillSummaryLike {
  readonly content: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface SkillLookupOptionsLike {
  readonly cwd?: string | undefined;
  readonly host?: string | undefined;
  readonly hostIsOnlyMachine?: boolean | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface SkillProviderObservationLike {
  readonly candidates: readonly SkillCandidateLike[];
  readonly complete: boolean;
}

export interface SkillCatalogSnapshotLike {
  readonly skills: readonly SkillSummaryLike[];
  readonly complete: boolean;
}

export interface SkillProviderLike {
  readonly name: string;
  readonly list: (
    options: SkillLookupOptionsLike,
  ) => Promise<readonly SkillCandidateLike[] | SkillProviderObservationLike>;
  readonly get: (
    candidate: SkillCandidateLike,
    options: SkillLookupOptionsLike,
  ) => Promise<SkillDefinitionLike | undefined>;
}

export interface SkillProviderControlLike {
  readonly signal: AbortSignal;
  readonly invalidate: () => void;
}

/** `ctx.skills` 中本插件用到的部分（registerProvider 同步、读取异步） */
export interface SkillRegistryLike {
  registerProvider(create: (control: SkillProviderControlLike) => SkillProviderLike): () => void;
  list(options?: SkillLookupOptionsLike): Promise<readonly SkillSummaryLike[]>;
  get(name: string, options?: SkillLookupOptionsLike): Promise<SkillDefinitionLike | undefined>;
}

/** 本项目唯一的自定义 SkillProvider 名称（不得占用上游保留名 `runtime`） */
export const ONTOLOGY_SKILL_PROVIDER_NAME = 'ontology-harness-skills';

/**
 * 本体技能 provider 的显式 rank。
 *
 * 合并 precedence（上游按 rank 升序、同 rank 按注册顺序取胜者）：
 *   project-dsh 100 < project-agents 200 < custom 300 < **本体技能 350**
 *   < user-dsh 400 < user-agents 500 < bundled 600
 * 即：项目内显式放置的技能文件覆盖平台登记的技能；平台登记的技能覆盖用户目录与内置技能。
 */
export const ONTOLOGY_SKILL_PROVIDER_RANK = 350;

/** 本项目 provider 贡献的 source 桶（上游 SkillSource 允许扩展字符串） */
export const ONTOLOGY_SKILL_SOURCE = 'ontology-harness';

/** DSH 技能目录变更事件名（上游 `Events['skills/change']`） */
export const DSH_SKILLS_CHANGE_EVENT = 'skills/change';

/** M1 Skill.invocationPolicy → 上游 invocation 双布尔的唯一映射（四种策略，无第三种语义） */
export const INVOCATION_POLICY_MAP: Readonly<Record<InvocationPolicy, SkillInvocationPolicyLike>> = {
  模型与用户均可调用: { modelInvocable: true, userInvocable: true },
  仅模型调用: { modelInvocable: true, userInvocable: false },
  仅用户调用: { modelInvocable: false, userInvocable: true },
  均不可调用: { modelInvocable: false, userInvocable: false },
};

export function toDshInvocationPolicy(policy: InvocationPolicy): SkillInvocationPolicyLike {
  return INVOCATION_POLICY_MAP[policy];
}

/** 反向映射：供契约测试与宿主回读核对，保证四种策略往返一致 */
export function fromDshInvocationPolicy(invocation: SkillInvocationPolicyLike): InvocationPolicy {
  if (invocation.modelInvocable && invocation.userInvocable) return '模型与用户均可调用';
  if (invocation.modelInvocable) return '仅模型调用';
  if (invocation.userInvocable) return '仅用户调用';
  return '均不可调用';
}