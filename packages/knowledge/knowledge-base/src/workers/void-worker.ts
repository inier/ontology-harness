import {
  DOC_MISSING_TASK_SKIP_REASON,
  DOC_VOIDED_TASK_SKIP_REASON,
  DomainError,
  ERROR_CODES,
  KNOWLEDGE_DOCUMENT_VOIDED,
  ONTOLOGY_INSTANCES_INVALIDATED,
  STALE_TASK_SKIP_REASON,
  isDomainError,
  touchRecord,
  type KnowledgeDomainEventSink,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { GraphStoreProvider } from '../contracts/graph-store-provider.js';
import type { IndexProvider } from '../contracts/index-provider.js';
import { assertDocTransition, type KnowledgeDocumentRecord } from '../models/knowledge-document.js';
import type { VoidTaskRecord } from '../models/void-task.js';
import type { KnowledgeStore } from '../repository/repository.js';
import { convergeTask } from '../rules/task-convergence.js';
import { recomputeKbCounts } from '../services/document-service.js';
import {
  OntologyInvalidationService,
  type InvalidationOutcome,
} from '../services/ontology-invalidation-service.js';
import { contextOf, nowOf, requireDocument, requireKb, requireVoidTask } from '../services/support.js';

export interface VoidExecutionResult {
  document: KnowledgeDocumentRecord;
  task: VoidTaskRecord;
  invalidatedObjectCount: number;
  invalidatedLinkCount: number;
  documentCount: number;
  indexedDocumentCount: number;
  /** 图投影被跳过（未装配/不可用/写入失败），权威记录失效不受影响 */
  degraded: boolean;
  degradeReason?: string;
}

/**
 * B-12 完成文档作废执行器（触发自 FUNC-29，LJ-12）。
 *
 * 步骤：1 清理向量索引与索引文档标识 → 2 失效该文档来源的 ABox 实例（B-11，同事务）
 * → 3 按有效文档重算知识库统计（INV-07）→ 4 文档置「已作废」。
 * 图存储按文档失效的投影由 B-11 的 upsert 镜像承担（权威判定在本地，图存储不自行推导状态）。
 *
 * 清理失败 → 文档置「解析失败」+ `parseFailureReason`（INV-08 必填），**不回滚 FUNC-29**，
 * 任务台账保留失败原因供重试；重新解析可重建索引（需求 §2.2.7 B-12、§4.1.6 异步失败语义）。
 * 向量索引是外部 provider，不在仓储事务快照内，故先清理再进入强一致事务。
 */
export class VoidWorker {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly indexProvider: IndexProvider,
    private readonly graphStore?: GraphStoreProvider,
    private readonly events?: KnowledgeDomainEventSink,
  ) {}

  pendingTasks(): VoidTaskRecord[] {
    return this.store.voidTasks.list().filter((task) => task.taskStatus === '待执行');
  }

  /**
   * 批量排空：文档已随知识库作废（或已删除/状态失配）的清理任务就地终态收敛，
   * 不抛错、不回滚整批（CR-01，与 ParseWorker.drain 同口径）。
   */
  drain(actor: ActorContext): VoidExecutionResult[] {
    const ctx = contextOf(actor);
    const now = nowOf(actor);
    const results: VoidExecutionResult[] = [];
    for (const task of this.pendingTasks()) {
      const skipReason = this.staleReason(task);
      if (skipReason !== undefined) {
        convergeTask(this.store.voidTasks, task, ctx, now, skipReason);
        continue;
      }
      results.push(this.execute(actor, task.voidTaskId));
    }
    return results;
  }

  private staleReason(task: VoidTaskRecord): string | undefined {
    const document = this.store.documents.list().find((item) => item.docCode === task.docCode);
    if (document === undefined) return DOC_MISSING_TASK_SKIP_REASON;
    if (document.docStatus === '已作废') return DOC_VOIDED_TASK_SKIP_REASON;
    if (document.docStatus !== '作废中') return STALE_TASK_SKIP_REASON;
    return undefined;
  }

  execute(actor: ActorContext, voidTaskId: string): VoidExecutionResult {
    const task = requireVoidTask(this.store, voidTaskId);
    if (task.taskStatus !== '待执行') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '作废清理任务不处于待执行状态', {
        behaviorRef: 'B-12',
        voidTaskId,
        taskStatus: task.taskStatus,
      });
    }
    const document = requireDocument(this.store, task.docCode);
    if (document.docStatus !== '作废中') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '文档不处于作废中状态', {
        behaviorRef: 'B-12',
        docCode: document.docCode,
        docStatus: document.docStatus,
      });
    }
    const kb = requireKb(this.store, document.kbCode);
    const ctx = contextOf(actor);
    const now = nowOf(actor);
    let running = this.store.voidTasks.update(
      touchRecord(
        { ...task, taskStatus: '执行中', startedAt: now, attemptCount: task.attemptCount + 1 },
        ctx,
      ),
    );

    try {
      if (!this.indexProvider.available()) {
        throw new DomainError(ERROR_CODES.PROVIDER_UNAVAILABLE, '向量索引服务不可用，无法清理文档索引', {
          behaviorRef: 'B-12',
          provider: this.indexProvider.name,
        });
      }
      this.indexProvider.removeDocument(document.docCode);
      const outcome = this.store.transaction((uow) => {
        const invalidated = new OntologyInvalidationService(uow, this.graphStore).invalidateByDocument(
          actor,
          document.kbCode,
          document.docCode,
        );
        assertDocTransition(document.docStatus, '已作废', 'B-12');
        const voided = uow.documents.update(
          touchRecord(
            {
              ...document,
              docStatus: '已作废',
              indexDocId: undefined,
              parseFailureReason: undefined,
            },
            ctx,
          ),
        );
        const counted = recomputeKbCounts(uow, document.kbCode);
        return { invalidated, voided, counted };
      });
      running = this.store.voidTasks.update(
        touchRecord(
          {
            ...running,
            taskStatus: '成功',
            finishedAt: now,
            failureReason: undefined,
            skipReason: outcome.invalidated.graph.projected ? undefined : outcome.invalidated.graph.skipReason,
          },
          ctx,
        ),
      );
      this.publishEvents(kb.kbCode, outcome.voided, outcome.invalidated, now);
      return {
        document: outcome.voided,
        task: running,
        invalidatedObjectCount: outcome.invalidated.objectInstanceCodes.length,
        invalidatedLinkCount: outcome.invalidated.linkInstanceCodes.length,
        documentCount: outcome.counted.documentCount,
        indexedDocumentCount: outcome.counted.indexedDocumentCount,
        degraded: !outcome.invalidated.graph.projected,
        degradeReason: outcome.invalidated.graph.skipReason,
      };
    } catch (error) {
      const reason = isDomainError(error)
        ? error.message
        : error instanceof Error
          ? error.message
          : String(error);
      assertDocTransition(document.docStatus, '解析失败', 'B-12');
      const failed = this.store.documents.update(
        touchRecord({ ...document, docStatus: '解析失败', parseFailureReason: reason }, ctx),
      );
      running = this.store.voidTasks.update(
        touchRecord({ ...running, taskStatus: '失败', finishedAt: now, failureReason: reason }, ctx),
      );
      const counted = recomputeKbCounts(this.store, document.kbCode);
      return {
        document: failed,
        task: running,
        invalidatedObjectCount: 0,
        invalidatedLinkCount: 0,
        documentCount: counted.documentCount,
        indexedDocumentCount: counted.indexedDocumentCount,
        degraded: false,
      };
    }
  }

  private publishEvents(
    kbCode: string,
    document: KnowledgeDocumentRecord,
    invalidated: InvalidationOutcome,
    now: string,
  ): void {
    if (!this.events) return;
    this.events.publish({
      eventName: ONTOLOGY_INSTANCES_INVALIDATED,
      behaviorRef: 'B-11',
      triggeredBy: 'B-12',
      linkageRef: 'LJ-12',
      kbCode,
      docCode: document.docCode,
      objectInstanceCodes: invalidated.objectInstanceCodes,
      linkInstanceCodes: invalidated.linkInstanceCodes,
      occurredAt: now,
    });
    this.events.publish({
      eventName: KNOWLEDGE_DOCUMENT_VOIDED,
      behaviorRef: 'B-12',
      triggeredBy: 'FUNC-29',
      linkageRef: 'LJ-12',
      kbCode,
      docCode: document.docCode,
      docName: document.docName,
      docStatus: document.docStatus,
      invalidatedObjectCount: invalidated.objectInstanceCodes.length,
      invalidatedLinkCount: invalidated.linkInstanceCodes.length,
      occurredAt: now,
    });
  }
}
