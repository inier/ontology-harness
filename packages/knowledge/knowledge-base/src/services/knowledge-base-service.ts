import {
  DomainError,
  ERROR_CODES,
  EventOnlyKnowledgeBaseBindingPort,
  createBaseRecord,
  touchRecord,
  type KnowledgeBaseView,
  type KbListCommand,
  type PagedView,
  type KnowledgeBaseBindingPort,
} from '@ontology-harness/contracts';
import type {
  ActorContext,
  SaveKnowledgeBaseInput,
  ToggleKnowledgeBaseInput,
} from '../dtos/index.js';
import {
  assertKbTransition,
  type KnowledgeBaseRecord,
} from '../models/knowledge-base.js';
import type { KnowledgeStore } from '../repository/repository.js';
import { checkInv07 } from '../rules/invariants.js';
import { checkRef04, checkRef05, checkRef06 } from '../rules/ref-rules.js';
import { throwIfViolations } from '../rules/types.js';
import { contextOf, normalizePage, nowOf, paginate, requireKb, requireNonEmpty, uniqueCode } from './support.js';

export interface ToggleKnowledgeBaseResult {
  kb: KnowledgeBaseRecord;
  invalidatedBindingCount: number;
  markedAppCodes: readonly string[];
}

/** FUNC-06 新建/维护知识库、FUNC-09 启用/停用（停用同步触发 B-06 / LJ-07） */
export class KnowledgeBaseService {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly bindingPort: KnowledgeBaseBindingPort = new EventOnlyKnowledgeBaseBindingPort(),
  ) {}

  saveKnowledgeBase(actor: ActorContext, input: SaveKnowledgeBaseInput): KnowledgeBaseRecord {
    const kbName = requireNonEmpty(input.kbName, '知识库名称不能为空', 'kbName');
    throwIfViolations(checkRef04(kbName));
    const ontologyEnabled = input.ontologyEnabled ?? '停用';
    if (ontologyEnabled === '启用') {
      requireNonEmpty(input.ontologyModelCode, '启用本体时本体模型编码必填', 'ontologyModelCode');
    }
    const duplicated = this.store.knowledgeBases
      .list()
      .some((item) => item.kbName === kbName && item.kbCode !== input.kbCode);
    if (duplicated) {
      throw new DomainError(ERROR_CODES.DUPLICATE_CODE, '知识库名称已存在', { kbName });
    }

    const ctx = contextOf(actor);
    if (input.kbCode === undefined) {
      const record: KnowledgeBaseRecord = {
        ...createBaseRecord(ctx, 'kb'),
        kbCode: uniqueCode('KB', this.store.knowledgeBases.listAll().map((item) => item.kbCode)),
        kbName,
        kbDescription: input.kbDescription,
        ontologyModelCode: input.ontologyModelCode,
        ontologyEnabled,
        documentCount: 0,
        indexedDocumentCount: 0,
        kbStatus: '草稿',
      };
      throwIfViolations([...checkRef05(0), ...checkRef06(0), ...checkInv07(0, 0)]);
      return this.store.knowledgeBases.insert(record);
    }

    const existing = requireKb(this.store, input.kbCode);
    if (existing.kbStatus === '已作废') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '已作废的知识库不允许维护', {
        behaviorRef: 'FUNC-06',
        kbCode: existing.kbCode,
        kbStatus: existing.kbStatus,
      });
    }
    throwIfViolations([
      ...checkRef05(existing.documentCount),
      ...checkRef06(existing.indexedDocumentCount),
      ...checkInv07(existing.indexedDocumentCount, existing.documentCount),
    ]);
    // 维护不改状态、不改统计字段（yaml FUNC-06 后置：统计字段只读）
    return this.store.knowledgeBases.update(
      touchRecord(
        {
          ...existing,
          kbName,
          kbDescription: input.kbDescription,
          ontologyModelCode: input.ontologyModelCode,
          ontologyEnabled,
        },
        ctx,
      ),
    );
  }

  toggleKnowledgeBase(actor: ActorContext, input: ToggleKnowledgeBaseInput): ToggleKnowledgeBaseResult {
    const kb = requireKb(this.store, input.kbCode);
    const target = input.action === '启用' ? '已启用' : '已停用';
    if (input.action === '启用' && kb.kbStatus !== '草稿' && kb.kbStatus !== '已停用') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅草稿或已停用的知识库可启用', {
        behaviorRef: 'FUNC-09',
        kbCode: kb.kbCode,
        kbStatus: kb.kbStatus,
      });
    }
    if (input.action === '停用' && kb.kbStatus !== '已启用') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅已启用的知识库可停用', {
        behaviorRef: 'FUNC-09',
        kbCode: kb.kbCode,
        kbStatus: kb.kbStatus,
      });
    }
    assertKbTransition(kb.kbStatus, target, 'FUNC-09');
    const ctx = contextOf(actor);
    const now = nowOf(actor);
    const updated = this.store.knowledgeBases.update(
      touchRecord(
        {
          ...kb,
          kbStatus: target,
          enabledAt: input.action === '启用' ? now : kb.enabledAt,
        },
        ctx,
      ),
    );
    if (input.action === '启用') {
      return { kb: updated, invalidatedBindingCount: 0, markedAppCodes: [] };
    }
    // 仅停用时触发 B-06（yaml FUNC-09 syncTriggers.description）
    const outcome = this.bindingPort.invalidateKbBindings({
      behaviorRef: 'B-06',
      triggeredBy: 'FUNC-09',
      linkageRef: 'LJ-07',
      kbCode: updated.kbCode,
      kbName: updated.kbName,
      kbStatus: updated.kbStatus,
      occurredAt: now,
    });
    return {
      kb: updated,
      invalidatedBindingCount: outcome.invalidatedBindingCount,
      markedAppCodes: outcome.markedAppCodes,
    };
  }

  listKnowledgeBases(input: KbListCommand = {}): PagedView<KnowledgeBaseView> {
    const { page, pageSize } = normalizePage(input, { behaviorRef: 'FUNC-06' });
    const rows = this.store.knowledgeBases
      .list()
      .filter((kb) => input.kbName === undefined || kb.kbName.includes(input.kbName))
      .filter((kb) => input.kbStatus === undefined || input.kbStatus.includes(kb.kbStatus))
      .sort((left, right) => left.kbName.localeCompare(right.kbName, 'zh-Hans-CN'))
      .map(toKnowledgeBaseView);
    return paginate(rows, page, pageSize);
  }

  getKnowledgeBase(kbCode: string): KnowledgeBaseView {
    return toKnowledgeBaseView(requireKb(this.store, kbCode));
  }
}

export function toKnowledgeBaseView(record: KnowledgeBaseRecord): KnowledgeBaseView {
  return {
    kbCode: record.kbCode,
    kbName: record.kbName,
    kbDescription: record.kbDescription,
    ontologyModelCode: record.ontologyModelCode,
    ontologyEnabled: record.ontologyEnabled,
    documentCount: record.documentCount,
    indexedDocumentCount: record.indexedDocumentCount,
    kbStatus: record.kbStatus,
    enabledAt: record.enabledAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}
