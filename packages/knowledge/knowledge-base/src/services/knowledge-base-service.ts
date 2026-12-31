import {
  DomainError,
  ERROR_CODES,
  EmptyAgentAppBindingQueryPort,
  EventOnlyKnowledgeBaseBindingPort,
  KB_VOID_CASCADE_SKIP_REASON,
  KNOWLEDGE_BASE_VOIDED,
  ONTOLOGY_INSTANCES_INVALIDATED,
  createBaseRecord,
  markDeleted,
  touchRecord,
  type AgentAppBindingQueryPort,
  type KnowledgeBaseView,
  type KbListCommand,
  type KbRefCommand,
  type KnowledgeDomainEventSink,
  type PagedView,
  type KnowledgeBaseBindingPort,
} from '@ontology-harness/contracts';
import type {
  ActorContext,
  SaveKnowledgeBaseInput,
  ToggleKnowledgeBaseInput,
} from '../dtos/index.js';
import type { GraphStoreProvider } from '../contracts/graph-store-provider.js';
import {
  assertKbTransition,
  type KnowledgeBaseRecord,
} from '../models/knowledge-base.js';
import type { KnowledgeStore } from '../repository/repository.js';
import { checkInv07 } from '../rules/invariants.js';
import { evaluateR01 } from '../rules/r01.js';
import { convergePendingTasksOfDocument } from '../rules/task-convergence.js';
import { checkRef04, checkRef05, checkRef06 } from '../rules/ref-rules.js';
import { throwIfViolations } from '../rules/types.js';
import { OntologyInvalidationService } from './ontology-invalidation-service.js';
import type { GraphProjectionOutcome } from './graph-projection.js';
import {
  contextOf,
  dataSourcesOfKb,
  documentsOfKb,
  normalizePage,
  nowOf,
  paginate,
  requireKb,
  requireNonEmpty,
  uniqueCode,
} from './support.js';

export interface ToggleKnowledgeBaseResult {
  kb: KnowledgeBaseRecord;
  invalidatedBindingCount: number;
  markedAppCodes: readonly string[];
}

/** FUNC-10 作废知识库：同聚合级联 + 无条件同步 B-11（LJ-11），强一致失败整体回滚 */
export interface VoidKnowledgeBaseResult {
  kb: KnowledgeBaseRecord;
  voidedDocumentCount: number;
  /** 级联收敛的遗留待执行任务数（parse + void + extraction，CR-01 防队列毒化） */
  convergedTaskCount: number;
  invalidatedObjectCount: number;
  invalidatedLinkCount: number;
  graph: GraphProjectionOutcome;
}

/** FUNC-10 所需的跨域只读端口与投影/事件出口（缺省值保持零外部依赖） */
export interface KnowledgeBaseServiceOptions {
  readonly bindingQueryPort?: AgentAppBindingQueryPort;
  readonly graphStore?: GraphStoreProvider;
  readonly events?: KnowledgeDomainEventSink;
}

/** FUNC-06 新建/维护知识库、FUNC-09 启用/停用（停用同步触发 B-06 / LJ-07）、FUNC-10 作废 */
export class KnowledgeBaseService {
  private readonly bindingQueryPort: AgentAppBindingQueryPort;
  private readonly graphStore: GraphStoreProvider | undefined;
  private readonly events: KnowledgeDomainEventSink | undefined;

  constructor(
    private readonly store: KnowledgeStore,
    private readonly bindingPort: KnowledgeBaseBindingPort = new EventOnlyKnowledgeBaseBindingPort(),
    options: KnowledgeBaseServiceOptions = {},
  ) {
    this.bindingQueryPort = options.bindingQueryPort ?? new EmptyAgentAppBindingQueryPort();
    this.graphStore = options.graphStore;
    this.events = options.events;
  }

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

  /**
   * FUNC-10 作废知识库（yaml/m2 L176~L191，需求规格说明书-V9 L913~L924）。
   * 前置：状态∈{草稿,已停用} 且 R-01 通过（无有效应用能力绑定引用）。
   * 步骤 4 同聚合级联：知识文档置已作废、文档分块失效、数据源停用
   * （KnowledgeDataSource 是 AGG-KNOWLEDGE-BASE 的 cascadeDelete 子实体）。
   * 联动 B-11 无条件同事务执行（LJ-11）；任一步失败整体回滚（§4.1.6 强一致语义）。
   */
  voidKnowledgeBase(actor: ActorContext, input: KbRefCommand): VoidKnowledgeBaseResult {
    const kb = requireKb(this.store, input.kbCode);
    if (kb.kbStatus !== '草稿' && kb.kbStatus !== '已停用') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '仅草稿或已停用的知识库可作废', {
        behaviorRef: 'FUNC-10',
        kbCode: kb.kbCode,
        kbStatus: kb.kbStatus,
      });
    }
    const r01 = evaluateR01(kb, this.bindingQueryPort.listKnowledgeBaseBindings(kb.kbCode));
    if (!r01.passed) {
      // 行为边界按技术方案以 PRECONDITION_FAILED 出口，规则自身保留 R01_NOT_PASSED 供判定侧区分
      const violation = r01.violations[0];
      throw new DomainError(
        ERROR_CODES.PRECONDITION_FAILED,
        violation?.message ?? '请先解除应用能力绑定或重新发布应用后再作废知识库',
        { ...violation?.details, behaviorRef: 'FUNC-10', ruleRef: 'R-01', violations: r01.violations },
      );
    }
    assertKbTransition(kb.kbStatus, '已作废', 'FUNC-10');

    const ctx = contextOf(actor);
    const now = nowOf(actor);
    const voided = this.store.knowledgeBases.update(
      touchRecord({ ...kb, kbStatus: '已作废' }, ctx),
    );

    let voidedDocumentCount = 0;
    let convergedTaskCount = 0;
    for (const document of documentsOfKb(this.store, kb.kbCode)) {
      if (document.docStatus !== '已作废') {
        // 解析中无到作废态的迁移边，此处是聚合级联而非单文档状态机迁移
        this.store.documents.update(
          touchRecord({ ...document, docStatus: '已作废', indexDocId: undefined }, ctx),
        );
        voidedDocumentCount += 1;
      }
      // 同事务收敛遗留待执行任务：否则任务永留 pending 队列，drain 每次必抛并回滚整批（CR-01）
      const converged = convergePendingTasksOfDocument(
        this.store,
        ctx,
        now,
        document.docCode,
        KB_VOID_CASCADE_SKIP_REASON,
      );
      convergedTaskCount +=
        converged.parseTaskCount + converged.voidTaskCount + converged.extractionTaskCount;
    }
    for (const chunk of this.store.chunks.list().filter((item) => item.kbCode === kb.kbCode)) {
      this.store.chunks.update(markDeleted(chunk, ctx));
    }
    for (const dataSource of dataSourcesOfKb(this.store, kb.kbCode)) {
      if (dataSource.enabledStatus !== '启用') continue;
      this.store.dataSources.update(touchRecord({ ...dataSource, enabledStatus: '停用' }, ctx));
    }

    const invalidated = new OntologyInvalidationService(this.store, this.graphStore)
      .invalidateByKnowledgeBase(actor, kb.kbCode);

    this.events?.publish({
      eventName: ONTOLOGY_INSTANCES_INVALIDATED,
      behaviorRef: 'B-11',
      triggeredBy: 'FUNC-10',
      linkageRef: 'LJ-11',
      kbCode: voided.kbCode,
      objectInstanceCodes: invalidated.objectInstanceCodes,
      linkInstanceCodes: invalidated.linkInstanceCodes,
      occurredAt: now,
    });
    this.events?.publish({
      eventName: KNOWLEDGE_BASE_VOIDED,
      behaviorRef: 'B-11',
      triggeredBy: 'FUNC-10',
      linkageRef: 'LJ-11',
      kbCode: voided.kbCode,
      kbName: voided.kbName,
      kbStatus: voided.kbStatus,
      voidedDocumentCount,
      invalidatedObjectCount: invalidated.objectInstanceCodes.length,
      invalidatedLinkCount: invalidated.linkInstanceCodes.length,
      occurredAt: now,
    });

    return {
      kb: voided,
      voidedDocumentCount,
      convergedTaskCount,
      invalidatedObjectCount: invalidated.objectInstanceCodes.length,
      invalidatedLinkCount: invalidated.linkInstanceCodes.length,
      graph: invalidated.graph,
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
