import {
  DOC_MISSING_TASK_SKIP_REASON,
  DOC_VOIDED_TASK_SKIP_REASON,
  DomainError,
  ERROR_CODES,
  STALE_TASK_SKIP_REASON,
  createBaseRecord,
  isDomainError,
  markDeleted,
  touchRecord,
} from '@ontology-harness/contracts';
import type { ActorContext } from '../dtos/index.js';
import type { DocumentChunkRecord } from '../models/document-chunk.js';
import { assertDocTransition, type KnowledgeDocumentRecord } from '../models/knowledge-document.js';
import type { ParseTaskRecord } from '../models/parse-task.js';
import type { IndexProvider } from '../contracts/index-provider.js';
import type { ParseProvider } from '../contracts/parse-provider.js';
import type { KnowledgeStore } from '../repository/repository.js';
import { checkInv09, checkInv10 } from '../rules/invariants.js';
import { judgeParseResult } from '../rules/r07.js';
import { convergeTask } from '../rules/task-convergence.js';
import { checkRef08, checkRef09 } from '../rules/ref-rules.js';
import { throwIfViolations } from '../rules/types.js';
import { splitIntoChunks, type ChunkOptions } from '../services/chunk-service.js';
import { recomputeKbCounts } from '../services/document-service.js';
import { chunksOfDoc, contextOf, nowOf, requireDocument, requireKb, requireParseTask, uniqueCode } from '../services/support.js';

export interface ParseExecutionResult {
  document: KnowledgeDocumentRecord;
  task: ParseTaskRecord;
  chunkCount: number;
  indexedDocumentCount: number;
  /** R-07 判定输出 */
  parseResult: string;
}

/**
 * B-07 文档解析与分块索引执行器。
 *
 * 异步语义以「持久化任务队列 + 独立执行步」实现：FUNC-08 只入队（待执行），
 * 本 worker 由宿主调度或 drain 显式执行；未接入真实消息队列。
 * 失败不回滚 FUNC-07/FUNC-08（需求 Q-2-01），只置「解析失败」并记录原因，可重新解析。
 */
export class ParseWorker {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly parseProvider: ParseProvider,
    private readonly indexProvider: IndexProvider,
    private readonly chunkOptions: ChunkOptions = {},
  ) {}

  pendingTasks(): ParseTaskRecord[] {
    return this.store.parseTasks.list().filter((task) => task.taskStatus === '待执行');
  }

  /**
   * 批量排空：对已失去执行前提的任务就地终态收敛，不进 provider、不抛错（CR-01）。
   * 否则 FUNC-10 级联作废遗留的待执行任务会让整批 drain 每次必抛并回滚，队列永久毒化。
   * 单任务 execute 入口的 PRECONDITION_FAILED 语义不变；provider 真实失败仍标失败可重试。
   */
  drain(actor: ActorContext): ParseExecutionResult[] {
    const ctx = contextOf(actor);
    const now = nowOf(actor);
    const results: ParseExecutionResult[] = [];
    for (const task of this.pendingTasks()) {
      const skipReason = this.staleReason(task);
      if (skipReason !== undefined) {
        convergeTask(this.store.parseTasks, task, ctx, now, skipReason);
        continue;
      }
      results.push(this.execute(actor, task.parseTaskId));
    }
    return results;
  }

  private staleReason(task: ParseTaskRecord): string | undefined {
    const document = this.store.documents.list().find((item) => item.docCode === task.docCode);
    if (document === undefined) return DOC_MISSING_TASK_SKIP_REASON;
    if (document.docStatus === '已作废') return DOC_VOIDED_TASK_SKIP_REASON;
    if (document.docStatus !== '解析中' || document.parseTaskId !== task.parseTaskId) {
      return STALE_TASK_SKIP_REASON;
    }
    return undefined;
  }

  execute(actor: ActorContext, parseTaskId: string): ParseExecutionResult {
    const task = requireParseTask(this.store, parseTaskId);
    const document = requireDocument(this.store, task.docCode);
    if (document.docStatus !== '解析中' || document.parseTaskId !== task.parseTaskId) {
      throw new DomainError(ERROR_CODES.PRECONDITION_FAILED, '文档不处于解析中或解析任务标识不匹配', {
        behaviorRef: 'B-07',
        docCode: document.docCode,
        docStatus: document.docStatus,
        parseTaskId,
      });
    }
    const kb = requireKb(this.store, document.kbCode);
    const ctx = contextOf(actor);
    const now = nowOf(actor);
    let running = this.store.parseTasks.update(
      touchRecord(
        { ...task, taskStatus: '执行中', startedAt: now, attemptCount: task.attemptCount + 1 },
        ctx,
      ),
    );

    try {
      if (!this.indexProvider.available()) {
        throw new DomainError(ERROR_CODES.PROVIDER_UNAVAILABLE, '向量索引服务不可用，无法写入索引', {
          behaviorRef: 'B-07',
          provider: this.indexProvider.name,
        });
      }
      const outcome = this.parseProvider.parse({
        docCode: document.docCode,
        docName: document.docName,
        docType: document.docType,
        fileSource: document.fileSource,
        content: document.content,
      });
      const texts = splitIntoChunks(outcome.text, this.chunkOptions);
      if (texts.length === 0) {
        throw new DomainError(ERROR_CODES.PROVIDER_UNAVAILABLE, '文档正文切分后为空，无法生成索引分块', {
          behaviorRef: 'B-07',
          docCode: document.docCode,
        });
      }
      const taken = new Set(this.store.chunks.listAll().map((chunk) => chunk.chunkCode));
      const chunks: DocumentChunkRecord[] = texts.map((text, index) => {
        const chunkCode = uniqueCode('CHK', taken);
        taken.add(chunkCode);
        const charCount = [...text].length;
        throwIfViolations([...checkRef08(index + 1), ...checkRef09(charCount), ...checkInv10(kb.kbCode, document.kbCode)]);
        return {
          ...createBaseRecord(ctx, 'chk'),
          chunkCode,
          docCode: document.docCode,
          kbCode: document.kbCode,
          chunkSeq: index + 1,
          chunkContent: text,
          charCount,
        };
      });
      throwIfViolations(checkInv09(chunks));

      // 先写索引再落分块：索引失败时不产生半成品分块
      const indexResult = this.indexProvider.upsertDocument({
        kbCode: document.kbCode,
        docCode: document.docCode,
        chunks: chunks.map((chunk) => ({
          chunkCode: chunk.chunkCode,
          chunkSeq: chunk.chunkSeq,
          chunkContent: chunk.chunkContent,
          charCount: chunk.charCount,
        })),
      });
      // 重新解析时替换旧分块（同一文档分块序号从 1 重新连续）
      for (const stale of chunksOfDoc(this.store, document.docCode)) {
        this.store.chunks.update(markDeleted(stale, ctx));
      }
      chunks.forEach((chunk, index) => {
        this.store.chunks.insert({ ...chunk, indexRef: indexResult.indexRefs[index] });
      });
      assertDocTransition(document.docStatus, '已索引', 'B-07');
      const indexed = this.store.documents.update(
        touchRecord(
          {
            ...document,
            docStatus: '已索引',
            indexDocId: indexResult.indexDocId,
            lastIndexTime: now,
            parseFailureReason: undefined,
            contentSummary: document.contentSummary ?? outcome.text.slice(0, 100),
          },
          ctx,
        ),
      );
      running = this.store.parseTasks.update(
        touchRecord(
          { ...running, taskStatus: '成功', finishedAt: now, indexDocId: indexResult.indexDocId, failureReason: undefined },
          ctx,
        ),
      );
      const updatedKb = recomputeKbCounts(this.store, document.kbCode);
      return {
        document: indexed,
        task: running,
        chunkCount: chunks.length,
        indexedDocumentCount: updatedKb.indexedDocumentCount,
        parseResult: judgeParseResult(indexed.docStatus),
      };
    } catch (error) {
      const reason = isDomainError(error) ? error.message : error instanceof Error ? error.message : String(error);
      assertDocTransition(document.docStatus, '解析失败', 'B-07');
      const failed = this.store.documents.update(
        touchRecord({ ...document, docStatus: '解析失败', parseFailureReason: reason }, ctx),
      );
      running = this.store.parseTasks.update(
        touchRecord({ ...running, taskStatus: '失败', finishedAt: now, failureReason: reason }, ctx),
      );
      const updatedKb = recomputeKbCounts(this.store, document.kbCode);
      return {
        document: failed,
        task: running,
        chunkCount: chunksOfDoc(this.store, document.docCode).length,
        indexedDocumentCount: updatedKb.indexedDocumentCount,
        parseResult: judgeParseResult(failed.docStatus),
      };
    }
  }
}
