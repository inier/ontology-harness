import {
  DomainError,
  ERROR_CODES,
  ONTOLOGY_EXTRACTION_DEGRADED,
  createBaseRecord,
  isDomainError,
  touchRecord,
  type ExtractionSchemaSnapshot,
  type KnowledgeDomainEventSink,
  type OntologyExtractionSchemaPort,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { ExtractionProvider } from '../contracts/extraction-provider.js';
import type { GraphStoreProvider } from '../contracts/graph-store-provider.js';
import type { ExtractionTaskRecord } from '../models/extraction-task.js';
import type { KnowledgeBaseRecord } from '../models/knowledge-base.js';
import type { KnowledgeStore } from '../repository/repository.js';
import { evaluateR05, r05SkipReason } from '../rules/r05.js';
import { OntologyExtractionService } from '../services/ontology-extraction-service.js';
import {
  chunksOfDoc,
  contextOf,
  nowOf,
  requireDocument,
  requireExtractionTask,
  requireKb,
  uniqueCode,
} from '../services/support.js';

export interface ExtractionExecutionResult {
  task: ExtractionTaskRecord;
  objectCount: number;
  linkCount: number;
  /** provider 侧因 Schema 未定义/未启用而跳过的候选数 */
  skippedObjectCount: number;
  skippedLinkCount: number;
  /** 图投影被跳过（未装配/不可用/写入失败），ABox 权威记录仍已落库 */
  degraded: boolean;
  degradeReason?: string;
}

/**
 * B-09 本体对象实例抽取 + B-10 链接实例建链执行器（LJ-09：B-07 解析成功 → R-05 → B-09）。
 *
 * 异步语义沿用 ParseWorker：入队（待执行）与执行分离，提供 pendingTasks/drain/execute 对账重试入口。
 * R-05 不通过 → 跳过抽取并记录 skipReason，**不影响文档索引状态与知识库启用流程**。
 * B-09/B-10 在同一事务内写入，失败整体回滚 ABox 写入并记录任务失败原因，
 * **不回滚已成功的解析/索引**（需求 §2.2.7 B-09/B-10、§4.1.6 异步失败语义）。
 * 图存储只是投影：不可用时跳过并发 ONTOLOGY_EXTRACTION_DEGRADED，不阻塞主链路。
 */
export class ExtractionWorker {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly schemaPort: OntologyExtractionSchemaPort,
    private readonly provider: ExtractionProvider,
    private readonly graphStore?: GraphStoreProvider,
    private readonly events?: KnowledgeDomainEventSink,
  ) {}

  /** LJ-09 入队：R-05 通过则待执行，不通过则落一条带 skipReason 的终态任务供对账 */
  enqueueAfterParse(actor: ActorContext, docCode: string): ExtractionTaskRecord {
    const document = requireDocument(this.store, docCode);
    const kb = requireKb(this.store, document.kbCode);
    const ctx = contextOf(actor);
    const now = nowOf(actor);
    const schema = this.resolveSchema(kb);
    const r05 = evaluateR05(kb, document, schema !== null);
    const previousAttempts = this.store.extractionTasks
      .listAll()
      .filter((task) => task.docCode === docCode).length;
    const base = {
      ...createBaseRecord(ctx, 'extask'),
      extractionTaskId: uniqueCode(
        'EXT',
        this.store.extractionTasks.listAll().map((task) => task.extractionTaskId),
      ),
      docCode,
      kbCode: kb.kbCode,
      // 未关联本体模型时留空串，与 R-05 失败项「modelCode=未关联」同口径
      modelCode: schema?.modelCode ?? kb.ontologyModelCode ?? '',
      releaseCode: schema?.releaseCode,
      attemptCount: previousAttempts,
      objectCount: 0,
      linkCount: 0,
    };
    if (!r05.passed) {
      return this.store.extractionTasks.insert({
        ...base,
        taskStatus: '成功',
        skipReason: r05SkipReason(r05),
        finishedAt: now,
      });
    }
    return this.store.extractionTasks.insert({ ...base, taskStatus: '待执行' });
  }

  pendingTasks(): ExtractionTaskRecord[] {
    return this.store.extractionTasks.list().filter((task) => task.taskStatus === '待执行');
  }

  drain(actor: ActorContext): ExtractionExecutionResult[] {
    return this.pendingTasks().map((task) => this.execute(actor, task.extractionTaskId));
  }

  execute(actor: ActorContext, extractionTaskId: string): ExtractionExecutionResult {
    const task = requireExtractionTask(this.store, extractionTaskId);
    if (task.taskStatus !== '待执行') {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '本体抽取任务不处于待执行状态', {
        behaviorRef: 'B-09',
        extractionTaskId,
        taskStatus: task.taskStatus,
      });
    }
    const document = requireDocument(this.store, task.docCode);
    const kb = requireKb(this.store, task.kbCode);
    const ctx = contextOf(actor);
    const now = nowOf(actor);
    let running = this.store.extractionTasks.update(
      touchRecord(
        { ...task, taskStatus: '执行中', startedAt: now, attemptCount: task.attemptCount + 1 },
        ctx,
      ),
    );

    try {
      const schema = this.resolveSchema(kb);
      const r05 = evaluateR05(kb, document, schema !== null);
      if (!r05.passed || schema === null) {
        const skipReason =
          r05SkipReason(r05) || '关联本体模型无可用发布版本 Schema';
        running = this.store.extractionTasks.update(
          touchRecord(
            {
              ...running,
              taskStatus: '成功',
              finishedAt: now,
              objectCount: 0,
              linkCount: 0,
              failureReason: undefined,
              skipReason,
            },
            ctx,
          ),
        );
        return {
          task: running,
          objectCount: 0,
          linkCount: 0,
          skippedObjectCount: 0,
          skippedLinkCount: 0,
          degraded: false,
        };
      }
      if (!this.provider.available()) {
        throw new DomainError(ERROR_CODES.PROVIDER_UNAVAILABLE, this.provider.unavailableReason(), {
          behaviorRef: 'B-09',
          provider: this.provider.name,
        });
      }
      const outcome = this.provider.extract({
        kbCode: kb.kbCode,
        docCode: document.docCode,
        schema,
        chunks: chunksOfDoc(this.store, document.docCode).map((chunk) => ({
          chunkCode: chunk.chunkCode,
          chunkSeq: chunk.chunkSeq,
          chunkContent: chunk.chunkContent,
        })),
      });
      // B-09 与 B-10 同一事务：任一端点/唯一性校验失败整体回滚 ABox 写入
      const merged = this.store.transaction((uow) =>
        new OntologyExtractionService(uow, this.graphStore).merge(actor, {
          kb,
          docCode: document.docCode,
          schema,
          outcome,
          provenance: {
            extractionTaskId: task.extractionTaskId,
            extractedAt: now,
            sourceVersion: document.lastIndexTime ?? document.updatedAt,
            sourceCaliber: this.provider.caliber,
            confidence: this.provider.confidence,
          },
        }),
      );
      const degradeReason = merged.graph.projected ? undefined : merged.graph.skipReason;
      // 先落任务终态再发布事件：ABox 已提交，发布失败只记告警，不把成功任务误标失败（S-02）
      running = this.store.extractionTasks.update(
        touchRecord(
          {
            ...running,
            taskStatus: '成功',
            finishedAt: now,
            modelCode: schema.modelCode,
            releaseCode: schema.releaseCode,
            objectCount: merged.objects.length,
            linkCount: merged.links.length,
            failureReason: undefined,
            skipReason: degradeReason,
            eventPublishFailure: undefined,
          },
          ctx,
        ),
      );
      const publishFailure = this.publishDegraded(kb.kbCode, document.docCode, degradeReason, now);
      if (publishFailure !== undefined) {
        running = this.store.extractionTasks.update(
          touchRecord({ ...running, eventPublishFailure: publishFailure }, ctx),
        );
      }
      return {
        task: running,
        objectCount: merged.objects.length,
        linkCount: merged.links.length,
        skippedObjectCount: outcome.skippedObjectCount,
        skippedLinkCount: outcome.skippedLinkCount + merged.skippedLinkCount,
        degraded: degradeReason !== undefined,
        degradeReason,
      };
    } catch (error) {
      const reason = isDomainError(error)
        ? error.message
        : error instanceof Error
          ? error.message
          : String(error);
      running = this.store.extractionTasks.update(
        touchRecord({ ...running, taskStatus: '失败', finishedAt: now, failureReason: reason }, ctx),
      );
      return {
        task: running,
        objectCount: 0,
        linkCount: 0,
        skippedObjectCount: 0,
        skippedLinkCount: 0,
        degraded: false,
      };
    }
  }

  /** 降级事件发布与任务终态解耦：失败返回原因供台账留痕，不抛错、不改任务状态 */
  private publishDegraded(
    kbCode: string,
    docCode: string,
    degradeReason: string | undefined,
    now: string,
  ): string | undefined {
    if (degradeReason === undefined || !this.events) return undefined;
    try {
      this.events.publish({
        eventName: ONTOLOGY_EXTRACTION_DEGRADED,
        behaviorRef: 'B-09',
        triggeredBy: 'B-07',
        linkageRef: 'LJ-09',
        kbCode,
        docCode,
        degradeReason,
        occurredAt: now,
      });
      return undefined;
    } catch (error) {
      return isDomainError(error) ? error.message : error instanceof Error ? error.message : String(error);
    }
  }

  private resolveSchema(kb: KnowledgeBaseRecord): ExtractionSchemaSnapshot | null {
    const modelCode = kb.ontologyModelCode;
    if (modelCode === undefined || modelCode.trim().length === 0) return null;
    return this.schemaPort.resolveAvailableSchema(modelCode);
  }
}
