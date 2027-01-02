import {
  CORRECTION_MEMORY_DEFAULT_STATUS,
  CORRECTION_MEMORY_STATUSES,
  CORRECTION_MEMORY_TYPES,
  CORRECTION_REUSE_SOURCE_REF,
  DomainError,
  ERROR_CODES,
  createBaseRecord,
  scoreCorrectionOverlap,
  tokenizeCorrectionQuestion,
  touchRecord,
  type CorrectionMemoryHit,
  type CorrectionMemoryQueryCommand,
  type CorrectionMemoryReuseDecision,
  type CorrectionMemoryReusePort,
  type CorrectionMemoryStatus,
  type CorrectionMemoryType,
  type CorrectionMemoryView,
  type PageCommand,
  type PagedView,
  type ReuseCorrectionCommand,
  type SaveCorrectionMemoryCommand,
  type VoidCorrectionMemoryCommand,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { CorrectionMemoryRecord } from '../models/correction-memory.js';
import type { GovernanceStore } from '../repository/repository.js';
import { normalizePage, paginate } from './support.js';

const DEFAULT_REUSE_LIMIT = 3;

function requireText(value: unknown, attribute: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new DomainError(ERROR_CODES.REQUIRED_FIELD_MISSING, `字段「${attribute}」必须是非空字符串`, {
      attribute,
    });
  }
  return value.trim();
}

function optionalText(value: unknown, attribute: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, `字段「${attribute}」必须是字符串`, {
      attribute,
      value,
    });
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

function requireEnum<T extends string>(
  value: unknown,
  attribute: string,
  allowed: readonly T[],
  message: string,
): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new DomainError(ERROR_CODES.INVALID_QUERY_PARAM, message, { attribute, value });
  }
  return value as T;
}

function toView(record: CorrectionMemoryRecord): CorrectionMemoryView {
  return {
    memoryId: record.memoryId,
    question: record.question,
    wrongAnswer: record.wrongAnswer,
    correction: record.correction,
    memoryType: record.memoryType,
    memoryStatus: record.memoryStatus,
    ...(record.ontologyReleaseId === undefined ? {} : { ontologyReleaseId: record.ontologyReleaseId }),
    ...(record.schemaDigest === undefined ? {} : { schemaDigest: record.schemaDigest }),
    ...(record.sourceDocCode === undefined ? {} : { sourceDocCode: record.sourceDocCode }),
    ...(record.sourceChunkCode === undefined ? {} : { sourceChunkCode: record.sourceChunkCode }),
    submitterId: record.submitterId,
    submitterRole: record.submitterRole,
    reuseCount: record.reuseCount,
    ...(record.lastReusedAt === undefined ? {} : { lastReusedAt: record.lastReusedAt }),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/**
 * 纠错记忆台账与确定性复用服务（GOV-03 / GOV-01）。
 * 检索口径：小写分词后 token 重叠数降序、memoryId 升序；仅「生效」记忆参与检索。
 * 检索/评估只读，reuse 在调用方事务内累加 reuseCount 与 lastReusedAt。
 */
export class CorrectionMemoryService implements CorrectionMemoryReusePort {
  constructor(private readonly store: GovernanceStore) {}

  private activeRecord(memoryId: string): CorrectionMemoryRecord {
    const record = this.store.correctionMemories.list().find((item) => item.memoryId === memoryId);
    if (!record) {
      throw new DomainError(ERROR_CODES.NOT_FOUND, '纠错记忆不存在或已删除', { memoryId });
    }
    return record;
  }

  private nextMemoryId(): string {
    const used = new Set(this.store.correctionMemories.listAll().map((item) => item.memoryId));
    let max = 0;
    for (const memoryId of used) {
      const matched = /^CM-(\d+)$/.exec(memoryId);
      if (matched) max = Math.max(max, Number(matched[1]));
    }
    let candidate = max + 1;
    while (used.has(`CM-${String(candidate).padStart(4, '0')}`)) candidate += 1;
    return `CM-${String(candidate).padStart(4, '0')}`;
  }

  list(
    _actor: ActorContext,
    input: CorrectionMemoryQueryCommand = {},
  ): PagedView<CorrectionMemoryView> {
    const { page, pageSize } = normalizePage(input as PageCommand, { behaviorRef: 'GOV-01' });
    if (input.memoryType !== undefined) {
      requireEnum(input.memoryType, 'memoryType', CORRECTION_MEMORY_TYPES, '纠错记忆类型不在模型枚举范围内');
    }
    if (input.memoryStatus !== undefined) {
      requireEnum(
        input.memoryStatus,
        'memoryStatus',
        CORRECTION_MEMORY_STATUSES,
        '纠错记忆状态不在模型枚举范围内',
      );
    }
    const keyword = optionalText(input.keyword, 'keyword')?.toLowerCase();
    const rows = this.store.correctionMemories
      .list()
      .filter((record) => input.memoryType === undefined || record.memoryType === input.memoryType)
      .filter((record) => input.memoryStatus === undefined || record.memoryStatus === input.memoryStatus)
      .filter((record) => {
        if (keyword === undefined) return true;
        const haystack = [record.memoryId, record.question, record.wrongAnswer, record.correction]
          .join('\n')
          .toLowerCase();
        return haystack.includes(keyword);
      })
      .sort((left, right) => {
        const byUpdated = right.updatedAt.localeCompare(left.updatedAt);
        return byUpdated !== 0 ? byUpdated : left.memoryId.localeCompare(right.memoryId);
      })
      .map(toView);
    return paginate(rows, page, pageSize);
  }

  save(actor: ActorContext, input: SaveCorrectionMemoryCommand): CorrectionMemoryView {
    const question = requireText(input.question, 'question');
    const wrongAnswer = requireText(input.wrongAnswer, 'wrongAnswer');
    const correction = requireText(input.correction, 'correction');
    const memoryType = requireEnum<CorrectionMemoryType>(
      input.memoryType,
      'memoryType',
      CORRECTION_MEMORY_TYPES,
      '纠错记忆类型不在模型枚举范围内',
    );
    const ontologyReleaseId = optionalText(input.ontologyReleaseId, 'ontologyReleaseId');
    const schemaDigest = optionalText(input.schemaDigest, 'schemaDigest');
    const sourceDocCode = optionalText(input.sourceDocCode, 'sourceDocCode');
    const sourceChunkCode = optionalText(input.sourceChunkCode, 'sourceChunkCode');
    const ctx = { actorId: actor.actorId, now: actor.now };

    const requestedId = optionalText(input.memoryId, 'memoryId');
    if (requestedId !== undefined) {
      const existing = this.activeRecord(requestedId);
      const memoryStatus =
        input.memoryStatus === undefined
          ? existing.memoryStatus
          : requireEnum<CorrectionMemoryStatus>(
              input.memoryStatus,
              'memoryStatus',
              CORRECTION_MEMORY_STATUSES,
              '纠错记忆状态不在模型枚举范围内',
            );
      const updated: CorrectionMemoryRecord = touchRecord(
        {
          ...existing,
          question,
          wrongAnswer,
          correction,
          memoryType,
          memoryStatus,
          ...(ontologyReleaseId !== undefined
            ? { ontologyReleaseId }
            : existing.ontologyReleaseId === undefined
              ? {}
              : { ontologyReleaseId: existing.ontologyReleaseId }),
          ...(schemaDigest !== undefined
            ? { schemaDigest }
            : existing.schemaDigest === undefined
              ? {}
              : { schemaDigest: existing.schemaDigest }),
          ...(sourceDocCode !== undefined
            ? { sourceDocCode }
            : existing.sourceDocCode === undefined
              ? {}
              : { sourceDocCode: existing.sourceDocCode }),
          ...(sourceChunkCode !== undefined
            ? { sourceChunkCode }
            : existing.sourceChunkCode === undefined
              ? {}
              : { sourceChunkCode: existing.sourceChunkCode }),
        },
        ctx,
      );
      this.store.correctionMemories.update(updated);
      return toView(updated);
    }

    const memoryStatus =
      input.memoryStatus === undefined
        ? CORRECTION_MEMORY_DEFAULT_STATUS
        : requireEnum<CorrectionMemoryStatus>(
            input.memoryStatus,
            'memoryStatus',
            CORRECTION_MEMORY_STATUSES,
            '纠错记忆状态不在模型枚举范围内',
          );
    const memoryId = this.nextMemoryId();
    const base = createBaseRecord(ctx, 'cm');
    const record: CorrectionMemoryRecord = {
      ...base,
      memoryId,
      question,
      wrongAnswer,
      correction,
      memoryType,
      memoryStatus,
      ...(ontologyReleaseId === undefined ? {} : { ontologyReleaseId }),
      ...(schemaDigest === undefined ? {} : { schemaDigest }),
      ...(sourceDocCode === undefined ? {} : { sourceDocCode }),
      ...(sourceChunkCode === undefined ? {} : { sourceChunkCode }),
      submitterId: actor.actorId,
      submitterRole: actor.roles[0] ?? '',
      reuseCount: 0,
    };
    this.store.correctionMemories.insert(record);
    return toView(record);
  }

  void(actor: ActorContext, input: VoidCorrectionMemoryCommand): CorrectionMemoryView {
    const existing = this.activeRecord(input.memoryId);
    if (existing.memoryStatus === '停用') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '纠错记忆已停用', {
        behaviorRef: 'GOV-03',
        memoryId: existing.memoryId,
      });
    }
    const ctx = { actorId: actor.actorId, now: input.now ?? actor.now };
    const updated = touchRecord({ ...existing, memoryStatus: '停用' as const }, ctx);
    this.store.correctionMemories.update(updated);
    return toView(updated);
  }

  retrieve(question: string, limit: number = DEFAULT_REUSE_LIMIT): readonly CorrectionMemoryHit[] {
    if (typeof question !== 'string') return [];
    const questionTokens = tokenizeCorrectionQuestion(question);
    if (questionTokens.length === 0) return [];
    const effectiveLimit = Number.isFinite(limit) ? Math.trunc(limit) : DEFAULT_REUSE_LIMIT;
    if (effectiveLimit <= 0) return [];
    const hits: CorrectionMemoryHit[] = [];
    for (const record of this.store.correctionMemories.list()) {
      if (record.memoryStatus !== '生效') continue;
      const { score, matchedTokens } = scoreCorrectionOverlap(
        questionTokens,
        tokenizeCorrectionQuestion(record.question),
      );
      if (score <= 0) continue;
      hits.push({ memory: toView(record), score, matchedTokens });
    }
    hits.sort((left, right) => {
      const byScore = right.score - left.score;
      return byScore !== 0 ? byScore : left.memory.memoryId.localeCompare(right.memory.memoryId);
    });
    return hits.slice(0, effectiveLimit);
  }

  evaluateReuse(question: string): CorrectionMemoryReuseDecision {
    const normalizedQuestion = typeof question === 'string' ? question : '';
    const tokens = tokenizeCorrectionQuestion(normalizedQuestion);
    if (tokens.length === 0) {
      return {
        question: normalizedQuestion,
        action: '无命中',
        reason: '问题为空或无可分词项，未命中纠错记忆',
        sourceRef: CORRECTION_REUSE_SOURCE_REF,
      };
    }
    const top = this.retrieve(normalizedQuestion, 1)[0];
    if (!top) {
      return {
        question: normalizedQuestion,
        action: '无命中',
        reason: '未命中生效纠错记忆，按默认策略处理',
        sourceRef: CORRECTION_REUSE_SOURCE_REF,
      };
    }
    if (top.memory.memoryType === '拒答') {
      return {
        question: normalizedQuestion,
        action: '触发拒答',
        hit: top,
        answerHint: top.memory.correction,
        reason: `命中拒答记忆 ${top.memory.memoryId}（重叠分 ${top.score}），触发拒答`,
        sourceRef: CORRECTION_REUSE_SOURCE_REF,
      };
    }
    return {
      question: normalizedQuestion,
      action: '采用纠错',
      hit: top,
      answerHint: top.memory.correction,
      reason: `命中${top.memory.memoryType}记忆 ${top.memory.memoryId}（重叠分 ${top.score}），采用纠正结果`,
      sourceRef: CORRECTION_REUSE_SOURCE_REF,
    };
  }

  /** 复用决策并记录复用次数（须在 store.transaction 内调用，保证评估与计数原子） */
  reuse(actor: ActorContext, input: ReuseCorrectionCommand): CorrectionMemoryReuseDecision {
    const decision = this.evaluateReuse(input.question);
    if (!decision.hit) return decision;
    const ctx = { actorId: actor.actorId, now: actor.now ?? new Date().toISOString() };
    const existing = this.store.correctionMemories
      .list()
      .find((item) => item.memoryId === decision.hit?.memory.memoryId);
    if (existing) {
      const updated = touchRecord(
        {
          ...existing,
          reuseCount: existing.reuseCount + 1,
          lastReusedAt: ctx.now,
        },
        ctx,
      );
      this.store.correctionMemories.update(updated);
    }
    return decision;
  }
}
