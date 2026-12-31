import {
  DomainError,
  ERROR_CODES,
  REP03_PAGINATION,
  generateCode,
  type RecordContext,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { SkillRecord } from '../models/skill.js';
import { SKILL_DISCOVERABLE_STATUSES } from '../models/skill.js';
import type { SkillSourceRecord } from '../models/skill-source.js';
import type { SkillVersionRecord } from '../models/skill-version.js';
import type { SkillStore } from '../repository/repository.js';
import { defaultInstructionPath } from '../integrations/skill-document.js';
import type { DiscoverableSkillEntry } from '../integrations/skill-provider.js';

export function contextOf(actor: ActorContext): RecordContext {
  return actor.now === undefined ? { actorId: actor.actorId } : { actorId: actor.actorId, now: actor.now };
}

export function nowOf(actor: ActorContext): string {
  return actor.now ?? new Date().toISOString();
}

export function requireNonEmpty(value: string | undefined, message: string, attribute: string): string {
  if (value === undefined || value.trim().length === 0) {
    throw new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, message, { attribute });
  }
  return value;
}

export function requireSource(store: SkillStore, sourceCode: string): SkillSourceRecord {
  const source = store.sources.list().find((item) => item.sourceCode === sourceCode);
  if (!source) {
    throw new DomainError(ERROR_CODES.NOT_FOUND, '技能来源不存在或已删除', { sourceCode });
  }
  return source;
}

export function requireSkill(store: SkillStore, skillCode: string): SkillRecord {
  const skill = store.skills.list().find((item) => item.skillCode === skillCode);
  if (!skill) {
    throw new DomainError(ERROR_CODES.NOT_FOUND, '技能不存在或已删除', { skillCode });
  }
  return skill;
}

export function findSkillByKey(store: SkillStore, skillKey: string): SkillRecord | undefined {
  return store.skills.list().find((item) => item.skillKey === skillKey);
}

export function versionsOfSkill(store: SkillStore, skillCode: string): SkillVersionRecord[] {
  return store.versions
    .list()
    .filter((item) => item.skillCode === skillCode)
    .sort((left, right) => left.importTime.localeCompare(right.importTime));
}

export function currentVersionOf(store: SkillStore, skillCode: string): SkillVersionRecord | undefined {
  return versionsOfSkill(store, skillCode).find((item) => item.isCurrentVersion);
}

export function skillsOfSource(store: SkillStore, sourceCode: string): SkillRecord[] {
  return store.skills.list().filter((item) => item.sourceCode === sourceCode);
}

/** 本地生成编码并保证唯一（工单架构约束 3） */
export function uniqueCode(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const candidate = generateCode(prefix);
    if (!used.has(candidate)) return candidate;
  }
  throw new DomainError(ERROR_CODES.DUPLICATE_CODE, '业务编码生成失败，请重试', { prefix });
}

/** 分页参数归一化：REP-03 与 UI 读接口共用同一口径与中文提示 */
export function normalizePage(
  input: { page?: number; pageSize?: number },
  detailsBase: Record<string, unknown> = {},
  pagination: { defaultPageSize: number; maxPageSize: number } = REP03_PAGINATION,
): { page: number; pageSize: number } {
  const invalid = (message: string, attribute: string, value: unknown): DomainError =>
    new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, message, { ...detailsBase, attribute, value });
  const page = input.page ?? 1;
  if (!Number.isInteger(page) || page < 1) {
    throw invalid('页码必须是大于等于 1 的整数', 'page', page);
  }
  const pageSize = input.pageSize ?? pagination.defaultPageSize;
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw invalid('每页条数必须是大于等于 1 的整数', 'pageSize', pageSize);
  }
  if (pageSize > pagination.maxPageSize) {
    throw invalid(`每页条数不得超过 ${pagination.maxPageSize}`, 'pageSize', pageSize);
  }
  return { page, pageSize };
}

export function paginate<T>(rows: readonly T[], page: number, pageSize: number) {
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = (page - 1) * pageSize;
  return { rows: rows.slice(start, start + pageSize), total, page, pageSize, totalPages };
}

/**
 * provider 读取口径：仅「已启用」技能且其来源为「启用」，且存在当前版本。
 * 停用来源等于切断该来源的技能供给（需求 §3.6.1 来源停用），故不进入 ctx.skills 目录。
 */
export function discoverableSkillEntries(store: SkillStore): DiscoverableSkillEntry[] {
  const entries: DiscoverableSkillEntry[] = [];
  for (const skill of store.skills.list()) {
    if (!SKILL_DISCOVERABLE_STATUSES.includes(skill.skillStatus)) continue;
    const source = store.sources.list().find((item) => item.sourceCode === skill.sourceCode);
    if (source === undefined || source.sourceStatus !== '启用') continue;
    const version = currentVersionOf(store, skill.skillCode);
    if (version === undefined) continue;
    entries.push({
      skillCode: skill.skillCode,
      skillKey: skill.skillKey,
      displayName: skill.displayName,
      skillDescription: skill.skillDescription,
      sourceCode: source.sourceCode,
      sourceName: source.sourceName,
      sourceType: source.sourceType,
      currentVersionNo: skill.currentVersionNo,
      versionRecordCode: version.versionRecordCode,
      invocationPolicy: skill.invocationPolicy,
      instructionPath: skill.instructionPath ?? defaultInstructionPath(skill.skillKey),
      instructionContent: version.instructionContent,
    });
  }
  return entries;
}