import {
  DomainError,
  ERROR_CODES,
  SKILL_SOURCE_STATUS_DEFAULT,
  createBaseRecord,
  touchRecord,
} from '@ontology-harness/contracts';
import type {
  ActorContext,
  SaveSkillSourceInput,
  SkillSourceListInput,
  ToggleSkillSourceInput,
} from '../dtos/index.js';
import {
  SKILL_SOURCE_TRANSITIONS,
  type SkillSourceRecord,
} from '../models/skill-source.js';
import type { SkillStore } from '../repository/repository.js';
import { checkRef11 } from '../rules/ref-rules.js';
import { throwIfViolations } from '../rules/types.js';
import {
  contextOf,
  normalizePage,
  paginate,
  requireNonEmpty,
  requireSource,
  skillsOfSource,
  uniqueCode,
} from './support.js';

/** FUNC-12 登记/维护技能来源（yaml/m2 FUNC-12：新建无前置、维护时来源存在、新增默认启用） */
export class SkillSourceService {
  constructor(private readonly store: SkillStore) {}

  saveSkillSource(actor: ActorContext, input: SaveSkillSourceInput): SkillSourceRecord {
    const sourceName = requireNonEmpty(input.sourceName, '技能来源名称不能为空', 'sourceName');
    const sourcePath = requireNonEmpty(input.sourcePath, '来源路径不能为空', 'sourcePath');
    throwIfViolations(checkRef11(sourcePath), 'FUNC-12');
    const duplicated = this.store.sources
      .list()
      .some((item) => item.sourceName === sourceName && item.sourceCode !== input.sourceCode);
    if (duplicated) {
      throw new DomainError(ERROR_CODES.DUPLICATE_CODE, '技能来源名称已存在', { sourceName });
    }

    const ctx = contextOf(actor);
    if (input.sourceCode === undefined) {
      const record: SkillSourceRecord = {
        ...createBaseRecord(ctx, 'skillsrc'),
        sourceCode: uniqueCode('SKILLSRC', this.store.sources.listAll().map((item) => item.sourceCode)),
        sourceName,
        sourceType: input.sourceType,
        sourcePath,
        sourceStatus: input.sourceStatus ?? SKILL_SOURCE_STATUS_DEFAULT,
        ...(input.remark === undefined ? {} : { remark: input.remark }),
      };
      return this.store.sources.insert(record);
    }

    const existing = requireSource(this.store, input.sourceCode);
    // 维护不改状态：启停走 toggleSkillSource（状态机唯一入口）
    return this.store.sources.update(
      touchRecord(
        {
          ...existing,
          sourceName,
          sourceType: input.sourceType,
          sourcePath,
          ...(input.remark === undefined ? {} : { remark: input.remark }),
        },
        ctx,
      ),
    );
  }

  toggleSkillSource(actor: ActorContext, input: ToggleSkillSourceInput): SkillSourceRecord {
    const existing = requireSource(this.store, input.sourceCode);
    const target = input.action;
    if (existing.sourceStatus !== target && !SKILL_SOURCE_TRANSITIONS[existing.sourceStatus].includes(target)) {
      throw new DomainError(
        ERROR_CODES.INVALID_STATE_TRANSITION,
        `技能来源不允许从「${existing.sourceStatus}」迁移到「${target}」`,
        { behaviorRef: 'FUNC-12', from: existing.sourceStatus, to: target },
      );
    }
    return this.store.sources.update(touchRecord({ ...existing, sourceStatus: target }, contextOf(actor)));
  }

  listSkillSources(input: SkillSourceListInput = {}) {
    const { page, pageSize } = normalizePage(input, { behaviorRef: 'FUNC-12' });
    const keyword = input.keyword?.trim().toLowerCase();
    const rows = this.store.sources
      .list()
      .filter((item) => input.sourceStatus === undefined || item.sourceStatus === input.sourceStatus)
      .filter(
        (item) =>
          keyword === undefined ||
          keyword === '' ||
          item.sourceName.toLowerCase().includes(keyword) ||
          item.sourcePath.toLowerCase().includes(keyword),
      )
      .sort((left, right) => left.sourceCode.localeCompare(right.sourceCode))
      .map((source) => ({ source, skillCount: skillsOfSource(this.store, source.sourceCode).length }));
    return paginate(rows, page, pageSize);
  }
}